import asyncio
import importlib.util
import json
import os
import struct
import subprocess
import shutil
import sys
sys.dont_write_bytecode = True
import time
import unittest
import zlib

_spec = importlib.util.spec_from_file_location(
    "terminay_desktop_control", os.path.join(os.path.dirname(__file__), "bin/terminay-desktop-control.py")
)
control = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(control)

SCREEN = (1280, 800)


def xdotool_args(steps):
    return [value for group in steps for kind, value in group if kind == "xdotool"]


def step_kinds(steps):
    return [(kind, value) for group in steps for kind, value in group if kind in ("xdotool", "move")]


class PlanActionsTest(unittest.TestCase):
    def test_click_moves_then_clicks(self):
        steps = control.plan_actions([{"type": "click", "x": 10.4, "y": 20}], SCREEN)
        self.assertEqual(step_kinds(steps), [
            ("move", (10, 20)),
            ("xdotool", ["click", "--repeat", "1", "--delay", "80", "1"]),
        ])

    def test_click_without_point_clicks_in_place(self):
        steps = control.plan_actions([{"type": "click", "button": "right", "count": 2}], SCREEN)
        self.assertEqual(xdotool_args(steps), [["click", "--repeat", "2", "--delay", "80", "3"]])

    def test_double_and_right_click(self):
        steps = control.plan_actions([
            {"type": "double_click", "x": 1, "y": 1},
            {"type": "right_click", "x": 2, "y": 2},
        ], SCREEN)
        clicks = [args for args in xdotool_args(steps) if args[0] == "click"]
        self.assertEqual(clicks, [
            ["click", "--repeat", "2", "--delay", "80", "1"],
            ["click", "--repeat", "1", "--delay", "80", "3"],
        ])

    def test_type_passes_text_as_single_argument(self):
        text = "hello; rm -rf / $(whoami)\n"
        steps = control.plan_actions([{"type": "type", "text": text}], SCREEN)
        self.assertEqual(xdotool_args(steps), [["type", "--delay", "12", "--", text]])

    def test_key_accepts_combos_and_sequences(self):
        steps = control.plan_actions([{"type": "key", "keys": "ctrl+shift+t Return"}], SCREEN)
        self.assertEqual(xdotool_args(steps), [["key", "--delay", "40", "--", "ctrl+shift+t", "Return"]])

    def test_key_rejects_shell_like_input(self):
        for keys in ["ctrl+l; rm", "$(id)", "a b|c", "--help", "ctrl+"]:
            with self.assertRaises(control.ActionError, msg=keys):
                control.plan_actions([{"type": "key", "keys": keys}], SCREEN)

    def test_coordinates_must_be_on_screen(self):
        with self.assertRaisesRegex(control.ActionError, r"actions\[1\]: x must be between 0 and 1279"):
            control.plan_actions([{"type": "move", "x": 1, "y": 1}, {"type": "move", "x": 1280, "y": 1}], SCREEN)
        with self.assertRaises(control.ActionError):
            control.plan_actions([{"type": "move", "x": True, "y": 1}], SCREEN)

    def test_scroll_and_drag(self):
        steps = control.plan_actions([
            {"type": "scroll", "x": 5, "y": 6, "direction": "down", "amount": 4},
            {"type": "drag", "fromX": 0, "fromY": 0, "toX": 100, "toY": 50},
        ], SCREEN)
        args = xdotool_args(steps)
        self.assertIn(["click", "--repeat", "4", "--delay", "40", "5"], args)
        self.assertIn(["mousedown", "1"], args)
        self.assertEqual(args[-1], ["mouseup", "1"])
        moves = [value for kind, value in step_kinds(steps) if kind == "move"]
        self.assertEqual(moves[0], (5, 6))
        self.assertEqual(moves[1], (0, 0))
        self.assertEqual(moves[-1], (100, 50))
        self.assertNotIn("mousemove", [arg[0] for arg in args])

    def test_waits_are_bounded(self):
        with self.assertRaises(control.ActionError):
            control.plan_actions([{"type": "wait", "ms": 10001}], SCREEN)
        with self.assertRaisesRegex(control.ActionError, "waits may total"):
            control.plan_actions([{"type": "wait", "ms": 10000}] * 4, SCREEN)

    def test_launch_only_known_apps_and_safe_urls(self):
        steps = control.plan_actions([{"type": "launch", "app": "browser", "url": "https://example.com"}], SCREEN)
        self.assertEqual(steps[0][0], ("launch", ["browser", "https://example.com"]))
        for action in [
            {"type": "launch", "app": "bash"},
            {"type": "launch", "app": "browser", "url": "javascript:alert(1)"},
            {"type": "launch", "app": "terminal", "url": "https://example.com"},
        ]:
            with self.assertRaises(control.ActionError):
                control.plan_actions([action], SCREEN)

    def test_batch_limits(self):
        with self.assertRaises(control.ActionError):
            control.plan_actions([], SCREEN)
        with self.assertRaises(control.ActionError):
            control.plan_actions([{"type": "wait", "ms": 0}] * 51, SCREEN)
        with self.assertRaises(control.ActionError):
            control.plan_actions([{"type": "type", "text": "x" * 5001}], SCREEN)
        with self.assertRaisesRegex(control.ActionError, "type must be one of"):
            control.plan_actions([{"type": "exec", "cmd": "id"}], SCREEN)


