import { findWorkspace } from '../lib/workspace.js';
import { resolveProject } from '../lib/req.js';
import { usesOf } from '../lib/reports.js';

export const USAGE = `usage: pbi uses <object> [--project P] [--json]
  Finds the report pages and measures that use a measure or column, also through other measures.
  <object>: "Sales[Margin]", "'Dim Date'[Year]" or "[Margin]"
`;

export default function run(args, ctx) {
  const values = [];
  let project, json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true;
    else if (args[i] === '--project' && args[i + 1] !== undefined) project = args[++i];
    else if (args[i].startsWith('--')) { ctx.err(`unknown flag: ${args[i]}\n${USAGE}`); return 2; }
    else values.push(args[i]);
  }
  if (!values.length) { ctx.err(`which measure or column?\n${USAGE}`); return 2; }
  const root = findWorkspace(ctx.cwd);
  if (!root) { ctx.err('not in a getPbiWright workspace (run pbi init)\n'); return 1; }
  try {
    project = resolveProject(root, project);
    const object = values.join(' ');
    const result = usesOf(root, project, object);
    if (json) ctx.out(`${JSON.stringify({ ...result, object, project })}\n`);
    else {
      ctx.out(`${object} in ${project}\n`);
      if (!result.reports.length && !result.measures.length) ctx.out('No report page or measure uses it.\n');
      else {
        ctx.out(`Reports (${result.reports.length})\n`);
        for (const r of result.reports) ctx.out(`  ${r.report}: ${r.pages.length ? r.pages.join(', ') : 'not on a page (a bookmark or a report measure)'}\n`);
        ctx.out(`Measures (${result.measures.length})\n`);
        for (const m of result.measures) ctx.out(`  ${m}\n`);
      }
      ctx.out('Not checked: relationships, roles, calculated tables, calculation groups and reports outside this project.\n');
    }
    return 0;
  } catch (e) { ctx.err(`${e.message}\n`); return 1; }
}
