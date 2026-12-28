import assert from 'node:assert/strict';
import test from 'node:test';
import { INVITE_LIFETIME_MS } from '@terminay/protocol';
import {
	EMPTY_SERVER_INVITE_STATE,
	MAX_INVITE_CHAINS,
	MAX_LIVE_INVITES_PER_CHAIN,
	parseServerInviteState,
	ServerInviteAuthority,
} from '../dist/remote/index.js';

const phone = { deviceId: 'device-phone', deviceName: 'Phone' };
const proof = 'A'.repeat(43);
const other = 'B'.repeat(42) + 'A';

function authority(initial) {
	const saved = [];
	const state = { now: 1_000, fail: false };
	const invites = new ServerInviteAuthority({
		...(initial === undefined ? {} : { initial }),
		now: () => state.now,
		persist: (next) => {
			if (state.fail) throw new Error('disk full');
			saved.push(JSON.parse(JSON.stringify(next)));
		},
	});
	if (initial === undefined) invites.allow(proof);
	return { invites, saved, state };
}

// @covers account-sync: Server invites
test('an invite is saved without its private key and admits one device', () => {
	const { invites, saved } = authority();
	const invite = invites.start({ proof });
	assert.equal(invite.expiresAt, 1_000 + INVITE_LIFETIME_MS);
	assert.equal(JSON.stringify(saved).includes(invite.privateKey), false);
	assert.equal(invites.lookup(invite.inviteId).state, 'live');
	const successor = invites.redeem(invite.inviteId, phone);
	assert.equal(successor.chainId, invite.chainId);
	assert.notEqual(successor.inviteId, invite.inviteId);
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => invites.redeem(invite.inviteId, phone), { code: 'invite-unavailable' });
	assert.equal(invites.lookup('invite-unknownunknownunknow'), undefined);
});

// @covers account-sync: Server invites
test('an expired invite is refused', () => {
	const { invites, state } = authority();
	const invite = invites.start({ proof });
	state.now += INVITE_LIFETIME_MS;
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => invites.redeem(invite.inviteId, phone), { code: 'invite-unavailable' });
	// The chain is still the user's choice, so Desktop can refresh it.
	assert.equal(invites.lookup(invites.refresh(invite.chainId, proof).inviteId).state, 'live');
});

// @covers account-sync: Invites belong to a chain
test('chains and their live invites are bounded', () => {
	const { invites, saved, state } = authority();
	const first = invites.start({ proof });
	const minted = [first, invites.refresh(first.chainId, proof), invites.refresh(first.chainId, proof)];
	assert.equal(invites.lookup(minted[0].inviteId).state, 'refused');
	assert.deepEqual(minted.slice(1).map((entry) => invites.lookup(entry.inviteId).state), ['live', 'live']);
	assert.equal(saved.at(-1).chains[0].invites.length, MAX_LIVE_INVITES_PER_CHAIN);
	for (let index = 0; index < MAX_INVITE_CHAINS; index += 1) {
		state.now += 1;
		invites.start({ proof });
	}
	assert.equal(saved.at(-1).chains.length, MAX_INVITE_CHAINS);
	assert.throws(() => invites.refresh(first.chainId, proof), { code: 'chain-ended' });
});

// @covers account-sync: An invite in the account is kept usable
test('a stored invite is good until it is used or has fewer than 20 days left', () => {
	const { invites, state } = authority();
	const invite = invites.start({ proof });
	const day = 24 * 60 * 60_000;
	state.now += 10 * day;
	assert.equal(invites.holds(invite.chainId, invite.inviteId, proof), true);
	state.now += 1;
	assert.equal(invites.holds(invite.chainId, invite.inviteId, proof), false);
	const fresh = invites.refresh(invite.chainId, proof);
	invites.redeem(fresh.inviteId, phone);
	assert.equal(invites.holds(invite.chainId, fresh.inviteId, proof), false);
	invites.end(invite.chainId);
	assert.throws(() => invites.holds(invite.chainId, fresh.inviteId, proof), { code: 'chain-ended' });
});