def xwd_dump(width, height, pixels, byte_order=0, pad=0, ncolors=2, bits_per_pixel=32, pixel_bytes=4,
             visual_class=4, colormap=None):
    name = b"root\x00"
    header_size = 100 + len(name)
    bytes_per_line = width * pixel_bytes + pad
    if colormap is not None:
        ncolors = len(colormap)
    fields = [
        header_size, 7, 2, 24, width, height, 0, byte_order, 32, byte_order, 32, bits_per_pixel,
        bytes_per_line, visual_class, 0xFF0000, 0x00FF00, 0x0000FF, 8, 256, ncolors, width, height, 0, 0, 0,
    ]
    if colormap is None:
        colors = b"\x00" * (12 * ncolors)
    else:
        colors = b"".join(struct.pack(">IHHHBB", pixel, r, g, b, 7, 0) for pixel, r, g, b in colormap)
    rows = []
    for y in range(height):
        row = b""
        for x in range(width):
            r, g, b = pixels[y * width + x]
            value = (r << 16) | (g << 8) | b
            packed = struct.pack("<I" if byte_order == 0 else ">I", value)
            row += (packed[:pixel_bytes] if byte_order == 0 else packed[4 - pixel_bytes:])
        rows.append(row + b"\x00" * pad)
    return struct.pack(">25I", *fields) + name + colors + b"".join(rows)


class ScreenshotTest(unittest.TestCase):
    PIXELS = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (10, 20, 30), (200, 100, 50), (1, 2, 3)]

    def expected(self):
        return bytes(channel for pixel in self.PIXELS for channel in pixel)

    def test_decodes_lsb_first_dump(self):
        width, height, rgb = control.xwd_to_rgb(xwd_dump(3, 2, self.PIXELS))
        self.assertEqual((width, height), (3, 2))
        self.assertEqual(rgb, self.expected())

    def test_decodes_msb_first_dump_with_row_padding(self):
        _, _, rgb = control.xwd_to_rgb(xwd_dump(3, 2, self.PIXELS, byte_order=1, pad=4))
        self.assertEqual(rgb, self.expected())

    def test_decodes_packed_24bpp_rows_padded_to_32bpp_width(self):
        # Debian 13's xwd against Xtigervnc: 3-byte pixels, bytes_per_line = width * 4.
        # Reading them as 4-byte pixels squashes the screen to 75% width and stripes colour.
        _, _, rgb = control.xwd_to_rgb(xwd_dump(3, 2, self.PIXELS, bits_per_pixel=24, pixel_bytes=3, pad=3, visual_class=5, ncolors=0))
        self.assertEqual(rgb, self.expected())

    def test_decodes_packed_24bpp_dump(self):
        _, _, rgb = control.xwd_to_rgb(xwd_dump(3, 2, self.PIXELS, bits_per_pixel=24, pixel_bytes=3, pad=2))
        self.assertEqual(rgb, self.expected())
        _, _, rgb = control.xwd_to_rgb(xwd_dump(3, 2, self.PIXELS, byte_order=1, bits_per_pixel=24, pixel_bytes=3))
        self.assertEqual(rgb, self.expected())

    def test_applies_a_direct_color_colormap(self):
        # Identity ramp except channel value 255 maps to 128 (16-bit colormap values).
        ramp = [(value << 16 | value << 8 | value, value * 257, value * 257, value * 257) for value in range(256)]
        ramp[255] = (0xFFFFFF, 128 * 257, 128 * 257, 128 * 257)
        _, _, rgb = control.xwd_to_rgb(xwd_dump(3, 2, self.PIXELS, bits_per_pixel=24, pixel_bytes=3, visual_class=5, colormap=ramp))
        expected = bytes(128 if channel == 255 else channel for channel in self.expected())
        self.assertEqual(rgb, expected)

    def test_encodes_a_valid_png(self):
        png = control.encode_png(3, 2, self.expected())
        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
        width, height = struct.unpack(">II", png[16:24])
        self.assertEqual((width, height), (3, 2))
        idat_length = struct.unpack(">I", png[33:37])[0]
        raw = zlib.decompress(png[41:41 + idat_length])
        self.assertEqual(raw, b"\x00" + self.expected()[:9] + b"\x00" + self.expected()[9:])

    def test_rejects_unsupported_formats(self):
        dump = bytearray(xwd_dump(1, 1, [(0, 0, 0)]))
        dump[44:48] = struct.pack(">I", 16)  # bits_per_pixel
        with self.assertRaises(ValueError):
            control.xwd_to_rgb(bytes(dump))


