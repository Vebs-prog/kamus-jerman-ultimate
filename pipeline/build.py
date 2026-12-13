"""Build the compact dictionary data for the Kamus app.

Inputs (Kaikki.org / Wiktionary, CC BY-SA 4.0 + GFDL):
  en_de.jsonl     English Wiktionary, German entries
  de_extract.jsonl German Wiktionary extract (all languages; we use lang_code=de)
  pivot.json      from 01_pivot.py (English Wiktionary translation tables)
Output dir:
  index.tsv.gz   one lemma per line (sorted by normalized key); line no = id
  forms.tsv.gz   normalized form -> ids/slots (sorted)
  d/NNN.json.gz  detail shards (SHARD ids per file)
"""
import orjson, sys, os, re, gzip, collections, unicodedata
from wordfreq import zipf_frequency, word_frequency
import math

EN, DE, PIVOT, OUT = sys.argv[1:5]
SHARD = 2000
os.makedirs(OUT + '/d', exist_ok=True)

POS_MAP = {'noun': 'n', 'verb': 'v', 'adj': 'a', 'adv': 'adv', 'prep': 'prep', 'postp': 'prep', 'conj': 'konj',
           'pron': 'pron', 'det': 'art', 'article': 'art', 'num': 'num', 'intj': 'intj', 'particle': 'part',
           'phrase': 'phr', 'prep_phrase': 'phr', 'proverb': 'phr', 'name': 'name', 'abbrev': 'abk',
           'contraction': 'abk', 'prefix': 'affix', 'suffix': 'affix', 'affix': 'affix', 'circumfix': 'affix'}

def norm(s):
    s = s.lower().replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('ß', 'ss')
    return s

THEMEN = ['Alltag & Wohnen', 'Studium & Wissenschaft', 'Technik, Physik & IT', 'Arbeit & Wirtschaft',
          'Gesellschaft & Politik', 'Umwelt & Natur', 'Gesundheit & Körper', 'Kommunikation & Gefühle', 'Reisen & Verkehr']
TOPIC2TH = {}
for th, keys in enumerate([
    'cooking food household clothing furniture beverages drinks cuisine fashion textiles games toys hobbies Kochkunst Gastronomie Haushalt Mode',
    'sciences science mathematics math linguistics grammar philosophy education academia history logic statistics chemistry astronomy geology archaeology literature rhetoric Mathematik Linguistik Philosophie Geschichte Chemie Literaturwissenschaft Soziologie Sprachwissenschaft Astronomie',
    'physics computing technology engineering electronics electrical-engineering mechanics internet programming software computer-sciences telecommunications Physik EDV Technik Informatik Elektrotechnik',
    'business economics finance trade accounting banking commerce marketing insurance manufacturing management Wirtschaft Finanzwesen Handel Bankwesen',
    'politics government law legal military religion sociology media journalism Christianity Catholicism theology Politik Recht Militär Theologie Katholizismus Religion',
    'ecology environment botany zoology biology weather meteorology climatology geography nature agriculture forestry ornithology mycology Biologie Botanik Zoologie Geographie Meteorologie Landwirtschaft Jägersprache Mykologie',
    'medicine anatomy pathology pharmacology health sports physiology dentistry psychiatry Medizin Anatomie Sport Laufsport',
    'psychology emotions communication music arts Musik Psychologie Kunst',
    'transport nautical aviation rail-transport automotive travel tourism road-transport vehicles Seemannssprache Verkehr Luftfahrt Schifffahrt'
]):
    for k in keys.split():
        TOPIC2TH[k.lower()] = th

REG = {'colloquial': 'U', 'informal': 'U', 'slang': 'U', 'casual': 'U', 'vulgar': 'U', 'umgangssprachlich': 'U',
       'formal': 'G', 'literary': 'G', 'poetic': 'G', 'gehoben': 'G', 'bildungsspr.': 'G', 'elevated': 'G', 'amtlich': 'G',
       'jargon': 'F', 'technical': 'F', 'fachsprachlich': 'F',
       'archaic': 'A', 'dated': 'A', 'outdated': 'A', 'obsolete': 'A', 'historical': 'A', 'veraltet': 'A',
       'regional': 'R', 'Austrian German': 'R', 'Swiss Standard German': 'R', 'Austria': 'R', 'Switzerland': 'R',
       'North German': 'R', 'South-German': 'R', 'Bavarian': 'R', 'dialectal': 'R'}

