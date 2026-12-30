import type { Terminal } from '@xterm/headless';

type Rgb = readonly [number, number, number];

// These are the pinned xterm InputHandler color-event values. The parser
// already validates the index and parses X11 RGB syntax, including restore.
enum ColorRequestType {
	Report,
	Set,
	Restore,
}

type ColorRequest =
	| { readonly type: ColorRequestType.Report; readonly index: number }
	| {
			readonly type: ColorRequestType.Set;
			readonly index: number;
			readonly color: Rgb;
	  }
	| { readonly type: ColorRequestType.Restore; readonly index?: number };

const SPECIAL_COLORS = ['10', '11', '12'];
const ANSI_COLORS = [
	0x2e3436, 0xcc0000, 0x4e9a06, 0xc4a000, 0x3465a4, 0x75507b, 0x06989a,
	0xd3d7cf, 0x555753, 0xef2929, 0x8ae234, 0xfce94f, 0x729fcf, 0xad7fa8,
	0x34e2e2, 0xeeeeec,
];
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];

function defaultColor(index: number): Rgb {
	if (index >= 256) return index === 257 ? [0, 0, 0] : [255, 255, 255];
	if (index < ANSI_COLORS.length) {
		const color = ANSI_COLORS[index]!;
		return [color >> 16, (color >> 8) & 0xff, color & 0xff];
	}
	if (index >= 232) {
		const gray = 8 + (index - 232) * 10;
		return [gray, gray, gray];
	}
	const cube = index - 16;
	return [
		CUBE_LEVELS[Math.floor(cube / 36)]!,
		CUBE_LEVELS[Math.floor(cube / 6) % 6]!,
		CUBE_LEVELS[cube % 6]!,
	];
}

/** Headless xterm parses OSC color requests but has no browser theme service. */
export function installCheckpointColorReports(
	terminal: Terminal,
	reply: (data: string) => void,
): void {
	const handler = (
		terminal as unknown as {
			_core: {
				_inputHandler: {
					onColor(listener: (requests: ColorRequest[]) => void): void;
				};
			};
		}
	)._core._inputHandler;
	const overrides = new Map<number, Rgb>();
	handler.onColor((requests) => {
		for (const request of requests) {
			switch (request.type) {
				case ColorRequestType.Report: {
					const color =
						overrides.get(request.index) ?? defaultColor(request.index);
					const osc =
						SPECIAL_COLORS[request.index - 256] ?? `4;${request.index}`;
					const rgb = color.map((channel) =>
						channel.toString(16).padStart(2, '0').repeat(2),
					);
					reply(`\x1b]${osc};rgb:${rgb.join('/')}\x1b\\`);
					break;
				}
				case ColorRequestType.Set:
					overrides.set(request.index, request.color);
					break;
				case ColorRequestType.Restore:
					if (request.index !== undefined) {
						overrides.delete(request.index);
					} else {
						for (const index of overrides.keys()) {
							if (index < 256) overrides.delete(index);
						}
					}
					break;
			}
		}
	});
}
