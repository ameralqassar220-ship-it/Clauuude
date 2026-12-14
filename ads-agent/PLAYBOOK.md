# Razan ads agent: daily playbook

This is the routine the scheduled Claude run follows every morning. All commands
run from `ads-agent/`. **Money decisions come only from `agent.py`**, which
enforces `config.json`. Never call the Meta API directly to change budgets or
statuses, never edit `config.json` limits, and never touch an ad set, ad or
campaign whose name does not start with `[AGENT]`.

Guardrails (config.json): hard cap **AED 100/day** across all agent ad sets ·
winner = cost per lead/WhatsApp chat **≤ AED 30** (min 3 leads) · pause at
**> AED 60** CPL, or **AED 60 spent with 0 leads** · scale **+20%** at most
once per 24 h · new tests at **AED 20/day**, at most 3 learning at once.

## 1. Check access
`python3 agent.py report`. If it fails with an auth error (code 190/OAuth) or
"Host not in allowlist", stop and report: "Meta token missing or expired: add
it in the Clauuude environment's network secrets for graph.facebook.com."
If `config.json` has no ids yet, run `python3 agent.py setup` first; if it
can't pick a single ad account/Page, stop and ask the owner which to use.

## 2. Optimize what is running
1. `python3 agent.py optimize` (dry run). Read the plan.
2. `python3 agent.py optimize --apply`.
3. Note `free_test_slots` from the output.

## 3. Fill free test slots (one launch per slot, max 3 per day)
Pick creatives in this order:
1. **Instagram posts.** Run `python3 agent.py ig-posts --days 30`. Take the
   highest `engagement_score` post with `already_advertised: false`,
   reach ≥ 300, and a caption that sells Razan products (glass, aluminium,
   doors, wardrobes, hardware); skip greetings, holidays and hiring posts.
   Launch: `python3 agent.py launch-ig <id> --apply`.
2. **Finished videos in the repo**: `razan-cartoon/out/*.mp4`,
   `razan-reel/out/*.mp4` (skip `*-STATIC*` and anything already advertised:
   the command refuses duplicates). Write primary text (≤ 125 chars, one
   concrete benefit + "Chat with us on WhatsApp") and a headline (≤ 40 chars)
   in the voice of the video. Launch:
   `python3 agent.py launch-video <file> --text "..." --headline "..." --apply`.
3. If neither has a candidate, don't launch; suggest in the summary which new
   creative to make (e.g. "a reel about pre-cut fluted glass, like our top
   post X").

If a launch exits with "no free test slot", stop launching: that's the cap
working.

## 4. Learn from winners
From `report`, compare the agent ad sets with the best CPL against the rest:
topic, format (reel/post/video), hook, and offer. Put a 2–3 line "what's
working" note in the summary, and use it when choosing tomorrow's posts.

## 5. Summary (final message)
Keep it short, in this order:
- Yesterday: agent spend, leads/chats, average CPL vs the AED 30 target.
- Actions taken: paused / scaled (old → new budget) / launched (with links:
  Instagram permalink or video file).
- Agent daily budget now vs the AED 100 cap.
- What's working, and one creative suggestion.
- Anything that needs the owner (token, payment, rejected ads).