# verb slots
PERS = [('first-person', 'singular'), ('second-person', 'singular'), ('third-person', 'singular'),
        ('first-person', 'plural'), ('second-person', 'plural'), ('third-person', 'plural')]
def verb_slot(tags):
    t = set(tags)
    if 'multiword-construction' in t or 'subordinate-clause' in t:
        return None
    if t >= {'infinitive', 'infinitive-zu'}: return 30
    if t == {'infinitive'}: return 0
    if 'participle' in t and 'present' in t: return 1
    if 'participle' in t and 'past' in t: return 2
    if 'imperative' in t:
        return 28 if 'singular' in t else 29
    base = None
    if 'subjunctive-i' in t: base = 16
    elif 'subjunctive-ii' in t: base = 22
    elif 'indicative' in t and 'present' in t: base = 4
    elif 'indicative' in t and 'preterite' in t: base = 10
    if base is None: return None
    for i, (p, n) in enumerate(PERS):
        if p in t and n in t: return base + i
    return None
NVSLOTS = 31

CASES = ['nominative', 'genitive', 'dative', 'accusative']
def noun_slot(tags):
    t = set(tags)
    c = [i for i, k in enumerate(CASES) if k in t]
    if len(c) != 1: return None
    if 'plural' in t: return 4 + c[0]
    if 'singular' in t: return c[0]
    return None

CASE_ABBR = {'acc': 'Akk', 'accusative': 'Akk', 'dat': 'Dat', 'dative': 'Dat', 'gen': 'Gen', 'genitive': 'Gen', 'inf': 'Inf'}
def parse_obj(arg):
    res = []
    for part in arg.split('+'):
        part = re.sub(r'<[^>]*>', '', part).strip()
        if not part: continue
        m = re.match(r'^:([a-zäöüß]+)(?:\((\w+)\)|&(\w+))?', part)
        if m:
            case = CASE_ABBR.get(m.group(2) or m.group(3) or '', '')
            res.append({'p': m.group(1), 'c': case})
        elif part in CASE_ABBR:
            res.append({'p': '', 'c': CASE_ABBR[part]})
    return res

entries = {}   # (word, poscode) -> dict
def get(word, pc):
    k = (word, pc)
    e = entries.get(k)
    if e is None:
        e = entries[k] = {'w': word, 'p': pc, 'en': [], 'de': [], 'sy': [], 'an': [], 'fam': [], 'th': set(), 'rg': set(),
                          'tags': set(), 'rek': [], 'src': set(), 'forms_raw': [], 'ety_from': set(), 'exde': []}
    return e

def add_unique(lst, items, cap):
    for x in items:
        if x and x not in lst and len(lst) < cap:
            lst.append(x)

formof_extra = []   # (form, lemma, poscode, desc)

