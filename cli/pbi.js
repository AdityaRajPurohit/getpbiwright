#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const HELP = `getPbiWright, by getDataWright: lean agent mode for Power BI

Usage: pbi <command> [args]

Commands:
  init      create a workspace
  new       add a report folder
  kb        manage the knowledge base
  req       capture and track requirements
  board     write the delivery board (.getpbiwright/board.html)
  organize  move an existing folder into the workspace layout
  mode      show or set the level (lite|full|strict|off)
  install   install agent rules and hooks
  update    repair the agent setup after npm i -g getpbiwright
  audit     find waste in a Power BI project
  doctor    check the setup
  help      show this help

Options:
  --version  print the version
`;

const defaultCtx = () => ({
  cwd: process.cwd(),
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
});

export async function main(argv, ctx = defaultCtx()) {
  const [name, ...args] = argv;
  if (name === '--version' || name === '-v') {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    ctx.out(pkg.version + '\n');
    return 0;
  }
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    ctx.out(HELP);
    return 0;
  }
  if (args.includes('--help') || args.includes('-h')) {
    ctx.out(HELP);
    return 0;
  }
  const file = /^[a-z][a-z-]*$/.test(name) && new URL(`./commands/${name}.js`, import.meta.url);
  if (!file || !existsSync(file)) {
    ctx.err(`unknown command: ${name}\n`);
    return 2;
  }
  try {
    return await (await import(file.href)).default(args, ctx);
  } catch (e) {
    ctx.err(`error: ${e?.message ?? e}\n`);
    return 1;
  }
}

const entry = process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href;
if (import.meta.url === entry) process.exitCode = await main(process.argv.slice(2));
