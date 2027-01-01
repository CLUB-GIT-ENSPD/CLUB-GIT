import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptElectionKey, encryptElectionKey } from './electionKeyEncryption.ts';

test('election signing keys are encrypted at rest and reject tampering', () => {
  const previousKey = process.env.ELECTION_KEY_ENCRYPTION_KEY;
  process.env.ELECTION_KEY_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  try {
    const privateKey = { kty: 'RSA', d: 'private-key-material', n: 'public-modulus' };
    const encrypted = encryptElectionKey(privateKey);
    assert.notEqual(encrypted.ciphertext, Buffer.from(JSON.stringify(privateKey)).toString('base64url'));
    assert.deepEqual(decryptElectionKey(encrypted), privateKey);
    assert.throws(() => decryptElectionKey({ ...encrypted, authTag: Buffer.alloc(16).toString('base64url') }));
  } finally {
    if (previousKey === undefined) delete process.env.ELECTION_KEY_ENCRYPTION_KEY;
    else process.env.ELECTION_KEY_ENCRYPTION_KEY = previousKey;
  }
});
