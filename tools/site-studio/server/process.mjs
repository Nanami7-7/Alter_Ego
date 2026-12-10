import {spawn} from 'node:child_process';
import {StringDecoder} from 'node:string_decoder';
import {ROOT,StudioError} from './core.mjs';
// Exact bytes for Git, manifests and SSH protocols; UI output must pass cleanLog.
export function capture(file,args,{input,signal,onLine,cwd=ROOT,max=16*1024*1024,timeout=900000}={}) {
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(new StudioError('任务已取消',409));
  const child=spawn(file,args,{cwd,windowsHide:true,stdio:['pipe','pipe','pipe']});
  const decoder=new StringDecoder('utf8');let chunks=[],errors=[],size=0,errorSize=0,pending='',timedOut=false,spawnError;
  const kill=()=>{if(!child.pid)return;if(process.platform==='win32')spawn('taskkill',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});else child.kill('SIGTERM');};
  signal?.addEventListener('abort',kill,{once:true});const timer=setTimeout(()=>{timedOut=true;kill();},timeout);timer.unref();
  const lines=text=>{pending+=text;let p;while((p=pending.indexOf('\n'))>=0){onLine?.(pending.slice(0,p));pending=pending.slice(p+1);}};
  child.stdout.on('data',b=>{size+=b.length;if(size>max){kill();return;}chunks.push(b);if(onLine)lines(decoder.write(b));});
  child.stderr.on('data',b=>{errors.push(b);errorSize+=b.length;while(errorSize>64000&&errors.length>1)errorSize-=errors.shift().length;});
  child.on('error',e=>{spawnError=e;});child.stdin.on('error',()=>{});
  child.on('close',code=>{clearTimeout(timer);signal?.removeEventListener('abort',kill);if(onLine){lines(decoder.end());if(pending)onLine(pending);}
   if(spawnError)return reject(spawnError);if(signal?.aborted)return reject(new StudioError('任务已取消',409));if(timedOut)return reject(new StudioError('操作超时',408));
   if(size>max)return reject(new StudioError('命令结果超过安全上限'));if(code!==0)return reject(new StudioError('操作失败：'+Buffer.concat(errors).toString().slice(-3000),400,{output:Buffer.concat(chunks).toString().slice(-4000)}));resolve(Buffer.concat(chunks));});
  if(input?.pipe){input.once('error',e=>{spawnError=e;kill();});input.pipe(child.stdin);}else child.stdin.end(input);
 });
}
