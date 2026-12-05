"""Aggregate the supplied APK's full square boards; never export its layouts."""
import argparse, collections, hashlib, json, re, statistics, zipfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('apk')
parser.add_argument('--output', default='research/flow-bridges-profile.json')
args = parser.parse_args()
rows = collections.defaultdict(list)
excluded = collections.Counter()
packs = collections.Counter()
with zipfile.ZipFile(args.apk) as archive:
    for name in sorted(archive.namelist()):
        if not re.fullmatch(r'assets/levelpack_\d+(?:_\w+)?\.txt', name):
            continue
        for line in archive.read(name).decode().splitlines():
            parts = line.split(';')
            header = parts[0].split(',')
            if header[0] not in [str(n) for n in range(5, 11)]:
                excluded['other geometry or size'] += 1
                continue
            size, colours = int(header[0]), int(header[3])
            bridges = [int(v) for v in header[4].split(':') if v] if len(header) > 4 else []
            try:
                routes = [[int(v) for v in route.split(',')] for route in parts[1:] if route]
            except ValueError:
                excluded['unsupported route encoding'] += 1
                continue
            occupied = collections.Counter(v for route in routes for v in route)
            if len(routes) != colours or set(occupied) != set(range(size * size)) or any(occupied[v] != (2 if v in bridges else 1) for v in occupied):
                excluded['blocked, incomplete or nonstandard square'] += 1
                continue
            # Check declared crossing cells really have one straight lane each way.
            lanes = collections.defaultdict(list)
            for route in routes:
                for i, cell in enumerate(route):
                    if cell in bridges and 0 < i < len(route) - 1:
                        before, after = route[i - 1], route[i + 1]
                        if before - cell == cell - after:
                            lanes[cell].append('v' if abs(before-cell) == size else 'h')
            if any(sorted(lanes[b]) != ['h', 'v'] for b in bridges):
                excluded['nonstandard crossing'] += 1
                continue
            lengths = [len(route) for route in routes]
            turns = sum(sum((r[i]-r[i-1]) != (r[i+1]-r[i]) for i in range(1,len(r)-1)) for r in routes)
            rows[size].append({'connections': colours, 'bridges': len(bridges), 'meanLength': statistics.mean(lengths), 'turns': turns})
            packs[name] += 1

def summary(values):
    values = sorted(values)
    return {'min':min(values), 'median':statistics.median(values), 'mean':round(statistics.mean(values),4), 'max':max(values), 'p10':values[int((len(values)-1)*.1)], 'p90':values[int((len(values)-1)*.9)]}

profile = {
    'schema':1, 'source':{'title':'Flow Free: Bridges', 'version':'5.3 (50301)', 'apkSha256':hashlib.sha256(Path(args.apk).read_bytes()).hexdigest(), 'method':'All bundled numbered packs; full square 5–10 boards only, complete coverage and straight crossing lanes verified. Daily/weekly packs excluded. Counts include distinct authored levels, not deduplicated layouts.', 'surveyDate':'2026-12-06'},
    'sampleSize':sum(map(len, rows.values())), 'excluded':dict(excluded), 'packs':dict(packs), 'sizes':{}
}
for size, boards in sorted(rows.items()):
    joint = collections.Counter((b['connections'],b['bridges']) for b in boards)
    profile['sizes'][str(size)] = {'sampleSize':len(boards), 'connections':summary([b['connections'] for b in boards]), 'bridges':summary([b['bridges'] for b in boards]), 'meanRouteLength':summary([b['meanLength'] for b in boards]), 'turns':summary([b['turns'] for b in boards]), 'joint':[{'connections':c,'bridges':b,'count':n} for (c,b),n in sorted(joint.items())]}
Path(args.output).write_text(json.dumps(profile,indent=2)+'\n',encoding='utf-8')
print('Surveyed',profile['sampleSize'],'levels')
for size,data in profile['sizes'].items():
    print(size,data['sampleSize'],'connections',data['connections'],'bridges',data['bridges'])
