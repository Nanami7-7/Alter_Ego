import path from "node:path";
import { randomBytes } from "node:crypto";
import { ROOT, StudioError, safePath, readRevision, atomicSave, serial, walk } from "./core.mjs";
import { parsePost } from "./content.mjs";

const keyPattern = /^ARTICLE_PASSWORD_[A-F0-9]{24}_B64$/;
async function source(name, root) {
 if (typeof name !== "string" || !/\.mdx?$/.test(name)) throw new StudioError("请选择 Markdown 文章");
 const file = await safePath(path.join(root,"src/content/posts"),name);
 const saved = await readRevision(file);
 if (!saved.revision) throw new StudioError("请先保存文章",404);
 return { file, ...saved, ...parsePost(saved.text) };
}
const state = (post) => ({revision:post.revision,enabled:!!(post.metadata.password || post.metadata.passwordEnv),hint:post.metadata.passwordHint || ""});
export async function getPostAccess(name, root=ROOT) { return state(await source(name,root)); }
export async function setPostAccess(input,root=ROOT) {
 return serial("post-access:"+root,async()=>{
  const post=await source(input.path,root);
  if(post.revision!==input.revision) throw new StudioError("文章已改变，请先保存或重新载入后再设置密码",409);
  if(typeof input.enabled!=="boolean" || typeof input.hint!=="string" || input.hint.length>200) throw new StudioError("访问设置格式无效");
  if(input.enabled && (typeof input.password!=="string" || input.password.length<12 || input.password.length>256 || /[\r\n\0]/.test(input.password))) throw new StudioError("请使用 12～256 个字符的密码");
  const envFile=await safePath(root,".env.local",{missing:true});
  let env=await readRevision(envFile),addedKey;
  const previous=post.metadata.passwordEnv;
  if(input.enabled) {
   addedKey="ARTICLE_PASSWORD_"+randomBytes(12).toString("hex").toUpperCase()+"_B64";
   const value=Buffer.from(input.password,"utf8").toString("base64");
   const text=env.text+(env.text&&!env.text.endsWith("\n")?"\n":"")+addedKey+"="+value+"\n";
   // A new key leaves the old article usable if its revision changes during this save.
   await atomicSave(envFile,text,env.revision);
   env={text,revision:(await readRevision(envFile)).revision};
   post.document.set("passwordEnv",addedKey);
  }else post.document.delete("passwordEnv");
  post.document.delete("password");
  if(input.enabled&&input.hint)post.document.set("passwordHint",input.hint);else post.document.delete("passwordHint");
  try {
   await atomicSave(post.file,"---\n"+post.document.toString({lineWidth:0})+"---\n"+post.body,post.revision);
  }catch(error){
   if(addedKey)await prune([addedKey],root);
   throw error;
  }
  if(keyPattern.test(previous||""))await prune([previous],root);
  return getPostAccess(input.path,root);
 });
}
async function prune(keys,root) {
 try {
  const used=new Set();const base=path.join(root,"src/content/posts");
  for(const name of await walk(base))if(/\.mdx?$/.test(name)) {
   const p=parsePost((await readRevision(await safePath(base,name))).text);
   used.add(p.metadata.passwordEnv);
  }
  const removable=keys.filter(k=>keyPattern.test(k)&&!used.has(k));
  if(!removable.length)return;
  const file=await safePath(root,".env.local"),old=await readRevision(file);
  const text=old.text.split(/(?<=\n)/).filter(line=>!removable.some(k=>line.startsWith(k+"="))).join("");
  if(text!==old.text)await atomicSave(file,text,old.revision);
 }catch { /* Keep old recovery material on a concurrent write or invalid unrelated article. */ }
}
