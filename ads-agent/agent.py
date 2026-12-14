#!/usr/bin/env python3
"""Razan autonomous Meta ads agent - command line.

  python3 agent.py setup                 find ad account / Page / Instagram ids
  python3 agent.py ig-posts [--days 30]  rank recent Instagram posts (ad seeds)
  python3 agent.py report                performance of every ad set, last N days
  python3 agent.py optimize [--apply]    pause losers, scale winners (dry run by default)
  python3 agent.py launch-ig MEDIA_ID [--apply]
  python3 agent.py launch-video FILE --text "..." --headline "..." [--apply]

Every write goes through rules.plan(), which enforces the hard budget cap in
config.json. Only ad sets/ads whose names start with the agent prefix are ever
changed; everything else is read-only.
"""
import argparse
import datetime as dt
import json
import mimetypes
import os
import sys
import time
import urllib.request
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meta import Meta, MetaError  # noqa: E402
import rules  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.path.join(HERE, "config.json")


def load_cfg():
    with open(CFG_PATH) as f:
        return json.load(f)


def need(cfg, *keys):
    missing = [k for k in keys if not cfg.get(k)]
    if missing:
        sys.exit(f"config.json is missing {', '.join(missing)} - run: python3 agent.py setup")


def act(cfg):
    return "act_" + cfg["ad_account_id"].removeprefix("act_")


def out(obj):
    print(json.dumps(obj, indent=2, ensure_ascii=False))


def hours_since(ts):
    t = dt.datetime.strptime(ts, "%Y-%m-%dT%H:%M:%S%z")
    return (dt.datetime.now(dt.timezone.utc) - t).total_seconds() / 3600


# ---------------------------------------------------------------- setup
def cmd_setup(m, cfg, a):
    me = m.get("me", fields="id,name")
    accounts = m.get_all("me/adaccounts", fields="account_id,name,currency,account_status")
    pages = m.get_all("me/accounts", fields="id,name,instagram_business_account{id,username}")
    found = {"token_user": me, "ad_accounts": accounts, "pages": pages}
    changed = False
    if not cfg["ad_account_id"] and len(accounts) == 1:
        cfg["ad_account_id"], changed = accounts[0]["account_id"], True
    if not cfg["page_id"] and len(pages) == 1:
        cfg["page_id"], changed = pages[0]["id"], True
        ig = pages[0].get("instagram_business_account")
        if ig and not cfg["instagram_user_id"]:
            cfg["instagram_user_id"] = ig["id"]
    if changed:
        with open(CFG_PATH, "w") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
            f.write("\n")
        found["config_updated"] = {k: cfg[k] for k in ("ad_account_id", "page_id", "instagram_user_id")}
    else:
        found["note"] = "Several (or no) accounts/pages: fill the ids into config.json by hand."
    out(found)


# ---------------------------------------------------------------- instagram
def used_media_ids(m, cfg):
    ads = m.get_all(f"{act(cfg)}/ads", fields="name", limit=1000)
    return {n.split("IG ")[-1].split()[0] for n in (x["name"] for x in ads)
            if n.startswith(cfg["agent_prefix"]) and "IG " in n}


def cmd_ig_posts(m, cfg, a):
    need(cfg, "instagram_user_id", "ad_account_id")
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=a.days)
    media = m.get_all(f"{cfg['instagram_user_id']}/media", limit=60,
                      fields="id,caption,media_type,media_product_type,permalink,timestamp,"
                             "like_count,comments_count,thumbnail_url,media_url")
    used = used_media_ids(m, cfg)
    rows = []
    for p in media:
        if dt.datetime.strptime(p["timestamp"], "%Y-%m-%dT%H:%M:%S%z") < since:
            continue
        ins = {}
        try:
            metrics = "reach,saved,shares,total_interactions" + (
                ",views" if p.get("media_product_type") == "REELS" else "")
            for r in m.get(f"{p['id']}/insights", metric=metrics).get("data", []):
                ins[r["name"]] = r["values"][0]["value"] if r.get("values") else r.get("total_value", {}).get("value")
        except MetaError as e:
            ins["error"] = str(e)[:120]
        reach = ins.get("reach") or 0
        inter = ins.get("total_interactions") or (p.get("like_count", 0) + p.get("comments_count", 0))
        # saves and shares signal buying intent more than likes
        score = (inter + 2 * (ins.get("saved") or 0) + 3 * (ins.get("shares") or 0)) / max(reach, 1)
        rows.append({"id": p["id"], "type": p.get("media_product_type") or p.get("media_type"),
                     "date": p["timestamp"][:10], "permalink": p["permalink"],
                     "caption": (p.get("caption") or "")[:160], "reach": reach,
                     "interactions": inter, "saved": ins.get("saved"), "shares": ins.get("shares"),
                     "views": ins.get("views"), "engagement_score": round(score, 4),
                     "already_advertised": p["id"] in used})
    rows.sort(key=lambda r: r["engagement_score"], reverse=True)
    out(rows)


