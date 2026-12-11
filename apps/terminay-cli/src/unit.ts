import {
	DESKTOP_SETUP_SERVICE_UNIT_NAME,
	INSTALL_LATEST_SERVICE_UNIT_NAME,
	type InstallLayout,
	UPGRADE_SERVICE_UNIT_NAME,
} from './layout.js';
import type { InstallScope } from './args.js';
import { DESKTOP_SETUP_HELPER_ENVIRONMENT } from './desktop.js';

/**
 * Which helper pair a unit belongs to: `upgrade` only ever moves forward;
 * `install-latest` installs the channel's newest release in either direction
 * (ADR-0117). Each has its own request file and its own fixed command line.
 */
export type UpgradeHelperKind = 'upgrade' | 'install-latest';

/**
 * The unit and environment file the installer writes.
 *
 * Both are generated from these templates on every install and upgrade, with
 * one exception: the server id is written once and never rewritten, because it
 * is the identity paired devices know the machine by. Rewriting it on upgrade
 * would silently unpair every device.
 *
 * Neither file ever carries a vault passphrase, a device key, or pairing
 * material. Those live in the data root, which is the trust boundary; a unit
 * file is world-readable on most systems and an environment file is visible to
 * anything that can read the service's configuration.
 */

export interface ServiceConfiguration {
	readonly serverId: string;
	readonly dataRoot: string;
	readonly projectRoot: string;
	readonly port: number;
	readonly healthPort: number;
	readonly expose: string;
	readonly appServer: string;
	readonly sessionServer: string;
	readonly publicHost?: string;
	readonly directOrigin?: string;
	readonly advertiseAddress?: string;
	readonly uiBundle: string;
}

export function renderEnvironmentFile(
	configuration: ServiceConfiguration,
): string {
	const lines = [
		'# Written by `terminay daemon install`. Edit and restart the service to change it.',
		'# No passphrase, device key, or pairing token belongs in this file.',
		`TERMINAY_SERVER_ID=${configuration.serverId}`,
		`TERMINAY_DATA_ROOT=${configuration.dataRoot}`,
		`TERMINAY_PROJECT_ROOT=${configuration.projectRoot}`,
		'TERMINAY_HTTP_HOST=0.0.0.0',
		`TERMINAY_HTTP_PORT=${configuration.port}`,
		// Health and readiness stay on loopback: they are an operator surface,
		// not part of what the server exposes to devices.
		'TERMINAY_HEALTH_HOST=127.0.0.1',
		`TERMINAY_HEALTH_PORT=${configuration.healthPort}`,
		`TERMINAY_EXPOSE=${configuration.expose}`,
		`TERMINAY_APP_SERVER=${configuration.appServer}`,
		`TERMINAY_SESSION_SERVER=${configuration.sessionServer}`,
		...(configuration.publicHost === undefined
			? []
			: [`TERMINAY_PUBLIC_HOST=${configuration.publicHost}`]),
		...(configuration.directOrigin === undefined
			? []
			: [`TERMINAY_DIRECT_ORIGIN=${configuration.directOrigin}`]),
		// Written even when empty: an empty variable is how a cleared address
		// reaches the server, and it reads as unset there.
		...(configuration.advertiseAddress === undefined
			? []
			: [
					`TERMINAY_WEBRTC_ADVERTISE_ADDRESS=${configuration.advertiseAddress}`,
				]),
		'TERMINAY_AGENT_INTEGRATION=enabled',
		'TERMINAY_AI_PROVIDERS=disabled',
		'TERMINAY_LOG_SINK=journal',
		// Two settings that happen to share a value. The local HTTP UI reads
		// TERMINAY_UI_BUNDLE; the archive a paired device receives is built from
		// TERMINAY_UI_RENDERER_DIRECTORY. Writing only the first leaves a server
		// that pairs successfully and then serves a placeholder workspace.
		`TERMINAY_UI_BUNDLE=${configuration.uiBundle}`,
		`TERMINAY_UI_RENDERER_DIRECTORY=${configuration.uiBundle}`,
	];
	return `${lines.join('\n')}\n`;
}

/**
 * Parse an existing environment file so a reinstall can keep the values it is
 * not being asked to change — the server id above all.
 */
