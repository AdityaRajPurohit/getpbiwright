#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { commandHelp } from './lib/help.js';
import { VERSION } from './lib/version.js';

const HELP = `getPbiWright, by getDataWright: lean agent mode for Power BI

Usage: pbi <command> [args]

Commands:
  init      create a workspace
  new       add a report folder
  kb        manage the knowledge base
  req       capture and track requirements
  board     open the delivery board (--open), where you can also add requirements
  organize  move an existing folder into the workspace layout
  mode      show or set the level (lite|full|strict|off)
  install   install agent rules and hooks
  update    repair the agent setup after npm i -g getpbiwright
  audit     find waste in a Power BI project
  uses      find the pages and measures that use a measure or column
  release   check and record what is published where (optional Dev, Test, Prod)
  doctor    check the setup
  help      show this help

Options:
  --version        print the version
  <command> --help  help for one command
`;

const defaultCtx = () => ({
  cwd: process.cwd(),
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
});

export async function main(argv, ctx = defaultCtx()) {
  const [name, ...args] = argv;
  if (name === '--version' || name === '-v') {
    ctx.out(`${VERSION}\n`);
    return 0;
  }
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    ctx.out(HELP);
    return 0;
  }
  const file = /^[a-z][a-z-]*$/.test(name) && new URL(`./commands/${name}.js`, import.meta.url);
  if (!file || !existsSync(file)) {
    ctx.err(`unknown command: ${name}\n`);
    return 2;
  }
  // Words after `--` are the user's text, not flags.
  const flags = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  if (flags.includes('--help') || flags.includes('-h')) {
    ctx.out(await commandHelp(name) ?? HELP);
    return 0;
  }
  try {
    return await (await import(file.href)).default(args, ctx);
  } catch (e) {
    ctx.err(`error: ${e?.message ?? e}\n`);
    return 1;
  }
}

const entry = process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href;
if (import.meta.url === entry) {
  process.exitCode = await main(process.argv.slice(2));
  await warnSwitchedOff(process.argv[2]);
}

// A plugin that is installed but switched off cannot say so itself. On stderr, so output meant for a program stays
// clean; install, update and doctor deal with it themselves. Never fails a command.
async function warnSwitchedOff(name) {
  if (!name || ['install', 'update', 'doctor'].includes(name)) return;
  try {
    const { pluginSwitchedOff } = await import('./lib/claude-plugins.js');
    const { findWorkspace } = await import('./lib/workspace.js');
    const root = findWorkspace(process.cwd());
    if (root && pluginSwitchedOff(homedir(), root).length) process.stderr.write('getPbiWright plugin is switched off in Claude Code: run pbi update\n');
  } catch { /* a warning only */ }
}
