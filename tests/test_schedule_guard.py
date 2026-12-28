import unittest
from schedule_guard import decision, STEP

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