print('reading en ...', flush=True)
for line in open(EN, 'rb'):
    d = orjson.loads(line)
    pc = POS_MAP.get(d.get('pos'))
    if not pc: continue
    word = d['word']
    senses = d.get('senses', [])
    real = [s for s in senses if not s.get('form_of') and not s.get('alt_of') and s.get('glosses')]
    for s in senses:
        fo = s.get('form_of') or s.get('alt_of')
        if fo and s.get('glosses'):
            formof_extra.append((word, fo[0].get('word'), pc, s['glosses'][0][:80]))
    if not real: continue
    e = get(word, pc)
    e['src'].add('en')
    for s in real[:14]:
        tags = s.get('tags', [])
        rk = []
        for t in s.get('info_templates', []) or []:
            if t.get('name') == '+obj':
                rk += parse_obj(t.get('args', {}).get('2', ''))
        ex = []
        for x in s.get('examples', []) or []:
            if x.get('type') == 'example' and x.get('text') and len(x['text']) < 200:
                ex.append([x['text'], x.get('english') or x.get('translation') or ''])
            if len(ex) >= 2: break
        g = s['glosses'][-1]
        sense = {'g': g[:300]}
        st = [t for t in tags if t in ('transitive', 'intransitive', 'reflexive', 'colloquial', 'formal', 'figurative', 'informal',
                                         'slang', 'archaic', 'dated', 'regional', 'literary', 'impersonal', 'rare', 'vulgar', 'derogatory', 'humorous')]
        if st: sense['t'] = st
        if ex: sense['x'] = ex
        if rk:
            sense['r'] = rk
            for r in rk:
                if r['p'] and r['c'] != 'Inf' and r not in e['rek']: e['rek'].append(r)
        e['en'].append(sense)
        for t in tags:
            if t in REG: e['rg'].add(REG[t])
            if t == 'reflexive': e['tags'].add('refl')
        for tp in s.get('topics', []) or []:
            if tp.lower() in TOPIC2TH: e['th'].add(TOPIC2TH[tp.lower()])
        if 'masculine' in tags and pc == 'n': e.setdefault('gs', set()).add('m')
        if 'feminine' in tags and pc == 'n': e.setdefault('gs', set()).add('f')
        if 'neuter' in tags and pc == 'n': e.setdefault('gs', set()).add('n')
        if 'plural-only' in tags or 'plural only' in tags: e.setdefault('gs', set()).add('pl')
        if pc == 'n' and 'weak' in tags: e['tags'].add('ndekl')
    for k, cap in (('synonyms', 'sy'), ('antonyms', 'an')):
        add_unique(e[cap], [x.get('word') for x in d.get(k, [])], 20)
        for s in real:
            add_unique(e[cap], [x.get('word') for x in s.get(k, [])], 20)
    add_unique(e['fam'], [x.get('word') for x in d.get('derived', [])], 60)
    add_unique(e['fam'], [x.get('word') for x in d.get('related', [])], 80)
    for s in d.get('sounds', []):
        if 'ipa' in s and 'ipa' not in e: e['ipa'] = s['ipa']
        if 'mp3_url' in s and 'au' not in e: e['au'] = s['mp3_url']
    for f in d.get('forms', []):
        e['forms_raw'].append((f.get('form', ''), tuple(f.get('tags', [])), f.get('source', '')))
    for h in d.get('head_templates', []):
        exp = h.get('expansion', '')
        if pc == 'v':
            if 'strong' in exp: e['tags'].add('stark')
            if 'irregular' in exp: e['tags'].add('unreg')
            if 'weak' in exp and 'strong' not in exp: e['tags'].add('schwach')
    for t in d.get('etymology_templates', []) or []:
        if t.get('name') in ('af', 'affix', 'suffix', 'surf', 'deverbal', 'back-formation', 'bf', 'conversion', 'nominalization'):
            a = t.get('args', {})
            vals = [a.get(k, '') for k in ('2', '3', '4')]
            if a.get('1') == 'de' and (t.get('name') not in ('af', 'affix', 'surf') or any(v.startswith('-') for v in vals)):
                for kk in ('2', '3'):
                    v = a.get(kk)
                    if v and not v.startswith('-') and not v.endswith('-'): e['ety_from'].add(v)
    if word.startswith('sich '): e['tags'].add('refl')

print('entries after en', len(entries), flush=True)

