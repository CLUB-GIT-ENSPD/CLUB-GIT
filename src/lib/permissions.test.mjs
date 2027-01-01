import assert from 'node:assert/strict';
import test from 'node:test';
import { getEffectivePermissions, hasAnyPermission, hasPermission } from './permissions.ts';

test('role profiles supply defaults unless a user has custom permissions', () => {
  assert.deepEqual(getEffectivePermissions({ role: 'membre' }), []);
  assert.deepEqual(getEffectivePermissions({ role: 'chef_projet' }), ['manage_tasks']);
  assert.deepEqual(
    getEffectivePermissions({ role: 'censeur' }),
    ['manage_attendance', 'manage_discipline', 'view_directory']
  );
  assert.deepEqual(getEffectivePermissions({ role: 'chef_projet', permissions: [] }), []);
});

test('the president profile cannot lose its administrative permissions', () => {
  assert.equal(hasPermission({ role: 'admin', permissions: [] }, 'manage_members'), true);
});

test('permission routing accepts any granted capability in a group', () => {
  assert.equal(hasAnyPermission({ role: 'membre', permissions: ['manage_events'] }, ['manage_projects', 'manage_events']), true);
  assert.equal(hasAnyPermission({ role: 'membre' }, ['manage_projects', 'manage_events']), false);
  assert.equal(hasPermission({ role: 'membre', permissions: ['manage_elections'] }, 'manage_elections'), true);
});

test('custom permissions discard unknown values and malformed legacy data', () => {
  assert.deepEqual(
    getEffectivePermissions({ role: 'membre', permissions: ['manage_events', 'unknown'] }),
    ['manage_events']
  );
  assert.deepEqual(getEffectivePermissions({ role: 'membre', permissions: 'manage_members' }), []);
});
