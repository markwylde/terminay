export interface SecureSessionLike {
	setPermissionCheckHandler(
		handler: (
			webContents: unknown,
			permission: unknown,
			requestingOrigin: string,
			details: unknown,
		) => boolean,
	): void;
	setPermissionRequestHandler(
		handler: (
			webContents: unknown,
			permission: unknown,
			callback: (allowed: boolean) => void,
			details: unknown,
		) => void,
	): void;
	on(
		event: 'will-download',
		listener: (
			event: { preventDefault(): void },
			item: { cancel(): void },
		) => void,
	): void;
}

const permissionSecuredSessions = new WeakSet<object>();
const downloadSecuredSessions = new WeakSet<object>();

export type SessionPermissionPolicy = (
	webContents: unknown,
	permission: unknown,
	details: unknown,
) => boolean;

const denyAllPermissions: SessionPermissionPolicy = () => false;

/** Allow only audio-only media capture by the main frame of a trusted
 * application window (dictation). Electron reports a subframe's request with
 * its host window's WebContents, so `isMainFrame` keeps an app-view iframe
 * from inheriting the window's allowance. Checks carry `mediaType`; requests
 * carry `mediaTypes`. Anything missing or malformed is denied. */
export function trustedAudioCapturePolicy(
	isTrustedWindow: (webContents: object) => boolean,
): SessionPermissionPolicy {
	return (webContents, permission, details) => {
		if (
			permission !== 'media' ||
			webContents === null ||
			typeof webContents !== 'object' ||
			details === null ||
			typeof details !== 'object'
		)
			return false;
		const media = details as {
			isMainFrame?: unknown;
			mediaType?: unknown;
			mediaTypes?: unknown;
		};
		if (media.isMainFrame !== true || !isTrustedWindow(webContents))
			return false;
		if (media.mediaType !== undefined) return media.mediaType === 'audio';
		return (
			Array.isArray(media.mediaTypes) &&
			media.mediaTypes.length > 0 &&
			media.mediaTypes.every((mediaType) => mediaType === 'audio')
		);
	};
}

/** A Session's permission policy is installed once, by its first owner, and
 * is never cleared or replaced. Electron grants every permission when no
 * handler is set, and windows on one Session come and go independently, so a
 * window's lifecycle must never touch these handlers (#1012). The policy
 * decides per requesting WebContents. */
export function secureSessionPermissions(
	session: Pick<
		SecureSessionLike,
		'setPermissionCheckHandler' | 'setPermissionRequestHandler'
	>,
	allowPermission: SessionPermissionPolicy = denyAllPermissions,
): void {
	const identity = session as object;
	if (permissionSecuredSessions.has(identity)) return;
	session.setPermissionCheckHandler(
		(webContents, permission, _requestingOrigin, details) =>
			allowPermission(webContents, permission, details),
	);
	session.setPermissionRequestHandler(
		(webContents, permission, callback, details) =>
			callback(allowPermission(webContents, permission, details)),
	);
	permissionSecuredSessions.add(identity);
}

/** Session policy is owned once per Session, never once per BrowserWindow.
 * Duplicate will-download listeners on Electron's shared default session can
 * wedge auxiliary WebContents teardown on macOS. */
export function secureSession(
	session: SecureSessionLike,
	allowPermission: SessionPermissionPolicy = denyAllPermissions,
): void {
	secureSessionPermissions(session, allowPermission);
	const identity = session as object;
	if (!downloadSecuredSessions.has(identity)) {
		session.on('will-download', (event, item) => {
			event.preventDefault();
			item.cancel();
		});
		downloadSecuredSessions.add(identity);
	}
}