print('reading de ...', flush=True)
de_id = {}
for line in open(DE, 'rb'):
    if b'Grundformeintrag (Deutsch)' not in line: continue
    d = orjson.loads(line)
    if d.get('lang_code') != 'de': continue
    pc = POS_MAP.get(d.get('pos'))
    if not pc: continue
    word = d['word']
    if word.startswith('Flexion:') or word.startswith('Reim:'): continue
    senses = [s for s in d.get('senses', []) if s.get('glosses') and 'form-of' not in s.get('tags', [])]
    if not senses: continue
    e = get(word, pc)
    e['src'].add('de')
    for s in senses[:10]:
        e['de'].append(s['glosses'][0][:250])
        for t in s.get('tags', []) + s.get('raw_tags', []):
            if t in REG: e['rg'].add(REG[t])
            if t.lower() in TOPIC2TH: e['th'].add(TOPIC2TH[t.lower()])
            if t == 'reflexive': e['tags'].add('refl')
        if len(e['exde']) < 3:
            for x in s.get('examples', [])[:1]:
                t = x.get('text', '')
                if t and len(t) < 180 and not t.startswith('„'): e['exde'].append(t)
    for k, cap in (('synonyms', 'sy'), ('antonyms', 'an')):
        add_unique(e[cap], [x.get('word') for x in d.get(k, [])], 20)
    add_unique(e['fam'], [x.get('word') for x in d.get('derived', [])], 80)
    trs = d.get('translations', [])
    idw = [t['word'] for t in trs if t.get('lang_code') == 'id' and t.get('word')]
    if idw: de_id[(word, pc)] = list(dict.fromkeys(idw))[:6]
    if not e['en']:
        enw = [t['word'] for t in trs if t.get('lang_code') == 'en' and t.get('word')]
        if enw: e['en_tr'] = list(dict.fromkeys(enw))[:6]
    tags = d.get('tags', [])
    if pc == 'n':
        gs = e.setdefault('gs', set())
        if not gs:
            for g, c in (('masculine', 'm'), ('feminine', 'f'), ('neuter', 'n')):
                if g in tags: gs.add(c)
    for s in d.get('sounds', []):
        if 'ipa' in s and 'ipa' not in e: e['ipa'] = s['ipa']
        if 'mp3_url' in s and 'au' not in e: e['au'] = s['mp3_url']
    if not any(src == 'conjugation' or src == 'declension' for _, _, src in e['forms_raw']):
        for f in d.get('forms', []):
            tg = list(f.get('tags', []))
            pr = f.get('pronouns', [])
            if pc == 'v' and pr:
                tg2 = set(tg)
                if 'present' in tg2: tg2 |= {'indicative'}
                if 'past' in tg2: tg2 = (tg2 - {'past'}) | {'indicative', 'preterite'}
                p = pr[0]
                pm = {'ich': ('first-person', 'singular'), 'du': ('second-person', 'singular'), 'er': ('third-person', 'singular')}.get(p)
                if pm: tg2 |= set(pm)
                tg = list(tg2)
            if pc == 'v' and 'past' in tg and 'participle' in tg: pass
            e['forms_raw'].append((f.get('form', ''), tuple(tg), 'de'))
            if pc == 'n' and f.get('article') and 'nominative' in tg and 'singular' in tg and not e.get('gs'):
                e['gs'] = {{'der': 'm', 'die': 'f', 'das': 'n'}.get(f['article'], '')} - {''}

print('entries after de', len(entries), flush=True)

pv = orjson.loads(open(PIVOT, 'rb').read())
pivot, en2id = pv['pivot'], pv['en2id']

STOP = set('a an the to of be one something someone oneself with for in on at by from as or and up out off into make get become cause somebody someone'.split())
def first_en_head(gloss, single=False):
    g = re.sub(r'\([^)]*\)', '', gloss).strip()
    g = g.split(';')[0].split(',')[0].strip()
    toks = [t for t in re.findall(r"[A-Za-z'-]+", g)]
    toks = [t for t in toks if t.lower() not in STOP]
    if not toks: return None
    if single and len(toks) != 1: return None
    return toks[0]

EN_POS = {'n': 'noun', 'v': 'verb', 'a': 'adj', 'adv': 'adv', 'prep': 'prep', 'konj': 'conj', 'pron': 'pron', 'intj': 'intj'}

# ---- assign ids, Indonesian
stats = collections.Counter()
for (word, pc), e in entries.items():
    idw, src = None, None
    heads = []
    for sn in e['en'][:4]:
        h = first_en_head(sn['g'])
        if h and h not in heads: heads.append(h)
    cands = pivot.get(word, [])
    acc = []
    for h in heads[:2]:
        for enw, sense, ids in cands:
            if enw == h: acc += [x for x in ids if x not in acc]
    if acc: idw, src = acc[:5], 'p'
    if not idw and (word, pc) in de_id:
        idw, src = de_id[(word, pc)], 'w'
    if not idw and pc in EN_POS:
        single = [h for h in (first_en_head(sn['g'], True) for sn in e['en'][:4]) if h]
        for h in single:
            lst = en2id.get(h + '|' + EN_POS[pc])
            if lst:
                idw, src = lst[0][1][:4], 'l'; break
    if not idw and cands:
        alltext = ' '.join(sn['g'] for sn in e['en']).lower()
        for enw, sense, ids in cands:
            if enw.lower() in alltext: acc += [x for x in ids if x not in acc]
        if acc: idw, src = acc[:4], 'p'
    if idw:
        e['id'] = idw; e['ids'] = src
        stats[src] += 1

