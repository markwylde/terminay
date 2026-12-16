import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

import { installLayout } from '../dist/layout.js';
import {
	parseEnvironmentFile,
	renderEnvironmentFile,
	renderUnit,
	renderUpgradePathUnit,
	renderUpgradeServiceUnit,
	unitForRelease,
	unitMatchesRelease,
	unitSafetyMessages,
	withServerIsolation,
	withUnitKillMode,
	withUnitSafety,
} from '../dist/unit.js';

const configuration = {
	serverId: 'build-box',
	dataRoot: '/var/lib/terminay',
	projectRoot: '/var/lib/terminay',
	port: 8443,
	healthPort: 8444,
	expose: 'hosted,direct',
	appServer: 'https://app.terminay.com',
	sessionServer: 'https://<session>.terminay.com',
	directOrigin: 'https://198.51.100.7:8443',
	uiBundle: '/opt/terminay/current/ui',
};

// @covers daemon-cli: Service unit and configuration
test('the system unit is the runbook unit, hardened, and started from current', () => {
	const unit = renderUnit({
		sharedTmpSafe: true,
		layout: installLayout('system'),
		runAs: 'terminay',
		workingDirectory: '/var/lib/terminay',
	});
	assert.equal(
		unit,
		`[Unit]
Description=Terminay Server
Documentation=https://terminay.com/docs/installation
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=terminay
Group=terminay
WorkingDirectory=/var/lib/terminay
EnvironmentFile=/etc/terminay/server.env
ExecStart=/opt/terminay/current/bin/terminay-server
Restart=on-failure
RestartSec=5s
KillSignal=SIGTERM
KillMode=process
OOMPolicy=continue
OOMScoreAdjust=-500
Delegate=cpu memory pids
DelegateSubgroup=server
CPUWeight=1000
TimeoutStopSec=15s
NoNewPrivileges=true
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
`,
	);
});

// @covers daemon-cli: Service restarts and upgrades keep terminal sessions
test('stopping the unit signals the server only, so held terminals keep running', () => {
	for (const scope of ['system', 'user']) {
		const unit = renderUnit({
			sharedTmpSafe: true,
			layout: installLayout(scope, '/home/ada'),
			runAs: 'ada',
			workingDirectory: '/home/ada',
		});
		// The default, control-group, would end the session holder and every
		// shell in it on each stop, restart, and upgrade.
		assert.match(unit, /^KillMode=process$/mu);
		assert.equal(unit.match(/^KillMode=/gmu).length, 1);
	}
});

// @covers daemon-cli: Service restarts and upgrades keep terminal sessions
test('an older unit gains the kill mode once, and a kill mode already chosen stands', () => {
	const older = renderUnit({
		sharedTmpSafe: true,
		layout: installLayout('system'),
		runAs: 'terminay',
		workingDirectory: '/var/lib/terminay',
	})
		.replace('KillMode=process\n', '')
		.replace(/^(OOM|Delegate|CPUWeight).*\n/gmu, '');
	assert.doesNotMatch(older, /^KillMode=/mu);

	const repaired = withUnitKillMode(older);
	assert.match(
		repaired,
		/^KillSignal=SIGTERM\nKillMode=process\nTimeoutStopSec=15s$/mu,
	);
	assert.equal(
		withUnitKillMode(repaired),
		repaired,
		'repairing twice changes nothing',
	);

	const chosen = older.replace(
		'KillSignal=SIGTERM',
		'KillSignal=SIGTERM\nKillMode=mixed',
	);
	assert.equal(withUnitKillMode(chosen), chosen);

	// A unit this tool did not write is left alone rather than guessed at.
	assert.equal(
		withUnitKillMode('[Service]\nExecStart=/bin/true\n'),
		'[Service]\nExecStart=/bin/true\n',
	);
});

const ISOLATION_SYSTEM = [
	'OOMPolicy=continue',
	'OOMScoreAdjust=-500',
	'Delegate=cpu memory pids',
	'DelegateSubgroup=server',
	'CPUWeight=1000',
];

function olderUnit(scope = 'system') {
	return renderUnit({
		sharedTmpSafe: true,
		layout: scope === 'system' ? installLayout('system') : installLayout('user', '/home/ada'),
		runAs: scope === 'system' ? 'terminay' : 'ada',
		workingDirectory: '/var/lib/terminay',
	}).replace(/^(OOM|Delegate|CPUWeight).*\n/gmu, '');
}

