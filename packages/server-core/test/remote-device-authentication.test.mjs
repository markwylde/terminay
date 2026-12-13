import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import {
  RemoteDeviceAuthentication,
} from '../dist/remote/index.js';

const SERVER_ID = 'server-a';
const ORIGIN = 'https://server-a.terminay.com';

function keys() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function signature(privateKey, signingInput) {
  return sign('sha256', Buffer.from(signingInput), {
    key: privateKey,
    padding: 6,
    saltLength: 32,
  }).toString('base64url');
}

// @covers server-runtime-and-protocol: Authentication and pairing authority
test('a registered RSA-PSS device receives one short-lived ticket for a signed challenge', () => {
  let now = 1_000;
  const authority = new RemoteDeviceAuthentication({
    serverId: SERVER_ID,
    sessionOrigin: ORIGIN,
    now: () => now,
  });
  const key = keys();
  const device = authority.enroll({
    deviceId: 'device-a', deviceName: 'Mark browser', publicKeyPem: key.publicKey,
  });
  assert.equal(device.publicKeyPem, key.publicKey);
  const pending = authority.createChallenge(device.deviceId);
  assert.equal(pending.challenge.serverId, SERVER_ID);
  assert.equal(pending.challenge.sessionOrigin, ORIGIN);
  const ticket = authority.verify({
    deviceId: device.deviceId,
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(key.privateKey, pending.signingInput),
  });
  assert.equal(ticket.deviceId, device.deviceId);
  assert.equal(authority.consumeTicket(ticket.ticket).ticketId, ticket.ticketId);
  assert.throws(() => authority.consumeTicket(ticket.ticket), /used|invalid/);
  now += 1;
  assert.throws(() => authority.verify({
    deviceId: device.deviceId,
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(key.privateKey, pending.signingInput),
  }), /unavailable/);
});

// @covers server-runtime-and-protocol: Pairing roles and device revocation
test('revocation invalidates outstanding challenges and tickets without affecting another device', () => {
  const authority = new RemoteDeviceAuthentication({ serverId: SERVER_ID, sessionOrigin: ORIGIN });
  const first = keys();
  const second = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: first.publicKey });
  authority.enroll({ deviceId: 'device-b', deviceName: 'B', publicKeyPem: second.publicKey });
  const a = authority.createChallenge('device-a');
  const b = authority.createChallenge('device-b');
  authority.revokeDevice('device-a');
  assert.throws(() => authority.verify({ deviceId: 'device-a', challengeId: a.challenge.challengeId, deviceSignature: signature(first.privateKey, a.signingInput) }), /unavailable|revoked/);
  assert.equal(authority.verify({ deviceId: 'device-b', challengeId: b.challenge.challengeId, deviceSignature: signature(second.privateKey, b.signingInput) }).deviceId, 'device-b');
});

test('pairing enrollment can mint a connection ticket without a challenge', () => {
  const authority = new RemoteDeviceAuthentication({ serverId: SERVER_ID, sessionOrigin: ORIGIN });
  const key = keys();
  const device = authority.enroll({ deviceName: 'Browser', publicKeyPem: key.publicKey });
  const ticket = authority.issueConnectionTicket(device.deviceId);
  assert.equal(authority.consumeTicket(ticket.ticket).deviceId, device.deviceId);
});

// @covers remote-access: Pending device challenges are bounded per device
test('one device filling its pending-challenge budget does not lock out another device', () => {
  const authority = new RemoteDeviceAuthentication({ serverId: SERVER_ID, sessionOrigin: ORIGIN });
  const first = keys();
  const second = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: first.publicKey });
  authority.enroll({ deviceId: 'device-b', deviceName: 'B', publicKeyPem: second.publicKey });
  let filled = 0;
  let refusal;
  for (;;) {
    try {
      authority.createChallenge('device-a');
      filled += 1;
    } catch (error) {
      refusal = error;
      break;
    }
  }
  assert.ok(filled > 0, 'device-a reached its own pending-challenge budget');
  assert.match(String(refusal), /limit reached/);
  const challenge = authority.createChallenge('device-b');
  assert.equal(challenge.challenge.deviceId, 'device-b');
});