CUR = os.environ.get('CURATED')
if CUR and os.path.exists(CUR):
    for line in open(CUR, encoding='utf-8'):
        parts = line.rstrip('\n').split('\t')
        if len(parts) < 3 or not parts[2].strip(): continue
        e = entries.get((parts[0], parts[1]))
        if not e: continue
        if e.get('ids') in ('p', 'l', 'w'): stats[e['ids']] -= 1
        e['id'] = [x.strip() for x in parts[2].split(',') if x.strip()][:5]; e['ids'] = 'c'
        stats['c'] += 1
print('ID coverage', stats, flush=True)

# ---- noun/verb/adj tables
def build_tables(e):
    pc = e['p']
    fr = e['forms_raw']
    if pc == 'v':
        vf = [''] * NVSLOTS
        for form, tags, src in fr:
            if not form or form in ('-', '—'): continue
            if 'auxiliary' in tags:
                if 'aux' not in e and src != 'conjugation' and not any(t in tags for t in ('colloquial', 'Northwest-German', 'regional')):
                    e['aux'] = form
                continue
            if 'table-tags' in tags or 'inflection-template' in tags or 'class' in tags: continue
            if 'past' in tags and 'participle' not in tags and not 'preterite' in tags and src != 'de':
                if not vf[10]: vf[10] = form; vf[12] = form
                continue
            if set(tags) >= {'present', 'singular', 'third-person'} and 'indicative' not in tags and src != 'de':
                if not vf[6]: vf[6] = form
                continue
            sl = verb_slot(tags)
            if sl is None: continue
            if 'rare' in tags and vf[sl]: continue
            if not vf[sl]: vf[sl] = form
            elif form not in vf[sl].split(' / ') and vf[sl].count(' / ') < 1: vf[sl] += ' / ' + form
        if not vf[0]: vf[0] = e['w']
        if any(vf[4:28]) or vf[2]:
            e['vf'] = vf
        if any(' ' in (x or '') for x in vf[4:16]) and not e['w'].startswith('sich '):
            e['tags'].add('trennbar')
        if e.get('aux', '').startswith('haben or sein'): e['aux'] = 'haben/sein'
    elif pc == 'n':
        nf = [''] * 8
        for form, tags, src in fr:
            sl = noun_slot(tags)
            if sl is None or not form: continue
            if not nf[sl]: nf[sl] = form
            elif form not in nf[sl].split(' / ') and nf[sl].count(' / ') < 1: nf[sl] += ' / ' + form
        if not nf[1]:
            for form, tags, src in fr:
                if tags == ('genitive',): nf[1] = form; break
        if not nf[4]:
            for form, tags, src in fr:
                if tags == ('plural',): nf[4] = form; break
        if not nf[0]: nf[0] = e['w']
        e['nf'] = nf
        if 'm' in e.get('gs', set()) and nf[1] and nf[1].split(' / ')[0].endswith('en') and not nf[1].endswith('s') and nf[3].endswith('en'):
            e['tags'].add('ndekl')
        if not any(nf[4:]): e['tags'].add('nopl')
    elif pc == 'a':
        comp = sup = ''
        for form, tags, src in fr:
            if tags == ('comparative',) and not comp: comp = form
            if tags == ('superlative',) and not sup: sup = form
            if src == 'de' and 'comparative' in tags and not comp: comp = form
            if src == 'de' and 'superlative' in tags and not sup: sup = form
        if comp or sup: e['af'] = [comp, sup]
        if any('table-tags' in t and f == 'no-table-tags' for f, t, s in fr): pass

for e in entries.values():
    build_tables(e)

# ---- frequency / level
def level(z):
    if z >= 5.4: return 'A1'
    if z >= 4.9: return 'A2'
    if z >= 4.3: return 'B1'
    if z >= 3.7: return 'B2'
    if z >= 3.0: return 'C1'
    return 'C2'