// @covers daemon-cli: Service unit isolates the server from its terminals
// @covers server-resource-isolation: Terminal processes killed for memory leave the server running
test('a unit keeps the server apart from its terminals, and a user unit does not lower its score', () => {
	const system = renderUnit({
		sharedTmpSafe: true,
		layout: installLayout('system'),
		runAs: 'terminay',
		workingDirectory: '/var/lib/terminay',
	});
	assert.match(system, new RegExp(`^KillMode=process\n${ISOLATION_SYSTEM.join('\n')}$`, 'mu'));
	const user = renderUnit({
		sharedTmpSafe: true,
		layout: installLayout('user', '/home/ada'),
		runAs: 'ada',
		workingDirectory: '/home/ada',
	});
	assert.doesNotMatch(user, /^OOMScoreAdjust=/mu, "a user's manager cannot lower it");
	for (const line of ISOLATION_SYSTEM.filter((entry) => !entry.startsWith('OOMScoreAdjust')))
		assert.equal(user.split('\n').filter((entry) => entry === line).length, 1, line);
});

// @covers daemon-cli: Upgrade adds missing isolation directives and keeps an operator's own
test('an older unit gains each missing isolation directive once, and an operator value stands', () => {
	const older = olderUnit();
	assert.doesNotMatch(older, /^OOMPolicy=/mu);
	const repaired = withServerIsolation(older, 'system');
	assert.match(repaired, new RegExp(`^KillMode=process\n${ISOLATION_SYSTEM.join('\n')}\nTimeoutStopSec=15s$`, 'mu'));
	assert.equal(withServerIsolation(repaired, 'system'), repaired, 'repairing twice changes nothing');

	const chosen = older.replace('KillMode=process', 'KillMode=process\nOOMPolicy=stop\nCPUWeight=200');
	const kept = withServerIsolation(chosen, 'system');
	assert.match(kept, /^OOMPolicy=stop$/mu);
	assert.match(kept, /^CPUWeight=200$/mu);
	assert.equal(kept.match(/^OOMPolicy=/gmu).length, 1);
	assert.equal(kept.match(/^CPUWeight=/gmu).length, 1);
	assert.match(kept, /^Delegate=cpu memory pids$/mu);

	assert.doesNotMatch(withServerIsolation(olderUnit('user'), 'user'), /^OOMScoreAdjust=/mu);
	// Delegation turned off by the operator gets no subgroup to contradict it.
	const undelegated = withServerIsolation(older.replace('KillMode=process', 'KillMode=process\nDelegate=no'), 'system');
	assert.doesNotMatch(undelegated, /^DelegateSubgroup=/mu);
	assert.match(undelegated, /^OOMPolicy=continue$/mu);
	// No kill mode to anchor on: nothing is guessed.
	assert.equal(withServerIsolation('[Service]\nExecStart=/bin/true\n', 'system'), '[Service]\nExecStart=/bin/true\n');
});

test('the unit safety repair adds the kill mode first, then the isolation, and says what it did', () => {
	const oldest = olderUnit().replace('KillMode=process\n', '');
	const repair = withUnitSafety(oldest, 'system');
	assert.deepEqual([repair.killMode, repair.isolation], [true, true]);
	assert.match(repair.unit, new RegExp(`^KillSignal=SIGTERM\nKillMode=process\n${ISOLATION_SYSTEM.join('\n')}$`, 'mu'));
	assert.equal(unitSafetyMessages(repair).length, 2);
	const current = withUnitSafety(repair.unit, 'system');
	assert.deepEqual(current, { unit: repair.unit, killMode: false, isolation: false });
	assert.deepEqual(unitSafetyMessages(current), []);
	assert.match(unitSafetyMessages(withUnitSafety(olderUnit(), 'system')).join('\n'), /out of memory/u);
});

test('the user unit runs as its owner and never sets User=', () => {
	const unit = renderUnit({
		sharedTmpSafe: true,
		layout: installLayout('user', '/home/ada'),
		runAs: 'ada',
		workingDirectory: '/home/ada',
	});
	assert.doesNotMatch(unit, /^User=/mu, 'systemd rejects User= in a user unit');
	assert.doesNotMatch(unit, /^Group=/mu);
	assert.match(
		unit,
		/^ExecStart=\/home\/ada\/\.local\/share\/terminay\/current\/bin\/terminay-server$/mu,
	);
	assert.match(
		unit,
		/^EnvironmentFile=\/home\/ada\/\.config\/terminay\/server\.env$/mu,
	);
	assert.match(unit, /^WantedBy=default\.target$/mu);
});

