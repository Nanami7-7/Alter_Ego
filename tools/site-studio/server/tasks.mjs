import fs from "node:fs/promises";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { ROOT,StudioError,jsonSave,redact,readRevision } from "./core.mjs";
export const RUNTIME=path.join(ROOT,".site-studio");
let secretValues=[];
export async function initSecrets() {
 for(const name of [".env",".env.local"]) {
  const {text}=await readRevision(path.join(ROOT,name));
  for(const line of text.split(/\r?\n/)) {const m=/^\s*([\w]+)\s*=\s*(.*)$/.exec(line);if(m&&/PASSWORD|SECRET|TOKEN|KEY|AUTH|SMTP/i.test(m[1])) {const v=m[2].trim().replace(/^(['"])(.*)\1$/,"$2");if(v.length>2) secretValues.push(v);}}
 }
}
export function cleanLog(text) {let out=redact(text);for(const value of secretValues) out=out.split(value).join("[已隐藏]");return out;}
export async function run(file,args=[],{signal,onLine=()=>{},input,env,cwd=ROOT,timeout=600000}={}) {
 return new Promise((resolve,reject)=>{
  const child=spawn(file,args,{cwd,env:{...process.env,...env},windowsHide:true,stdio:["pipe","pipe","pipe"]});
  let output="",timedOut=false;const pending={stdout:"",stderr:""};const decoders={stdout:new StringDecoder("utf8"),stderr:new StringDecoder("utf8")};
  const emit=(key,bytes)=>{pending[key]+=bytes;let pos;while((pos=pending[key].indexOf("\n"))>=0){const line=cleanLog(pending[key].slice(0,pos));pending[key]=pending[key].slice(pos+1);onLine(line);output=(output+line+"\n").slice(-200000);}};
  function kill(){if(!child.pid)return;if(process.platform==="win32") spawn("taskkill",["/pid",String(child.pid),"/t","/f"],{windowsHide:true,stdio:"ignore"});else child.kill("SIGTERM");}
  const timer=setTimeout(()=>{timedOut=true;kill();},timeout);timer.unref();
  const abort=()=>kill();signal?.addEventListener("abort",abort,{once:true});
  for(const key of ["stdout","stderr"])child[key].on("data",b=>emit(key,decoders[key].write(b)));
  child.on("error",e=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);reject(e);});
  child.on("close",code=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);for(const key of ["stdout","stderr"]){emit(key,decoders[key].end());if(pending[key])emit(key,"\n");}if(signal?.aborted)reject(new StudioError("任务已取消",409));else if(timedOut)reject(new StudioError("任务超时",408,{output}));else if(code!==0)reject(new StudioError("命令执行失败（退出码 "+code+"）",400,{output}));else resolve(output);});
  child.stdin.on("error",()=>{});if(input?.pipe)input.pipe(child.stdin);else child.stdin.end(input);
  if(signal?.aborted)kill();
 });
}
export function pnpmArgs(args) {
 const entry=process.env.npm_execpath;
 if(entry&&/\.(c?js|mjs)$/.test(entry)) return [process.execPath,[entry,...args]];
 throw new StudioError("请通过 pnpm studio 启动，以使用同一份 pnpm 环境");
}
export async function pnpm(args,options) {const [exe,argv]=pnpmArgs(args);return run(exe,argv,options);}
export const REGISTRY=[
 {id:"check",name:"网站完整发布检查",changes:true,cancel:true,kind:"direct",description:"安全补丁、类型、构建、资源与私有文件门禁"},
 {id:"previews",name:"生成图片预览",changes:true,cancel:true,kind:"direct",description:"复用 image-previews，保留原图"},
 {id:"dependencies",name:"依赖安全检查",changes:false,cancel:true,kind:"direct",description:"展示真实审计报告；发现告警会报告失败，不自动升级"},
 {id:"ssh",name:"SSH 与备份健康",changes:false,cancel:true,kind:"wrapped",description:"检查 hw 连通性与现有备份健康"},
 {id:"backup",name:"服务器日备份",changes:true,cancel:false,kind:"wrapped",description:"沿用 nanami-backup，不输出密钥，不操作评论记录"},
 {id:"prepare",name:"验证并冻结构建",changes:true,cancel:true,kind:"wrapped",description:"构建后生成同一份不可变发布快照"},
 {id:"publish",name:"上传与发布",changes:true,cancel:true,kind:"wrapped",description:"上传可取消；切换阶段不可取消，资源优先、首页最后"},
 {id:"rollback",name:"回滚静态网站",changes:true,cancel:false,kind:"wrapped",description:"核对现状后回滚；留言数据库不受影响"},
 {id:"recover",name:"恢复中断发布",changes:true,cancel:false,kind:"wrapped",description:"按服务器事务记录核对并恢复，不覆盖其他发布"},
 {id:"cleanup",name:"清理所选临时材料",changes:true,cancel:false,kind:"wrapped",description:"只删除已完成任务的可重建发布包"},
 {id:"git",name:"提交所选文件",changes:true,cancel:false,kind:"wrapped",description:"仅明确勾选文件；有已暂存改动时停止"},
 {id:"push",name:"同步当前分支到 GitHub",changes:true,cancel:false,kind:"wrapped",description:"独立操作，不代表网站已上线"},
 {id:"media-production",name:"视频剪辑与压缩",changes:true,cancel:false,kind:"advanced",description:"保留 scripts/media 命令行流程；管理台只导入完成的资源"},
 {id:"recovery",name:"完整异地恢复演练",changes:true,cancel:false,kind:"advanced",description:"沿用 docs/backup-recovery.md 的独立 Linux 演练流程"}
];
export class Tasks {
 constructor(){this.items=[];this.running=false;this.handlers={};this.persistence=Promise.resolve();}
 async init(){await fs.mkdir(RUNTIME,{recursive:true});try{this.items=JSON.parse(await fs.readFile(path.join(RUNTIME,"tasks.json"),"utf8")).slice(-20).map(t=>["queued","running"].includes(t.status)?{...t,status:"interrupted",step:"上次管理台意外停止，请检查发布记录后再试"}:t);}catch{} }
 async save(){this.persistence=this.persistence.catch(()=>{}).then(()=>jsonSave(path.join(RUNTIME,"tasks.json"),this.items.slice(-20).map(({controller,input,...t})=>t)));return this.persistence;}
 list(){return this.items.map(({controller,input,...t})=>t);}
 add(type,input={}){if(!this.handlers[type])throw new StudioError("工具未接通或仅支持高级命令行操作");if(this.items.some(t=>["queued","running"].includes(t.status)))throw new StudioError("已有任务进行中，请完成或取消后再运行",409);
  const t={id:randomUUID(),type,status:"queued",step:"等待执行",started:new Date().toISOString(),logs:[],cancelable:REGISTRY.find(r=>r.id===type)?.cancel??true,input,controller:new AbortController()};this.items.push(t);this.items=this.items.slice(-20);this.save().then(()=>this.drain()).catch(e=>{t.status="failed";t.error=cleanLog(e.message);});return t.id;}
 async drain(){if(this.running)return;const t=this.items.find(t=>t.status==="queued");if(!t)return;this.running=true;t.status="running";
  const ctx={signal:t.controller.signal,log:(s)=>{t.logs.push(cleanLog(s).slice(0,4000));t.logs=t.logs.slice(-100);},step:(s,cancelable=t.cancelable)=>{t.step=s;t.cancelable=cancelable;this.save().catch(()=>{});},progress:(done,total)=>{t.progress={done,total};this.save().catch(()=>{});}};
  try{await this.save();t.result=await this.handlers[t.type](t.input,ctx);t.status="success";t.step="已完成";}catch(e){t.status=t.controller.signal.aborted?"cancelled":"failed";t.error=cleanLog(e.message);if(e.details?.output)ctx.log(e.details.output);t.step="请查看错误与日志";}finally{t.ended=new Date().toISOString();this.running=false;await this.save().catch(e=>{t.error=cleanLog("任务记录保存失败："+e.message);});}}
 cancel(id){const t=this.items.find(t=>t.id===id);if(!t||!["queued","running"].includes(t.status)||!t.cancelable)throw new StudioError("当前步骤不能取消",409);t.controller.abort();if(t.status==="queued"){t.status="cancelled";t.step="已取消";t.ended=new Date().toISOString();}this.save().catch(()=>{});return {ok:true};}
 assertEditable(){if(this.items.some(t=>["queued","running"].includes(t.status)&&["check","prepare","publish","rollback","recover","cleanup","previews","git"].includes(t.type)))throw new StudioError("检查或发布期间暂停文件编辑",409);}
}
