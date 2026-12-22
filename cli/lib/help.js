// `pbi <command> --help`. req and board keep their usage next to their flags.
const TEXT = {
  init: `usage: pbi init [--name X]
  Makes the current folder a getPbiWright workspace. Existing files are kept.`,
  new: `usage: pbi new <name>
  Adds projects/<name>/ with NOTES.md, model/, report/, requirements/ and sql/.`,
  kb: `usage: pbi kb <command>
  add      --type T --subject S --source SRC [--project P] [--system ID] [--evidence fact|unverified|assumption] -- <one line>
  find     <term>      search facts, schema and library
  touch    <file>      mark a fact verified today
  stale                facts that point at a table or column that is gone
  source   add|list    the systems your data comes from
  catalog  [path]      index every semantic model into kb/catalog/
  index                rebuild kb/INDEX.md
  promote  <file>      print a scrubbed draft of a fact as a public pattern`,
  organize: `usage: pbi organize [--yes] [--json] [--undo <journal>]
  Shows a plan to move an existing folder into the workspace layout, then asks. --undo restores it.`,
  mode: `usage: pbi mode [lite|full|strict|off]
  lite    advise only
  full    apply the rules (default)
  strict  nothing new in the model until the searches that found nothing are shown
  off     rules inactive`,
  install: `usage: pbi install --agent <claude|codex|cursor|copilot|gemini|windsurf|kiro|cline|opencode|qoder|antigravity|claude-md|all>
  Writes the rules, skills and MCP settings that agent reads. --no-skills leaves the skills out.`,
  update: `usage: pbi update
  Brings the agent setup in this workspace to the installed version. Run after npm i -g getpbiwright.`,
  audit: `usage: pbi audit [path] [--strict] [--json]
  Lists waste in every semantic model under path, with file:line. Exit 1 on errors. --strict makes warnings errors.`,
  doctor: `usage: pbi doctor
  Checks versions, rules, plugins, the catalogue and that no client data is tracked by git.`,
};

export async function commandHelp(name) {
  if (Object.hasOwn(TEXT, name)) return `${TEXT[name]}\n`;
  return (await import(`../commands/${name}.js`)).USAGE;
}