class FakeDesktop(control.Desktop):
    """Desktop whose commands are recorded instead of run."""

    def __init__(self, pointer):
        super().__init__(":99", "/bin/true")
        self.current = pointer
        self.commands = []

    async def run(self, argv, timeout=control.COMMAND_TIMEOUT_SEC):
        self.commands.append(argv)
        if argv[:2] == ["xdotool", "mousemove"]:
            self.current = (int(argv[-2]), int(argv[-1]))
        return b""

    async def pointer(self):
        return self.current

    async def screen_size(self):
        return SCREEN


class PointerMoveTest(unittest.IsolatedAsyncioTestCase):
    async def test_skips_a_move_to_the_current_position(self):
        # `mousemove --sync` to where the pointer already is never returns.
        desktop = FakeDesktop((900, 560))
        await desktop.act([{"type": "drag", "fromX": 900, "fromY": 560, "toX": 970, "toY": 520}], False)
        moves = [argv for argv in desktop.commands if argv[:2] == ["xdotool", "mousemove"]]
        self.assertNotIn(["xdotool", "mousemove", "--sync", "900", "560"], moves)
        self.assertEqual(moves[-1], ["xdotool", "mousemove", "--sync", "970", "520"])

    async def test_moves_when_the_pointer_is_elsewhere(self):
        desktop = FakeDesktop((0, 0))
        result = await desktop.act([{"type": "click", "x": 10, "y": 20}], False)
        self.assertTrue(result["ok"])
        self.assertEqual(desktop.commands[0], ["xdotool", "mousemove", "--sync", "10", "20"])


WMCTRL_OUTPUT = """0x01800003  0 412    bird-b48ef2ca Untitled \u2014 KolourPaint
0x00e00004 -1 0      bird-b48ef2ca
0x00200003 -1 32     bird-b48ef2ca xfce4-panel
0x00a00002  0 0      bird-b48ef2ca
0x01200003  0 380    N/A vms@bird: ~
garbage line
"""


