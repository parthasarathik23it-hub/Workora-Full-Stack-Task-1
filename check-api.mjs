// check-api.mjs: tests your API from the outside, the way a browser or a reviewer would.
//
//   node check-api.mjs                                   checks http://localhost:3000
//   node check-api.mjs https://your-app.onrender.com      checks your live app
//
// It needs Node.js 20 or newer and no packages. Each line says PASS or FAIL, and a FAIL says what
// came back instead. It sends real requests, so it adds test data (and removes it where your API
// lets it). You do not need to change this file.

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');
const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`  PASS  ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function needs(value, what) {
  if (value === undefined || value === null) throw new Error(`skipped: ${what} did not work, so this cannot be tested yet`);
  return value;
}

// Send one request. body: an object (sent as JSON), a string (sent as it is) or undefined.
async function call(method, path, body, headers = {}) {
  const options = { method, headers: { ...headers }, redirect: 'manual', signal: AbortSignal.timeout(20000) };
  if (body !== undefined) {
    options.headers['Content-Type'] = options.headers['Content-Type'] || 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(BASE + path, options);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, json, text, headers: res.headers };
}

function said(r) {
  const body = r.text.length > 160 ? `${r.text.slice(0, 160)}...` : r.text;
  return `answered ${r.status}${body ? `: ${body}` : ''}`;
}

async function reachable() {
  try {
    await fetch(`${BASE}/`, { signal: AbortSignal.timeout(90000) });
    return true;
  } catch {
    console.log(`Could not reach ${BASE}`);
    console.log('Start your server first (npm run dev in the starter folder), then run this again.');
    console.log('For a live app, check the address. A sleeping free server can take a minute to wake up.');
    return false;
  }
}

// ---------------------------------------------------------------- the checks for this task
async function run() {
  let note;

  await check('The home page loads', async () => {
    const r = await call('GET', '/');
    expect(r.status === 200, `GET / ${said(r)}`);
    expect(/<html/i.test(r.text), 'GET / did not send an HTML page');
  });

  await check('GET /api/notes answers 200 with a JSON list', async () => {
    const r = await call('GET', '/api/notes');
    expect(r.status === 200, `GET /api/notes ${said(r)}`);
    expect(Array.isArray(r.json), 'the answer is not a JSON array (a list in square brackets)');
  });

  await check('POST /api/notes saves a note and answers 201 with it', async () => {
    const r = await call('POST', '/api/notes', { text: '  Checker note: water the plants  ' });
    expect(r.status === 201, `POST /api/notes ${said(r)}`);
    expect(r.json && ['string', 'number'].includes(typeof r.json.id), 'the new note has no id');
    expect(r.json.text === 'Checker note: water the plants',
      `text should come back trimmed, got ${JSON.stringify(r.json.text)}`);
    expect(!Number.isNaN(Date.parse(r.json.createdAt)), 'createdAt is missing or is not a date');
    note = r.json;
  });

  await check('The new note is first in the list (newest first)', async () => {
    needs(note, 'saving a note');
    const r = await call('GET', '/api/notes');
    expect(Array.isArray(r.json) && r.json.length > 0, 'the list is empty');
    expect(String(r.json[0].id) === String(note.id), 'the newest note is not at the top of the list');
  });

  await check('An empty note is refused with 400 and an error message', async () => {
    const r = await call('POST', '/api/notes', { text: '    ' });
    expect(r.status === 400, `a note of only spaces ${said(r)}`);
    expect(r.json && typeof r.json.error === 'string', 'the answer has no { "error": "..." } message');
  });

  await check('A note longer than 500 characters is refused with 400', async () => {
    const r = await call('POST', '/api/notes', { text: 'x'.repeat(501) });
    expect(r.status === 400, `a 501-character note ${said(r)}`);
  });

  await check('A request body that is not valid JSON is refused with 400', async () => {
    const r = await call('POST', '/api/notes', '{"text": oops}');
    expect(r.status === 400, `broken JSON ${said(r)}`);
  });

  await check('DELETE /api/notes/:id removes the note (204)', async () => {
    needs(note, 'saving a note');
    const r = await call('DELETE', `/api/notes/${encodeURIComponent(note.id)}`);
    expect(r.status === 204 || r.status === 200, `DELETE ${said(r)}`);
  });

  await check('The deleted note is gone from the list', async () => {
    needs(note, 'saving a note');
    const r = await call('GET', '/api/notes');
    expect(Array.isArray(r.json), 'GET /api/notes did not send a list');
    expect(!r.json.some((n) => String(n.id) === String(note.id)), 'the note is still in the list');
  });

  await check('Deleting a note that does not exist answers 404', async () => {
    const r = await call('DELETE', '/api/notes/no-such-note-123');
    expect(r.status === 404, `DELETE of an unknown id ${said(r)}`);
  });

  await check('An unknown API address answers 404 with JSON', async () => {
    const r = await call('GET', '/api/this-does-not-exist');
    expect(r.status === 404, `GET /api/this-does-not-exist ${said(r)}`);
    expect(r.json !== undefined, 'the 404 answer is not JSON');
  });
}

// ---------------------------------------------------------------- run them
if (await reachable()) {
  console.log(`Checking ${BASE}\n`);
  await run();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed} of ${results.length} checks passed.`);
  if (passed === results.length) {
    console.log('Your API does everything the checker tests. Now work through the test plan in the guide.');
  }
  process.exitCode = passed === results.length ? 0 : 1;
} else {
  process.exitCode = 2;
}
