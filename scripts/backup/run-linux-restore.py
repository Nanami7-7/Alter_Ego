#!/usr/bin/env python3
"""Run inside the disposable rootfs and a private network namespace."""
import hashlib
import json
import os
import pwd
import signal
import sqlite3
import subprocess
import time
import urllib.request
from pathlib import Path
ROOT = Path("/www/wwwroot/nanami7-7.cn")
report = {"ok": False, "isolation": "fresh Ubuntu userspace; private mount/PID/network namespaces; shared host kernel", "checks": {}}
processes = []
def request(path):
    with urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Referer":"http://121.37.223.223/", "Origin":"http://121.37.223.223"}), timeout=15) as response:
        content = response.read()
        return response.status, content

def check(name, condition):
    report["checks"][name] = bool(condition)
    if not condition: raise RuntimeError("Recovery check failed: " + name)

def wait_url(url):
    for _ in range(100):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Referer":"http://121.37.223.223/", "Origin":"http://121.37.223.223"}), timeout=2) as response:
                if response.status == 200: return
        except Exception: time.sleep(0.2)
    raise RuntimeError("Recovered service did not become ready")

try:
    subprocess.run(["ip", "link", "set", "lo", "up"],check=True)
    try: pwd.getpwnam("nanami-waline")
    except KeyError: subprocess.run(["useradd", "--system", "--no-create-home", "nanami-waline"],check=True)
    account = pwd.getpwnam("nanami-waline")
    data = Path("/var/lib/nanami-waline")
    (data / "runtime").mkdir(mode=0o700,exist_ok=True)
    for item in [data, *data.rglob("*")]:
        os.chown(item,account.pw_uid,account.pw_gid)
    for item in [Path("/opt/nanami-waline"), *Path("/opt/nanami-waline").rglob("*")]:
        if not item.is_symlink(): item.chmod(0o755 if item.is_dir() else 0o644)
    # Read the restored systemd environment file without logging values.
    environment = os.environ.copy()
    for line in Path("/etc/nanami-waline.env").read_text().splitlines():
        if line.strip() and not line.lstrip().startswith("#") and "=" in line:
            key, value = line.split("=",1)
            environment[key] = value.strip().strip(chr(34)).strip(chr(39))
    # No email or third party calls are allowed during a rehearsal.
    for key in list(environment):
        if key.startswith(("SMTP_", "MAIL_")): environment.pop(key)
    environment["NODE_ENV"] = "production"
    log = open("/var/log/recovery-waline.log", "wb")
    processes.append(subprocess.Popen(["/usr/local/bin/node", "/opt/nanami-waline/start.cjs"], cwd="/opt/nanami-waline", env=environment,
                                      stdout=log, stderr=log, user=account.pw_uid, group=account.pw_gid))
    nginx = Path("/etc/nginx/recovery.conf")
    nginx.write_text(r"""user www-data; worker_processes 1; pid /run/nginx-recovery.pid;
events {worker_connections 128;}
http {include /etc/nginx/mime.types; access_log off; error_log /var/log/nginx-recovery.log;
server {listen 127.0.0.1:8080; root /www/wwwroot/nanami7-7.cn; index index.html;
location / {try_files $uri $uri/ =404;}
location /comments/ {proxy_pass http://127.0.0.1:8360/; proxy_set_header Host $host;}
location = /api/server-status {alias /var/lib/nanami-server-status/status.json; default_type application/json;}
location ~ /\. {deny all;}
}}
""")
    subprocess.run(["nginx", "-t", "-c", str(nginx)],check=True,capture_output=True)
    processes.append(subprocess.Popen(["nginx", "-c", str(nginx), "-g", "daemon off;"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
    # Directory permissions of backup payloads are private; web content alone is public.
    for item in [ROOT, *ROOT.rglob("*")]: item.chmod(0o755 if item.is_dir() else 0o644)
    Path("/www").chmod(0o755); Path("/www/wwwroot").chmod(0o755)
    wait_url("http://127.0.0.1:8080/")
    wait_url("http://127.0.0.1:8360/api/comment?path=%2Fguestbook%2F&pageSize=10")
    for route in ("/", "/about/", "/gallery/", "/gallery/illustrations/", "/gallery/private/", "/guestbook/", "/analytics/"):
        status, content = request(route)
        check("page " + route, status == 200 and len(content) > 100)
    with sqlite3.connect(data / "waline.sqlite") as lookup:
        comment_path = lookup.execute('SELECT url FROM wl_Comment LIMIT 1').fetchone()[0]
    import urllib.parse
    status, content = request("/comments/api/comment?path=" + urllib.parse.quote(comment_path,safe="") + "&pageSize=10")
    comments = json.loads(content)
    report["walineResult"] = {"errorNumber":comments.get("errno", comments.get("code", 0)),"count":comments.get("data",{}).get("count")}
    check("waline read via nginx", status == 200 and isinstance(comments,dict) and comments.get("errno", comments.get("code", 0)) == 0 and comments.get("data",{}).get("count",0) >= 1)
    with sqlite3.connect(data / "waline.sqlite") as database:
        check("sqlite integrity",database.execute("PRAGMA integrity_check").fetchone()[0] == "ok")
        count = database.execute("SELECT COUNT(*) FROM wl_Comment").fetchone()[0]
        report["comments"] = count
        check("history retained", count >= 1)
    check("secrets permissions",Path("/etc/nanami-waline.env").stat().st_mode & 0o777 == 0o600)
    check("database permissions", (data / "waline.sqlite").stat().st_mode & 0o777 == 0o600)
    status_process = subprocess.run(["python3", "/usr/local/lib/nanami-server-status/collect.py", "--once", "--output", "/var/lib/nanami-server-status/status.json"], capture_output=True,timeout=15)
    check("status collector runs", status_process.returncode == 0)
    Path("/var/lib/nanami-server-status").chmod(0o755)
    Path("/var/lib/nanami-server-status/status.json").chmod(0o644)
    status, content = request("/api/server-status")
    check("status snapshot readable", status == 200 and isinstance(json.loads(content),dict))
    videos = list(ROOT.rglob("*.webm"))
    check("intro retained", bool(videos))
    video = max(videos,key=lambda p:p.stat().st_size)
    req = urllib.request.Request("http://127.0.0.1:8080/" + video.relative_to(ROOT).as_posix(),headers={"Range":"bytes=0-1023"})
    with urllib.request.urlopen(req) as response:
        check("video range", response.status == 206 and len(response.read()) == 1024)
    # All static original files already passed the snapshot manifest checksum verification.
    check("no plaintext private image", not (ROOT / "gallery/private/illustration.png").exists())
    req = urllib.request.Request("http://127.0.0.1:8080/gallery/private/illustration.png")
    try: urllib.request.urlopen(req); check("private original direct link blocked",False)
    except urllib.error.HTTPError as error: check("private original direct link blocked",error.code in (403,404))
    Path("/portable-recovered").mkdir(mode=0o700,exist_ok=True)
    inputs = Path("/portable-recovered/local")
    check("portable local env recovered",(inputs / ".env.local").is_file())
    check("portable private inputs recovered",any((inputs / "private-gallery").rglob("*.enc")))
    # Decrypt only in memory; never write the private original into the web root.
    node_check = r"""
const fs = require('node:fs'); const crypto = require('node:crypto'); const util = require('node:util');
const env = util.parseEnv(fs.readFileSync('/portable-recovered/local/.env.local','utf8'));
const folder = '/portable-recovered/local/private-gallery';
const files = fs.readdirSync(folder,{recursive:true}).filter(x=>x.endsWith('.enc'));
if(!files.length || !env.GALLERY_PRIVATE_PASSWORD) throw Error('Missing recovery inputs');
for(const file of files){
 const data = fs.readFileSync(folder+'/'+file);
 function decrypt(password){const key=crypto.pbkdf2Sync(password,data.subarray(0,16),100000,32,'sha256');
 const decipher=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(16,28));decipher.setAuthTag(data.subarray(28,44));
 return Buffer.concat([decipher.update(data.subarray(44)),decipher.final()]);}
 const png=decrypt(env.GALLERY_PRIVATE_PASSWORD);
 if(!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid recovered PNG');
 let blocked=false;try{decrypt('wrong-rehearsal-password')}catch{blocked=true}if(!blocked)throw Error('Wrong password accepted');
}
console.log(JSON.stringify({ok:true,images:files.length}));
"""
    decrypted = subprocess.run(["/usr/local/bin/node", "-e", node_check],capture_output=True,text=True,timeout=30)
    check("private input decrypt and wrong password",decrypted.returncode == 0)
    report["ok"] = all(report["checks"].values())
except Exception as error:
    report["error"] = str(error)
finally:
    for process in reversed(processes):
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait()
    Path("/recovery-report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    print(json.dumps(report,ensure_ascii=True))
    raise SystemExit(0 if report["ok"] else 1)
