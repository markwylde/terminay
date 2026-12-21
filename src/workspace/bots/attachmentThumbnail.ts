/** How an image attached to a message is sized (bot-message-log: Image
 * attachments show as fixed-size thumbnails). */

/** The longer side of a thumbnail, in pixels. */
export const THUMBNAIL_SIDE = 100;

export type PictureSize = Readonly<{ width: number; height: number }>;

/** The picture's own shape, scaled so its longer side is THUMBNAIL_SIDE. */
export function thumbnailSize({ width, height }: PictureSize): PictureSize {
	const longer = Math.max(width, height);
	if (!(Math.min(width, height) > 0) || !Number.isFinite(longer))
		return { width: THUMBNAIL_SIDE, height: THUMBNAIL_SIDE };
	const side = (length: number) =>
		Math.max(1, Math.round((length * THUMBNAIL_SIDE) / longer));
	return { width: side(width), height: side(height) };
}

/** The size a picture is shown at unscaled, its EXIF rotation applied. Rejects one that does not decode. */
export function pictureSize(url: string): Promise<PictureSize> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () =>
			resolve({ width: image.naturalWidth, height: image.naturalHeight });
		image.onerror = () => reject(new Error('The picture could not be read'));
		image.src = url;
	});
}
