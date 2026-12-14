import json
import os
import random
import unittest

from rules import AdSetStats, AdStats, count_leads, plan

CFG = json.load(open(os.path.join(os.path.dirname(__file__), "config.json")))
P = CFG["agent_prefix"]


def s(id, budget=20, spend=0, leads=0, hours=48, name=None, status="ACTIVE", learning=False):
    return AdSetStats(id, name or f"{P} {id}", status, budget, hours, spend, leads, learning)


def kinds(p):
    return [(a.kind, a.target_id) for a in p.actions]


class Rules(unittest.TestCase):
    def test_pause_zero_lead_spender(self):
        p = plan([s("a", spend=65)], [], CFG)
        self.assertIn(("pause_adset", "a"), kinds(p))

    def test_keep_young_adset(self):
        p = plan([s("a", spend=40)], [], CFG)
        self.assertNotIn(("pause_adset", "a"), kinds(p))

    def test_pause_expensive_cpl(self):
        p = plan([s("a", spend=140, leads=2)], [], CFG)  # CPL 70 > 60
        self.assertIn(("pause_adset", "a"), kinds(p))

    def test_scale_winner_20pct(self):
        p = plan([s("a", budget=20, spend=100, leads=5)], [], CFG)  # CPL 20
        b = [a for a in p.actions if a.kind == "set_budget"][0]
        self.assertEqual(b.new_budget, 24)

    def test_no_scale_inside_cooldown(self):
        p = plan([s("a", spend=100, leads=5, hours=10)], [], CFG)
        self.assertFalse([a for a in p.actions if a.kind == "set_budget"])

    def test_cap_limits_scaling(self):
        # 5 AED headroom: the 12 AED step is cut to 5 (still >= the 5 AED minimum)
        p = plan([s("a", budget=60, spend=100, leads=5), s("b", budget=35, spend=10)], [], CFG)
        self.assertEqual([a.new_budget for a in p.actions if a.kind == "set_budget"], [65])
        self.assertEqual(p.total_budget_after, 100)
        # 3 AED headroom: too small, no change
        p = plan([s("a", budget=60, spend=100, leads=5), s("b", budget=37, spend=10)], [], CFG)
        self.assertFalse([a for a in p.actions if a.kind == "set_budget"])
        self.assertLessEqual(p.total_budget_after, 100)

    def test_manual_adsets_untouched(self):
        p = plan([s("m", spend=500, name="Razan manual campaign")], [], CFG)
        self.assertNotIn(("pause_adset", "m"), kinds(p))

    def test_pause_losing_ad_with_sibling(self):
        ads = [AdStats("x", f"{P} x", "a", "ACTIVE", 70, 0), AdStats("y", f"{P} y", "a", "ACTIVE", 30, 2)]
        p = plan([s("a", spend=100, leads=2)], ads, CFG)
        self.assertIn(("pause_ad", "x"), kinds(p))
        self.assertNotIn(("pause_ad", "y"), kinds(p))

    def test_launch_slots(self):
        p = plan([], [], CFG)
        self.assertEqual(sum(a.kind == "launch_test" for a in p.actions), 3)
        p = plan([s("a", learning=True), s("b", learning=True), s("c", learning=True)], [], CFG)
        self.assertEqual(sum(a.kind == "launch_test" for a in p.actions), 0)

    def test_cap_never_breached_fuzz(self):
        rnd = random.Random(1)
        for _ in range(2000):
            sets = []
            for i in range(rnd.randint(0, 6)):
                sets.append(s(str(i), budget=rnd.choice([5, 10, 20, 30]), spend=rnd.uniform(0, 300),
                              leads=rnd.randint(0, 12), hours=rnd.uniform(0, 72),
                              learning=rnd.random() < .4))
            if sum(x.daily_budget for x in sets) > CFG["max_total_daily_budget"]:
                continue
            self.assertLessEqual(plan(sets, [], CFG).total_budget_after, CFG["max_total_daily_budget"])

    def test_count_leads(self):
        acts = [{"action_type": "lead", "value": "3"}, {"action_type": "onsite_conversion.lead_grouped", "value": "3"},
                {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "4"},
                {"action_type": "link_click", "value": "90"}]
        self.assertEqual(count_leads(acts, CFG), 7)


if __name__ == "__main__":
    unittest.main()
