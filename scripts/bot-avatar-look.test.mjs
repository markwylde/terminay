/**
 * How a bot's avatar looks for each of its states (#894): only a disabled bot
 * is grey; a bot whose machine is off sleeps in colour; an idle bot with its
 * machine on is idle in colour; an active bot animates in colour.
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'terminay-bot-avatar-look-'));
const removeDirectory = () => rm(directory, { recursive: true, force: true });
test.after(removeDirectory);
const entry = join(directory, 'entry.tsx');
const bundle = join(directory, 'entry.mjs');
let render;
try {
	await writeFile(
		entry,
		`import { renderToStaticMarkup } from 'react-dom/server';
import { BotAvatar } from ${JSON.stringify(join(root, 'src/workspace/bots/BotAvatar.tsx'))};
export function render(props) {
	return renderToStaticMarkup(<BotAvatar {...props} />);
}`,
	);
	await build({
		entryPoints: [entry],
		bundle: true,
		platform: 'node',
		format: 'esm',
		jsx: 'automatic',
		loader: { '.css': 'text' },
		outfile: bundle,
		nodePaths: [join(root, 'node_modules')],
		banner: {
			js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
		},
		define: { 'process.env.NODE_ENV': '"production"' },
		logLevel: 'silent',
		plugins: [
			{
				// The setting hook reads a live settings client, which a static
				// render has none of: animation follows `globalThis.animate`,
				// on unless a test turns it off.
				name: 'animated-avatars',
				setup(b) {
					b.onResolve({ filter: /\/useBotAvatarsAnimated$/ }, () => ({
						path: 'useBotAvatarsAnimated',
						namespace: 'stub',
					}));
					b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
						contents:
							'export const useBotAvatarsAnimated = () => globalThis.animate !== false;',
						loader: 'js',
					}));
				},
			},
		],
	});
	({ render } = await import(pathToFileURL(bundle).href));
} catch (error) {
	// A failed setup ends the module before `test.after` can run.
	await removeDirectory();
	throw error;
}

/** A neutral grey: equal channels. */
const GREY = /^rgb\((\d+), \1, \1\)$/;

const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';

/** Renders a bot's avatar; `bot` overrides a Critter bot on `#7cc4f5`. */
function html(bot, activity) {
	return render({
		bot: {
			name: 'Bird',
			colour: '#7cc4f5',
			avatar: '',
			avatarStyle: 'critter',
			...bot,
		},
		activity,
	});
}

/**
 * A Critter's look: whether Chara draws it in greys (`mono` renders as a bare
 * `data-mono` attribute) and the Chara state it animates (none when still).
 */
function look(bot, activity) {
	const markup = html(bot, activity);
	return {
		grey: /\sdata-mono(=|[\s>])/.test(markup),
		state: /data-state="([a-z-]+)"/.exec(markup)?.[1],
	};
}

/** A Character tile's background. */
function tile(bot, activity) {
	const markup = html(
		{ avatar: 'B', avatarStyle: 'character', ...bot },
		activity,
	);
	return /^<span[^>]*style="background:([^"]+)"/.exec(markup)?.[1];
}

/** Whether a picture avatar's badge greys its picture. */
function pictureGrey(bot, activity) {
	const outer = /^<span[^>]*>/.exec(
		html({ avatar: PICTURE, ...bot }, activity),
	)?.[0];
	return / class="[^"]*\bbots-avatar--greyscale\b/.test(outer ?? '');
}

/** The activity dot's colour. */
function dot(bot, activity) {
	return /<i style="background:([^"]+)"/.exec(html(bot, activity))?.[1];
}

// @covers terminay-bots: Disabled bots have greyscale avatars
test('a disabled bot is grey and sleeping, whatever its machine or sessions do', () => {
	for (const activity of [
		'stopped',
		'idle',
		'working',
		'queued',
		'needs-you',
	]) {
		assert.deepEqual(
			look({ enabled: false }, activity),
			{
				grey: true,
				state: 'sleeping',
			},
			activity,
		);
	}
	// Its dot still reports the activity.
	assert.equal(dot({ enabled: false }, 'working'), 'var(--bots-work-dot)');
	assert.equal(dot({ enabled: false }, 'idle'), 'var(--bots-done-dot)');
});

test('an enabled idle bot with its machine off is coloured and sleeping', () => {
	assert.deepEqual(look({ enabled: true }, 'stopped'), {
		grey: false,
		state: 'sleeping',
	});
	// A profile without `enabled` reads as enabled.
	assert.deepEqual(look({}, 'stopped'), { grey: false, state: 'sleeping' });
});

test('an enabled idle bot with its machine on is coloured and idle', () => {
	assert.deepEqual(look({ enabled: true }, 'idle'), {
		grey: false,
		state: 'idle',
	});
});

// @covers terminay-bots: Critter avatars animate activity
test('an active bot is coloured and animates its activity', () => {
	assert.deepEqual(look({ enabled: true }, 'working'), {
		grey: false,
		state: 'working',
	});
	assert.deepEqual(look({ enabled: true }, 'queued'), {
		grey: false,
		state: 'thinking',
	});
	assert.deepEqual(look({ enabled: true }, 'needs-you'), {
		grey: false,
		state: 'idle',
	});
});

// @covers terminay-bots: Disabled bots have greyscale avatars
test('a Character tile is grey only while its bot is disabled', () => {
	assert.equal(tile({ enabled: true }, 'stopped'), '#7cc4f5');
	assert.equal(tile({}, 'stopped'), '#7cc4f5');
	assert.equal(tile({ enabled: true }, 'idle'), '#7cc4f5');
	assert.match(tile({ enabled: false }, 'idle') ?? '', GREY);
	assert.match(tile({ enabled: false }, 'stopped') ?? '', GREY);
});

test('a picture is desaturated only while its bot is disabled', () => {
	assert.equal(pictureGrey({ enabled: true }, 'stopped'), false);
	assert.equal(pictureGrey({}, 'stopped'), false);
	assert.equal(pictureGrey({ enabled: false }, 'idle'), true);
	assert.equal(pictureGrey({ enabled: false }, 'stopped'), true);
	assert.equal(pictureGrey({ enabled: false }, undefined), false);
	// The badge names its look for styling and inspection.
	assert.match(
		html({ avatar: PICTURE, enabled: false }, 'idle'),
		/^<span[^>]*data-terminay-bot-avatar-greyscale="true"/,
	);
	assert.doesNotMatch(
		html({ avatar: PICTURE, enabled: true }, 'stopped'),
		/data-terminay-bot-avatar-greyscale/,
	);
});

test('a disabled bot shown without an activity stays in colour and still', () => {
	assert.deepEqual(look({ enabled: false }, undefined), {
		grey: false,
		// Chara names a state only while it animates.
		state: undefined,
	});
	assert.equal(tile({ enabled: false }, undefined), '#7cc4f5');
});

// @covers terminay-bots: Critter avatars animate activity
test('with animation off every Critter is still, and a disabled one stays grey', (t) => {
	globalThis.animate = false;
	t.after(() => {
		delete globalThis.animate;
	});
	assert.deepEqual(look({ enabled: false }, 'idle'), {
		grey: true,
		state: undefined,
	});
	assert.deepEqual(look({ enabled: true }, 'working'), {
		grey: false,
		state: undefined,
	});
});
