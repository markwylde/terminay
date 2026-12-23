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
	return { invites, saved, state };
}

// @covers account-sync: Server invites
test('an invite is saved without its private key and admits one device', () => {
	const { invites, saved } = authority();
	const invite = invites.start();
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
	const invite = invites.start();
	state.now += INVITE_LIFETIME_MS;
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => invites.redeem(invite.inviteId, phone), { code: 'invite-unavailable' });
	// The chain is still the user's choice, so Desktop can refresh it.
	assert.equal(invites.lookup(invites.refresh(invite.chainId).inviteId).state, 'live');
});

// @covers account-sync: Invites belong to a chain
test('chains and their live invites are bounded', () => {
	const { invites, saved, state } = authority();
	const first = invites.start();
	const minted = [first, invites.refresh(first.chainId), invites.refresh(first.chainId)];
	assert.equal(invites.lookup(minted[0].inviteId).state, 'refused');
	assert.deepEqual(minted.slice(1).map((entry) => invites.lookup(entry.inviteId).state), ['live', 'live']);
	assert.equal(saved.at(-1).chains[0].invites.length, MAX_LIVE_INVITES_PER_CHAIN);
	for (let index = 0; index < MAX_INVITE_CHAINS; index += 1) {
		state.now += 1;
		invites.start();
	}
	assert.equal(saved.at(-1).chains.length, MAX_INVITE_CHAINS);
	assert.throws(() => invites.refresh(first.chainId), { code: 'chain-ended' });
});

// @covers account-sync: An invite in the account is kept usable
test('a stored invite is good until it is used or has fewer than 20 days left', () => {
	const { invites, state } = authority();
	const invite = invites.start();
	const day = 24 * 60 * 60_000;
	state.now += 10 * day;
	assert.equal(invites.holds(invite.chainId, invite.inviteId), true);
	state.now += 1;
	assert.equal(invites.holds(invite.chainId, invite.inviteId), false);
	const fresh = invites.refresh(invite.chainId);
	invites.redeem(fresh.inviteId, phone);
	assert.equal(invites.holds(invite.chainId, fresh.inviteId), false);
	invites.end(invite.chainId);
	assert.throws(() => invites.holds(invite.chainId, fresh.inviteId), { code: 'chain-ended' });
});

// @covers account-sync: Invites belong to a chain
test('live and ended chains and notices survive a restart', () => {
	const { invites, saved } = authority();
	const kept = invites.start();
	const ended = invites.start();
	invites.end(ended.chainId);
	const successor = invites.redeem(kept.inviteId, phone);
	const restarted = authority(parseServerInviteState(saved.at(-1))).invites;
	assert.equal(restarted.lookup(successor.inviteId).state, 'live');
	assert.equal(restarted.lookup(ended.inviteId).state, 'refused');
	assert.throws(() => restarted.refresh(ended.chainId), { code: 'chain-ended' });
	assert.deepEqual(restarted.joinedDevices().map((entry) => entry.deviceName), ['Phone']);
});

// @covers account-sync: Revoking a device ends sync for the server
test('withdrawing trust ends every chain even when it cannot be saved', () => {
	const { invites, saved, state } = authority();
	const invite = invites.start();
	let ended = 0;
	invites.onEnded(() => { ended += 1; });
	state.fail = true;
	assert.throws(() => invites.endAll(), /disk full/u);
	assert.equal(ended, 1);
	assert.equal(invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => invites.refresh(invite.chainId), { code: 'chain-ended' });
	assert.equal(saved.at(-1).chains.length, 1);
	// Still unsaved: a later withdrawal must not report success for free.
	assert.throws(() => invites.endAll(), /disk full/u);
	state.fail = false;
	invites.endAll();
	assert.equal(saved.at(-1).chains.length, 0);
	assert.equal(invites.endedByRevocation, true);
	assert.throws(() => invites.start(), { code: 'chain-ended' });
	assert.equal(invites.endedByRevocation, true);
	invites.start({ again: true });
	assert.equal(invites.endedByRevocation, false);
});

test('a notice goes with its device even when that cannot be saved, and is saved later', () => {
	const { invites, saved, state } = authority();
	invites.redeem(invites.start().inviteId, phone);
	state.fail = true;
	assert.throws(() => invites.forgetJoined(phone.deviceId), /disk full/u);
	assert.deepEqual(invites.joinedDevices(), []);
	state.fail = false;
	invites.forgetJoined(phone.deviceId);
	assert.deepEqual(saved.at(-1).joined, []);
	// Choosing to keep a device is only done once it is saved.
	invites.redeem(invites.start().inviteId, phone);
	state.fail = true;
	assert.throws(() => invites.keep(phone.deviceId), /disk full/u);
	assert.equal(invites.joinedDevices().length, 1);
	assert.throws(() => invites.forgetJoined(), /disk full/u);
	assert.deepEqual(invites.joinedDevices(), []);
});

test('nothing is granted when it cannot be saved', () => {
	const { invites, state } = authority();
	const invite = invites.start();
	state.fail = true;
	assert.throws(() => invites.start(), /disk full/u);
	assert.throws(() => invites.redeem(invite.inviteId, phone), /disk full/u);
	assert.deepEqual(invites.joinedDevices(), []);
	state.fail = false;
	assert.equal(invites.lookup(invite.inviteId).state, 'live');
});

// @covers account-sync: Joining through sync is announced
test('a device that joined neither sees nor answers its own arrival', () => {
	const { invites } = authority();
	const invite = invites.start();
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
	invites.start();
	const good = saved.at(-1);
	for (const bad of [
		null,
		[],
		{},
		{ ...good, version: 2 },
		{ ...good, endedByRevocation: 'no' },
		{ ...good, chains: [good.chains[0], good.chains[0]] },
		{ ...good, chains: [{ ...good.chains[0], invites: [{ inviteId: 'x' }] }] },
		{ ...good, joined: [{ deviceId: '../x', deviceName: 'x', joinedAt: 1 }] },
	])
		assert.throws(() => parseServerInviteState(bad), TypeError);
	assert.deepEqual(parseServerInviteState(EMPTY_SERVER_INVITE_STATE), EMPTY_SERVER_INVITE_STATE);
});
