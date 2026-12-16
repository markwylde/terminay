import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ClientError } from '@terminay/client-core';
import {
	clearSucceededFeatureFailure,
	clearTransportFeatureFailure,
	describeFeatureFailure,
	describeServerFeatureFailure,
	featureProjectRoot,
	isCancelledFeatureFailure,
	isOptionalObservationFailure,
	isTransportFeatureFailure,
	resolveProjectFeatureAuthority,
} from './featureQueryAuthority';

function context(projects: Record<string, unknown>) {
	const client = {};
	return {
		applicationClient: client,
		agentStatusClient: client,
		client,
		clientId: 'client-1',
		fileObservationClient: client,
		fileViewerClient: client,
		gitClient: client,
		recordingsClient: client,
		serverId: 'server-1',
		workspaceSnapshotStore: {
			snapshot: { projects },
		},
	} as never;
}

const project = {
	id: 'project-1',
	serverId: 'server-1',
	root: '/workspace/one',
};

describe('project feature authority', () => {
	it('binds every feature client to identity from the hydrated snapshot', () => {
		const result = resolveProjectFeatureAuthority(context({ 'project-1': project }), 'project-1');
		assert.equal(result.state, 'available');
		if (result.state !== 'available') return;
		assert.deepEqual(result.authority.scope, {
			serverId: 'server-1',
			projectId: 'project-1',
			projectRoot: '/workspace/one',
			hasRoot: true,
		});
	});

	it('does not change an existing project authority when another project is created', () => {
		const before = resolveProjectFeatureAuthority(context({ 'project-1': project }), 'project-1');
		const after = resolveProjectFeatureAuthority(context({
			'project-1': project,
			'project-2': { ...project, id: 'project-2', root: '/workspace/two' },
		}), 'project-1');
		assert.equal(before.state, 'available');
		assert.equal(after.state, 'available');
		if (before.state === 'available' && after.state === 'available') {
			assert.deepEqual(after.authority.scope, before.authority.scope);
		}
	});

	it('does not gate project features on the independent server agent projection', () => {
		const withoutAgentProjection = context({ 'project-1': project }) as unknown as {
			agentStatusClient?: unknown;
		};
		withoutAgentProjection.agentStatusClient = undefined;
		assert.equal(
			resolveProjectFeatureAuthority(withoutAgentProjection as never, 'project-1').state,
			'available',
		);
	});

	// @covers file-explorer-and-folder-tabs: Root reconciliation uses the hydrated server root
	it('uses the hydrated server root while the rendered project root is stale', () => {
		const availability = resolveProjectFeatureAuthority(
			context({ 'project-1': project }),
			'project-1',
		);
		assert.equal(featureProjectRoot(availability, '/workspace/former'), '/workspace/one');
	});

	it('returns a typed unavailable state instead of inventing project scope', () => {
		assert.deepEqual(resolveProjectFeatureAuthority(context({}), 'missing'), {
			state: 'unavailable',
			reason: 'The selected project is not available on this server.',
		});
	});
});

