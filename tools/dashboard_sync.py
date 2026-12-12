#!/usr/bin/env python3
"""Send the team's files to the marketing dashboard (POST /api/ingest). Standard library only.

  python tools/dashboard_sync.py --dry-run   show what would be sent; no network, no keys needed
  python tools/dashboard_sync.py             send it

Needs DASHBOARD_URL and INGEST_TOKEN (environment or .env). Safe to run again and again:
every row has a fixed id, so a second run updates rows instead of adding copies.

Agents add their work by writing one file per run, reports/runs/YYYY-MM-DD-agent-job.json:
  {"agent": "market-researcher", "date": "YYYY-MM-DD", "status": "ok|partial|failed",
   "summary": "...", "findings": "...", "spend_usd": 0, "spend_credits": 0,
   "actions": [{"text": "...", "why": "...", "platform": "tiktok"}]}
reports/ is in a public repo: never put creator names, handles or emails in these files.
"""
import argparse
import csv
import datetime
import json
import os
import pathlib
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
BATCH = 50
PLATFORMS = {"tiktok": "TikTok", "instagram": "Instagram", "youtube": "YouTube",
             "facebook": "Facebook", "pinterest": "Pinterest"}

# Work done before the team wrote run files. Only what the files of 2026-12-12 say.
# The files do not name who did each job, so each row is filed under the matching role.
BACKFILL_RUNS = [
    {"id": "run:2026-12-12-research-birth-of-jesus", "agent": "market-researcher", "status": "ok",
     "summary": "Research for the birth of Jesus verse post: 4 TikTok keyword searches, 78 unique videos.",
     "findings": "Share-ask hooks went furthest; small accounts did well with one short verse and one warm line; "
                 "day-by-day series give a reason to come back. Limit: the data does not reliably show which "
                 "results are slideshows. See reports/2026-12-12-research-birth-of-jesus.md.",
     "spend_usd": 0.004},
    {"id": "run:2026-12-12-tiktok-sounds", "agent": "market-researcher", "status": "ok",
     "summary": "Ranked list of Christian TikTok sounds from 14 Christian and Christmas searches.",
     "findings": "Sounds were not listened to; play each before using. Some counts may be inflated. "
                 "Spend shown is the day's research total (about $0.015) minus the $0.004 research run.",
     "spend_usd": 0.011},
    {"id": "run:2026-12-12-birth-of-jesus-slideshow", "agent": "content-planner", "status": "ok",
     "summary": "Made the test post: 4-slide birth of Jesus slideshow (Luke 2:11 KJV), captions and a Pinterest pin.",
     "findings": "Hook: Send this to someone who needs good news today. App shown on slide 3."},
    {"id": "run:2026-12-12-music", "agent": "media-maker", "status": "partial",
     "summary": "Asked for 2 music tracks (nativity piano lullaby, soft Christmas lullaby).",
     "findings": "Both jobs were still unfinished on 2026-12-12. Their ids are in content/audio/TRACKS.md "
                 "so they can be fetched later without paying again.",
     "spend_credits": 7200},
    {"id": "run:2026-12-12-publish", "agent": "team", "status": "ok",
     "summary": "First test post live on Pinterest, TikTok and Facebook.",
     "findings": "TikTok went live on the second try with no sound chosen; the Facebook 4-photo post has no music. "
                 "See reports/2026-12-12-publish.md."},
]


def warn(msg):
    print("warning: " + msg, file=sys.stderr)


def read(path):
    return path.read_text(encoding="utf-8-sig", errors="replace")


def rel(path):
    return path.relative_to(ROOT).as_posix()


def file_date(path):
    """Date in the file name, else the day the file last changed."""
    m = re.match(r"\d{4}-\d{2}-\d{2}", path.name)
    return m.group(0) if m else modified(path)[:10]


def modified(path):
    t = datetime.datetime.fromtimestamp(path.stat().st_mtime, datetime.timezone.utc)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def heading(text, fallback):
    m = re.search(r"^#\s+(.+)$", text, re.M)
    return m.group(1).strip() if m else fallback


def first_line(text):
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith(("#", "|", "---", "```")):
            return line[:300]
    return ""


def clean(row):
    """Leave out empty values so a sync never blanks a column the dashboard already has."""
    return {k: v for k, v in row.items() if v not in (None, "")}


