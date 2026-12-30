<script>
 import { onMount } from 'svelte';
 export let path='';
 export let revision=null;
 export let disabled=false;
 export let onupdated=()=>{};
 let state=null, password='', hint='', pending=false, error='', notice='', opened=false;
 async function api(data) {
  const response=await fetch('/api/post/access'+(data?'':'?path='+encodeURIComponent(path)),{
   method:data?'POST':'GET',headers:{'x-studio-token':window.__STUDIO_TOKEN__,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,
  });
  const value=await response.json();if(!response.ok)throw new Error(value.error||'操作失败');return value;
 }
 onMount(async()=>{if(!revision)return;try{state=await api();hint=state.hint;}catch(e){error=e.message;}});
 async function update(enabled) {
  if(pending||disabled)return;
  pending=true;error='';notice='';
  try {
   state=await api({path,revision,enabled,password,hint});
   password='';opened=false;onupdated(state);
   notice=enabled?'访问密码已保存，发布后生效。':'已关闭密码访问，发布后公开正文。';
  }catch(e){error=e.message;}finally{pending=false;}
 }
</script>
<section class="article-access" aria-label="文章访问权限">
 <div class="access-heading"><strong>文章访问</strong><span>{!revision?'尚未保存':!state?'读取中…':state.enabled?'凭密码阅读':'公开阅读'}</span></div>
 {#if !revision}<p>先保存文章，再设置访问密码。</p>
 {:else}
  <p>标题、封面、标签和公开摘要仍会显示，读者输入密码后阅读正文。</p>
  <p>正文和附件如果已上传公开仓库或公开目录，那里仍可访问。</p>
  {#if opened}
   <form onsubmit={e=>{e.preventDefault();update(true);}}>
    <label>访问密码<input aria-label="文章访问密码" type="password" bind:value={password} minlength="12" maxlength="256" autocomplete="new-password" required disabled={pending||disabled} /></label>
    <small>至少 12 个字符。密码保存在本机配置，关闭标签页后读者默认需重新解锁。</small>
    <label>密码提示（公开，可不填）<input bind:value={hint} maxlength="200" disabled={pending||disabled}/></label>
    <div class="access-actions"><button type="submit" disabled={pending||disabled}>保存访问密码</button><button type="button" onclick={()=>{opened=false;password='';}} disabled={pending}>取消</button></div>
   </form>
  {:else}
   <div class="access-actions"><button type="button" onclick={()=>opened=true} disabled={pending||disabled||!state}>{state?.enabled?'修改访问密码':'开启密码访问'}</button>
   {#if state?.enabled}<button type="button" onclick={()=>{if(window.confirm('下次发布后正文将公开，确认关闭密码访问？'))update(false)}} disabled={pending||disabled}>关闭密码访问</button>{/if}</div>
  {/if}
 {/if}
 <p role="status" aria-live="polite">{pending?'正在保存…':notice}</p>
 {#if error}<p role="alert" class="access-error">{error}</p>{/if}
</section>
<style>
 .article-access{margin:1rem 0;padding:1rem;border:1px solid #8b8b8b40;border-radius:12px;color:inherit;font-size:14px;line-height:1.6}
 .access-heading{display:flex;align-items:center;justify-content:space-between;gap:1rem}.access-heading span{font-size:12px;opacity:.7}
 p{margin:.5rem 0}p:empty{display:none}label{display:block;margin:.75rem 0}.access-actions{display:flex;flex-wrap:wrap;gap:.5rem}
 input{box-sizing:border-box;display:block;width:100%;min-height:44px;padding:.5rem .7rem;border:1px solid #8b8b8b60;border-radius:8px;background:transparent;color:inherit;font:inherit}
 button{min-height:44px;padding:.5rem .8rem;border:1px solid #8b8b8b60;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
 button:disabled{opacity:.5;cursor:wait}button:focus-visible,input:focus-visible{outline:2px solid #448bda;outline-offset:2px}.access-error{color:#c84b4b}small{opacity:.8}
</style>
