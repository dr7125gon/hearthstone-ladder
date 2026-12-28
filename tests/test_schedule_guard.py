import unittest
from schedule_guard import decision, STEP, too_recent
from datetime import datetime, timezone

class GuardTest(unittest.TestCase):
    def test_fail_closed(self):
        self.assertFalse(decision([],lambda _:[],10))
    def test_success(self):
        r=[{"id":9,"status":"completed"}]
        self.assertTrue(decision(r,lambda _:[{"steps":[{"name":STEP,"conclusion":"success"}]}],10))
    def test_failure_after_success(self):
        r=[{"id":9,"status":"completed"},{"id":8,"status":"completed"},{"id":7,"status":"completed"}]
        j={9:"skipped",8:"failure",7:"success"}
        self.assertFalse(decision(r,lambda i:[{"steps":[{"name":STEP,"conclusion":j[i]}]}],10))

    def test_recent_capture_blocks_duplicate(self):
        step={"started_at":"2026-12-28T12:00:00Z"}
        self.assertTrue(too_recent(step,datetime(2026,12,28,12,3,59,tzinfo=timezone.utc)))
        self.assertFalse(too_recent(step,datetime(2026,12,28,12,4,0,tzinfo=timezone.utc)))
