import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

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
