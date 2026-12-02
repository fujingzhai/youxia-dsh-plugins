import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// DSH shows the package README only when no locale overrides meta.detail.
test('the editor supplements the packaged README rather than replacing it', () => {
  const root = new URL('../', import.meta.url);
  const json = name => JSON.parse(readFileSync(new URL(name, root), 'utf8'));
  for (const name of readdirSync(new URL('locale/', root)).filter(n => n.endsWith('.json'))) {
    assert.equal(json(`locale/${name}`).meta.detail, undefined, name);
  }
  assert.ok(json('package.json').files.includes('README.md'));
  assert.match(readFileSync(new URL('README.md', root), 'utf8'), /## 在插件详情编辑价格/);
});
