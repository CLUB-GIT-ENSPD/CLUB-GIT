import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface EncryptedElectionKey {
  iv: string;
  authTag: string;
  ciphertext: string;
}

function getEncryptionKey(): Buffer {
  const configured = process.env.ELECTION_KEY_ENCRYPTION_KEY || '';
  const key = Buffer.from(configured, 'base64');
  if (
    !configured ||
    key.length !== 32 ||
    key.toString('base64').replace(/=+$/, '') !== configured.replace(/=+$/, '')
  ) {
    throw new Error('ELECTION_KEY_ENCRYPTION_KEY must be configured as a base64-encoded 32-byte key.');
  }
  return key;
}

export function encryptElectionKey(privateKey: JsonWebKey): EncryptedElectionKey {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(privateKey), 'utf8'),
    cipher.final(),
  ]);
  return {
    iv: iv.toString('base64url'),
    authTag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  };
}

export function decryptElectionKey(encrypted: EncryptedElectionKey): JsonWebKey {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(encrypted.iv, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(encrypted.authTag, 'base64url'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext) as JsonWebKey;
}
