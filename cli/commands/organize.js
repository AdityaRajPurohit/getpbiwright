import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { findWorkspace } from '../lib/workspace.js';
import { planOrganize, applyOrganize, undoOrganize } from '../lib/organize.js';

const exec = (args) => execFileSync(args[0], args.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const prompt = (question) => new Promise((resolve) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.question(question, (answer) => { rl.close(); resolve(answer); });
});

export default async function run(args, ctx) {
  const root = findWorkspace(ctx.cwd);
  const undoAt = args.indexOf('--undo');
  if (undoAt >= 0) {
    if (!root || !args[undoAt + 1]) { ctx.out('Not in a workspace or journal missing.\n'); return 0; }
    const { kept, copied } = undoOrganize(root, args[undoAt + 1], { exec });
    ctx.out('Undo complete.\n');
    if (kept.length) ctx.out(`Kept, because you changed them after organize (check the folder paths inside):\n${kept.map((p) => `  ${p}\n`).join('')}`);
    if (copied.length) ctx.out(`Restored to the old text; the text they had until now is saved in:\n${copied.map((p) => `  ${p}\n`).join('')}`);
    return 0;
  }
  if (!root) { ctx.out('Not in a workspace.\n'); return 0; }
  const plan = planOrganize(root, { exec });
  if (args.includes('--json')) { ctx.out(JSON.stringify(plan, null, 2) + '\n'); return 0; }
  ctx.out(`Moves (${plan.moves.length})\n`);
  plan.moves.forEach((x) => ctx.out(`  ${x.from} -> ${x.to}\n`));
  ctx.out(`Link rewrites (${plan.rewrites.length} files, ${plan.rewrites.reduce((n, x) => n + x.count, 0)} changes)\n`);
  plan.rewrites.forEach((x) => ctx.out(`  ${x.path}: ${x.count}\n`));
  const bindings = plan.bindings ?? [];
  ctx.out(`Report bindings (${bindings.length})\n`);
  bindings.forEach((x) => ctx.out(`  ${x.path}: byPath ${x.from} -> ${x.to}\n`));
  for (const [name, list] of [['Manual checks', plan.manual], ['Skipped', plan.skipped], ['Warnings', plan.warnings]]) {
    ctx.out(`${name} (${list.length})\n`); list.forEach((x) => ctx.out(`  ${typeof x === 'string' ? x : JSON.stringify(x)}\n`));
  }
  ctx.err('Close Power BI Desktop before applying.\n');
  let dirty = false; try { dirty = !!exec(['git', '-C', root, 'status', '--porcelain']).trim(); } catch {}
  if (dirty) ctx.err('Warning: git working tree is dirty.\n');
  let yes = args.includes('--yes');
  if ((ctx.isTTY ?? process.stdin.isTTY) && !yes) yes = /^y(es)?$/i.test(String(await (ctx.prompt ?? prompt)(`Apply ${plan.moves.length + plan.rewrites.length + bindings.length} changes? [y/N] `)).trim());
  if (!yes || !plan.moves.length && !plan.rewrites.length && !bindings.length) return 0;
  let journal;
  try { journal = applyOrganize(root, plan, { exec }); } catch (e) {
    ctx.err(`Stopped: ${e.message}\n`);
    if (e.journal) ctx.err('Close any program that has these folders open (an editor, Explorer, Power BI Desktop), undo, then run pbi organize again.\n');
    return 1;
  }
  ctx.out(`Applied. Journal: ${journal}\n`); return 0;
}
