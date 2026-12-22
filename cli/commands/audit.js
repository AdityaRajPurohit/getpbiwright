import { resolve } from 'node:path';
import { findWorkspace } from '../lib/workspace.js';
import { listFacts } from '../lib/kb.js';
import { auditProject } from '../lib/audit.js';

export default function run(args, ctx) {
  const flags = args.filter((a) => a.startsWith('--'));
  const paths = args.filter((a) => !a.startsWith('--'));
  const bad = flags.filter((f) => !['--strict', '--json'].includes(f));
  if (bad.length || paths.length > 1) {
    ctx.err('usage: pbi audit [path] [--strict] [--json]\n');
    return 2;
  }
  const target = resolve(ctx.cwd, paths[0] ?? '.');
  const ws = findWorkspace(target);
  const kbMeasures = ws ? listFacts(ws).filter((f) => f.meta.type === 'measure').map((f) => ({ subject: f.meta.subject ?? '', body: f.body })) : [];
  const { findings, tmdlFiles, unusedChecked } = auditProject(target, { strict: flags.includes('--strict'), kbMeasures });
  if (!tmdlFiles) {
    ctx.err(`no .tmdl files under ${target}\n`);
    return 2;
  }
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.length - errors;
  if (flags.includes('--json')) {
    ctx.out(JSON.stringify({ findings, errors, warnings, unusedChecked }, null, 2) + '\n');
  } else {
    for (const f of findings) ctx.out(`${f.file}:${f.line}: ${f.severity} ${f.rule} ${f.subject}: ${f.message}\n`);
    if (!unusedChecked) ctx.out('note: a model without a report was found, so its unused table/column checks were skipped\n');
    ctx.out(`${errors} errors, ${warnings} warnings\n`);
  }
  return errors ? 1 : 0;
}
