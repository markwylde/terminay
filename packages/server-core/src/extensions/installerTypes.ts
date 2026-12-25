import type { TerminayExtensionManifest } from '@terminay/extension-api';

export type ExtensionInstallState =
	| 'installed'
	| 'disabled'
	| 'incompatible'
	| 'failed'
	| 'quarantined'
	| 'pending';

export interface RegistryPackageResolution {
	readonly packageName: string;
	readonly version: string;
	readonly integrity: string;
	readonly tarballUrl?: string;
	readonly publisher?: string;
	readonly maintainers?: readonly string[];
	readonly repository?: string;
	readonly provenance?: 'verified' | 'unverified' | 'unavailable';
	readonly audit?: Readonly<{
		critical: number;
		high: number;
		moderate: number;
		low: number;
	}>;
	/** Runtime, optional, and peer dependencies the package's manifest declares,
	 * as `name@range`. Unbounded and untrusted until the preview DTO. */
	readonly dependencies?: readonly string[];
	readonly manifestMetadata?: unknown;
	/** `built-in` is a verified release artifact. It never reaches npm at
	 * runtime and is materially distinct from an npm-installed override. */
	readonly source?: 'npmjs' | 'uploaded' | 'built-in';
	readonly uploadedFilename?: string;
	/** Private server staging path. Never serialized into receipts or DTOs. */
	readonly archivePath?: string;
}

export interface ExtensionInstallPreview extends RegistryPackageResolution {
	readonly previewDigest: string;
	readonly expiresAt: number;
	readonly official: boolean;
	readonly trustedCodeWarning?: string;
	readonly declaredPermissions: readonly string[];
}

export interface ExtensionReceipt extends RegistryPackageResolution {
	readonly schemaVersion: 1;
	readonly extensionId: string;
	readonly slotId: string;
	readonly installedAt: string;
	/** The npm library versions that materialized the slot. */
	readonly installerVersion: string;
	readonly lockHash: string;
	readonly inventoryHash: string;
	readonly permissions: readonly string[];
	readonly manifest: TerminayExtensionManifest;
}

export interface ExtensionSlotRecord {
	readonly slotId: string;
	readonly version: string;
	readonly receipt: ExtensionReceipt;
	readonly knownGood: boolean;
}

export interface InstalledExtensionRecord {
	readonly extensionId: string;
	readonly packageName: string;
	readonly state: ExtensionInstallState;
	readonly enabled: boolean;
	readonly activeSlotId?: string;
	readonly previousSlotId?: string;
	readonly pendingSlotId?: string;
	readonly slots: Readonly<Record<string, ExtensionSlotRecord>>;
	readonly failureClass?: string;
}

/** Who held the id of a removed extension, whose data and secret references
 * are retained under it. */
export interface ExtensionIdentityClaim {
	readonly packageName: string;
	readonly sources: readonly ('npmjs' | 'uploaded' | 'built-in')[];
}

export interface ExtensionRegistrySnapshot {
	readonly schemaVersion: 1;
	readonly revision: number;
	readonly extensions: Readonly<Record<string, InstalledExtensionRecord>>;
	readonly retained?: Readonly<Record<string, ExtensionIdentityClaim>>;
}

export interface ExtensionRegistryClient {
	resolve(
		packageName: string,
		selector: string,
		signal?: AbortSignal,
	): Promise<RegistryPackageResolution>;
}

export interface ExtensionMaterializer {
	readonly installerVersion: string;
	materialize(
		resolution: RegistryPackageResolution,
		stagingRoot: string,
		signal?: AbortSignal,
	): Promise<void>;
}

/** One immutable, release-shipped extension tree. `materialize` below must
 * copy a complete npm-like staging root (package-lock plus node_modules) and
 * must not use the network. The installer re-validates it after every copy. */
export interface BuiltInExtensionArtifact extends RegistryPackageResolution {
	readonly source: 'built-in';
	readonly extensionId: string;
	/** Digest of the complete staged tree, supplied by release assembly. */
	readonly inventoryHash: string;
	/** Digest of the staged package-lock, supplied by release assembly. */
	readonly lockHash: string;
	/** Release-packed local dependencies such as the public SDK. These are
	 * explicitly inventory-bound; arbitrary local dependencies stay forbidden. */
	readonly localDependencies?: readonly string[];
}

export interface BuiltInExtensionArtifactSource {
	list(signal?: AbortSignal): Promise<readonly BuiltInExtensionArtifact[]>;
	materialize(
		artifact: BuiltInExtensionArtifact,
		stagingRoot: string,
		signal?: AbortSignal,
	): Promise<void>;
}

export interface ExtensionReferences {
	readonly projects?: number;
	readonly dependants?: readonly string[];
	readonly activeUses?: number;
}
