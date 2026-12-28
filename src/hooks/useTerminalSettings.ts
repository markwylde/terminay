import type { SettingsClient } from '@terminay/client-core';
import { type JsonValue } from '@terminay/protocol';
import { createContext, createElement, type ReactNode, useContext, useEffect, useState } from 'react';
import { updateDeviceTerminalSettings } from '../host/nativeActions';
import { subscribeDeviceTerminalSettings } from '../host/nativeEvents';
import { syncAppearance } from '../shared/appearance';
import {
	defaultTerminalSettings,
	normalizeAppearance,
	normalizeTerminalSettings,
	selectDeviceTerminalSettings,
} from '../terminalSettings';
import type { AppearanceSetting, TerminalSettings } from '../types/settings';

export interface TerminalSettingsClient {
	get<T = JsonValue>(): Promise<T>;
	update<T = JsonValue>(settings: JsonValue): Promise<T>;
	reset<T = JsonValue>(): Promise<T>;
	onChanged(listener: (settings: JsonValue) => void): () => void;
	/**
	 * Writes only one place's settings: `device` touches only this device's
	 * store and sends the server nothing; `server` commits only server-owned
	 * settings and leaves the device's untouched (ADR-0115).
	 */
	updatePlace?<T = JsonValue>(place: SettingsPlace, settings: JsonValue): Promise<T>;
	/** Resets only one place's settings to their defaults. */
	resetPlace?<T = JsonValue>(place: SettingsPlace): Promise<T>;
	/** The effective settings from this device's store alone, without asking
	 * the server: what device pages show while the server cannot answer. */
	getDevice?<T = JsonValue>(): Promise<T>;
}

export type SettingsPlace = 'device' | 'server';

const TerminalSettingsClientContext = createContext<TerminalSettingsClient | undefined>(undefined);

export function TerminalSettingsClientProvider({
	children,
	client,
}: Readonly<{ children: ReactNode; client: TerminalSettingsClient }>) {
	return createElement(TerminalSettingsClientContext.Provider, { value: client }, children);
}

/** The settings client, or undefined outside a settings provider. */
export function useOptionalTerminalSettingsClient(): TerminalSettingsClient | undefined {
	return useContext(TerminalSettingsClientContext);
}

export function useTerminalSettingsClient(): TerminalSettingsClient {
	const client = useContext(TerminalSettingsClientContext);
	if (client === undefined) {
		throw new Error('Terminal settings client is unavailable');
	}
	return client;
}

/** What this device's host last told any client here. A Desktop host keeps
 * these itself, so a client made later has nowhere else to read them. */
let latestDeviceSettings: JsonValue | undefined;

