import unittest
from unittest.mock import MagicMock, patch

import publish_to_play


class PlayIconTests(unittest.TestCase):
    @patch("publish_to_play.publish_track_release")
    @patch("publish_to_play.AuthorizedSession")
    @patch("publish_to_play.google.auth.default")
    @patch("publish_to_play.PACKAGE_NAME", "com.paypulse.live")
    @patch("sys.argv", ["publish_to_play.py", "--publish-closed-test"])
    def test_live_closed_test_promotes_latest_completed_internal_release(
        self, auth, authorized_session, publish
    ):
        auth.return_value = (MagicMock(), None)
        session = authorized_session.return_value
        session.post.return_value.json.return_value = {"id": "edit"}
        internal = MagicMock()
        internal.json.return_value = {"releases": [
            {"name": "1.0.19", "status": "completed", "versionCodes": ["1000019"]},
        ]}
        alpha = MagicMock(status_code=200)
        alpha.json.return_value = {"releases": [{"versionCodes": ["1000016"]}]}
        session.get.side_effect = [internal, alpha]

        publish_to_play.main()

        publish.assert_called_once_with(
            session,
            "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.paypulse.live/edits",
            "edit", "alpha", "1.0.19", "1000019", status="completed",
        )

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