def number(value):
    """'6,154,385', '12k', '1.2M' -> int; anything else -> None."""
    m = re.fullmatch(r"\s*([\d,]*\.?\d+)\s*([kKmM]?)\s*", str(value or ""))
    if not m:
        return None
    n = float(m.group(1).replace(",", ""))
    return int(round(n * {"": 1, "k": 1000, "m": 1000000}[m.group(2).lower()]))


def web_url(value):
    value = (value or "").strip()
    return value if value.startswith(("https://", "http://")) else None


# ---------- collectors: each returns a list of rows ----------

def research_rows():
    files = sorted((ROOT / "research").glob("*.md")) + sorted((ROOT / "reports").glob("*-research-*.md"))
    rows = []
    for f in files:
        text = read(f)
        name = f.stem.lower()
        kind = next((k for k in ("sounds", "keywords", "formats", "competitor") if k in name), "research")
        rows.append(clean({"id": "research:" + rel(f), "date": file_date(f), "kind": kind,
                           "title": heading(text, f.stem), "summary": first_line(text),
                           "body_md": text, "source_file": rel(f)}))
    return rows


def sound_rows():
    rows = {}
    line_re = re.compile(r"^\|\s*(\d+)\s*\|\s*\[(.+?)\]\((https?://[^)\s]+)\)\s*\|\s*(.*?)\s*\|\s*([\d,.kKmM]+)\s*\|")
    # Oldest first, so a newer list replaces the numbers of an older one.
    for f in sorted((ROOT / "research").glob("*sounds*.md")):
        day = file_date(f)
        for line in read(f).splitlines():
            m = line_re.match(line.strip())
            if not m:
                continue
            rank, title, url, author, uses = m.groups()
            tail = re.search(r"(\d+)$", url.rstrip("/"))
            sid = "sound:" + (tail.group(1) if tail else url)
            rows[sid] = clean({"id": sid, "title": title, "author": author, "url": url, "uses": number(uses),
                               "note": f"#{rank} in the {day} search. Not listened to yet: play it before using.",
                               "updated_at": day})
    return list(rows.values())


def platform_and_id(url):
    host = urllib.parse.urlparse(url).netloc.lower()
    platform = next((p for p in PLATFORMS if p in host), None)
    if not platform and "youtu.be" in host:
        platform = "youtube"
    parts = [p for p in urllib.parse.urlparse(url).path.split("/") if p]
    query = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    ext = query.get("v", [parts[-1] if parts else ""])[0]
    return platform, ext


def slideshow_info(folder):
    """What the slideshow folder says about its post."""
    info = {"published": {}, "text": ""}
    pub = folder / "published.json"
    if pub.exists():
        try:
            info["published"] = json.loads(read(pub))
        except ValueError:
            warn(f"{rel(pub)} is not valid JSON, skipped")
    text = "\n".join(read(f) for f in sorted(folder.glob("*.md")))
    info["text"] = text
    title = heading(text, folder.name)
    info["topic"] = re.sub(r"\s*\([^)]*\)\s*$", "", title)
    hook = re.search(r'Hook:\s*"([^"]+)"', text)
    info["hook"] = hook.group(1) if hook else None
    pin = re.search(r"^## Pinterest\s*\nTitle:\s*(.+)$", text, re.M)
    info["pin_title"] = pin.group(1).strip() if pin else None
    return info


def post_row(platform, ext, url, info, extra):
    entry = info.get("published", {}).get(platform, {}) if info else {}
    info = info or {}
    # Facebook's own id is PAGEID_POSTID; prefer it when it matches the link.
    if platform == "facebook" and str(entry.get("id", "")).endswith("_" + ext):
        ext = entry["id"]
    sent_at = entry.get("dueAt") if entry.get("status") == "sent" else None
    row = {"id": f"{platform}:{ext}", "platform": platform, "url": url, "external_id": ext,
           "title": info.get("pin_title") if platform == "pinterest" else info.get("hook"),
           "format": {"pinterest": "verse pin", "facebook": "photo post"}.get(platform, "slideshow") if info else None,
           "hook": info.get("hook") if platform != "pinterest" else None,
           "topic": info.get("topic"), "published_at": sent_at, "status": "live"}
    row.update({k: v for k, v in extra.items() if v})
    return clean(row)


