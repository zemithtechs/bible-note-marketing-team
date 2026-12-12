"""One-off: publish this post to TikTok (phone reminder) and Pinterest via Buffer. Run once."""
import json, sys, time, hashlib, pathlib, urllib.request, requests
from PIL import Image
D = pathlib.Path(__file__).parent; ROOT = D.parents[2]
env = dict(l.rstrip('\n').split('=', 1) for l in open(ROOT/'.env', encoding='utf8') if '=' in l and not l.startswith('#'))
DONE = D/'published.json'
done = json.loads(DONE.read_text()) if DONE.exists() else {}

def upload(png, name):
    jpg = D/(name+'.jpg'); Image.open(D/png).convert('RGB').save(jpg, quality=92)
    p = {'public_id': 'bible-notes/2026-12-12-birth-of-jesus/'+name, 'timestamp': str(int(time.time()))}
    sig = hashlib.sha1(('&'.join(f'{k}={p[k]}' for k in sorted(p))+env['CLOUDINARY_API_SECRET']).encode()).hexdigest()
    r = requests.post(f"https://api.cloudinary.com/v1_1/{env['CLOUDINARY_CLOUD_NAME']}/image/upload",
        data={**p, 'api_key': env['CLOUDINARY_API_KEY'], 'signature': sig}, files={'file': open(jpg, 'rb')}, timeout=120)
    r.raise_for_status(); return r.json()['secure_url']

def create(inp):
    q = 'mutation C($input:CreatePostInput!){createPost(input:$input){__typename ... on PostActionSuccess{post{id status dueAt}} ... on MutationError{message}}}'
    r = requests.post('https://api.buffer.com', headers={'Authorization': 'Bearer '+env['BUFFER_API_TOKEN']}, json={'query': q, 'variables': {'input': inp}}, timeout=60)
    return r.json()

slides = [upload(f'slide-{i}.png', f'slide-{i}') for i in range(1, 5)]
pin = upload('pin-verse-1080x1350.png', 'pin-verse')
caption = ("For unto you is born this day... Luke 2:11 \U0001F31F\n"
 "Send this to someone who needs good news today.\n"
 "What does Christmas mean to you this year? Tell us below \U0001F64F\n"
 "Save the verses that speak to you with your own notes: Bible Study Notes & Recorder on Google Play (free to start).\n"
 "#christmas #luke2 #bibleverse #jesus #birthofjesus #christiantiktok #dailybibleverse")
posts = {
 'tiktok': {'channelId': '6b1daa135ead0a865daf19a2', 'text': caption, 'schedulingType': 'notification', 'mode': 'shareNow',
   'assets': [{'image': {'url': u}} for u in slides], 'metadata': {'tiktok': {'title': 'Send this to someone who needs good news today'}}},
 'pinterest': {'channelId': '6b1dad855ead0a865daf4596', 'schedulingType': 'automatic', 'mode': 'shareNow',
   'text': 'Luke 2:11 (KJV): "For unto you is born this day in the city of David a Saviour, which is Christ the Lord." A Christmas verse to save and share. Keep your own study notes on every verse with Bible Study Notes & Recorder.',
   'assets': [{'image': {'url': pin, 'metadata': {'altText': 'Night sky with a glowing star and the words of Luke 2:11, KJV.'}}}],
   'metadata': {'pinterest': {'boardServiceId': '621285779783665894', 'title': 'Luke 2:11 - For unto you is born this day a Saviour', 'url': 'https://biblestudynotestaker.com'}}},
}
for name, inp in posts.items():
    if name in done: print(name, 'already sent, skipping'); continue
    res = create(inp); print(name, json.dumps(res)[:500])
    cp = (res.get('data') or {}).get('createPost') or {}
    if cp.get('__typename') == 'PostActionSuccess':
        done[name] = cp['post']; DONE.write_text(json.dumps(done, indent=1))
