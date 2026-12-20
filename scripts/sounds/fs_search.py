# usage: fs_search.py "<query>" [maxdur] [mindur]  -> prints CC0 results
import sys, re, html, urllib.request, urllib.parse
q = sys.argv[1]; maxd = sys.argv[2] if len(sys.argv) > 2 else '*'; mind = sys.argv[3] if len(sys.argv) > 3 else '0'
f = 'license:"Creative Commons 0" duration:[%s TO %s]' % (mind, maxd)
url = 'https://freesound.org/search/?' + urllib.parse.urlencode({'q': q, 'f': f, 's': 'Downloads (most first)'})
req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
page = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
for blk in page.split('class="bw-player"')[1:]:
    g = lambda k: (re.search(k + r'="([^"]*)"', blk) or [None, ''])[1]
    print('%-7s %-22s %6.1fs dl=%-6s %s' % (g('data-sound-id'), g('data-username')[:22], float(g('data-duration') or 0), g('data-num-downloads'), html.unescape(g('data-title'))[:70]))
