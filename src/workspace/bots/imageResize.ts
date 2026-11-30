/** Re-encodes an image on this device so it fits under a byte limit. */

/** Keeps canvases valid on phones, where the area limit is about 16.7 MP. */
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 8000;
const QUALITIES = [0.9, 0.8, 0.7] as const;
const SIZE_STEPS = 8;

/** The largest size, at most the natural one, within the canvas bounds. */
export function fitImageSize(
	width: number,
	height: number,
): { width: number; height: number } {
	const scale = Math.min(
		1,
		MAX_SIDE / Math.max(width, height),
		Math.sqrt(MAX_PIXELS / (width * height)),
	);
	return scaleImageSize({ width, height }, scale);
}

function scaleImageSize(
	size: { width: number; height: number },
	scale: number,
): { width: number; height: number } {
	return {
		// Rounded down, so the product stays within the pixel bound.
		width: Math.max(1, Math.floor(size.width * scale)),
		height: Math.max(1, Math.floor(size.height * scale)),
	};
}

/** How far to shrink after an encoding came out at `bytes`: bytes follow the
 * area, with a margin so the next attempt usually fits. */
export function nextImageScale(bytes: number, limit: number): number {
	return Math.min(0.85, Math.sqrt(limit / bytes) * 0.95);
}

const EXTENSIONS: Readonly<Record<string, string>> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
};

/** `photo.heic.png` → `photo.heic.webp`: the name follows the actual type. */
export function resizedImageName(name: string, mime: string): string {
	const extension = EXTENSIONS[mime] ?? 'png';
	const dot = name.lastIndexOf('.');
	return `${dot > 0 ? name.slice(0, dot) : name}.${extension}`;
}

function encode(
	canvas: HTMLCanvasElement,
	type: string,
	quality: number,
): Promise<Blob> {
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(blob) =>
				blob ? resolve(blob) : reject(new Error('The image was not encoded')),
			type,
			quality,
		),
	);
}

/**
 * At most `limit` bytes, with the image's orientation applied and its aspect
 * ratio and transparency kept. JPEG stays JPEG; anything else becomes WebP, or
 * PNG where the browser cannot encode WebP. Rejects when it cannot be decoded.
 */
export async function resizeImage(file: Blob, limit: number): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	const canvas = document.createElement('canvas');
	try {
		let size = fitImageSize(bitmap.width, bitmap.height);
		// JPEG content, not the claimed type: a wrong claim must not lose alpha.
		const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
		const type =
			head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
				? 'image/jpeg'
				: 'image/webp';
		for (let step = 0; step < SIZE_STEPS; step++) {
			canvas.width = size.width;
			canvas.height = size.height;
			const context = canvas.getContext('2d');
			if (!context) throw new Error('The image could not be drawn');
			context.imageSmoothingQuality = 'high';
			context.drawImage(bitmap, 0, 0, size.width, size.height);
			let blob: Blob | undefined;
			for (const quality of QUALITIES) {
				blob = await encode(canvas, type, quality);
				if (blob.size <= limit) return blob;
				// PNG ignores quality, so only a smaller size can help.
				if (blob.type === 'image/png') break;
			}
			size = scaleImageSize(size, nextImageScale((blob as Blob).size, limit));
		}
		throw new Error('The image could not be made small enough');
	} finally {
		bitmap.close();
		// Releases the pixels now rather than at the next collection.
		canvas.width = canvas.height = 0;
	}
}
