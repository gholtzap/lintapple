# For each site: which local stylesheets and scripts of the measured pages have no file?
import json,os,re,sys
from urllib.parse import urljoin,urlparse,unquote
bad=0; n=0
for f in sorted(os.listdir('repos')):
    d=json.load(open('repos/'+f)); root='sites/'+d.get('site',f[:-5]); base=(d.get('base') or '').rstrip('/')
    if not os.path.isdir(root): print('no folder',f); continue
    n+=1; miss={}; total=0
    def path(u):
        p=unquote(urlparse(u).path)
        if base:
            if not (p==base or p.startswith(base+'/')): return None
            p=p[len(base):]
        return root+(p or '/')
    for r in d['routes']:
        p=path(r)
        if p is None: miss['route '+r]=1; continue
        c=[p+'index.html'] if p.endswith('/') else [p,p+'.html',p+'/index.html']
        h=next((x for x in c if os.path.isfile(x)),None)
        if not h: miss['route '+r]=1; continue
        t=open(h,encoding='utf8',errors='replace').read(); t=re.sub(r'<!--.*?-->','',t,flags=re.S)
        b=re.search(r'<base[^>]*href=["\']([^"\']+)',t); at=urljoin('http://x'+r,b[1]) if b else 'http://x'+r
        for tag in re.findall(r'<link\b[^>]*>',t):
            if not re.search(r'rel=["\']?stylesheet',tag): continue
            m=re.search(r'href=["\']?([^"\'\s>]+)',tag)
            if not m: continue
            u=urljoin(at,m[1])
            if urlparse(u).netloc!='x': continue
            total+=1; q=path(u)
            if q is None or not os.path.isfile(q): miss[urlparse(u).path]=miss.get(urlparse(u).path,0)+1
    if miss: bad+=1; print(f[:-5],'| base',base or '/','|',len(miss),'missing of',total,'links |',list(miss)[:3])
print(n,'sites checked,',bad,'with a missing file')