// @covers remote-access: Pending device challenges are bounded per device
test('a device is refused at its own pending-challenge bound', () => {
  const authority = new RemoteDeviceAuthentication({
    serverId: SERVER_ID, sessionOrigin: ORIGIN, maxChallengesPerDevice: 2,
  });
  const first = keys();
  const second = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: first.publicKey });
  authority.enroll({ deviceId: 'device-b', deviceName: 'B', publicKeyPem: second.publicKey });
  authority.createChallenge('device-a');
  authority.createChallenge('device-a');
  assert.throws(() => authority.createChallenge('device-a'), /limit reached/);
  assert.equal(authority.createChallenge('device-b').challenge.deviceId, 'device-b');
});

// @covers remote-access: A device challenge is single-use
test('a failed verify consumes the challenge instead of leaving it pending', () => {
  const authority = new RemoteDeviceAuthentication({ serverId: SERVER_ID, sessionOrigin: ORIGIN });
  const key = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: key.publicKey });
  const pending = authority.createChallenge('device-a');
  const wrong = signature(key.privateKey, 'not the challenge');
  assert.throws(() => authority.verify({
    deviceId: 'device-a',
    challengeId: pending.challenge.challengeId,
    deviceSignature: wrong,
  }), /invalid/);
  assert.throws(() => authority.verify({
    deviceId: 'device-a',
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(key.privateKey, pending.signingInput),
  }), /unavailable/);
});

test('a verify that names another device does not spend the challenge', () => {
  const authority = new RemoteDeviceAuthentication({ serverId: SERVER_ID, sessionOrigin: ORIGIN });
  const first = keys();
  const second = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: first.publicKey });
  authority.enroll({ deviceId: 'device-b', deviceName: 'B', publicKeyPem: second.publicKey });
  const pending = authority.createChallenge('device-a');
  assert.throws(() => authority.verify({
    deviceId: 'device-b',
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(second.privateKey, pending.signingInput),
  }), /unavailable/);
  const ticket = authority.verify({
    deviceId: 'device-a',
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(first.privateKey, pending.signingInput),
  });
  assert.equal(ticket.deviceId, 'device-a');
});

// @covers remote-access: A device challenge is single-use
test('a verify on another origin does not spend the challenge', () => {
  const authority = new RemoteDeviceAuthentication({ serverId: SERVER_ID, sessionOrigin: ORIGIN });
  const key = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: key.publicKey });
  const pending = authority.createChallenge('device-a', 'https://other.terminay.com');
  assert.throws(() => authority.verify({
    deviceId: 'device-a',
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(key.privateKey, pending.signingInput),
    sessionOrigin: ORIGIN,
  }), /unavailable/);
  const ticket = authority.verify({
    deviceId: 'device-a',
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(key.privateKey, pending.signingInput),
    sessionOrigin: 'https://other.terminay.com',
  });
  assert.equal(ticket.deviceId, 'device-a');
});

test('a failed verify frees the device pending-challenge slot', () => {
  const authority = new RemoteDeviceAuthentication({
    serverId: SERVER_ID, sessionOrigin: ORIGIN, maxChallengesPerDevice: 1,
  });
  const key = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: key.publicKey });
  const pending = authority.createChallenge('device-a');
  assert.throws(() => authority.createChallenge('device-a'), /limit reached/);
  assert.throws(() => authority.verify({
    deviceId: 'device-a',
    challengeId: pending.challenge.challengeId,
    deviceSignature: signature(key.privateKey, 'not the challenge'),
  }), /invalid/);
  assert.equal(authority.createChallenge('device-a').challenge.deviceId, 'device-a');
});

test('an expired challenge stops counting toward the device bound', () => {
  let now = 1_000;
  const authority = new RemoteDeviceAuthentication({
    serverId: SERVER_ID, sessionOrigin: ORIGIN, now: () => now, maxChallengesPerDevice: 1,
  });
  const key = keys();
  authority.enroll({ deviceId: 'device-a', deviceName: 'A', publicKeyPem: key.publicKey });
  authority.createChallenge('device-a');
  assert.throws(() => authority.createChallenge('device-a'), /limit reached/);
  now += 60_001;
  assert.equal(authority.createChallenge('device-a').challenge.deviceId, 'device-a');
});