export function parseEnvironmentFile(
	contents: string,
): Readonly<Record<string, string>> {
	const values: Record<string, string> = {};
	for (const line of contents.split('\n')) {
		const trimmed = line.trim();
		if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
		const equals = trimmed.indexOf('=');
		if (equals <= 0) continue;
		values[trimmed.slice(0, equals)] = trimmed.slice(equals + 1);
	}
	return Object.freeze(values);
}

/**
 * Set or remove one variable in an existing environment file, leaving every
 * other line as it was.
 *
 * The file is documented as editable, so an upgrade that only needs to change
 * one value edits that value rather than regenerating the file and discarding
 * whatever the operator put there.
 */
export function withEnvironmentValue(
	contents: string,
	key: string,
	value: string | undefined,
): string {
	const lines = contents.split('\n');
	const kept = lines.filter((line) => !line.trimStart().startsWith(`${key}=`));
	if (value === undefined) {
		return kept.join('\n');
	}
	// Appended before the trailing blank the file ends with, so the result keeps
	// exactly one terminating newline.
	const trailing =
		kept.length > 0 && kept[kept.length - 1] === '' ? kept.pop() : undefined;
	kept.push(`${key}=${value}`);
	if (trailing !== undefined) kept.push(trailing);
	return kept.join('\n');
}

export interface UnitConfiguration {
	readonly layout: InstallLayout;
	readonly runAs: string;
	readonly workingDirectory: string;
	/**
	 * Whether the release the unit starts keeps its scratch files safe in a
	 * shared temporary directory (its manifest's `sharedTmpSafe`). Only such a
	 * release runs without `PrivateTmp`.
	 */
	readonly sharedTmpSafe: boolean;
}

/**
 * `PrivateTmp=true` gives each run of the service its own `/tmp`, and systemd
 * deletes it when that run stops. Terminal sessions outlive the run that
 * started them (`KillMode=process`, ADR-0035), so every shell, and every shell
 * started later by the same session holder, would be left with a `/tmp` that
 * no longer exists. A release that keeps its scratch files safe in a shared
 * temporary directory (ADR-0116) therefore runs without it. An older release
 * wrote clipboard images to a fixed shared path, so it keeps the private one.
 */
export const UNIT_PRIVATE_TMP_LINE = 'PrivateTmp=true';

/** The unit with `PrivateTmp` set as the release requires, otherwise unchanged. */
export function withPrivateTmp(unit: string, privateTmp: boolean): string {
	const lines = unit.split('\n');
	const kept = lines.filter((line) => !/^PrivateTmp=/u.test(line.trim()));
	if (privateTmp) {
		const anchor = kept.findIndex(
			(line) => line.trim() === 'NoNewPrivileges=true',
		);
		const at =
			anchor >= 0
				? anchor + 1
				: Math.max(
						0,
						kept.findIndex((line) => line.trim().startsWith('StandardOutput=')),
					);
		kept.splice(at, 0, UNIT_PRIVATE_TMP_LINE);
	}
	return kept.join('\n');
}

/** Whether a unit already has `PrivateTmp` as the release requires. */
export function unitMatchesRelease(
	unit: string,
	sharedTmpSafe: boolean,
): boolean {
	const privateLines = unit
		.split('\n')
		.filter((line) => /^PrivateTmp=/u.test(line.trim()));
	return sharedTmpSafe
		? privateLines.length === 0
		: privateLines.length === 1 &&
				privateLines[0]?.trim() === UNIT_PRIVATE_TMP_LINE;
}

/** The unit as the release requires: unchanged when it already matches. */
export function unitForRelease(unit: string, sharedTmpSafe: boolean): string {
	return unitMatchesRelease(unit, sharedTmpSafe)
		? unit
		: withPrivateTmp(unit, !sharedTmpSafe);
}

/**
 * Stopping the unit signals the server process only. Terminal sessions live in
 * a detached session holder (ADR-0035) inside the unit's control group, and the
 * default kill mode would end it, and every shell with it, on each stop,
 * restart, and upgrade. The server ends its own other children as it shuts
 * down, and each of them also exits when the server goes away.
 */
export const UNIT_KILL_MODE_LINE = 'KillMode=process';

/**
 * Add the kill mode to a unit written before it existed. Returns the unit
 * unchanged when it already names one, so an operator's own choice stands.
 */
export function withUnitKillMode(unit: string): string {
	if (/^KillMode=/mu.test(unit)) return unit;
	if (!/^KillSignal=SIGTERM$/mu.test(unit)) return unit;
	return unit.replace(
		/^KillSignal=SIGTERM$/mu,
		`KillSignal=SIGTERM\n${UNIT_KILL_MODE_LINE}`,
	);
}