// @covers account-sync: Invites belong to a chain
test('live and ended chains and notices survive a restart', () => {
	const { invites, saved } = authority();
	const kept = invites.start({ proof });
	const ended = invites.start({ proof });
	invites.end(ended.chainId);
	const successor = invites.redeem(kept.inviteId, phone);
	const restarted = authority(parseServerInviteState(saved.at(-1))).invites;
	assert.equal(restarted.lookup(successor.inviteId).state, 'live');
	assert.equal(restarted.lookup(ended.inviteId).state, 'refused');
	assert.throws(() => restarted.refresh(ended.chainId, proof), { code: 'chain-ended' });
	assert.deepEqual(restarted.joinedDevices().map((entry) => entry.deviceName), ['Phone']);
});

// @covers account-sync: Revoking a device ends sync for the server
test('withdrawing trust ends every chain even when it cannot be saved', () => {
	const { invites, saved, state } = authority();
	const invite = invites.start({ proof });
	let ended = 0;
	invites.onEnded(() => { ended += 1; });
	state.fail = true;
	assert.throws(() => invites.endAll(), /disk full/u);
	assert.equal(ended, 1);
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => invites.refresh(invite.chainId, proof), { code: 'chain-ended' });
	assert.equal(saved.at(-1).chains.length, 1);
	// Still unsaved: a later withdrawal must not report success for free.
	assert.throws(() => invites.endAll(), /disk full/u);
	state.fail = false;
	invites.endAll();
	assert.equal(saved.at(-1).chains.length, 0);
	assert.equal(invites.endedByRevocation, true);
	assert.throws(() => invites.start({ proof }), { code: 'chain-ended' });
	assert.equal(invites.endedByRevocation, true);
	invites.start({ proof, again: true });
	assert.equal(invites.endedByRevocation, false);
});

test('a notice goes with its device even when that cannot be saved, and is saved later', () => {
	const { invites, saved, state } = authority();
	invites.redeem(invites.start({ proof }).inviteId, phone);
	state.fail = true;
	assert.throws(() => invites.forgetJoined(phone.deviceId), /disk full/u);
	assert.deepEqual(invites.joinedDevices(), []);
	state.fail = false;
	invites.forgetJoined(phone.deviceId);
	assert.deepEqual(saved.at(-1).joined, []);
	// Choosing to keep a device is only done once it is saved.
	invites.redeem(invites.start({ proof }).inviteId, phone);
	state.fail = true;
	assert.throws(() => invites.keep(phone.deviceId), /disk full/u);
	assert.equal(invites.joinedDevices().length, 1);
	assert.throws(() => invites.forgetJoined(), /disk full/u);
	assert.deepEqual(invites.joinedDevices(), []);
});

test('nothing is granted when it cannot be saved', () => {
	const { invites, state } = authority();
	const invite = invites.start({ proof });
	state.fail = true;
	assert.throws(() => invites.start({ proof }), /disk full/u);
	assert.throws(() => invites.redeem(invite.inviteId, phone), /disk full/u);
	assert.deepEqual(invites.joinedDevices(), []);
	state.fail = false;
	assert.equal(invites.lookup(invite.inviteId).state, 'live');
});

// @covers account-sync: Joining through sync is announced
test('a device that joined neither sees nor answers its own arrival', () => {
	const { invites } = authority();
	const invite = invites.start({ proof });
	const next = invites.redeem(invite.inviteId, phone);
	invites.redeem(next.inviteId, { deviceId: 'device-tablet', deviceName: 'Tablet' });
	assert.deepEqual(invites.joinedDevices('device-phone').map((entry) => entry.deviceName), ['Tablet']);
	assert.throws(() => invites.keep('device-phone', 'device-phone'), { code: 'forbidden' });
	assert.throws(() => invites.keep('device-tablet', 'device-phone'), { code: 'forbidden' });
	invites.keep('device-phone', 'device-laptop');
	invites.keep('device-tablet');
	assert.deepEqual(invites.joinedDevices(), []);
});

test('saved state that is not exactly ours is refused', () => {
	const { invites, saved } = authority();
	invites.start({ proof });
	const good = saved.at(-1);
	for (const bad of [
		null,
		[],
		{},
		{ ...good, version: 3 },
		{ ...good, access: { choice: 'allowed' } },
		{ ...good, requests: [{ proofDigest: 'x', deviceId: 'd', deviceName: 'x', requestedAt: 1 }] },
		{ ...good, endedByRevocation: 'no' },
		{ ...good, chains: [good.chains[0], good.chains[0]] },
		{ ...good, chains: [{ ...good.chains[0], invites: [{ inviteId: 'x' }] }] },
		{ ...good, joined: [{ deviceId: '../x', deviceName: 'x', joinedAt: 1 }] },
	])
		assert.throws(() => parseServerInviteState(bad), TypeError);
	assert.deepEqual(parseServerInviteState(EMPTY_SERVER_INVITE_STATE), EMPTY_SERVER_INVITE_STATE);
});

