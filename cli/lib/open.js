import { spawn } from 'node:child_process';

// Programs that open a file or URL in the default browser, best first. No shell, so & or % in a path is safe.
export const openers = (platform = process.platform) => platform === 'win32' ? [['rundll32.exe', ['url.dll,FileProtocolHandler']]]
  : platform === 'darwin' ? [['open', []]] : [['xdg-open', []], ['wslview', []], ['gio', ['open']]];

const start = ([cmd, args], target) => new Promise((resolve) => {
  const p = spawn(cmd, [...args, target], { detached: true, stdio: 'ignore', windowsHide: true });
  p.on('error', () => resolve(false));
  p.on('spawn', () => { p.unref(); resolve(true); });
});

// True when a browser was started. Never throws: a server or a bare Linux box may have none.
export async function openInBrowser(target, list = openers()) {
  for (const o of list) if (await start(o, target)) return true;
  return false;
}
