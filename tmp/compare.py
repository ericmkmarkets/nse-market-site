import json,urllib.request,csv,io,datetime,collections
UA={'User-Agent':'Mozilla/5.0'}
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=90).read()
M={}; names={}
for i,v in [('5hk4zw32f5',1),('73rb78pmzw',2),('97hkwn5y3x',4),('jmcdmnyh2s',1),('ss5pfw8xnk',1),('2b63rx67xt',2),('hvmhnp7f9r',1)]:
    try: fs=json.loads(get(f'https://data.mendeley.com/public-api/datasets/{i}/files?folder_id=root&version={v}'))
    except Exception as e: print('ERR',i,e); continue
    for f in fs:
        if 'all_stocks' not in f['filename'] or any(y in f['filename'] for y in('2007','2008','2009')): continue
        rows=list(csv.reader(io.StringIO(get(f['content_details']['download_url']).decode('latin1')))); h=[x.strip().lower() for x in rows[0]]
        ds=[r[0] for r in rows[1:] if r and r[0]]; print('FILE',f['filename'],len(rows),h,ds[0],ds[-1])
        c={k:h.index(k) for k in('date','code','name','day price','volume')}
        for r in rows[1:]:
            if len(r)<len(h)-1: continue
            t=r[c['date']].strip(); d=None
            for p in('%m/%d/%Y','%d-%b-%y','%Y-%m-%d','%d-%b-%Y','%d/%m/%Y'):
                try: d=datetime.datetime.strptime(t,p).date().isoformat(); break
                except ValueError: pass
            def n(x):
                try: return float(x.replace(',',''))
                except ValueError: return None
            p=n(r[c['day price']]); 
            if d and p: M.setdefault(r[c['code']].strip(),{})[d]=(p,n(r[c['volume']])); names[r[c['code']].strip()]=r[c['name']]
S='https://ericmkmarkets.github.io/nse-market-site/data/'
E=json.loads(get(S+'latest.json'))['sections']['equities']['rows']; syms=[r['s'] for r in E]
print('CODES',{k:(names[k],len(v)) for k,v in M.items() if k not in syms and not k.startswith('^')})
AL={'LBTY':['CFCI'],'HFCB':['HFCK'],'IMH':['I&M'],'ABSA':['BBK'],'NCBA':['NIC'],'SBIC':['CFC'],'SLAM':['PAFR'],'OCH':['OCH'],'SGL':['SGL'],'CRWN':['BERG','CRWN'],'KEGN':['KEGN'],'TOTL':['TOTL'],'BRIT':['BRIT'],'SKL':['SKL'],'SCBK':['SCBK'],'NBV':['NBV']}
tot=collections.Counter()
for s in syms:
    try: j=json.loads(get(S+f'history/{s}.json'))
    except Exception as e: print('no',s); continue
    m={}
    for a in AL.get(s,[])+[s]: m.update(M.get(a,{}))
    both=eq=0; big=[]; small=0; vm=0; vb=0
    for d,c,v in zip(j['d'],j['c'],j['v']):
        if d not in m or not c: continue
        p,q=m[d]; both+=1
        if abs(c/p-1)<.0005: eq+=1
        elif abs(c/p-1)>.10: big.append((d,c,p,v,q))
        else: small+=1
        if v is not None and q: vb+=1; vm+=abs(v/q-1)>.02
    tot.update(both=both,eq=eq,small=small,big=len(big))
    print('CMP',s,'days',len(j['d']),'both',both,'equal',eq,'small',small,'big',len(big),'vol',vb,'differ',vm)
    if big: print('BIG '+json.dumps([s,big[:60]]))
print('TOTAL',dict(tot))
for s,ds in {'PORT':['2012-10','2012-11-0','2015-08-3','2015-09-0','2017-07-2','2017-07-3'],'LBTY':['2011-08','2017-07-2'],'KPLC':['2010-11-1','2010-11-2','2012-03-0','2024-10-2','2024-10-3'],'KUKZ':['2010-01-2','2010-02-0','2023-03'],'SCAN':['2014-04-2','2014-04-3','2014-05-0','2019-04','2020-07'],'GLD':['2020-03','2026-01']}.items():
    m={}
    for a in AL.get(s,[])+[s]: m.update(M.get(a,{}))
    print('SEC',s,sorted((d,*x) for d,x in m.items() if any(d.startswith(p) for p in ds)))
