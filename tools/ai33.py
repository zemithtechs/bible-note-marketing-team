"""Music and sound effects (and later images) through the founder's paid AI audio account.

Usage (run from the project folder):
  python tools/ai33.py credits
  python tools/ai33.py music "soft instrumental piano, calm morning devotion, no vocals, no known melody" --out content/audio/morning.mp3
  python tools/ai33.py sfx "gentle page turn" --seconds 2 --out content/audio/page.mp3
  python tools/ai33.py task TASK_ID

The key is read from the environment variable AI33_API_KEY, or from a local file named .env in this folder
(never committed: .gitignore blocks it). Never print the key. Never put the vendor's name in any public post.
Spending: see strategy/BUDGET.md (credit cap per week). Every run appends to reports/audio-spend.csv.
"""
import argparse, csv, json, os, sys, time, urllib.request, urllib.error
from pathlib import Path

BASE = "https://api.ai33.pro"
ROOT = Path(__file__).resolve().parent.parent


def key() -> str:
    k = os.environ.get("AI33_API_KEY", "").strip()
    if not k and (ROOT / ".env").exists():
        for line in (ROOT / ".env").read_text(encoding="utf8").splitlines():
            if line.startswith("AI33_API_KEY="):
                k = line.split("=", 1)[1].strip().strip('"')
    if not k:
        sys.exit("No AI33_API_KEY. Put it in the environment or in a local .env file (never commit it).")
    return k


def req(method, path, body=None):
    r = urllib.request.Request(
        BASE + path, method=method,
        headers={"xi-api-key": key(), "Content-Type": "application/json", "User-Agent": "Mozilla/5.0"},
        data=json.dumps(body).encode() if body is not None else None,
    )
    try:
        with urllib.request.urlopen(r, timeout=90) as x:
            return json.loads(x.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code}: {e.read().decode()[:500]}")


def wait(task_id, every=6, limit=600):
    start = time.time()
    while time.time() - start < limit:
        t = req("GET", f"/v1/task/{task_id}")
        if t.get("status") in ("done", "error"):
            return t
        time.sleep(every)
    sys.exit(f"Task {task_id} still running after {limit}s. Check later with: task {task_id}")


def log(kind, task_id, credits, note):
    p = ROOT / "reports" / "audio-spend.csv"
    p.parent.mkdir(exist_ok=True)
    new = not p.exists()
    with p.open("a", newline="", encoding="utf8") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["when", "kind", "task_id", "credits", "note"])
        w.writerow([time.strftime("%Y-%m-%d %H:%M"), kind, task_id, credits, note])


def download(url, out):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    r = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(r, timeout=120) as x:
        out.write_bytes(x.read())
    print("saved", out)


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("credits")
    m = sub.add_parser("music"); m.add_argument("prompt"); m.add_argument("--vocals", action="store_true"); m.add_argument("--out", required=True)
    s = sub.add_parser("sfx"); s.add_argument("text"); s.add_argument("--seconds", type=float); s.add_argument("--out", required=True)
    t = sub.add_parser("task"); t.add_argument("id")
    sub.add_parser("image")
    a = ap.parse_args()

    if a.cmd == "credits":
        print(json.dumps(req("GET", "/v1/credits")))
    elif a.cmd == "task":
        print(json.dumps(req("GET", f"/v1/task/{a.id}")))
    elif a.cmd == "music":
        if len(a.prompt) > 500:
            sys.exit("Prompt is limited to 500 characters.")
        j = req("POST", "/v1s/task/music-generation", {"create_mode": "simple", "gpt_description_prompt": a.prompt, "make_instrumental": not a.vocals})
        tid = j.get("task_id") or sys.exit(f"No task id: {j}")
        t = wait(tid)
        if t.get("status") != "done":
            sys.exit(f"Failed: {t}")
        meta = t.get("metadata") or {}
        urls = meta.get("all_audio_urls") or ([meta.get("audio_url")] if meta.get("audio_url") else [])
        if not urls:
            sys.exit(f"Done but no audio link: {json.dumps(t)[:500]}")
        for i, u in enumerate(urls):
            download(u, a.out if i == 0 else str(Path(a.out).with_name(Path(a.out).stem + f"_{i+1}" + Path(a.out).suffix)))
        log("music", tid, t.get("credit_cost"), a.prompt[:80])
        print("Listen before using. Reject anything that sounds like a known song or has a voice.")
    elif a.cmd == "sfx":
        body = {"text": a.text[:450], "duration_seconds": a.seconds, "prompt_influence": 0.5, "loop": False}
        j = req("POST", "/v1/task/sound-effect", body)
        tid = j.get("task_id") or sys.exit(f"No task id: {j}")
        t = wait(tid)
        if t.get("status") != "done":
            sys.exit(f"Failed: {t}")
        url = (t.get("metadata") or {}).get("output_uri") or sys.exit(f"No audio link: {json.dumps(t)[:500]}")
        download(url, a.out)
        log("sfx", tid, t.get("credit_cost"), a.text[:80])
    elif a.cmd == "image":
        sys.exit("Image generation is not wired yet: the image endpoint of this account must be read from its documentation first. "
                 "Until then use the free image sources in strategy/BUDGET.md, or ask the founder to approve another generator.")


if __name__ == "__main__":
    main()