export function createServerTerminalSettingsClient(
	client: SettingsClient,
	/** `serverAway`: the server has no connection, so device changes are told
	 * from the device's own settings. */
	options: Readonly<{ serverAway?: boolean }> = {},
): TerminalSettingsClient {
	let connectionHostSettings =
		(hasNativeSettingsHost() ? latestDeviceSettings : undefined) ??
		readConnectionHostSettings();
	let lastServerState: JsonValue | null = null;
	/** The newest server revision seen, so a slower read cannot roll state back. */
	let lastServerRevision: number | undefined;
	/** Whether a server change event has already been applied. */
	let observedChangeEvent = false;
	// A change event can arrive before the initial read resolves. Recording an
	// older revision would roll settings back to state the server has already
	// replaced, so the newest revision wins.
	const observeServerState = (state: JsonValue): boolean => {
		const revision = serverRevision(state);
		if (
			revision !== undefined &&
			lastServerRevision !== undefined &&
			revision < lastServerRevision
		) {
			return false;
		}
		lastServerState = state;
		// A state without a revision cannot lower the newest one seen, or a
		// later older state would slip through the guard.
		if (revision !== undefined) lastServerRevision = revision;
		return true;
	};
	const currentServerState = (): JsonValue => lastServerState as JsonValue;
	const effectiveSettings = (server: JsonValue) =>
		normalizeTerminalSettings(
			mergeSettings(
				mergeSettings(defaultTerminalSettings, serverSettings(server)),
				connectionHostSettings,
			),
		);
	// The device's own values over the last server state seen, or over the
	// defaults when the server has not answered: no server round trip.
	const deviceEffectiveSettings = () =>
		lastServerState === null
			? normalizeTerminalSettings(mergeSettings(defaultTerminalSettings, connectionHostSettings))
			: effectiveSettings(lastServerState);
	return {
		async get<T>() {
			let state: JsonValue;
			try {
				state = await client.get<JsonValue>();
			} catch (cause) {
				// A change event that already applied leaves the settings
				// current; a failed read is not a reason to report an error
				// over it.
				if (!observedChangeEvent) throw cause;
				return effectiveSettings(currentServerState()) as T;
			}
			observeServerState(state);
			return effectiveSettings(currentServerState()) as T;
		},
		async update<T>(settings: JsonValue) {
			// What belongs to this device is handed to the host before anything
			// is asked of the server, in the same turn as the interaction. A
			// column hidden a moment before the window reloads or closes is then
			// still hidden afterwards, whatever the server round trip takes.
			const selectedDeviceSettings = selectConnectionHostSettings(settings);
			const deviceWrite = updateDeviceTerminalSettings(selectedDeviceSettings);
			if (!hasNativeSettingsHost())
				writeConnectionHostSettings(selectedDeviceSettings);
			const current = serverSettings(await client.get<JsonValue>());
			const serverUpdate = selectServerSettings(settings, current);
			connectionHostSettings = latestDeviceSettings =
					(await deviceWrite) ?? selectedDeviceSettings;
			if (!hasNativeSettingsHost())
				writeConnectionHostSettings(connectionHostSettings);
			observeServerState(await client.update<JsonValue>(serverUpdate));
			const state = serverSettings(currentServerState());
			return normalizeTerminalSettings(
				mergeSettings(mergeSettings(defaultTerminalSettings, state), connectionHostSettings),
			) as T;
		},
		async updatePlace<T>(place: SettingsPlace, settings: JsonValue) {
			if (place === 'device') {
				const selectedDeviceSettings = selectConnectionHostSettings(settings);
				const deviceWrite = updateDeviceTerminalSettings(selectedDeviceSettings);
				if (!hasNativeSettingsHost())
					writeConnectionHostSettings(selectedDeviceSettings);
				connectionHostSettings = latestDeviceSettings =
					(await deviceWrite) ?? selectedDeviceSettings;
				if (!hasNativeSettingsHost())
					writeConnectionHostSettings(connectionHostSettings);
				return deviceEffectiveSettings() as T;
			}
			const current = serverSettings(await client.get<JsonValue>());
			observeServerState(await client.update<JsonValue>(
				selectServerSettings(settings, current),
			));
			return effectiveSettings(currentServerState()) as T;
		},
		async resetPlace<T>(place: SettingsPlace) {
			if (place === 'device') {
				const defaultDeviceSettings = selectConnectionHostSettings(
					defaultTerminalSettings as unknown as JsonValue,
				);
				connectionHostSettings = latestDeviceSettings =
					(await updateDeviceTerminalSettings(defaultDeviceSettings)) ??
					defaultDeviceSettings;
				if (!hasNativeSettingsHost())
					writeConnectionHostSettings(connectionHostSettings);
				return deviceEffectiveSettings() as T;
			}
			observeServerState(await client.reset<JsonValue>());
			return effectiveSettings(currentServerState()) as T;
		},
		async getDevice<T>() {
			return deviceEffectiveSettings() as T;
		},
		async reset<T>() {
			const defaultDeviceSettings = selectConnectionHostSettings(
				defaultTerminalSettings as unknown as JsonValue,
			);
			connectionHostSettings = latestDeviceSettings =
				(await updateDeviceTerminalSettings(defaultDeviceSettings)) ?? {};
			if (!hasNativeSettingsHost())
				writeConnectionHostSettings(connectionHostSettings);
			observeServerState(await client.reset<JsonValue>());
			const state = serverSettings(currentServerState());
			return normalizeTerminalSettings(mergeSettings(defaultTerminalSettings, state)) as T;
		},
		onChanged: (listener) => {
			const stopServer = client.onChanged((state) => {
				if (!observeServerState(state)) return;
				observedChangeEvent = true;
				listener(effectiveSettings(state) as unknown as JsonValue);
			});
			const emitDeviceSettings = (settings: JsonValue) => {
				connectionHostSettings = settings;
				latestDeviceSettings = settings;
				// The appearance is the device's alone: it applies at once,
				// whether or not the server answers.
				syncAppearance(appearanceOf(settings));
				const emit = async () => {
					if (options.serverAway) {
						listener(deviceEffectiveSettings() as unknown as JsonValue);
						return;
					}
					if (lastServerState === null) {
						try {
							observeServerState(await client.get<JsonValue>());
						} catch {
							// The server is out of reach. The appearance has already
							// applied; nothing else is reported as loaded settings.
							return;
						}
					}
					listener(effectiveSettings(currentServerState()) as unknown as JsonValue);
				};
				void emit().catch(() => {
					// The selected-server subscription owns availability reporting.
				});
			};
			const stopDevice = subscribeDeviceTerminalSettings(emitDeviceSettings);
			const onStorage = (event: StorageEvent) => {
				if (event.key !== CONNECTION_HOST_SETTINGS_KEY) return;
				emitDeviceSettings(parseConnectionHostSettings(event.newValue));
			};
			if (typeof window !== 'undefined' && !hasNativeSettingsHost())
				window.addEventListener('storage', onStorage);
			// A write in this document fires no storage event here, so it is
			// handed to this document's listeners directly.
			sameDocumentDeviceListeners.add(emitDeviceSettings);
			return () => {
				sameDocumentDeviceListeners.delete(emitDeviceSettings);
				stopServer();
				stopDevice();
				if (typeof window !== 'undefined' && !hasNativeSettingsHost())
					window.removeEventListener('storage', onStorage);
			};
		},
	};
}

