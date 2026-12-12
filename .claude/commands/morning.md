Run the morning job so the dashboard's Today screen is fresh.

Do not post, send, email or pay for anything new without the founder's yes (CLAUDE.md, strategy/BUDGET.md, strategy/CHANNELS.md).

1. Read the newest files in reports/, reports/runs/ and reports/data/, and creators/ if there are leads.
2. Use the market-researcher agent for today's research pass (three audience groups from strategy/ICP.md). Keep inside strategy/BUDGET.md.
3. If a post went live that is not recorded yet, add a line `- Platform: LIVE https://link` to reports/YYYY-MM-DD-publish.md. Only for posts you can confirm.
4. Pick at most 3 things for the founder to do today, from real findings, numbers or waiting approvals. Plain words. Never invent numbers; if a number is missing, say which export is needed.
5. Write reports/runs/YYYY-MM-DD-team-morning.json: {"agent": "team", "date": "YYYY-MM-DD", "status": "ok", "summary": "...", "findings": "...", "spend_usd": 0, "spend_credits": 0, "actions": [{"text": "...", "why": "...", "platform": "..."}]}. Do not repeat the research agent's spend here. No creator names, handles or emails: the repo is public.
6. Run `python tools/dashboard_sync.py`. If it says the dashboard is not connected, say so.
7. Tell the founder in 5 short lines or fewer: what was found, what to do today, money spent.
