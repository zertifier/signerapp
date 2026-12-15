// Josep (2026-12-15): SERVICE OFFERING and DATA SPACES say SOON next to them and are not clickable;
// no other link opens their pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isSoonView } from '../../src/navigation/soonViews.js';

const src = (p) => fs.readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');

test('SOON: Service Offering, Data Spaces and every space page are refused as views', () => {
  for (const v of ['service', 'adhesion', 'empower-x-adhesion', 'empower-x-governance', 'regenag-x-adhesion', 'regenag-x-governance']) {
    assert.equal(isSoonView(v), true, v);
  }
  for (const v of ['howto', 'keys', 'certificate', 'did', 'verifier', 'dao']) assert.equal(isSoonView(v), false, v);
});

test('SOON: the sidebar marks SERVICE OFFERING and DATA SPACES soon, disabled, with no sub-items', () => {
  const s = src('components/Sidebar.jsx');
  assert.match(s, /id: 'service',\s+label: 'SERVICE OFFERING',\s+icon: Briefcase, soon: true/);
  assert.match(s, /id: 'adhesion',\s+label: 'DATA SPACES',\s+icon: FileSignature, soon: true/);
  const soonBlock = s.slice(s.indexOf('if (item.soon)'), s.indexOf('const isActive'));
  assert.match(soonBlock, /\bdisabled\b/);
  assert.match(soonBlock, />SOON</);
  assert.doesNotMatch(soonBlock, /onClick/);
  assert.doesNotMatch(s, /setCurrentView\('(adhesion|service|empower-x-|regenag-x-)/);
});

test('SOON: App refuses those views from any link (How To included)', () => {
  const app = src('App.jsx');
  assert.match(app, /const setCurrentView = useCallback\(\(view\) => \{ if \(!isSoonView\(view\)\) setCurrentViewRaw\(view\); \}/);
  const howto = src('components/HowToView.jsx');
  assert.doesNotMatch(howto, /setCurrentView\('(adhesion|empower-x-governance)'\)/);
  assert.match(howto, /Data Spaces \(Adhesion\) · SOON/);
});

test('removed (the user, 2026-12-15): no "Load legacy Zertifier set" button, no Basic/Advanced toggle on Keys', () => {
  assert.doesNotMatch(src('components/DidCredentialsView.jsx'), /Load legacy Zertifier set|handleLoadLegacySet/);
  const keys = src('components/KeysView.jsx');
  assert.doesNotMatch(keys, /setViewMode|setViewMode\('advanced'\)/);
  assert.match(keys, /const viewMode = 'basic';/);
});
