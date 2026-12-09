import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const origin = new URL(process.env.PERF_ORIGIN || "http://127.0.0.1:4393").origin;
if (new URL(origin).hostname !== "127.0.0.1") throw new Error("Use loopback preview only");
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const output = resolve(process.env.PERF_INTERACTIONS_OUTPUT || ".artifacts/performance/interactions");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE, args: ["--no-proxy-server"] });
let debug;
const report = { measuredAt: new Date().toISOString(), origin, checks: [], errors: [] };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function check(name, detail) { report.checks.push({ name, detail }); console.log(name, JSON.stringify(detail)); }
async function fixture(mobile = false) {
 const context = await browser.newContext({ viewport: mobile ? {width:390,height:844} : {width:1365,height:900}, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block" });
 const state = { analyticsFailure: false, analyticsDelay: 0, serverFailure: false, moduleFailure: false, originalFailure: false, originalDelay: 0, stats: [], servers: [], originals: [], aborted: [], pageerrors: [] };
 await context.addInitScript(() => {
  window.__blobAudit = { created: [], revoked: [] };
  const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = object => { const url=create(object); window.__blobAudit.created.push(url); return url; };
  URL.revokeObjectURL = url => { window.__blobAudit.revoked.push(url); revoke(url); };
 });
 await context.route("**/*", async route => {
  const request=route.request(), url=new URL(request.url());
  const json = data => route.fulfill({ status:200, contentType:"application/json", body:JSON.stringify(data), headers:{"access-control-allow-origin":"*"} });
  if (request.method()==="OPTIONS") return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*"}});
  if (request.method()!=="GET") return route.abort("blockedbyclient");
  if (url.hostname==="cloud.umami.is") {
   if (!url.pathname.includes("/api/")) return route.fulfill({status:200,contentType:"application/javascript",body:""});
   state.stats.push({path:url.pathname+url.search,at:Date.now()});
   if (state.analyticsDelay) await sleep(state.analyticsDelay);
   if (state.analyticsFailure) return route.fulfill({status:503,body:"synthetic unavailable"});
   if (url.pathname.includes("/share/")) return json({websiteId:"synthetic-perf-site",token:"synthetic-test-token"});
   if (url.pathname.endsWith("/stats")) return json({pageviews:123,visitors:45,visits:60,bounces:3,totaltime:1200});
   if (url.pathname.endsWith("/pageviews")) return json({pageviews:[{x:"2026-12-08",y:10}],sessions:[{x:"2026-12-08",y:5}]});
   return json([{x:url.searchParams.get("type")==="device"?"desktop":"Chrome",y:10}]);
  }
  if (url.origin!==origin) return route.abort("blockedbyclient");
  if (url.pathname==="/api/server-status") {
   state.servers.push(Date.now());
   if (state.serverFailure) return route.fulfill({status:503,body:"synthetic unavailable"});
   return json({ok:true,timestamp:new Date().toISOString(),cpu:{usage:10},memory:{usage:20},disk:{usage:30},system:{name:"Synthetic Linux"}});
  }
  if (url.pathname.startsWith("/comments/")) return json({errno:0,data:{count:0,totalPages:0,pageSize:10,currentPage:1,data:[]}});
  if (/\/_astro\/slim\.[^/]+\.js$/.test(url.pathname) && state.moduleFailure) return route.abort("failed");
  if (url.pathname.startsWith("/gallery/illustrations/") && /\.(avif|png|jpe?g|webp)$/i.test(url.pathname)) {
   state.originals.push({path:url.pathname,at:Date.now()});
   if (state.originalDelay) await sleep(state.originalDelay);
   if (state.originalFailure) return route.fulfill({status:404,body:"synthetic missing image"});
  }
  return route.continue();
 });
 const page=await context.newPage();
 page.setDefaultTimeout(25000);
 page.on("pageerror", error => state.pageerrors.push(error.message));
 page.on("requestfailed", request => { if(request.url().includes("/gallery/illustrations/") || request.url().includes("cloud.umami.is")) state.aborted.push({url:request.url(),failure:request.failure()?.errorText}); });
 debug={context,page,state}; return debug;
}
async function navigate(page,path) {
 await page.waitForFunction(() => typeof window.swup?.navigate === "function");
 await page.evaluate(path => { void window.swup.navigate(path); },path);
 await page.waitForURL(`${origin}${path}`);
 await page.waitForTimeout(250);
}
async function visibility(page,hidden) {
 await page.evaluate(hidden => { Object.defineProperty(document,"hidden",{configurable:true,get:()=>hidden}); document.dispatchEvent(new Event("visibilitychange")); },hidden);
}
try {
 const f=await fixture();
 try {
  const {page,state}=f;
  state.analyticsFailure=true;
  await page.goto(`${origin}/about/`,{waitUntil:"domcontentloaded"});
  await navigate(page,"/analytics/");
  const retry=page.locator('[data-snapshot-retry]:visible').first();
  await retry.waitFor();
  assert((await retry.boundingBox()).height>=44);
  await page.screenshot({path:resolve(output,"analytics-offline.png"),fullPage:true});
  state.analyticsFailure=false;
  await retry.click();
  await page.locator('[data-snapshot-legend-index]').first().waitFor();
  assert.equal(await page.locator('[data-snapshot-retry]:visible').count(),0);
  await page.locator('[data-analytics-refresh]').click();
  await page.locator('[data-analytics-status][data-state="local"]').waitFor();
  check("analytics failure and retry",{retryHeight:44,status:"local"});
  const statsCount=()=>state.stats.filter(r=>{const url=new URL(r.path,origin);const start=Number(url.searchParams.get('startAt'));return url.pathname.endsWith('/stats')&&start>0&&Number(url.searchParams.get('endAt'))-start>20*86400000;}).length;
  const before=statsCount();
  await navigate(page,"/about/");
  await navigate(page,"/analytics/");
  await page.locator('[data-snapshot-legend-index]').first().waitFor();
  assert.equal(await page.locator('[data-snapshot-retry]:visible').count(),0);
  assert.equal(statsCount(),before);
  check("analytics Swup reentry uses payload cache",{statsRequests:before,additional:0});
  state.analyticsDelay=3500;
  const pending=state.stats.length;
  await visibility(page,true);
  await page.evaluate(()=>{for(const key of Object.keys(localStorage)) if(key.includes('analytics-snapshot')) localStorage.removeItem(key);});
  await visibility(page,false);
  await page.waitForFunction(() => window.__rainztAnalyticsSnapshotRuntime?.inFlight===true);
  await navigate(page,"/about/");
  await page.waitForTimeout(4000);
  assert.equal(await page.locator('[data-analytics-snapshot]').count(),0);
  check("analytics leave while pending",{started:state.stats.length-pending,failedRequests:state.aborted.length});
  state.analyticsDelay=0;
  state.serverFailure=true;
  await navigate(page,"/analytics/");
  const index=state.servers.length;
  await navigate(page,"/about/");
  await page.locator('[data-server-status][data-state="offline"]').waitFor();
  await page.waitForTimeout(10500);
  assert(state.servers.length>=index+2);
  const gap=state.servers[index+1]-state.servers[index];
  assert(gap>=9500 && gap<14000);
  await visibility(page,true);
  const hiddenCount=state.servers.length;
  await page.waitForTimeout(10500);
  assert.equal(state.servers.length,hiddenCount);
  state.serverFailure=false;
  await visibility(page,false);
  await page.locator('[data-server-status][data-state="online"]').waitFor();
  check("server backoff and visibility lifecycle",{firstFailureRetryMs:gap,hiddenRequests:0,resumed:"online",visibility:"synthetic event"});
  await navigate(page,"/analytics/");
  const left=state.servers.length;
  await page.waitForTimeout(5500);
  assert.equal(state.servers.length,left);
  await page.screenshot({path:resolve(output,"desktop-analytics.png"),fullPage:true});
  check("server stops after navigation",{additional:0});
  assert.deepEqual(state.pageerrors,[]);
 } catch (error) { console.error(JSON.stringify(await f.page.evaluate(()=>({url:location.href,statuses:[...document.querySelectorAll("[data-snapshot-status],[data-analytics-status]")].map(x=>({html:x.outerHTML})),roots:document.querySelectorAll("[data-analytics-snapshot]").length,swup:!!window.swup,runtime:window.__rainztAnalyticsSnapshotRuntime})))); await f.page.screenshot({path:resolve(output,"failure.png")}); throw error; } finally {await f.context.close();}
 const w=await fixture(true);
 try {
  w.state.moduleFailure=true;
  await w.page.goto(`${origin}/guestbook/#waline`,{waitUntil:"domcontentloaded"});
  const entry=w.page.locator('.waline-mobile-comment-entry');
  if(await entry.count()) await entry.click();
  await w.page.locator('[data-waline-root]').scrollIntoViewIfNeeded();
  const error=w.page.locator('[data-waline-load-error]');
  await error.waitFor();
  const reload=error.getByRole('button',{name:'重新加载页面'});
  assert((await reload.boundingBox()).height>=44);
  await w.page.screenshot({path:resolve(output,"mobile-comments-offline.png"),fullPage:true});
  w.state.moduleFailure=false;
  await Promise.all([w.page.waitForEvent('domcontentloaded'),reload.click()]);
  const editor=w.page.locator('[data-waline-root] .wl-editor');
  await editor.waitFor({state:'attached'});
  await w.page.locator('[data-waline-root]').scrollIntoViewIfNeeded();
  const reentry=w.page.locator('.waline-mobile-comment-entry');
  await reentry.waitFor({state:'visible'});
  await reentry.click();
  await editor.waitFor({state:'visible'});
  await editor.fill('本地恢复测试，不提交');
  assert.equal(await editor.inputValue(),'本地恢复测试，不提交');
  assert.equal(await w.page.locator('[data-waline-load-error]').count(),0);
  check("comment module failure and user recovery",{notice:true,reloadReady:true,posts:0});
 } finally {await w.context.close();}
 for (const mobile of [false,true]) {
  const g=await fixture(mobile);
  try {
   const {page,state}=g;
   state.originalFailure=true;
   await page.goto(`${origin}/gallery/illustrations/`,{waitUntil:"domcontentloaded"});
   const first=page.locator('[data-gallery-original]').first();
   await first.click();
   const status=page.locator('.gallery-image-status:visible');
   await status.getByText('原图加载失败').waitFor();
   state.originalFailure=false;
   await status.getByRole('button',{name:'重试',exact:true}).click();
   await page.waitForFunction(()=>[...document.querySelectorAll('img[data-gallery-full="true"]')].some(i=>i.complete&&i.naturalWidth>0));
   await page.screenshot({path:resolve(output,`${mobile?'mobile':'desktop'}-gallery.png`)});
   await page.keyboard.press('Escape');
   await page.locator('.fancybox__container').waitFor({state:'detached'});
   await page.evaluate(()=>{window.__blobAudit={created:[],revoked:[]};});
   state.originalDelay=2500;
   const failures=state.aborted.length;
   await first.click();
   await page.locator('.gallery-image-status:visible').waitFor();
   await page.keyboard.press('ArrowRight');
   await page.waitForTimeout(150);
   await page.keyboard.press('ArrowRight');
   await page.waitForTimeout(200);
   await page.keyboard.press('Escape');
   await page.locator('.fancybox__container').waitFor({state:'detached'});
   await page.waitForTimeout(3000);
   assert(state.aborted.length>failures);
   const blobs=await page.evaluate(()=>window.__blobAudit);
   assert(blobs.created.every(url=>blobs.revoked.includes(url)));
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
   assert.equal(overflow,false);
   assert.deepEqual(state.pageerrors,[]);
   check(`${mobile?'mobile':'desktop'} gallery retry, rapid next and close`,{abortedDownloads:state.aborted.length-failures,blobUrls:blobs.created.length,unreleased:0,overflow});
  } finally {await g.context.close();}
 }
 report.passed=true;
} catch(error) {report.passed=false;report.errors.push(error.stack); console.error(JSON.stringify(debug?.state));console.error(error.stack);process.exitCode=1;}
finally {await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');await browser.close();}
