## Before

- Main run 36954, job 211503, logged a first frame at 19:12:31.276 after EffectCraft created its app at 19:12:26.072. The last recursive search used the remaining 1.5756 seconds. All other jobs succeeded or were skipped. The overlapping Bot UI and WebRTC jobs ran on other Pop!_OS runner instances. This identifies concurrent work but does not quantify CPU pressure or X responsiveness on that host.
- On the unchanged gate and a fresh image built by `npm run test:bots:mcp-real`, a one-CPU container with 160 groups of 1,000 unrelated, unmapped X children reproduced the assertion after the first frame. An independent root query returned in 26 ms and `wmctrl -lp` listed EffectCraft's real PID and window in 6 ms. The recursive search was still running when its last 0.556 seconds expired.
- At a quarter CPU the unchanged production-image gate also failed, before the first frame could be confirmed. Removing Chromium or also capping Mesa to two workers did not pass the same 12-second wait. A longer isolated measurement found the viewable window at 12.007 seconds. At normal CPU load without extra X children the baseline passed.

## After

- With the same one-CPU X workload, the revised gate confirmed EffectCraft's painted client in 3.002 seconds. It also verified Chromium and all 13 pinned creative apps. Both runs used the freshly generated production bot image, the same Chromium and Mesa builds, the bot user and the browser seccomp policy. The local Docker daemon used the installed `terminay-bot` AppArmor profile so Chromium could start its own sandbox.
- Keep 12 seconds for the other creative apps. EffectCraft gets 16 seconds for its software compositor's first frame, with the measured startup time visible on success. Individual X probes use at most two seconds of that budget. The new observer passed the one-CPU X-tree check with the original 12-second limit. The quarter-CPU test confirmed EffectCraft in 14.893 seconds. Three consecutive normal-load runs confirmed all 13 apps and Chromium. EffectCraft took 2.846, 3.211, and 3.297 seconds.

## Checks

The full production-image runner passed the native CLI and desktop gates and 13 runtime tests. Its optional memory canary was skipped. Ten focused observer tests, lint, all 31 workspace typechecks and spec coverage passed. The final follow-up also passed the desktop gate with all 13 app captures. The archived X-load driver reproduced the unchanged failure after a first frame and passed on the revised gate.

## Reproduce

Use a freshly built bot harness image from `npm run test:bots:mcp-real` and its browser seccomp profile. Run the desktop gate as the bot user on an isolated network. Set `--cpus 0.25` for the rendering-pressure case. For the X-tree case, use `--cpus 1`, mount `evidence/reproduce-x-tree.py` read-only and run it with Python in the container, passing `/tmp/bots/desktop-gate.sh`. Repeat against the unchanged and updated gates on the same image.
