// A stand-in for dist/cli.js in standalone-server-helper.test.mjs. It starts
// a long-lived child of its own (in its process group), then prints a
// readiness line describing itself. STAND_IN_MODE:
//   ready        exit on SIGTERM, leaving the child behind
//   ignore-term  ignore SIGTERM
//   exit-early   say why on stderr and exit before readiness
//   silent       say something on stderr, then never print readiness
import { spawn } from 'node:child_process';

const mode = process.env.STAND_IN_MODE ?? 'ready';
if (mode === 'exit-early') {
	process.stderr.write('stand-in: refused to start\n');
	process.exit(3);
}
if (mode === 'silent') {
	process.stderr.write('stand-in: staying quiet\n');
	setInterval(() => {}, 1000);
} else {
	start();
}

function start() {
	const grandchild = spawn(
		process.execPath,
		['-e', 'setInterval(() => {}, 1000)'],
		{
			stdio: 'ignore',
		},
	);
	if (mode === 'ignore-term') process.on('SIGTERM', () => undefined);
	else process.on('SIGTERM', () => process.exit(0));
	process.stdout.write(
		`${JSON.stringify({ ready: true, pid: process.pid, grandchild: grandchild.pid, env: process.env })}\n`,
	);
	setInterval(() => {}, 1000);
}