test('every version is reached through current, never a versioned path', () => {
	for (const scope of ['system', 'user']) {
		const unit = renderUnit({
			sharedTmpSafe: true,
			layout: installLayout(scope, '/home/ada'),
			runAs: 'ada',
			workingDirectory: '/home/ada',
		});
		assert.doesNotMatch(
			unit,
			/\/versions\//u,
			'a unit pinned to a version could not be upgraded by switching current',
		);
	}
});

test('the environment file carries the documented defaults', () => {
	const environment = renderEnvironmentFile(configuration);
	assert.equal(
		environment,
		`# Written by \`terminay daemon install\`. Edit and restart the service to change it.
# No passphrase, device key, or pairing token belongs in this file.
TERMINAY_SERVER_ID=build-box
TERMINAY_DATA_ROOT=/var/lib/terminay
TERMINAY_PROJECT_ROOT=/var/lib/terminay
TERMINAY_HTTP_HOST=0.0.0.0
TERMINAY_HTTP_PORT=8443
TERMINAY_HEALTH_HOST=127.0.0.1
TERMINAY_HEALTH_PORT=8444
TERMINAY_EXPOSE=hosted,direct
TERMINAY_APP_SERVER=https://app.terminay.com
TERMINAY_SESSION_SERVER=https://<session>.terminay.com
TERMINAY_DIRECT_ORIGIN=https://198.51.100.7:8443
TERMINAY_AGENT_INTEGRATION=enabled
TERMINAY_AI_PROVIDERS=disabled
TERMINAY_LOG_SINK=journal
TERMINAY_UI_BUNDLE=/opt/terminay/current/ui
TERMINAY_UI_RENDERER_DIRECTORY=/opt/terminay/current/ui
`,
	);
});

test('the health endpoint stays on loopback', () => {
	const values = parseEnvironmentFile(renderEnvironmentFile(configuration));
	assert.equal(values.TERMINAY_HEALTH_HOST, '127.0.0.1');
});

test('a direct origin is omitted rather than left empty when it is not set', () => {
	const { directOrigin, ...withoutOrigin } = configuration;
	const environment = renderEnvironmentFile(withoutOrigin);
	assert.doesNotMatch(environment, /TERMINAY_DIRECT_ORIGIN/u);
});

// @covers daemon-cli: Service unit and configuration
test('no secret is ever written to the environment file or the unit', () => {
	const environment = renderEnvironmentFile(configuration);
	const unit = renderUnit({
		sharedTmpSafe: true,
		layout: installLayout('system'),
		runAs: 'terminay',
		workingDirectory: '/var/lib/terminay',
	});
	// Comments are stripped first: the file says in prose that no secret
	// belongs in it, and that sentence must not read as a secret.
	const withoutComments = (text) =>
		text
			.split('\n')
			.filter((line) => !line.trimStart().startsWith('#'))
			.join('\n');
	for (const text of [environment, unit]) {
		assert.doesNotMatch(
			withoutComments(text),
			/passphrase|\bPIN\b|token|secret|private[-_ ]?key|host[-_ ]?key|device[-_ ]?key|credential/iu,
		);
	}
	// The pairing PIN variable was removed from the server outright; writing it
	// would make the service refuse to start.
	assert.doesNotMatch(environment, /TERMINAY_REMOTE_PAIRING_PIN/u);
});

test('an existing environment file is parsed so a reinstall can keep its server id', () => {
	const existing = renderEnvironmentFile({
		...configuration,
		serverId: 'paired-already',
	});
	const values = parseEnvironmentFile(existing);
	assert.equal(values.TERMINAY_SERVER_ID, 'paired-already');

	// Rewriting with the preserved id leaves the identity devices paired with
	// unchanged, which is the whole point of reading it back.
	const rewritten = renderEnvironmentFile({
		...configuration,
		serverId: values.TERMINAY_SERVER_ID,
		port: 9000,
	});
	assert.match(rewritten, /^TERMINAY_SERVER_ID=paired-already$/mu);
	assert.match(rewritten, /^TERMINAY_HTTP_PORT=9000$/mu);
});