lower_words = {w for (w, pc) in entries if w[:1].islower()}
verbs_set = {w for (w, pc) in entries if pc == 'v'}
verb_forms = {}
for (w0, pc0), e0 in entries.items():
    if pc0 == 'v':
        zv = zipf_frequency(w0, 'de')
        if zv < 5.0: continue
        for f0, t0, s0 in e0['forms_raw']:
            if f0 and ' ' not in f0 and f0.lower() != w0.lower(): verb_forms.setdefault(f0.lower(), set()).add(w0)
all_heads = {w.lower() for (w, pc) in entries}
by_word = collections.defaultdict(list)
for (w0, pc0), e0 in entries.items():
    by_word[w0].append((len(e0['en']) + len(e0['de']) + (5 if e0.get('id') else 0), pc0))
secondary = set()
for w0, lst in by_word.items():
    if len(lst) > 1:
        lst.sort(reverse=True)
        for _, pc0 in lst[1:]:
            if pc0 in ('a', 'v', 'n', 'intj', 'adv') and lst[0][1] != pc0: secondary.add((w0, pc0))
adj_set = {w.lower() for (w, pc) in entries if pc == 'a'}
closed_words = {w for (w, pc) in entries if pc in ('art', 'pron', 'konj', 'prep', 'part')}
func_words = {w for (w, pc) in entries if w[:1].islower() and pc in ('art', 'pron', 'konj', 'prep', 'part', 'adv', 'intj', 'num')}
for e in entries.values():
    w = e['w']
    nomadj = e['p'] == 'n' and w[:1].isupper() and ((w.endswith('e') and w.lower()[:-1] in adj_set) or (w[-2:] in ('er', 'es', 'en') and (w.lower()[:-2] in adj_set or w.lower()[:-1] in adj_set)))
    nominf = e['p'] == 'n' and w[:1].isupper() and w.lower() in verbs_set
    collide = w[:1].isupper() and e['p'] == 'n' and not nominf and (len(w) <= 3 or w.lower() in func_words or w.lower() in verb_forms or (not e['en'] and w.lower() in lower_words))
    if ' ' in w:
        z = 0.0
    else:
        base = 0.0 if ('-' in w or '*' in w or collide) else word_frequency(w, 'de')
        if nominf or nomadj: base *= 0.1
        if (w, e['p']) in secondary: base *= 0.03
        forms_set = set()
        for fx in (e.get('nf') or []) + (e.get('vf') or [])[:30] + (e.get('af') or []):
            for f1 in (fx or '').split(' / '):
                if f1 and ' ' not in f1 and f1 != w and '-' not in f1 and f1.lower() not in all_heads and not (verb_forms.get(f1.lower(), set()) - {w}): forms_set.add(f1)
        fsum = 0.0 if nomadj else sum(word_frequency(f1, 'de') for f1 in list(forms_set)[:40])
        if (w, e['p']) in secondary: fsum *= 0.03
        if e['p'] == 'v' and base > 30 * fsum: base = fsum * 3
        if e['p'] == 'v' and w in ('einen', 'abern', 'weitern', 'mannen', 'haten', 'malen', 'mehren', 'schonen', 'weilen', 'neinen', 'letzen', 'statten', 'nachten', 'dingen', 'gilten', 'kopfen', 'muttern', 'stücken'): base *= 0.01; fsum *= 0.01
        if e['p'] == 'a' and w in closed_words: base *= 0.03; fsum *= 0.03
        tot = base + fsum
        z = max(0.0, round(math.log10(tot * 1e9), 2)) if tot > 0 else 0.0
        if collide and z > 0: z = min(z + 0.3, 5.0)
    if e['p'] == 'name': z = min(z, 3.0)
    if w[:1].isupper() and w.lower() in lower_words and e['p'] != 'n': z = max(0.0, z - 2.5)
    if e['p'] == 'n' and w[:1].islower(): z = max(0.0, z - 3)
    if len(w) > 1 and w.isupper(): z = min(z, 2.0)
    if any(ch.isdigit() for ch in w): z = 0.0
    e['z'] = z
    e['lv'] = level(z) if z > 0 else ''

