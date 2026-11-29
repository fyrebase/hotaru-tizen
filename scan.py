#!/usr/bin/env python3
"""Finds each episode's intro and end credits, for the app's Skip Intro and Up Next, where Plex
without Plex Pass finds neither. Run on the Mac with the NAS's media share mounted:

    python3 scan.py           scans the shows listed in shows.txt, beside markers.json
    python3 scan.py --check   checks the matching, away from Plex and ffmpeg

It reads the library and nothing more: Plex for the episodes, the files off the share. It writes
markers.json, { ratingKey: [introStart, introEnd, creditsStart] } in seconds, null for one not
found, which serve-markers.js hands the TV. Needs ffmpeg and fpcalc (brew install chromaprint),
and the Plex token in the Keychain as hotaru-plex-token.

The intro is the audio an episode shares with the one before or after it in its season, found by
comparing their Chromaprint fingerprints, as Jellyfin's Intro Skipper does. The credits are
found by sight: the last stretch of pure black, which credits are set on, that runs to the end.
"""
import json, os, subprocess, sys, urllib.request

PLEX = 'http://nas.home.arpa:32400'
HERE = '/Volumes/media/hotaru'  # the NAS's /volume1/media/hotaru
ON_NAS, ON_MAC = '/volume1/media/', '/Volumes/media/'
CACHE = os.path.expanduser('~/Library/Caches/hotaru-scan')
HEAD = 600  # seconds from an episode's start searched for its intro
TAIL = 480  # and from its end for its credits
STEP = 4096 / 3 / 11025  # seconds a Chromaprint point covers


def token():
    return subprocess.run(['security', 'find-generic-password', '-s', 'hotaru-plex-token', '-w'],
                          capture_output=True, text=True, check=True).stdout.strip()


def plex(path, tok):
    # The token rides in a header, so no error or log line carries it.
    req = urllib.request.Request(PLEX + path, headers={'Accept': 'application/json', 'X-Plex-Token': tok})
    mc = json.load(urllib.request.urlopen(req))['MediaContainer']
    return mc.get('Metadata') or mc.get('Directory') or []


def fingerprint(file):
    audio = subprocess.Popen(['ffmpeg', '-nostdin', '-v', 'error', '-t', str(HEAD), '-i', file, '-vn', '-ac', '1',
                              '-ar', '11025', '-f', 's16le', '-'], stdout=subprocess.PIPE)
    out = subprocess.run(['fpcalc', '-raw', '-rate', '11025', '-channels', '1', '-format', 's16le',
                          '-length', str(HEAD), '-'], stdin=audio.stdout, capture_output=True, text=True).stdout
    # fpcalc stops at HEAD seconds; ffmpeg's -t can run a little past. Our end of the pipe left open, ffmpeg
    # blocked on a full pipe forever (one episode stalled a run for 7 h). Closed, it gets EPIPE and exits.
    audio.stdout.close()
    audio.wait()
    line = [l for l in out.splitlines() if l.startswith('FINGERPRINT=')]
    return [int(x) for x in line[0][12:].split(',')] if line and line[0][12:] else []


