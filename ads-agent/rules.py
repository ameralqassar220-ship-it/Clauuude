"""Deterministic money rules for the Razan ads agent.

Pure functions only (no network) so they can be unit-tested. The LLM agent may
choose WHAT to advertise, but every pause / scale / launch decision and the
total-budget cap come from here.
"""
from dataclasses import dataclass, field


@dataclass
class AdSetStats:
    id: str
    name: str
    status: str               # ACTIVE / PAUSED / ...
    daily_budget: float       # AED (major units)
    hours_since_update: float
    spend: float = 0.0        # AED in the lookback window
    leads: int = 0
    in_learning: bool = False

    @property
    def cpl(self):
        return self.spend / self.leads if self.leads else None


@dataclass
class AdStats:
    id: str
    name: str
    adset_id: str
    status: str
    spend: float = 0.0
    leads: int = 0


@dataclass
class Action:
    kind: str                 # pause_adset / pause_ad / set_budget / launch_test
    target_id: str = ""
    name: str = ""
    new_budget: float = 0.0
    reason: str = ""


@dataclass
class Plan:
    actions: list = field(default_factory=list)
    notes: list = field(default_factory=list)
    total_budget_after: float = 0.0


def is_agent(name, cfg):
    return name.startswith(cfg["agent_prefix"])


def count_leads(actions, cfg):
    """Sum the lead-type actions of one Meta insights row (no double counting of
    overlapping types: take the max of lead-form types, plus messaging starts)."""
    by_type = {a["action_type"]: float(a.get("value", 0)) for a in (actions or [])}
    form = max([by_type.get(t, 0) for t in cfg["lead_action_types"]
                if "messaging" not in t] or [0])
    chats = sum(by_type.get(t, 0) for t in cfg["lead_action_types"] if "messaging" in t)
    return int(form + chats)


def plan(adsets, ads, cfg):
    """Return the day's actions for agent-owned ad sets and ads."""
    p = Plan()
    mine = [a for a in adsets if is_agent(a.name, cfg) and a.status == "ACTIVE"]
    budget = {a.id: a.daily_budget for a in mine}
    judge = cfg["min_spend_to_judge"]

    # 1. Pause losing ad sets.
    for a in mine:
        if a.spend >= judge and a.leads == 0:
            p.actions.append(Action("pause_adset", a.id, a.name,
                                    reason=f"AED {a.spend:.0f} spent, 0 leads"))
            budget.pop(a.id)
        elif a.leads and a.spend >= judge and a.cpl > cfg["kill_cpl"]:
            p.actions.append(Action("pause_adset", a.id, a.name,
                                    reason=f"CPL AED {a.cpl:.0f} > kill AED {cfg['kill_cpl']}"))
            budget.pop(a.id)

    # 2. Pause losing ads inside ad sets that keep at least one other active ad.
    live = [d for d in ads if d.status == "ACTIVE" and d.adset_id in budget
            and is_agent(d.name, cfg)]
    for d in live:
        siblings = [x for x in live if x.adset_id == d.adset_id and x.id != d.id]
        if siblings and d.spend >= judge and d.leads == 0:
            p.actions.append(Action("pause_ad", d.id, d.name,
                                    reason=f"AED {d.spend:.0f} spent, 0 leads"))

    # 3. Scale winners, best CPL first, inside the hard cap.
    cap = cfg["max_total_daily_budget"]
    winners = sorted(
        [a for a in mine if a.id in budget and a.leads >= cfg["min_leads_to_scale"]
         and a.cpl <= cfg["target_cpl"]],
        key=lambda a: a.cpl)
    for a in winners:
        if a.hours_since_update < cfg["min_hours_between_budget_changes"]:
            p.notes.append(f"{a.name}: winner (CPL AED {a.cpl:.0f}) but changed "
                           f"{a.hours_since_update:.0f}h ago - waiting")
            continue
        headroom = cap - sum(budget.values())
        want = round(a.daily_budget * cfg["scale_step_pct"] / 100, 2)
        inc = min(want, headroom)
        # a full 20% step is always worth taking; a step cut short by the cap
        # only if it is still meaningful
        if inc <= 0 or (inc < want and inc < cfg["min_budget_increase"]):
            p.notes.append(f"{a.name}: winner but only AED {headroom:.0f} headroom under "
                           f"the AED {cap} cap")
            continue
        budget[a.id] = round(a.daily_budget + inc, 2)
        p.actions.append(Action("set_budget", a.id, a.name, budget[a.id],
                                reason=f"CPL AED {a.cpl:.0f} <= target AED "
                                       f"{cfg['target_cpl']} on {a.leads} leads"))

    # 4. Room for new tests?
    learning = sum(1 for a in mine if a.id in budget and a.in_learning)
    slots = cfg["max_tests_in_learning"] - learning
    while slots > 0 and cap - sum(budget.values()) >= cfg["test_daily_budget"]:
        key = f"new{slots}"
        budget[key] = cfg["test_daily_budget"]
        p.actions.append(Action("launch_test", new_budget=cfg["test_daily_budget"],
                                reason="free test slot and budget headroom"))
        slots -= 1

    p.total_budget_after = round(sum(budget.values()), 2)
    assert p.total_budget_after <= cap + 1e-6, "budget cap breached"
    return p
