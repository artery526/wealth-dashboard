#!/usr/bin/env python3
"""Prepare and submit one Muse expense, income, or internal transfer with a durable request ID.

The existing Muse dynamic credential surrogate supplies the Bearer header.
This script never accepts or prints the API key. It never creates a second ID
when an earlier send has an unknown outcome.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.request
import uuid
from typing import Any

from get_request_status import (
    BASE_URL, CREDENTIAL_NAME, HOST, DynamicCredentialError, NoRedirect,
    add_surrogate_to_request, get_request_status, parse_body, read_response_body,
)

STATE_DIR = Path.home() / "workspace/custom-connectors/custom.muse-bookkeeping-gateway/pending"
COMMON_FIELDS = {"occurred_on", "type", "amount", "currency", "note"}
EXPENSE_FIELDS = COMMON_FIELDS | {"category_id", "account_id"}
INCOME_FIELDS = COMMON_FIELDS | {"category_id", "account_id"}
TRANSFER_FIELDS = COMMON_FIELDS | {"from_account_id", "to_account_id"}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
AMOUNT_RE = re.compile(r"^[1-9]\d{0,8}$")


def validate_draft(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        raise ValueError("draft must be an object")
    kind = value.get("type")
    if kind == "expense":
        allowed = EXPENSE_FIELDS
        required = {"occurred_on", "type", "category_id", "account_id", "amount", "currency"}
    elif kind == "income":
        allowed = INCOME_FIELDS
        required = {"occurred_on", "type", "category_id", "account_id", "amount", "currency"}
    elif kind == "transfer":
        allowed = TRANSFER_FIELDS
        required = {"occurred_on", "type", "from_account_id", "to_account_id", "amount", "currency"}
    else:
        raise ValueError("type must be expense, income, or transfer")
    if set(value) - allowed:
        raise ValueError("draft has unsupported fields")
    if not required <= set(value):
        raise ValueError("draft is missing required fields")
    if any(not isinstance(item, str) for item in value.values()):
        raise ValueError("all draft values must be strings")
    date = value["occurred_on"]
    if not DATE_RE.fullmatch(date) or date < "2000-01-01":
        raise ValueError("occurred_on must be YYYY-MM-DD")
    try:
        dt.date.fromisoformat(date)
    except ValueError as exc:
        raise ValueError("occurred_on is not a real date") from exc
    accounts = ("cash", "cathay_stock", "ctbc_bank", "line_bank", "esun_bank")
    if value["currency"] != "TWD":
        raise ValueError("unsupported currency")
    if kind == "expense":
        if value["category_id"] not in (
            "pxmart_groceries", "food_dining", "home_goods", "scooter_transport",
            "electronics_3c", "utilities", "tax_insurance", "clothing_appearance",
            "home_repair", "medical_care", "telecom_internet", "app_subscriptions",
            "books_materials", "sis_loan_expense", "loan_repayment", "travel_lodging",
            "entertainment", "charitable_donation", "parents_paid"
        ) or value["account_id"] not in accounts:
            raise ValueError("unsupported expense category or account")
    elif kind == "income":
        if value["category_id"] not in (
            "work_income", "side_income", "trading_income", "parents_income", "institution_tax_refund"
        ) or value["account_id"] not in accounts:
            raise ValueError("unsupported income source or account")
    elif (value["from_account_id"] not in accounts or value["to_account_id"] not in accounts or
          value["from_account_id"] == value["to_account_id"]):
        raise ValueError("unsupported or identical transfer accounts")
    if not AMOUNT_RE.fullmatch(value["amount"]):
        raise ValueError("amount must be a positive whole TWD amount")
    note = value.get("note", "").strip()
    if len(note.encode("utf-16-le")) // 2 > 200 or (note and note[0] in "=+-@"):
        raise ValueError("note is too long or starts with a spreadsheet formula prefix")
    return {key: value[key] for key in allowed if key in value} | {"note": note}


def request_path(request_id: str, state_dir: Path = STATE_DIR) -> Path:
    parsed = uuid.UUID(request_id)
    if parsed.version != 4 or str(parsed) != request_id.lower():
        raise ValueError("request_id must be UUIDv4")
    return state_dir / f"{str(parsed)}.json"


def _exclusive_write(path: Path, data: bytes) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def prepare(draft_file: Path, state_dir: Path = STATE_DIR) -> dict[str, str]:
    draft = validate_draft(json.loads(draft_file.read_text(encoding="utf-8")))
    request_id = str(uuid.uuid4())
    entry = {"request_id": request_id, **draft}
    state_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name != "nt" and state_dir.stat().st_mode & 0o077:
        raise PermissionError("pending directory must not be readable by other users")
    path = request_path(request_id, state_dir)
    _exclusive_write(path, json.dumps(entry, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8"))
    return {"request_id": request_id, "prepared_path": str(path)}


def _response_summary(method: str, request_id: str, status: int, body: Any) -> dict[str, Any]:
    safe = {"request_id": request_id, "method": method, "http_status": status}
    if isinstance(body, dict):
        for key in ("status", "entry_id", "duplicate", "error"):
            if key in body and isinstance(body[key], (str, bool, int, type(None))):
                safe[key] = body[key]
    return safe


def _post(entry: dict[str, str], timeout: float) -> tuple[int, Any]:
    body = json.dumps(entry, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    request = urllib.request.Request(
        BASE_URL + ("/v1/bookkeeping/transfers" if entry["type"] == "transfer" else "/v1/bookkeeping/entries"),
        data=body,
        method="POST",
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Idempotency-Key": entry["request_id"],
            "User-Agent": "Muse-Bookkeeping-Tool/1.0",
        },
    )
    add_surrogate_to_request(request, CREDENTIAL_NAME, allowed_hosts=[HOST])
    opener = urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(request, timeout=timeout) as response:
            return int(response.status), parse_body(read_response_body(response), response.headers.get_content_type())
    except urllib.error.HTTPError as exc:
        return int(exc.code), parse_body(read_response_body(exc), exc.headers.get_content_type() if exc.headers else None)


def send(request_id: str, timeout: float = 40.0, state_dir: Path = STATE_DIR) -> tuple[int, dict[str, Any]]:
    path = request_path(request_id, state_dir)
    entry = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(entry, dict) or entry.get("request_id") != request_id.lower():
        raise ValueError("saved request does not match request_id")
    validate_draft({key: value for key, value in entry.items() if key != "request_id"})
    marker = path.with_suffix(".attempted")
    try:
        _exclusive_write(marker, b"attempted\n")
    except FileExistsError:
        try:
            code, result = get_request_status(request_id, timeout)
        except (DynamicCredentialError, urllib.error.URLError, TimeoutError, OSError) as exc:
            return 4, {"request_id": request_id, "method": "GET", "status": "unconfirmed", "error": type(exc).__name__}
        status = result.get("http_status")
        body = result.get("body")
        if isinstance(body, dict) and (
            (status == 200 and body.get("status") == "posted") or
            (status == 202 and body.get("status") in ("processing", "recorded_unverified"))
        ):
            return 0, _response_summary("GET", request_id, status, body)
        if code != 0 or status != 404 or not isinstance(body, dict) or body.get("status") != "not_found":
            return code or 4, _response_summary("GET", request_id, status or 0, body)
        # The backend's authoritative GET says this exact ID has no ledger row.
        # The saved request remains immutable, so a resend cannot change amount.
    try:
        status, body = _post(entry, timeout)
    except (DynamicCredentialError, urllib.error.URLError, TimeoutError, OSError) as exc:
        return 4, {"request_id": request_id, "method": "POST", "status": "unconfirmed", "error": type(exc).__name__}
    summary = _response_summary("POST", request_id, status, body)
    if status in (200, 201, 202):
        return 0, summary
    if status in (401, 403, 409):
        return 3, summary
    return 4, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare or send one saved Muse expense, income, or transfer without changing its request ID.")
    commands = parser.add_subparsers(dest="command", required=True)
    prepare_cmd = commands.add_parser("prepare", help="Save a new draft and generate its permanent UUIDv4 before POST.")
    prepare_cmd.add_argument("--draft-file", type=Path, required=True)
    send_cmd = commands.add_parser("send", help="Send a saved request; later attempts first query the same UUIDv4.")
    send_cmd.add_argument("--request-id", required=True)
    send_cmd.add_argument("--timeout", type=float, default=40.0)
    args = parser.parse_args()
    try:
        if args.command == "prepare":
            result = prepare(args.draft_file)
            exit_code = 0
        else:
            exit_code, result = send(args.request_id, args.timeout)
    except (ValueError, OSError, json.JSONDecodeError, DynamicCredentialError) as exc:
        result = {"status": "not_sent", "error": type(exc).__name__, "detail": str(exc)}
        exit_code = 2
    print(json.dumps(result, ensure_ascii=False))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