/**
 * Keep the server apart from the work its terminals do (ADR-0194).
 *
 * - `OOMPolicy=continue`: the kernel ending a process a terminal started is
 *   logged, and the service keeps running. The default stops the whole unit.
 * - `OOMScoreAdjust=-500` (system scope only): the server and its session
 *   holders are chosen after ordinary processes; terminals reset theirs to 0.
 *   A user's service manager cannot lower it, and the unit would not start.
 * - `Delegate=` with `DelegateSubgroup=server`: the server owns its control
 *   group and puts holders and each terminal in their own groups below it.
 * - `CPUWeight=1000`: the unit is not starved by containers under contention;
 *   inside it, the server and holders outweigh terminals.
 */
export function unitIsolationLines(scope: InstallScope): readonly string[] {
	return [
		'OOMPolicy=continue',
		...(scope === 'system' ? ['OOMScoreAdjust=-500'] : []),
		'Delegate=cpu memory pids',
		'DelegateSubgroup=server',
		'CPUWeight=1000',
	];
}

/**
 * Add each isolation directive a unit lacks, after its kill mode. A directive
 * the unit already names keeps its value, so an operator's choice stands.
 * Returns the unit unchanged when nothing is missing, or when it has no kill
 * mode line to anchor on (repair that first).
 */
export function withServerIsolation(unit: string, scope: InstallScope): string {
	const anchor = /^KillMode=.*$/mu.exec(unit);
	if (anchor === null) return unit;
	// An operator who turned delegation off gets no subgroup to go with it.
	const delegationOff = /^Delegate=(no|false|0|off)\s*$/imu.test(unit);
	const missing = unitIsolationLines(scope).filter((line) => {
		const key = line.slice(0, line.indexOf('=') + 1);
		if (key === 'DelegateSubgroup=' && delegationOff) return false;
		return !new RegExp(`^${key}`, 'mu').test(unit);
	});
	if (missing.length === 0) return unit;
	const at = anchor.index + anchor[0].length;
	return `${unit.slice(0, at)}\n${missing.join('\n')}${unit.slice(at)}`;
}

/** What {@link withUnitSafety} changed, for the operator's message. */
export interface UnitSafetyRepair {
	readonly unit: string;
	readonly killMode: boolean;
	readonly isolation: boolean;
}

/**
 * The kill mode, then the isolation directives, each added only when
 * missing. Both are repaired before a stop, so the stop already honours them.
 */
export function withUnitSafety(
	unit: string,
	scope: InstallScope,
): UnitSafetyRepair {
	const killed = withUnitKillMode(unit);
	const isolated = withServerIsolation(killed, scope);
	return {
		unit: isolated,
		killMode: killed !== unit,
		isolation: isolated !== killed,
	};
}

/** The operator's line for a {@link withUnitSafety} repair, if any. */
export function unitSafetyMessages(repair: UnitSafetyRepair): string[] {
	return [
		...(repair.killMode
			? ['Updated the service unit so terminals keep running across restarts.']
			: []),
		...(repair.isolation
			? [
					'Updated the service unit so a terminal that runs out of memory cannot stop the server.',
				]
			: []),
	];
}

export function renderUnit(configuration: UnitConfiguration): string {
	const { layout } = configuration;
	// System scope names the account explicitly; a user unit already runs as
	// its owner, and User=/Group= are rejected there.
	const account =
		layout.scope === 'system'
			? [`User=${configuration.runAs}`, `Group=${configuration.runAs}`]
			: [];
	return `[Unit]
Description=Terminay Server
Documentation=https://terminay.com/docs/installation
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
${account.join('\n')}${account.length > 0 ? '\n' : ''}WorkingDirectory=${configuration.workingDirectory}
EnvironmentFile=${layout.environmentFile}
ExecStart=${layout.currentLink}/bin/terminay-server
Restart=on-failure
RestartSec=5s
KillSignal=SIGTERM
${UNIT_KILL_MODE_LINE}
${unitIsolationLines(layout.scope).join('\n')}
TimeoutStopSec=15s
NoNewPrivileges=true
${configuration.sharedTmpSafe ? '' : `${UNIT_PRIVATE_TMP_LINE}\n`}StandardOutput=journal
StandardError=journal

[Install]
WantedBy=${layout.scope === 'system' ? 'multi-user.target' : 'default.target'}
`;
}

