# Record the full address of a site when its pages load their own files by it.
import json,os,re,sys
n=sys.argv[1]; p=f'repos/{n}.json'; r=json.load(open(p)); d='sites/'+r['site']; o=r['url'].split('/')[-2]
hosts={f'{o.lower()}.github.io'}
if os.path.exists(d+'/CNAME'): hosts.add(open(d+'/CNAME').read().strip().lower())
found=set()
for q in r['routes']:
    f=d+(q[len(r.get('base','')):] or '/'); f+='index.html' if f.endswith('/') else ''
    if not os.path.isfile(f): continue
    for tag in re.findall(r'<(?:link|script|img)\b[^>]*>',open(f,errors='ignore').read()):
        m=re.search(r'(?:href|src)=["\']?(https?://([^/"\' >]+))/[^"\' >]*\.(?:css|js|mjs|png|jpe?g|svg|webp)',tag)
        if m and m[2].lower() in hosts: found.add(m[1])
if found: r['home']=sorted(found)[0]; open(p,'w').write(json.dumps(r,indent=1)+'\n'); print(n,'home',sorted(found))
