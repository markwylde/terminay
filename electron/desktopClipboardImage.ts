import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Writes an image-only clipboard item to a file a terminal can be handed. */
export async function writeDesktopClipboardImage(
	imageBytes: Uint8Array,
	baseDirectory: string,
): Promise<string> {
	const tempDir = path.join(baseDirectory, 'terminay-clipboard');
	mkdirSync(tempDir, { recursive: true });
	const filePath = path.join(tempDir, `clipboard-${randomUUID()}.png`);
	writeFileSync(filePath, imageBytes);
	return filePath;
}
