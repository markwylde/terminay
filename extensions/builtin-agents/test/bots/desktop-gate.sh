set -euo pipefail
trap 'result=$?; if [ "$result" -ne 0 ]; then for log in /tmp/x.log /tmp/desktop.log /tmp/browser.log /tmp/terminay-browser.log; do if [ -f "$log" ]; then printf "\n%s\n" "$log"; tail -n 100 "$log"; fi; done; fi; exit "$result"' EXIT
export HOME=/home/bot DISPLAY=:1 PYTHONUNBUFFERED=1
export PYTHONPATH="$(dirname "$0")${PYTHONPATH:+:$PYTHONPATH}"
mkdir -p /tmp/.X11-unix
Xvnc :1 -rfbport 5901 -SecurityTypes None -localhost yes -geometry 1440x900 -depth 24 >/tmp/x.log 2>&1 &
for i in $(seq 1 50); do [ -S /tmp/.X11-unix/X1 ] && break; sleep .1; done
if [ ! -S /tmp/.X11-unix/X1 ]; then
    echo "Xvnc did not create its display socket" >&2
    exit 1
fi
terminay-desktop-session >/tmp/desktop.log 2>&1 &
python3 -c 'from desktop_window import wait_for_window_manager; wait_for_window_manager(45)'
terminay-browser >/tmp/browser.log 2>&1 &
python3 - <<'PY'
from desktop_window import wait_for_window

window = wait_for_window(45, title="about:blank - Chromium")
print(f"Chromium: viewable window {window}")
PY
curl -fsS --max-time 10 http://127.0.0.1:9223/terminay-desktop/health
curl -fsS --max-time 10 http://127.0.0.1:9223/json/version
python3 - <<'PY'
import json
import urllib.request

with urllib.request.urlopen('http://127.0.0.1:9223/terminay-desktop/screenshot', timeout=10) as response:
    screenshot = json.load(response)
assert screenshot["png"], "Chromium desktop screenshot is empty"
print("screenshot:", screenshot.keys())
PY
python3 - <<'PY'
import os
from pathlib import Path
import runpy
import signal
import subprocess
import time

from desktop_window import wait_for_window

decode_frame = runpy.run_path("/usr/local/bin/terminay-desktop-control.py")["xwd_to_rgb"]
apps = "photocraft vectorcraft filmcraft lightcraft pdfcraft effectcraft designcraft figcraft wordcraft soundcraft deckcraft cadcraft gridcraft".split()
for app in apps:
    log_path = Path("/tmp") / f"{app}.log"
    with log_path.open("wb") as log:
        started = time.monotonic()
        process = subprocess.Popen([app], stdout=log, stderr=log, start_new_session=True)
        try:
            # EffectCraft compiles its software compositor before mapping.
            # A fresh quarter-CPU container took just over 12 seconds to map it.
            frame_budget = 16 if app == "effectcraft" else 12
            window = wait_for_window(frame_budget, process=process, decode_frame=decode_frame)
            print(f"{app}: rendered window {window} for PID {process.pid} ({time.monotonic() - started:.3f}s)")
        except Exception:
            print(f"{app} (PID {process.pid}) log:")
            print(log_path.read_text(errors="replace")[-2000:])
            raise
        finally:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            finally:
                # The group can outlive its leader.
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait(timeout=5)
PY