# ---- transformations
nouns = {w for (w, pc) in entries if pc == 'n'}
verbs = {w for (w, pc) in entries if pc == 'v'}
adjs = {w for (w, pc) in entries if pc == 'a'}
FVG_VERBS = {'treffen', 'nehmen', 'bringen', 'stellen', 'kommen', 'ziehen', 'stehen', 'führen', 'geben', 'finden', 'haben',
             'machen', 'leisten', 'üben', 'erteilen', 'halten', 'setzen', 'legen', 'erfahren', 'erhalten', 'gelangen', 'treten',
             'fassen', 'aufnehmen', 'ergreifen', 'durchführen', 'vornehmen', 'unternehmen', 'ausüben', 'erheben', 'genießen', 'gehen', 'sein'}
tr = collections.defaultdict(lambda: {'n': set(), 'v': set(), 'a': set(), 'fvg': set()})
for (w, pc), e in entries.items():
    if pc == 'n':
        for src in e['ety_from']:
            if src in verbs: tr[(w, 'n')]['v'].add(src); tr[(src, 'v')]['n'].add(w)
            if src in adjs: tr[(w, 'n')]['a'].add(src); tr[(src, 'a')]['n'].add(w)
        if w.endswith('ung'):
            v = w[:-3].lower() + 'en'
            for cand in (v, w[:-3].lower() + 'n'):
                if cand in verbs: tr[(w, 'n')]['v'].add(cand); tr[(cand, 'v')]['n'].add(w)
    if pc == 'a':
        for src in e['ety_from']:
            if src in verbs: tr[(w, 'a')]['v'].add(src); tr[(src, 'v')]['a'].add(w)
    if pc == 'v':
        for src in e['ety_from']:
            if src in nouns: tr[(w, 'v')]['n'].add(src); tr[(src, 'n')]['v'].add(w)
    if pc == 'phr' or (' ' in w and pc in ('v',)):
        toks = w.split()
        if len(toks) >= 2 and toks[-1] in FVG_VERBS:
            for t in toks[:-1]:
                if t[:1].isupper() and t in nouns:
                    tr[(t, 'n')]['fvg'].add(w)
                    for v in tr[(t, 'n')]['v']: tr[(v, 'v')]['fvg'].add(w)
# second pass: verbs get FVG of their nouns
for (w, pc), t in list(tr.items()):
    if pc == 'n':
        for v in t['v']:
            tr[(v, 'v')]['fvg'] |= t['fvg']
# derived noun -> verb shift in Rektion
for k, e in entries.items():
    if k in tr:
        t = tr[k]
        e['tr'] = {kk: sorted(vv)[:12] for kk, vv in t.items() if vv}

# ---- order & ids
keys = sorted(entries.keys(), key=lambda k: (norm(k[0]), k[0], k[1]))
idx = {k: i for i, k in enumerate(keys)}
print('total lemmas', len(keys), flush=True)

FLAG = {'refl': 1, 'trennbar': 2, 'prep': 4, 'stark': 8, 'unreg': 16, 'ndekl': 32, 'id': 64, 'nopl': 128}
def short_en(e):
    if e['en']: return re.sub(r'\s+', ' ', e['en'][0]['g'])[:70]
    if e.get('en_tr'): return ', '.join(e['en_tr'][:3])[:70]
    return ''

def gender(e):
    gs = e.get('gs') or set()
    order = [g for g in ('m', 'f', 'n', 'pl') if g in gs]
    return ''.join(order)

with gzip.open(OUT + '/index.tsv.gz', 'wt', encoding='utf-8', compresslevel=9) as f:
    for k in keys:
        e = entries[k]
        fl = 0
        for t in e['tags']:
            fl |= FLAG.get(t, 0)
        if e['rek']: fl |= 4
        if e.get('id'): fl |= 64
        th = 0
        for t in e['th']: th |= 1 << t
        rg = ''.join(sorted(e['rg']))
        row = [e['w'], e['p'], gender(e), short_en(e).replace('\t', ' '), ', '.join(e.get('id', [])[:3]).replace('\t', ' '),
               str(round(e['z'] * 10)), str(fl), str(th), rg, e['lv']]
        f.write('\t'.join(row) + '\n')

