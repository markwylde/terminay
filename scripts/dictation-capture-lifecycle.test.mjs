import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const directory = await mkdtemp(
	join(process.cwd(), '.dictation-capture-test-'),
);
test.after(() => rm(directory, { recursive: true, force: true }));
const output = join(directory, 'controller.cjs');
await build({
	entryPoints: ['src/workspace/useDictationController.ts'],
	outfile: output,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react', 'react-dom'],
	logLevel: 'silent',
});
const { useDictationController } = createRequire(import.meta.url)(output);

function globalValue(t, key, value) {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
	Object.defineProperty(globalThis, key, { configurable: true, value });
	t.after(() => {
		if (descriptor) Object.defineProperty(globalThis, key, descriptor);
		else delete globalThis[key];
	});
}

for (const failure of ['disclosure', 'audio-context']) {
	test(`failed ${failure} setup releases the microphone and audio context`, async (t) => {
		let stopped = 0;
		let closed = 0;
		let opened = 0;
		let error;
		const track = { stop: () => stopped++ };
		globalValue(t, 'navigator', {
			mediaDevices: {
				getUserMedia: async () => {
					opened++;
					return {
						getTracks: () => [track],
						getAudioTracks: () => [track],
					};
				},
			},
		});
		globalValue(
			t,
			'MediaRecorder',
			class {
				static isTypeSupported() {
					return true;
				}
				mimeType = 'audio/webm';
			},
		);
		globalValue(
			t,
			'AudioContext',
			class {
				async resume() {
					throw new Error('audio context refused');
				}
				async close() {
					closed++;
				}
			},
		);
		const endpointUrl =
			failure === 'disclosure' ? 'file:///tmp/stt' : 'https://custom/stt';
		let controller;
		function Harness() {
			controller = useDictationController({
				aiClient: { transcribe: () => assert.fail('must not upload') },
				closeLauncher() {},
				getActiveSessionId: () => 'session-a',
				getSettings: () => ({
					enabled: true,
					provider: 'openai-compatible',
					endpointUrl,
					customModel: 'profile:custom',
					microphoneDeviceId: '',
					maxDurationSeconds: 30,
				}),
				getDisclosure: () => ({
					serverLabel: 'Server',
					provider: 'openai-compatible',
					audioDestination: 'custom-provider',
					endpointUrl,
					expectedConfiguration: 'custom',
					confirmed: true,
					credentialStatus: 'not-configured',
				}),
				getTargetIdentity: () => ({
					serverId: 'server-a',
					projectId: 'project-a',
					panelId: 'panel-a',
					sessionId: 'session-a',
				}),
				setErrorText: (value) => {
					error = value;
				},
			});
			return null;
		}
		renderToStaticMarkup(React.createElement(Harness));
		await controller.start();
		assert.match(
			error,
			failure === 'disclosure'
				? /configuration is invalid/
				: /audio context refused/,
		);
		assert.equal(stopped, 1);
		assert.equal(closed, failure === 'audio-context' ? 1 : 0);
		assert.equal(controller.streamRef.current, null);
		assert.equal(controller.audioContextRef.current, null);

		// A failed start does not block the next one.
		await controller.start();
		assert.equal(opened, 2);
		assert.equal(stopped, 2);
	});
}

function installMicrophone(t, { deny = false } = {}) {
	const pending = [];
	const tracks = [];
	globalValue(t, 'navigator', {
		mediaDevices: {
			getUserMedia: () =>
				new Promise((resolve, reject) => {
					const track = { stopped: false, stop: () => (track.stopped = true) };
					tracks.push(track);
					pending.push(() =>
						deny
							? reject(new Error('Permission denied'))
							: resolve({
									getTracks: () => [track],
									getAudioTracks: () => [track],
								}),
					);
				}),
		},
	});
	globalValue(
		t,
		'MediaRecorder',
		class {
			static isTypeSupported() {
				return true;
			}
			mimeType = 'audio/webm';
			state = 'inactive';
			start() {
				this.state = 'recording';
			}
		},
	);
	const node = () => ({ connect() {}, disconnect() {}, gain: {} });
	globalValue(
		t,
		'AudioContext',
		class {
			sampleRate = 48000;
			destination = {};
			async resume() {}
			async close() {}
			createMediaStreamSource = node;
			createAnalyser = node;
			createScriptProcessor = node;
			createGain = node;
		},
	);
	return {
		tracks,
		// Answer every permission prompt that is still open.
		answer() {
			for (const settle of pending.splice(0)) settle();
		},
	};
}

