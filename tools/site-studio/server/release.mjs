import fs from 'node:fs/promises';
import path from 'node:path';
import {Readable} from 'node:stream';
import {randomUUID} from 'node:crypto';
import {ROOT,StudioError,hash,walk,sourceFingerprint,jsonSave,safePath} from './core.mjs';
import {RUNTIME,run,cleanLog} from './tasks.mjs';
import {capture} from './process.mjs';
import {releaseInputs,scopeOptions,selectScope,inventoriesMatch} from './scope.mjs';
const RELEASES=path.join(RUNTIME,'releases');
const ssh=['-o','BatchMode=yes','-o','ConnectTimeout=10','hw'];
export async function remote(request,{signal,archive,progress}={}) {
 const script=Buffer.from(await fs.readFile(new URL('./remote.py',import.meta.url))).toString('base64');
 const command=`python3 -c "import base64;exec(base64.b64decode('${script}'))"`;
 const data=Buffer.from(JSON.stringify(request)+'\n');
 const input=archive?Readable.from((async function*(){yield data;for await(const chunk of (await import('node:fs')).createReadStream(archive))yield chunk;})()):data;
 let last;try {await capture('ssh',[...ssh,command],{input,signal,onLine:line=>{try{const item=JSON.parse(line);if(item.received!==undefined)progress?.(item.received,item.total);else last=item;}catch{}},max:24*1024*1024});}catch(e){if(last?.error)throw new StudioError(last.error,409);throw e;}
 if(!last?.ok)throw new StudioError(last?.error||'服务器没有返回有效结果');return last;
}
export async function listReleases(){await fs.mkdir(RELEASES,{recursive:true});const rows=[];for(const entry of await fs.readdir(RELEASES)){if(!/^[a-f0-9-]{36}$/.test(entry))continue;try{rows.push(JSON.parse(await fs.readFile(path.join(RELEASES,entry,'record.json'),'utf8')));}catch{}}return rows.sort((a,b)=>b.created.localeCompare(a.created));}
export async function getRelease(id){if(!/^[a-f0-9-]{36}$/.test(id??''))throw new StudioError('无效发布记录');return JSON.parse(await fs.readFile(await safePath(RELEASES,id+'/record.json'),'utf8'));}
async function save(record){await jsonSave(path.join(RELEASES,record.id,'record.json'),record);}
export async function backupHealth(ctx){ctx?.step('核验 SSH 与服务器备份健康');const result=await capture('ssh',[...ssh,'/usr/local/sbin/nanami-backup health'],{signal:ctx?.signal});const text=cleanLog(result.toString());ctx?.log(text);return {healthy:true,checked:new Date().toISOString(),summary:text.slice(-8000)};}
async function latestPublishedScope() {
 const records=(await listReleases()).filter(record=>record.status==='live'&&record.sourceScope&&record.published);
 return records.sort((a,b)=>b.published.localeCompare(a.published))[0];
}
export async function releaseScopes(){
 const baseline=await latestPublishedScope();
 return scopeOptions(await releaseInputs(),baseline?.sourceScope);
}
export async function prepareRelease(input,ctx){
 ctx.step('核对待发布内容');
 const inputs=await releaseInputs(),initial=inputs.fingerprint;
 const previous=input.scope==='new-posts'?await latestPublishedScope():null;
 const scope=selectScope(input,inputs,previous?.sourceScope);
 await backupHealth(ctx);
 ctx.step('读取服务器文件摘要');
 const baseline=(await remote({op:'inventory'},{signal:ctx.signal})).files;
 if(previous&&!inventoriesMatch({...previous.baseline,...previous.files},baseline))throw new StudioError('线上文件和上次管理台发布不一致，请重新建立全站基线',409);
 if(initial!==await sourceFingerprint())throw new StudioError('本机内容已变化，请刷新选择',409);
 const id=randomUUID(),folder=path.join(RELEASES,id);
 await fs.mkdir(RELEASES,{recursive:true});
 const build=await safePath(RELEASES,id+'/build',{missing:true});
 const outputRelative=path.relative(ROOT,build).replaceAll('\\','/');
 ctx.step('完整检查与构建');
 const output=await run('python',['scripts/release/check.py','full'],{signal:ctx.signal,onLine:ctx.log,timeout:30*60*1000,env:{ALTER_EGO_STUDIO_EXCLUDE_POSTS:JSON.stringify(scope.excluded),ALTER_EGO_STUDIO_BUILD_OUTPUT:outputRelative}});
 if(initial!==await sourceFingerprint())throw new StudioError('检查期间源文件发生变化；请重新验证',409);
 const match=/Report:\s*(.+)/.exec(output);if(!match)throw new StudioError('找不到发布门禁报告');const reportDir=path.resolve(ROOT,match[1].trim());
 if(!reportDir.startsWith(path.join(ROOT,'.artifacts','release')+path.sep))throw new StudioError('发布报告路径超出允许范围');
 const report=JSON.parse(await fs.readFile(path.join(reportDir,'report.json'),'utf8'));const manifest=JSON.parse(await fs.readFile(path.join(reportDir,'manifest.json'),'utf8'));
 if(!report.ok||manifest.errors?.length||!Array.isArray(manifest.files))throw new StudioError('发布门禁未通过');
 ctx.step('冻结通过检查的构建产物');
 await fs.mkdir(path.join(folder,'frozen'),{recursive:true});
 const files={};for(const item of manifest.files){const source=await safePath(build,item.path);const bytes=await fs.readFile(source);if(hash(bytes)!==item.sha256||bytes.length!==item.bytes)throw new StudioError('构建产物被外部修改',409);if(baseline[item.path]?.sha256===item.sha256)continue;files[item.path]={bytes:item.bytes,sha256:item.sha256};const dest=await safePath(path.join(folder,'frozen'),item.path,{missing:true});await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,bytes);}
 if(initial!==await sourceFingerprint())throw new StudioError('冻结期间源文件发生变化',409);
 const archive=await packReleaseFiles(folder,files,ctx.signal);
 const record={id,created:new Date().toISOString(),status:'verified',fingerprint:initial,scope:{mode:scope.mode,selected:scope.selected??[],excluded:scope.excluded},sourceScope:{nonPosts:inputs.nonPosts,published:scope.published},target:'hw:/www/wwwroot/nanami7-7.cn',files,bytes:Object.values(files).reduce((s,f)=>s+f.bytes,0),uploadBytes:archive.length,archiveHash:hash(archive),retained:Object.keys(baseline).filter(n=>!manifest.files.some(f=>f.path===n)),baseline,report:path.relative(ROOT,reportDir).replaceAll('\\','/')};
 await save(record);
 for(const name of ['build','frozen'])await fs.rm(await safePath(RELEASES,id+'/'+name),{recursive:true});
 return {id,changed:Object.keys(files).length,bytes:record.bytes,uploadBytes:record.uploadBytes};
}
export async function packReleaseFiles(folder,files,signal){
 await fs.writeFile(path.join(folder,'files.json'),JSON.stringify(Object.keys(files)));
 // Python tarfile uses regular members with exactly the reviewed relative paths.
 const pack="import json,tarfile,sys;from pathlib import Path;p=Path(sys.argv[1]);t=tarfile.open(p/'upload.tar.gz','w:gz');[(t.add(p/'frozen'/n,arcname=n,recursive=False)) for n in json.loads((p/'files.json').read_text(encoding='utf-8'))];t.close()";
 await capture('python',['-c',pack,folder],{signal});
 return fs.readFile(path.join(folder,'upload.tar.gz'));
}
export async function publishRelease(input,ctx){
 const record=await getRelease(input.id);if(record.status!=='verified'||!record.scope||input.confirmHash!==record.archiveHash)throw new StudioError('请先查看并确认这一份发布差异',409);
 if(record.fingerprint!==await sourceFingerprint())throw new StudioError('本机内容已修改，原验证失效；请重新构建',409);
 if(!Object.keys(record.files).length)throw new StudioError('服务器已是同一份文件，无需发布');
 const archive=path.join(RELEASES,record.id,'upload.tar.gz');if(hash(await fs.readFile(archive))!==record.archiveHash)throw new StudioError('冻结的发布包已变化',409);
 await backupHealth(ctx);ctx.step('准备服务器暂存与回滚记录');
 record.status='uploading';await save(record);
 try{
  await remote({op:'prepare',id:record.id,files:record.files,baseline:record.baseline},{signal:ctx.signal});
  ctx.step('上传变化文件，可取消',true);await remote({op:'upload',id:record.id,bytes:record.uploadBytes,sha256:record.archiveHash},{archive,signal:ctx.signal,progress:ctx.progress});
  if(ctx.signal.aborted)throw new StudioError('上传已取消');
  ctx.step('切换静态文件：资源 → 内页 → 首页',false);record.status='switching';await save(record);await remote({op:'apply',id:record.id});
  ctx.step('只读验收：页面、相册、服务读取与视频 Range',false);const result=await remote({op:'verify',id:record.id});record.status='live';record.probes=result.probes;record.published=new Date().toISOString();await save(record);return {id:record.id,status:'live',probes:result.probes};
 }catch(error){
  record.error=cleanLog(error.message);
  try{await reconcile(record,ctx);}catch(recovery){record.status='needs-recovery';record.recoveryError=cleanLog(recovery.message);}
  await save(record);
  throw error;
 }
}
export async function rollbackRelease(input,ctx){
 const record=await getRelease(input.id);
 if(record.status!=='live')throw new StudioError('只可回滚当前标记为已上线的发布',409);
 ctx.step('核对服务器现状并回滚静态文件',false);
 record.status='rolling-back';await save(record);
 try{
  const result=await remote({op:'rollback',id:record.id});
  record.status='rolled-back';await save(record);
  return result;
 }catch(error){
  record.status='needs-recovery';record.recoveryError=cleanLog(error.message);await save(record);
  throw error;
 }
}
async function reconcile(record,ctx){
 ctx.step('核对服务器发布记录',false);
 const state=await remote({op:'status',id:record.id});
 if(['switching','applied','live','rolling-back'].includes(state.phase)){
  ctx.step('恢复发布前的静态网站',false);
  await remote({op:'rollback',id:record.id});
  record.status='rolled-back';
 }else if(state.phase==='rolled-back'){
  record.status='rolled-back';
 }else if(['prepared','uploading','staged','discarded','absent'].includes(state.phase)){
  if(['prepared','uploading','staged'].includes(state.phase))await remote({op:'discard',id:record.id});
  record.status='upload-failed';
 }else throw new StudioError('服务器返回未知发布状态');
 delete record.recoveryError;
 return {id:record.id,status:record.status};
}
export async function recoverRelease(input,ctx){
 const record=await getRelease(input.id);
 if(!['uploading','switching','rolling-back','needs-recovery'].includes(record.status))throw new StudioError('这份发布没有中断记录',409);
 try{const result=await reconcile(record,ctx);await save(record);return result;}
 catch(error){record.status='needs-recovery';record.recoveryError=cleanLog(error.message);await save(record);throw error;}
}
export async function temporaryInventory(){const rows=[];for(const record of await listReleases()){const dir=path.join(RELEASES,record.id);let bytes=0;for(const name of await walk(dir))bytes+=(await fs.stat(path.join(dir,name))).size;rows.push({id:record.id,status:record.status,bytes,canRemove:['verified','rolled-back','upload-failed'].includes(record.status),path:path.relative(ROOT,dir)});}return rows;}
export async function cleanupRelease(input){const record=await getRelease(input.id);if(!['verified','rolled-back','upload-failed'].includes(record.status))throw new StudioError('运行中、已上线和待恢复的发布材料不能清理');const dir=await safePath(RELEASES,input.id);if(!dir.startsWith(RELEASES+path.sep))throw new StudioError('清理路径超出范围');await fs.rm(dir,{recursive:true});return {ok:true};}
