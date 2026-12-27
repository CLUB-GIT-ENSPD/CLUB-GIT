import crypto from 'node:crypto';

function deriveScryptKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await deriveScryptKey(password, salt);
  return `$scrypt$${salt}$${key.toString('hex')}`;
}

export function hashLegacyPassword(password: string): string {
  return crypto
    .createHash('sha256')
    .update(password + '_clubgit_enspd')
    .digest('hex');
}

export async function verifyPassword(
  storedHash: string,
  password: string
): Promise<boolean> {
  if (storedHash.startsWith('$scrypt$')) {
    const [, algorithm, salt, expectedHex] = storedHash.split('$');
    if (
      algorithm !== 'scrypt' ||
      !salt ||
      !/^[0-9a-f]{32}$/i.test(salt) ||
      !expectedHex ||
      !/^[0-9a-f]{128}$/i.test(expectedHex)
    ) {
      return false;
    }
    const expected = Buffer.from(expectedHex, 'hex');
    const actual = await deriveScryptKey(password, salt);
    return crypto.timingSafeEqual(actual, expected);
  }

  if (!/^[0-9a-f]{64}$/i.test(storedHash)) return false;
  const expected = Buffer.from(storedHash, 'hex');
  const actual = crypto
    .createHash('sha256')
    .update(password + '_clubgit_enspd')
    .digest();
  return crypto.timingSafeEqual(actual, expected);
}
