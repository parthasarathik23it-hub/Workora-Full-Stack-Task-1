// store.js: JSON-backed persistence with atomic writes and serialized in-process mutations.
// Keeps synchronous all()/save() for compatibility alongside async read()/update() for routes.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function parseList(raw, file) {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Store file ${file} must contain a JSON array.`);
  }
  return parsed;
}

function createStore(file, seed = []) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(seed, null, 2));
  }

  let writeQueue = Promise.resolve();

  async function readAsync() {
    const raw = await fsp.readFile(file, 'utf8');
    return parseList(raw, file);
  }

  async function writeAsync(items) {
    const dir = path.dirname(file);
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      await fsp.writeFile(tmp, JSON.stringify(items, null, 2));
      await fsp.rename(tmp, file);
    } catch (err) {
      await fsp.unlink(tmp).catch(() => {});
      throw err;
    }
  }

  return {
    all() {
      return parseList(fs.readFileSync(file, 'utf8'), file);
    },

    save(items) {
      const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(items, null, 2));
        fs.renameSync(tmp, file);
      } catch (err) {
        try {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
        } catch {
          // Ignore cleanup errors after a failed write.
        }
        throw err;
      }
    },

    read() {
      // Wait for any pending write so reads never observe a partial state transition.
      return writeQueue.then(() => readAsync());
    },

    update(mutator) {
      const run = writeQueue.then(async () => {
        const current = await readAsync();
        const result = await mutator(current);
        if (result && result.changed) {
          await writeAsync(result.items);
        }
        return result;
      });
      // Keep the queue alive even if one mutation rejects.
      writeQueue = run.catch(() => {});
      return run;
    },
  };
}

module.exports = { createStore };