def post_rows():
    posts = {}
    folders = sorted(p for p in (ROOT / "content" / "slideshows").glob("*") if p.is_dir())
    # 1. "- Platform: LIVE ... https://..." lines in the publish reports.
    for report in sorted((ROOT / "reports").glob("*-publish*.md")):
        day = file_date(report)
        same_day = [f for f in folders if f.name.startswith(day)]
        info = slideshow_info(same_day[0]) if len(same_day) == 1 else None
        for line in read(report).splitlines():
            m = re.match(r"-\s*(\w+):\s*LIVE\b.*?(https://\S+)", line.strip())
            if not m or m.group(1).lower() not in PLATFORMS:
                continue
            platform, url = m.group(1).lower(), m.group(2).rstrip(").,")
            sound = "none chosen" if "no sound" in line else "no music" if "no music" in line else None
            row = post_row(platform, platform_and_id(url)[1], url, info, {"sound": sound})
            row.setdefault("published_at", day)
            posts[row["id"]] = row
    # 2. published.json entries that carry their own "url".
    for folder in folders:
        info = slideshow_info(folder)
        for platform, entry in info["published"].items():
            platform = platform.lower()
            url = web_url(entry.get("url")) if isinstance(entry, dict) else None
            if platform not in PLATFORMS or not url:
                continue
            extra = {k: entry.get(k) for k in ("title", "format", "hook", "topic", "sound", "published_at")}
            row = post_row(platform, platform_and_id(url)[1], url, info, extra)
            row.setdefault("published_at", file_date(folder))
            posts[row["id"]] = {**posts.get(row["id"], {}), **row}
    return list(posts.values())


def creator_rows():
    """creators/leads.csv (private, git-ignored). Extra columns are kept inside notes."""
    path = ROOT / "creators" / "leads.csv"
    if not path.exists():
        return []
    known = ("handle", "platform", "url", "followers", "avg_views", "score", "fit", "email",
             "notes", "draft_subject", "draft_body", "added_at", "status")
    rows = {}
    with path.open(encoding="utf-8-sig", newline="") as fh:
        for n, raw in enumerate(csv.DictReader(fh), start=2):
            lead = {(k or "").strip().lower().replace(" ", "_"): (v or "").strip()
                    for k, v in raw.items() if k and isinstance(v, str)}
            handle = lead.get("handle", "").lstrip("@")
            platform = lead.get("platform", "").lower()
            if not handle or platform not in PLATFORMS:
                warn(f"creators/leads.csv line {n}: needs a handle and a known platform, skipped")
                continue
            extra = [f"{k.replace('_', ' ')}: {v}" for k, v in lead.items() if k not in known and k != "link" and v]
            email = lead.get("email", "")
            cid = f"creator:{platform}:{handle.lower()}"
            rows[cid] = clean({
                "id": cid, "platform": platform, "handle": handle,
                "url": web_url(lead.get("url") or lead.get("link")),
                "followers": number(lead.get("followers")), "avg_views": number(lead.get("avg_views")),
                "score": number(lead.get("score")), "fit": lead.get("fit"),
                "email": email if re.fullmatch(r"[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+", email) else None,
                "notes": "\n".join([lead.get("notes", "")] + extra).strip().replace("\r\n", "\n"),
                "draft_subject": lead.get("draft_subject"), "draft_body": lead.get("draft_body", "").replace("\r\n", "\n"),
                "added_at": lead.get("added_at")})
    return list(rows.values())


def brief_rows():
    rows = []
    for f in sorted((ROOT / "creators" / "briefs").glob("*.md")):
        if f.name == "TEMPLATE.md":
            continue
        text = read(f)
        title = heading(text, f.stem)
        rows.append({"id": "brief:" + f.stem, "title": title,
                     "format": re.sub(r"^\d{4}-\d{2}-\d{2}-", "", f.stem).replace("-", " "),
                     "body_md": text, "updated_at": modified(f)})
    return rows


def frontmatter(text):
    m = re.match(r"---\s*\n(.*?)\n---", text, re.S)
    pairs = (line.split(":", 1) for line in m.group(1).splitlines() if ":" in line) if m else ()
    return {k.strip(): v.strip() for k, v in pairs}


def doc_rows():
    files = [ROOT / "README.md", *sorted((ROOT / "strategy").glob("*.md")), ROOT / "creators" / "PAY_RULES.md"]
    files += [f for f in sorted((ROOT / "reports").glob("*.md")) if "-research-" not in f.name]
    rows = [{"id": "doc:" + rel(f), "title": heading(read(f), f.stem), "body_md": read(f), "updated_at": modified(f)}
            for f in files if f.exists()]
    for f in sorted((ROOT / ".claude" / "agents").glob("*.md")):
        meta = frontmatter(read(f))
        name = meta.get("name", f.stem)
        job = meta.get("description", "").replace("tools/ai33.py", "the audio tool")
        rows.append({"id": "agent:" + name, "title": "Agent: " + name, "body_md": job, "updated_at": modified(f)})
    return rows