class WindowsTest(unittest.TestCase):
    def test_parses_wmctrl_client_list(self):
        windows = control.parse_window_list(WMCTRL_OUTPUT)
        self.assertEqual(windows, [
            {"id": "0x01800003", "title": "Untitled \u2014 KolourPaint", "pid": 412},
            {"id": "0x00a00002", "title": "", "pid": None},
            {"id": "0x01200003", "title": "vms@bird: ~", "pid": 380},
        ])

    def test_plans_window_actions_for_listed_windows_only(self):
        windows = control.parse_window_list(WMCTRL_OUTPUT)
        self.assertEqual(control.plan_window_action({"action": "focus", "windowId": "0x01800003"}, windows, SCREEN),
                         [["wmctrl", "-i", "-a", "0x01800003"]])
        self.assertEqual(control.plan_window_action({"action": "close", "windowId": "0X01800003"}, windows, SCREEN),
                         [["wmctrl", "-i", "-c", "0x01800003"]])
        move = control.plan_window_action({"action": "move", "windowId": "0x01800003", "x": 0, "y": 0, "width": 640}, windows, SCREEN)
        self.assertEqual(move[-1], ["wmctrl", "-i", "-r", "0x01800003", "-e", "0,0,0,640,-1"])
        with self.assertRaisesRegex(control.ActionError, "windowId must be"):
            control.plan_window_action({"action": "focus", "windowId": "0x0badbeef"}, windows, SCREEN)
        with self.assertRaisesRegex(control.ActionError, "action must be"):
            control.plan_window_action({"action": "kill", "windowId": "0x01800003"}, windows, SCREEN)
        with self.assertRaisesRegex(control.ActionError, "move needs"):
            control.plan_window_action({"action": "move", "windowId": "0x01800003"}, windows, SCREEN)
        with self.assertRaises(control.ActionError):
            control.plan_window_action({"action": "move", "windowId": "0x01800003", "x": 5000}, windows, SCREEN)


class CropAndZoomTest(unittest.TestCase):
    # 4x2 image; each pixel's red channel is its index.
    RGB = bytes(channel for index in range(8) for channel in (index, 0, 0))

    def test_crops_a_region(self):
        crop = control.crop_rgb(self.RGB, 4, {"x": 1, "y": 0, "width": 2, "height": 2})
        self.assertEqual(crop[0::3], bytes([1, 2, 5, 6]))

    def test_clips_regions_to_the_screen(self):
        self.assertEqual(control.clip_region({"x": -10, "y": 790, "width": 50, "height": 50}, SCREEN),
                         {"x": 0, "y": 790, "width": 40, "height": 10})
        self.assertIsNone(control.clip_region({"x": 1300, "y": 0, "width": 10, "height": 10}, SCREEN))

    def test_zoom_scale_fits_the_screen_and_caps_at_4x(self):
        self.assertEqual(control.zoom_scale({"x": 0, "y": 0, "width": 100, "height": 50}, SCREEN), 4)
        self.assertEqual(control.zoom_scale({"x": 0, "y": 0, "width": 500, "height": 300}, SCREEN), 2)
        self.assertEqual(control.zoom_scale({"x": 0, "y": 0, "width": 1000, "height": 100}, SCREEN), 1)

    def test_scales_with_nearest_neighbour_blocks(self):
        scaled = control.scale_rgb(bytes([1, 0, 0, 2, 0, 0]), 2, 1, 2)
        self.assertEqual(scaled[0::3], bytes([1, 1, 2, 2, 1, 1, 2, 2]))

    def test_parses_and_validates_region_parameters(self):
        self.assertEqual(control.parse_region({"x": ["10"], "y": ["20"], "width": ["30"], "height": ["40"]}, SCREEN),
                         {"x": 10, "y": 20, "width": 30, "height": 40})
        for params in [{"x": ["1"]}, {"x": ["a"], "y": ["0"], "width": ["1"], "height": ["1"]},
                       {"x": ["0"], "y": ["0"], "width": ["0"], "height": ["1"]},
                       {"x": ["2000"], "y": ["0"], "width": ["5"], "height": ["5"]}]:
            with self.assertRaises(control.ActionError, msg=params):
                control.parse_region(params, SCREEN)


class RouterTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.cdp_requests = []

        async def fake_cdp(reader, writer):
            head = await reader.readuntil(b"\r\n\r\n")
            self.cdp_requests.append(head.split(b"\r\n", 1)[0].decode())
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
            await writer.drain()
            writer.close()

        self.cdp = await asyncio.start_server(fake_cdp, "127.0.0.1", 0)
        cdp_port = self.cdp.sockets[0].getsockname()[1]
        desktop = control.Desktop(":99", "/bin/true")
        self.router = await asyncio.start_server(
            lambda r, w: control.handle_connection(desktop, cdp_port, r, w), "127.0.0.1", 0
        )
        self.port = self.router.sockets[0].getsockname()[1]

    async def asyncTearDown(self):
        self.router.close()
        self.cdp.close()
        await self.router.wait_closed()
        await self.cdp.wait_closed()

    async def request(self, raw):
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        writer.write(raw)
        await writer.drain()
        data = await reader.read()
        writer.close()
        return data

    async def test_forwards_non_desktop_requests_to_cdp(self):
        response = await self.request(b"GET /json/version HTTP/1.1\r\nHost: x\r\n\r\n")
        self.assertTrue(response.endswith(b"ok"))
        self.assertEqual(self.cdp_requests, ["GET /json/version HTTP/1.1"])

    async def test_answers_desktop_health_locally(self):
        response = await self.request(b"GET /terminay-desktop/health HTTP/1.1\r\nHost: x\r\n\r\n")
        self.assertIn(b"200 OK", response)
        self.assertEqual(json.loads(response.split(b"\r\n\r\n", 1)[1]), {"ok": True})
        self.assertEqual(self.cdp_requests, [])

    async def test_rejects_invalid_actions_before_touching_the_display(self):
        body = json.dumps({"actions": [{"type": "key", "keys": "$(id)"}]}).encode()
        original = control.Desktop.screen_size

        async def fixed_size(_self):
            return SCREEN

        control.Desktop.screen_size = fixed_size
        original_missing = control.Desktop.missing_programs
        control.Desktop.missing_programs = lambda _self: []
        try:
            response = await self.request(
                b"POST /terminay-desktop/act HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
                + f"Content-Length: {len(body)}\r\n\r\n".encode() + body
            )
        finally:
            control.Desktop.screen_size = original
            control.Desktop.missing_programs = original_missing
        self.assertIn(b"400 Bad Request", response)
        self.assertIn(b"actions[0]: keys must be", response)


class ExecutionDisconnectTests(unittest.IsolatedAsyncioTestCase):
    async def test_native_input_cancels_when_its_execution_disconnects(self):
        started, cancelled = asyncio.Event(), asyncio.Event()
        class Desktop:
            async def act(self, actions, screenshot):
                started.set()
                try:
                    await asyncio.Event().wait()
                except asyncio.CancelledError:
                    cancelled.set()
                    raise
        server = await asyncio.start_server(lambda r, w: control.handle_connection(Desktop(), 1, r, w), "127.0.0.1", 0)
        try:
            reader, writer = await asyncio.open_connection("127.0.0.1", server.sockets[0].getsockname()[1])
            body = b'{"actions":[]}'
            writer.write(b"POST /terminay-desktop/act HTTP/1.1\r\nHost: x\r\nx-terminay-execution: 1\r\nContent-Length: " + str(len(body)).encode() + b"\r\n\r\n" + body)
            await writer.drain()
            await asyncio.wait_for(started.wait(), 1)
            writer.close()
            await writer.wait_closed()
            await asyncio.wait_for(cancelled.wait(), 1)
        finally:
            server.close()
            await server.wait_closed()


class OnceArgs:
    display = ":9"
    launcher = None
    max_png_bytes = None


class StubDesktop:
    def __init__(self, hang=False):
        self.lock = asyncio.Lock()
        self.hang = hang
        self.released = False
        self.started = asyncio.Event()
        self.launcher = None

    def missing_programs(self):
        return []

    async def screen_size(self):
        return SCREEN

    async def screenshot(self, window_id=None, region=None):
        return {"window": window_id, "region": region}

    async def act(self, actions, screenshot):
        self.started.set()
        if self.hang:
            await asyncio.Event().wait()
        return {"ok": True, "completed": len(actions), "total": len(actions)}

    async def windows(self):
        return []

    async def release_buttons(self):
        self.released = True


