import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {ROOT,StudioError} from './core.mjs';
import {cleanLog} from './tasks.mjs';
export class Preview {
 constructor(){this.url=null;this.child=null;this.logs=[];this.pending=null;this.token=randomBytes(32).toString('hex');}
 async start(input={}) {if(this.pending)return this.pending;this.pending=this.open(input).finally(()=>this.pending=null);return this.pending;}
 async article(file) {
  const preview=await this.start();
  const lookup=new URL('/__site-studio/article/',preview.url);
  lookup.searchParams.set('file',file);
  const response=await fetch(lookup,{headers:{'x-studio-preview':this.token},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new StudioError('预览未找到这篇文章，请检查文件格式或等待内容索引更新后重试',404);
  const {path}=await response.json();
  if(typeof path!=='string'||!path.startsWith('/posts/')||new URL(path,preview.url).origin!==preview.url)throw new StudioError('文章预览地址无效');
  const page=await fetch(new URL(path,preview.url),{redirect:'error',signal:AbortSignal.timeout(20000)});
  await page.body?.cancel();
  if(!page.ok)throw new StudioError('文章页面渲染失败，请在网站预览窗口查看 Astro 错误',422);
  return {...preview,path};
 }
 async open({connect}={}) {
  if(this.url){try{const r=await fetch(this.url,{signal:AbortSignal.timeout(1800)});if(r.ok)return {url:this.url,owned:!!this.child};}catch{}this.url=null;}
  if(connect){const u=new URL(connect);if(u.hostname!=='127.0.0.1'||u.protocol!=='http:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new StudioError('只连接本机 127.0.0.1 的预览地址');const r=await fetch(u,{signal:AbortSignal.timeout(5000)});const body=await r.text();if(!r.ok||!body.includes('Alter Ego'))throw new StudioError('该地址没有返回本站页面');this.url=u.origin;return {url:this.url,owned:false};}
  const net=await import('node:net');const socket=net.createServer();await new Promise((resolve,reject)=>socket.once('error',reject).listen(0,'127.0.0.1',resolve));const port=socket.address().port;await new Promise(r=>socket.close(r));
  const manifest=new URL(import.meta.resolve('astro/package.json'));
  const astro=JSON.parse(await readFile(manifest,'utf8'));
  const bin=fileURLToPath(new URL(astro.bin.astro,manifest));
  const child=spawn(process.execPath,[bin,'dev','--ignore-lock','--host','127.0.0.1','--port',String(port)],{cwd:ROOT,windowsHide:true,env:{...process.env,ALTER_EGO_STUDIO_PREVIEW_TOKEN:this.token},stdio:['ignore','pipe','pipe']});this.child=child;
  const add=b=>{this.logs.push(cleanLog(b.toString()).slice(-2000));this.logs=this.logs.slice(-20);};child.stdout.on('data',add);child.stderr.on('data',add);let ended=false;child.on('error',e=>{ended=true;add(Buffer.from(e.message));});child.on('exit',()=>{ended=true;if(this.child===child){this.child=null;this.url=null;}});
  const url='http://127.0.0.1:'+port;
  for(let i=0;i<180;i++){if(ended)throw new StudioError('预览启动失败：'+this.logs.slice(-3).join('\n'));try{const r=await fetch(url,{signal:AbortSignal.timeout(1500)});if(r.ok){this.url=url;return {url,owned:true};}}catch{}await new Promise(r=>setTimeout(r,500));}
  this.stop();throw new StudioError('预览启动超时，请查看环境检查');
 }
 stop(){if(this.child){if(process.platform==='win32')spawn('taskkill',['/pid',String(this.child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});else this.child.kill('SIGTERM');this.child=null;}}
}