// @covers account-sync: Account access needs the server owner's consent
test('a server nobody allowed mints no invite', () => {
	const invites = new ServerInviteAuthority();
	for (const options of [{}, { proof }, { proof, again: true }])
		assert.throws(() => invites.start(options), { code: 'consent-required' });
	assert.equal(invites.accessFor(proof), 'manual-only');
	assert.equal(invites.hasLiveChain, false);
});

// @covers account-sync: Account access needs the server owner's consent
test('only the approved account may start, renew or keep an invite', () => {
	const { invites } = authority();
	const invite = invites.start({ proof });
	for (const wrong of [undefined, other]) {
		assert.throws(() => invites.start({ proof: wrong, again: true }), { code: 'consent-required' });
		assert.throws(() => invites.refresh(invite.chainId, wrong), { code: 'consent-required' });
		assert.throws(() => invites.holds(invite.chainId, invite.inviteId, wrong), { code: 'consent-required' });
	}
	assert.equal(invites.accessFor(other), 'other-account');
	assert.equal(invites.lookup(invite.inviteId).state, 'live');
});

// @covers account-sync: Consent is bound to one account by an opaque proof
test('only a digest is saved, and allowing another account ends the first one\u2019s chains', () => {
	const { invites, saved } = authority();
	const invite = invites.start({ proof });
	assert.equal(JSON.stringify(saved).includes(proof), false);
	let ended = 0;
	invites.onEnded(() => { ended += 1; });
	invites.allow(proof);
	assert.equal(ended, 0, 'allowing the same account again changes nothing');
	invites.allow(other);
	assert.equal(ended, 1);
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => invites.redeem(invite.inviteId, phone), { code: 'invite-unavailable' });
	const restarted = new ServerInviteAuthority({ initial: saved.at(-1) });
	assert.equal(restarted.accessFor(other), 'allowed');
	assert.equal(restarted.accessFor(proof), 'other-account');
});

// @covers account-sync: Turning account access off ends it everywhere
test('turning access off ends every chain at once and after a restart', () => {
	const { invites, saved } = authority();
	const invite = invites.start({ proof });
	const successor = invites.redeem(invite.inviteId, phone);
	invites.withdrawAccess();
	for (const state of [invites, new ServerInviteAuthority({ initial: saved.at(-1) })]) {
		assert.equal(state.lookup(successor.inviteId).state, 'refused');
		assert.throws(() => state.redeem(successor.inviteId, phone), { code: 'invite-unavailable' });
		assert.throws(() => state.refresh(successor.chainId, proof), { code: 'consent-required' });
		assert.equal(state.accessChoice, 'declined');
		assert.equal(state.joinedDevices().length, 1, 'an arrival is still unanswered');
	}
});

// @covers account-sync: Turning account access off ends it everywhere
test('access that cannot be saved as off is off here, and reported as failed', () => {
	const { invites, state } = authority();
	const invite = invites.start({ proof });
	state.fail = true;
	assert.throws(() => invites.withdrawAccess(), /disk full/u);
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.equal(invites.accessFor(proof), 'manual-only');
});

// @covers account-sync: Revoking a device ends sync for the server
test('after a removal, Allow new devices works only where consent stands', () => {
	const { invites } = authority();
	invites.start({ proof });
	invites.endAll();
	assert.throws(() => invites.start({ proof: other, again: true }), { code: 'consent-required' });
	invites.withdrawAccess();
	assert.throws(() => invites.start({ proof, again: true }), { code: 'consent-required' });
	// The owner allowing again is their own choice to let devices join.
	invites.allow(proof);
	assert.equal(invites.endedByRevocation, false);
	invites.start({ proof });
});

