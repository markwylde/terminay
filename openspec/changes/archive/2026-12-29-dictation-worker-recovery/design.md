## Context

After setup loads the model and writes the install marker, Parakeet keeps a child process warm. A worker failure writes the same error field as a setup failure. Status reports that error and transcription exits before it can start a worker.

## Goals

Let a later dictation use the existing installation after an idle exit, an exit with pending work, or a startup timeout. Bound model startup and let simultaneous requests wait for the same process.

## Decisions

- Treat setup errors as installation status and worker errors as failures of the current worker. The setup caller reports failure to load the model as a setup error and writes the installation marker after loading succeeds. Recheck setup state before starting a worker so only setup can start one while the environment is being replaced. Outside setup, status checks the existing marker, Python, worker script, and ffmpeg when the worker is absent.
- Every caller awaits the same startup promise and uses the child it resolves to. A process handle alone gives no assurance that the model is ready. A worker termination closes its line reader, clears its startup timer, and rejects startup waiters and in-flight requests. The timeout terminates the hung process. Guard cleanup with the identity of the current child so late events cannot affect a replacement.
- Start workers only on demand or during explicit setup. One startup attempt per request bounds retries, and failed audio needs a new user request. Eager restarts could contend for memory immediately after the system kills a worker.
- Terminay Server owns the process, audio conversion, and local files. Recovery uses the installed environment and the existing selected-server provider boundary.

## Risks / Trade-offs

The first dictation after an exit pays the model startup cost. If startup fails repeatedly, each later request can make one bounded attempt. Concurrent callers share an attempt while it is in progress.
