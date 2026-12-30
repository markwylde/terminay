"""Run the desktop gate against a busy X tree in a disposable bot container.

Run with the container's normal DISPLAY=:1, sandbox, and bot user. Pass the
path to either revision's desktop-gate.sh. Limit the container to one CPU.
"""

import ctypes
from pathlib import Path
import subprocess
import sys
import time


def x_function(library, name, result, *arguments):
    function = getattr(library, name)
    function.argtypes = arguments
    function.restype = result
    return function


def create_unmanaged_tree():
    library = ctypes.CDLL("libX11.so.6")
    pointer = ctypes.c_void_p
    window = ctypes.c_ulong
    integer = ctypes.c_int
    unsigned = ctypes.c_uint
    display = x_function(library, "XOpenDisplay", pointer, ctypes.c_char_p)(None)
    if not display:
        raise RuntimeError("cannot open the gate's display")
    root = x_function(library, "XDefaultRootWindow", window, pointer)(display)
    create = x_function(library, "XCreateSimpleWindow", window, pointer,
                        window, integer, integer, unsigned, unsigned, unsigned, window, window)
    tree = create(display, root, -100, -100, 1, 1, 0, 0, 0)
    for _ in range(160):
        branch = create(display, tree, 0, 0, 1, 1, 0, 0, 0)
        for _ in range(1000):
            create(display, branch, 0, 0, 1, 1, 0, 0, 0)
    x_function(library, "XSync", integer, pointer, integer)(display, 0)
    return display


def main():
    gate = subprocess.Popen(["bash", sys.argv[1]])
    deadline = time.monotonic() + 120
    effect_log = Path("/tmp/effectcraft.log")
    while not effect_log.exists() and gate.poll() is None and time.monotonic() < deadline:
        time.sleep(0.01)
    if gate.poll() is not None:
        return gate.returncode
    if not effect_log.exists():
        raise TimeoutError("the gate did not launch EffectCraft")

    # Keep the X connection open until the gate exits.
    display = create_unmanaged_tree()
    print("unmanaged tree ready", flush=True)
    while gate.poll() is None and time.monotonic() < deadline:
        if "first frame drawn" in effect_log.read_text(errors="replace"):
            for command in (["xprop", "-root", "_NET_CLIENT_LIST"], ["wmctrl", "-lp"]):
                started = time.monotonic()
                result = subprocess.run(command, capture_output=True, text=True, timeout=2)
                print(f"{command[0]} returned in {time.monotonic() - started:.3f}s", result.stdout, flush=True)
            break
        time.sleep(0.25)
    status = gate.wait(timeout=max(0, deadline - time.monotonic()))
    library = ctypes.CDLL("libX11.so.6")
    x_function(library, "XCloseDisplay", ctypes.c_int, ctypes.c_void_p)(display)
    return status


if __name__ == "__main__":
    sys.exit(main())
