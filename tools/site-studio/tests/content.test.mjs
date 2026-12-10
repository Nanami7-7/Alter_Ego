import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { getPost, savePost } from '../server/content.mjs';

test('MDX saves preserve unknown metadata and reject an external edit', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-post-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const posts = path.join(root, 'src/content/posts');
  await fs.mkdir(posts, { recursive: true });
  const name = '样例.mdx';
  const file = path.join(posts, name);
  const body = 'import Widget from "./Widget.astro";\n\n<Widget />\n';
  await fs.writeFile(file, `---\n# retain this comment\ntitle: Original\npublished: 2026-12-10\ncustom:\n  order: 7\n---\n${body}`, 'utf8');
  const initial = await getPost(name, root);
  await savePost({path: name, revision: initial.revision, metadata: {description: '摘要'}, body}, root);
  const saved = await getPost(name, root);
  assert.equal(saved.body, body);
  assert.deepEqual(saved.metadata.custom, {order: 7});
  const savedText = await fs.readFile(file, 'utf8');
  assert.match(savedText, /# retain this comment/);
  const changed = savedText.replace('title: Original', 'title: External');
  await fs.writeFile(file, changed, 'utf8');
  await assert.rejects(savePost({path: name, revision: saved.revision, metadata: {title: 'Local'}, body}, root), error => {
    assert.equal(error.status, 409);
    assert.equal(error.details.kind, 'post-conflict');
    assert.equal(error.details.post.metadata.title, 'External');
    assert.equal(error.details.post.body, body);
    return true;
  });
  assert.equal(await fs.readFile(file, 'utf8'), changed);
});

test('new posts are always saved as drafts', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-draft-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'src/content/posts'), { recursive: true });
  const name = 'first.md';
  await savePost({path: name, revision: null, metadata: {title: 'First', draft: false}, body: '正文'}, root);
  assert.equal((await getPost(name, root)).metadata.draft, true);
});
