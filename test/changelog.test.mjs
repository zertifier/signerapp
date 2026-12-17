// CHANGELOG.md is shown at /changelog (changelog.html, src/changelog/). AGENTS.md tells every AI
// assistant to add an entry with each change; this test keeps the file in the format the page reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChangelog, inlineTokens, formatDate, KINDS } from '../src/changelog/parse.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

test('CHANGELOG.md parses with no errors, newest date first', () => {
  const log = parseChangelog(read('CHANGELOG.md'));
  assert.deepEqual(log.errors, []);
  assert.equal(log.title, 'Changelog');
  assert.ok(log.releases.length > 0);
  const dates = log.releases.map(r => r.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  for (const r of log.releases) {
    const kinds = r.groups.map(g => g.kind);
    assert.deepEqual(kinds, KINDS.filter(k => kinds.includes(k)), `${r.date}: groups in the order ${KINDS.join(', ')}`);
  }
});

test('the changelog page and its instructions are wired up', () => {
  assert.match(read('src/changelog/main.jsx'), /CHANGELOG\.md\?raw/);
  assert.match(read('changelog.html'), /src="\/src\/changelog\/main\.jsx"/);
  assert.match(read('vite.config.js'), /changelog\.html/);
  assert.match(read('AGENTS.md'), /CHANGELOG\.md/);
  assert.equal(read('CLAUDE.md').trim(), '@AGENTS.md');
  assert.match(read('src/components/Sidebar.jsx'), /href="\/changelog" target="_blank"/);
  assert.match(read('src/components/LandingPage.jsx'), /href="\/changelog"/);
});

test('parseChangelog: reports what the page cannot show', () => {
  const errs = (md) => parseChangelog(md).errors;
  assert.deepEqual(errs('# Changelog\n\n## 2026-12-17\n### Added\n- One.\n  Two.\n'), []);
  assert.deepEqual(parseChangelog('# Changelog\n\n## 2026-12-17\n### Added\n- One.\n  Two.\n').releases[0].groups[0].items, ['One. Two.']);
  assert.match(errs('# Changelog\n## 17/12/2026\n### Added\n- x\n').join(), /not a date/);
  assert.match(errs('# Changelog\n## 2026-02-30\n### Added\n- x\n').join(), /not a date/);
  assert.match(errs('# Changelog\n## 2026-12-16\n### Added\n- x\n## 2026-12-17\n### Added\n- y\n').join(), /newest first/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### Added\n- x\n## 2026-12-17\n### Fixed\n- y\n').join(), /appears twice/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### New\n- x\n').join(), /not one of/);
  assert.match(errs('# Changelog\n## 2026-12-17\n- x\n').join(), /outside a/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### Added\n- x\n### Added\n- y\n').join(), /twice under/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### Added\n').join(), /no items/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### Added\n- [x](javascript:alert(1))\n').join(), /link/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### Added\n- `open\n').join(), /unclosed/);
  assert.match(errs('# Changelog\n## 2026-12-17\n### Added\n- x\n<b>html</b>\n').join(), /not part of the format/);
  assert.deepEqual(errs('# Changelog\n<!-- a note\n## not parsed -->\n## 2026-12-17\n### Added\n- x\n'), []);
});

test('inlineTokens: bold, code and https or same-site links only', () => {
  assert.deepEqual(inlineTokens('A **b** `c` [d](https://e.example/f) [g](/changelog) [h](http://i)'), [
    { type: 'text', text: 'A ' }, { type: 'bold', text: 'b' }, { type: 'text', text: ' ' },
    { type: 'code', text: 'c' }, { type: 'text', text: ' ' },
    { type: 'link', text: 'd', href: 'https://e.example/f' }, { type: 'text', text: ' ' },
    { type: 'link', text: 'g', href: '/changelog' }, { type: 'text', text: ' [h](http://i)' }
  ]);
});

test('formatDate: day, month name, year', () => {
  assert.equal(formatDate('2026-12-17'), '17 December 2026');
  assert.equal(formatDate('2027-01-05'), '5 January 2027');
});
