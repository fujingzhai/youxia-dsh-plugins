import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effortForLevel, installDefaultPolicy, withGlobalDefault } from '../policy.js';

const choices = (...ids) => ids.map(id => ({ id, name: id }));
const degrees = [1, 2, 3, 4, 5];

test('rank mapping is stable at the endpoints and conservative on ties', () => {
  const expected = [[1, 1, 1, 1, 1], [1, 1, 1, 2, 2], [1, 1, 2, 2, 3], [1, 2, 2, 3, 4], [1, 2, 3, 4, 5]];
  expected.forEach((ranks, count) => {
    const efforts = choices(...Array.from({ length: count + 1 }, (_, i) => `opaque/${i + 1}`));
    assert.deepEqual(degrees.map(level => effortForLevel(level, efforts)), ranks.map(rank => `opaque/${rank}`));
  });
  const many = choices('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max');
  assert.deepEqual(degrees.map(level => effortForLevel(level, many)), ['off', 'minimal', 'medium', 'high', 'max']);
  assert.equal(effortForLevel(4, []), undefined);
  assert.equal(effortForLevel(0, many), undefined);
  assert.equal(effortForLevel(4.1, many), undefined);
  assert.equal(effortForLevel('4', many), undefined);
});

test('only the detached default changes; unsupported models and Follow model stay untouched', () => {
  const efforts = Object.freeze(choices('low', 'medium', 'high'));
  const info = Object.freeze({ id: 'm', reasoning: Object.freeze({ efforts, defaultEffort: 'high' }) });
  assert.strictEqual(withGlobalDefault(info, 0), info);
  assert.strictEqual(withGlobalDefault(info, 5), info);
  const adjusted = withGlobalDefault(info, 4);
  assert.equal(adjusted.reasoning.defaultEffort, 'medium');
  assert.equal(info.reasoning.defaultEffort, 'high');
  assert.strictEqual(adjusted.reasoning.efforts, efforts);
  const noEffort = { id: 'no-effort' };
  assert.strictEqual(withGlobalDefault(noEffort, 4), noEffort);
});

test('disposed policy restores the original method or leaves a later plugin intact', () => {
  class Runtime {
    normalizeModelInfo(info) { return info; }
    prepareCall() {}
    resolveModelInfo() {}
  }
  const info = { reasoning: { efforts: choices('low', 'medium', 'high'), defaultEffort: 'high' } };
  const llm = new Runtime();
  let level = 4;
  const stop = installDefaultPolicy(llm, () => level);
  assert.equal(llm.normalizeModelInfo(info).reasoning.defaultEffort, 'medium');
  level = 1;
  assert.equal(llm.normalizeModelInfo(info).reasoning.defaultEffort, 'low');
  stop();
  assert.equal(Object.hasOwn(llm, 'normalizeModelInfo'), false);

  const stopAgain = installDefaultPolicy(llm, () => level);
  const earlier = llm.normalizeModelInfo;
  const external = function (...args) { return { ...earlier.apply(this, args), observed: true }; };
  llm.normalizeModelInfo = external;
  stopAgain();
  assert.strictEqual(llm.normalizeModelInfo, external);
  assert.deepEqual(llm.normalizeModelInfo(info), { ...info, observed: true });
  assert.throws(() => installDefaultPolicy({}, () => level), /unavailable/);
});
