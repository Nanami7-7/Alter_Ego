import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inventoriesMatch, scopeOptions, selectScope} from '../server/scope.mjs';

const baseline = {nonPosts: 'site-config', published: {'existing.md': 'unchanged'}};
const inputs = {
  nonPosts: 'site-config',
  published: {'existing.md': 'unchanged', 'nested/新文章.md': 'a', 'later.md': 'b'},
  posts: [{path:'existing.md'}, {path:'nested/新文章.md'}, {path:'later.md'}, {path:'draft.md', draft:true}],
};

test('partial scope excludes unselected articles before the build', () => {
  const result = selectScope({scope:'new-posts', paths:['nested/新文章.md']}, inputs, baseline);
  assert.deepEqual(result.excluded, ['later.md']);
  assert.deepEqual(result.published, {'existing.md':'unchanged', 'nested/新文章.md':'a'});
  assert.deepEqual(scopeOptions(inputs, baseline).candidates.map(item => item.path), ['nested/新文章.md','later.md']);
});

test('partial scope fails closed without a baseline or with unrelated edits', () => {
  const request = {scope:'new-posts', paths:['nested/新文章.md']};
  assert.throws(() => selectScope(request, inputs), {status:409});
  assert.throws(() => selectScope(request, {...inputs, nonPosts:'changed'}, baseline), {status:409});
  assert.throws(() => selectScope(request, {...inputs, published:{...inputs.published,'existing.md':'changed'}}, baseline), {status:409});
  assert.throws(() => selectScope({...request, paths:['draft.md']}, inputs, baseline), {status:409});
  assert.throws(() => selectScope({...request, paths:42}, inputs, baseline), {status:409});
});

test('partial scope rejects a changed server inventory', () => {
  const item = {bytes:3, sha256:'abc'};
  assert.equal(inventoriesMatch({'b':item,'a':item}, {'a':item,'b':item}), true);
  assert.equal(inventoriesMatch({'a':item},{'a':item,'b':item}), false);
  assert.equal(inventoriesMatch({'a':item},{'a':{...item,sha256:'def'}}), false);
});

test('the frozen upload archive contains only manifest entries, including Chinese paths', async t=>{
  const fs=await import('node:fs/promises');
  const path=await import('node:path');
  const os=await import('node:os');
  const {packReleaseFiles}=await import('../server/release.mjs');
  const {capture}=await import('../server/process.mjs');
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'studio-pack-'));
  t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const frozen=path.join(folder,'frozen');
  await fs.mkdir(frozen);
  const selected='选中文章.html';
  await fs.writeFile(path.join(frozen,selected),'included');
  await fs.writeFile(path.join(frozen,'unselected.html'),'excluded');
  await packReleaseFiles(folder,{[selected]:{}});
  const inspect='import json,sys,tarfile; print(json.dumps(tarfile.open(sys.argv[1]).getnames()))';
  const result=await capture('python',['-c',inspect,path.join(folder,'upload.tar.gz')]);
  assert.deepEqual(JSON.parse(result.toString()),[selected]);
});
