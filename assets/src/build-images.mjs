// Renders the README images from HTML with the getDataWright brand tokens (BRAND.md) and Geist.
// Usage: node build-images.mjs <brand_tools_dir>   (needs playwright-core and Chromium, as in the brand tools)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..');
const { chromium } = createRequire(pathToFileURL(path.resolve(process.argv[2]) + '/'))('playwright-core');
const fontUrl = (f) => 'data:font/ttf;base64,' + fs.readFileSync(path.join(here, 'fonts', f)).toString('base64'); // data URI: setContent pages cannot load file:// fonts
const logo = (m) => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(out, `logo-${m}.svg`)).toString('base64');

const THEME = {
  light: { bg: '#ffffff', sub: '#f5f5f7', surf: '#ffffff', text: '#16161a', text2: '#3c3c43', muted: '#63636b', line: '#e3e3e8', line2: '#c9c9d1',
    acc: '#2440e6', accSoft: '#eef1ff', accLine: '#c8d0ff', onAcc: '#ffffff', hi: '#f2c811', hiText: '#16161a',
    bad: '#c0261b', badSoft: '#fdecea', good: '#157a3c', goodSoft: '#e7f5ec' },
  dark: { bg: '#0d0e12', sub: '#181a21', surf: '#181a21', text: '#f4f4f6', text2: '#d4d5dc', muted: '#a4a6b0', line: '#2a2c35', line2: '#3a3c47',
    acc: '#6f86ff', accSoft: '#1b2152', accLine: '#2d3a8f', onAcc: '#0d0e12', hi: '#f2c811', hiText: '#16161a',
    bad: '#ff7a6b', badSoft: '#3a1c1a', good: '#4cc27a', goodSoft: '#12301f' },
};

const page = (t, w, h, body) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Geist;src:url('${fontUrl('Geist.ttf')}');font-weight:100 900}
@font-face{font-family:GeistMono;src:url('${fontUrl('GeistMono.ttf')}');font-weight:100 900}
*{box-sizing:border-box;margin:0}
body{width:${w}px;height:${h}px;background:${t.bg};color:${t.text};font-family:Geist,sans-serif;overflow:hidden;position:relative}
.mono{font-family:GeistMono,monospace}
.eyebrow{font:600 12px GeistMono;letter-spacing:.08em;text-transform:uppercase;color:${t.muted}}
</style>${body}`;

const hero = (m, t) => page(t, 880, 340, `<style>
.wrap{position:absolute;inset:0;padding:44px 52px;display:flex;flex-direction:column;justify-content:space-between}
img.l{height:34px;align-self:flex-start}
h1{font-weight:650;font-size:44px;line-height:1.08;letter-spacing:-.03em;max-width:560px}
h1 em{font-style:normal;color:${t.acc}}
p{font-size:18px;color:${t.muted};margin-top:12px;max-width:520px;line-height:1.4}
.row{display:flex;gap:10px}.chip{font:500 13px GeistMono;padding:6px 12px;border:1px solid ${t.line2};border-radius:6px;color:${t.text2}}
.card{position:absolute;right:52px;top:92px;width:236px;border:1px solid ${t.line};background:${t.surf};border-radius:10px;padding:16px 18px}
.card .k{font:600 11px GeistMono;color:${t.muted};letter-spacing:.06em;text-transform:uppercase}
.card .v{font-size:15px;margin-top:6px;color:${t.text2};line-height:1.4}
.card .v b{font-family:GeistMono;font-weight:600;color:${t.text}}
.zero{margin-top:14px;display:inline-block;background:${t.hi};color:${t.hiText};font-weight:650;font-size:15px;padding:6px 12px;border-radius:6px}
</style><div class="wrap"><img class="l" src="${logo(m)}"><div><h1>The smallest Power BI change that <em>fully works.</em></h1>
<p>And an agent that remembers what it learned.</p></div>
<div class="row"><span class="chip">plugin</span><span class="chip">skills</span><span class="chip">rules</span><span class="chip">pbi CLI</span></div></div>
<div class="card"><div class="k">Example · ask</div><div class="v">“Show product category on the sales report.”</div>
<div class="v" style="margin-top:10px">Found <b>Sales[Category]</b>. Reused it.</div><span class="zero">0 new objects</span></div>`);

const beforeafter = (m, t) => page(t, 880, 400, `<style>
.cap{position:absolute;left:52px;top:34px;right:52px}.cap .q{font-size:22px;font-weight:600;margin-top:6px;letter-spacing:-.01em}
.col{position:absolute;top:112px;width:370px;height:240px;border:1px solid ${t.line};border-radius:10px;padding:20px 22px;background:${t.surf}}
.a{left:52px}.b{left:458px;border-color:${t.accLine};background:${t.bg}}
.h{display:flex;justify-content:space-between;align-items:center}.h .n{font-weight:650;font-size:17px}
.tag{font:600 12px GeistMono;padding:4px 9px;border-radius:5px}
.bad{background:${t.badSoft};color:${t.bad}}.good{background:${t.goodSoft};color:${t.good}}
ul{list-style:none;padding:0;margin-top:18px;display:flex;flex-direction:column;gap:12px;font-size:16px;color:${t.text2}}
li{display:flex;gap:10px;align-items:baseline}li i{font:700 14px GeistMono;font-style:normal}
.a li i{color:${t.bad}}.b li i{color:${t.good}}
.big{position:absolute;bottom:18px;left:22px;font-weight:650;font-size:30px;letter-spacing:-.02em}
.b .big span{background:${t.hi};color:${t.hiText};padding:2px 10px;border-radius:6px}
</style><div class="cap"><div class="eyebrow">Example</div><div class="q">“Show product category on the sales report.”</div></div>
<div class="col a"><div class="h"><span class="n">Without getPbiWright</span><span class="tag bad">× rebuilds</span></div>
<ul><li><i>+</i>A new Product dimension table</li><li><i>+</i>A new relationship</li><li><i>+</i>A new refresh step</li></ul><div class="big">3 new objects</div></div>
<div class="col b"><div class="h"><span class="n">With getPbiWright</span><span class="tag good">✓ reuses</span></div>
<ul><li><i>✓</i>Searches the model first</li><li><i>✓</i>Finds Sales[Category] already there</li><li><i>✓</i>Says what it skipped, and why</li></ul><div class="big"><span>0 new objects</span></div></div>`);

const fits = (m, t) => page(t, 880, 270, `<style>
.n{position:absolute;top:62px;height:138px;border-radius:10px;padding:18px 20px;border:1px solid ${t.line};background:${t.surf}}
.n .t{font-weight:650;font-size:18px;letter-spacing:-.01em}.n .d{font-size:14px;color:${t.muted};margin-top:8px;line-height:1.4}
.n .e{font:600 11px GeistMono;letter-spacing:.06em;text-transform:uppercase;color:${t.muted};margin-bottom:8px}
.acc{background:${t.acc};border-color:${t.acc}}.acc .t{color:${t.onAcc}}.acc .d,.acc .e{color:${t.onAcc};opacity:.85}
.ar{position:absolute;top:114px;font:600 22px GeistMono;color:${t.line2}}
.lab{position:absolute;top:26px;left:52px;font:600 12px GeistMono;letter-spacing:.08em;text-transform:uppercase;color:${t.muted}}
.foot{position:absolute;bottom:20px;left:52px;font-size:14px;color:${t.muted}}
</style><div class="lab">How it fits with Microsoft’s tools</div>
<div class="n" style="left:52px;width:180px"><div class="e">You</div><div class="t">Your agent</div><div class="d">Claude Code, Codex, Cursor, Copilot…</div></div><div class="ar" style="left:243px">→</div>
<div class="n acc" style="left:276px;width:290px"><div class="e">The judgment</div><div class="t">getPbiWright</div><div class="d">Rules, knowledge base, audit, board</div></div><div class="ar" style="left:577px">→</div>
<div class="n" style="left:610px;width:218px"><div class="e">The hands</div><div class="t">Microsoft MCP + skills</div><div class="d">Edit and check the model</div></div>
<div class="foot">getPbiWright adds to Microsoft’s Power BI tools. It does not replace them.</div>`);

const toolkit = (m, t) => {
  const items = [
    ['01', 'Rules', 'Six rules, three levels. Look first, build the smallest thing.', 'pbi mode'],
    ['02', 'Knowledge base', 'One fact per file, private to each client. Searched before building.', 'pbi kb find'],
    ['03', 'Audit', 'Waste in a finished model, listed with file and line.', 'pbi audit'],
    ['04', 'Workspace', 'One layout for every client. Adopt a messy folder, with undo.', 'pbi organize'],
    ['05', 'Requirements', 'Every ask becomes a REQ file with history and evidence.', 'pbi req add'],
    ['06', 'Board', 'Open work, done this week, what the client can see.', 'pbi board'],
    ['07', 'Doctor', 'Checks versions, rules, catalogue and that no client data is tracked.', 'pbi doctor'],
  ];
  const cards = items.map(([n, h, d, c], i) => `<div class="c" style="left:${52 + (i % 4) * 194}px;top:${i < 4 ? 76 : 76 + 190}px"><div class="no">${n}</div><div class="h">${h}</div><div class="d">${d}</div><div class="cmd">${c}</div></div>`).join('');
  return page(t, 880, 476, `<style>
