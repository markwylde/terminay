// A stand-in for the server: a 50 ms timer that allocates and reads its own
// files. Prints how late the timer ever ran.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const seconds = Number(process.argv[2]);
const start = performance.now();
let last = start;
let worst = 0;
let late = 0;
let kept = [];
let n = 0;
const timer = setInterval(() => {
	const now = performance.now();
	const lag = now - last - 50;
	worst = Math.max(worst, lag);
	if (lag > 1000) late += 1;
	const data = readFileSync('/data/server', { flag: 'r' });
	createHash('sha256').update(data).digest('hex');
	kept.push(JSON.parse(JSON.stringify(Array.from({ length: 2000 }, (_, i) => ({ i, n })))));
	if (kept.length > 20) kept = [];
	n += 1;
	last = performance.now();
	worst = Math.max(worst, last - now);
	if (last - now > 1000) late += 1;
	if (now - start > seconds * 1000) {
		clearInterval(timer);
		console.log(`ticks ${n}; longest stall ${Math.round(worst)} ms; stalls over 1 s: ${late}`);
	}
}, 50);
