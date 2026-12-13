# Extract from English Wiktionary: per English (word,pos) sense-groups of German + Indonesian translations.
import orjson, sys, collections
src, out = sys.argv[1], sys.argv[2]
pivot = {}   # german word -> list of [id words] (sense-aligned)
en2id = {}   # "word|pos" -> list of (sense, [id words])
n=0
for line in open(src,'rb'):
    if b'"lang_code": "en"' not in line[:400] and b'"lang_code":"en"' not in line[:400]:
        pass
    if b'"id"' not in line: continue
    d = orjson.loads(line)
    if d.get('lang_code') != 'en': continue
    trs = list(d.get('translations', []))
    for s in d.get('senses', []): trs += s.get('translations', [])
    groups = collections.defaultdict(lambda: {'de': [], 'id': []})
    for t in trs:
        lc = t.get('lang_code'); w = t.get('word')
        if not w or lc not in ('de', 'id'): continue
        groups[t.get('sense', '')][lc].append(w)
    if not groups: continue
    key = d['word'] + '|' + d.get('pos', '')
    lst = []
    for sense, g in groups.items():
        if g['id']:
            lst.append((sense, list(dict.fromkeys(g['id']))))
            for dw in g['de']:
                pivot.setdefault(dw, []).append([d['word'], sense, list(dict.fromkeys(g['id']))[:4]])
    if lst: en2id.setdefault(key, []).extend(lst)
    n += 1
open(out, 'wb').write(orjson.dumps({'pivot': pivot, 'en2id': en2id}))
print('entries', n, 'pivot de words', len(pivot), 'en2id', len(en2id))