.lab{position:absolute;top:30px;left:52px;font:600 12px GeistMono;letter-spacing:.08em;text-transform:uppercase;color:${t.muted}}
.c{position:absolute;width:182px;height:178px;border:1px solid ${t.line};border-radius:10px;padding:16px;background:${t.surf}}
.no{font:600 12px GeistMono;color:${t.acc}}.h{font-weight:650;font-size:17px;margin-top:8px;letter-spacing:-.01em}
.d{font-size:13px;color:${t.muted};margin-top:6px;line-height:1.4}.cmd{position:absolute;left:16px;bottom:14px;font:500 12px GeistMono;color:${t.text2};background:${t.sub};padding:4px 8px;border-radius:5px;border:1px solid ${t.line}}
.last{position:absolute;left:${52 + 3 * 194}px;top:${76 + 190}px;width:182px;height:178px;border:1px dashed ${t.line2};border-radius:10px;padding:16px;font-size:13px;color:${t.muted};line-height:1.45}
.last b{display:block;color:${t.text};font-size:15px;margin-bottom:6px}
</style><div class="lab">What’s in the box</div>${cards}<div class="last"><b>Use what you need</b>The rules and the audit work on their own. The rest is there when you want it.</div>`);
};

const jobs = { hero, 'before-after': beforeafter, fits, toolkit };
const size = { hero: [880, 340], 'before-after': [880, 400], fits: [880, 270], toolkit: [880, 476] };
const browser = await chromium.launch();
for (const [name, fn] of Object.entries(jobs)) for (const m of ['light', 'dark']) {
  const [w, h] = size[name];
  const pg = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await pg.setContent(fn(m, THEME[m]));
  await pg.evaluate(() => document.fonts.ready);
  await pg.screenshot({ path: path.join(out, `${name}-${m}.png`) });
  await pg.close();
}
await browser.close();
console.log('done');
