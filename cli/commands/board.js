import { findWorkspace } from '../lib/workspace.js';
import { recordSession, writeBoards } from '../lib/board.js';

const USAGE = `usage: pbi board [--client] [--open]   write .getpbiwright/board.html and the global board
       pbi board record '<json row>'     add or update this session's ledger row, then rewrite the boards
  --client  write .getpbiwright/board-client.html without sessions, cost or tokens (a page you can show this client)
`;

export default async function run(args, ctx) {
  const root = findWorkspace(ctx.cwd);
  if (args[0] === 'record') {
    if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
    let row;
    try { row = JSON.parse(args[1] ?? ''); } catch { ctx.err(USAGE); return 2; }
    recordSession(root, row);
    writeBoards(root);
    return 0;
  }
  const bad = args.find((a) => !['--client', '--open'].includes(a));
  if (bad) { ctx.err(`unknown argument: ${bad}\n${USAGE}`); return 2; }
  const r = writeBoards(root, { client: args.includes('--client') });
  if (r.workspace) ctx.out(`wrote ${r.workspace}\n`);
  ctx.out(`wrote ${r.global}\n`);
  if (args.includes('--open')) {
    const { spawn } = await import('node:child_process');
    const file = r.workspace ?? r.global;
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', file]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [file]];
    spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref();
  }
  return 0;
}
