"""One-off: publish this post to TikTok (Buffer, automatic) and the Facebook Page (treg). Skips anything already sent."""
import json, os, subprocess, pathlib, requests, shutil
D = pathlib.Path(__file__).parent; ROOT = D.parents[2]
env = dict(l.rstrip('\n').split('=', 1) for l in open(ROOT/'.env', encoding='utf8') if '=' in l and not l.startswith('#'))
DONE = D/'published.json'; done = json.loads(DONE.read_text())
urls = [f"https://res.cloudinary.com/{env['CLOUDINARY_CLOUD_NAME']}/image/upload/bible-notes/2026-12-12-birth-of-jesus/slide-{i}.jpg" for i in range(1, 5)]
for u in urls: requests.head(u, timeout=60).raise_for_status()
caption = ("For unto you is born this day... Luke 2:11 \U0001F31F\n"
 "Send this to someone who needs good news today.\n"
 "What does Christmas mean to you this year? Tell us below \U0001F64F\n"
 "Save the verses that speak to you with your own notes: Bible Study Notes & Recorder on Google Play (free to start).\n"
 "#christmas #luke2 #bibleverse #jesus #birthofjesus #christiantiktok #dailybibleverse")

if 'tiktok' not in done:
    q = 'mutation C($input:CreatePostInput!){createPost(input:$input){__typename ... on PostActionSuccess{post{id status}} ... on MutationError{message}}}'
    inp = {'channelId': '6b1daa135ead0a865daf19a2', 'text': caption, 'schedulingType': 'automatic', 'mode': 'shareNow',
           'assets': [{'image': {'url': u}} for u in urls], 'metadata': {'tiktok': {'title': 'Send this to someone who needs good news today'}}}
    r = requests.post('https://api.buffer.com', headers={'Authorization': 'Bearer '+env['BUFFER_API_TOKEN']}, json={'query': q, 'variables': {'input': inp}}, timeout=90).json()
    print('tiktok', r)
    cp = (r.get('data') or {}).get('createPost') or {}
    if cp.get('__typename') == 'PostActionSuccess': done['tiktok'] = cp['post']; DONE.write_text(json.dumps(done, indent=1))

def fb(path, body):
    e = {**os.environ, 'TREG_TOKEN': env['TREG_PUBLISH_TOKEN'], 'PYTHONIOENCODING': 'utf-8'}
    p = subprocess.run([shutil.which('treg'), '--org', 'bible-study-notes', 'call', 'facebook', path, '--method', 'POST', '--data', json.dumps(body)],
                       capture_output=True, text=True, encoding='utf-8', errors='replace', env=e, timeout=120)
    t = p.stdout[p.stdout.find('{'):]
    try: return json.JSONDecoder().raw_decode(t)[0]
    except Exception: raise SystemExit('facebook reply not readable: ' + (p.stdout + p.stderr)[:600])

if 'facebook' not in done:
    ids = []
    for u in urls:
        r = fb('/386228331243143/photos', {'url': u, 'published': False})
        if 'id' not in r: raise SystemExit(f'photo upload failed: {r}')
        ids.append(r['id'])
    r = fb('/386228331243143/feed', {'message': caption, 'attached_media': [{'media_fbid': i} for i in ids]})
    print('facebook', r)
    if 'id' in r: done['facebook'] = r; DONE.write_text(json.dumps(done, indent=1))
