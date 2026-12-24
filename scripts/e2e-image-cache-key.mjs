import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// The shared image carries the tracked source, including the workflow files
// and Dockerfiles that the script tests read. Key the image on that snapshot.
const { stdout } = await run("git", [
	"ls-files",
	"-s",
	"--",
	".",
]);

if (!stdout) throw new Error("the E2E Docker build context is empty");

process.stdout.write(
	createHash("sha256").update(stdout).digest("hex"),
);