const CONNECTION_HOST_SETTINGS_KEY = 'terminay.connection-host-settings.v1';

/** Device-settings listeners in this document, told of this document's own writes. */
const sameDocumentDeviceListeners = new Set<(settings: JsonValue) => void>();

function selectConnectionHostSettings(value: JsonValue): JsonValue {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TypeError('Settings must be objects.');
	return selectDeviceTerminalSettings(
		normalizeTerminalSettings(value),
	) as JsonValue;
}

function readConnectionHostSettings(): JsonValue {
	if (typeof window === 'undefined') return {};
	try {
		return parseConnectionHostSettings(window.localStorage.getItem(CONNECTION_HOST_SETTINGS_KEY));
	} catch {
		return {};
	}
}

function parseConnectionHostSettings(value: string | null): JsonValue {
	if (value === null) return {};
	try {
		const parsed = JSON.parse(value) as unknown;
		return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
			? (parsed as JsonValue)
			: {};
	} catch {
		return {};
	}
}

function writeConnectionHostSettings(settings: JsonValue): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(
			CONNECTION_HOST_SETTINGS_KEY,
			JSON.stringify(settings),
		);
	} catch {
		// An unavailable host store must not prevent selected-server settings writes.
	}
	for (const listener of sameDocumentDeviceListeners) listener(settings);
}

function hasNativeSettingsHost(): boolean {
	return typeof window !== 'undefined' && window.terminayHost !== undefined;
}

/** Server settings whose keys are data, not schema: the whole map is sent,
 * because the current value's keys cannot say which new ones are allowed. */
const OPEN_SERVER_SETTING_MAPS = new Set(['agentIntegration.harnesses']);

function selectServerSettings(
	value: JsonValue,
	shape: JsonValue,
	path = '',
): JsonValue {
	if (
		typeof value !== 'object' ||
		value === null ||
		Array.isArray(value) ||
		typeof shape !== 'object' ||
		shape === null ||
		Array.isArray(shape)
	)
		throw new TypeError('Settings must be objects.');
	return Object.fromEntries(
		Object.entries(shape).flatMap(([key, childShape]) => {
			const child = value[key];
			if (child === undefined) return [];
			if (
				typeof childShape === 'object' &&
				childShape !== null &&
				!Array.isArray(childShape) &&
				!OPEN_SERVER_SETTING_MAPS.has(`${path}${key}`) &&
				typeof child === 'object' &&
				child !== null &&
				!Array.isArray(child)
			)
				return [[key, selectServerSettings(child, childShape, `${path}${key}.`)]];
			return [[key, child]];
		}),
	) as JsonValue;
}

