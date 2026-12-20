import type { JsonValue } from '@terminay/protocol';
import {
	DEFAULT_SHELL_PROFILES_SETTINGS,
	shellProfilesSettingsAsJson,
} from '../shellProfiles/normalize.js';
import type { SettingsObject } from './types.js';

/** Defaults owned by Terminay Server. Device/rendering settings are excluded. */
export const DEFAULT_SERVER_SETTINGS: SettingsObject = {
	agentIntegration: { enabled: true, harnesses: {} },
	aiTabMetadata: {
		title: { provider: 'disabled', claudeCodeModel: '', codexModel: '' },
		note: { provider: 'disabled', claudeCodeModel: '', codexModel: '' },
	},
	activityIndicators: {
		amberDelaySeconds: 0,
		greenDelaySeconds: 1,
		showActiveTabs: true,
		showFinishedTabs: true,
		signalDetection: true,
		progressStaleSeconds: 15,
		tabSwitchSuppressionSeconds: 1,
	},
	autoCloseTerminalOnExitZero: false,
	// On: a terminal that creates a worktree is moved into that worktree's
	// folder. Off: the folder offers the move instead.
	moveTerminalsIntoNewWorktreeFolders: true,
	keepTerminalsAfterQuit: '5m',
	// On: a program names its tab with OSC 0 / OSC 2. A name a person gave
	// the tab always wins.
	programSetTabTitles: true,
	// The Home overview layout; empty is the default layout (ADR-0101).
	homeDashboard: { widgets: [] },
	// On: new zsh, bash, fish, and PowerShell terminals load Terminay's shell
	// integration after the user's own startup files (ADR-0082).
	shellIntegration: true,
	convertEol: false,
	// Off: the server records nothing and its clients report nothing (ADR-0224).
	diagnostics: { enabled: false },
	dictation: {
		endpointUrl: '',
		customModel: '',
		bypassTlsVerification: false,
		enabled: true,
		provider: 'openai',
		model: 'gpt-4o-transcribe',
		language: 'en',
		prompt: '',
		silenceStopSeconds: 5,
		maxDurationSeconds: 60,
	},
	disableStdin: false,
	fileViewer: {
		customFileExtensions: [],
		diffLayout: 'side-by-side',
		folderTaskIgnoredDirectories:
			'.git\n.hg\n.svn\nnode_modules\nbower_components\ndist\nbuild\nout\n.next\n.nuxt\n.cache\ncoverage\ntarget\nvendor\n.venv\nvenv\n__pycache__',
		refreshIntervalSeconds: 5,
	},
	gitPushAgent: {
		provider: 'disabled',
		claudeCodeModel: '',
		codexModel: '',
		prompt: '',
	},
	pixel: {
		enabled: false,
		provider: 'unset',
	},
	terminayMcp: {
		enabled: true,
		permissions: {
			terminalsRead: 'allow',
			terminalsManage: 'allow',
			automationsRead: 'allow',
			automationsManage: 'ask',
			projectsWindows: 'allow',
			settingsRead: 'allow',
			settingsChange: 'ask',
			workflowTemplates: 'ask',
			appWindows: 'allow',
			notifications: 'allow',
			connectedServerTools: 'allow',
			serverDesktop: 'ask',
			windowMessages: 'allow',
		},
	},
	ignoreBracketedPasteMode: false,
	macros: {
		maxSteps: 256,
		maxFields: 128,
		maxOutputBytes: 131072,
		maxDelayMs: 300000,
		maxConcurrentRuns: 4,
		disconnectPolicy: 'cancel',
	},
	remoteAccess: {
		// Off: no connection timing sample is kept (connection.metrics.v1).
		connectionMetrics: false,
		exposeOnStartup: false,
		appServer: 'https://app.terminay.com',
		sessionServer: 'https://<session>.terminay.com',
		webRtcIceServers: 'stun:stun.l.google.com:19302',
	},
	recording: {
		captureInput: false,
		directory: '~/Documents/TerminaySessions',
		openTimelineAfterSaving: false,
		recordNewTerminals: false,
		sensitiveInputPolicy: 'drop',
	},
	rightClickSelectsWord: false,
	scrollback: 5000,
	scrollOnEraseInDisplay: false,
	scrollOnUserInput: true,
	scrollSensitivity: 1,
	smoothScrollDuration: 0,
	shell: { program: '', startupMode: 'auto', extraArgs: '' },
	shellProfiles: shellProfilesSettingsAsJson(DEFAULT_SHELL_PROFILES_SETTINGS),
	tabStopWidth: 8,
	wordSeparator: ' ()[]{}\',"`',
};

export const defaultServerSettings = DEFAULT_SERVER_SETTINGS;

export function cloneDefaultServerSettings(): SettingsObject {
	return structuredClone(DEFAULT_SERVER_SETTINGS) as SettingsObject;
}

export function isJsonValue(value: unknown): value is JsonValue {
	if (value === null || typeof value === 'string' || typeof value === 'boolean')
		return true;
	if (typeof value === 'number') return Number.isFinite(value);
	if (Array.isArray(value)) return value.every(isJsonValue);
	if (typeof value === 'object')
		return Object.values(value as Record<string, unknown>).every(isJsonValue);
	return false;
}
