import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer } from '../server/http.mjs';

test('mutation failures return JSON and the management server stays available', async () => {
  const studio = await startServer({persist: false});
  try {
    const post = (route, payload, origin = studio.url) => fetch(studio.url + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Origin: origin, 'X-Studio-Token': studio.token},
      body: JSON.stringify(payload),
    });
    const rejectedOrigin = await post('/api/tasks', {type: 'unknown-tool'}, 'http://localhost:3000');
    assert.equal(rejectedOrigin.status, 403);
    await rejectedOrigin.json();
    const rejectedTask = await post('/api/tasks', {type: 'unknown-tool'});
    assert.equal(rejectedTask.status, 400);
    assert.match((await rejectedTask.json()).error, /工具未接通/);
    const rejectedWrite = await post('/api/config', {id: 'unknown-config'});
    assert.equal(rejectedWrite.status, 400);
    assert.match((await rejectedWrite.json()).error, /未知配置/);
    const health = await fetch(studio.url + '/health');
    assert.equal((await health.json()).app, 'alter-ego-studio');
  } finally {
    await studio.close();
  }
});
