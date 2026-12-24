import { expect, type Locator } from '@playwright/test';

/**
 * A menu or popover opened from a button bleeds into it (design rule 27):
 * the two are one shape, joined edge to edge, with no gap between them and no
 * caret pointing back at the button.
 */
export async function expectBleedsIntoButton(
	button: Locator,
	panel: Locator,
	what: string,
): Promise<void> {
	await expect(panel, `${what}: the panel is shown`).toBeVisible();
	// Measure the settled shape, not a corner still easing to square.
	await button.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
	const shape = await button.evaluate(
		async (node, panelNode) => {
			// The panel's outer shape: the shared popup's frame when it is in one.
			const frame = (panelNode as Element).closest('.tds-menu-wrap') ?? (panelNode as Element);
			// Popup follows its anchor on animation frames. A neighbouring tab
			// can move the button without animating the button itself. Give the
			// follower a frame to measure and React a frame to apply the move.
			const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
			let b = node.getBoundingClientRect();
			let p = frame.getBoundingClientRect();
			let stable = 0;
			const deadline = performance.now() + 2_000;
			while (stable < 2) {
				await nextFrame();
				const anchor = node.getBoundingClientRect();
				const popup = frame.getBoundingClientRect();
				const same = (a: DOMRect, z: DOMRect) =>
					a.x === z.x && a.y === z.y && a.width === z.width && a.height === z.height;
				stable = same(b, anchor) && same(p, popup) ? stable + 1 : 0;
				b = anchor;
				p = popup;
				if (stable < 2 && performance.now() >= deadline) throw new Error('Menu and button did not settle');
			}
			const style = getComputedStyle(node);
			// A caret is a pseudo-element drawn as a rotated square or a border
			// triangle, on the button, the panel, or what holds either.
			const carets: string[] = [];
			const holders = [node, node.parentElement, panelNode as Element, frame, frame.parentElement];
			for (const holder of holders) {
				if (!holder) continue;
				for (const pseudo of ['::before', '::after']) {
					const s = getComputedStyle(holder, pseudo);
					if (s.content === 'none' || s.content === 'normal' || s.display === 'none') continue;
					const rotated = s.transform !== 'none' && !/^matrix\(1, 0, 0, 1,/.test(s.transform);
					const triangle =
						['Top', 'Right', 'Bottom', 'Left'].filter(
							(side) =>
								(s as unknown as Record<string, string>)[`border${side}Color`] === 'rgba(0, 0, 0, 0)' &&
								(s as unknown as Record<string, string>)[`border${side}Width`] !== '0px',
						).length >= 2;
					if (rotated || triangle) carets.push(`${holder.className}${pseudo}`);
				}
			}
			return {
				button: { top: b.top, bottom: b.bottom, left: b.left, right: b.right },
				panel: { top: p.top, bottom: p.bottom, left: p.left, right: p.right },
				carets,
				joinedMark: node.getAttribute('data-joined'),
				fill: {
					button: style.backgroundColor,
					// The shared popup paints its panel, inside the frame that places it.
					panel: getComputedStyle(frame.querySelector('.tds-menu') ?? frame).backgroundColor,
				},
				radius: {
					topLeft: style.borderTopLeftRadius,
					topRight: style.borderTopRightRadius,
					bottomLeft: style.borderBottomLeftRadius,
					bottomRight: style.borderBottomRightRadius,
				},
			};
		},
		await panel.elementHandle(),
	);
	const { button: b, panel: p } = shape;
	// Soft, so one run reports every way a panel is detached, and a test can
	// go on to check the next menu.
	expect.soft([...new Set(shape.carets)], `${what}: no caret points at the button`).toEqual([]);
	const below = p.top >= b.top;
	// Joined: the panel's near edge meets the button's far edge, at most a
	// shared 1px border apart, with no gap.
	const gap = below ? p.top - b.bottom : b.top - p.bottom;
	expect.soft(gap, `${what}: the panel meets its button with no gap (gap ${gap}px)`).toBeLessThanOrEqual(0.5);
	expect.soft(gap, `${what}: the panel meets its button, not over it (gap ${gap}px)`).toBeGreaterThanOrEqual(-1.5);
	// One side of the panel continues one side of the button.
	const sideOffset = Math.min(Math.abs(p.left - b.left), Math.abs(p.right - b.right));
	expect.soft(sideOffset, `${what}: the panel lines up with a side of its button`).toBeLessThanOrEqual(1);
	// The shared popup marks the button it opened from.
	expect.soft(shape.joinedMark, `${what}: the button is marked joined to its panel`).toBe(below ? 'bottom' : 'top');
	// The button takes the panel's fill, even under the pointer, so the two
	// read as one shape rather than a tinted button over a panel.
	expect.soft(shape.fill.button, `${what}: the button has the panel's fill`).toBe(shape.fill.panel);
	// What is drawn, not only what is computed: just inside the button's joined
	// edge, and just inside the panel past it, the pixels are the same colour.
	// A border of the button's own, or the panel's shadow falling on it, shows
	// here as a line or a darker button.
	const page = button.page();
	const at = { x: Math.round(b.left + 3), y: Math.round(below ? b.bottom : b.top) };
	const png = await page.screenshot({ clip: { x: at.x, y: at.y - 6, width: 1, height: 12 }, scale: 'css', animations: 'disabled' });
	const column = await page.evaluate(async (base64) => {
		const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
		const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
		const canvas = new OffscreenCanvas(image.width, image.height);
		const context = canvas.getContext('2d');
		if (!context) return [];
		context.drawImage(image, 0, 0);
		const data = context.getImageData(0, 0, 1, image.height).data;
		return Array.from({ length: image.height }, (_, row) => [data[row * 4], data[row * 4 + 1], data[row * 4 + 2]]);
	}, png.toString('base64'));
	const rgb = (row: number) => column[Math.min(row, column.length - 1)] ?? [0, 0, 0];
	// Rows 0-4 are the button (above its bottom edge), rows 8-11 the panel.
	const buttonRows = below ? [1, 2, 3, 4] : [8, 9, 10, 11];
	const panelRows = below ? [8, 9, 10, 11] : [1, 2, 3, 4];
	const panelPixel = rgb(panelRows[1]);
	for (const row of buttonRows) {
		const pixel = rgb(row);
		const apart = Math.max(...pixel.map((value, c) => Math.abs(value - panelPixel[c])));
		expect.soft(apart, `${what}: the button is drawn in the panel's colour by its joined edge (row ${row}: ${pixel} vs ${panelPixel})`).toBeLessThanOrEqual(2);
	}
	// The button's joined corners are square, so the two read as one shape.
	const joined = below ? [shape.radius.bottomLeft, shape.radius.bottomRight] : [shape.radius.topLeft, shape.radius.topRight];
	expect.soft(joined, `${what}: the button's joined corners are square`).toEqual(['0px', '0px']);
}
