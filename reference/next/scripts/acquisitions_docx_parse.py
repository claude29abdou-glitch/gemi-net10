"""Parse the acquisitions register (.docx) into import-ready groups (JSON)."""
import json, re, sys, zipfile
from xml.etree import ElementTree as ET

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
src, out = sys.argv[1], sys.argv[2]
root = ET.fromstring(zipfile.ZipFile(src).read('word/document.xml'))

def txt(el):
    return re.sub(r'\s+', ' ', ''.join(t.text or '' for t in el.iter(W + 't'))).strip()

rows = []
for tbl in root.iter(W + 'tbl'):
    for tr in tbl.iter(W + 'tr'):
        rows.append([txt(tc) for tc in tr.findall(W + 'tc')])
rows = [r + [''] * (6 - len(r)) for r in rows[1:]]  # skip header

BRANDS = [('HUAWEI', 'Huawei'), ('HP ', 'HP'), (' HP', 'HP'), ('ZBOOK', 'HP'), ('DELL', 'Dell'), ('XEROX', 'Xerox'),
          ('CISCO', 'Cisco'), ('FORTINET', 'Fortinet'), ('FORTIGATE', 'Fortinet'), ('FN-TRAN', 'Fortinet'),
          ('PUNTUM', 'Pantum'), ('PANTUM', 'Pantum'), ('DASCOM', 'Dascom'), ('WADOO', 'Wadoo'), ('WODOO', 'Wadoo'),
          ('CONDOR', 'Condor'), ('DTSCC', 'DTSCC'), ('KSTAR', 'Kstar'), ('ELEGOO', 'Elegoo'), ('I2S', 'i2S'),
          ('FIBER HOME', 'FiberHome'), ('DALCOM', 'Dalcom'), ('LC002', 'LC002'), ('AID2', 'AID'), ('E22 G5', 'HP'), ('JET MANAGED', 'HP')]

CATS = [  # order matters: first match wins
    (r'baie de batterie|onduleur|\bpdu\b', 'UPS'),
    (r'armoires?|rackable$|moniteur led .*rackable|switch kvm|\bkvm\b', 'BAY-RACK'),
    (r'firewall|fortigate|module fn-tran|commutateur|switch', 'NETWORK'),
    (r'baie de disque|\bsan\b|\bnas\b|serveur|server', 'SERVERS'),
    (r'cam[ée]ra de scanner|support|bac de papier|pidale|p[ée]dale|clavier|souris|adaptateur|graveur|lecteur', 'PERIPHERALS'),
    (r'portable|zbook|laptop', 'PC-PORT'),
    (r'imprimante|table tracante|traceur|scanner', 'PRINTERS'),
    (r'unit[ée] centrale|micro|mono ?bloc|all-in|ordinateur', 'PC-DESK'),
    (r'[ée]cran|moniteur', 'DISPLAYS'),
]

def category(des):
    d = des.lower()
    for pat, code in CATS:
        if re.search(pat, d):
            return code
    return ''

def brand(des):
    d = ' ' + des.upper() + ' '
    for key, name in BRANDS:
        if key in d:
            return name
    return ''

DATE = re.compile(r'(\d{2})/(\d{2})/(\d{4})')

def parse_date_om(s):
    """'06/03/2025186/2025' -> ('2025-03-06', '186/2025', note)"""
    s = s.strip()
    note = ''
    if not s:
        return '', '', ''
    m = re.search(r'bon de liv(?:raison)?\s*(.*)', s, re.I)
    if m:
        note = 'Bon de livraison ' + m.group(1).strip()
        s = s[:m.start()]
    om = ''
    m = re.search(r'(OM\s*:?\s*|PV\s*)(\d+/\d{4})', s, re.I)
    if m:
        om = ('PV ' if m.group(1).upper().startswith('PV') else '') + m.group(2)
        s = s[:m.start()] + s[m.end():]
    d = DATE.search(s)
    date = ''
    if d:
        date = f'{d.group(3)}-{d.group(2)}-{d.group(1)}'
        rest = s[d.end():].strip()
        if not om and re.fullmatch(r'\d+/\d{4}', rest):
            om = rest
    else:
        if s.strip():
            # unreadable date (e.g. '1806/2025'): left blank, original text kept in the notes
            note = (note + ' ' if note else '') + f'Date/O.M d\'origine : "{s.strip()}"'
    return date, om, note

def clean_serial(s):
    s = re.sub(r'^NS\s*:\s*', '', s.strip(), flags=re.I)
    extra = ''
    m = re.search(r'(ADAP\s*:.*)$', s, re.I)
    if m:
        extra = re.sub(r'\s*Lecture\s*:\s*', ' ; Lecteur : ', m.group(1), flags=re.I)
        extra = re.sub(r'ADAP\s*:\s*', 'Adaptateur : ', extra, flags=re.I)
        s = s[:m.start()]
    return s.strip(), extra.strip()

groups, g, cur_des = [], None, ''
for i, (n, c11, des, q, sn, dom) in enumerate(rows):
    if not any([n, c11, des, q, sn, dom]):
        continue
    if n and not c11 and not dom and g is not None and g['c11']:
        # merged cells in the register: same C11 / O.M as the previous acquisition
        c11, dom = g['c11'], g['raw_om']
    if n or c11:
        date, om, note = parse_date_om(dom)
        g = {'no': n, 'c11': c11, 'date': date, 'om': om, 'note': note, 'raw_om': dom, 'equipment': [], 'accessories': []}
        groups.append(g)
        cur_des = ''
    elif dom and g is not None and not g['date']:
        g['date'], g['om'], g['note'] = parse_date_om(dom)
    elif dom and g is not None and parse_date_om(dom)[:2] != (g['date'], g['om']):
        # a sub-line carries its own date/OM (e.g. second batch inside a group): keep it in notes
        g['note'] = (g['note'] + ' | ' if g['note'] else '') + f'Autre réf. date/O.M : {dom}'
    if des:
        cur_des = des
    serial, extra = clean_serial(sn)
    qty = int(q) if q.isdigit() else 1
    nxt = rows[i + 1] if i + 1 < len(rows) else [''] * 6
    if serial and qty > 1 and not (not nxt[2] and nxt[4]):
        # one reference for a whole quantity = product part number, not a serial
        g['accessories'].append({'designation': f'{des} (réf. {serial})', 'quantity': qty})
        continue
    if serial:
        g['equipment'].append({'designation': cur_des, 'serial': serial, 'extra': extra})
    elif des:
        g['accessories'].append({'designation': des, 'quantity': int(q) if q.isdigit() else q})

for g in groups:
    for e in g['equipment']:
        e['category'] = category(e['designation'])
        e['brand'] = brand(e['designation'])

json.dump(groups, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(groups), 'groups,', sum(len(g['equipment']) for g in groups), 'equipment,',
      sum(len(g['accessories']) for g in groups), 'accessory lines')
