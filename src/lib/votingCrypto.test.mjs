import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBlindVoteKeyPair,
  createBlindVoteRequest,
  decodeBase64Url,
  finalizeBlindVoteRequest,
  signBlindVoteRequest,
  verifyBlindVoteCredential,
} from './votingCrypto.ts';

test('blind voting credentials verify for their election and use randomized messages', async () => {
  const electionId = 'c41a5fe0-32ef-4f4d-bb62-39276fd90d5a';
  const keys = await createBlindVoteKeyPair();
  const request = await createBlindVoteRequest(electionId, keys.publicKey);
  const blindSignature = await signBlindVoteRequest(
    keys.privateKey,
    decodeBase64Url(request.blindedMessage)
  );
  const credential = await finalizeBlindVoteRequest(
    keys.publicKey,
    request,
    blindSignature
  );

  assert.ok(await verifyBlindVoteCredential(
    keys.publicKey,
    electionId,
    credential.preparedMessage,
    credential.signature
  ));
  assert.equal(await verifyBlindVoteCredential(
    keys.publicKey,
    'a41a5fe0-32ef-4f4d-bb62-39276fd90d5a',
    credential.preparedMessage,
    credential.signature
  ), null);

  const secondRequest = await createBlindVoteRequest(electionId, keys.publicKey);
  assert.notEqual(request.preparedMessage, secondRequest.preparedMessage);
  assert.notEqual(request.blindedMessage, secondRequest.blindedMessage);
});
