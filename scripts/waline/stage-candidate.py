#!/usr/bin/env python3
"""Prepare and isolate-test a Waline candidate on the Linux server as root.

First upload the seven reviewed service files as
/var/tmp/nanami-waline-review-source.tar.gz. This entry does not publish.
On success, promote-candidate.py receives the returned private stage directory.
"""
import os, pathlib, json, shutil, subprocess, urllib.request, hashlib, base64, tarfile, sqlite3, pwd
from datetime import datetime, timezone
if os.geteuid() != 0: raise RuntimeError('Run as root')
os.umask(0o077)
stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
base=pathlib.Path('/var/backups/nanami-waline')/('deps-'+stamp)
base.mkdir(parents=True,mode=0o700)
candidate=pathlib.Path('/opt/nanami-waline-candidate-'+stamp)
# Save a normal online SQLite snapshot and the matching service/env/config backup.
with (base/'backup-run.json').open('w') as log:
 subprocess.run(['/usr/local/sbin/nanami-backup','snapshot'],check=True,stdout=log,stderr=log)
for name in ['/etc/nanami-waline.env','/etc/systemd/system/nanami-waline.service']:
 shutil.copy2(name,base/pathlib.Path(name).name)
old=pathlib.Path('/opt/nanami-waline')
state={'base':str(base),'candidate':str(candidate),'original':str(old),'hashes':{}}
for name in ['package.json','pnpm-lock.yaml','start.cjs','patch-admin.py']:
 state['hashes'][name]=hashlib.sha256((old/name).read_bytes()).hexdigest()
shutil.copytree(old,candidate,symlinks=True)
with tarfile.open('/var/tmp/nanami-waline-review-source.tar.gz') as tar:

 allowed={'package.json','pnpm-lock.yaml','start.cjs','patch-admin.py','dependency-regression.cjs','verify-isolated.py','promote-candidate.py'}
 assert {m.name for m in tar.getmembers()} == allowed and all(m.isfile() for m in tar.getmembers())
 tar.extractall(candidate,filter='data')
# Fetch and verify the exact package-manager release against registry integrity.
meta=json.load(urllib.request.urlopen('https://registry.npmjs.org/pnpm/9.14.4',timeout=30))
blob=urllib.request.urlopen(meta['dist']['tarball'],timeout=60).read()
assert 'sha512-'+base64.b64encode(hashlib.sha512(blob).digest()).decode()==meta['dist']['integrity']
(base/'pnpm.tgz').write_bytes(blob)
with tarfile.open(base/'pnpm.tgz') as tar: tar.extractall(base/'pnpm',filter='data')
node='/opt/node-v26.14.0-linux-x64/bin/node'
env=os.environ.copy();env['PATH']=str(pathlib.Path(node).parent)+':'+env['PATH'];env['CI']='true'
with (base/'install.log').open('w') as log:
 subprocess.run([node,str(base/'pnpm/package/bin/pnpm.cjs'),'install','--prod','--frozen-lockfile','--ignore-scripts','--reporter','append-only'],cwd=candidate,env=env,stdout=log,stderr=log,check=True,timeout=300)
subprocess.run(['python3',str(candidate/'patch-admin.py'),str(candidate/'node_modules/@waline/admin/dist/admin.js'),str(candidate/'admin-assets/admin.js')],check=True,capture_output=True)
# Files needed by the service are readable; private rehearsal payload is separate.
for p in [candidate,*candidate.rglob('*')]:
 if not p.is_symlink(): p.chmod(0o755 if p.is_dir() else 0o644)
account=pwd.getpwnam('nanami-waline')
data=pathlib.Path('/var/lib/nanami-waline-review-'+stamp);data.mkdir(mode=0o700)
with sqlite3.connect('file:/var/lib/nanami-waline/waline.sqlite?mode=ro',uri=True) as source, sqlite3.connect(data/'waline.sqlite') as target: source.backup(target)
(data/'runtime').mkdir(mode=0o700)
for p in [data,*data.rglob('*')]:
 os.chown(p,account.pw_uid,account.pw_gid);p.chmod(0o700 if p.is_dir() else 0o600)
state['data']=str(data)
(base/'state.json').write_text(json.dumps(state,indent=2))
print(json.dumps({'ok':True,'stage':state}),flush=True)
# Record the candidate before validation; promotion refuses changes after this point.
validated={p.relative_to(candidate).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in candidate.rglob('*') if p.is_file() and not p.is_symlink()}
(base/'candidate-hashes.json').write_text(json.dumps(validated,indent=2))
r=subprocess.run(['unshare','--mount','--net','--pid','--fork','--kill-child','python3',str(candidate/'verify-isolated.py'),str(candidate),str(data),str(base/'rehearsal.json')],capture_output=True,text=True,timeout=100)
(base/'isolation.log').write_text(r.stdout+'\n'+r.stderr)
if (base/'rehearsal.json').exists(): print((base/'rehearsal.json').read_text(),flush=True)
else: print(json.dumps({'ok':False,'phase':'namespace launch','error':r.stderr[-700:]}),flush=True)
if r.returncode == 0:
 assert all(hashlib.sha256((candidate/name).read_bytes()).hexdigest()==value for name,value in validated.items()), 'Candidate changed during rehearsal'
raise SystemExit(r.returncode)
