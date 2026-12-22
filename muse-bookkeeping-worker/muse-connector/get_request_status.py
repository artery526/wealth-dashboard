#!/usr/bin/env python3
"""GET-only status lookup for Muse Bookkeeping Gateway.

This helper intentionally has no POST/create-entry code path. The API key is
applied through Muse's dynamic credential surrogate and is never read,
printed, logged, or accepted as a command-line argument here.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import (  # noqa: E402
    DynamicCredentialError,
    add_surrogate_to_request,
    read_response_body,
)

HOST = "muse-bookkeeping-gateway.action526.workers.dev"
BASE_URL = f"https://{HOST}"
CREDENTIAL_NAME = "custom.muse-bookkeeping-gateway"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def parse_body(raw: bytes, content_type: str | None) -> Any:
    text = raw.decode("utf-8", errors="replace")
    if not text:
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text[:4096]


def get_request_status(request_id: str, timeout: float) -> tuple[int, dict[str, Any]]:
    parsed_uuid = uuid.UUID(request_id)
    if parsed_uuid.version != 4:
        raise ValueError("request_id must be a UUIDv4")

    path = f"/v1/bookkeeping/requests/{urllib.parse.quote(request_id, safe='')}"
    request = urllib.request.Request(
        BASE_URL + path,
        method="GET",
        headers={
            "Accept": "application/json",
            "User-Agent": "Muse-Bookkeeping-Tool/1.0",
        },
    )
    add_surrogate_to_request(
        request,
        CREDENTIAL_NAME,
        allowed_hosts=[HOST],
    )

    opener = urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(request, timeout=timeout) as response:
            status = int(response.status)
            content_type = response.headers.get_content_type()
            body = parse_body(read_response_body(response), content_type)
    except urllib.error.HTTPError as exc:
        status = int(exc.code)
        content_type = exc.headers.get_content_type() if exc.headers else None
        body = parse_body(read_response_body(exc), content_type)

    result = {
        "transport_ok": True,
        "method": "GET",
        "host": HOST,
        "path": path,
        "request_id": request_id,
        "http_status": status,
        "content_type": content_type,
        "body": body,
    }
    if status in {200, 404}:
        return 0, result
    if status in {401, 403}:
        return 3, result
    return 4, result


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Query one bookkeeping request status by UUIDv4 (GET only)."
    )
    parser.add_argument(
        "--request-id",
        help="UUIDv4 to query. Omit to generate a random UUIDv4.",
    )
    parser.add_argument("--timeout", type=float, default=20.0)
    args = parser.parse_args()

    request_id = args.request_id or str(uuid.uuid4())
    try:
        exit_code, result = get_request_status(request_id, args.timeout)
    except (ValueError, DynamicCredentialError, urllib.error.URLError, TimeoutError) as exc:
        result = {
            "transport_ok": False,
            "method": "GET",
            "host": HOST,
            "request_id": request_id,
            "error": str(exc),
        }
        exit_code = 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
