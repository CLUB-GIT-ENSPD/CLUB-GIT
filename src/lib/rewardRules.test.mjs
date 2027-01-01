import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldAwardTaskCompletionPoints } from './rewardRules.ts';

test('grants task points only on the first transition to done', () => {
  assert.equal(shouldAwardTaskCompletionPoints('review', 'done', false), true);
  assert.equal(shouldAwardTaskCompletionPoints('done', 'done', false), false);
  assert.equal(shouldAwardTaskCompletionPoints('todo', 'done', true), false);
});

test('does not grant task points for non-completion status changes', () => {
  assert.equal(shouldAwardTaskCompletionPoints('todo', 'in_progress', false), false);
  assert.equal(shouldAwardTaskCompletionPoints('done', 'todo', true), false);
});
