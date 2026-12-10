import fs from 'node:fs/promises';
import path from 'node:path';
import {build} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {ROOT} from './server/core.mjs';
import {RUNTIME} from './server/tasks.mjs';
import {startServer} from './server/http.mjs';
await fs.mkdir(RUNTIME,{recursive:true});
let existing;
try {existing=JSON.parse(await fs.readFile(path.join(RUNTIME,'instance.json'),'utf8'));const r=await fetch(existing.url+'/health',{signal:AbortSignal.timeout(1500)});if(r.ok&&(await r.json()).root===ROOT){console.log('管理台已在运行：'+existing.url);process.exit(0);}}catch{}
console.log('正在准备 Alter Ego 管理台…');
await build({configFile:false,root:path.join(ROOT,'tools/site-studio/ui'),plugins:[svelte()],base:'/',logLevel:'warn',build:{outDir:path.join(RUNTIME,'ui'),emptyOutDir:true}});
await startServer();