/**
 * Set on the oneshot so the upgrade it runs knows it is the helper's own
 * process, and leaves the helper's units exactly as they are while they run.
 */
export const UPGRADE_HELPER_ENVIRONMENT = 'TERMINAY_UPGRADE_HELPER';

/**
 * The system-scope upgrade helper (see `UpgradeHelperLayout`).
 *
 * A system service runs as an unprivileged account with no new privileges, so
 * it can neither stop its own unit nor write the prefix. It can change one
 * file, and systemd, as root, answers that change by starting a unit whose
 * command line is fixed here. The path unit watches for a change; it never
 * passes the file on, and the service never opens it, so nothing the run-as
 * account writes can choose what is installed.
 */
export function renderUpgradePathUnit(
	layout: InstallLayout,
	kind: UpgradeHelperKind = 'upgrade',
): string {
	const helper = requireHelper(layout);
	const latest = kind === 'install-latest';
	return `[Unit]
Description=Terminay Server ${latest ? 'install-latest' : 'upgrade'} request
Documentation=https://terminay.com/docs/installation

[Path]
PathChanged=${latest ? helper.latestRequestFile : helper.requestFile}
Unit=${latest ? INSTALL_LATEST_SERVICE_UNIT_NAME : UPGRADE_SERVICE_UNIT_NAME}

[Install]
WantedBy=multi-user.target
`;
}

export function renderUpgradeServiceUnit(
	layout: InstallLayout,
	kind: UpgradeHelperKind = 'upgrade',
): string {
	requireHelper(layout);
	// No reference and no flag beyond the scope: the upgrade follows the
	// recorded channel and verifies the release signature, exactly as an
	// operator's own `daemon upgrade --system` does. The upgrade pair refuses
	// to move backwards; the install-latest pair's one fixed extra flag lets it
	// install the channel's newest release when that is older (ADR-0117).
	const latest = kind === 'install-latest';
	return `[Unit]
Description=Terminay Server ${latest ? 'install latest on channel' : 'upgrade'}
Documentation=https://terminay.com/docs/installation
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
Group=root
Environment=${UPGRADE_HELPER_ENVIRONMENT}=1
ExecStart=${layout.currentLink}/bin/terminay daemon upgrade --system${latest ? ' --allow-downgrade' : ''}
TimeoutStartSec=30min
StandardOutput=journal
StandardError=journal
`;
}

/** A desktop-setup run is given this long to start and finish. */
export const DESKTOP_SETUP_DEADLINE = '20min';

/**
 * The desktop-setup helper: the same arrangement as the upgrade helper, for
 * installing what the server desktop needs. The path unit watches a file the
 * run-as account can change; the service runs one fixed command as root and
 * never reads that file, so its content chooses nothing.
 */
export function renderDesktopSetupPathUnit(layout: InstallLayout): string {
	const helper = requireHelper(layout);
	return `[Unit]
Description=Terminay Server desktop setup request
Documentation=https://terminay.com/docs/installation

[Path]
PathChanged=${helper.desktopRequestFile}
Unit=${DESKTOP_SETUP_SERVICE_UNIT_NAME}

[Install]
WantedBy=multi-user.target
`;
}

export function renderDesktopSetupServiceUnit(layout: InstallLayout): string {
	requireHelper(layout);
	// The run lasts at least ten seconds (`HELPER_MINIMUM_RUN_MS`), and a
	// oneshot that is running is not started again, so touching the trigger
	// in a loop starts it a few times a minute at most. The start limit is
	// the backstop behind that, set where an honest caller never reaches it.
	return `[Unit]
Description=Terminay Server desktop setup
Documentation=https://terminay.com/docs/installation
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=10min
StartLimitBurst=60

[Service]
Type=oneshot
User=root
Group=root
Environment=${DESKTOP_SETUP_HELPER_ENVIRONMENT}=1
ExecStart=${layout.currentLink}/bin/terminay daemon desktop install
TimeoutStartSec=${DESKTOP_SETUP_DEADLINE}
RuntimeDirectory=terminay-desktop-setup
RuntimeDirectoryMode=0755
RuntimeDirectoryPreserve=yes
StandardOutput=journal
StandardError=journal
`;
}

function requireHelper(layout: InstallLayout) {
	if (layout.upgradeHelper === undefined)
		throw new Error('only a system-scope install has an upgrade helper');
	return layout.upgradeHelper;
}
