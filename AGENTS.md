# Instructions for AI assistants

These apply to any AI assistant (Claude, Codex, Cursor, Copilot, …) that changes this repository.

## Keep the changelog up to date

Every change you make to the SignerApp gets an entry in [CHANGELOG.md](CHANGELOG.md), in the same commit as the change. The file is the public history of the app: it is shown at https://signerapp.zertifier.com/changelog (the page is `changelog.html`, which renders it with `src/changelog/`).

- Add the entry under today's date (`## YYYY-MM-DD`). If that section exists, add to it; otherwise create it at the top, above the previous date. Newest first, each date once.
- Put it in one group: `### Added`, `### Changed`, `### Fixed`, `### Removed` or `### Security`, in that order, each at most once per date.
- One `- ` item per change, written for the people who use the app: what they will notice, in one or two plain sentences. No file names, function names or commit hashes, unless a developer-facing change has no other way to say it.
- Continuation lines are indented by two spaces. Inline markup: `**bold**`, `` `code` ``, `[text](https://…)` or `[text](/…)`. Nothing else (no HTML, no nested lists, no headings of your own).
- Changes nobody would notice (refactors, tests, comments, tooling) need no entry. A security fix always gets one, under `### Security`, without the details that would help an attacker.
- Never put secrets, private keys, personal data, server-only host names or e-mail addresses in it. The text is bundled into the public page, and `npm run build` (scripts/check-dist.mjs) fails on server-only hosts and on the banned strings listed there.
- Run `npm test`: test/changelog.test.mjs checks the format and fails on anything the page cannot show.