function renderController(errors, overrides = {}) {
	let controller;
	function Harness() {
		controller = useDictationController({
			aiClient: { transcribe: () => assert.fail('must not upload') },
			closeLauncher() {},
			getActiveSessionId: () => 'session-a',
			getSettings: () => ({
				enabled: true,
				provider: 'parakeet',
				endpointUrl: '',
				customModel: '',
				language: 'en',
				prompt: '',
				microphoneDeviceId: '',
				maxDurationSeconds: 30,
			}),
			getDisclosure: () => ({
				serverLabel: 'Server',
				provider: 'parakeet',
				audioDestination: 'selected-server',
				confirmed: true,
				credentialStatus: 'configured',
			}),
			getTargetIdentity: () => ({
				serverId: 'server-a',
				projectId: 'project-a',
				panelId: 'panel-a',
				sessionId: 'session-a',
			}),
			setErrorText: (value) => {
				errors.push(value);
			},
			...overrides,
		});
		return null;
	}
	renderToStaticMarkup(React.createElement(Harness));
	return controller;
}

test('a second start while the microphone is opening does not leak a stream', async (t) => {
	const microphone = installMicrophone(t);
	const errors = [];
	const controller = renderController(errors);

	// Double press while the permission prompt is still open.
	const first = controller.start();
	const second = controller.start();
	microphone.answer();
	await Promise.all([first, second]);
	assert.ok(
		!errors.some((value) => value?.startsWith('Unable to start dictation')),
		`dictation should start: ${errors.join('; ')}`,
	);
	assert.ok(errors.includes('Dictation is already starting.'));
	assert.equal(controller.mediaRecorderRef.current?.state, 'recording');
	assert.equal(microphone.tracks.length, 1, 'only one microphone stream opens');

	// Stopping dictation must release every microphone track that was opened.
	controller.cancel();
	assert.deepEqual(
		microphone.tracks.map((track) => track.stopped),
		microphone.tracks.map(() => true),
		`${microphone.tracks.length} microphone stream(s) opened; every track must stop`,
	);
});

// @covers dictation: Error handling
test('a start after microphone permission is denied asks for the microphone again', async (t) => {
	const microphone = installMicrophone(t, { deny: true });
	const errors = [];
	const controller = renderController(errors);

	const first = controller.start();
	microphone.answer();
	await first;
	assert.match(errors.at(-1), /Unable to start dictation: .*Permission denied/);

	const second = controller.start();
	assert.equal(
		microphone.tracks.length,
		2,
		'the second start opens the microphone',
	);
	microphone.answer();
	await second;
	assert.ok(!errors.includes('Dictation is already starting.'));
});

test('Retry while a start is opening the microphone is refused', async (t) => {
	const microphone = installMicrophone(t);
	const errors = [];
	const controller = renderController(errors);

	const first = controller.start();
	controller.retry();
	assert.equal(microphone.tracks.length, 1, 'Retry opens no second stream');
	assert.equal(errors.at(-1), 'Dictation is already starting.');
	microphone.answer();
	await first;
	controller.cancel();
	assert.ok(microphone.tracks.every((track) => track.stopped));
});