test('comments and blank lines are ignored when parsing', () => {
	const values = parseEnvironmentFile(
		'# comment\n\nA=1\n  B=two words  \nnot-a-pair\n',
	);
	assert.deepEqual({ ...values }, { A: '1', B: 'two words' });
});

// @covers daemon-cli: The service environment names the renderer directory the server reads
test('the environment names both UI variables with one value', () => {
	const values = parseEnvironmentFile(renderEnvironmentFile(configuration));
	// Two settings that share a value: the local HTTP UI reads one, the archive
	// a paired device receives is built from the other.
	assert.equal(values.TERMINAY_UI_BUNDLE, '/opt/terminay/current/ui');
	assert.equal(
		values.TERMINAY_UI_RENDERER_DIRECTORY,
		'/opt/terminay/current/ui',
	);
});

test('the renderer directory is the variable the server actually reads', async () => {
	// The defect this guards was writing the workspace UI under a name nothing
	// read, so the server served a placeholder to every paired device. Read the
	// server source rather than trusting the name to stay put.
	const cli = await readFile(
		resolve(
			new URL('../../..', import.meta.url).pathname,
			'apps/terminay-server/src/cli.ts',
		),
		'utf8',
	);
	assert.match(
		cli,
		/process\.env\.TERMINAY_UI_RENDERER_DIRECTORY/u,
		'the server must read the variable the CLI writes for the hosted archive',
	);

	const environment = renderEnvironmentFile(configuration);
	assert.match(environment, /^TERMINAY_UI_RENDERER_DIRECTORY=/mu);
});

test('an install without the renderer directory would serve a placeholder', async () => {
	// Named for the symptom, so a future reader knows what removing it costs.
	const host = await readFile(
		resolve(
			new URL('../../..', import.meta.url).pathname,
			'apps/terminay-server/src/remote/hostedPairingHost.ts',
		),
		'utf8',
	);
	assert.match(host, /createMinimalUiArchive\(\)/u);
	assert.match(host, /Terminay workspace is connected\./u);
	// The fallback is reached only when getUiArchive is absent, which is exactly
	// what a missing renderer directory produces.
	assert.match(
		host,
		/options\.getUiArchive\s*\n?\s*\?\s*await options\.getUiArchive\(\)/u,
	);
});

// @covers daemon-cli: System-scope upgrade helper
test('the upgrade helper is a path unit that starts one fixed, root-owned command', () => {
	const layout = installLayout('system');
	assert.equal(
		renderUpgradePathUnit(layout),
		`[Unit]
Description=Terminay Server upgrade request
Documentation=https://terminay.com/docs/installation

[Path]
PathChanged=/var/lib/terminay-upgrade/request
Unit=terminay-upgrade.service

[Install]
WantedBy=multi-user.target
`,
	);
	assert.equal(
		renderUpgradeServiceUnit(layout),
		`[Unit]
Description=Terminay Server upgrade
Documentation=https://terminay.com/docs/installation
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
Group=root
Environment=TERMINAY_UPGRADE_HELPER=1
ExecStart=/opt/terminay/current/bin/terminay daemon upgrade --system
TimeoutStartSec=30min
StandardOutput=journal
StandardError=journal
`,
	);
});

