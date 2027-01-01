import unittest
from schedule_guard import decision, STEP, too_recent
from datetime import datetime, timezone

NOW = datetime(2026,12,28,12,5,0,tzinfo=timezone.utc)

class GuardTest(unittest.TestCase):
    def test_no_prior_capture_allows_collection(self):
        self.assertTrue(decision([],lambda _:[],10,NOW))

    def test_success(self):
        r=[{"id":9,"status":"completed"}]
        self.assertTrue(decision(r,lambda _:[{"steps":[{"name":STEP,"conclusion":"success","started_at":"2026-12-28T12:00:00Z"}]}],10,NOW))

    def test_failure_after_success_allows_next_interval(self):
        r=[{"id":9,"status":"completed"},{"id":8,"status":"completed"},{"id":7,"status":"completed"}]
        j={9:"skipped",8:"failure",7:"success"}
        self.assertTrue(decision(r,lambda i:[{"steps":[{"name":STEP,"conclusion":j[i],"started_at":"2026-12-28T12:00:00Z"}]}],10,NOW))

    def test_recent_attempt_skips_duplicate_even_after_failure(self):
        r=[{"id":9,"status":"completed"}]
        for conclusion in ("success","failure","cancelled","timed_out"):
            with self.subTest(conclusion=conclusion):
                self.assertFalse(decision(r,lambda _:[{"steps":[{"name":STEP,"conclusion":conclusion,"started_at":"2026-12-28T12:03:00Z"}]}],10,NOW))

    def test_recent_capture_blocks_duplicate(self):
        step={"started_at":"2026-12-28T12:00:00Z"}
        self.assertTrue(too_recent(step,datetime(2026,12,28,12,3,59,tzinfo=timezone.utc)))
        self.assertFalse(too_recent(step,datetime(2026,12,28,12,4,0,tzinfo=timezone.utc)))

    def test_regional_guard_does_not_use_other_region(self):
        runs = [{"id": 9, "status": "completed"}]
        jobs = [{"name": "capture (EU)", "steps": [{"name": "Collect regional snapshot", "conclusion": "success", "started_at": "2026-12-28T12:03:00Z"}]},
                {"name": "capture (US)", "steps": [{"name": "Collect regional snapshot", "conclusion": "failure", "started_at": "2026-12-28T12:00:00Z"}]}]
        self.assertFalse(decision(runs, lambda _: jobs, 10, NOW, region="EU"))
        self.assertTrue(decision(runs, lambda _: jobs, 10, NOW, region="US"))