class OnceModeTest(unittest.IsolatedAsyncioTestCase):
    async def once(self, request, desktop=None):
        text = request if isinstance(request, str) else json.dumps(request)
        return await control.run_once(OnceArgs(), text, desktop or StubDesktop())

    async def test_screenshot_round_trip(self):
        status, payload = await self.once({"method": "GET", "route": "screenshot", "params": {"window": "0x01"}})
        self.assertEqual(status, 200)
        self.assertEqual(payload["window"], "0x01")

    async def test_region_is_parsed(self):
        status, payload = await self.once({"route": "screenshot", "params": {"x": 1, "y": 2, "width": 3, "height": 4}})
        self.assertEqual(status, 200)
        self.assertEqual(payload["region"], {"x": 1, "y": 2, "width": 3, "height": 4})

    async def test_window_and_region_together_are_refused(self):
        status, payload = await self.once({"route": "screenshot", "params": {"window": "0x01", "x": 0, "y": 0, "width": 2, "height": 2}})
        self.assertEqual(status, 400)
        self.assertIn("either window or region", payload["error"])

    async def test_negative_region_is_refused(self):
        status, _ = await self.once({"route": "screenshot", "params": {"x": -1, "y": 0, "width": 2, "height": 2}})
        self.assertEqual(status, 400)

    async def test_unknown_route_and_method(self):
        self.assertEqual((await self.once({"route": "nope"}))[0], 404)
        self.assertEqual((await self.once({"method": "POST", "route": "screenshot"}))[0], 405)

    async def test_malformed_request(self):
        self.assertEqual((await self.once("[1]"))[0], 400)
        self.assertEqual((await self.once("not json"))[0], 400)
        self.assertEqual((await self.once({"route": "screenshot", "params": [1]}))[0], 400)
        self.assertEqual((await self.once({"method": "POST", "route": "act"}))[0], 400)

    async def test_invalid_action_is_refused_by_the_real_planner(self):
        desktop = control.Desktop(":9", None)
        desktop.missing_programs = lambda: []

        async def fixed_size():
            return SCREEN

        desktop.screen_size = fixed_size
        status, payload = await self.once({"method": "POST", "route": "act", "body": {"actions": [{"type": "launch", "app": "terminal"}]}}, desktop)
        self.assertEqual(status, 400)
        self.assertIn("launch is not available", payload["error"])

    async def test_missing_programs_are_named(self):
        desktop = control.Desktop(":9", None)
        desktop.env["PATH"] = "/nonexistent"
        desktop._libx11 = None
        status, payload = await self.once({"route": "windows"}, desktop)
        self.assertEqual(status, 424)
        self.assertIn("xdotool", payload["error"])
        self.assertIn("x11-apps", payload["error"])

    async def test_libx11_stands_in_for_xwd(self):
        desktop = control.Desktop(":9", None)
        desktop.env["PATH"] = "/nonexistent"
        desktop._libx11 = object()
        names = [program for program, _ in desktop.missing_programs()]
        self.assertEqual(names, ["xdotool", "wmctrl"])

    async def test_health_needs_no_programs(self):
        desktop = control.Desktop(":9", None)
        desktop.env["PATH"] = "/nonexistent"
        self.assertEqual((await self.once({"route": "health"}, desktop))[0], 200)

    async def test_a_cancelled_batch_releases_what_it_held(self):
        desktop = RecordingDesktop()
        task = asyncio.ensure_future(self.once({"method": "POST", "route": "act", "body": {"actions": [{"type": "wait", "ms": 5000}]}}, desktop))
        await asyncio.sleep(0.05)
        task.cancel()
        self.assertEqual(await task, (None, None))
        self.assertIn(["xdotool", "mouseup", "1"], desktop.commands)

    async def test_a_cancelled_screenshot_leaves_the_buttons_alone(self):
        desktop = StubDesktop()

        async def hang(window_id=None, region=None):
            desktop.started.set()
            await asyncio.Event().wait()

        desktop.screenshot = hang
        task = asyncio.ensure_future(self.once({"route": "screenshot"}, desktop))
        await asyncio.wait_for(desktop.started.wait(), 1)
        task.cancel()
        self.assertEqual(await task, (None, None))
        self.assertFalse(desktop.released)


class OnceArgumentsTest(unittest.TestCase):
    def test_listener_needs_port_and_launcher(self):
        with self.assertRaises(SystemExit):
            control.main(["--display", ":9"])

    def test_launch_refused_without_launcher(self):
        with self.assertRaises(control.ActionError):
            control.plan_actions([{"type": "launch", "app": "browser"}], SCREEN, can_launch=False)
        self.assertTrue(control.plan_actions([{"type": "launch", "app": "browser"}], SCREEN))


class TypingTimeoutTest(unittest.TestCase):
    def test_long_text_gets_time_to_type(self):
        steps = control.plan_actions([{"type": "type", "text": "x" * 5000}], SCREEN)
        args = xdotool_args(steps)[0]
        self.assertGreater(control.command_timeout(args), 5000 * 0.012)
        self.assertEqual(control.command_timeout(["key", "Return"]), control.COMMAND_TIMEOUT_SEC)


