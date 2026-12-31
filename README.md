<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/logo-light.svg" height="56" alt="getDataWright getPbiWright">
  </picture>
</p>

<h1 align="center">getPbiWright</h1>

<p align="center">
  <b>7+ years of Power BI reporting, so your AI agent knows what not to build.</b><br>
  A free add-on for Claude Code, Codex, Cursor, Copilot and more. It gives your agent my working rules, a memory for each client, and an audit for your model.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/getpbiwright"><img src="https://img.shields.io/npm/v/getpbiwright?style=flat-square&color=111111" alt="npm version"></a>
  <img src="https://img.shields.io/badge/license-MIT-111111?style=flat-square" alt="MIT licence">
  <img src="https://img.shields.io/badge/node-22%2B-111111?style=flat-square" alt="Node 22+">
  <img src="https://img.shields.io/badge/works%20with-11%20AI%20tools-111111?style=flat-square" alt="Works with 11 AI tools">
</p>

## Why I built this

I have built Power BI reports for more than seven years. The hard part was never writing the DAX. It was knowing **what not to build**: which column already exists, which view to trust, which relationship will quietly change a total.

AI agents write DAX in seconds, but nobody has told them any of that. So I wrote down how I work and turned it into something an agent can follow. It is free, and it runs in the AI tool you already use.

