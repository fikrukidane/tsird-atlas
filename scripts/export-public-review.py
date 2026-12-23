"""Freeze only reviewed public fields from a verified local Kiremt build."""
from pathlib import Path
import json, re
import drought_trends as dt

out = Path('/out')
d = dt.read_snapshot()
key = d['key']
assert key == '9b4b786efc72c05c351a7ef098e2e97e40069021c9bb58f276d44171cb4d41f0'
assert d['experimental'] and not d['synthetic'] and d['end']==2026
a = dt.read_analytics(key)
assert a and all(d['lineage'][f'{year}-{month:02}']['status']=='verified-final-native-grid' for year in range(1991,2027) for month in range(6,10))
s = dt.describe(d)
assert s['counts']['Woreda']['eligible']==43 and s['counts']['Woreda']['assessed']==46
def save(name,obj):
    data=json.dumps(obj,allow_nan=False,ensure_ascii=False,separators=(',',':'))
    assert not re.search(r'localhost|127\.0\.0\.1|/data/|/work/|[A-Z]:\\\\|bearer |https?://|development/|\bDEV\b',data,re.I)
    (out/name).write_text(data,encoding='utf8')
public={k:d[k] for k in ['key','boundary','method','end','built','experimental','grid']}
public.update(summary=s,scientific_approval='Pending · experimental public review',lineage={k:{'status':v['status']} for k,v in d['lineage'].items()},analytics=dict(available=True,built=a['built'],checks=a['checks'],region_monthly=a['region_monthly'],sensitivity=a['sensitivity']['summary']))
rows=[]
fields='anomaly ci dry end geometry high id intercept latest latest_percentile level low n name name_ti nonlocality invalid_geometry p parent q reason review rho slope start status spatial_coverage'.split()
for i,r in enumerate(d['rows']):
    h=r['history']
    row={k:r[k] for k in fields if k in r}
    row.update(area={'total':sum(r.get('area',{}).values())},history={k:v for k,v in h.items() if k!='seasons'} if h else None,profile=i)
    rows.append(row)
for i in range(0,len(rows),64):
    details=[]
    for r in d['rows'][i:i+64]:
        level,uid=r['level'],r['id']
        details.append(dict(id=uid,level=level,history=r['history'],interpretation=dt.interpret(r,r['history'],d['end']),monthly=a['monthly'][level].get(uid),sensitivity=dict(ends=a['sensitivity']['ends'],fields=a['sensitivity']['fields'],values=a['sensitivity']['rows'][level].get(uid))))
    save(f'profiles-{i//64}.json',dict(key=key,details=details))
save('summary.json',dict(public,rows=rows))
print(len(rows),s['region']['latest'],s['record_low_area_pct'])