describe('feature failures', () => {
	it('clears a stale Explorer failure only after Explorer recovers', () => {
		const failure = {
			feature: 'Explorer' as const,
			message: 'Explorer could not be loaded. files.list failed.',
			transport: false,
			refresh: true,
		};
		assert.equal(
			clearSucceededFeatureFailure(failure, 'Explorer', failure.message),
			null,
		);
		assert.deepEqual(
			clearSucceededFeatureFailure(failure, 'Explorer', 'Failed to open terminal.'),
			failure,
		);
		assert.deepEqual(
			clearSucceededFeatureFailure(failure, 'Git', failure.message),
			failure,
		);
	});

	it('keeps a failed action visible when the follow-up refresh succeeds', () => {
		const failure = {
			feature: 'Git' as const,
			message: 'Git could not complete the request. Git worktree removal failed.',
			transport: false,
			refresh: false,
		};
		assert.deepEqual(
			clearSucceededFeatureFailure(failure, 'Git', failure.message),
			failure,
		);
	});

	it('keeps operation and scope when the server returns a generic message', () => {
		const error = Object.assign(new ClientError('internal', 'query failed'), {
			operation: 'files.list',
		});
		assert.deepEqual(describeFeatureFailure('Explorer', error, {
			serverId: 'server-1', projectId: 'project-1',
		}), {
			title: 'Explorer could not be loaded',
			detail: 'files.list failed for project project-1 on server server-1: query failed',
			retryable: false,
			operation: 'files.list',
		});
	});

	it('gives server-scoped settings failures actionable reconnect copy', () => {
		const error = Object.assign(new ClientError('disconnected', 'socket closed', { retryable: true }), {
			operation: 'settings.get',
		});
		assert.deepEqual(describeServerFeatureFailure('Settings', error, 'server-1'), {
			title: 'Settings is temporarily unavailable',
			detail: 'Reconnect to server-1 and retry settings.get.',
			retryable: true,
			operation: 'settings.get',
		});
	});

	it('treats cancelled Git queries as suppressible rather than a failed load', () => {
		const error = Object.assign(new ClientError('cancelled', 'operation cancelled', { retryable: true }), {
			operation: 'git.worktrees.list',
		});
		assert.equal(isCancelledFeatureFailure(error), true);
		assert.deepEqual(describeFeatureFailure('Git', error, {
			serverId: 'server-1', projectId: 'project-1',
		}), {
			title: 'Git request was cancelled',
			detail: 'The git.worktrees.list for project project-1 on server server-1 was cancelled.',
			retryable: true,
			operation: 'git.worktrees.list',
		});
	});

	it('does not treat an unavailable file watch as an Explorer outage', () => {
		const error = Object.assign(new ClientError('unavailable', 'file watch is unavailable', { retryable: true }), {
			operation: 'files.watch.start',
		});
		assert.equal(isOptionalObservationFailure(error), true);
		assert.equal(isCancelledFeatureFailure(error), false);
	});

	it('tells a transport outage apart from a feature refusal', () => {
		const outage = Object.assign(new Error('git.worktrees.list failed'), {
			operation: 'git.worktrees.list',
			cause: new ClientError('disconnected', 'socket closed', { retryable: true }),
		});
		assert.equal(isTransportFeatureFailure(outage), true);
		assert.equal(
			isTransportFeatureFailure(new ClientError('unavailable', 'server is unavailable')),
			true,
		);
		assert.equal(
			isTransportFeatureFailure(new ClientError('deadline', 'operation deadline exceeded')),
			true,
		);
		assert.equal(
			isTransportFeatureFailure(new ClientError('forbidden', 'access denied')),
			false,
		);
		assert.equal(isTransportFeatureFailure(new Error('read failed')), false);
	});

	it('clears only a transport-caused notice once the connection is reconnecting', () => {
		const outage = {
			feature: 'Git' as const,
			message: 'Git is temporarily unavailable. Reconnect to server-1 and retry git.worktrees.list.',
			transport: true,
			refresh: true,
		};
		const refusal = {
			feature: 'Git' as const,
			message: 'Git access was denied. The selected server account cannot access project project-1 on server server-1.',
			transport: false,
			refresh: true,
		};
		assert.equal(clearTransportFeatureFailure(outage, outage.message), null);
		assert.deepEqual(clearTransportFeatureFailure(refusal, refusal.message), refusal);
		// A newer, unrelated message in the banner is not the outage's to clear.
		assert.deepEqual(
			clearTransportFeatureFailure(outage, 'Failed to open terminal.'),
			outage,
		);
		assert.equal(clearTransportFeatureFailure(null, null), null);
	});

	it('treats a query deadline as a retryable outage', () => {
		const error = Object.assign(new ClientError('deadline', 'operation deadline exceeded', { retryable: true }), {
			operation: 'git.worktrees.list',
		});
		assert.deepEqual(describeFeatureFailure('Git', error, {
			serverId: 'server-1', projectId: 'project-1',
		}), {
			title: 'Git is temporarily unavailable',
			detail: 'Reconnect to server-1 and retry git.worktrees.list.',
			retryable: true,
			operation: 'git.worktrees.list',
		});
	});

	// @covers server-runtime-and-protocol: Clients present server storage failures as sent
	it('shows a server storage failure as sent, never as an outage or denial', () => {
		for (const [code, reason, message] of [
			['unavailable', 'storage_full', "The server's disk is full"],
			['unavailable', 'storage_permission', 'The server does not have permission to access its data folder'],
			['resource', 'storage_quota_exceeded', "The server's disk quota is exceeded"],
		] as const) {
			const cause = new ClientError(code, message, { details: { reason }, retryable: true });
			const error = Object.assign(new Error(message, { cause }), { operation: 'files.watch.open' });
			const expected = {
				title: 'Explorer could not be saved',
				detail: message,
				retryable: true,
				operation: 'files.watch.open',
			};
			assert.deepEqual(describeFeatureFailure('Explorer', error, { serverId: 'server-1', projectId: 'project-1' }), expected);
			assert.deepEqual(describeServerFeatureFailure('Explorer', error, 'server-1'), expected);
			assert.equal(isTransportFeatureFailure(error), false);
			assert.equal(isOptionalObservationFailure(error), false);
		}
	});

	// @covers server-runtime-and-protocol: Clients present server storage failures as sent
	it('keeps the storage message and retry flag through nested facade summaries', () => {
		const failure = new ClientError('unavailable', "The server's disk is full", {
			details: { reason: 'storage_full' }, retryable: true,
			cause: new Error('private underlying cause'),
		});
		const wrapped = new Error('outer summary', {
			cause: new Error('inner summary', { cause: failure }),
		});
		for (const error of [failure, wrapped]) {
			const expected = {
				title: 'Explorer could not be saved',
				detail: failure.message,
				retryable: true,
			};
			assert.deepEqual(describeFeatureFailure('Explorer', error, { serverId: 's', projectId: 'p' }), expected);
			assert.deepEqual(describeServerFeatureFailure('Explorer', error, 's'), expected);
			assert.equal(isTransportFeatureFailure(error), false);
		}
	});
});