// @covers daemon-cli: System-scope upgrade helper
test('the helper service takes nothing from the request: no reference, no flag, no file', () => {
	const layout = installLayout('system');
	const service = renderUpgradeServiceUnit(layout);
	const command = /^ExecStart=(.*)$/mu.exec(service)[1];
	// The whole command line, with nothing after the scope: the channel is the
	// recorded one and the release is whatever that channel's newest is.
	assert.equal(
		command,
		'/opt/terminay/current/bin/terminay daemon upgrade --system',
	);
	assert.doesNotMatch(command, /--allow-downgrade|%|\$|\{/u);
	// It never opens what the run-as account can write, and reads no
	// environment file that account could have influenced.
	assert.doesNotMatch(service, /terminay-upgrade\/request|\/var\/lib/u);
	assert.doesNotMatch(
		service,
		/EnvironmentFile=|ExecStartPre=|ExecStartPost=/u,
	);
	// Every file it executes is under the root-owned prefix.
	assert.ok(command.startsWith(`${layout.prefix}/`));
	assert.match(service, /^User=root$/mu);

	// The path unit only watches. systemd passes a path unit's trigger on as
	// nothing at all, and the unit names no specifier that would.
	const path = renderUpgradePathUnit(layout);
	assert.doesNotMatch(path, /%/u);
	assert.doesNotMatch(path, /ExecStart/u);
});

test('the request file is outside the data root and outside what root executes', () => {
	const layout = installLayout('system');
	const { requestDirectory, requestFile } = layout.upgradeHelper;
	assert.equal(requestFile, '/var/lib/terminay-upgrade/request');
	assert.ok(!requestDirectory.startsWith(`${layout.defaultDataRoot}/`));
	assert.notEqual(requestDirectory, layout.defaultDataRoot);
	assert.ok(!requestDirectory.startsWith(layout.prefix));
	assert.equal(
		layout.upgradeHelper.pathUnitPath,
		'/etc/systemd/system/terminay-upgrade.path',
	);
	assert.equal(
		layout.upgradeHelper.serviceUnitPath,
		'/etc/systemd/system/terminay-upgrade.service',
	);
});

// @covers daemon-cli: System-scope upgrade helper
test('a user-scope install has no upgrade helper', () => {
	const layout = installLayout('user', '/home/ada');
	assert.equal(layout.upgradeHelper, undefined);
	assert.throws(() => renderUpgradePathUnit(layout), /system-scope/u);
	assert.throws(() => renderUpgradeServiceUnit(layout), /system-scope/u);
});

// @covers daemon-cli: The unit's temporary-directory setting follows the active release
test('a release that may share /tmp runs without PrivateTmp, and an older one keeps it', () => {
	for (const scope of ['system', 'user']) {
		const base = {
			layout: installLayout(scope, '/home/ada'),
			runAs: 'ada',
			workingDirectory: '/home/ada',
		};
		// A private /tmp is deleted on every stop, and the terminals that
		// outlive the stop would keep the deleted one (ADR-0116).
		assert.doesNotMatch(
			renderUnit({ ...base, sharedTmpSafe: true }),
			/^PrivateTmp=/mu,
		);
		assert.match(
			renderUnit({ ...base, sharedTmpSafe: false }),
			/^NoNewPrivileges=true\nPrivateTmp=true\nStandardOutput=journal$/mu,
		);
	}
});

// @covers daemon-cli: The unit's temporary-directory setting follows the active release
test('a unit is changed only when its PrivateTmp does not match the release', () => {
	const base = {
		layout: installLayout('system'),
		runAs: 'terminay',
		workingDirectory: '/var/lib/terminay',
	};
	const shared = renderUnit({ ...base, sharedTmpSafe: true });
	const isolated = renderUnit({ ...base, sharedTmpSafe: false });

	assert.equal(unitMatchesRelease(shared, true), true);
	assert.equal(unitMatchesRelease(isolated, false), true);
	assert.equal(unitMatchesRelease(isolated, true), false);
	assert.equal(unitMatchesRelease(shared, false), false);

	assert.equal(
		unitForRelease(isolated, true),
		shared,
		'the line is removed and nothing else changes',
	);
	assert.equal(
		unitForRelease(shared, false),
		isolated,
		'the line comes back where it was',
	);
	assert.equal(
		unitForRelease(shared, true),
		shared,
		'a matching unit is returned as it was',
	);
	assert.equal(unitForRelease(isolated, false), isolated);

	// An operator's spelling still counts as private and is replaced for a safe release.
	const spelled = isolated.replace('PrivateTmp=true', 'PrivateTmp=yes');
	assert.equal(unitMatchesRelease(spelled, false), false);
	assert.equal(unitForRelease(spelled, true), shared);
});

test('the runbook unit agrees with the generated one about /tmp, the kill mode and isolation', async () => {
	const runbook = await readFile(
		resolve(
			new URL('../../..', import.meta.url).pathname,
			'docs/operations/standalone-server.md',
		),
		'utf8',
	);
	const listing = /```ini\n(\[Unit\][\s\S]*?)```/u.exec(runbook)?.[1];
	assert.ok(listing, 'the runbook shows a unit');
	assert.match(listing, /^KillMode=process$/mu);
	assert.doesNotMatch(listing, /^PrivateTmp=/mu);
	for (const line of ISOLATION_SYSTEM)
		assert.match(listing, new RegExp(`^${line}$`, 'mu'), line);
});