def black_runs(file, duration):
    # Every frame decoded, two a second: keyframes alone placed the start up to half a minute off.
    # Pure black only (pix_th 0.02): this show's night scenes passed for black at the default.
    start = max(0, duration - TAIL)
    err = subprocess.run(['ffmpeg', '-nostdin', '-hwaccel', 'videotoolbox', '-ss', str(start), '-copyts', '-i', file,
                          '-an', '-vf', 'fps=2,blackdetect=d=0:pic_th=0.92:pix_th=0.02', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    runs = []
    for line in err.splitlines():
        if 'black_start:' in line:
            f = dict(p.split(':') for p in line.split() if p.startswith('black_'))
            runs.append((float(f['black_start']), float(f['black_end'])))
    return runs


def credits_from(runs, duration):
    """Where the credits start: the black stretch, of 10 s or more, that ends within 30 s of the
    end, past which a studio's logo may show. Stretches 5 s apart or less join, so a logo between
    credits (one release's dub credits follow the studio's) doesn't split them. ponytail: credits
    over the picture, or a scene after them longer than 30 s, go unfound; Up Next then doesn't show."""
    joined = []
    for r in runs:
        if joined and r[0] - joined[-1][1] <= 5:
            joined[-1] = (joined[-1][0], max(joined[-1][1], r[1]))
        else:
            joined.append(r)
    ends = [r for r in joined if r[1] - r[0] >= 10 and r[1] >= duration - 30]
    return ends[-1][0] if ends else None


def shared(a, b, bits=6, gap=3.5, least=15, most=180):
    """The longest stretch fingerprints `a` and `b` share, as (start, end) in each, in seconds, or
    None. Points match where they differ in `bits` bits or fewer; a stretch runs on over gaps of up
    to `gap` seconds and counts from `least` to `most` seconds long. The offsets tried are those
    where the most points match exactly."""
    where = {}
    for j, v in enumerate(b):
        where.setdefault(v, []).append(j)
    shifts = {}
    for i, v in enumerate(a):
        for j in where.get(v, ()):
            shifts[j - i] = shifts.get(j - i, 0) + 1
    best = None
    for s in sorted(shifts, key=shifts.get, reverse=True)[:20]:
        hits = [i for i in range(max(0, -s), min(len(a), len(b) - s)) if (a[i] ^ b[i + s]).bit_count() <= bits]
        run = hits[:1]
        for i in hits[1:] + [None]:
            if i is not None and (i - run[-1]) * STEP <= gap:
                run.append(i)
                continue
            n = run[-1] - run[0]
            if least <= n * STEP <= most and (not best or n > best[1] - best[0]):
                best = (run[0], run[-1], s)
            if i is not None:
                run = [i]
    if not best:
        return None
    i, j, s = best
    return (i * STEP, (j + 1) * STEP), ((i + s) * STEP, (j + 1 + s) * STEP)


def intros(fps):
    """Each episode of a season's intro, from its fingerprints in order: the longer of what it
    shares with the episode before and the one after."""
    out = [None] * len(fps)
    for k in range(len(fps) - 1):
        found = shared(fps[k], fps[k + 1])
        for at, r in zip((k, k + 1), found or ()):
            if not out[at] or r[1] - r[0] > out[at][1] - out[at][0]:
                out[at] = r
    return out


def scanned(ep):
    """An episode's fingerprint and black stretches, read once per file and kept in CACHE: the
    raw readings, not the intro and credits, so a change to how those are found needs no rescan."""
    part = ep['Media'][0]['Part'][0]
    keep = os.path.join(CACHE, ep['ratingKey'] + '.json')
    try:
        c = json.load(open(keep))
        if c['file'] == part['file'] and c['size'] == part.get('size') and 'black' in c:
            return c
    except (OSError, ValueError, KeyError):
        c = {}
    file = ON_MAC + part['file'][len(ON_NAS):]
    if not part['file'].startswith(ON_NAS) or not os.path.exists(file):
        sys.exit("Can't find %s on this Mac; is the media share mounted?" % part['file'])
    same = c.get('file') == part['file'] and c.get('size') == part.get('size')
    c = {'file': part['file'], 'size': part.get('size'), 'fp': c['fp'] if same else fingerprint(file),
         'black': black_runs(file, ep['duration'] / 1000)}
    os.makedirs(CACHE, exist_ok=True)
    json.dump(c, open(keep, 'w'))
    return c


def main():
    tok = token()
    titles = [l.strip() for l in open(os.path.join(HERE, 'shows.txt')) if l.strip() and not l.startswith('#')]
    shows = {s['title']: s for sec in plex('/library/sections', tok) if sec['type'] == 'show'
             for s in plex('/library/sections/%s/all' % sec['key'], tok)}
    path = os.path.join(HERE, 'markers.json')
    try:
        markers = json.load(open(path))
    except (OSError, ValueError):
        markers = {}
    for title in titles:
        if title not in shows:
            print('Not in Plex:', title)
            continue
        seasons = {}
        for ep in plex('/library/metadata/%s/allLeaves' % shows[title]['ratingKey'], tok):
            seasons.setdefault(ep.get('parentIndex'), []).append(ep)
        for n, eps in sorted(seasons.items(), key=lambda kv: kv[0] or 0):
            eps.sort(key=lambda e: e.get('index') or 0)
            found = []
            for ep in eps:
                print('%s S%s E%s' % (title, n, ep.get('index')), end='\r', flush=True)
                found.append(scanned(ep))
            for ep, f, intro in zip(eps, found, intros([f['fp'] for f in found])):
                r = lambda x: None if x is None else round(x, 1)
                m = [r(intro and intro[0]), r(intro and intro[1]), r(credits_from(f['black'], ep['duration'] / 1000))]
                markers[ep['ratingKey']] = m
                print('%s S%s E%s  intro %s  credits %s' % (title, n, ep.get('index'), m[:2], m[2]))
            # Written after each season, so a run stopped partway keeps what it found.
            with open(path + '.tmp', 'w') as out:
                json.dump(markers, out, separators=(',', ':'))
            os.replace(path + '.tmp', path)


def check():
    import random
    rnd = random.Random(1)
    noise = lambda n: [rnd.getrandbits(32) for _ in range(n)]
    theme = noise(int(40 / STEP))
    flip = lambda v: v ^ (1 << rnd.randrange(32))
    # A 40 s theme after cold opens of 10 s and 75 s, a few of its points a bit off in the second.
    a = noise(int(10 / STEP)) + theme + noise(2000)
    b = noise(int(75 / STEP)) + [flip(v) if k % 7 == 0 else v for k, v in enumerate(theme)] + noise(2000)
    (s1, e1), (s2, e2) = shared(a, b)
    assert abs(s1 - 10) < 0.3 and abs(e1 - 50) < 0.3 and abs(s2 - 75) < 0.3 and abs(e2 - 115) < 0.3, (s1, e1, s2, e2)
    # Nothing shared, or too little, is no intro; nor in a season of one.
    assert shared(noise(3000), noise(3000)) is None
    assert shared(theme[:int(10 / STEP)] + noise(500), theme[:int(10 / STEP)] + noise(500)) is None
    assert intros([a]) == [None]
    # The pilot, without the theme, gets none; the rest each get theirs.
    got = intros([noise(3000), a, b])
    assert got[0] is None and abs(got[1][0] - 10) < 0.3 and abs(got[2][0] - 75) < 0.3
    # Credits: the black stretch that runs to the end, not a dark scene before it.
    assert credits_from([(3095, 3115), (3176.5, 3288.5)], 3296) == 3176.5
    assert credits_from([(3095, 3115), (3200, 3205)], 3296) is None
    assert credits_from([], 3296) is None
    # A studio's logo between the credits and a dub's joins them; a scene 30 s long doesn't.
    assert credits_from([(2531.5, 2643), (2647, 2651), (2653, 2778.5)], 2779) == 2531.5
    assert credits_from([(3100, 3140), (3170, 3290)], 3296) == 3170
    print('ok')


if __name__ == '__main__':
    check() if '--check' in sys.argv else main()
