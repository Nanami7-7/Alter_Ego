import {StudioError,hash,sourceSnapshot} from './core.mjs';
import {listPosts} from './content.mjs';

const postsPath=/^src\/content\/posts\/.+\.mdx?$/;
export async function releaseInputs() {
 const parts=await sourceSnapshot();
 const revisions=new Map(parts.filter(([file])=>postsPath.test(file)));
 const posts=await listPosts();
 const publishable=posts.filter(post=>!post.draft&&!post.error);
 const published=Object.fromEntries(publishable.map(post=>[post.path,revisions.get('src/content/posts/'+post.path)]));
 const nonPosts=hash(JSON.stringify(parts.filter(([file])=>!postsPath.test(file)&&!file.startsWith('tools/site-studio/'))));
 return {fingerprint:hash(JSON.stringify(parts)),nonPosts,published,posts};
}

export function scopeOptions(inputs,baseline) {
 if(!baseline)return {reason:'需要先完成一次管理台全站发布，建立线上内容基线。',candidates:[]};
 if(inputs.nonPosts!==baseline.nonPosts)return {reason:'相册、站点配置或其他非文章输入有改动，需要全站发布。',candidates:[]};
 if(Object.entries(baseline.published).some(([file,revision])=>inputs.published[file]!==revision))return {reason:'已有公开文章有修改、下线或删除，需要先处理全站发布。',candidates:[]};
 return {reason:null,candidates:inputs.posts.filter(post=>Object.hasOwn(inputs.published,post.path)&&!Object.hasOwn(baseline.published,post.path)).map(({path,title})=>({path,title}))};
}

export function selectScope(input,inputs,baseline) {
 if(input.scope==='all')return {mode:'all',excluded:[],published:inputs.published};
 if(input.scope!=='new-posts')throw new StudioError('请选择发布范围');
 const {reason,candidates}=scopeOptions(inputs,baseline);
 if(reason)throw new StudioError(reason,409);
 if(!Array.isArray(input.paths))throw new StudioError('请选择当前可发布的新文章',409);
 const selected=new Set(input.paths);
 if(!selected.size||selected.size!==input.paths.length||[...selected].some(file=>!candidates.some(post=>post.path===file)))throw new StudioError('请选择当前可发布的新文章',409);
 if(inputs.posts.some(post=>post.error))throw new StudioError('有文章元数据无法读取，请先修复再按文章发布',409);
 const excluded=candidates.filter(post=>!selected.has(post.path)).map(post=>post.path);
 // MDX can import other project files directly, bypassing the Astro collection filter.
 if(Object.keys(inputs.published).some(file=>file.endsWith('.mdx')&&!excluded.includes(file)))throw new StudioError('本次公开内容包含 MDX，请使用全站发布');
 // Glob exclusions represent exact project-relative filenames.
 if(excluded.some(file=>/[!*?{}[\]\\()]/.test(file)))throw new StudioError('未选文章的文件名含通配符，请先重命名或存为草稿');
 return {mode:'new-posts',selected:[...selected],excluded,published:Object.fromEntries(Object.entries(inputs.published).filter(([file])=>!excluded.includes(file)))};
}

export function inventoriesMatch(before,actual) {
 return Object.keys(before).length===Object.keys(actual).length&&Object.entries(before).every(([name,item])=>item.bytes===actual[name]?.bytes&&item.sha256===actual[name]?.sha256);
}
