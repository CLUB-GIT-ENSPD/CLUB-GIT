import { RSABSSA } from '@cloudflare/blindrsa-ts';

const RANDOMIZED_PREFIX_LENGTH = 32;
const KEY_ALGORITHM: RsaHashedImportParams = { name: 'RSA-PSS', hash: 'SHA-384' };

export interface BlindVoteRequest {
  blindedMessage: string;
  inverse: string;
  preparedMessage: string;
}

export interface BlindVoteCredential {
  preparedMessage: string;
  signature: string;
}

const suite = () => RSABSSA.SHA384.PSS.Randomized();

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Données de vote invalides.');
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export async function createBlindVoteKeyPair(): Promise<{
  publicKey: JsonWebKey;
  privateKey: JsonWebKey;
}> {
  const keys = await suite().generateKey({
    publicExponent: Uint8Array.from([1, 0, 1]),
    modulusLength: 2048,
  });
  const [publicKey, privateKey] = await Promise.all([
    crypto.subtle.exportKey('jwk', keys.publicKey),
    crypto.subtle.exportKey('jwk', keys.privateKey),
  ]);
  return { publicKey, privateKey };
}

export async function createBlindVoteRequest(
  electionId: string,
  publicKeyJwk: JsonWebKey
): Promise<BlindVoteRequest> {
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    publicKeyJwk,
    KEY_ALGORITHM,
    true,
    ['verify']
  );
  const nonce = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const payload = new TextEncoder().encode(`clubgit-vote-v1:${electionId}:${nonce}`);
  const signatureSuite = suite();
  const preparedMessage = signatureSuite.prepare(payload);
  const blinded = await signatureSuite.blind(publicKey, preparedMessage);
  return {
    blindedMessage: encodeBase64Url(blinded.blindedMsg),
    inverse: encodeBase64Url(blinded.inv),
    preparedMessage: encodeBase64Url(preparedMessage),
  };
}

export async function signBlindVoteRequest(
  privateKeyJwk: JsonWebKey,
  blindedMessage: Uint8Array
): Promise<Uint8Array> {
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    privateKeyJwk,
    KEY_ALGORITHM,
    true,
    ['sign']
  );
  return suite().blindSign(privateKey, blindedMessage);
}

export async function finalizeBlindVoteRequest(
  publicKeyJwk: JsonWebKey,
  request: BlindVoteRequest,
  blindSignature: Uint8Array
): Promise<BlindVoteCredential> {
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    publicKeyJwk,
    KEY_ALGORITHM,
    true,
    ['verify']
  );
  const preparedMessage = decodeBase64Url(request.preparedMessage);
  const signature = await suite().finalize(
    publicKey,
    preparedMessage,
    blindSignature,
    decodeBase64Url(request.inverse)
  );
  return {
    preparedMessage: request.preparedMessage,
    signature: encodeBase64Url(signature),
  };
}

export async function verifyBlindVoteCredential(
  publicKeyJwk: JsonWebKey,
  electionId: string,
  preparedMessageValue: string,
  signatureValue: string
): Promise<Uint8Array | null> {
  const preparedMessage = decodeBase64Url(preparedMessageValue);
  const signature = decodeBase64Url(signatureValue);
  const payload = new TextDecoder().decode(preparedMessage.subarray(RANDOMIZED_PREFIX_LENGTH));
  const payloadPrefix = `clubgit-vote-v1:${electionId}:`;
  const nonce = payload.startsWith(payloadPrefix) ? payload.slice(payloadPrefix.length) : '';
  if (
    preparedMessage.length > 512 ||
    signature.length !== 256 ||
    !/^[A-Za-z0-9_-]{43}$/.test(nonce)
  ) {
    return null;
  }

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    publicKeyJwk,
    KEY_ALGORITHM,
    true,
    ['verify']
  );
  return await suite().verify(publicKey, signature, preparedMessage)
    ? preparedMessage
    : null;
}