// @covers account-sync: A standalone administrator allows account access from the command line
test('a refused account can be allowed by its code, and requests are bounded', () => {
	const invites = new ServerInviteAuthority();
	for (let index = 0; index < 10; index += 1)
		assert.throws(() => invites.start({ proof: `${String(index).repeat(42)}A`, device: { deviceId: `device-${index}`, deviceName: `Phone ${index}` } }), { code: 'consent-required' });
	assert.equal(invites.accessRequests().length, 8);
	// A device asking again replaces its own request rather than another's.
	assert.throws(() => invites.start({ proof: other, device: { deviceId: 'device-9', deviceName: 'Phone 9' } }), { code: 'consent-required' });
	assert.equal(invites.accessRequests().length, 8);
	assert.equal(invites.accessRequests().at(-2).deviceName, 'Phone 8');
	assert.throws(() => invites.start({ proof, device: { deviceId: 'device-laptop', deviceName: 'Laptop' } }), { code: 'consent-required' });
	const request = invites.accessRequests().at(-1);
	assert.match(request.code, /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/u);
	assert.throws(() => invites.allowRequest('0000-0000-0000-0000'), { code: 'forbidden' });
	assert.deepEqual(invites.allowRequest(request.code), { deviceName: 'Laptop' });
	assert.equal(invites.accessFor(proof), 'allowed');
	assert.deepEqual(invites.accessRequests(), []);
});

// @covers account-sync: Account access needs the server owner's consent
test('a state saved before consent loads with its invites ended', () => {
	const { invites, saved } = authority();
	const invite = invites.start({ proof });
	const { access: _access, requests: _requests, ...before } = saved.at(-1);
	const upgraded = new ServerInviteAuthority({ initial: { ...before, version: 1 } });
	assert.equal(upgraded.accessChoice, 'undecided');
	assert.equal(upgraded.hasLiveChain, false);
	assert.equal(upgraded.lookup(invite.inviteId).state, 'refused');
});

// @covers account-sync: A standalone administrator allows account access from the command line
test('a removed device’s request goes with it, and its name carries no control characters', () => {
	const invites = new ServerInviteAuthority();
	for (const id of ['device-a', 'device-b'])
		assert.throws(() => invites.start({ proof, device: { deviceId: id, deviceName: `${id}\u001b[2K\u009b` } }), { code: 'consent-required' });
	assert.deepEqual(invites.accessRequests().map((request) => request.deviceName), ['device-a[2K', 'device-b[2K']);
	invites.forgetJoined('device-a');
	assert.equal(invites.accessRequests().length, 1);
	invites.forgetJoined();
	assert.deepEqual(invites.accessRequests(), []);
});

// @covers account-sync: Revoking a device ends sync for the server
test('consent is withdrawn after a reset even when ending the invites cannot be saved', () => {
	let fail = false;
	const invites = new ServerInviteAuthority({ persist: () => { if (fail) throw new Error('disk full'); } });
	invites.allow(proof);
	invites.start({ proof });
	fail = true;
	assert.throws(() => { try { invites.endAll(); } finally { invites.withdrawAccess('undecided'); } }, /disk full/u);
	assert.equal(invites.accessChoice, 'undecided');
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('a first remote grant is durable, cannot replace local policy and never lifts a removal', () => {
	const { invites, saved, state } = authority(EMPTY_SERVER_INVITE_STATE);
	assert.equal(invites.canEnableRemotely, true);
	assert.throws(() => invites.allowFirstAccount('bad proof'), TypeError);
	state.fail = true;
	assert.throws(() => invites.allowFirstAccount(proof), /disk full/u);
	assert.equal(invites.accessChoice, 'undecided');
	state.fail = false;
	invites.allowFirstAccount(proof);
	assert.equal(
		new ServerInviteAuthority({ initial: saved.at(-1) }).accessFor(proof),
		'allowed',
	);
	assert.throws(() => invites.allowFirstAccount(other), { code: 'forbidden' });
	assert.equal(invites.accessFor(proof), 'allowed');
	invites.withdrawAccess();
	assert.throws(() => invites.allowFirstAccount(proof), { code: 'forbidden' });
	assert.equal(invites.accessChoice, 'declined');
	const held = new ServerInviteAuthority();
	held.endAll();
	assert.throws(() => held.allowFirstAccount(proof), { code: 'forbidden' });
	assert.equal(held.endedByRevocation, true);
});