// @covers terminal-workspace: Command Bar terminal targeting
test('Start dictation with no terminal target reports inline and targets no other panel', async (t) => {
	const microphone = installMicrophone(t);
	const errors = [];
	const focused = [];
	const controller = renderController(errors, {
		getActiveSessionId: () => null,
		focusTargetSession: (sessionId) => focused.push(sessionId),
		getTargetIdentity: () =>
			assert.fail('no terminal identity is resolved without a target'),
	});
	await controller.start();
	assert.equal(errors.at(-1), 'Open a terminal before starting dictation.');
	assert.equal(microphone.tracks.length, 0, 'no microphone opens');
	assert.deepEqual(focused, [], 'no other panel is focused');
	assert.equal(controller.mediaRecorderRef.current, null);
});

function installStoppableRecorder(t, { decode = 'immediate' } = {}) {
	let recorder;
	let resolveDecode;
	let markDecodeStarted;
	const decodeStarted = new Promise((resolve) => {
		markDecodeStarted = resolve;
	});
	const track = {
		stopped: false,
		stop() {
			this.stopped = true;
			// A real MediaRecorder fires `stop` when its last track ends.
			if (recorder && recorder.state === 'recording') {
				recorder.state = 'inactive';
				queueMicrotask(() => recorder.onstop?.());
			}
		},
	};
	globalValue(t, 'navigator', {
		mediaDevices: {
			getUserMedia: async () => ({
				getTracks: () => [track],
				getAudioTracks: () => [track],
			}),
		},
	});
	globalValue(
		t,
		'MediaRecorder',
		class {
			static isTypeSupported() {
				return true;
			}
			mimeType = 'audio/webm';
			state = 'inactive';
			stopCalls = 0;
			ondataavailable = null;
			onstop = null;
			onerror = null;
			constructor() {
				recorder = this;
			}
			start() {
				this.state = 'recording';
			}
			stop() {
				this.stopCalls += 1;
				if (this.state !== 'recording') return;
				this.state = 'inactive';
				// MediaRecorder fires `stop` asynchronously, after the current task.
				queueMicrotask(() => this.onstop?.());
			}
		},
	);
	const node = () => ({ connect() {}, disconnect() {}, gain: {} });
	globalValue(
		t,
		'AudioContext',
		class {
			sampleRate = 48000;
			destination = {};
			async resume() {}
			async close() {}
			async decodeAudioData() {
				if (decode === 'deferred') {
					markDecodeStarted();
					await new Promise((resolve) => {
						resolveDecode = resolve;
					});
				}
				return {
					numberOfChannels: 1,
					length: 0,
					sampleRate: 48000,
					getChannelData: () => new Float32Array(0),
				};
			}
			createMediaStreamSource = node;
			createAnalyser = node;
			createScriptProcessor = () => node();
			createGain = node;
		},
	);
	return {
		track,
		decodeStarted,
		answerDecode: () => resolveDecode?.(),
		get recorder() {
			return recorder;
		},
	};
}

// @covers dictation: Recording flow
test('cancelling while transcribing cancels the request and discards the transcript', async (t) => {
	installStoppableRecorder(t);
	const errors = [];
	const inserted = [];
	const cancelledRequests = [];
	let transcribeRequest;
	let transcribeOptions;
	let resolveTranscribe;
	let markTranscribeStarted;
	const transcribeStarted = new Promise((resolve) => {
		markTranscribeStarted = resolve;
	});
	const controller = renderController(errors, {
		aiClient: {
			cancel: (requestId) => {
				cancelledRequests.push(requestId);
				return Promise.resolve();
			},
			transcribe: (request, options) => {
				transcribeRequest = request;
				transcribeOptions = options;
				return new Promise((resolve) => {
					resolveTranscribe = resolve;
					markTranscribeStarted();
				});
			},
		},
		hasTargetSession: () => true,
		sendTerminalInput: (sessionId, input) =>
			inserted.push({ sessionId, input }),
	});

	await controller.start();
	assert.equal(
		controller.mediaRecorderRef.current?.state,
		'recording',
		'dictation starts recording',
	);

	// Speech was captured, so stopping reaches transcription.
	controller.pcmChunksRef.current = [Float32Array.from([0.5, 0.5])];
	controller.pcmLengthRef.current = 2;
	controller.pcmSampleRateRef.current = 48000;
	controller.peakRmsRef.current = 0.5;

	// Stop, then wait until the transcription request is in flight.
	controller.stop();
	await transcribeStarted;

	// The overlay still offers Cancel while transcribing; the user presses it.
	controller.cancel();

	// The provider answers after the cancel.
	resolveTranscribe({ text: 'rm -rf build' });
	await new Promise((resolve) => setTimeout(resolve, 0));

	assert.deepEqual(
		inserted,
		[],
		'a transcript cancelled during transcription must not be typed',
	);
	assert.equal(
		cancelledRequests.length,
		1,
		'the in-flight request is cancelled',
	);
	assert.equal(
		cancelledRequests[0],
		transcribeRequest.requestId,
		'the exact in-flight request is cancelled',
	);
	assert.ok(
		transcribeOptions?.signal instanceof AbortSignal,
		'the transcription carries an abort signal',
	);
	assert.ok(
		transcribeOptions.signal.aborted,
		'cancelling aborts the transcription signal',
	);
	assert.deepEqual(errors.filter(Boolean), [], 'cancelling reports no failure');
});

