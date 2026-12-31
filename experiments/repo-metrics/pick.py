import json,os,random,subprocess,sys
from concurrent.futures import ThreadPoolExecutor
def gh(*a):
    r=subprocess.run(['gh','api',*a],capture_output=True,text=True)
    return json.loads(r.stdout) if r.returncode==0 else None
R=random.Random(int(sys.argv[1]));n=int(sys.argv[2])
qs=[]
for _ in range(n):
    lo=R.choice([20,50,100,200,400,800,1500,2500]);qs.append((lo,min(lo*2,4999),R.choice(['TypeScript','JavaScript','Vue','Svelte','HTML','CSS']),R.randint(1,10),R.random()))
def one(q):
    lo,hi,lang,page,r=q
    d=gh('-X','GET','search/repositories','-f',f'q=stars:{lo}..{hi} language:{lang} pushed:>2026-06-01 archived:false fork:false','-f','per_page=30','-f',f'page={page}')
    out=[]
    for it in (d or {}).get('items',[]):
        out.append(it)
    if not out: return None
    k=int(r*len(out)); order=out[k:]+out[:k]
    for it in order[:12]:
        name=it['full_name']
        if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)),'repos',name.split('/')[1]+'.json')): continue
        b=gh(f'repos/{name}/branches/gh-pages')
        if not b: continue
        sha=b['commit']['sha'];t=gh(f'repos/{name}/git/trees/{sha}?recursive=1')
        p=[(x['path'],x.get('size',0)) for x in (t or {}).get('tree',[]) if x['type']=='blob'];h=[a for a,_ in p if a.endswith('.html')]
        if not h: continue
        return f"{name} | {it['stargazers_count']} stars | {sha[:10]} | {len(p)} files {sum(s for _,s in p)/1e6:.1f} MB | {(it['description'] or '')[:90]} | home {it['homepage']} | {len(h)} html {h[:6]}"
with ThreadPoolExecutor(3) as ex:
    for x in ex.map(one,qs): print(x)
