// SPECS.md is shown at /specs (specs.html, src/specs/). AGENTS.md tells every AI assistant to keep it
// true to the code; this test keeps it in the format the page reads and checks the facts it can
// read from the repository (version, dependency versions, links).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMarkdown, slugify } from '../src/docs/markdown.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const SPECS = read('SPECS.md');
const PKG = JSON.parse(read('package.json'));
const LOCK = JSON.parse(read('package-lock.json')).packages;

test('SPECS.md parses with no errors and has numbered sections', () => {
  const doc = parseMarkdown(SPECS);
  assert.deepEqual(doc.errors, []);
  assert.equal(doc.title, 'SignerApp · Technical specifications');
  const sections = doc.blocks.filter(b => b.type === 'h2').map(b => b.text);
  assert.ok(sections.length >= 8);
  sections.forEach((s, i) => assert.ok(s.startsWith(`${i + 1}. `), `section ${i + 1}: "${s}"`));
});

test('SPECS.md states the version in package.json and the installed dependency versions', () => {
  assert.match(SPECS, new RegExp(`Version ${PKG.version.replace(/\./g, '\\.')} `));
  assert.match(SPECS, new RegExp(`version ${PKG.version.replace(/\./g, '\\.')}\\)`));
  const named = {
    React: 'react', Vite: 'vite', '@vitejs/plugin-react': '@vitejs/plugin-react', 'lucide-react': 'lucide-react',
    'canvas-confetti': 'canvas-confetti', ethers: 'ethers', 'node-forge': 'node-forge',
    '@noble/curves': '@noble/curves', '@noble/hashes': '@noble/hashes'
  };
  for (const [label, pkg] of Object.entries(named)) {
    const v = LOCK[`node_modules/${pkg}`]?.version;
    assert.ok(v, pkg);
    assert.ok(SPECS.includes(`${label} ${v}`), `SPECS.md names ${label} ${v} (package-lock.json)`);
  }
  assert.ok(SPECS.includes(`Tailwind CSS ${LOCK['node_modules/tailwindcss'].version.split('.').slice(0, 2).join('.')}`));
  assert.ok(SPECS.includes(`ESLint ${LOCK['node_modules/eslint'].version.split('.')[0]}`));
  assert.match(read('Dockerfile'), /FROM node:22-alpine/);
  assert.ok(SPECS.includes('Node 22'));
});

test('SPECS.md links to files that exist in the repository', () => {
  for (const m of SPECS.matchAll(/https:\/\/github\.com\/zertifier\/signerapp\/blob\/main\/([^\s)]+)/g)) {
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
  }
});

test('the specs page is wired up and linked like the changelog', () => {
  assert.match(read('src/specs/main.jsx'), /SPECS\.md\?raw/);
  assert.match(read('specs.html'), /src="\/src\/specs\/main\.jsx"/);
  assert.match(read('vite.config.js'), /specs\.html/);
  assert.match(read('AGENTS.md'), /SPECS\.md/);
  assert.match(read('src/components/Sidebar.jsx'), /href="\/specs" target="_blank"/);
  assert.match(read('src/components/LandingPage.jsx'), /href="\/specs"/);
  assert.match(read('src/docs/DocLayout.jsx'), /href: '\/specs'/);
});

test('parseMarkdown: headings, paragraphs, lists with one nested level; anything else is an error', () => {
  const ok = parseMarkdown('# T\n\nIntro line one\nline two.\n\n## 1. Part\n\n- a\n  continued\n  - nested\n    more\n- b\n\n### Sub part\n\nText.\n');
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.blocks, [
    { type: 'p', text: 'Intro line one line two.' },
    { type: 'h2', text: '1. Part', id: 'part' },
    { type: 'ul', items: [{ text: 'a continued', children: ['nested more'] }, { text: 'b', children: [] }] },
    { type: 'h3', text: 'Sub part', id: 'sub-part' },
    { type: 'p', text: 'Text.' }
  ]);
  const errs = (md) => parseMarkdown(md).errors.join(' | ');
  assert.match(errs('No title\n'), /no "# " title/);
  assert.match(errs('# T\n\n1. ordered\n'), /not part of the format/);
  assert.match(errs('# T\n\n| a | b |\n'), /not part of the format/);
  assert.match(errs('# T\n\n```\ncode\n```\n'), /not part of the format/);
  assert.match(errs('# T\n\n<div>x</div>\n'), /not part of the format/);
  assert.match(errs('# T\n\n- a\n    - too deep\n'), /not part of the format/);
  assert.match(errs('# T\n\nText\n- item\n'), /must follow an empty line/);
  assert.match(errs('# T\n\n## A\n\n## A\n'), /anchor #a/);
  assert.match(errs('# T\n\n[x](javascript:alert(1))\n'), /link/);
  assert.equal(slugify('5. Keys and wallets'), 'keys-and-wallets');
});
