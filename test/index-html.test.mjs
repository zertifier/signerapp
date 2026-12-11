import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkIndexHtml } from '../scripts/check-dist.mjs';

test('index.html loads no inline or third-party script, style or icon', () => {
  assert.deepEqual(checkIndexHtml(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')), []);
});

test('the check catches what the old index.html had', () => {
  const old = '<script src="https://cdn.tailwindcss.com"></script><script>tailwind.config = {}</script>'
    + '<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">';
  assert.equal(checkIndexHtml(old).length, 4);
});
