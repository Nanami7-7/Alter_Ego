<script>
 import ArticleAccess from "./ArticleAccess.svelte";
 import {onMount} from 'svelte';
 const pages=[['overview','工作台','01'],['posts','文章','02'],['media','资源与相册','03'],['bills','账单','04'],['configs','网站设置','05'],['preview','网站预览','06'],['releases','检查与发布','07'],['git','GitHub 同步','08'],['maintenance','维护工具','09']];
 const groups={gallery:'公开插画',private:'隐藏相册 · PNG',audio:'本地歌曲',cover:'音乐封面',lyrics:'LRC 歌词',video:'制作完成的开屏资源'};
 const labels={profile:'个人资料',site:'网站与导航',announcement:'欢迎公告',music:'音乐播放器',gallery:'相册配置',intro:'默认开场动画',openers:'开场角色',wallpaper:'壁纸'};
 let page='overview',overview=null,error='',notice='',busy=false,tasks=[],posts=[],search='',draftFilter='',tagFilter='',categoryFilter='',post=null,tags='',newPath='',selectedMedia='gallery',media=[],refs=[],config=null,configDraft={},configId='profile',bill=null,billIndex=0,git=null,selectedFiles=[],diff='',message='feat: update site content',release=null,temporary=[],dialog=null,previewUrl='',previewPath='/',mobile=false,connectUrl='',logTask='',lastRefresh=0;
 let resolveDialog;
 let releaseScope='new-posts', releaseOptions=null, selectedPosts=[];
 async function loadReleaseOptions(){
   releaseOptions=await api('release/scopes');
   selectedPosts=[];
 }
 let savedPost = '', postConflict = null;
 function setPost(value) {
   post=value;
   tags=(value.metadata.tags||[]).join(', ');
   savedPost=JSON.stringify([post,tags]);
   postConflict=null;
 }
 function articleChanged() { return post && JSON.stringify([post,tags])!==savedPost; }
 function canReplacePost() {
   return !articleChanged() || confirm('放弃文章中的未保存修改？','此操作会替换当前表单。');
 }
 const fmt=n=>n<1024?`${n} B`:`${(n/1024/1024).toFixed(2)} MiB`;
 const status=s=>({queued:'等待',running:'进行中',success:'完成',failed:'失败',cancelled:'已取消',interrupted:'需检查',verified:'已验证',live:'已上线','rolled-back':'已回滚','rolling-back':'正在回滚','upload-failed':'上传失败','needs-recovery':'需要恢复',switching:'正在切换',uploading:'正在上传'}[s]||s);
 const encode=encodeURIComponent;
 $: running=tasks.some(t=>['queued','running'].includes(t.status));
 $: filtered=posts.filter(p=>(!search||`${p.title} ${p.path}`.toLowerCase().includes(search.toLowerCase()))&&(!draftFilter||String(!!p.draft)===draftFilter)&&(!tagFilter||p.tags?.includes(tagFilter))&&(!categoryFilter||p.category===categoryFilter));
 $: tagOptions=[...new Set(posts.flatMap(p=>p.tags||[]))];
 $: categoryOptions=[...new Set(posts.map(p=>p.category).filter(Boolean))];
 async function api(url,data,raw=false){const r=await fetch('/api/'+url,{method:data===undefined?'GET':'POST',headers:{'x-studio-token':window.__STUDIO_TOKEN__,...(data!==undefined&&!raw?{'Content-Type':'application/json'}:{})},body:data===undefined?undefined:raw?data:JSON.stringify(data)});const v=await r.json();if(!r.ok){const e=new Error(v.error);e.details=v.details;e.status=r.status;throw e;}return v;}
 async function action(fn){if(busy)return;busy=true;error='';notice='';try{return await fn();}catch(e){error=e.message;if(e.status===409&&e.details?.kind==='post-conflict'){postConflict=e.details;}else if(e.status===409&&e.details){dialog={title:'文件已改变，请比较后重新载入',text:'你输入的内容仍留在表单里。以下为磁盘当前内容 / 引用位置；请复制需要保留的输入，再载入最新版。',detail:JSON.stringify(e.details,null,2),info:true};}}finally{busy=false;}}
 function confirm(title,text,detail){dialog={title,text,detail};return new Promise(r=>resolveDialog=r);}
 function answer(value){dialog=null;resolveDialog?.(value);resolveDialog=null;}
 async function refresh(){overview=await api('overview');tasks=overview.tasks;git=overview.git;previewUrl=previewUrl||overview.preview||'';lastRefresh=Date.now();}
 async function navigate(id){page=id;location.hash=id;error='';notice='';await action(async()=>{if(id==='posts')posts=await api('posts');if(id==='media')await loadMedia();if(id==='configs')await loadConfig();if(id==='bills')bill=await api('bills');if(id==='git')git=await api('git');if(id==='maintenance')temporary=await api('temporary');if(id==='releases'){await refresh();await loadReleaseOptions();}});return true;}
 async function task(type,input={}){await api('tasks',{type,input});await refresh();notice='任务已启动。下方任务面板会显示实际步骤与结果。';}
 async function openPost(path){
   if(busy||!await canReplacePost())return;
   await action(async()=>setPost(await api('post?path='+encode(path))));
 }
 async function createPost(){
   if(busy||!await canReplacePost())return;
   setPost({path:newPath||'新文章.md',revision:null,metadata:{title:'',published:new Date().toISOString().slice(0,10),draft:true,description:'',image:'',category:'',tags:[]},body:''});
 }
 async function savePost(draft){await action(async()=>{
   const metadata={...post.metadata,tags:tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean),draft:post.revision?draft:true};
   const allowed=['title','published','updated','draft','description','image','tags','category','comment','pinned','author'];
   await api('post',{path:post.path,revision:post.revision,metadata:Object.fromEntries(Object.entries(metadata).filter(([k])=>allowed.includes(k))),body:post.body});
   setPost(await api('post?path='+encode(post.path)));
   notice=post.metadata.draft?'已保存草稿，仅在本机。':'已保存公开内容，随下一次发布上线。';
   posts=await api('posts');await refresh();
 });}
 async function loadMedia(){media=await api('media?kind='+selectedMedia);refs=[];}
 async function upload(event){
   const files=[...event.target.files],kind=selectedMedia;
   await action(async()=>{
     const failures=[];
     let imported=0;
     for(const [index,file] of files.entries()){
       notice=`正在导入 ${index+1}/${files.length}：${file.name}`;
       try{await api(`media/import?kind=${kind}&name=${encode(file.name)}`,file,true);imported++;}
       catch(problem){failures.push(`${file.name}：${problem.message}`);}
     }
     await loadMedia();
     notice=`已导入 ${imported}/${files.length} 个文件。`;
     error=failures.join('；');
     await refresh();
   });
   event.target.value='';
 }
 async function mutate(item,mode){let name=item.name;if(mode==='rename'){const next=await confirm('重命名资源','请先在下方填写目标名称。存在引用时会阻止操作。',item.name);if(!next)return;name=renameValue;if(!name)return;}else if(!await confirm('删除本机资源？','资源引用检查通过后才会删除；线上文件会继续保留，以免破坏历史直链。',item.name))return;await action(async()=>{await api('media/mutate',{kind:selectedMedia,name:item.name,revision:item.revision,action:mode,newName:name});await loadMedia();notice='本机资源已更新。';});}
 let renameValue='';
 async function useCover(item){await action(async()=>{const c=await api('config?id=gallery');await api('config',{id:'gallery',revision:c.revision,changes:{'albums.0.cover':'/gallery/illustrations/'+item.name}});notice='已设为公开相册封面；需构建发布后生效。';});}
 async function loadConfig(){config=await api('config?id='+configId);configDraft=Object.fromEntries(config.fields.filter(f=>f.editable).map(f=>[f.key,typeof f.value==='object'?JSON.stringify(f.value,null,2):f.value]));}
 async function saveConfig(){await action(async()=>{const changes={};for(const f of config.fields.filter(x=>x.editable)){const value=typeof f.value==='object'?JSON.parse(configDraft[f.key]):typeof f.value==='number'?Number(configDraft[f.key]):configDraft[f.key];if(JSON.stringify(value)!==JSON.stringify(f.value))changes[f.key]=value;}await api('config',{id:configId,revision:config.revision,changes});await loadConfig();await refresh();notice='已保存到项目配置。当前浏览器个人开屏偏好仍由网站设置管理。';});}
 function sumBills(){const d=bill.data;for(const m of d.months){m.income=+m.days.reduce((s,x)=>s+Number(x.income||0),0).toFixed(2);m.expense=+m.days.reduce((s,x)=>s+Number(x.expense||0),0).toFixed(2);m.balance=+(m.income-m.expense).toFixed(2);}for(const y of d.years){const ms=d.months.filter(m=>m.year===y.year);y.income=+ms.reduce((s,m)=>s+m.income,0).toFixed(2);y.expense=+ms.reduce((s,m)=>s+m.expense,0).toFixed(2);y.balance=+(y.income-y.expense).toFixed(2);}bill={...bill};}
 async function saveBills(){await action(async()=>{sumBills();await api('bills',bill);bill=await api('bills');notice='账单已保存，日 / 月 / 年汇总已核对。';});}
 async function previewArticle(){await action(async()=>{
   const result=await api('preview/article',{path:post.path});
   previewUrl=result.url;previewPath=result.path;page='preview';
   notice='显示磁盘已保存的文章。返回文章可继续编辑。';
 });}
 async function preview(path='/'){await action(async()=>{const v=await api('preview',connectUrl?{connect:connectUrl}:{});previewUrl=v.url;previewPath=path;page='preview';notice=v.reused?'已连接现有预览。':'预览已就绪。';});}
 async function inspectRelease(id){await action(async()=>{release=await api('release?id='+id);});}
 async function publish(){if(!await confirm('发布这份已验证构建？',`服务器 ${release.target}。${release.scope?.mode==='new-posts'?'所选文章：'+release.scope.selected.join('、')+'。':'全站构建。'}本次 ${Object.keys(release.files).length} 个文件，压缩上传 ${fmt(release.uploadBytes)}。公开访问限制保持现状。`,Object.keys(release.files).join('\n')))return;await action(()=>task('publish',{id:release.id,confirmHash:release.archiveHash}));}
 async function rollback(id){if(await confirm('回滚静态网站？','先核对线上摘要，只恢复本次发布影响的文件；留言数据库保持现状。',id))await action(()=>task('rollback',{id}));}
 async function commit(){const files=git.files.filter(f=>selectedFiles.includes(f.path));if(await confirm('提交所选文件？',message,files.map(f=>f.path).join('\n')))await action(()=>task('git',{files,message}));}
 async function push(){if(await confirm('同步 GitHub？',`${git.remote} · ${git.branch}。只同步已提交内容，与服务器发布独立。`))await action(()=>task('push',{branch:git.branch,remote:git.remote}));}
 onMount(()=>{const warnUnsaved=event=>{if(articleChanged()){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',warnUnsaved);const initial=location.hash.slice(1);if(pages.some(p=>p[0]===initial))page=initial;action(async()=>{await refresh();if(page!=='overview'){const p=page;page='overview';setTimeout(()=>navigate(p),0);}});const timer=setInterval(()=>{if(document.hidden||busy)return;api('tasks').then(async next=>{const changed=JSON.stringify(tasks)!==JSON.stringify(next);tasks=next;if(changed&&!next.some(t=>['running','queued'].includes(t.status))){await refresh();if(page==='media'&&selectedMedia==='gallery')await loadMedia();}}).catch(e=>error=e.message);},1800);return()=>{clearInterval(timer);window.removeEventListener('beforeunload',warnUnsaved);};});
</script>

<svelte:head><title>Alter Ego · {pages.find(p=>p[0]===page)?.[1]}管理台</title></svelte:head>
<div class="shell">
 <aside class="sidebar"><a class="brand" href="#overview" onclick={()=>navigate('overview')}><span class="brand-mark">A<span>e</span></span><span>Alter Ego<small>本机管理台 / SITE STUDIO</small></span></a><div class="workspace"><span class="dot"></span> 本地工作空间<small>D:\MyWeb\Aemeath</small></div><nav aria-label="管理模块">{#each pages as [id,name,n]}<button class:active={page===id} onclick={()=>navigate(id)}><span class="nav-num">{n}</span>{name}{#if id==='releases'}<span class="nav-arrow">↗</span>{/if}</button>{/each}</nav><div class="side-note">内容留在项目中。<br/>每次上线都有迹可循。<span>LOCAL • PRIVATE • YOURS</span></div></aside>
 <main><header class="topbar"><span>工作空间 <span class="slash">/</span> {pages.find(p=>p[0]===page)?.[1]}</span><span class="local-label"><span class="dot"></span> 仅本机访问</span></header><div class="content"><div class="page-heading"><div><div class="eyebrow">ALTER EGO / {page.toUpperCase()}</div><h1>{pages.find(p=>p[0]===page)?.[1]}</h1><p>编辑、预览与发布，在同一处完成。</p></div><button disabled={busy} onclick={()=>action(refresh)}>刷新状态 ↻</button></div>
 {#if error}<div class="alert error" role="alert">{error}<button onclick={()=>error=''} aria-label="关闭错误">×</button></div>{/if}
 {#if notice}<div class="alert notice" role="status">{notice}</div>{/if}
 {#if !overview}<section class="panel">正在读取工作空间…</section>
 {:else if page==='overview'}
 <section class="hero"><div><span class="pill">YOUR PUBLISHING DESK</span><h2>写下想法，<br/>让它成为下一次更新。</h2><p>已保存、已验证、已上线，每一步都清晰可见。</p><button class="primary" onclick={async()=>{if(await navigate('posts'))await createPost();}}>新建一篇文章 <span>＋</span></button><button class="on-dark" onclick={()=>preview()}>打开网站预览 ↗</button></div><div class="hero-stamp" aria-hidden="true">Alter<br/><i>Ego.</i><small>CREATE AT YOUR OWN PACE</small></div></section>
 <div class="stats"><section class="panel"><span>本机改动</span><strong>{overview.git.files.length}<small> 个文件</small></strong><p>保存到本机 ≠ 已上线</p></section><section class="panel"><span>最近发布</span><strong class="text-value">{status(overview.releases[0]?.status||'尚无记录')}</strong><p>{overview.releases[0]?.created?.slice(0,16).replace('T',' ')||'从检查并冻结构建开始'}</p></section><section class="panel"><span>备份健康</span><strong class="text-value">{overview.backup?'已检查':'待检查'}</strong><button class="text-button" disabled={running||busy} onclick={()=>action(()=>task('ssh'))}>检查 SSH 与备份 ↗</button></section></div>
 <div class="two-cols"><section class="panel"><h3>发布流程</h3><ol class="steps"><li><b>01</b><span>编辑与保存<small>直接写入现有项目文件</small></span></li><li><b>02</b><span>预览与验证<small>真实网站预览，冻结通过检查的产物</small></span></li><li><b>03</b><span>确认与上线<small>查看全部差异、增量上传、自动验收</small></span></li></ol><button onclick={()=>navigate('releases')}>前往检查与发布 →</button></section><section class="panel"><h3>工作空间状态</h3><dl><dt>项目</dt><dd>{overview.root}</dd><dt>Node</dt><dd>{overview.node}</dd><dt>Git 分支</dt><dd>{overview.git.branch}</dd><dt>网站预览</dt><dd>{previewUrl||'尚未连接'}</dd><dt>待处理任务</dt><dd>{tasks.filter(t=>['failed','interrupted'].includes(t.status)).length} 项</dd></dl><p class="muted">管理台不会进入网站构建，也不会上传到云服务器。</p></section></div>
 {:else if page==='posts'}
 <div class="toolbar"><label>搜索<input bind:value={search} placeholder="标题或文件名"/></label><label>状态<select bind:value={draftFilter}><option value="">全部</option><option value="true">草稿</option><option value="false">待发布 / 已公开内容</option></select></label><label>标签<select bind:value={tagFilter}><option value="">全部标签</option>{#each tagOptions as t}<option>{t}</option>{/each}</select></label><label>分类<select bind:value={categoryFilter}><option value="">全部分类</option>{#each categoryOptions as c}<option>{c}</option>{/each}</select></label><button class="primary" onclick={createPost}>新建文章 ＋</button></div>
 <div class="editor-grid"><section class="panel item-list"><h3>文章 <small>{filtered.length}</small></h3>{#each filtered as p}<button class:chosen={post?.path===p.path} onclick={()=>openPost(p.path)}><b>{p.title||p.path}</b><small>{p.draft?'草稿':'公开内容'} · {p.path}</small></button>{:else}<p class="empty">暂无符合条件的文章</p>{/each}</section><section class="panel">{#if post}<div class="section-head"><h3>{post.revision?'编辑文章':'新文章 · 默认草稿'}</h3><span class="pill">本机内容</span></div>{#if postConflict}
 <section class="panel" aria-label="文章保存冲突">
   <h4>磁盘上的文章已变化</h4>
   <p>当前表单保留你的修改。可以复制所需内容后载入磁盘版本，再手动合并。</p>
   {#if postConflict.post}
     <div class="form-grid">
       <label>当前表单正文<textarea class="code" rows="7" readonly value={post.body}></textarea></label>
       <label>磁盘版本正文<textarea class="code" rows="7" readonly value={postConflict.post.body}></textarea></label>
     </div>
     <details><summary>查看磁盘版本的标题、标签等字段</summary><pre>{JSON.stringify(postConflict.post.metadata,null,2)}</pre></details>
     <button disabled={busy} onclick={()=>openPost(post.path)}>载入磁盘版本…</button>
   {:else if postConflict.parseError}
     <p>{postConflict.parseError}。请先在编辑器检查磁盘文件。</p>
   {:else}
     <p>磁盘文件已移除。如需保留表单内容，可复制到一篇新草稿。</p>
   {/if}
   <button onclick={()=>postConflict=null}>收起比较</button>
 </section>
 {/if}<label>文件名<input bind:value={post.path} disabled={!!post.revision} placeholder="notes/我的文章.md"/></label><div class="form-grid"><label>标题<input bind:value={post.metadata.title}/></label><label>发布日期<input type="date" bind:value={post.metadata.published}/></label><label>分类<input bind:value={post.metadata.category}/></label><label>标签（逗号分隔）<input bind:value={tags}/></label></div><label>摘要<textarea rows="2" bind:value={post.metadata.description}></textarea></label><label>封面路径<input bind:value={post.metadata.image} placeholder="/gallery/illustrations/图片.avif"/></label>{#key post.path + !!post.revision}<ArticleAccess path={post.path} revision={post.revision} disabled={busy||running} onupdated={state=>{post={...post,revision:state.revision};notice="访问设置已保存，发布后生效。"}} />{/key}<label>Markdown / MDX 正文<textarea class="code writing" rows="18" bind:value={post.body} spellcheck="false"></textarea></label><p class="muted">图片可先在资源模块导入，再复制路径插入 Markdown。未知元数据会保留；MDX 效果以网站预览为准。</p><div class="buttons"><button disabled={busy||running} onclick={()=>savePost(true)}>{post.metadata.draft?'保存草稿':'保存草稿 / 下线'}</button>{#if post.revision}<button class="primary" disabled={busy||running} onclick={()=>savePost(false)}>保存并加入待发布</button>{/if}<button disabled={!post.revision||busy} onclick={previewArticle}>预览已保存版本 ↗</button><button disabled={busy} onclick={()=>openPost(post.path)}>载入磁盘版本</button></div>{:else}<div class="empty large">选择一篇文章，或从一个新想法开始。</div>{/if}</section></div>
 {:else if page==='media'}
 <div class="toolbar"><label>资源目录<select disabled={busy} bind:value={selectedMedia} onchange={()=>action(loadMedia)}>{#each Object.entries(groups) as [key,name]}<option value={key}>{name}</option>{/each}</select></label><label class="file-button">批量导入文件<input type="file" multiple disabled={busy||running} onchange={upload}/></label><button disabled={running||busy} onclick={()=>action(()=>task('previews'))}>生成公开预览</button><button onclick={()=>preview(selectedMedia==='private'?'/gallery/private/':'/gallery/illustrations/')}>相册预览 ↗</button></div>
 <div class="alert notice">{selectedMedia==='private'?'仅接受 PNG，导入时直接加密；列表只显示密文信息，明文不会落入公开目录。':'同名文件不会覆盖。重命名和删除会先检查文章、封面及壁纸等引用。'}</div><label>重命名目标<input bind:value={renameValue} placeholder="先填写新文件名，再点击对应资源的重命名"/></label>
 <div class="media-grid">{#each media as item}<section class="panel media-card">{#if ['gallery','cover'].includes(selectedMedia)}<img src={`/api/media/file?kind=${selectedMedia}&name=${encode(item.name)}&thumb=1`} alt={item.name} loading="lazy"/>{:else if selectedMedia==='audio'}<audio controls preload="none" src={`/api/media/file?kind=audio&name=${encode(item.name)}`}></audio>{:else if selectedMedia==='video'&&/\.(mp4|webm)$/.test(item.name)}<video controls preload="none" src={`/api/media/file?kind=video&name=${encode(item.name)}`}><track kind="captions"/></video>{:else}<div class="file-icon">{selectedMedia==='private'?'已加密':'FILE'}</div>{/if}<b>{item.name}</b><small>{fmt(item.bytes)} {item.width?`· ${item.width} × ${item.height}`:''}</small>{#if selectedMedia==='gallery'}<code>/gallery/illustrations/{item.name}</code><small>{item.previewStatus==='ready'?'网站缩略图已生成':item.previewStatus==='original'?'动画或 GIF 使用原图':'等待生成网站缩略图'}</small>{/if}<div class="buttons"><button onclick={()=>action(async()=>refs=await api(`media/references?kind=${selectedMedia}&name=${encode(item.name)}`))}>查看引用</button>{#if selectedMedia==='gallery'}<button disabled={busy||running} onclick={()=>useCover(item)}>设为封面</button>{/if}<button disabled={busy||running} onclick={()=>mutate(item,'rename')}>重命名</button><button class="danger" disabled={busy||running} onclick={()=>mutate(item,'delete')}>删除</button></div></section>{:else}<section class="panel empty">此目录暂无资源</section>{/each}</div>{#if refs.length}<section class="panel"><h3>引用位置</h3>{#each refs as r}<p><code>{r.file}:{r.line}</code></p>{/each}</section>{/if}
 {:else if page==='configs'}
 <div class="toolbar"><label>配置模块<select bind:value={configId} onchange={()=>action(loadConfig)}>{#each overview.configIds as id}<option value={id}>{labels[id]||id}</option>{/each}</select></label><button disabled={busy||running} class="primary" onclick={saveConfig}>保存配置</button><button onclick={()=>preview(configId==='profile'?'/about/':'/')}>网站预览 ↗</button></div>{#if config}<section class="panel"><div class="section-head"><h3>{labels[configId]}</h3><code>{config.file}</code></div><p class="muted">只修改允许的字面量字段。含导入、表达式或嵌套注释的字段需在编辑器修改，位置如下。</p><div class="form-grid">{#each config.fields as f}<label class:wide={typeof f.value==='object'}>{f.key}<small>第 {f.line} 行</small>{#if !f.editable}<span class="readonly">{f.reason}</span>{:else if typeof f.value==='boolean'}<select bind:value={configDraft[f.key]}><option value={true}>开启</option><option value={false}>关闭</option></select>{:else if typeof f.value==='object'}<textarea class="code" rows="8" bind:value={configDraft[f.key]}></textarea>{:else}<input type="text" bind:value={configDraft[f.key]}/>{/if}</label>{/each}</div></section>{/if}
 {:else if page==='bills'}
 {#if bill}<div class="toolbar"><label>月份<select bind:value={billIndex}>{#each bill.data.months as m,i}<option value={i}>{m.label||m.key}</option>{/each}</select></label><label>示例数据<select bind:value={bill.data.demoMode}><option value={true}>示例</option><option value={false}>真实数据</option></select></label><label>模板模式<select bind:value={bill.data.templateMode}><option value={true}>开启</option><option value={false}>关闭</option></select></label><button class="primary" disabled={busy||running} onclick={saveBills}>核对并保存</button><button onclick={()=>preview('/bills/')}>账单预览 ↗</button></div><section class="panel"><h3>每日收支</h3><p class="muted">修改每日金额，自动计算月度与年度合计。分类流向可在下方结构编辑器中维护，保存时校验。</p>{#if bill.data.months[billIndex]}<div class="stats"><div>收入 <strong>{bill.data.months[billIndex].income}</strong></div><div>支出 <strong>{bill.data.months[billIndex].expense}</strong></div><div>结余 <strong>{bill.data.months[billIndex].balance}</strong></div></div><div class="table-wrap"><table><thead><tr><th>日期</th><th>收入 / 元</th><th>支出 / 元</th></tr></thead><tbody>{#each bill.data.months[billIndex].days as d}<tr><td>{d.dateKey||d.day}</td><td><input aria-label={`${d.day}日收入`} type="number" min="0" step="0.01" bind:value={d.income} onchange={sumBills}/></td><td><input aria-label={`${d.day}日支出`} type="number" min="0" step="0.01" bind:value={d.expense} onchange={sumBills}/></td></tr>{/each}</tbody></table></div>{/if}<details><summary>月份、分类与图表完整数据</summary><p>编辑保留现有展示结构；保存前需确保分类流向与月份汇总一致。</p><textarea aria-label="账单结构数据" class="code" rows="18" value={JSON.stringify(bill.data,null,2)} onchange={e=>{try{bill={...bill,data:JSON.parse(e.target.value)};error='';}catch{error='账单 JSON 格式不正确';}}}></textarea></details></section>{/if}
 {:else if page==='preview'}
 <div class="toolbar"><label>预览路径<input bind:value={previewPath} placeholder="/about/"/></label><button disabled={busy} onclick={()=>preview(previewPath)}>启动 / 连接预览</button><button disabled={!post||busy} onclick={()=>navigate('posts')}>返回文章</button><button class:primary={!mobile} onclick={()=>mobile=false}>电脑</button><button class:primary={mobile} onclick={()=>mobile=true}>手机 390px</button>{#if previewUrl}<a class="button" href={previewUrl+previewPath} target="_blank" rel="noreferrer">新窗口打开 ↗</a>{/if}</div><details class="panel"><summary>连接已有预览</summary><label>回环预览地址<input bind:value={connectUrl} placeholder="http://127.0.0.1:4393"/></label><p class="muted">仅连接本机网站预览，不停止其他会话的服务。</p></details><div class="preview-stage" class:phone={mobile}>{#if previewUrl}<iframe title="真实网站预览" src={previewUrl+previewPath}></iframe>{:else}<div class="empty large">启动预览后在这里检查实际效果</div>{/if}</div>
 {:else if page==='releases'}
 <section class="panel">
   <h3>选择发布范围</h3>
   <label>范围<select bind:value={releaseScope} disabled={busy||running}><option value="new-posts">只发布选中的新文章</option><option value="all">全站发布</option></select></label>
   {#if releaseScope==='new-posts'}
     {#if releaseOptions?.reason}<p class="muted">{releaseOptions.reason}</p>
     {:else if releaseOptions?.candidates.length}
       {#each releaseOptions.candidates as candidate}
         <label><input type="checkbox" bind:group={selectedPosts} value={candidate.path} disabled={busy||running}/> {candidate.title || candidate.path} <small>{candidate.path}</small></label>
       {/each}
     {:else}<p class="muted">暂无可选择的新文章。</p>{/if}
   {:else}<p>全站构建包含本机当前所有公开内容和站点改动。上传前仍需核对冻结产物的差异。</p>{/if}
   <div class="buttons">
     <button disabled={busy||running} onclick={()=>action(loadReleaseOptions)}>刷新范围</button>
     <button class="primary" disabled={busy||running||(releaseScope==='new-posts'&&!selectedPosts.length)} onclick={()=>action(()=>task('prepare',{scope:releaseScope,paths:selectedPosts}))}>检查并冻结构建 →</button>
   </div>
 </section><div class="editor-grid"><section class="panel item-list"><h3>发布记录</h3>{#each overview.releases as r}<button onclick={()=>inspectRelease(r.id)}><b>{status(r.status)} · {r.created.slice(0,16).replace('T',' ')}</b><small>{r.changed} 个变化文件 · {fmt(r.uploadBytes)}</small></button>{:else}<p class="empty">尚无管理台发布记录</p>{/each}</section><section class="panel">{#if release}<h3>{status(release.status)}</h3><dl><dt>目标</dt><dd>{release.target}</dd><dt>构建范围</dt><dd>{release.scope?.mode==='new-posts'?release.scope.selected.join('、'):'全站'}</dd><dt>构建摘要</dt><dd><code>{release.archiveHash}</code></dd><dt>压缩上传量</dt><dd>{fmt(release.uploadBytes)}</dd><dt>保留线上旧资源</dt><dd>{release.retained?.length??0} 个</dd></dl><div class="buttons">{#if release.status==='verified'&&release.scope}<button class="primary" disabled={busy||running} onclick={publish}>确认差异并发布</button><button disabled={busy} onclick={()=>action(async()=>{const v=await api('release/fresh?id='+release.id);notice=v.fresh?'当前内容与已验证构建一致。':'项目内容已改变，请重新检查构建。';})}>检查是否仍有效</button>{/if}{#if release.status==='live'}<button disabled={busy||running} onclick={()=>rollback(release.id)}>回滚此发布</button>{/if}{#if ['needs-recovery','uploading','switching','rolling-back'].includes(release.status)}<button disabled={busy||running} onclick={()=>action(()=>task('recover',{id:release.id}))}>检查并恢复中断发布</button>{/if}<button onclick={()=>inspectRelease(release.id)}>刷新记录</button></div><details open><summary>本次变化文件（包含全部页面与资源）</summary><ul class="file-list">{#each Object.entries(release.files) as [name,f]}<li><code>{name}</code><span>{fmt(f.bytes)}</span></li>{/each}</ul></details>{:else}<div class="empty large">选择一份发布，查看实际上传差异。</div>{/if}</section></div>
 {:else if page==='git'}
 {#if git}<section class="panel"><div class="section-head"><div><h3>{git.branch}</h3><p class="muted">{git.remote}</p></div><button disabled={busy||running} onclick={push}>同步已提交内容到 GitHub ↗</button></div><p>GitHub 同步与服务器上线各自独立。只提交你明确选择的文件。</p><label>提交说明<input bind:value={message}/></label><div class="git-grid"><div>{#each git.files as f}<div class="git-row"><input type="checkbox" aria-label={`选择 ${f.path}`} bind:group={selectedFiles} value={f.path}/><button onclick={()=>action(async()=>diff=(await api('git/diff?path='+encode(f.path))).text)}><code>{f.status} {f.path}</code></button></div>{:else}<p class="empty">工作区干净</p>{/each}<button class="primary" disabled={!selectedFiles.length||busy||running} onclick={commit}>提交所选 {selectedFiles.length} 个文件</button></div><pre class="diff">{diff||'点击文件查看差异'}</pre></div></section>{/if}
 {:else if page==='maintenance'}
 <div class="tool-grid">{#each overview.tools.filter(t=>!['git','push','publish','rollback','prepare','recover','cleanup'].includes(t.id)) as t}<section class="panel"><div class="section-head"><h3>{t.name}</h3><span class="pill">{t.kind==='advanced'?'命令行':'已接入'}</span></div><p>{t.description}</p><button disabled={t.kind==='advanced'||busy||running} onclick={()=>action(()=>task(t.id))}>{t.kind==='advanced'?'请参阅项目操作说明':'运行工具 →'}</button></section>{/each}</div><section class="panel"><h3>可重建的本机中间产物</h3><p>只列出本管理台的发布材料。已上线和需恢复的材料不会自动删除。</p>{#each temporary as t}<div class="section-head"><div><code>{t.path}</code><small>{status(t.status)} · {fmt(t.bytes)}</small></div><button class="danger" disabled={!t.canRemove||busy||running} onclick={async()=>{if(await confirm('清理这份构建材料？','只删除所选的可重建管理台中间产物。',t.path))await action(()=>task('cleanup',{id:t.id}));}}>清理</button></div>{:else}<p class="empty">没有可清理的发布材料</p>{/each}</section>
 {/if}
 {#if tasks.length}<section class="panel task-panel"><div class="section-head"><h3>任务中心</h3><span class="pill">{running?'正在处理':'最近记录'}</span></div>{#each tasks.slice(-5).reverse() as t}<details open={t.status==='running'||logTask===t.id}><summary><span>{overview.tools.find(x=>x.id===t.type)?.name||t.type} · {status(t.status)}</span><small>{t.step} · {Math.max(0,Math.round((new Date(t.ended||Date.now())-new Date(t.started))/1000))} 秒</small></summary>{#if t.progress}<progress value={t.progress.done} max={t.progress.total}></progress><p>{fmt(t.progress.done)} / {fmt(t.progress.total)}</p>{/if}{#if t.error}<div class="alert error">{t.error}</div>{/if}<pre class="log">{t.logs?.join('\n')||'等待工具输出…'}</pre>{#if t.status==='running'&&t.cancelable}<button onclick={()=>action(()=>api('tasks/cancel',{id:t.id}))}>取消当前任务</button>{/if}{#if t.status==='running'&&!t.cancelable}<p class="muted">正在执行不能中断的步骤，请等待完成。</p>{/if}</details>{/each}</section>{/if}
 <footer>Alter Ego Site Studio <span>本机保存 → 验证构建 → 服务器上线</span></footer>
 </div></main>
</div>
{#if dialog}<div class="modal-backdrop"><section role="dialog" aria-modal="true" aria-label={dialog.title} class="modal" tabindex="-1"><div class="eyebrow">PLEASE REVIEW</div><h2>{dialog.title}</h2><p>{dialog.text}</p>{#if dialog.detail}<pre>{dialog.detail}</pre>{/if}<div class="buttons"><button autofocus onclick={()=>answer(false)}>{dialog.info?'关闭，保留表单':'取消'}</button>{#if !dialog.info}<button class="primary" onclick={()=>answer(true)}>确认并继续</button>{/if}</div></section></div>{/if}
