const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStore } = require('../store');
const { createApp, MAX_LENGTH } = require('../server');

function makeTempFile(name = 'notes.json') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-notes-test-'));
  return {
    dir,
    file: path.join(dir, name),
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function startTestServer(dataFile) {
  const app = createApp({ dataFile });
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function api(baseUrl, method, urlPath, body) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, options);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, headers: res.headers, text, json };
}

test('store initializes seed file, serializes concurrent updates, and leaves no temp files', async (t) => {
  const tmp = makeTempFile();
  t.after(() => tmp.cleanup());

  const store = createStore(tmp.file, []);
  assert.deepEqual(store.all(), []);

  await Promise.all(
    Array.from({ length: 12 }, (_, idx) =>
      store.update((list) => ({
        changed: true,
        items: [...list, { id: String(idx), text: `Note ${idx}` }],
      }))
    )
  );

  const items = await store.read();
  assert.equal(items.length, 12);
  const files = fs.readdirSync(tmp.dir);
  assert.deepEqual(files, ['notes.json']);
});

test('store rejects non-array JSON payloads', (t) => {
  const tmp = makeTempFile();
  t.after(() => tmp.cleanup());

  fs.writeFileSync(tmp.file, JSON.stringify({ not: 'an array' }));
  const store = createStore(tmp.file, []);
  assert.throws(() => store.all(), /JSON array/);
});

test('API serves security headers, health, CRUD lifecycle, validation, and restart persistence', async (t) => {
  const tmp = makeTempFile();
  t.after(() => tmp.cleanup());

  let server = await startTestServer(tmp.file);
  t.after(async () => {
    if (server) await server.close();
  });

  // Home page & security headers
  const home = await api(server.baseUrl, 'GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.text, /<html/i);
  assert.equal(home.headers.get('x-powered-by'), null);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.ok(home.headers.get('content-security-policy'));

  // Health endpoint
  const health = await api(server.baseUrl, 'GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');
  assert.equal(health.json.notesCount, 0);

  // Validation errors (400 JSON)
  for (const invalid of [
    {},
    { text: '   ' },
    { text: 123 },
    ['array'],
    { text: 'x'.repeat(MAX_LENGTH + 1) },
    '{"text": broken}',
  ]) {
    const res = await api(server.baseUrl, 'POST', '/api/notes', invalid);
    assert.equal(res.status, 400);
    assert.equal(typeof res.json?.error, 'string');
  }

  // Exact boundary (500 chars after normalizing CRLF and trimming)
  const boundaryText = `  ${'a'.repeat(495)}\r\nbcd  `;
  const created = await api(server.baseUrl, 'POST', '/api/notes', { text: boundaryText });
  assert.equal(created.status, 201);
  assert.equal(created.json.text.length, 499);
  assert.ok(!created.json.text.includes('\r'));

  // Concurrent POST writes must all survive
  const parallelResponses = await Promise.all(
    ['Alpha', 'Beta', 'Gamma'].map((text) => api(server.baseUrl, 'POST', '/api/notes', { text }))
  );
  assert.ok(parallelResponses.every((r) => r.status === 201));

  // PATCH update + validation + 404
  const badPatch = await api(server.baseUrl, 'PATCH', `/api/notes/${created.json.id}`, { text: '   ' });
  assert.equal(badPatch.status, 400);

  const missingPatch = await api(server.baseUrl, 'PATCH', '/api/notes/does-not-exist', { text: 'Hi' });
  assert.equal(missingPatch.status, 404);

  const patched = await api(server.baseUrl, 'PATCH', `/api/notes/${created.json.id}`, {
    text: '  Updated boundary note  ',
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.text, 'Updated boundary note');
  assert.ok(patched.json.updatedAt);

  // Restart server against same data file -> notes persist
  await server.close();
  server = await startTestServer(tmp.file);

  const listRes = await api(server.baseUrl, 'GET', '/api/notes');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.json.length, 4);
  assert.ok(listRes.json.some((n) => n.id === created.json.id && n.text === 'Updated boundary note'));

  // DELETE + idempotent 404
  const del = await api(server.baseUrl, 'DELETE', `/api/notes/${created.json.id}`);
  assert.equal(del.status, 204);
  assert.equal(del.text, '');

  const delAgain = await api(server.baseUrl, 'DELETE', `/api/notes/${created.json.id}`);
  assert.equal(delAgain.status, 404);

  // Unknown API route returns JSON 404
  const unknown = await api(server.baseUrl, 'GET', '/api/unknown-route');
  assert.equal(unknown.status, 404);
  assert.equal(typeof unknown.json?.error, 'string');
});
