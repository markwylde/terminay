/**
 * A remote desktop that lives in the page: enough of a remote framebuffer
 * server for noVNC to connect to. It records the key presses and clicks that
 * reach it, and draws a text box holding what those keys typed.
 */

export type StandInDesktop = Readonly<{
	/** Keysyms pressed, in order. */
	keys: number[];
	/** Keysyms held down now. */
	held: () => number[];
	/** Clicks, as the desktop's own coordinates. */
	clicks: Array<readonly [number, number]>;
	/** Text put on the desktop's clipboard. */
	pastes: string[];
	/** Sizes the viewer asked the desktop to take, in order. */
	sizes: Array<readonly [number, number]>;
	/** What the desktop's text box holds. */
	text: () => string;
	open: () => DesktopStream;
	/** End the open stream from the desktop's side. */
	drop: () => void;
}>;

export type DesktopStream = {
	read: () => AsyncIterable<Uint8Array>;
	write: (bytes: Uint8Array) => Promise<void>;
	close: () => Promise<void>;
};

const BACKSPACE = 0xff08;
const RETURN = 0xff0d;

/** With `resizes`, the desktop takes any size its viewer asks for. */
export function standInDesktop(
	width: number,
	height: number,
	resizes = false,
): StandInDesktop {
	const sizes: Array<readonly [number, number]> = [];
	const keys: number[] = [];
	const clicks: Array<readonly [number, number]> = [];
	const pastes: string[] = [];
	const down = new Set<number>();
	let text = '';
	let end: (() => void) | undefined;

	const picture = document.createElement('canvas');
	picture.width = width;
	picture.height = height;
	const draw = (): Uint8Array => {
		const context = picture.getContext('2d', { willReadFrequently: true });
		if (context === null) throw new Error('No 2D context');
		context.fillStyle = '#2b5876';
		context.fillRect(0, 0, width, height);
		context.fillStyle = '#f4f4f4';
		context.fillRect(24, 24, width - 48, 150);
		context.fillStyle = '#3c3c3c';
		context.fillRect(24, 24, width - 48, 30);
		context.font = '14px sans-serif';
		context.fillStyle = '#ffffff';
		context.fillText('Text Editor', 36, 44);
		context.fillStyle = '#111111';
		context.font = '18px sans-serif';
		for (const [index, line] of `${text}|`.split('\n').entries())
			context.fillText(line, 36, 82 + index * 24);
		return new Uint8Array(context.getImageData(0, 0, width, height).data);
	};

	const open = (): DesktopStream => {
		const outgoing: Uint8Array[] = [];
		let wake: (() => void) | undefined;
		let ended = false;
		const finish = () => {
			ended = true;
			wake?.();
		};
		end = finish;
		const send = (bytes: Uint8Array) => {
			outgoing.push(bytes);
			wake?.();
		};
		let dirty = true;
		let asked = false;
		let told = false;
		let button = false;
		const update = () => {
			if (!dirty || !asked) return;
			dirty = false;
			asked = false;
			const head = new DataView(new ArrayBuffer(16));
			head.setUint16(2, 1);
			head.setUint16(8, width);
			head.setUint16(10, height);
			send(new Uint8Array(head.buffer));
			send(draw());
		};
		/** Says the desktop's size: unasked (0), or answering this viewer (1). */
		const sendSize = (reason: 0 | 1) => {
			const message = new DataView(new ArrayBuffer(36));
			message.setUint16(2, 1);
			message.setUint16(4, reason);
			message.setUint16(8, width);
			message.setUint16(10, height);
			message.setInt32(12, -308);
			message.setUint8(16, 1);
			message.setUint16(28, width);
			message.setUint16(30, height);
			send(new Uint8Array(message.buffer));
		};
		const press = (keysym: number) => {
			keys.push(keysym);
			// A chord types nothing.
			if (down.has(0xffe3)) return;
			if (keysym === BACKSPACE) text = Array.from(text).slice(0, -1).join('');
			else if (keysym === RETURN) text += '\n';
			else if (keysym < 0xff00) text += String.fromCodePoint(keysym);
			else if (keysym >= 0x01000000)
				text += String.fromCodePoint(keysym - 0x01000000);
			dirty = true;
			update();
		};

		// Each stage takes what it needs from the bytes that have arrived and
		// returns how many, or 0 to wait for more.
		let stage: (view: DataView) => number;
		const messages = (view: DataView): number => {
			const size = view.byteLength;
			const type = view.getUint8(0);
			const length =
				type === 0
					? 20
					: type === 2
						? size < 4
							? 0
							: 4 + 4 * view.getUint16(2)
						: type === 3
							? 10
							: type === 4
								? 8
								: type === 5
									? 6
									: type === 6
										? size < 8
											? 0
											: 8 + Math.abs(view.getInt32(4))
										: type === 251 && resizes
											? 24
											: -1;
			if (length === -1) throw new Error(`Unexpected client message ${type}`);
			if (length === 0 || size < length) return 0;
			if (type === 251) {
				width = view.getUint16(2);
				height = view.getUint16(4);
				sizes.push([width, height]);
				picture.width = width;
				picture.height = height;
				dirty = true;
				sendSize(1);
			} else if (type === 3) {
				if (resizes && !told) {
					told = true;
					sendSize(0);
				}
				asked = true;
				update();
			} else if (type === 4) {
				const keysym = view.getUint32(4);
				if (view.getUint8(1) === 1) {
					down.add(keysym);
					press(keysym);
				} else down.delete(keysym);
			}
			else if (type === 5) {
				const pressed = (view.getUint8(1) & 1) === 1;
				if (pressed && !button) clicks.push([view.getUint16(2), view.getUint16(4)]);
				button = pressed;
			} else if (type === 6)
				pastes.push(
					new TextDecoder().decode(
						new Uint8Array(view.buffer, view.byteOffset + 8, length - 8),
					),
				);
			return length;
		};
		const clientInit = () => {
			const name = new TextEncoder().encode('stand-in');
			const init = new DataView(new ArrayBuffer(24 + name.length));
			init.setUint16(0, width);
			init.setUint16(2, height);
			init.setUint8(4, 32);
			init.setUint8(5, 24);
			init.setUint8(7, 1);
			for (const at of [8, 10, 12]) init.setUint16(at, 255);
			init.setUint8(15, 8);
			init.setUint8(16, 16);
			init.setUint32(20, name.length);
			const bytes = new Uint8Array(init.buffer);
			bytes.set(name, 24);
			send(bytes);
			stage = messages;
			return 1;
		};
		const security = () => {
			send(new Uint8Array(4));
			stage = clientInit;
			return 1;
		};
		stage = (view) => {
			if (view.byteLength < 12) return 0;
			send(new Uint8Array([1, 1]));
			stage = security;
			return 12;
		};
		send(new TextEncoder().encode('RFB 003.008\n'));

		let arrived = new Uint8Array(0);
		return {
			read: async function* () {
				while (true) {
					const next = outgoing.shift();
					if (next !== undefined) yield next;
					else if (ended) return;
					else
						await new Promise<void>((resolve) => {
							wake = resolve;
						});
				}
			},
			write: async (bytes) => {
				const all = new Uint8Array(arrived.length + bytes.length);
				all.set(arrived);
				all.set(bytes, arrived.length);
				let at = 0;
				while (at < all.length) {
					const used = stage(new DataView(all.buffer, at));
					if (used === 0) break;
					at += used;
				}
				arrived = all.slice(at);
			},
			close: async () => finish(),
		};
	};
	return { keys, held: () => [...down], clicks, pastes, sizes, text: () => text, open, drop: () => end?.() };
}