# ---------------------------------------------------------------- performance
def fetch_state(m, cfg):
    need(cfg, "ad_account_id")
    preset = {7: "last_7d", 30: "last_30d"}.get(cfg["lookback_days"], "last_7d")
    ins = {}
    for level in ("adset", "ad"):
        for r in m.get_all(f"{act(cfg)}/insights", level=level, date_preset=preset,
                           fields=f"{level}_id,{level}_name,spend,actions", limit=1000):
            ins[r[f"{level}_id"]] = (float(r.get("spend", 0)), rules.count_leads(r.get("actions"), cfg))
    adsets = []
    for s in m.get_all(f"{act(cfg)}/adsets", limit=500,
                       fields="id,name,effective_status,daily_budget,updated_time,learning_stage_info"):
        spend, leads = ins.get(s["id"], (0.0, 0))
        adsets.append(rules.AdSetStats(
            id=s["id"], name=s["name"], status=s.get("effective_status", ""),
            daily_budget=int(s.get("daily_budget") or 0) / 100,
            hours_since_update=hours_since(s["updated_time"]), spend=spend, leads=leads,
            in_learning=(s.get("learning_stage_info") or {}).get("status") == "LEARNING"))
    ads = []
    for d in m.get_all(f"{act(cfg)}/ads", limit=1000, fields="id,name,adset_id,effective_status"):
        spend, leads = ins.get(d["id"], (0.0, 0))
        ads.append(rules.AdStats(d["id"], d["name"], d["adset_id"],
                                 d.get("effective_status", ""), spend, leads))
    return adsets, ads


def cmd_report(m, cfg, a):
    adsets, ads = fetch_state(m, cfg)
    rows = [{"adset": s.name, "id": s.id, "owner": "agent" if rules.is_agent(s.name, cfg) else "manual",
             "status": s.status, "daily_budget": s.daily_budget, "spend": round(s.spend, 2),
             "leads": s.leads, "cpl": round(s.cpl, 2) if s.cpl else None, "learning": s.in_learning}
            for s in adsets if s.spend or s.status == "ACTIVE"]
    rows.sort(key=lambda r: (r["cpl"] is None, r["cpl"] or 0))
    out({"window_days": cfg["lookback_days"], "currency": cfg["currency"],
         "target_cpl": cfg["target_cpl"], "adsets": rows})


def cmd_optimize(m, cfg, a):
    adsets, ads = fetch_state(m, cfg)
    p = rules.plan(adsets, ads, cfg)
    done = []
    for x in p.actions:
        if x.kind == "launch_test":
            continue  # launches need a creative: the agent calls launch-ig / launch-video
        if a.apply:
            if x.kind in ("pause_adset", "pause_ad"):
                m.post(x.target_id, status="PAUSED")
            elif x.kind == "set_budget":
                m.post(x.target_id, daily_budget=str(int(round(x.new_budget * 100))))
        done.append(vars(x))
    out({"applied": a.apply, "actions": done, "notes": p.notes,
         "free_test_slots": sum(1 for x in p.actions if x.kind == "launch_test"),
         "agent_daily_budget_after": p.total_budget_after,
         "cap": cfg["max_total_daily_budget"]})


# ---------------------------------------------------------------- launching
def launch_guard(m, cfg):
    """Re-check the cap with live data right before spending more."""
    adsets, ads = fetch_state(m, cfg)
    p = rules.plan(adsets, ads, cfg)
    if not any(x.kind == "launch_test" for x in p.actions):
        sys.exit(json.dumps({"launched": False, "reason":
                 f"no free test slot or under AED {cfg['test_daily_budget']} headroom "
                 f"below the AED {cfg['max_total_daily_budget']}/day cap", "notes": p.notes}))


def agent_campaign(m, cfg):
    name = f"{cfg['agent_prefix']} WhatsApp chats - UAE"
    for c in m.get_all(f"{act(cfg)}/campaigns", fields="id,name,effective_status"):
        if c["name"] == name and c["effective_status"] in ("ACTIVE", "PAUSED"):
            if c["effective_status"] == "PAUSED":
                m.post(c["id"], status="ACTIVE")
            return c["id"]
    return m.post(f"{act(cfg)}/campaigns", name=name, objective="OUTCOME_ENGAGEMENT",
                  special_ad_categories=[], status="ACTIVE",
                  is_adset_budget_sharing_enabled="false")["id"]


def new_adset(m, cfg, campaign_id, label):
    return m.post(f"{act(cfg)}/adsets",
                  name=f"{cfg['agent_prefix']} {label} {dt.date.today():%Y-%m-%d}",
                  campaign_id=campaign_id, status="ACTIVE",
                  daily_budget=str(int(cfg["test_daily_budget"] * 100)),
                  billing_event="IMPRESSIONS", optimization_goal="CONVERSATIONS",
                  bid_strategy="LOWEST_COST_WITHOUT_CAP", destination_type="WHATSAPP",
                  promoted_object={"page_id": cfg["page_id"],
                                   "whatsapp_phone_number": cfg["whatsapp_number"]},
                  targeting={"geo_locations": {"countries": cfg["target_countries"]},
                             "age_min": 25,
                             "targeting_automation": {"advantage_audience": 1}})["id"]


