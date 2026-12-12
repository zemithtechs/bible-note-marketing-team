# Marketing dashboard: build contract

Readers: the four builder agents. The founder is a non-developer: plain words in every label.
Goal shown everywhere: grow installs of Bible Study Notes & Recorder towards 1,000,000 (strategy/STRATEGY.md).

## Stack
Cloudflare Worker `bible-marketing-dashboard` + static assets (dashboard/public) + D1 binding `DB` (schema: migrations/0001_init.sql, do not change without saying so in your report). Plain ES modules, no framework, no build step, no npm runtime dependencies. Target host: marketing.biblestudynotestaker.com. Never touch the main website.

## Secrets (Worker secrets; names only, never print or commit values)
DASHBOARD_PASSWORD, SESSION_SECRET, INGEST_TOKEN, RESEND_API_KEY, EMAIL_FROM, TREG_RESEARCH_TOKEN, TREG_PUBLISH_TOKEN, BUFFER_API_TOKEN
Any may be missing: the feature says so plainly, nothing crashes.

## Auth
Everything (pages, assets except login page, APIs) needs a signed HttpOnly Secure SameSite=Lax session cookie, except POST /api/login and /api/ingest (Bearer INGEST_TOKEN). Use assets `run_worker_first = true`. Fail closed if DASHBOARD_PASSWORD/SESSION_SECRET unset. Rate-limit failed logins. State-changing cookie requests must be same-origin (check Origin). Escape all stored text on render: creator and research text comes from the internet. Links only http(s).

## API (JSON)
- POST /api/login {password} ; POST /api/logout
- GET /api/overview -> {goal:1000000, installs:{latest_total,new_7d,series:[{date,total,new_installs}]}, totals_7d:{posts,views,likes,comments,shares}, platforms:[{platform,followers,followers_change_7d,posts,views,likes,comments,shares,engagement_rate|null,verdict:"growing"|"flat"|"falling"|"not enough data"}], best_posts:[post+latest metrics], actions:[open actions], runs:[latest 10 agent_runs], spend_30d:{usd,credits}, updated_at}
- GET /api/posts (each with latest metrics) | /api/research | /api/sounds | /api/creators | /api/briefs | /api/runs | /api/actions | /api/docs : returns {items:[rows as in schema]}
- PATCH /api/creators/:id {status?,email?,notes?,draft_subject?,draft_body?}. status: proposed, approved, contacted, replied, hired, rejected
- POST /api/creators/:id/send {subject,body,confirm:true} -> sends ONE email by Resend. Only if status is approved, email present, EMAIL_FROM and RESEND_API_KEY set; append a one-line opt-out; record in emails; set contacted. Never bulk, never automatic, no double send (refuse if already contacted unless {resend:true}).
- PATCH /api/actions/:id {status:"done"|"open"}
- POST /api/installs {date,total?,new_installs?,note?} (manual entry from Play Console)
- POST /api/refresh -> run collectors now (at most once per hour)
- POST /api/ingest {table, rows:[...]} table in posts, post_metrics, account_metrics, installs, research, sounds, creators, briefs, agent_runs, actions, docs. Upsert by primary key, column whitelist. For creators an upsert must NOT overwrite status, email edits, drafts or contacted_at of an existing row.

## File ownership (edit only yours)
- A backend: src/index.js, src/api.js, src/auth.js, src/email.js, wrangler.toml, package.json. index.js exports fetch and scheduled; scheduled and /api/refresh call `collect(env)` imported from ./collect.js.
- B frontend: public/** (index.html, login.html, css, js). Screens: Today (morning view: goal, what agents found, actions to take), Platforms (growth and engagement, which to improve), Posts, What works (strategy and research), Sounds (with copy/open links), Creators (pipeline, edit draft, approve, send with a confirm step), Briefs, Team (agents, their jobs and runs), Spend, Add installs. Good on a phone. Honest empty states. No invented numbers.
- C collectors: src/collect.js exporting `async collect(env)` -> {ok, results:[{source,ok,detail}]}: daily metrics for TikTok @biblestudynote, Facebook Page 386228331243143, Pinterest pins; write post_metrics/account_metrics/posts, one agent_runs row (agent "collector") with spend; write simple rule-based actions. Cap treg spend at $0.02 per run. Each source fails independently.
- D agent hookup: tools/dashboard_sync.py (reads DASHBOARD_URL and INGEST_TOKEN from env or .env; pushes repo files: research/, reports/, creators/ leads and briefs, strategy/, README, agent definitions, published.json posts; idempotent ids; `--dry-run`), .claude/agents/*.md and .claude/commands/*.md (each run ends by syncing an agent_runs row and findings; creator-scout covers TikTok, Instagram, YouTube, Facebook and records only publicly listed business emails), a new .claude/commands/morning.md.

## Rules for all builders
No deploy, no git commit or push, no emails, no social posts, no paid generation. Never print secrets. Creator personal data never goes into git (the repo is public).

## Known facts
Posts live 2026-12-12: see reports/2026-12-12-publish.md and content/slideshows/2026-12-12-birth-of-jesus/published.json.
