# usage: fs_fetch.py outdir id...  -> verifies CC0 on the sound page, downloads hq preview, prints TSV
import sys, re, html, time, urllib.request, os
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
def get(u):
    for i in range(5):
        try:
            return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(30)
    raise SystemExit('rate limited')
for sid in sys.argv[2:]:
    dest = os.path.join(out, sid + '.mp3')
    page = get('https://freesound.org/s/%s/' % sid).decode('utf-8', 'replace')
    mp3 = re.search(r'data-mp3="([^"]+)"', page)[1].replace('-lq.mp3', '-hq.mp3')
    m = re.search(r'<title>Freesound - (.*) by ([^<]+)</title>', page)
    title, user = html.unescape(m[1]), html.unescape(m[2])
    lic = re.findall(r'(creativecommons\.org/(?:publicdomain/zero|licenses)/[^"\s]*)', page)
    cc0 = any('publicdomain/zero' in l for l in lic) and not any('/licenses/' in l for l in lic)
    if not os.path.exists(dest): open(dest, 'wb').write(get(mp3))
    print('\t'.join([sid, user, title, 'CC0' if cc0 else 'CHECK:' + ','.join(set(lic))]), flush=True)
    time.sleep(4)
