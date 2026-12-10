import fs from 'node:fs/promises';
import path from 'node:path';
import {ROOT,StudioError,safePath,hash,serial} from './core.mjs';
import {capture} from './process.mjs';
import {run,cleanLog} from './tasks.mjs';
const git=async args=>(await capture('git',args)).toString('utf8');
const denied=p=>p.split('/').some(s=>/^\.env(?:\.|$)|^\.git$|^\.ssh$|^\.site-studio$|^private-gallery$|^Backups$|^Originals$/i.test(s))||/age-identity|\.(?:pem|key|enc)$|(?:^|\/)(?:dist|node_modules|\.artifacts)\//i.test(p);
export async function gitStatus(){
 const chunks=(await git(['status','--porcelain=v1','-z','--untracked-files=all'])).split('\0'),files=[];
 for(let i=0;i<chunks.length;i++){const row=chunks[i];if(row.length<4)continue;const status=row.slice(0,2),name=row.slice(3);if(/[RC]/.test(status))i++;if(denied(name))continue;let revision=null;try{revision=hash(await fs.readFile(await safePath(ROOT,name)));}catch(e){if(e.code!=='ENOENT')continue;}files.push({path:name,status,revision});}
 let remote='';try{remote=await git(['remote','get-url','origin']);}catch{}return {files,branch:(await git(['branch','--show-current'])).trim(),remote:remote.trim().replace(/\/\/[^/@]+@/,'//[已隐藏]@')};
}
export async function gitDiff(name){if(denied(name))throw new StudioError('此路径不能通过管理台提交');const file=await safePath(ROOT,name,{missing:true}),status=await gitStatus(),row=status.files.find(f=>f.path===name);if(!row)throw new StudioError('请选择当前改动文件');const text=row.status==='??'?(await fs.readFile(file,'utf8')).slice(0,50000):await git(['diff','HEAD','--',name]);return {text:cleanLog(text)};}
export async function commitSelected(input,ctx){return serial('studio-git',async()=>{
 if(!Array.isArray(input.files)||!input.files.length||!/^[a-z]+(?:\([^\n]+\))?!?: .{3,}$/.test(input.message)||input.message.includes('\n'))throw new StudioError('请选择文件并填写 Conventional Commit 提交说明');
 if((await git(['diff','--cached','--name-only'])).trim())throw new StudioError('Git 已有暂存改动，请先在编辑器中处理');
 const status=await gitStatus(),paths=[];
 for(const selected of input.files){const row=status.files.find(f=>f.path===selected.path);if(!row||row.revision!==selected.revision||denied(row.path))throw new StudioError('文件已改变，请刷新差异后重选',409);if(/[RC]/.test(row.status))throw new StudioError('重命名请在编辑器中提交');paths.push(row.path);}
 if(new Set(paths).size!==paths.length)throw new StudioError('文件重复');ctx.step('提交明确选择的文件',false);await git(['add','--',...paths]);
 const staged=(await git(['diff','--cached','--name-only','-z'])).split('\0').filter(Boolean);
 if(staged.length!==paths.length||staged.some(p=>!paths.includes(p)))throw new StudioError('暂存区发生外部变化，请在编辑器中核对',409);
 for(const selected of input.files){if(selected.revision!==null){const stagedBytes=await capture('git',['show',':'+selected.path]);if(hash(stagedBytes)!==selected.revision||hash(await fs.readFile(await safePath(ROOT,selected.path)))!==selected.revision)throw new StudioError('暂存期间文件改变，请在编辑器中核对暂存区',409);}}
 await run('git',['commit','-m',input.message],{onLine:ctx.log});return {commit:(await git(['rev-parse','HEAD'])).trim()};
 });}
export async function pushBranch(input,ctx){const state=await gitStatus();if(!input.branch||input.branch!==state.branch||input.remote!==state.remote)throw new StudioError('分支或目标已改变，请重新确认',409);ctx.step('同步已提交的当前分支到 origin',false);return {output:await run('git',['push','origin','HEAD:refs/heads/'+state.branch],{onLine:ctx.log})};}
