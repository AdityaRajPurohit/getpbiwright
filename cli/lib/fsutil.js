import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, rmSync, openSync, closeSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function readText(p) {
  if (!existsSync(p)) return '';
  return readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
}

export function readJson(p) {
  const t = readText(p);
  return t === '' ? null : JSON.parse(t);
}

export function writeText(p, s) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, s.replace(/\r\n/g, '\n'), 'utf8');
}

export function writeJson(p, obj) {
  writeText(p, JSON.stringify(obj, null, 2) + '\n');
}

// Temp file + rename, so a reader never sees half a file. Windows: another process may hold the target for a
// moment, so the rename is retried before a plain write.
export function writeAtomic(p, s) {
  const tmp = `${p}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeText(tmp, s);
    for (let i = 0; ; i++) {
      try { renameSync(tmp, p); return; } catch (e) {
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 4) throw e;
        sleep(5 + Math.floor(Math.random() * 15));
      }
    }
  } catch {
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    writeText(p, s);
  }
}

// One holder per lock file across processes, reentrant within this one. A lock older than 10 s is from a crash.
const held = new Map();
export function withFileLock(lock, fn) {
  if (held.get(lock)) { held.set(lock, held.get(lock) + 1); try { return fn(); } finally { held.set(lock, held.get(lock) - 1); } }
  mkdirSync(dirname(lock), { recursive: true });
  const deadline = Date.now() + 15000;
  for (;;) {
    try { closeSync(openSync(lock, 'wx')); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 10000) rmSync(lock, { force: true }); } catch { /* gone already */ }
      if (Date.now() > deadline) throw new Error(`locked: if no other pbi is running, delete ${lock}`);
      sleep(5 + Math.floor(Math.random() * 20));
    }
  }
  held.set(lock, 1);
  try { return fn(); } finally { held.delete(lock); rmSync(lock, { force: true }); }
}
