"""Post-process a built data dir in place (run after build.py).

Usage: python3 -I postfix.py DATADIR [curated_extra.tsv]

1. A lemma with no Indonesian meaning borrows it from another entry with the same
   spelling (e.g. "sehr" particle <- "sehr" adverb).        ids = 'x'
2. A lemma with no English short gloss uses its translation list (en_tr).
3. Curated lines (word<TAB>pos<TAB>meaning, pos may be *) override/fill Indonesian.  ids = 'c'
5. Entries with no meaning (or only an archaic German one, or a verb spelled like a noun form) get frequency 0.
4. Abbreviations that share their spelling with a real word ("den" = Denier) get
   frequency 0, so they stop showing up as A1 words.
"""
import gzip, json, os, sys

D = sys.argv[1]
SHARD = json.load(open(os.path.join(D, 'meta.json')))['shard']

rows = [l.rstrip('\n').split('\t') for l in gzip.open(os.path.join(D, 'index.tsv.gz'), 'rt', encoding='utf-8')]
n = len(rows)
shards = {}
def det(i):
    s = i // SHARD
    if s not in shards:
        shards[s] = json.load(gzip.open(os.path.join(D, 'd', f'{s}.json.gz'), 'rt', encoding='utf-8'))
    return shards[s][i % SHARD]
for s in range((n + SHARD - 1) // SHARD): det(s * SHARD)

def short(xs): return ', '.join(xs[:3])

by_word = {}
for i, r in enumerate(rows):
    by_word.setdefault(r[0], []).append(i)
    by_word.setdefault(r[0].lower(), []).append(i) if r[0].lower() != r[0] else None

curated = {}
if len(sys.argv) > 2:
    for line in open(sys.argv[2], encoding='utf-8'):
        p = line.rstrip('\n').split('\t')
        if len(p) >= 3 and not line.startswith('#'):
            curated[(p[0], p[1])] = [x.strip() for x in p[2].split(',') if x.strip()][:5]

# lower-cased noun forms ("Kunden", "Nummern"): a meaningless verb spelled like one ("kunden") only got its frequency from the noun
noun_forms = set()
for i, r in enumerate(rows):
    if r[1] == 'n':
        for f in det(i).get('nf') or []:
            for x in f.split('/'):
                x = x.strip().split(' ')[-1]
                if x: noun_forms.add(x.lower())

stats = {'borrowed': 0, 'en_tr': 0, 'curated': 0, 'abk_demoted': 0, 'empty_demoted': 0}
for i, r in enumerate(rows):
    d = det(i)
    w, p = r[0], r[1]
    # 4. junk abbreviations
    if p == 'abk' and int(r[5] or 0) > 0:
        bare = w.rstrip('.')
        if any(rows[j][1] != 'abk' for j in by_word.get(bare, []) + by_word.get(bare.lower(), []) if j != i):
            r[5] = '0'; r[9] = ''; d['z'] = 0.0; d['lv'] = ''; stats['abk_demoted'] += 1
    # 2. English from translation list
    if not r[3] and d.get('en_tr'):
        r[3] = short(d['en_tr']); stats['en_tr'] += 1
    # 3. curated
    c = curated.get((w, p)) or curated.get((w, '*'))
    if c:
        d['id'] = c; d['ids'] = 'c'; r[4] = short(c); stats['curated'] += 1
        continue
    # 1. borrow from same-spelling sibling
    if not r[4] and p not in ('abk', 'name'):
        sib = [j for j in by_word.get(w, []) if j != i and rows[j][4] and rows[j][1] not in ('abk', 'name')]
        if sib:
            j = max(sib, key=lambda j: int(rows[j][5] or 0))
            d['id'] = det(j)['id']; d['ids'] = 'x'; r[4] = rows[j][4]; stats['borrowed'] += 1
    # 5. no Indonesian/English meaning and nothing else either (or only an archaic German one, e.g. "vatern"):
    #    frequency 0, so the real word is listed first and it is not labelled A1/A2
    if not (r[3] or r[4] or d.get('en') or d.get('en_tr')) and (not d.get('de') or 'A' in r[8] or (p == 'v' and w in noun_forms)) and int(r[5] or 0) > 0:
        r[5] = '0'; r[9] = ''; d['z'] = 0.0; d['lv'] = ''; stats['empty_demoted'] += 1

with gzip.open(os.path.join(D, 'index.tsv.gz'), 'wt', encoding='utf-8', compresslevel=9) as f:
    for r in rows: f.write('\t'.join(r) + '\n')
for s, arr in shards.items():
    with gzip.open(os.path.join(D, 'd', f'{s}.json.gz'), 'wt', encoding='utf-8', compresslevel=9) as f:
        json.dump(arr, f, ensure_ascii=False, separators=(',', ':'))
m = json.load(open(os.path.join(D, 'meta.json')))
m['postfix'] = stats
import time
m['v'] = time.strftime('%Y%m%d%H%M')
json.dump(m, open(os.path.join(D, 'meta.json'), 'w'), ensure_ascii=False)
print(stats)
