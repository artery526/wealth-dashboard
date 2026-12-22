"""Offline checks for the Muse helper's durable request and retry rules."""

import json
from email.message import Message
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch


credential_stub = types.ModuleType("dynamic_credentials")
credential_stub.DynamicCredentialError = type("DynamicCredentialError", (Exception,), {})
credential_stub.add_surrogate_to_request = lambda *args, **kwargs: None
credential_stub.read_response_body = lambda response: response.read()
sys.modules["dynamic_credentials"] = credential_stub
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "muse-bookkeeping-worker/muse-connector"))

import post_entry  # noqa: E402


class MusePostHelperTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.draft = self.root / "draft.json"
        self.draft.write_text(json.dumps({
            "occurred_on": "2026-12-22", "type": "expense",
            "category_id": "food_dining", "account_id": "cash",
            "amount": "150", "currency": "TWD", "note": "午餐",
        }), encoding="utf-8")
        self.state = self.root / "pending"

    def test_prepare_persists_id_and_exact_payload_before_any_post(self):
        prepared = post_entry.prepare(self.draft, self.state)
        path = post_entry.request_path(prepared["request_id"], self.state)
        self.assertTrue(path.is_file())
        self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["amount"], "150")
        self.assertFalse(path.with_suffix(".attempted").exists())

    def test_second_send_checks_original_id_and_never_posts_while_processing(self):
        request_id = post_entry.prepare(self.draft, self.state)["request_id"]
        with patch.object(post_entry, "_post", return_value=(504, {"error": "upstream_unconfirmed"})) as post:
            code, first = post_entry.send(request_id, state_dir=self.state)
            self.assertEqual((code, first["http_status"]), (4, 504))
            self.assertTrue(post_entry.request_path(request_id, self.state).with_suffix(".attempted").exists())
            with patch.object(post_entry, "get_request_status", return_value=(4, {
                "http_status": 202, "body": {"status": "processing"},
            })) as status:
                code, result = post_entry.send(request_id, state_dir=self.state)
            self.assertEqual((code, result["status"]), (0, "processing"))
            status.assert_called_once_with(request_id, 40.0)
            post.assert_called_once()

    def test_authoritative_not_found_resends_saved_content_with_same_id(self):
        request_id = post_entry.prepare(self.draft, self.state)["request_id"]
        with patch.object(post_entry, "_post", side_effect=[
            (502, {"error": "upstream_unconfirmed"}),
            (201, {"status": "posted", "entry_id": "sheet-row-2"}),
        ]) as post, patch.object(post_entry, "get_request_status", return_value=(0, {
            "http_status": 404, "body": {"status": "not_found"},
        })):
            post_entry.send(request_id, state_dir=self.state)
            code, result = post_entry.send(request_id, state_dir=self.state)
        self.assertEqual((code, result["status"]), (0, "posted"))
        self.assertEqual(post.call_args_list[0].args[0], post.call_args_list[1].args[0])
        self.assertEqual(post.call_args_list[1].args[0]["request_id"], request_id)

    def test_invalid_draft_never_creates_a_request(self):
        bad = json.loads(self.draft.read_text(encoding="utf-8"))
        bad["amount"] = "-150"
        self.draft.write_text(json.dumps(bad), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "amount"):
            post_entry.prepare(self.draft, self.state)
        self.assertFalse(self.state.exists())

    def test_supported_drafts_keep_account_and_unknown_account_is_rejected(self):
        draft = json.loads(self.draft.read_text(encoding="utf-8"))
        for account_id in ("cash", "cathay_stock", "ctbc_bank", "line_bank", "esun_bank"):
            draft["account_id"] = account_id
            self.draft.write_text(json.dumps(draft), encoding="utf-8")
            prepared = post_entry.prepare(self.draft, self.state)
            saved = json.loads(post_entry.request_path(prepared["request_id"], self.state).read_text(encoding="utf-8"))
            self.assertEqual(saved["account_id"], account_id)
            with patch.object(post_entry, "_post", return_value=(201, {"status": "posted"})) as submit:
                code, result = post_entry.send(prepared["request_id"], state_dir=self.state)
            self.assertEqual((code, result["status"]), (0, "posted"))
            self.assertEqual(submit.call_args.args[0]["account_id"], account_id)

        draft["account_id"] = "unknown"
        self.draft.write_text(json.dumps(draft), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "unsupported"):
            post_entry.prepare(self.draft, self.state)

    def test_all_expense_category_drafts_keep_category_and_account(self):
        draft = json.loads(self.draft.read_text(encoding="utf-8"))
        categories = (
            "pxmart_groceries", "food_dining", "home_goods", "scooter_transport",
            "electronics_3c", "utilities", "tax_insurance", "clothing_appearance",
            "home_repair", "medical_care", "telecom_internet", "app_subscriptions",
            "books_materials", "sis_loan_expense", "loan_repayment", "travel_lodging",
            "entertainment", "charitable_donation", "parents_paid",
        )
        for category_id in categories:
            draft.update(category_id=category_id, account_id="cathay_stock")
            self.draft.write_text(json.dumps(draft), encoding="utf-8")
            prepared = post_entry.prepare(self.draft, self.state)
            saved = json.loads(post_entry.request_path(prepared["request_id"], self.state).read_text(encoding="utf-8"))
            self.assertEqual((saved["category_id"], saved["account_id"]), (category_id, "cathay_stock"))

        draft["category_id"] = "unknown"
        self.draft.write_text(json.dumps(draft), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "unsupported"):
            post_entry.prepare(self.draft, self.state)

    def test_lookup_failure_never_resends(self):
        request_id = post_entry.prepare(self.draft, self.state)["request_id"]
        with patch.object(post_entry, "_post", return_value=(504, {"error": "upstream_unconfirmed"})) as post:
            post_entry.send(request_id, state_dir=self.state)
            with patch.object(post_entry, "get_request_status", side_effect=TimeoutError):
                code, result = post_entry.send(request_id, state_dir=self.state)
        self.assertEqual((code, result["status"]), (4, "unconfirmed"))
        post.assert_called_once()

    def test_get_posted_returns_without_second_post(self):
        request_id = post_entry.prepare(self.draft, self.state)["request_id"]
        with patch.object(post_entry, "_post", return_value=(201, {"status": "posted"})) as post:
            post_entry.send(request_id, state_dir=self.state)
            with patch.object(post_entry, "get_request_status", return_value=(0, {
                "http_status": 200, "body": {"status": "posted", "entry_id": "sheet-row-2"},
            })):
                code, result = post_entry.send(request_id, state_dir=self.state)
        self.assertEqual((code, result["method"], result["status"]), (0, "GET", "posted"))
        post.assert_called_once()

    def test_post_sends_saved_id_in_header_and_disables_redirects(self):
        request_id = post_entry.prepare(self.draft, self.state)["request_id"]
        entry = json.loads(post_entry.request_path(request_id, self.state).read_text(encoding="utf-8"))

        class Response:
            status = 201
            headers = Message()

            def __enter__(self):
                return self

            def __exit__(self, *_):
                return False

            def read(self):
                return b'{"status":"posted"}'

        class Opener:
            def open(self, request, timeout):
                self_request = request
                self.assertEqual(self_request.get_header("Idempotency-key"), request_id)
                self.assertEqual(self_request.get_method(), "POST")
                self.assertEqual(json.loads(self_request.data), entry)
                self.assertEqual(timeout, 40.0)
                return Response()

        opener = Opener()
        opener.assertEqual = self.assertEqual
        with patch.object(post_entry.urllib.request, "build_opener", return_value=opener) as build:
            code, body = post_entry._post(entry, 40.0)
        self.assertEqual((code, body["status"]), (201, "posted"))
        self.assertIsInstance(build.call_args.args[0], post_entry.NoRedirect)


if __name__ == "__main__":
    unittest.main()
