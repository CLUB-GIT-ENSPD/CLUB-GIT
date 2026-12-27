import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hashLegacyPassword,
  hashPassword,
  verifyPassword,
} from './passwords.ts';

test('password hashes use unique salts and reject incorrect passwords', async () => {
  const first = await hashPassword('A secure member passphrase');
  const second = await hashPassword('A secure member passphrase');

  assert.match(first, /^\$scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(first, 'A secure member passphrase'), true);
  assert.equal(await verifyPassword(first, 'incorrect password'), false);
});

test('legacy account hashes remain verifiable for one-time migration on login', async () => {
  const legacyHash = hashLegacyPassword('legacy-password');

  assert.equal(await verifyPassword(legacyHash, 'legacy-password'), true);
  assert.equal(await verifyPassword(legacyHash, 'incorrect password'), false);
});
