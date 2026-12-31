import sys,os,json,random,subprocess,re
# Usage: setup.py owner/name[=alias]…. Clones the built site at its current commit and samples pages with a fixed seed.
root=os.path.dirname(os.path.abspath(__file__))
for full in sys.argv[1:]:
    full,_,alias=full.partition('='); repo=full.split('/')[1]; name=alias or repo; d=f'{root}/sites/{name}'
    if os.path.exists(f'{root}/repos/{name}.json'): print(name,'SKIP: already set up'); continue
    if not os.path.exists(d):
        subprocess.run(['git','clone','-q','--depth','1','--branch','gh-pages',f'https://github.com/{full}.git',d],check=True)
    sha=subprocess.run(['git','-C',d,'rev-parse','HEAD'],capture_output=True,text=True).stdout.strip()
    html=[]
    for b,ds,fs in os.walk(d):
        ds[:]=[x for x in ds if x!='.git']
        for f in fs:
            p=os.path.relpath(os.path.join(b,f),d)
            if f.endswith('.html') and '404' not in f:
                t=open(os.path.join(b,f),errors='replace').read(400000)
                if (len(t)>600 or p=='index.html') and not re.search(r'http-equiv=.?refresh',re.sub(r'<noscript>.*?</noscript>','',t,flags=re.S|re.I)[:3000],re.I): html.append(p)
    if not html: print(name,'SKIP: only redirects or empty pages'); continue
    html.sort(); R=random.Random(20261230)
    first=[p for p in html if p=='index.html']; rest=[p for p in html if p!='index.html']
    pages=first+R.sample(rest,min(5,len(rest)))
    # A site that is published under its repository name uses that prefix in its links.
    # GitHub builds these templates into the real site, so the branch does not contain the pages that people see.
    if not os.path.exists(f'{d}/.nojekyll') and (os.path.isdir(f'{d}/_layouts') or os.path.isdir(f'{d}/_includes')): print(name,'SKIP: template source'); continue
    t='\n'.join(open(f'{d}/{p}',errors='replace').read() for p in pages)
    base=f'/{repo}' if re.search(rf'(?:src|href)=["\']?/{re.escape(repo)}/',t) else ''
    if not base:
        m=re.search(r'(?:src|href)=["\']?/([\w.-]+)/(?:_?assets|js|css|_next|static)/',t); 
        if m and not os.path.exists(f'{d}/{m[1]}'): base='/'+m[1]
    # The path can have several parts, such as /sdk/js. Use the part before the first file that the site has.
    for u in re.findall(r'(?:src|href)=["\']?(/[\w./@-]+\.(?:css|js))\b',t):
        parts=u.strip('/').split('/')
        k=next((i for i in range(len(parts)) if os.path.isfile(os.path.join(d,*parts[i:]))),None)
        if k is not None: base='/'+'/'.join(parts[:k]) if k else ''; break
    css=' '.join(open(os.path.join(b,f),errors='replace').read() for b,ds,fs in os.walk(d) if '.git' not in b for f in fs if f.endswith('.css'))[:8000000]
    dark='prefers-color-scheme' in css or 'prefers-color-scheme' in t
    routes=[base+'/'+re.sub(r'(^|/)index\.html$',r'\1',p) for p in pages]
    c={'url':f'https://github.com/{full}','commit':sha,'site':name,'base':base,'schemes':['light','dark'] if dark else ['light'],'routes':routes}
    json.dump(c,open(f'{root}/repos/{name}.json','w'),indent=1); print(name,sha[:8],len(html),'pages','dark' if dark else 'light',routes)
