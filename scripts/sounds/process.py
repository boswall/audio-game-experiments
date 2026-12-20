# Turns downloaded previews (rawdir/<freesound id>.mp3) into public/sounds/*.ogg.
# Edit ONESHOT / BED to change which recordings are used; then update samples.ts and CREDITS.md.
# usage: process.py rawdir outdir   (one-shots: mono, trim, fade, level; beds: steadiest window, seamless loop)
import sys, subprocess, numpy as np, os, json
RAW, OUT = sys.argv[1], sys.argv[2]; os.makedirs(OUT, exist_ok=True)
SR = 44100
ONESHOT = {  # name: ([ids], max seconds)
 'cow': ([59245, 275154, 546479, 700380], 4), 'hen': ([424076, 607245, 455905], 3), 'rooster': ([435508, 200339], 5),
 'crow': ([75162, 536732, 813115], 4), 'flies': ([443047, 443059], 5), 'creak': ([377552, 502511], 2),
 'songbird': ([182507, 182502, 845518, 683399], 4), 'chopping': ([419928, 265035], 8), 'treefall': ([139952, 515313], 9),
 'owl': ([465697, 398734], 4.5), 'wolf': ([398430], 8), 'coins': ([338260, 443334, 17502], 2.5), 'hawker': ([57204], 2),
 'dog': ([386766, 231762, 9032, 277058], 3), 'bang': ([444409, 372877], 2), 'smithing': ([592112], 8),
 'anvil': ([270588, 270589, 96132], 1.5), 'drip': ([273870, 166325], 0.8), 'footstep': ([487862, 487864, 487869, 487863], 0.6),
 'cough': ([151217], 1.2),
}
BED = {'wind': 240914, 'murmur': 159614, 'water': 415151, 'crickets': 175020, 'rain': 200273}
def load(i):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{RAW}/{i}.mp3', '-ac', '1', '-ar', str(SR), '-af', 'highpass=f=45', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)
def save(x, path):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-q:a', '5', path], input=x.astype(np.float32).tobytes(), check=True)
def win_rms(x, w):
    n = len(x) // w
    return np.sqrt((x[:n * w].reshape(n, w) ** 2).mean(1) + 1e-12)
db = lambda v: 20 * np.log10(v + 1e-12)
report = {}
for name, (ids, maxs) in ONESHOT.items():
    for k, i in enumerate(ids):
        x = load(i); a = np.abs(x); pk = a.max()
        on = np.nonzero(a > pk * 0.03)[0]; off = np.nonzero(a > pk * 0.006)[0]
        s = max(0, on[0] - int(0.01 * SR)); e = min(len(x), off[-1] + int(0.08 * SR), s + int(maxs * SR))
        x = x[s:e].copy()
        fi, fo = int(0.004 * SR), int(min(0.06, len(x) / SR / 4) * SR)
        x[:fi] *= np.linspace(0, 1, fi); x[-fo:] *= np.linspace(1, 0, fo) ** 2
        r = win_rms(x, int(0.05 * SR)); loud = np.percentile(r, 90) if len(r) else np.sqrt((x ** 2).mean())
        g = min(10 ** (-14 / 20) / loud, 10 ** (-1 / 20) / np.abs(x).max())   # ~-14 dBFS loud-part RMS, peak <= -1
        x *= g
        f = f'{name}-{k + 1}.ogg'; save(x, f'{OUT}/{f}')
        report[f] = dict(src=i, dur=round(len(x) / SR, 2), loudRms=round(db(np.percentile(win_rms(x, int(0.05 * SR)), 90)), 1), peak=round(db(np.abs(x).max()), 1))
for name, i in BED.items():
    x = load(i); x = x[2 * SR:] if len(x) > 40 * SR else x[SR // 2:]
    X = 3 * SR; L = min(30 * SR, (len(x) // SR - 4) * SR)
    r = db(win_rms(x, SR)); span = (L + X) // SR
    best = min(range(0, len(r) - span + 1), key=lambda j: r[j:j + span].std() + 0.02 * max(0, -r[j:j + span].mean() - 30))
    seg = x[best * SR: best * SR + L + X]
    t = np.linspace(0, np.pi / 2, X)
    out = seg[:L].copy(); out[:X] = seg[:X] * np.sin(t) + seg[L:L + X] * np.cos(t)   # tail fades into head: seamless
    out *= 10 ** (-20 / 20) / np.sqrt((out ** 2).mean())   # -20 dBFS RMS
    pk = np.abs(out).max()
    if pk > 0.95: out *= 0.95 / pk
    f = f'{name}.ogg'; save(out, f'{OUT}/{f}')
    report[f] = dict(src=i, dur=L // SR, start=best + 2, rms=round(db(np.sqrt((out ** 2).mean())), 1), stdDb=round(r[best:best + span].std(), 1))
for k, v in report.items(): print(k, v)
