import { basename } from 'node:path';
import { initWorkspace } from '../lib/workspace.js';

export default function run(args, ctx) {
  const i = args.indexOf('--name');
  const name = (i >= 0 && args[i + 1]) || basename(ctx.cwd);
  const { created, skipped } = initWorkspace(ctx.cwd, { name });
  for (const p of created) ctx.out(`created ${p}\n`);
  for (const p of skipped) ctx.out(`skipped ${p}\n`);
  return 0;
}
