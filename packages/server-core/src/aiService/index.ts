export * from './dictationConfig.js';
export * from './openAiCompatibleDictationProvider.js';
export * from './bounds.js';
export * from './cliProvider.js';
export * from './credentials.js';
export * from './dictation.js';
export * from './metadata.js';
export * from './openAiDictationProvider.js';
export * from './parakeetProvider.js';
export * from './parakeetRuntime.js';
export * from './protocol.js';
export * from './replay.js';
export * from './targets.js';
export * from './types.js';
export * from './workspaceTargets.js';

import { DictationService } from './dictation.js';
import { AiMetadataService } from './metadata.js';
import type {
	ServerParakeetDictationProvider,
	ServerParakeetRuntimeStatus,
} from './parakeetProvider.js';
import type {
	AiMetadataRequest,
	AiMetadataResult,
	AiMetadataServiceOptions,
	AiProviderCredentialResolver,
	AiRequestStatusSnapshot,
	DictationResult,
	DictationServiceOptions,
	DictationTranscribeRequest,
} from './types.js';

export interface AiServiceOptions
	extends Omit<AiMetadataServiceOptions, 'credentialResolver'> {
	/** Credentials for title and note generation only. Left unset, a CLI
	 * provider runs with its own sign-in on the server machine. */
	readonly metadataCredentialResolver?: AiProviderCredentialResolver;
	/** Credentials for dictation only. Never reaches metadata generation. */
	readonly dictationCredentialResolver?: AiProviderCredentialResolver;
	readonly dictationProvider?: DictationServiceOptions['provider'];
	readonly dictationSettings?: DictationServiceOptions['settings'];
	readonly dictationRuntime?: Pick<
		ServerParakeetDictationProvider,
		'status' | 'install'
	>;
	readonly dictationCredential?: {
		status(provider?: string): { readonly configured: boolean };
		set(
			value: Uint8Array,
			provider?: string,
		): Promise<{ readonly configured: boolean }>;
		clear(provider?: string): Promise<{ readonly configured: boolean }>;
	};
}

/** Convenience composition for protocol/runtime hosts. It does not add any
 * transport or Electron dependency; callers may use the focused services when
 * they need separate lifecycle wiring. */
export class AiService {
	readonly metadata: AiMetadataService;
	readonly dictation: DictationService | undefined;
	private readonly dictationRuntime: AiServiceOptions['dictationRuntime'];
	private readonly dictationCredential: AiServiceOptions['dictationCredential'];

	constructor(options: AiServiceOptions) {
		this.dictationRuntime = options.dictationRuntime;
		this.dictationCredential = options.dictationCredential;
		// Each focused service is given only its own options. A dictation
		// resolver refuses every provider but its own (#1054).
		this.metadata = new AiMetadataService({
			serverId: options.serverId,
			authority: options.authority,
			replay: options.replay,
			...(options.providers === undefined
				? {}
				: { providers: options.providers }),
			...(options.metadataCredentialResolver === undefined
				? {}
				: { credentialResolver: options.metadataCredentialResolver }),
			...(options.settings === undefined ? {} : { settings: options.settings }),
			...(options.limits === undefined ? {} : { limits: options.limits }),
			...(options.now === undefined ? {} : { now: options.now }),
			...(options.logger === undefined ? {} : { logger: options.logger }),
		});
		this.dictation =
			options.dictationProvider === undefined
				? undefined
				: new DictationService({
						serverId: options.serverId,
						authority: options.authority,
						provider: options.dictationProvider,
						credentialResolver: options.dictationCredentialResolver,
						settings: options.dictationSettings,
						limits: options.limits,
						now: options.now,
						logger: options.logger,
					});
	}

	runtimeStatus(): Promise<ServerParakeetRuntimeStatus> {
		if (this.dictationRuntime === undefined)
			throw new Error('dictation runtime is not configured');
		return this.dictationRuntime.status();
	}

	installRuntime(): Promise<ServerParakeetRuntimeStatus> {
		if (this.dictationRuntime === undefined)
			throw new Error('dictation runtime is not configured');
		return this.dictationRuntime.install();
	}

	credentialStatus(provider?: string) {
		return this.dictationCredential?.status(provider) ?? { configured: false };
	}
	setCredential(value: Uint8Array, provider?: string) {
		if (this.dictationCredential === undefined)
			throw new Error('dictation credential management is unavailable');
		return this.dictationCredential.set(value, provider);
	}
	clearCredential(provider?: string) {
		if (this.dictationCredential === undefined)
			throw new Error('dictation credential management is unavailable');
		return this.dictationCredential.clear(provider);
	}

	generate(request: AiMetadataRequest): Promise<AiMetadataResult> {
		return this.metadata.generate(request);
	}

	transcribe(request: DictationTranscribeRequest): Promise<DictationResult> {
		if (this.dictation === undefined)
			throw new Error('dictation provider is not configured');
		return this.dictation.transcribe(request);
	}

	listModels(provider: string, signal?: AbortSignal) {
		return this.metadata.listModels(provider, signal);
	}

	status(requestId: string): AiRequestStatusSnapshot | undefined {
		return this.metadata.status(requestId) ?? this.dictation?.status(requestId);
	}

	cancel(requestId: string): boolean {
		return (
			this.metadata.cancel(requestId) ||
			(this.dictation?.cancel(requestId) ?? false)
		);
	}
}

export const ServerAiService = AiService;
