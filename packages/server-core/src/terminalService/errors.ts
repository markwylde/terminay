export type TerminalServiceErrorCode =
	| 'invalid_identity'
	| 'invalid_dimensions'
	| 'invalid_position'
	| 'invalid_bytes'
	| 'bracketed_paste_interrupted'
	| 'session_not_found'
	| 'session_exists'
	| 'session_exited'
	| 'session_interrupted'
	| 'forbidden'
	| 'input_too_large'
	| 'output_too_large'
	| 'presentation_unavailable'
	| 'replay_gap'
	| 'subscriber_limit'
	| 'queue_overflow'
	| 'session_limit'
	| 'spawn_failed'
	| 'invalid_cwd'
	| 'missing_project_root'
	| 'unsafe_cwd'
	| 'unsafe_legacy_root'
	/** The project awaits its start choice and has no terminal until then. */
	| 'project_awaiting_start'
	| 'profile_not_found'
	| 'profile_unavailable'
	/** The named terminal launcher is unknown or not offered now. */
	| 'launcher_unavailable'
	| 'unsupported_startup_mode'
	| 'invalid_environment'
	| 'service_shutdown'
	/** A file drop upload that does not exist or belongs to another connection. */
	| 'upload_not_found'
	/** Too many file drop uploads are in progress on this connection. */
	| 'upload_limit'
	/** The server could not write a dropped file. */
	| 'upload_failed'
	/** A selected path names nothing that exists (ADR-0160). */
	| 'open_path_not_found'
	/** A selected path names a directory, device or FIFO, not a file. */
	| 'open_path_not_file'
	/** A selected path names a file the server account cannot read. */
	| 'open_path_unreadable'
	/** The selected text cannot be a path. */
	| 'open_path_invalid';

export interface TerminalServiceErrorDetails {
	readonly serverId?: string;
	readonly projectId?: string;
	readonly sessionId?: string;
	readonly expected?: number | string;
	readonly actual?: number | string;
	readonly max?: number;
	readonly fromPosition?: number;
	readonly replayFrom?: number;
	readonly outputPosition?: number;
	readonly reason?: string;
}

export class TerminalServiceError extends Error {
	readonly code: TerminalServiceErrorCode;
	readonly details: TerminalServiceErrorDetails | undefined;

	constructor(
		code: TerminalServiceErrorCode,
		message: string,
		details?: TerminalServiceErrorDetails,
		options?: { readonly cause?: unknown },
	) {
		super(message, options);
		this.name = 'TerminalServiceError';
		this.code = code;
		this.details = details;
	}
}