/** The revision the server attached to a settings state, when it carries one. */
function serverRevision(value: JsonValue): number | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		return undefined;
	const revision = (value as { revision?: unknown }).revision;
	return typeof revision === 'number' ? revision : undefined;
}

function serverSettings(value: JsonValue): JsonValue {
	if (
		typeof value !== 'object' ||
		value === null ||
		Array.isArray(value) ||
		typeof value.settings !== 'object' ||
		value.settings === null ||
		Array.isArray(value.settings)
	)
		throw new TypeError('The server returned an invalid settings state.');
	return value.settings;
}

function mergeSettings(
	device: TerminalSettings,
	server: JsonValue,
): TerminalSettings {
	if (typeof server !== 'object' || server === null || Array.isArray(server)) {
		throw new TypeError('The server returned invalid settings.');
	}
	const merge = (base: unknown, patch: unknown): unknown => {
		if (
			typeof base !== 'object' ||
			base === null ||
			Array.isArray(base) ||
			typeof patch !== 'object' ||
			patch === null ||
			Array.isArray(patch)
		)
			return patch;
		const result = { ...(base as Record<string, unknown>) };
		for (const [key, value] of Object.entries(patch)) {
			result[key] = merge(result[key], value);
		}
		return result;
	};
	return normalizeTerminalSettings(merge(device, server));
}

export function useOptionalTerminalSettings(override?: TerminalSettingsClient) {
	const injectedClient = useContext(TerminalSettingsClientContext);
	return useTerminalSettingsState(override ?? injectedClient);
}

export function useTerminalSettings(override?: TerminalSettingsClient) {
	const injectedClient = useContext(TerminalSettingsClientContext);
	const settingsClient = override ?? injectedClient;
	if (settingsClient === undefined) {
		throw new Error('Terminal settings client is unavailable');
	}
	const state = useTerminalSettingsState(settingsClient);
	return { ...state, settingsClient };
}

function useTerminalSettingsState(settingsClient: TerminalSettingsClient | undefined) {
	const [settings, setSettings] = useState<TerminalSettings>(
		defaultTerminalSettings,
	);
	const [isLoading, setIsLoading] = useState(settingsClient !== undefined);
	const [error, setError] = useState<Error | null>(null);
	/** The client `settings` were last read from. */
	const [readFrom, setReadFrom] = useState<TerminalSettingsClient>();

	useEffect(() => {
		if (settingsClient === undefined) {
			setSettings(defaultTerminalSettings);
			setError(null);
			setIsLoading(false);
			return;
		}

		let isMounted = true;

		void settingsClient.get<TerminalSettings>().then((nextSettings) => {
			if (!isMounted) {
				return;
			}

			setSettings(nextSettings);
			setReadFrom(settingsClient);
			setError(null);
			setIsLoading(false);
		}).catch((cause: unknown) => {
			if (!isMounted) return;
			setError(cause instanceof Error ? cause : new Error(String(cause)));
			setIsLoading(false);
		});

		const unsubscribe = settingsClient.onChanged((nextSettings) => {
			setSettings(nextSettings as unknown as TerminalSettings);
			setReadFrom(settingsClient);
			setError(null);
			setIsLoading(false);
		});

		return () => {
			isMounted = false;
			unsubscribe();
		};
	}, [settingsClient]);

	// Every window that reads settings applies the device's appearance once
	// they have arrived; until then the window keeps what it started with.
	const appearance = settings.appearance;
	const loaded = settingsClient !== undefined && !isLoading && error === null;
	useEffect(() => {
		if (loaded) syncAppearance(appearance);
	}, [appearance, loaded]);

	return { settings, error, isLoading, readFrom, setSettings, settingsClient };
}

function appearanceOf(settings: JsonValue): AppearanceSetting {
	return normalizeAppearance(
		typeof settings === 'object' && settings !== null && !Array.isArray(settings)
			? (settings as Record<string, unknown>).appearance
			: undefined,
	);
}

/**
 * The appearance this device stored, for a window's first paint before its
 * settings arrive. A browser keeps device settings itself and answers at once;
 * Desktop holds them in the host, and `undefined` then follows the system,
 * which Electron has already set to the user's choice.
 */
export function storedAppearance(): AppearanceSetting | undefined {
	if (hasNativeSettingsHost()) return undefined;
	return appearanceOf(readConnectionHostSettings());
}
