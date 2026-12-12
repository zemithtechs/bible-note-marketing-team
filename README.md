# Bible Note Marketing Team

Separate from the app and website. Open this folder in its own Claude Code window.

Start here: `CLAUDE.md` (rules and team), `strategy/STRATEGY.md` (the plan), `strategy/ICP.md` (who we sell to).

Jobs: `/daily-research`, `/weekly-batch`, `/scout-creators <format>`, `/weekly-report`.

Nothing is posted, sent or paid without the founder's approval. See `strategy/BUDGET.md` and `strategy/CHANNELS.md`.

Open decisions (founder): channels and account names, how posting is done, creator pay numbers, which image and video generator to use for slideshows, GitHub repo name and whether it is private.

## Research data (treg)
The researcher and scout agents get TikTok, Instagram, Pinterest and YouTube data through treg (https://treg.to, source: https://github.com/superdesigndev/treg). Prices are fractions of a cent per call (TikTok keyword search about $0.001, Pinterest search about $0.002).
Setup on a laptop: sign in at treg.to, then in Claude Code run `/mcp` and authenticate treg. For scheduled cloud runs, create a team key at treg.to and save it as the secret `TREG_TOKEN` in the routine's environment (never in the repo).
Check the balance with the treg balance tool before big research jobs. Budget rules: strategy/BUDGET.md.
