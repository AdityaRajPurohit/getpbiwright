import { findWorkspace } from '../lib/workspace.js';
import { openInBrowser } from '../lib/open.js';
import { recordSession, writeBoards } from '../lib/board.js';

export const USAGE = `usage: pbi board [--open] [--client] [--static] [--serve]
  (no flag)  write .getpbiwright/board.html and the global board
  --open     open the live board in the browser: add requirements, approve, link proof (runs on this machine only)
  --static   with --open: open the written file instead of the live board
  --client   write .getpbiwright/board-client.html without sessions, cost or tokens (a page you can show this client)
  --serve    run the live board in this terminal and print its address (Ctrl+C stops it)
  record '<json row>'   add or update this session's ledger row, then rewrite the boards
`;

export default async function run(args, ctx) {
  if (args[0] === 'record') {
    const root = findWorkspace(ctx.cwd);
    if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
    let row;
    try { row = JSON.parse(args[1] ?? ''); } catch { ctx.err(USAGE); return 2; }
    recordSession(root, row);
    writeBoards(root);
    return 0;
  }
  const rest = [...args];
  const at = rest.indexOf('--root');
  const from = at >= 0 ? rest.splice(at, 2)[1] : ctx.cwd;
  const bad = rest.find((a) => !['--client', '--open', '--static', '--serve'].includes(a));
  if (bad || !from) { ctx.err(`${bad ? `unknown argument: ${bad}` : '--root needs a folder'}\n${USAGE}`); return 2; }
  const root = findWorkspace(from);
  const open = ctx.open ?? openInBrowser;
  if (rest.includes('--serve')) {
    if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
    const { startBoardServer } = await import('../lib/board-server.js');
    const s = await startBoardServer(root);
    ctx.out(`board: ${s.url}\nThis address signs you in: do not share it. It stops after 30 idle minutes, or with Ctrl+C.\n`);
    process.once('SIGINT', s.stop);
    process.once('SIGTERM', s.stop);
    if (rest.includes('--open')) await open(s.url);
    await s.closed;
    return 0;
  }
  const client = rest.includes('--client');
  const r = writeBoards(root, { client });
  if (r.workspace) ctx.out(`wrote ${r.workspace}\n`);
  ctx.out(`wrote ${r.global}\n`);
  if (rest.includes('--open')) {
    let target = r.workspace ?? r.global;
    if (root && !client && !rest.includes('--static')) {
      const { ensureBoard } = await import('../lib/board-server.js');
      const url = await (ctx.ensureBoard ?? ensureBoard)(root);
      if (url) { target = url; ctx.out('opened the live board\n'); } else ctx.out('the live board could not start: opening the read-only file\n');
    }
    if (!await open(target)) ctx.out(`no browser found: open ${target} yourself\n`);
  }
  return 0;
}
