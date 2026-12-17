// Quick Notes: Express server with a validated JSON API for notes.
// Start with "npm run dev" (watches files) or "npm start" in production.

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { createStore } = require('./store');

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const MAX_LENGTH = 500;
const DEFAULT_DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'notes.json');

function validateNoteBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object with a "text" field.' };
  }
  if (body.text === undefined || body.text === null) {
    return { error: 'Write something first.' };
  }
  if (typeof body.text !== 'string') {
    return { error: 'Note text must be a string.' };
  }

  const text = body.text.replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { error: 'Write something first.' };
  }
  if (text.length > MAX_LENGTH) {
    return { error: `Notes cannot be longer than ${MAX_LENGTH} characters.` };
  }
  return { text };
}

function sortNewestFirst(list) {
  return [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  next();
}

function createApp(options = {}) {
  const dataFile = options.dataFile || DEFAULT_DATA_FILE;
  const notes = options.store || createStore(dataFile, []);
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/api/health', async (req, res) => {
    const list = await notes.read();
    res.json({
      status: 'ok',
      notesCount: list.length,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/api/notes', async (req, res) => {
    const list = await notes.read();
    res.json(sortNewestFirst(list));
  });

  app.post('/api/notes', async (req, res) => {
    const parsed = validateNoteBody(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const now = new Date().toISOString();
    const note = {
      id: crypto.randomUUID(),
      text: parsed.text,
      createdAt: now,
    };

    await notes.update((list) => ({
      changed: true,
      items: [note, ...list],
    }));

    res.status(201).json(note);
  });

  app.patch('/api/notes/:id', async (req, res) => {
    const parsed = validateNoteBody(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const result = await notes.update((list) => {
      const idx = list.findIndex((item) => String(item.id) === req.params.id);
      if (idx === -1) {
        return { changed: false, updated: null };
      }

      const updated = {
        ...list[idx],
        text: parsed.text,
        updatedAt: new Date().toISOString(),
      };
      const items = [...list];
      items[idx] = updated;
      return { changed: true, items, updated };
    });

    if (!result.updated) {
      return res.status(404).json({ error: 'That note could not be found.' });
    }

    res.json(result.updated);
  });

  app.delete('/api/notes/:id', async (req, res) => {
    const result = await notes.update((list) => {
      const items = list.filter((item) => String(item.id) !== req.params.id);
      return {
        changed: items.length !== list.length,
        items,
      };
    });

    if (!result.changed) {
      return res.status(404).json({ error: 'That note could not be found.' });
    }

    res.status(204).end();
  });

  // Return JSON 404 for unknown /api routes so clients never receive HTML by mistake.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'There is no API route at this address.' });
  });

  // Normalize Express body-parser and unexpected errors as consistent JSON responses.
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on the server.' : err.message,
    });
  });

  return app;
}

function startServer(port = DEFAULT_PORT, options = {}) {
  const app = createApp(options);
  const server = app.listen(port, () => {
    const address = server.address();
    const activePort = typeof address === 'object' && address ? address.port : port;
    console.log(`Quick Notes is running at http://localhost:${activePort}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer, validateNoteBody, MAX_LENGTH };