[Aditya Raj Purohit](https://github.com/AdityaRajPurohit), [getDataWright](https://getdatawright.com)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/before-after-dark.png">
    <img src="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/before-after-light.png" width="880" alt="Ask: show product category on the sales report. Without getPbiWright: 3 new objects. With getPbiWright: 0 new objects, it reuses Sales[Category].">
  </picture>
</p>

<p align="center"><sub>One example, not a benchmark. A Product table shared by several fact tables is good design, and the agent is told to keep it.</sub></p>

## Why not just ask the AI?

You still ask the same way, in the same tool. The difference is what the agent knows before it starts.

| | Just asking the AI | With getPbiWright |
|---|---|---|
| **You ask for a new number** | It may build a new table or query for it | It is told to search the model and your notes first, and reuse what is there |
| **It has to pick a source** | It may guess from the names | It reads what you recorded: what a column means, which view to trust |
| **You come back next week** | You explain the project again | Say "resume" and it continues from its saved notes |
| **The client changes their mind** | You search old chats and emails | One file per requirement, with the original words and who said yes |
| **You want the model checked** | The answer depends on how you ask | `pbi audit` runs the same checks every time and gives the file and line |

These are instructions, not a guarantee. An agent can still get things wrong, so you still review its work. It is told to say what it reused and what it skipped, which makes that review easier.

## What 7+ years taught me, and where it lives in the tool

| Lesson | What getPbiWright does about it |
|---|---|
| The best new table is often no new table | Tells the agent to use the column or measure you already have |
| A two-way relationship can change totals without any error | The audit flags every one that has no written reason |
| Built-in features outlive clever workarounds | Tells the agent to try field parameters and calculation groups before custom tables |
| What one person knows is lost when they move on | Has the agent save each fact in that client's own notes |
| A "clean-up" must never touch security | Tells the agent to leave row-level security and correct relationships alone |

**Working alone?** You get a second pair of eyes. **New to Power BI?** You see why a senior developer would skip something. **Several clients?** Each one keeps its own private notes.

## Try it on your own model first

No AI needed, and it changes nothing in your model. You need [Node 22 or later](https://nodejs.org) and a report saved as a Power BI project (`.pbip`).

```
npm i -g getpbiwright
pbi audit "C:\path\to\your\project"
```

Part of the real output from the [sample project](https://github.com/AdityaRajPurohit/getpbiwright/tree/main/examples/sample-pbip) in this repo, with folder paths shortened:

```
Product.tmdl:1: warning dim-duplicates-fact-column Product: every column already exists on Sales, which is its only fact: use them there (a dim pays off only when 2+ facts share it)
Sales.tmdl:47: warning unused-column Sales[LegacyFlag]: no relationship, measure or report field uses this column
relationships.tmdl:7: error relationship-no-reason returns-customer: bidirectional relationship without a "/// reason:" comment above it
```

It checks a fixed list of common problems. A clean result does not prove that the numbers are right.

## Set up your agent

Run these in the folder where you keep your Power BI work:

```
npm i -g getpbiwright
pbi init
pbi install --agent claude
```

Using something else? Replace `claude` with `codex`, `cursor`, `copilot`, `gemini`, `antigravity`, `windsurf`, `kiro`, `cline`, `opencode` or `qoder`. Restart the tool, then ask for a change as you normally would.

**What this changes:** `pbi init` adds folders for notes and projects. `pbi install` adds the rules, skills and Microsoft's Power BI servers to your AI tool, and keeps the settings you already have. Neither touches your model. [How to remove it](https://github.com/AdityaRajPurohit/getpbiwright/blob/main/INSTALL.md#uninstall).

**To upgrade:** `npm i -g getpbiwright`, then `pbi update`. If something looks wrong, run `pbi doctor`. Details for each tool are in [INSTALL.md](https://github.com/AdityaRajPurohit/getpbiwright/blob/main/INSTALL.md).

## What you get

**A board that says what needs you.** Run `pbi board --open`. It shows the one thing to do next, then everything else by who it is waiting for. Type a new requirement on the page and it is saved as a file in your project, where your agent picks it up. You can also approve, unblock and attach proof there. If you publish through Dev, Test and Prod, or any stages of your own, the Releases tab shows which report was published where and what is still waiting. You publish; it keeps the record.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/board-dark.png">
    <img src="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/board-light.png" width="880" alt="The board. At the top, one thing to do next: unblock Refresh the model twice a day. Below it, work grouped as Needs you, Blocked and In progress. The data is invented.">
  </picture>
</p>

**Buttons above the prompt, in Claude Code.** One line shows what needs you, with buttons to add a requirement, save your place or open the board.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/band-dark.png">
    <img src="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/band-light.png" width="880" alt="Drawing of the row above the Claude Code prompt: 2 model changes to log, then the buttons + Requirement, Save state, Board and Details.">
  </picture>
  <br><sub>Drawing, not a screenshot.</sub>
</p>

## What works in your AI tool

<!-- features:start (generated by npm run build:rules) -->
| | Claude Code | Codex<br>Cursor<br>Copilot<br>Gemini CLI<br>Antigravity<br>Kiro | Windsurf<br>OpenCode<br>Qoder | Cline |
|---|:-:|:-:|:-:|:-:|
| Lean rules in every session | ✅ | ✅ | ✅ | ✅ |
| Knowledge base the agent searches first | ✅ | ✅ | ✅ | ✅ |
| Model audit (`pbi audit`) | ✅ | ✅ | ✅ | ✅ |
| Requirements and change log | ✅ | ✅ | ✅ | ✅ |
| Live board | ✅ | ✅ | ✅ | ✅ |
| Reports and releases | ✅ | ✅ | ✅ | ✅ |
| Publish guard | ✅ | – | – | – |
| Ready-made skills (`pbi-req`, `pbi-save` …) | ✅ | ✅ | ✅ | ✅ |
| Save state and resume, by asking | ✅ | ✅ | ✅ | ✅ |
| Power BI and Fabric MCP servers set up | ✅ | ✅ | ◐ | ◐ |
| Reminder when a change was not logged | ✅ | ○ | ○ | – |
| Band with buttons above the prompt | ✅ | – | – | – |
| Time and cost of each session | ✅ | – | – | – |

✅ works after `pbi install` · ◐ one step by hand: paste the MCP settings we print · ○ the tool allows it, not built yet · – not possible there, or not confirmed
<!-- features:end -->

I set up Antigravity, Windsurf, Kiro, Cline, OpenCode and Qoder from their official documentation, but I have not used every feature in each one yet. If something is off, please [open an issue](https://github.com/AdityaRajPurohit/getpbiwright/issues).

**On a Mac**, everything in this table works except live model editing, because Microsoft's modeling server does not run there.

## How it fits with Microsoft's tools

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/fits-dark.png">
    <img src="https://raw.githubusercontent.com/AdityaRajPurohit/getpbiwright/main/assets/fits-light.png" width="880" alt="Your agent, then getPbiWright (the judgment: rules, knowledge base, audit, board), then Microsoft MCP and skills (the hands that edit and check the model).">
  </picture>
</p>

Microsoft's Power BI servers and skills do the editing. getPbiWright tells the agent what to build, what to reuse and what to leave alone. You use both, and `pbi install` sets both up where the tool allows it.

## Questions

**Isn't a separate dimension table best practice?**
Usually, yes. The agent keeps a dimension that two or more fact tables share. What it avoids is a new table that only repeats a column already on your one fact table.

**Does it send my client data anywhere?**
No. Your notes, requirements and board stay on your computer. `pbi doctor` and `pbi update` ask npm for the latest version, and `npx` downloads Microsoft's servers. Neither sends client data. Your AI tool still sends what it reads to its own provider, as it does today.

**Is the board a website?**
No. It runs on your own machine, only your machine can reach it, and it stops when idle.

**Why not write my own rules file?**
You can, and the rules here are plain text you can copy. What you would still have to build is the rest: the audit, searchable notes, requirement history, the board and the setup for each AI tool.

**What if I really need the extra table?**
Say so, and the agent builds it. It is told to show you first what already exists.

**Can I use only part of it?**
Yes. The rules and the audit work on their own. The rest is there when you want it. `pbi mode lite` makes the agent advise only, and `pbi mode off` switches the rules off.

**Why does the agent ask me about a licence?**
Microsoft's modeling server needs you to accept its licence once. The agent shows you the link and waits. It never accepts for you.

## More

- [Guide](https://github.com/AdityaRajPurohit/getpbiwright/blob/main/docs/guide.md): every command, the rules, the knowledge base, requirements, the board
- [Install details for each tool](https://github.com/AdityaRajPurohit/getpbiwright/blob/main/INSTALL.md)
- [Bad and good examples](https://github.com/AdityaRajPurohit/getpbiwright/tree/main/patterns), one per audit rule. To add one, use invented names only.

MIT licence. By [getDataWright](https://getdatawright.com). Inspired by [Ponytail](https://github.com/DietrichGebert/ponytail) by Dietrich Gebert.
