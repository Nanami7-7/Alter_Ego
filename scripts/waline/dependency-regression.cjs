// Run only inside the isolated backend rehearsal network namespace.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { createRequire } = require("node:module");
const appRequire = createRequire(path.join(process.cwd(), "package.json"));
const serverRequire = createRequire(appRequire.resolve("@waline/vercel/package.json"));
const cloudRequire = createRequire(serverRequire.resolve("@cloudbase/node-sdk/package.json"));
const axios = cloudRequire("axios");
const akismetRequire = createRequire(serverRequire.resolve("akismet/package.json"));
const requestRequire = createRequire(akismetRequire.resolve("request/package.json"));
const FormData = requestRequire("form-data");
const qs = requestRequire("qs");
const checks = [];
async function main() {
 assert.equal(cloudRequire("axios/package.json").version, "0.36.0");
 assert.equal(requestRequire("form-data/package.json").version, "2.5.6");
 assert.equal(requestRequire("qs/package.json").version, "6.17.1");
 checks.push("pinned dependency versions");
 assert.deepEqual(qs.parse("label=中文&tag[]=a&tag[]=b"), {label:"中文",tag:["a","b"]});
 qs.parse("__proto__[polluted]=yes&constructor[prototype][polluted]=yes");
 assert.equal({}.polluted, undefined);
 checks.push("query parsing and prototype protection");
 const form = new FormData();
 form.append('field\r\nX-Injected: yes', 'safe', {filename:'name\r\nX-Injected: yes.txt'});
 assert(!form.getBuffer().toString().includes("\r\nX-Injected:"));
 assert.match(form.getBoundary(), /^[\w-]+$/);
 checks.push("multipart field and filename injection rejected");
 const tough = requestRequire("tough-cookie");
 assert.equal(requestRequire("tough-cookie/package.json").version, "4.1.4");
 const unusual = new tough.CookieJar(undefined, { rejectPublicSuffixes: false });
 unusual.setCookieSync("safe=value; Domain=__proto__; Path=/", "https://__proto__/");
 assert.equal(Object.getPrototypeOf(unusual.store.idx), null);
 assert.equal(unusual.getCookiesSync("https://__proto__/")[0].value, "value");
 assert.equal(Object.prototype.safe, undefined);
 const cookieRoundtrip = tough.CookieJar.deserializeSync(unusual.serializeSync());
 assert.equal(cookieRoundtrip.getCookiesSync("https://__proto__/")[0].value, "value");
 checks.push("Cookie jar special domains use a null-prototype store and serialize/restore correctly");
 const server = http.createServer((req,res)=>{
  if(req.url==="/cookie-redirect"){res.writeHead(302,{Location:"/ok","Set-Cookie":"rehearsal=allowed; Path=/; HttpOnly; SameSite=Lax"});res.end();return;}
  if(req.url==="/redirect"){res.writeHead(302,{Location:"/ok"});res.end();return;}
  let body="";req.on("data",x=>body+=x);req.on("end",()=>{
   res.setHeader("Content-Type","application/json");
   res.end(JSON.stringify({ok:true,method:req.method,body,cookie:req.headers.cookie||"",type:req.headers["content-type"]}));
  });
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try {
  const baseURL="http://127.0.0.1:"+server.address().port;
  const request = akismetRequire("request");
  const cookieJar = request.jar();
  const cookieResponse = await new Promise((resolve,reject) => request.get({ url: baseURL + "/cookie-redirect", jar: cookieJar, json: true, timeout: 2000, proxy: null }, (error,response,body) => error ? reject(error) : resolve({response,body})));
  assert.equal(cookieResponse.response.statusCode, 200);
  assert(cookieResponse.body.cookie.includes("rehearsal=allowed"));
  assert.equal(cookieJar.getCookies(baseURL).length, 1);
  checks.push("Request callback, redirect, Set-Cookie and subsequent cookie delivery remain compatible");
  const client=axios.create({baseURL,proxy:false,timeout:2000});
  client.interceptors.request.use(config=>({...config,headers:{...config.headers,"X-Rehearsal":"1"}}));
  assert.equal((await client.get("/ok")).data.ok,true);
  assert.equal((await client.get("/redirect")).data.ok,true);
  const posted=await client.post("/ok",{text:"中文"});
  assert.equal(JSON.parse(posted.data.body).text,"中文");
  checks.push("Axios instance, interceptor, GET, redirect and JSON POST");
  const upload=new FormData();upload.append("text","中文");
  const sent=await client.post("/ok",upload,{headers:upload.getHeaders()});
  assert(sent.data.type.startsWith("multipart/form-data;"));assert(sent.data.body.includes("中文"));
  checks.push("Axios multipart stream compatibility");
  const cancelled=axios.CancelToken.source();cancelled.cancel("test cancellation");
  await assert.rejects(()=>client.get("/ok",{cancelToken:cancelled.token}),error=>axios.isCancel(error));
  checks.push("Axios cancellation");
  // Import the consumer without calling the cloud service or using credentials.
  assert.equal(typeof serverRequire("@cloudbase/node-sdk").init,"function");
  checks.push("CloudBase consumer imports");
 } finally {await new Promise(resolve=>server.close(resolve));}
 console.log(JSON.stringify({ok:true,checks}));
}
main().catch(error=>{console.error(error.name+": "+error.message);process.exitCode=1;});
