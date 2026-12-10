import fs from "node:fs/promises";
import path from "node:path";
import { pbkdf2Sync, randomBytes, createCipheriv } from "node:crypto";
import YAML from "yaml";
import sharp from "sharp";
import { ROOT,StudioError,safePath,walk,readRevision,atomicSave,hash,serial } from "./core.mjs";

const POSTS="src/content/posts";
export function parsePost(text) {
 const match=/^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
 if(!match) throw new StudioError("文章缺少 YAML 元数据分隔符");
 const document=YAML.parseDocument(match[1],{keepSourceTokens:true,uniqueKeys:true});
 if(document.errors.length||!YAML.isMap(document.contents)) throw new StudioError("YAML 元数据格式错误");
 const metadata=document.toJS({maxAliasCount:30});
 return {document,metadata,body:text.slice(match[0].length)};
}
export function patchPost(text,changes,body) {
 const {document,metadata}=parsePost(text);
 const title=Object.hasOwn(changes,"title")?changes.title:metadata.title;
 if(typeof title!=="string"||!title.trim()) throw new StudioError("请填写文章标题");
 const keys=["title","published","updated","draft","description","image","tags","category","comment","pinned","author"];
 for(const [key,value] of Object.entries(changes)) {
  if(!keys.includes(key)) throw new StudioError("未授权的文章字段："+key);
  if(["draft","comment","pinned"].includes(key)&&typeof value!=="boolean") throw new StudioError("布尔字段格式错误");
  if(["published","updated"].includes(key)&&value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)) throw new StudioError("日期格式应为 YYYY-MM-DD");
  if(key==="tags"&&(!Array.isArray(value)||value.some(x=>typeof x!=="string"))) throw new StudioError("标签必须为文本列表");
  if(key!=="tags"&&!["draft","comment","pinned"].includes(key)&&value!==null&&typeof value!=="string") throw new StudioError("文章字段类型无效");
  document.set(key,value);
 }
 if(typeof body!=="string"||Buffer.byteLength(body)>4*1024*1024) throw new StudioError("正文过大或格式无效");
 return "---\n"+document.toString({lineWidth:0})+"---\n"+body;
}
function publicMeta(meta) { const result={...meta}; for(const key of Object.keys(result)) if(/password|secret|token/i.test(key)) delete result[key]; return result; }
export async function listPosts(root=ROOT) {
 const base=path.join(root,POSTS); const list=[];
 for(const name of await walk(base)) if(/\.mdx?$/.test(name)) {
  const file=await safePath(base,name); const {text,revision}=await readRevision(file);
  try { const p=parsePost(text); list.push({...publicMeta(p.metadata),path:name,revision}); }
  catch(e){list.push({path:name,error:e.message});}
 }
 return list;
}
export async function getPost(name,root=ROOT) {
 if(!/\.mdx?$/.test(name)) throw new StudioError("只允许 Markdown 或 MDX");
 const file=await safePath(path.join(root,POSTS),name); const {text,revision}=await readRevision(file);const p=parsePost(text);
 return {path:name,revision,metadata:publicMeta(p.metadata),body:p.body};
}
export async function savePost(input,root=ROOT) {
 if(!/\.mdx?$/.test(input.path)) throw new StudioError("文件名须以 .md 或 .mdx 结尾");
 const file=await safePath(path.join(root,POSTS),input.path,{missing:true});const old=await readRevision(file);
 const conflict=async()=>{
  const current=await readRevision(file);
  const details={kind:"post-conflict",path:input.path,revision:current.revision,post:null};
  if(current.revision){
   try{
    const parsed=parsePost(current.text);
    details.post={metadata:publicMeta(parsed.metadata),body:parsed.body};
   }catch(error){details.parseError=error.message;}
  }
  return new StudioError("文章已被外部修改，请比较当前版本",409,details);
 };
 if(old.revision!==input.revision) throw await conflict();
 const source=old.revision?old.text:"---\ntitle: 未命名\npublished: "+new Date().toISOString().slice(0,10)+"\ndraft: true\n---\n";
 const result=patchPost(source,{...input.metadata,...(!old.revision?{draft:true}:{})},input.body??"");
 try{return await atomicSave(file,result,old.revision,{createOnly:!old.revision});}
 catch(error){if(error.status===409||error.code==="EEXIST")throw await conflict();throw error;}
}
export const MEDIA={gallery:{dir:"public/gallery/illustrations",extensions:[".png",".jpg",".jpeg",".avif",".webp",".gif"]},private:{dir:"private-gallery/private",extensions:[".png"]},audio:{dir:"public/assets/music",extensions:[".mp3",".m4a",".ogg",".flac",".wav"]},cover:{dir:"public/assets/music/cover",extensions:[".webp",".png",".jpg",".avif"]},lyrics:{dir:"public/assets/music/lrc",extensions:[".lrc"]},video:{dir:"src/assets/home-intro/openers",extensions:[".mp4",".webm",".webp",".png"]}};
export async function mediaList(kind,root=ROOT) {
 const spec=MEDIA[kind]; if(!spec) throw new StudioError("未知资源目录");
 const base=path.join(root,spec.dir); const rows=[];
 const manifest=kind==="gallery"?JSON.parse((await readRevision(path.join(root,"public/assets/previews/manifest.json"))).text||"{}"):{};
 for(const name of await walk(base)) {
  if(kind==="private"&&!name.endsWith(".png.enc")) continue;
  if(kind!=="private"&&!spec.extensions.includes(path.extname(name).toLowerCase())) continue;
  const bytes=await fs.readFile(await safePath(base,name));
  const revision=hash(bytes), url=spec.dir.startsWith("public/")?"/"+spec.dir.slice(7)+"/"+name:null;
  const row={name,bytes:bytes.length,revision,url};
  if(kind==="gallery"||kind==="cover") {
   const metadata=await sharp(bytes,{animated:true}).metadata();
   row.width=metadata.orientation>=5?(metadata.pageHeight??metadata.height):metadata.width;
   row.height=metadata.orientation>=5?metadata.width:(metadata.pageHeight??metadata.height);
   if(kind==="gallery") {
    const entry=manifest[url];
    row.previewStatus=name.toLowerCase().endsWith(".gif")||metadata.pages>1?"original":
     entry?.sourceSha256===revision&&entry.previews?.length?"ready":"pending";
   }
  }
  rows.push(row);
 }
 return rows;
}
async function privatePassword(root) {
 if(process.env.GALLERY_PRIVATE_PASSWORD) return process.env.GALLERY_PRIVATE_PASSWORD;
 const env=(await readRevision(path.join(root,".env.local"))).text;
 const match=/^GALLERY_PRIVATE_PASSWORD\s*=\s*(.*)$/m.exec(env);
 const value=match?.[1]?.trim().replace(/^(['"])(.*)\1$/,"$2");
 if(!value) throw new StudioError("隐藏相册密码尚未配置，请在本机 .env.local 中设置");return value;
}
export async function importMedia(kind,name,bytes,root=ROOT) {
 const spec=MEDIA[kind];if(!spec||typeof name!=="string"||!spec.extensions.includes(path.extname(name).toLowerCase())||name.includes("/")||/[#?]/.test(name)) throw new StudioError("文件格式或名称不符合目录要求");
 if(!bytes.length||bytes.length>100*1024*1024) throw new StudioError("单个文件应为 1 字节～100 MiB");
 const base=await safePath(root,spec.dir,{missing:true});await fs.mkdir(base,{recursive:true});
 if(kind==="private") {
  if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new StudioError("隐藏相册首版仅支持真实 PNG 文件");
  await sharp(bytes).metadata();const salt=randomBytes(16),iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",pbkdf2Sync(await privatePassword(root),salt,100000,32,"sha256"),iv);
  const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
  bytes=Buffer.concat([salt,iv,cipher.getAuthTag(),encrypted]);name+=".enc";
 } else if(["gallery","cover"].includes(kind)) await sharp(bytes).metadata();
 const file=await safePath(base,name,{missing:true});
 try{return await atomicSave(file,bytes,null,{createOnly:true});}
 catch(error){if(error.status===409||error.code==="EEXIST")throw new StudioError("同名文件已存在，请改名后重新导入："+name,409);throw error;}
}
export async function references(kind,name,root=ROOT) {
 const spec=MEDIA[kind];if(!spec) throw new StudioError("未知目录");
 const relative=spec.dir+"/"+name; await safePath(path.join(root,spec.dir),name);
 const needles=[relative,relative.replace(/^public/,""),name,encodeURIComponent(name)];const hits=[];
 for(const file of await walk(path.join(root,"src"))) if(/\.(ts|js|svelte|astro|json|md|mdx|css)$/.test(file)) {
  const lines=(await fs.readFile(path.join(root,"src",file),"utf8")).split(/\r?\n/);
  lines.forEach((line,i)=>{if(needles.some(n=>line.includes(n))) hits.push({file:"src/"+file,line:i+1});});
 }
 return hits;
}
export async function mutateMedia(input,root=ROOT) {
 const spec=MEDIA[input.kind];if(!spec) throw new StudioError("未知目录");
 if(typeof input.name!=="string"||!(input.kind==="private"?input.name.endsWith(".png.enc"):spec.extensions.includes(path.extname(input.name).toLowerCase())))throw new StudioError("此文件格式不在管理范围内");
 const base=path.join(root,spec.dir), file=await safePath(base,input.name);
 return serial(file,async()=>{
  const bytes=await fs.readFile(file);if(hash(bytes)!==input.revision) throw new StudioError("资源已变化",409);
  const refs=await references(input.kind,input.name,root);if(refs.length) throw new StudioError("资源仍被引用，请先在相应配置或文章中替换",409,{references:refs});
  if(input.action==="rename") {
   if(typeof input.newName!=="string"||/[#?/]/.test(input.newName))throw new StudioError("目标文件名无效");
   const target=await safePath(base,input.newName,{missing:true});
   if(input.kind==="private"&&!input.newName.endsWith(".png.enc")) throw new StudioError("加密图片必须保留 .png.enc 后缀");
   if(path.extname(input.name)!==path.extname(input.newName)) throw new StudioError("重命名不能改变格式");
   await fs.link(file,target);await fs.unlink(file);
  } else if(input.action==="delete") await fs.unlink(file);else throw new StudioError("未知操作");
  return {ok:true};
 });
}
const money=(n)=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
const close=(a,b)=>Math.abs(a-b)<0.011;
export function validateBills(data) {
 if(typeof data.demoMode!=="boolean"||typeof data.templateMode!=="boolean"||!Array.isArray(data.months)||!Array.isArray(data.years)) throw new StudioError("账单数据缺少月份、年份或示例状态");
 const seen=new Set();
 for(const month of data.months) {
  if(!/^\d{4}-\d{2}$/.test(month.key)||seen.has(month.key)||!Array.isArray(month.days)||!money(month.income)||!money(month.expense)||!close(month.balance,month.income-month.expense)) throw new StudioError("月份重复、格式或收支结余错误："+month.key);
  seen.add(month.key);
  for(const day of month.days) if(!money(day.income)||!money(day.expense)) throw new StudioError("每日收支必须为非负数");
  if(!close(month.days.reduce((s,d)=>s+d.income,0),month.income)||!close(month.days.reduce((s,d)=>s+d.expense,0),month.expense)) throw new StudioError("每日合计与月度汇总不一致："+month.key);
 }
 for(const year of data.years) {
  const months=data.months.filter(m=>m.year===year.year);
  if(!close(months.reduce((s,m)=>s+m.income,0),year.income)||!close(months.reduce((s,m)=>s+m.expense,0),year.expense)||!close(year.balance,year.income-year.expense)) throw new StudioError("年度合计与月份不一致："+year.year);
 }
 return data;
}
export async function getBills(root=ROOT) {const old=await readRevision(path.join(root,"src/data/billsSummary.json"));return {...old,text:undefined,data:JSON.parse(old.text)};}
export async function saveBills(input,root=ROOT) {validateBills(input.data);return atomicSave(path.join(root,"src/data/billsSummary.json"),JSON.stringify(input.data,null,2)+"\n",input.revision);}