# ---- forms index
forms = collections.defaultdict(set)
def addform(form, i, slot):
    if not form or len(form) > 40: return
    forms[norm(form)].add((i, slot))

for k in keys:
    e = entries[k]; i = idx[k]
    w = e['w']
    addform(w, i, 0 if e['p'] != 'n' else 100)
    if e['p'] == 'v':
        vf = e.get('vf') or []
        for sl, val in enumerate(vf):
            for form in val.split(' / ') if val else []:
                toks = form.split()
                if len(toks) == 2 and sl not in (0, 1, 2, 30):
                    addform(toks[0], i, 300 + sl)  # separated
                    addform(toks[1] + toks[0], i, 50 + sl)  # Nebensatz
                elif len(toks) == 1:
                    addform(form, i, sl)
        for form, tags, src in e['forms_raw']:
            if 'subordinate-clause' in tags and ' ' not in form:
                addform(form, i, 50 + (verb_slot([t for t in tags if t != 'subordinate-clause']) or 0))
        if w.startswith('sich '):
            addform(w[5:], i, 0)
    elif e['p'] == 'n':
        for sl, val in enumerate(e.get('nf', [])):
            for form in val.split(' / ') if val else []:
                addform(form, i, 100 + sl)
    elif e['p'] == 'a':
        comp, sup = (e.get('af') or ['', ''])
        if comp: addform(comp, i, 201)
        if sup:
            s = sup.replace('am ', '')
            addform(s, i, 202)

ids_by_word = collections.defaultdict(list)
for k in keys: ids_by_word[(k[0], k[1])].append(idx[k])
extra = 0
for form, lemma, pc, desc in formof_extra:
    if not lemma: continue
    i = idx.get((lemma, pc))
    if i is None: continue
    if (i, 255) in forms[norm(form)] or any(x[0] == i for x in forms[norm(form)]): continue
    forms[norm(form)].add((i, 255)); extra += 1
print('forms keys', len(forms), 'extra from form-of', extra, flush=True)

with gzip.open(OUT + '/forms.tsv.gz', 'wt', encoding='utf-8', compresslevel=9) as f:
    for key in sorted(forms):
        vals = sorted(forms[key], key=lambda v: (v[1] >= 300, -entries[keys[v[0]]]['z'], v[0], v[1]))
        f.write(key + '\t' + ','.join(f'{i}:{s}' for i, s in vals[:24]) + '\n')

# ---- detail shards
def detail(e):
    d = {'w': e['w'], 'p': e['p']}
    g = gender(e)
    if g: d['g'] = g
    for k in ('ipa', 'au', 'id', 'ids', 'vf', 'nf', 'af', 'aux', 'tr', 'en_tr'):
        if e.get(k): d[k] = e[k]
    if e['en']: d['en'] = e['en']
    if e['de']: d['de'] = list(dict.fromkeys(e['de']))
    if e['exde']: d['exde'] = e['exde']
    for k in ('sy', 'an', 'fam', 'rek'):
        if e[k]: d[k] = e[k]
    if e['tags']: d['tags'] = sorted(e['tags'])
    if e['th']: d['th'] = sorted(e['th'])
    if e['rg']: d['rg'] = sorted(e['rg'])
    d['z'] = round(e['z'], 2); d['lv'] = e['lv']
    d['src'] = sorted(e['src'])
    return d

nshard = (len(keys) + SHARD - 1) // SHARD
for s in range(nshard):
    chunk = [detail(entries[k]) for k in keys[s * SHARD:(s + 1) * SHARD]]
    with gzip.open(f'{OUT}/d/{s}.json.gz', 'wb', compresslevel=9) as f:
        f.write(orjson.dumps(chunk))
meta = {'count': len(keys), 'forms': len(forms), 'shard': SHARD, 'nshard': nshard, 'themen': THEMEN,
        'idStats': dict(stats), 'built': '2026-12-13', 'source': 'Wiktionary via Kaikki.org (CC BY-SA 4.0 / GFDL), wordfreq (Apache-2.0)'}
open(OUT + '/meta.json', 'wb').write(orjson.dumps(meta))
print('done', meta, flush=True)
