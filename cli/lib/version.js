import { readFileSync } from 'node:fs';

export const VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

// True when a is newer than b, comparing major.minor.patch. Unknown versions are never newer or older.
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => String(v).match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number));
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
