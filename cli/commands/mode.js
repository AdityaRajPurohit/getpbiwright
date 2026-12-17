import { findWorkspace } from '../lib/workspace.js';
import { LEVELS, getLevel, setLevel } from '../lib/state.js';

export default function run(args, ctx) {
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  if (args.length === 0) { ctx.out(getLevel(root) + '\n'); return 0; }
  if (args.length > 1 || !LEVELS.includes(args[0])) { ctx.err(`usage: pbi mode [${LEVELS.join('|')}]\n`); return 2; }
  setLevel(root, args[0]);
  ctx.out(`level: ${args[0]}\n`);
  return 0;
}
