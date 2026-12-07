import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { createServerRemoteExposure } from '../dist/index.js';

function deviceKey() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

test('pairing enrollment creates a durable device identity and signed reconnect ticket', () => {
  const exposure = createServerRemoteExposure({ serverId: 'server-a', sessionOrigin: 'https://server-a.terminay.com' });
  const handoff = exposure.start();
  const key = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const device = exposure.enrollDevice({
    pairingSessionId: handoff.pairingSessionId,
    pairingToken: handoff.pairingToken,
    deviceName: 'Browser',
    publicKeyPem: key.publicKey,
  });
  assert.equal(exposure.pairing.metadata(handoff.roomId).state, 'consumed');
  const pending = exposure.createDeviceChallenge(device.deviceId);
  const deviceSignature = sign('sha256', Buffer.from(pending.signingInput), {
    key: key.privateKey, padding: 6, saltLength: 32,
  }).toString('base64url');
  const ticket = exposure.verifyDeviceSignature({
    deviceId: device.deviceId,
    challengeId: pending.challenge.challengeId,
    deviceSignature,
  });
  assert.equal(exposure.consumeConnectionTicket(ticket.ticket).deviceId, device.deviceId);
});

test('one device at its challenge bound does not lock another device out of the exposure', () => {
  const exposure = createServerRemoteExposure({
    serverId: 'server-a',
    sessionOrigin: 'https://server-a.terminay.com',
    deviceAuthentication: { maxChallengesPerDevice: 2 },
  });
  const first = deviceKey();
  const second = deviceKey();
  const a = exposure.devices.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: first.publicKey });
  const b = exposure.devices.enroll({ deviceId: 'device-b', deviceName: 'B', publicKeyPem: second.publicKey });
  exposure.createDeviceChallenge(a.deviceId);
  exposure.createDeviceChallenge(a.deviceId);
  assert.throws(() => exposure.createDeviceChallenge(a.deviceId), /limit reached/u);
  assert.equal(exposure.createDeviceChallenge(b.deviceId).challenge.deviceId, b.deviceId);
});
