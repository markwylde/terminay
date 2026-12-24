export * from './activity/index.js';
export * from './aiService/index.js';
export * from './auth.js';
export * from './capabilities.js';
export * from './composition.js';
export * from './connection.js';
export * from './control/index.js';
export * from './diagnostics.js';
export * from './dispatcher.js';
export * from './durableFile.js';
export * from './events.js';
export * from './extensions/index.js';
export type {
	ApplyDraftOptions,
	ApplyDraftPatchOptions,
	CanonicalPathAdapter,
	CanonicalProjectPathOptions,
	CanonicalProjectPathResolverOptions,
	DocumentationCatalogAdapterOptions,
	DocumentationCatalogOptions,
	DocumentationCatalogResult,
	DocumentationDocument,
	DocumentationFolder,
	DocumentationProjectContext,
	ExternalDiskChange,
	FileAdapterOptions,
	FileAuthorization,
	FileCatalogAdapterOptions,
	FileCatalogAuthorization,
	FileCatalogEntry,
	FileCatalogEntryKind,
	FileCatalogListOptions,
	FileCatalogOptions,
	FileCatalogPage,
	FileCatalogPreviewKind,
	FileCatalogPreviewMetadata,
	FileCatalogPreviewMode,
	FileCatalogPreviewOptions,
	FileCatalogProjectContext,
	FileCatalogRequest,
	FileCatalogSearchOptions,
	FileCatalogSearchPage,
	FileCatalogSearchResult,
	FileCatalogSizeOptions,
	FileCatalogSizeResult,
	FileCatalogStorage,
	FileCloseRequest,
	FileContentAdapterOptions,
	FileContentAuthorization,
	FileContentCapabilities,
	FileContentErrorCode,
	FileContentHexRange,
	FileContentHexRow,
	FileContentKind,
	FileContentPreview,
	FileContentProjectContext,
	FileContentRange,
	FileContentRequest,
	FileContentStorage,
	FileContentStreamOptions,
	FileContentTextRange,
	FileDirectoryEntry,
	FileEditRequest,
	FileGitDiffDiagnostic,
	FileMetadata,
	FileMutationFailure,
	FileMutationResult,
	FileMutationSuccess,
	FileObservationAdapterOptions,
	FileObservationFolderContext,
	FileObservationHost,
	FolderSizeCounters,
	FileOpenRequest,
	FileOpenResult,
	FileOperationHandlers,
	FileProjectContext,
	FileReadRange,
	FileReadRangeRequest,
	FileReloadRequest,
	FileSaveRequest,
	FileServiceErrorCode,
	FileServiceErrorDetails,
	FileSessionMetadata,
	FileSessionOpenOptions,
	FileSessionOptions,
	FileSessionRegistryOptions,
	FileSessionRequest,
	FileSessionState,
	FileSessionStorage,
	FileTextRange,
	FileWatchBatch,
	FileWatchEvent,
	FileWatchEventInput,
	FileWatchEventKind,
	FileWatchKey,
	FileWatchPublishResult,
	FileWatchRegistryOptions,
	FileWatchState,
	FileWatchSubscription,
	FileWatchSubscriptionOptions,
	FolderScopeCacheOptions,
	FolderScopeResolver,
	GrantScopeResolver,
	MarkdownTaskAggregationOptions,
	MarkdownTaskAggregationResult,
	MarkdownTaskDirectory,
	MarkdownTaskFile,
	MarkdownTaskItem,
	MarkdownTaskSection,
	MarkdownTaskStats,
	PathStat,
	ReloadOptions,
	SaveOptions,
	ServerFileGitAdapterOptions,
	SparseFileEdit,
	SparseFileSaveRequest,
	SparseFileSaveResult,
	AtomicFileWriteOptions,
} from './fileService/index.js';
export {
	aggregateMarkdownTasks,
	CanonicalProjectPathResolver,
	calculateFolderSize,
	MAX_FOLDER_SIZE_DIRECTORIES,
	resolveObservationTarget,
	resolveWatchTarget,
	createFileObservationEventProjector,
	DEFAULT_IGNORED_DIRECTORIES,
	DOCUMENTATION_CATALOG_LIMITS,
	DOCUMENTATION_OPERATIONS,
	DocumentationCatalog,
	FILE_CATALOG_OPERATIONS,
	FILE_CONTENT_OPERATIONS,
	FILE_GIT_OPERATIONS,
	FILE_OBSERVATION_OPERATIONS,
	FILE_OPERATIONS,
	FolderScopeCache,
	createTerminalPathGrantScopes,
	refuseGrant,
	resolveGrantScope,
	FileCatalog,
	FileContentError,
	FileContentStreamService,
	FileServiceError,
	FileSession,
	opaqueFileIdentity,
	FileSessionRegistry,
	FileWatchRegistry,
	frontmatterTitle,
	isHiddenDirectoryName,
	isIgnoredDirectoryName,
	isIgnoredPath,
	matchesIgnorePattern,
	resolveCanonicalProjectPath,
	ServerDocumentationCatalogAdapter,
	ServerFileAdapter,
	ServerFileCatalogAdapter,
	ServerFileContentAdapter,
	ServerFileGitAdapter,
	ServerFileObservationAdapter,
	saveSparseFile,
	atomicTemporaryPath,
	writeFileAtomically,
	shouldSkipDocumentationDirectory,
	titleCase,
	validIgnorePattern,
} from './fileService/index.js';
export * from './gitService/index.js';
export * from './worktreeInsights/index.js';
export * from './forge/index.js';
export * from './languageService/index.js';
export * from './macroService/index.js';
export * from './workflowService/index.js';
export * from './automationService/index.js';
export * from './agentChat/index.js';
export * from './pixel/index.js';
export * from './connectionMetrics/index.js';
export * from './hostStats/index.js';
export * from './serverSummary/index.js';
export * from './serverDiagnostics/index.js';
export * from './serverPerformance/index.js';
export * from './mcpApprovals/index.js';
export * from './mcpPrincipal.js';
export * from './appWindows/index.js';
export * from './workspaceView/index.js';
export * from './notifications/index.js';
export * from './push/index.js';
export * from './connectedServers/index.js';
export * from './mdxRuntime/index.js';
export * from './migration/index.js';
export * from './outboundDelivery.js';
export * from './frameCompression.js';
export * from './platform.js';
export * from './processObservation/index.js';
export * from './recordingService/index.js';
export * from './remote/index.js';
export * from './runtime.js';
export * from './serverUpgrade/index.js';
export * from './scratchDirectory.js';
export * from './sessionHolder/index.js';
export * from './settings/index.js';
export * from './shellProfiles/index.js';
export * from './streamDiagnostics.js';
export * from './terminalService/index.js';
export * from './types.js';
export * from './uiBundle/index.js';
export * from './automationSpaceVisibility.js';
export * from './folderReconciler.js';
export * from './folderRoots.js';
export * from './terminalTitles.js';
export * from './rootFolderBrowser.js';
export * from './rootlessProjects.js';
export * from './workspace.js';
export * from './workspaceHydration.js';
export * from './workspaceProtocol.js';
export * from './workspaceRecovery.js';
export * from './workspaceRepository.js';
export * from './gitTraceDirectory.js';
export * from './worktreeCapture.js';

export * from './scheduleEngine/index.js';
export * from './botService/index.js';
export * from './serverDesktop/index.js';
export { acceptsTerminalPathGrant, refuseTerminalPathGrants } from './pathGrantGuard.js';
export * from './serviceCgroup/index.js';
