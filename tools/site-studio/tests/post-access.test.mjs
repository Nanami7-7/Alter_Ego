import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {getPostAccess,setPostAccess} from '../server/post-access.mjs';
import {parsePost,savePost,getPost} from '../server/content.mjs';

test('article password lifecycle preserves body, metadata, environment and rejects stale revisions',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'alterego-post-access-'));
 try{
  await mkdir(path.join(root,'src/content/posts'),{recursive:true});
  const file=path.join(root,'src/content/posts/note.md');
  await writeFile(file,'---\ntitle: Test\npublished: 2026-12-30\ncustom: keep\n---\n## A private heading\n\nA paragraph.\n');
  await writeFile(path.join(root,'.env.local'),'EXISTING_VALUE=keep\n');
  let access=await getPostAccess('note.md',root);assert.equal(access.enabled,false);
  const original=access.revision;
  let next=await setPostAccess({path:'note.md',revision:original,enabled:true,password:' 中文 secret ${SHELL} $X ',hint:'A public hint'},root);
  assert(next.enabled);assert(!JSON.stringify(next).includes('secret'));
  let source=await readFile(file,'utf8'),doc=parsePost(source),env=await readFile(path.join(root,'.env.local'),'utf8');
  const first=doc.metadata.passwordEnv;
  assert.match(first,/^ARTICLE_PASSWORD_[A-F0-9]{24}_B64$/);assert(!source.includes('secret'));
  const encoded=env.split('\n').find(x=>x.startsWith(first+'=')).slice(first.length+1);
  assert.equal(Buffer.from(encoded,'base64').toString(),' 中文 secret ${SHELL} $X ');assert(env.startsWith('EXISTING_VALUE=keep\n'));assert.equal(doc.metadata.custom,'keep');
  await assert.rejects(setPostAccess({path:'note.md',revision:original,enabled:false,hint:''},root),e=>e.status===409);
  const before=await getPost('note.md',root);
  await savePost({path:'note.md',revision:before.revision,metadata:{title:'Updated'},body:before.body},root);
  assert.equal(parsePost(await readFile(file,'utf8')).metadata.passwordEnv,first);
  access=await getPostAccess('note.md',root);
  next=await setPostAccess({path:'note.md',revision:access.revision,enabled:true,password:'replacement password',hint:''},root);
  env=await readFile(path.join(root,'.env.local'),'utf8');assert(!env.includes(first));assert.equal(env.match(/ARTICLE_PASSWORD_/g).length,1);
  await setPostAccess({path:'note.md',revision:next.revision,enabled:false,hint:''},root);
  doc=parsePost(await readFile(file,'utf8'));assert(!doc.metadata.passwordEnv&&!doc.metadata.password);assert.equal(doc.body,'## A private heading\n\nA paragraph.\n');assert.equal(await readFile(path.join(root,'.env.local'),'utf8'),'EXISTING_VALUE=keep\n');
  await assert.rejects(getPostAccess('../outside.md',root));
  const now=await getPostAccess('note.md',root);await assert.rejects(setPostAccess({path:'note.md',revision:now.revision,enabled:true,password:'short',hint:''},root));
 }finally{await rm(root,{recursive:true,force:true});}
});
