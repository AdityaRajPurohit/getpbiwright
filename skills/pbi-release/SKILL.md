---
name: pbi-release
description: Check, record and explain Power BI publishes (stages such as Dev, Test and Prod, or one workspace). Use when the user says publish, release, deploy or promote, asks what is live, or types /pbi-release.
---

The project `<P>` is the folder under `projects/` this session worked in. If there are several, ask which.

getPbiWright does not publish. The user publishes from Power BI Desktop or a deployment pipeline, or you do it with other tools after the user says yes. `pbi release` checks before and writes down after.

## Stages (optional)

Run `pbi release list`. If there are no stages, ask whether the user wants to track where reports are published. One workspace is enough, and "no" is a fine answer. Never guess a workspace name or ID.

`pbi release setup --stage "Dev=<workspace>" --stage "Prod=<workspace>" --live Prod`

- `--live` names the stages that already hold the reports. Ask; without it, all earlier work shows as waiting.
- `--id "Prod=<workspace ID>"` ties a stage to the workspace itself. The ID is in its address, after /groups/.
- `--setting "Prod.Server=<value>"` is a model parameter that must differ per stage. Never a password or key.

## Each publish

1. Run `pbi release check --stage <S> --report "<R>"`. Show every "broken" and "look at" line. Do not go on while something is broken, unless the user decides to.
2. Name the workspace, the reports and the other reports on the same model that will change too. Ask, and wait for a yes. A yes counts for this publish only.
3. After it happened: `pbi release add --stage <S> --report "<R>"`. Add `--method pipeline` or `--method agent` when it did not go out from Desktop, and `--failed` when it did not work.
4. If the client wants to know what changed, show `pbi release notes`.

"Recorded" means someone wrote it down. Never tell the user a workspace was checked or that data was refreshed because of a record.

## Never

- `fab deploy`: it removes workspace items that are missing from the folder.
- A pipeline deploy without a list of items: it sends everything in the stage.
- Copies of a report per stage on disk, or edits in `releases/` by hand.
