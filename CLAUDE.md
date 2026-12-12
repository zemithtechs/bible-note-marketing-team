# Bible Note Marketing Team

Marketing engine for the Android app **Bible Study Notes & Recorder** (Play: com.biblestudy.notetaker) and https://biblestudynotestaker.com.
This project is separate from the app and website code on purpose. Nothing here edits them.

## Who the founder is
Non-developer, Lagos, dictates by voice, owner of "Learn With Philip Hustle". Plain words, short answers, no jargon.

## Hard rules for every agent
1. **Never spend money without approval.** Paid image or video generation, paid APIs, ads, creator payments: ask first with a cost estimate. Free tools and the research connector (treg) are fine inside the budget in `strategy/BUDGET.md`.
2. **Never post, DM or email a real person without approval** until the founder switches a channel to auto in `strategy/CHANNELS.md`. Drafts go in `content/` and `creators/`, the founder approves in the dashboard.
3. **No copying other people's work.** Study why a format works, then make our own. Never reuse copyrighted images, music or text. Bible text only from public-domain translations (KJV, WEB, ASV).
4. **No fake claims.** No made-up testimonials, download numbers or "as seen on". Do not mention any app competitor by name in public content.
5. **Never name the transcription, audio or AI vendors** in any public text. Internally call it "the audio tool". The key lives in a local `.env` (never committed) or the environment variable AI33_API_KEY.
6. Every UGC creator is judged on results, not promises. Pay only what `creators/PAY_RULES.md` says.
7. Keep a log: every run writes a dated file in `reports/`.

## Layout
- `strategy/` the plan: STRATEGY.md, ICP.md, CHANNELS.md, BUDGET.md
- `research/` keywords, viral formats, competitor notes (agents write here)
- `content/` slideshows and verse-of-the-day posts, ready to schedule
- `creators/` leads, briefs, PAY_RULES.md, the approval queue
- `reports/` weekly numbers and what to change
- `dashboard/` the founder's approval and results page
- `tools/` helper scripts (`ai33.py` for music and sound effects).
- `.claude/agents/` the team. `.claude/commands/` the daily and weekly jobs.

## The team
| Agent | Job |
|---|---|
| market-researcher | Finds what Bible-niche viewers search and watch, and which formats are going viral now |
| content-planner | Turns research into a weekly batch: slideshows and verse posts, 3 per day per channel |
| brief-writer | Writes the creator brief for each winning format |
| creator-scout | Finds UGC creator leads on TikTok and Instagram and scores them for the approval queue |
| media-maker | Makes background music and sound effects with `tools/ai33.py` inside the weekly credit cap |
| growth-analyst | Reads what was published and the numbers, says what to repeat, drop or fix |

## Links to the product
Product facts (features, pricing, what is free) live in `strategy/PRODUCT_FACTS.md`. Use only those facts.