WHATSAPP_CTA = {"type": "WHATSAPP_MESSAGE", "value": {"app_destination": "WHATSAPP"}}


def cmd_launch_ig(m, cfg, a):
    need(cfg, "ad_account_id", "page_id", "instagram_user_id")
    if a.media_id in used_media_ids(m, cfg):
        sys.exit(f"Instagram post {a.media_id} is already advertised by the agent.")
    plan = {"campaign": "[AGENT] WhatsApp chats - UAE", "adset_budget": cfg["test_daily_budget"],
            "creative": f"Instagram post {a.media_id}", "cta": "WhatsApp"}
    if not a.apply:
        return out({"dry_run": True, "would_launch": plan})
    launch_guard(m, cfg)
    cid = agent_campaign(m, cfg)
    sid = new_adset(m, cfg, cid, f"IG {a.media_id}")
    cr = m.post(f"{act(cfg)}/adcreatives", name=f"{cfg['agent_prefix']} IG {a.media_id}",
                object_id=cfg["page_id"], instagram_user_id=cfg["instagram_user_id"],
                source_instagram_media_id=a.media_id, call_to_action=WHATSAPP_CTA)["id"]
    ad = m.post(f"{act(cfg)}/ads", name=f"{cfg['agent_prefix']} IG {a.media_id}",
                adset_id=sid, creative={"creative_id": cr}, status="ACTIVE")["id"]
    out({"launched": True, "campaign_id": cid, "adset_id": sid, "creative_id": cr, "ad_id": ad, **plan})


def upload_video(m, cfg, path):
    boundary = uuid.uuid4().hex
    with open(path, "rb") as f:
        blob = f.read()
    ctype = mimetypes.guess_type(path)[0] or "video/mp4"
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"source\"; "
            f"filename=\"{os.path.basename(path)}\"\r\nContent-Type: {ctype}\r\n\r\n").encode() \
        + blob + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(m.base + f"{act(cfg)}/advideos", data=body, method="POST", headers={
        "Authorization": f"Bearer {m.token}", "Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=600) as r:
        vid = json.loads(r.read())["id"]
    for _ in range(60):  # wait for Meta to process it
        v = m.get(vid, fields="status,picture")
        if v.get("status", {}).get("video_status") == "ready" and v.get("picture"):
            return vid, v["picture"]
        time.sleep(10)
    raise MetaError(f"video {vid} not ready after 10 minutes")


def cmd_launch_video(m, cfg, a):
    need(cfg, "ad_account_id", "page_id")
    label = os.path.splitext(os.path.basename(a.file))[0][:40]
    if any(x["name"] == f"{cfg['agent_prefix']} VID {label}"
           for x in m.get_all(f"{act(cfg)}/ads", fields="name", limit=1000)):
        sys.exit(f"Video {label} is already advertised by the agent.")
    plan = {"campaign": "[AGENT] WhatsApp chats - UAE", "adset_budget": cfg["test_daily_budget"],
            "video": a.file, "primary_text": a.text, "headline": a.headline, "cta": "WhatsApp"}
    if not a.apply:
        return out({"dry_run": True, "would_launch": plan})
    launch_guard(m, cfg)
    vid, thumb = upload_video(m, cfg, a.file)
    cid = agent_campaign(m, cfg)
    sid = new_adset(m, cfg, cid, f"VID {label}")
    story = {"page_id": cfg["page_id"],
             "video_data": {"video_id": vid, "image_url": thumb, "message": a.text,
                            "title": a.headline, "call_to_action": WHATSAPP_CTA}}
    if cfg.get("instagram_user_id"):
        story["instagram_user_id"] = cfg["instagram_user_id"]
    cr = m.post(f"{act(cfg)}/adcreatives", name=f"{cfg['agent_prefix']} VID {label}",
                object_story_spec=story)["id"]
    ad = m.post(f"{act(cfg)}/ads", name=f"{cfg['agent_prefix']} VID {label}",
                adset_id=sid, creative={"creative_id": cr}, status="ACTIVE")["id"]
    out({"launched": True, "video_id": vid, "campaign_id": cid, "adset_id": sid,
         "creative_id": cr, "ad_id": ad, **plan})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("setup")
    s = sub.add_parser("ig-posts"); s.add_argument("--days", type=int, default=30)
    sub.add_parser("report")
    s = sub.add_parser("optimize"); s.add_argument("--apply", action="store_true")
    s = sub.add_parser("launch-ig"); s.add_argument("media_id"); s.add_argument("--apply", action="store_true")
    s = sub.add_parser("launch-video"); s.add_argument("file"); s.add_argument("--text", required=True)
    s.add_argument("--headline", required=True); s.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    cfg = load_cfg()
    m = Meta(cfg["graph_version"])
    try:
        globals()["cmd_" + a.cmd.replace("-", "_")](m, cfg, a)
    except MetaError as e:
        sys.exit(f"Meta API error: {e}")


if __name__ == "__main__":
    main()
