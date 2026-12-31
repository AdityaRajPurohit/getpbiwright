import { readFileSync } from 'node:fs';
import { findWorkspace } from '../cli/lib/workspace.js';
import { workDir } from './lib.js';
import { workspaceWrite } from './guard.js';

// Not built on hook(): that one stays silent on errors, and a guard that cannot read the call must ask.
function reason() {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const dir = workDir(input);
    if (!dir) throw new Error('no folder');
    if (!findWorkspace(dir)) return null;
    if (typeof input.tool_name !== 'string') throw new Error('no tool name');
    const what = workspaceWrite(input.tool_name, input.tool_input);
    return what && `getPbiWright: this ${what}. It can change what other people see. Check the workspace name before you allow it.`;
  } catch {
    return 'getPbiWright could not read this call, so it cannot tell whether it changes a Power BI workspace. Check it before you allow it.';
  }
}

const why = reason();
if (why) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: why } }));