// @covers dictation: Recording flow
test('cancelling while still capturing uploads nothing and reports no failure', async (t) => {
	const microphone = installStoppableRecorder(t);
	const errors = [];
	let uploaded = false;
	const controller = renderController(errors, {
		aiClient: {
			cancel: () => Promise.resolve(),
			transcribe: () => {
				uploaded = true;
				return Promise.resolve({ text: 'should not be used' });
			},
		},
		hasTargetSession: () => true,
		sendTerminalInput: () => assert.fail('nothing is typed'),
	});

	await controller.start();
	assert.equal(controller.mediaRecorderRef.current?.state, 'recording');

	// MediaRecorder delivered a chunk before the cancel. Cleanup does not clear
	// the MediaRecorder chunks, so an uncancelled recording would upload it.
	controller.chunksRef.current = [new Blob([new Uint8Array([1, 2, 3, 4])])];

	// Cancel while still recording stops the recorder, which fires `onstop`.
	controller.cancel();
	await new Promise((resolve) => setTimeout(resolve, 0));

	assert.equal(microphone.recorder.stopCalls, 1, 'cancel stops the recorder');
	assert.equal(uploaded, false, 'a cancelled recording is not uploaded');
	assert.ok(microphone.track.stopped, 'the microphone track is released');
	assert.deepEqual(errors.filter(Boolean), [], 'cancelling reports no failure');
});

// @covers dictation: Recording flow
test('cancelling while the captured audio is being measured discards the recording', async (t) => {
	const microphone = installStoppableRecorder(t, { decode: 'deferred' });
	const errors = [];
	const inserted = [];
	let uploaded = false;
	const controller = renderController(errors, {
		aiClient: {
			cancel: () => Promise.resolve(),
			transcribe: () => {
				uploaded = true;
				return Promise.resolve({ text: 'should not be used' });
			},
		},
		hasTargetSession: () => true,
		sendTerminalInput: (sessionId, input) =>
			inserted.push({ sessionId, input }),
	});

	await controller.start();

	// Quiet, captured audio makes the stop path measure the blob before uploading.
	controller.pcmChunksRef.current = [Float32Array.from([0.001])];
	controller.pcmLengthRef.current = 1;
	controller.pcmSampleRateRef.current = 48000;
	controller.peakRmsRef.current = 0;
	controller.stop();
	await microphone.decodeStarted;

	// The user cancels while the blob is still being measured.
	controller.cancel();
	microphone.answerDecode();
	await new Promise((resolve) => setTimeout(resolve, 0));

	assert.equal(uploaded, false, 'nothing is uploaded');
	assert.deepEqual(inserted, [], 'nothing is typed');
	assert.deepEqual(errors.filter(Boolean), [], 'cancelling reports no failure');
});
