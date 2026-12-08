import unittest
from unittest.mock import MagicMock, patch

import publish_to_play


class PlayIconTests(unittest.TestCase):
    @patch("publish_to_play.upload_listing_image")
    def test_existing_icon_is_replaced_without_changing_other_listing_fields(self, upload):
        session = MagicMock()
        session.get.return_value.json.return_value = {"images": [{"id": "old"}]}
        session.post.return_value.ok = True

        publish_to_play.publish_store_icon(session, "https://example.test/edits", "edit")

        url = "https://example.test/edits/edit/listings/en-US/icon"
        session.get.assert_called_once_with(url, timeout=60)
        session.delete.assert_called_once_with(url, timeout=60)
        session.put.assert_not_called()
        upload.assert_called_once()
        self.assertEqual(upload.call_args.args[2:4], ("en-US", "icon"))
        self.assertNotIn("params", session.post.call_args.kwargs)

    def test_track_release_commit_omits_obsolete_review_parameters(self):
        session = MagicMock()
        session.put.return_value.ok = True
        session.post.return_value.ok = True

        publish_to_play.publish_track_release(
            session, "https://example.test/edits", "edit", "internal", "1.2.3", "1002003"
        )

        session.post.assert_called_once_with(
            "https://example.test/edits/edit:commit",
            json={},
            timeout=60,
        )

    @patch("publish_to_play.upload_listing_image")
    def test_commit_failure_is_not_reported_as_success(self, upload):
        session = MagicMock()
        session.get.return_value.json.return_value = {}
        session.post.return_value.ok = False
        session.post.return_value.status_code = 403
        session.post.return_value.text = "denied"
        with self.assertRaisesRegex(RuntimeError, "403"):
            publish_to_play.publish_store_icon(session, "https://example.test/edits", "edit")
        session.delete.assert_not_called()


if __name__ == "__main__":
    unittest.main()
