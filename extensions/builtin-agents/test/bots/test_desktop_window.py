import runpy
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from desktop_window import read_x, wait_for_window, wait_for_window_manager, XProbeError


desktop_tests = Path(__file__).resolve().parents[4] / "docker/terminay-bot/test_desktop_control.py"
desktop_fixture = runpy.run_path(str(desktop_tests))
decode_frame = desktop_fixture["control"].xwd_to_rgb
xwd_dump = desktop_fixture["xwd_dump"]
BLANK = xwd_dump(2, 1, [(0, 0, 0), (0, 0, 0)])
PAINTED = xwd_dump(2, 1, [(0, 0, 0), (255, 0, 0)])
VIEWABLE = b"  Map State: IsViewable\n"
HIDDEN = b"  Map State: IsUnMapped\n"
OWNER = b"_NET_WM_PID(CARDINAL) = 42\n"


def ok(stdout=b""):
    return subprocess.CompletedProcess([], 0, stdout, b"")


class WindowReadinessTests(unittest.TestCase):
    @patch("desktop_window.time.sleep")
    @patch("desktop_window.subprocess.run")
    def test_waits_for_both_window_manager_and_client_list(self, run, sleep):
        run.side_effect = [ok(), subprocess.CompletedProcess([], 1, b"", b"not ready"), ok(), ok()]
        wait_for_window_manager(3)
        self.assertEqual([call.args[0] for call in run.call_args_list], [
            ("wmctrl", "-m"),
            ("wmctrl", "-lp"),
            ("wmctrl", "-m"),
            ("wmctrl", "-lp"),
        ])

    @patch("desktop_window.subprocess.run")
    def test_selects_a_viewable_painted_client_owned_by_the_launched_pid(self, run):
        process = SimpleNamespace(pid=42, poll=lambda: None)
        run.side_effect = [
            ok(b"0x01 0 99 host Same title\n0x02 0 42 host Hidden\n"
               b"0x03 0 42 host Blank\n0x04 0 42 host Painted\n"),
            ok(HIDDEN),
            ok(VIEWABLE), ok(BLANK),
            ok(VIEWABLE), ok(PAINTED), ok(OWNER),
        ]
        self.assertEqual(wait_for_window(3, process=process, decode_frame=decode_frame), "0x04")
        self.assertEqual([call.args[0] for call in run.call_args_list], [
            ("wmctrl", "-lp"),
            ("xwininfo", "-id", "0x02"),
            ("xwininfo", "-id", "0x03"),
            ("xwd", "-silent", "-nobdrs", "-id", "0x03"),
            ("xwininfo", "-id", "0x04"),
            ("xwd", "-silent", "-nobdrs", "-id", "0x04"),
            ("xprop", "-id", "0x04", "_NET_WM_PID"),
        ])

    @patch("desktop_window.subprocess.run")
    def test_rejects_reused_id_and_continues_after_disappearing_drawable(self, run):
        process = SimpleNamespace(pid=42, poll=lambda: None)
        run.side_effect = [
            ok(b"0x01 0 42 host Gone\n0x02 0 42 host Reused\n0x03 0 42 host Painted\n"),
            ok(VIEWABLE), subprocess.CompletedProcess([], 1, b"", b"BadMatch"),
            ok(VIEWABLE), ok(PAINTED), ok(b"_NET_WM_PID(CARDINAL) = 91\n"),
            ok(VIEWABLE), ok(PAINTED), ok(OWNER),
        ]
        self.assertEqual(wait_for_window(3, process=process, decode_frame=decode_frame), "0x03")

    @patch("desktop_window.subprocess.run")
    def test_skips_invalid_capture_and_checks_the_next_owned_client(self, run):
        process = SimpleNamespace(pid=42, poll=lambda: None)
        run.side_effect = [
            ok(b"0x01 0 42 host Auxiliary\n0x02 0 42 host Painted\n"),
            ok(VIEWABLE), ok(b"truncated"),
            ok(VIEWABLE), ok(PAINTED), ok(OWNER),
        ]
        self.assertEqual(wait_for_window(3, process=process, decode_frame=decode_frame), "0x02")

    @patch("desktop_window.time.sleep")
    @patch("desktop_window.subprocess.run")
    def test_resnapshots_when_the_only_matching_window_disappears(self, run, sleep):
        run.side_effect = [
            ok(b"0x01 0 51 host about:blank - Chromium\n"),
            subprocess.CompletedProcess([], 1, b"", b"BadWindow"),
            ok(b"0x02 0 51 host A different page\n0x03 0 51 host about:blank - Chromium\n"),
            ok(VIEWABLE),
        ]
        self.assertEqual(wait_for_window(3, title="about:blank - Chromium"), "0x03")
        self.assertEqual(run.call_args.args[0], ("xwininfo", "-id", "0x03"))

    @patch("desktop_window.subprocess.run")
    def test_fails_promptly_if_the_launched_process_exits(self, run):
        process = SimpleNamespace(pid=42, poll=lambda: 7, returncode=7)
        with self.assertRaisesRegex(RuntimeError, "PID 42 exited with status 7"):
            wait_for_window(12, process=process, decode_frame=decode_frame)
        run.assert_not_called()

    @patch("desktop_window.subprocess.run")
    def test_fails_if_the_owner_exits_during_the_observation(self, run):
        statuses = iter((None, 7))
        process = SimpleNamespace(pid=42, poll=lambda: next(statuses), returncode=7)
        run.side_effect = [
            ok(b"0x01 0 42 host Painted\n"), ok(VIEWABLE), ok(PAINTED), ok(OWNER),
        ]
        with self.assertRaisesRegex(RuntimeError, "PID 42 exited with status 7"):
            wait_for_window(12, process=process, decode_frame=decode_frame)

    @patch("desktop_window.time.sleep")
    @patch("desktop_window.time.monotonic", side_effect=[0, 0, 0, 0, 0, 2, 2, 2])
    @patch("desktop_window.subprocess.run")
    def test_deadline_between_candidates_preserves_the_x_error(self, run, monotonic, sleep):
        process = SimpleNamespace(pid=42, poll=lambda: None)
        run.side_effect = [
            ok(b"0x01 0 42 host First\n0x02 0 42 host Second\n"),
            subprocess.TimeoutExpired("xwininfo", 2),
        ]
        with self.assertRaisesRegex(TimeoutError, "last X error: xwininfo -id 0x01 timed out"):
            wait_for_window(2, process=process, decode_frame=decode_frame)
        self.assertEqual([call.args[0] for call in run.call_args_list], [
            ("wmctrl", "-lp"), ("xwininfo", "-id", "0x01"),
        ])

    @patch("desktop_window.time.sleep")
    @patch("desktop_window.time.monotonic", side_effect=[0, 0, 0, 2, 2, 2, 3, 3])
    @patch("desktop_window.subprocess.run")
    def test_probes_are_bounded_and_timeout_identifies_unresponsive_x(self, run, monotonic, sleep):
        run.side_effect = subprocess.TimeoutExpired("wmctrl", 2)
        with self.assertRaisesRegex(TimeoutError, "last X error: wmctrl -lp timed out"):
            wait_for_window(3, title="about:blank - Chromium")
        self.assertEqual([call.kwargs["timeout"] for call in run.call_args_list], [2, 1])

    @patch("desktop_window.time.monotonic", return_value=1)
    @patch("desktop_window.subprocess.run")
    def test_deadline_prevents_starting_another_x_probe(self, run, monotonic):
        with self.assertRaisesRegex(XProbeError, "deadline reached before wmctrl -lp"):
            read_x(1, "wmctrl", "-lp")
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