def run_and_action_rows():
    runs = {r["id"]: {"date": "2026-12-12", "spend_usd": 0, "spend_credits": 0, **r} for r in BACKFILL_RUNS}
    actions = []
    for f in sorted((ROOT / "reports" / "runs").glob("*.json")):
        try:
            data = json.loads(read(f))
            agent, summary = str(data["agent"]), str(data["summary"])
            day = str(data.get("date") or file_date(f))
            findings = data.get("findings") or ""
            if isinstance(findings, list):
                findings = "\n".join(f"- {x}" for x in findings)
            run = {"id": "run:" + f.stem, "agent": agent, "date": day,
                   "status": str(data.get("status") or "ok"), "summary": summary, "findings": str(findings),
                   "spend_usd": float(data.get("spend_usd") or 0),
                   "spend_credits": int(data.get("spend_credits") or 0)}
            todo = []
            for n, a in enumerate(data.get("actions") or [], start=1):
                # No "status" here: a re-sync must not reopen something the founder ticked off.
                todo.append(clean({"id": f"action:{f.stem}:{n}", "date": day, "text": str(a["text"]),
                                   "why": a.get("why"), "platform": a.get("platform")}))
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            warn(f"{rel(f)} skipped, not a valid run file ({type(e).__name__}: {e})")
            continue
        runs[run["id"]] = clean(run)
        actions += todo
    return list(runs.values()), actions


def build():
    runs, actions = run_and_action_rows()
    return {"posts": post_rows(), "research": research_rows(), "sounds": sound_rows(),
            "creators": creator_rows(), "briefs": brief_rows(), "docs": doc_rows(),
            "agent_runs": runs, "actions": actions}


# ---------- sending ----------

def load_env():
    env = {}
    path = ROOT / ".env"
    if path.exists():
        for line in read(path).splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip("\"'")
    env.update({k: v for k, v in os.environ.items() if v})
    return env


def leaked_keys(tables, env):
    """Names of secrets whose value appears in the outgoing rows."""
    blob = json.dumps(tables, ensure_ascii=False)
    return [k for k, v in env.items()
            if re.search(r"KEY|TOKEN|SECRET|PASSWORD", k) and len(v) >= 12 and v in blob]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would carry the token to another address, so refuse it."""
    def redirect_request(self, *args, **kwargs):
        return None


def send(url, token, table, rows):
    req = urllib.request.Request(
        url.rstrip("/") + "/api/ingest", method="POST",
        data=json.dumps({"table": table, "rows": rows}).encode("utf-8"),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                 "User-Agent": "bible-marketing-sync/1.0"})
    with urllib.request.build_opener(NoRedirect).open(req, timeout=60) as res:
        res.read()


def main():
    ap = argparse.ArgumentParser(description="Send the team's files to the marketing dashboard.")
    ap.add_argument("--dry-run", action="store_true", help="show what would be sent, send nothing")
    args = ap.parse_args()
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")

    env = load_env()
    tables = build()
    bad = leaked_keys(tables, env)
    if bad:
        print("Stopped: a secret value is written inside a file that would be sent: " + ", ".join(bad))
        return 1

    if args.dry_run:
        for table, rows in tables.items():
            print(f"{table}: {len(rows)}")
            if table != "creators":  # creator details stay off the screen and out of logs
                for r in rows:
                    print("  " + r["id"])
        print("Dry run: nothing was sent.")
        return 0

    url, token = env.get("DASHBOARD_URL", ""), env.get("INGEST_TOKEN", "")
    if not url or not token:
        print("Dashboard not connected yet: add DASHBOARD_URL and INGEST_TOKEN to .env. Nothing was sent.")
        return 2
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" and parsed.hostname not in ("localhost", "127.0.0.1"):
        print("Stopped: DASHBOARD_URL must start with https://")
        return 2

    failed = 0
    for table, rows in tables.items():
        sent = 0
        try:
            for i in range(0, len(rows), BATCH):
                send(url, token, table, rows[i:i + BATCH])
                sent += len(rows[i:i + BATCH])
            print(f"{table}: sent {sent}")
        except urllib.error.HTTPError as e:
            failed += 1
            print(f"{table}: failed after {sent} rows, the dashboard answered {e.code}")
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            failed += 1
            print(f"{table}: failed after {sent} rows, could not reach the dashboard ({getattr(e, 'reason', e)})")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
