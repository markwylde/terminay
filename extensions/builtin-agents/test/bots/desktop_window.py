"""Bounded observations of managed windows on the real-container test display."""

import os
import struct
import subprocess
import time


class XProbeError(RuntimeError):
    """An X command failed before it could establish window state."""


def read_x(deadline, *command):
    remaining = deadline - time.monotonic()
    name = " ".join(command)
    if remaining <= 0:
        raise XProbeError(f"deadline reached before {name}")
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            env={**os.environ, "LC_ALL": "C"},
            timeout=min(2, remaining),
        )
    except subprocess.TimeoutExpired as error:
        raise XProbeError(f"{name} timed out") from error
    if result.returncode:
        detail = result.stderr.decode(errors="replace").strip()
        raise XProbeError(f"{name} exited {result.returncode}: {detail}")
    return result.stdout


def wait_for_observation(timeout, observe, process=None):
    deadline = time.monotonic() + timeout
    state = "no successful X observation"
    x_error = None
    while time.monotonic() < deadline:
        if process is not None and process.poll() is not None:
            raise RuntimeError(f"PID {process.pid} exited with status {process.returncode}")
        try:
            result, state, probe_error = observe(deadline)
        except XProbeError as error:
            x_error = str(error)
        else:
            x_error = probe_error or x_error
            if result is not None:
                if process is not None and process.poll() is not None:
                    raise RuntimeError(f"PID {process.pid} exited with status {process.returncode}")
                return result
        time.sleep(min(0.1, max(0, deadline - time.monotonic())))
    if x_error:
        state += f"; last X error: {x_error}"
    raise TimeoutError(f"No ready window within {timeout}s: {state}")


def wait_for_window_manager(timeout):
    def observe(deadline):
        read_x(deadline, "wmctrl", "-m")
        read_x(deadline, "wmctrl", "-lp")
        return True, "window manager ready", None

    wait_for_observation(timeout, observe)


def wait_for_window(timeout, *, title=None, process=None, decode_frame=None):
    """Find a viewable browser window or a painted client owned by a launched app."""
    description = f"PID {process.pid}" if process is not None else repr(title)

    def observe(deadline):
        clients = read_x(deadline, "wmctrl", "-lp").decode(errors="replace")
        state = f"no managed client for {description}"
        x_error = None
        for line in clients.splitlines():
            if time.monotonic() >= deadline:
                break
            fields = line.split(maxsplit=4)
            if len(fields) < 4:
                continue
            window, _, pid, _ = fields[:4]
            client_title = fields[4] if len(fields) == 5 else ""
            if (process is not None and pid != str(process.pid)) or (
                process is None and client_title != title
            ):
                continue
            try:
                info = read_x(deadline, "xwininfo", "-id", window)
                if b"Map State: IsViewable" not in info:
                    state = f"client {window} for {description} is not viewable"
                    continue
                if process is not None:
                    image = read_x(deadline, "xwd", "-silent", "-nobdrs", "-id", window)
                    try:
                        width, height, pixels = decode_frame(image)
                    except (ValueError, struct.error) as error:
                        x_error = f"invalid capture of client {window}: {error}"
                        continue
                    if pixels == pixels[:3] * (width * height):
                        state = f"client {window} for {description} has a uniform frame"
                        continue
                    owner = read_x(deadline, "xprop", "-id", window, "_NET_WM_PID")
                    if owner.rpartition(b"=")[2].strip() != pid.encode():
                        state = f"client {window} changed owner during capture"
                        continue
                return window, state, x_error
            except XProbeError as error:
                # The window can disappear or unmap between the list and capture.
                # Keep other candidates in the snapshot eligible.
                x_error = str(error)
        return None, state, x_error

    return wait_for_observation(timeout, observe, process)
