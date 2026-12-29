import { FileServiceError } from './types.js';

export function addressableEntryName(name: string): string | undefined {
	if (
		typeof name !== 'string' ||
		name.length === 0 ||
		name.length > 4096 ||
		name.includes('\0') ||
		name.includes('/') ||
		name === '.' ||
		name === '..'
	)
		throw new FileServiceError(
			'invalid_path',
			'directory entry name is invalid',
		);
	// POSIX can store literal backslashes, but the file-service path format
	// cannot address such entries.
	return name.includes('\\') ? undefined : name;
}
