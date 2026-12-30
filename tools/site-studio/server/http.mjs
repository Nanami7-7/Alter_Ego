import {getPostAccess,setPostAccess} from "./post-access.mjs";
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import sharp from 'sharp';
import {ROOT,StudioError,safePath,jsonSave,sourceFingerprint,serial} from './core.mjs';
import {Tasks,RUNTIME,REGISTRY,initSecrets,cleanLog,run,pnpm} from './tasks.mjs';
import * as content from './content.mjs';
import {CONFIGS,getConfig,saveConfig} from './configs.mjs';
import {Preview} from './preview.mjs';
import * as release from './release.mjs';
import {gitStatus,gitDiff,commitSelected,pushBranch} from './git.mjs';

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.avif':'image/avif','.gif':'image/gif','.mp3':'audio/mpeg','.m4a':'audio/mp4','.ogg':'audio/ogg','.flac':'audio/flac','.wav':'audio/wav','.mp4':'video/mp4','.webm':'video/webm','.lrc':'text/plain; charset=utf-8'};
const equal=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function authorize(req,origin,token,{media=false}={}) {
 if(req.headers.host!==new URL(origin).host)throw new StudioError('Host 不匹配',403);
 if(req.headers.origin&&req.headers.origin!==origin)throw new StudioError('请求来源不匹配',403);
 if(['cross-site','same-site'].includes(req.headers['sec-fetch-site']))throw new StudioError('只允许管理台自身访问',403);
 if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==origin)throw new StudioError('写入请求必须来自管理台',403);
 const cookie=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('studio='))?.slice(7);
 if(!equal(media?cookie:req.headers['x-studio-token'],token))throw new StudioError('管理会话已失效，请刷新页面',401);
}
async function body(req,limit=6*1024*1024,raw=false){
 if(Number(req.headers['content-length'])>limit)throw new StudioError('请求过大',413);
 const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>limit)throw new StudioError('请求过大',413);chunks.push(chunk);}
 const bytes=Buffer.concat(chunks);if(raw)return bytes;
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw new StudioError('请发送 JSON 请求',415);
 let value;try{value=JSON.parse(bytes.toString());}catch{throw new StudioError('JSON 格式无效');}if(!value||typeof value!=='object'||Array.isArray(value))throw new StudioError('JSON 必须为对象');return value;
}
function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
export async function startServer({port=0,persist=true,handlers}={}) {
 await fs.mkdir(RUNTIME,{recursive:true});await initSecrets();const token=randomBytes(32).toString('hex'),tasks=new Tasks();await tasks.init();const preview=new Preview(),externalPreview=new Preview();let backup=null,origin;
 tasks.handlers={
  check:async(_,ctx)=>({output:await run('python',['scripts/release/check.py','full'],{signal:ctx.signal,onLine:ctx.log,timeout:1800000})}),
  previews:async(_,ctx)=>({output:await pnpm(['image-previews'],{signal:ctx.signal,onLine:ctx.log})}),
  dependencies:async(_,ctx)=>({output:await run('python',['scripts/release/check.py','dependencies'],{signal:ctx.signal,onLine:ctx.log,timeout:1800000})}),
  ssh:async(_,ctx)=>(backup=await release.backupHealth(ctx)),
  backup:async(_,ctx)=>{ctx.step('创建服务器日备份',false);await run('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=10','hw','/usr/local/sbin/nanami-backup snapshot'],{onLine:ctx.log,timeout:1800000});return backup=await release.backupHealth(ctx);},
  prepare:release.prepareRelease,publish:release.publishRelease,rollback:release.rollbackRelease,recover:release.recoverRelease,
  cleanup:async(input,ctx)=>{ctx.step('只清理已选的可重建发布材料',false);return release.cleanupRelease(input);},
  git:commitSelected,push:pushBranch,...handlers
 };
 const server=http.createServer({requestTimeout:120000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-src http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try{
   if(req.headers.host!==new URL(origin).host||req.headers.origin&&req.headers.origin!==origin||['cross-site','same-site'].includes(req.headers['sec-fetch-site']))throw new StudioError('仅接受本机管理台请求',403);
   const u=new URL(req.url,origin),p=u.pathname;
   if(p==='/health'&&req.method==='GET')return json(res,{app:'alter-ego-studio',root:ROOT});
   if(p.startsWith('/api/')) {
    authorize(req,origin,token,{media:p==='/api/media/file'});
    if(req.method==='GET'){
     if(p==='/api/overview')return json(res,{root:ROOT,node:process.version,tools:REGISTRY,configIds:Object.keys(CONFIGS),tasks:tasks.list(),preview:preview.url??externalPreview.url,previewOwned:!!preview.child,backup,releases:(await release.listReleases()).map(({baseline,files,sourceScope,...r})=>({...r,changed:Object.keys(files).length})),git:await gitStatus()});
     if(p==='/api/tasks')return json(res,tasks.list());
     if(p==='/api/posts')return json(res,await content.listPosts());
     if(p==='/api/post/access')return json(res,await getPostAccess(u.searchParams.get('path')));
     if(p==='/api/post')return json(res,await content.getPost(u.searchParams.get('path')));
     if(p==='/api/media')return json(res,await content.mediaList(u.searchParams.get('kind')));
     if(p==='/api/media/references')return json(res,await content.references(u.searchParams.get('kind'),u.searchParams.get('name')));
     if(p==='/api/config')return json(res,await getConfig(u.searchParams.get('id')));
     if(p==='/api/bills')return json(res,await content.getBills());
     if(p==='/api/git')return json(res,await gitStatus());
     if(p==='/api/git/diff')return json(res,await gitDiff(u.searchParams.get('path')));
     if(p==='/api/release/scopes')return json(res,await release.releaseScopes());
     if(p==='/api/release'){const {baseline,sourceScope,...record}=await release.getRelease(u.searchParams.get('id'));return json(res,record);}
     if(p==='/api/release/fresh'){const r=await release.getRelease(u.searchParams.get('id'));return json(res,{fresh:r.fingerprint===await sourceFingerprint()});}
     if(p==='/api/temporary')return json(res,await release.temporaryInventory());
     if(p==='/api/media/file'){
      const kind=u.searchParams.get('kind'),spec=content.MEDIA[kind];if(!spec||kind==='private')throw new StudioError('隐藏相册明文不经管理台提供',403);
      const file=await safePath(path.join(ROOT,spec.dir),u.searchParams.get('name'));if(!spec.extensions.includes(path.extname(file).toLowerCase()))throw new StudioError('不支持的预览格式');
      if(u.searchParams.get('thumb')==='1'&&['gallery','cover'].includes(kind)){const bytes=await sharp(file).rotate().resize({width:480,height:300,fit:'inside',withoutEnlargement:true}).webp({quality:75}).toBuffer();res.writeHead(200,{'Content-Type':'image/webp','Content-Length':bytes.length});return res.end(bytes);}
      const stat=await fs.stat(file);if(!stat.size){res.writeHead(200,{'Content-Length':0});return res.end();}let start=0,end=stat.size-1,status=200;if(req.headers.range){const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);if(!m)throw new StudioError('Range 格式错误',416);start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;if(start>end||start>=stat.size)throw new StudioError('Range 超出文件',416);status=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${stat.size}`);}
      res.writeHead(status,{'Content-Type':types[path.extname(file).toLowerCase()]??'application/octet-stream','Content-Length':end-start+1,'Accept-Ranges':'bytes'});const stream=createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());return stream.pipe(res);
     }
    }
    if(req.method==='POST'){
     if(p==='/api/media/import'){const data=await body(req,100*1024*1024,true);return await serial('studio-operation',async()=>{tasks.assertEditable();return json(res,await content.importMedia(u.searchParams.get('kind'),u.searchParams.get('name'),data));});}
     const input=await body(req);
     if(p==='/api/tasks'){if(!input.type)throw new StudioError('请选择工具');return await serial('studio-operation',()=>json(res,{id:tasks.add(input.type,input.input??{})},202));}
     if(p==='/api/tasks/cancel')return json(res,tasks.cancel(input.id));
     if(p==='/api/preview')return json(res,await (input.connect?externalPreview:preview).start(input));
     if(p==='/api/preview/article'){await content.getPost(input.path);return json(res,await preview.article(input.path));}
     return await serial('studio-operation',async()=>{tasks.assertEditable();
     if(p==='/api/post/access')return json(res,await setPostAccess(input));
     if(p==='/api/post')return json(res,await content.savePost(input));
     if(p==='/api/config')return json(res,await saveConfig(input.id,input));
     if(p==='/api/bills')return json(res,await content.saveBills(input));
     if(p==='/api/media/mutate')return json(res,await content.mutateMedia(input));throw new StudioError('接口不存在',404);});
    }
    throw new StudioError('接口不存在',404);
   }
   if(req.method!=='GET'&&req.method!=='HEAD')throw new StudioError('方法不支持',405);
   const name=p==='/'?'index.html':decodeURIComponent(p.slice(1));const file=await safePath(path.join(RUNTIME,'ui'),name);
   let bytes=await fs.readFile(file);if(name==='index.html'){bytes=Buffer.from(bytes.toString().replace('__STUDIO_SESSION__',JSON.stringify(token)));res.setHeader('Set-Cookie',`studio=${token}; HttpOnly; SameSite=Strict; Path=/`);}
   res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]??'application/octet-stream','Content-Length':bytes.length});res.end(req.method==='HEAD'?undefined:bytes);
  }catch(e){if(res.headersSent)return res.destroy();const status=e instanceof StudioError?e.status:(e.code==='ENOENT'?404:500);json(res,{error:cleanLog(e instanceof StudioError?e.message:status===404?'文件不存在':'操作失败，请查看本机环境和输入'),...(e instanceof StudioError&&e.details?{details:e.details}:{})},status||400);}
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;
 if(persist)await jsonSave(path.join(RUNTIME,'instance.json'),{url:origin,root:ROOT,pid:process.pid});
 const close=async()=>{await preview.stop();await externalPreview.stop();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));if(persist)await fs.rm(path.join(RUNTIME,'instance.json'),{force:true});};
 if(persist){const stop=()=>{if(tasks.running){console.log('任务进行中：请在界面取消或等待切换完成后关闭。');return;}close().then(()=>process.exit(0));};process.on('SIGINT',stop);process.on('SIGTERM',stop);}
 console.log('Alter Ego 本机管理台：'+origin);return {server,url:origin,close,tasks,token};
}
