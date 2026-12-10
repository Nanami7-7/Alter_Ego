"""Restricted static deployment protocol. No database or service configuration writes."""
import sys,json,os,re,hashlib,tarfile,shutil,time,fcntl,urllib.request,urllib.error,urllib.parse
from pathlib import Path
SITE=Path('/www/wwwroot/nanami7-7.cn')
BASE=Path('/var/backups/nanami-site/studio')
PREVIEW='http://127.0.0.1:18391'
def digest(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
def child(root,name):
 if not isinstance(name,str) or not name or '\\' in name or ':' in name or '\0' in name or name.startswith('/') or any(x in ('','.','..') for x in name.split('/')):raise ValueError('Invalid relative path')
 p=root.joinpath(*name.split('/'))
 if root.resolve()!=root or any(q.is_symlink() for q in [p,*p.parents]):raise ValueError('Symlink refused')
 return p
def inventory():
 if SITE.resolve()!=SITE:raise ValueError('Site path is linked')
 out={}
 for p in sorted(SITE.rglob('*')):
  if p.is_symlink():raise ValueError('Site contains symlink')
  if p.is_file():out[p.relative_to(SITE).as_posix()]={'sha256':digest(p),'bytes':p.stat().st_size}
 return out
def save(p,data):
 tmp=p.with_suffix('.pending');tmp.write_text(json.dumps(data));os.chmod(tmp,0o600);os.replace(tmp,p)
def emit(data):print(json.dumps(data),flush=True)
def replace(source,target,folder):
 # A private same-filesystem temporary file survives interrupted replacement safely.
 tmp=folder/'replacement.tmp';shutil.copyfile(source,tmp);os.chmod(tmp,0o644)
 target.parent.mkdir(parents=True,exist_ok=True);os.replace(tmp,target)
def probes(files):
 result={}
 for route in ('/','/about/','/gallery/','/gallery/illustrations/','/gallery/private/','/guestbook/','/analytics/','/bills/'):
  with urllib.request.urlopen(urllib.request.Request(PREVIEW+route,headers={'Host':'nanami7-7.cn'}),timeout=20) as r:
   body=r.read();result[route]=r.status
   if r.status!=200 or b'Alter Ego' not in body:raise ValueError('Page verification failed: '+route)
   name='index.html' if route=='/' else route.strip('/')+'/index.html'
   if name in files and hashlib.sha256(body).hexdigest()!=files[name]['sha256']:raise ValueError('HTTP content mismatch')
 for route in ('/.env','/private-gallery/private/test.png','/tools/site-studio/start.mjs','/.site-studio/tasks.json'):
  try:
   urllib.request.urlopen(PREVIEW+route,timeout=10);raise ValueError('Private path exposed')
  except urllib.error.HTTPError as e:
   if e.code not in (403,404):raise
 for route in ('/api/server-status','/waline/comment?path=%2Fguestbook%2F&pageSize=1&page=1'):
  # Read-only routes are supplied by the existing nginx configuration.
  try:
   request=urllib.request.Request(PREVIEW+route,headers={'Origin':PREVIEW,'Referer':PREVIEW+'/guestbook/'})
   with urllib.request.urlopen(request,timeout=15) as r:result[route]=r.status
  except urllib.error.HTTPError as e:raise ValueError('Read-only service probe failed: '+route+' '+str(e.code))
 videos=[n for n in files if n.endswith('.webm') and ('floral' in n or '4k' in n.lower())]
 if not videos:videos=[p.relative_to(SITE).as_posix() for p in SITE.rglob('*.webm') if 'floral' in p.name or '4k' in p.name.lower()]
 if videos:
  with urllib.request.urlopen(urllib.request.Request(PREVIEW+'/'+urllib.parse.quote(videos[0]),headers={'Range':'bytes=0-63'}),timeout=20) as r:
   if r.status!=206:raise ValueError('Video Range probe failed')
   r.read(64);result['video-range']=r.status
 return result
PRIVATE_PARTS={'.env','.git','.ssh','.site-studio','site-studio','__site-studio','private-gallery','age-identity.txt',
               'snapshot.tar.gz','backup-config.json','id_rsa','id_ed25519'}
PRIVATE_SUFFIXES=('.pem','.key','.p12','.pfx','.sqlite','.db','.dpapi','.age','.enc')
def command(req):
 op=req['op']
 BASE.mkdir(parents=True,exist_ok=True,mode=0o700)
 if BASE.resolve()!=BASE or BASE.stat().st_dev!=SITE.stat().st_dev:raise ValueError('Private staging must be on site filesystem')
 with (BASE/'.lock').open('a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  if op=='inventory':return {'ok':True,'files':inventory()}
  ident=req.get('id','')
  if not isinstance(ident,str) or not re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}',ident):raise ValueError('Invalid release id')
  folder=child(BASE,ident);meta=child(BASE,ident+'/release.json')
  if op=='prepare':
   if inventory()!=req['baseline']:raise ValueError('Server changed since review')
   for name,info in req['files'].items():
    child(SITE,name)
    if any(part in PRIVATE_PARTS or part.startswith('.env.') or part.endswith(PRIVATE_SUFFIXES) for part in name.lower().split('/')):raise ValueError('Private file refused')
    if not isinstance(info['sha256'],str) or not re.fullmatch(r'[0-9a-f]{64}',info['sha256']) or type(info['bytes']) is not int or info['bytes']<0:raise ValueError('Invalid manifest')
   if shutil.disk_usage(BASE).free<sum(v['bytes'] for v in req['files'].values())*3+30*1024*1024:raise ValueError('Not enough server disk space')
   folder.mkdir(mode=0o700,exist_ok=False)
   save(meta,{'id':ident,'phase':'prepared','files':req['files'],'baseline':req['baseline'],'changed':[],'created':time.time()})
   return {'ok':True,'phase':'prepared'}
  if not meta.exists():
   if op=='status':return {'ok':True,'id':ident,'phase':'absent','changed':0}
   raise ValueError('Missing release journal')
  data=json.loads(meta.read_text())
  if op=='status':return {'ok':True,'id':ident,'phase':data['phase'],'changed':len(data['changed'])}
  if op=='discard':
   if data['phase']=='discarded':return {'ok':True,'phase':'discarded'}
   if data['phase'] not in ('prepared','uploading','staged') or data['changed']:raise ValueError('Release has started switching; use rollback')
   for name in ('staging','before'):
    directory=child(folder,name)
    if directory.exists():shutil.rmtree(directory)
   child(folder,'upload.tar.gz').unlink(missing_ok=True)
   save(meta,{'id':ident,'phase':'discarded','changed':[],'created':data['created']})
   return {'ok':True,'phase':'discarded'}
  if op=='upload':
   if data['phase'] not in ('prepared','uploading'):raise ValueError('Release cannot accept upload')
   if type(req['bytes']) is not int or req['bytes']<=0 or not isinstance(req['sha256'],str) or not re.fullmatch(r'[0-9a-f]{64}',req['sha256']):raise ValueError('Invalid archive metadata')
   if shutil.disk_usage(BASE).free<req['bytes']+sum(v['bytes'] for v in data['files'].values())+10*1024*1024:raise ValueError('Not enough upload space')
   data['phase']='uploading';save(meta,data);archive=folder/'upload.tar.gz';total=0;last=0
   with archive.open('wb') as f:
    while True:
     chunk=sys.stdin.buffer.read(min(65536,req['bytes']-total)) if total<req['bytes'] else b''
     if not chunk:break
     f.write(chunk);total+=len(chunk)
     if total-last>=131072:emit({'received':total,'total':req['bytes']});last=total
   if total!=req['bytes'] or digest(archive)!=req['sha256']:raise ValueError('Incomplete upload; retry same release')
   staging=folder/'staging';staging.mkdir(exist_ok=True);found=set()
   with tarfile.open(archive,'r:gz') as tar:
    for member in tar:
     name=member.name
     if name not in data['files'] or name in found or not member.isfile():raise ValueError('Unexpected archive member')
     dest=child(staging,name);dest.parent.mkdir(parents=True,exist_ok=True)
     if member.size!=data['files'][name]['bytes']:raise ValueError('Size mismatch')
     with tar.extractfile(member) as source,dest.open('wb') as target:shutil.copyfileobj(source,target)
     os.chmod(dest,0o644)
     if digest(dest)!=data['files'][name]['sha256']:raise ValueError('Hash mismatch')
     found.add(name)
   if found!=set(data['files']):raise ValueError('Archive missing files')
   archive.unlink();data['phase']='staged';save(meta,data);emit({'received':total,'total':total})
   return {'ok':True,'phase':'staged'}
  if op=='apply':
   if data['phase']!='staged':raise ValueError('Release not staged')
   if inventory()!=data['baseline']:raise ValueError('Server changed during upload; no cutover')
   for name,info in data['files'].items():
    if digest(child(folder/'staging',name))!=info['sha256']:raise ValueError('Staged file changed before cutover')
   backup=folder/'before';backup.mkdir(exist_ok=True)
   for name in data['files']:
    p=child(SITE,name)
    if p.exists():
     dest=child(backup,name);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
   data['phase']='switching';save(meta,data)
   for name in sorted(data['files'],key=lambda n:(2 if n=='index.html' else 1 if n.endswith('.html') else 0,n)):
    data['changed'].append(name);save(meta,data)
    replace(child(folder/'staging',name),child(SITE,name),folder)
   data['phase']='applied';save(meta,data);return {'ok':True,'phase':'applied','changed':len(data['changed'])}
  if op=='verify':
   if data['phase'] not in ('applied','live'):raise ValueError('Not applied')
   for name,info in data['files'].items():
    if digest(child(SITE,name))!=info['sha256']:raise ValueError('Published file mismatch')
   results=probes(data['files']);data['phase']='live';save(meta,data)
   return {'ok':True,'phase':'live','probes':results}
  if op=='rollback':
   if data['phase']=='rolled-back':return {'ok':True,'phase':'rolled-back'}
   if data['phase'] not in ('switching','applied','live','rolling-back'):raise ValueError('Release cannot roll back')
   current=inventory();expected=dict(data['baseline'])
   for name in data['changed']:
    actual=current.get(name);before=data['baseline'].get(name);after=data['files'][name]
    if actual not in (before,after):raise ValueError('Other changes block rollback: '+name)
    if actual is None:expected.pop(name,None)
    else:expected[name]=actual
   if current!=expected:raise ValueError('Other deployment blocks rollback')
   data['phase']='rolling-back';save(meta,data)
   for name in reversed(data['changed']):
    target=child(SITE,name);old=child(folder/'before',name)
    if old.exists():replace(old,target,folder)
    else:target.unlink(missing_ok=True)
   if inventory()!=data['baseline']:raise ValueError('Rollback integrity failed')
   data['phase']='rolled-back';save(meta,data);return {'ok':True,'phase':'rolled-back'}
  if op=='prune':
   records=[]
   for p in BASE.glob('*/release.json'):
    child(BASE,p.parent.name+'/release.json')
    d=json.loads(p.read_text())
    if d['phase'] in ('live','rolled-back'):records.append((d['created'],p.parent))
   removed=[]
   for _,p in sorted(records,reverse=True)[3:]:
    if p.name==ident:continue
    shutil.rmtree(p);removed.append(p.name)
   return {'ok':True,'removed':removed}
 raise ValueError('Unknown operation')
if __name__=='__main__':
 try:emit(command(json.loads(sys.stdin.buffer.readline(32*1024*1024))))
 except Exception as e:emit({'ok':False,'error':str(e)});sys.exit(1)
