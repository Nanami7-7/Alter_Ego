import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { importMedia, mediaList, mutateMedia } from '../server/content.mjs';
import { readPrivatePng } from '../../../src/utils/private-gallery.ts';

const png = await sharp({create:{width:640,height:360,channels:3,background:'#dda782'}}).png().toBuffer();

async function workspace(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-gallery-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return root;
}

test('public imports preserve originals and prevent overwrite and referenced deletion', async t=>{
  const root=await workspace(t);
  const name='插画 测试.png';
  const imported=await importMedia('gallery',name,png,root);
  const original=path.join(root,'public/gallery/illustrations',name);
  await assert.rejects(importMedia('gallery',name,png,root),{status:409});
  assert.deepEqual(await fs.readFile(original),png);
  const [item]=await mediaList('gallery',root);
  assert.deepEqual([item.width,item.height,item.previewStatus],[640,360,'pending']);
  await fs.mkdir(path.join(root,'src/config'),{recursive:true});
  await fs.writeFile(path.join(root,'src/config/galleryConfig.ts'),`export const cover = "/gallery/illustrations/${encodeURIComponent(name)}";`);
  await assert.rejects(mutateMedia({kind:'gallery',name,revision:imported.revision,action:'delete'},root),error=>error.status===409&&error.details.references.length===1);
  assert.deepEqual(await fs.readFile(original),png);
});

test('hidden import stores only ciphertext readable by the existing site helper',async t=>{
  const root=await workspace(t);
  const password='studio-fixture-only';
  const previous=process.env.GALLERY_PRIVATE_PASSWORD;
  delete process.env.GALLERY_PRIVATE_PASSWORD;
  try{
    await fs.writeFile(path.join(root,'.env.local'),`GALLERY_PRIVATE_PASSWORD=${password}\n`);
    await assert.rejects(importMedia('private','wrong.png',Buffer.from('not PNG'),root),{status:400});
    await importMedia('private','隐藏 测试.png',png,root);
    const [item]=await mediaList('private',root);
    assert.equal(item.name,'隐藏 测试.png.enc');
    assert.equal(item.url,null);
    const file=path.join(root,'private-gallery/private',item.name);
    const cipher=await fs.readFile(file);
    assert.equal(cipher.includes(png),false);
    assert.deepEqual(Buffer.from(readPrivatePng(file,password).split(',')[1],'base64'),png);
    assert.throws(()=>readPrivatePng(file,'wrong-password'));
    await assert.rejects(fs.stat(path.join(root,'public')),{code:'ENOENT'});
  }finally{
    if(previous!==undefined)process.env.GALLERY_PRIVATE_PASSWORD=previous;
  }
});
