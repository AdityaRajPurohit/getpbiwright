import { findWorkspace, newProject } from '../lib/workspace.js';

export default function run(args, ctx) {
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  try {
    ctx.out(newProject(root, args.join(' ')) + '\n');
    return 0;
  } catch (e) {
    ctx.err(e.message + '\n');
    return 1;
  }
}