def noise(width, height):
    return bytes((i * 7919 + (i // 3) * 104729) % 251 for i in range(width * height * 3))


class FitPngTest(unittest.TestCase):
    def test_whole_screen_is_halved_to_fit(self):
        rgb = noise(64, 48)
        full, _, _, _ = control.fit_png(rgb, 64, 48, 1)
        png, width, height, scale = control.fit_png(rgb, 64, 48, 1, len(full) // 2)
        self.assertLessEqual(len(png), len(full) // 2)
        self.assertLess(scale, 1)
        self.assertEqual((width, height), (int(64 * scale), int(48 * scale)))
        self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")

    def test_region_gives_up_zoom_first(self):
        rgb = noise(20, 10)
        at_four, _, _, _ = control.fit_png(rgb, 20, 10, 4)
        png, width, height, scale = control.fit_png(rgb, 20, 10, 4, len(at_four) - 1)
        self.assertGreaterEqual(scale, 1)
        self.assertLess(scale, 4)
        self.assertEqual((width, height), (20 * scale, 10 * scale))

    def test_unbounded_keeps_the_zoom(self):
        _, width, height, scale = control.fit_png(noise(5, 5), 5, 5, 3)
        self.assertEqual((width, height, scale), (15, 15, 3))

    def test_subsample_keeps_every_other_pixel(self):
        rgb = bytes([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3])  # 4x1
        width, height, out = control.subsample_rgb(rgb, 4, 1, 2)
        self.assertEqual((width, height, out), (2, 1, bytes([0, 0, 0, 2, 2, 2])))


class RecordingDesktop(control.Desktop):
    """A real Desktop whose commands are recorded instead of run."""

    def __init__(self, deadline=None, outputs=None):
        super().__init__(":9", None, None, deadline)
        self.commands = []
        self.outputs = outputs or {}

    def missing_programs(self):
        return []

    async def run(self, argv, timeout=control.COMMAND_TIMEOUT_SEC):
        self.commands.append(list(argv))
        return self.outputs.get(argv[0], b"")

    async def screen_size(self):
        return SCREEN

    async def move_pointer(self, x, y):
        self.commands.append(["move", x, y])


class DeadlineAndReleaseTest(unittest.IsolatedAsyncioTestCase):
    async def test_a_batch_stops_before_an_action_that_would_pass_the_deadline(self):
        desktop = RecordingDesktop(deadline=time.monotonic() + 10)
        result = await desktop.act([
            {"type": "key", "keys": "Return"},
            {"type": "type", "text": "x" * 5000},
            {"type": "key", "keys": "Escape"},
        ], False)
        self.assertFalse(result["ok"])
        self.assertEqual((result["completed"], result["total"]), (1, 3))
        self.assertIn("actions[1]: not started", result["error"])
        self.assertFalse(any(command[:2] == ["xdotool", "type"] for command in desktop.commands))

    async def test_without_a_deadline_every_action_runs(self):
        desktop = RecordingDesktop()
        result = await desktop.act([{"type": "type", "text": "x" * 5000}], False)
        self.assertEqual(result, {"ok": True, "completed": 1, "total": 1})

    async def test_a_failed_drag_releases_its_button(self):
        desktop = RecordingDesktop()

        async def fail_moving(x, y):
            if desktop.commands and desktop.commands[-1][:2] == ["xdotool", "mousedown"]:
                raise RuntimeError("the display went away")
            desktop.commands.append(["move", x, y])

        desktop.move_pointer = fail_moving
        result = await desktop.act([{"type": "drag", "fromX": 1, "fromY": 1, "toX": 50, "toY": 50}], False)
        self.assertFalse(result["ok"])
        self.assertIn(["xdotool", "mouseup", "1"], desktop.commands)

    async def test_release_lets_go_of_buttons_and_modifiers(self):
        desktop = RecordingDesktop()
        await desktop.release_buttons()
        self.assertIn(["xdotool", "mouseup", "1"], desktop.commands)
        keyup = next(command for command in desktop.commands if command[1] == "keyup")
        for key in ("Control_L", "Shift_L", "Alt_L", "Super_L"):
            self.assertIn(key, keyup)

    async def test_the_focused_window_matches_its_zero_padded_id(self):
        desktop = RecordingDesktop(outputs={
            "wmctrl": b"0x01800003  0 42   host Terminal\n0x02000001  0 43   host Firefox\n",
            "xdotool": b"25165827\n",
        })

        async def no_geometry(_argv):
            return {}

        desktop.shell_values = no_geometry
        windows = await desktop.windows()
        self.assertEqual([window["focused"] for window in windows], [True, False])


if __name__ == "__main__":
    unittest.main()


class CaptureTest(unittest.IsolatedAsyncioTestCase):
    """Screenshots use xwd when installed and libX11's XGetImage when not."""

    def test_pixels_to_rgb_reads_32_and_24_bit_rows_with_padding(self):
        masks = (0xFF0000, 0x00FF00, 0x0000FF)
        # Two pixels, LSBFirst 32-bit (B, G, R, X), rows padded to 12 bytes.
        row = bytes([3, 2, 1, 0, 6, 5, 4, 0]) + b"\xee" * 4
        self.assertEqual(bytes(control.pixels_to_rgb(row * 2, 2, 2, 32, 12, 0, masks)), bytes([1, 2, 3, 4, 5, 6]) * 2)
        # MSBFirst 32-bit (X, R, G, B).
        row = bytes([0, 1, 2, 3, 0, 4, 5, 6])
        self.assertEqual(bytes(control.pixels_to_rgb(row, 2, 1, 32, 8, 1, masks)), bytes([1, 2, 3, 4, 5, 6]))
        # Packed 24-bit LSBFirst in a row padded to width * 4.
        row = bytes([3, 2, 1, 6, 5, 4]) + b"\x00\x00"
        self.assertEqual(bytes(control.pixels_to_rgb(row, 2, 1, 24, 8, 0, masks)), bytes([1, 2, 3, 4, 5, 6]))
        with self.assertRaises(ValueError):
            control.pixels_to_rgb(b"\x00" * 4, 2, 1, 32, 8, 0, masks)
        with self.assertRaises(ValueError):
            control.pixels_to_rgb(b"\x00" * 8, 2, 1, 16, 8, 0, masks)

    async def test_xwd_is_used_when_installed(self):
        desktop = control.Desktop(":9", None)
        desktop.has_xwd = lambda: True
        ran = []

        async def run(argv, **_):
            ran.append(argv)
            return xwd_dump(3, 2, ScreenshotTest.PIXELS)

        desktop.run = run
        width, height, _ = await desktop.capture()
        self.assertEqual((width, height), (3, 2))
        self.assertEqual(ran[0][0], "xwd")

    async def test_libx11_is_used_without_xwd(self):
        desktop = control.Desktop(":9", None)
        desktop.has_xwd = lambda: False
        lib = object()
        desktop._libx11 = lib
        seen = []
        original = control.xlib_capture

        def fake(passed, display):
            seen.append((passed, display))
            return 1, 1, b"\x01\x02\x03"

        control.xlib_capture = fake
        try:
            self.assertEqual(await desktop.capture(), (1, 1, b"\x01\x02\x03"))
        finally:
            control.xlib_capture = original
        self.assertEqual(seen, [(lib, ":9")])

    async def test_no_capture_method_is_an_action_error(self):
        desktop = control.Desktop(":9", None)
        desktop.has_xwd = lambda: False
        desktop._libx11 = None
        with self.assertRaises(control.ActionError):
            await desktop.capture()

    @unittest.skipUnless(shutil.which("Xvfb") and control.load_libx11(), "needs Xvfb and libX11")
    def test_xgetimage_reads_a_real_display(self):
        display = ":%d" % (90 + os.getpid() % 50)
        server = subprocess.Popen(["Xvfb", display, "-screen", "0", "64x48x24", "-nolisten", "tcp"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            lib = control.load_libx11()
            deadline = time.monotonic() + 10
            while True:
                try:
                    width, height, rgb = control.xlib_capture(lib, display)
                    break
                except control.ActionError:
                    if time.monotonic() > deadline:
                        raise
                    time.sleep(0.1)
            self.assertEqual((width, height, len(rgb)), (64, 48, 64 * 48 * 3))
        finally:
            server.terminate()
            server.wait(timeout=10)
