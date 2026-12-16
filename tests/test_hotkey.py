"""Tests for Hotkey State Machine."""

from unittest.mock import Mock
import pytest
from src.trigger.hotkey import DoubleTapDetector


def test_single_tap_does_not_trigger():
    """Verify that a single tap does not fire the toggle callback."""
    on_toggle = Mock()
    detector = DoubleTapDetector(threshold_ms=400, on_toggle=on_toggle)

    detector.handle_tap(timestamp=1.0)
    on_toggle.assert_not_called()
    assert detector.is_listening is False


def test_rapid_double_tap_triggers_toggle():
    """Verify that two taps within 400ms fire the toggle callback."""
    on_toggle = Mock()
    detector = DoubleTapDetector(threshold_ms=400, on_toggle=on_toggle)

    detector.handle_tap(timestamp=1.0)
    detector.handle_tap(timestamp=1.2)  # 200ms later

    assert on_toggle.call_count == 1
    # First toggle starts listening
    on_toggle.assert_called_with(True)
    assert detector.is_listening is True


def test_second_double_tap_stops_listening():
    """Verify that a subsequent double-tap stops listening."""
    on_toggle = Mock()
    detector = DoubleTapDetector(threshold_ms=400, on_toggle=on_toggle)

    # First double tap -> Start
    detector.handle_tap(timestamp=1.0)
    detector.handle_tap(timestamp=1.2)
    assert detector.is_listening is True

    # Second double tap -> Stop
    detector.handle_tap(timestamp=3.0)
    detector.handle_tap(timestamp=3.2)
    assert detector.is_listening is False
    assert on_toggle.call_count == 2
    on_toggle.assert_called_with(False)


def test_slow_taps_do_not_trigger():
    """Verify that taps separated by more than threshold do not fire."""
    on_toggle = Mock()
    detector = DoubleTapDetector(threshold_ms=400, on_toggle=on_toggle)

    detector.handle_tap(timestamp=1.0)
    detector.handle_tap(timestamp=1.6)  # 600ms later -> slow

    on_toggle.assert_not_called()
    assert detector.is_listening is False


def test_panic_key_resets_and_triggers_panic_callback():
    """Verify that panic key immediately halts listening and invokes panic callback."""
    on_toggle = Mock()
    on_panic = Mock()
    detector = DoubleTapDetector(
        threshold_ms=400, on_toggle=on_toggle, on_panic=on_panic
    )

    # Start listening
    detector.handle_tap(timestamp=1.0)
    detector.handle_tap(timestamp=1.2)
    assert detector.is_listening is True

    # Hit panic
    detector.handle_panic()
    assert detector.is_listening is False
    on_panic.assert_called_once()


def test_single_tap_stops_an_active_session():
    """Once listening, one Left Ctrl tap stops it: waiting for a second tap was unreliable."""
    from src.trigger.hotkey import DoubleTapDetector
    states = []
    d = DoubleTapDetector(threshold_ms=400, on_toggle=states.append)

    d.handle_tap(timestamp=1.00)          # first tap: nothing yet
    d.handle_tap(timestamp=1.20)          # double-tap starts the session
    assert states == [True] and d.is_listening is True

    d.handle_tap(timestamp=9.00)          # a single, late tap must stop it
    assert states == [True, False] and d.is_listening is False


def test_custom_shortcut_rules_and_single_tap_mode():
    """Users pick any key, single or double tap; Esc stays the stop key and typing keys need two taps."""
    from src.trigger.hotkey import GlobalHotkeyListener, valid_hotkey
    assert valid_hotkey(0xA2, 2) and valid_hotkey(0x78, 1)  # Left Ctrl x2, F9 x1
    assert not valid_hotkey(0x1B, 2)  # Esc
    assert not valid_hotkey(0x41, 1) and valid_hotkey(0x41, 2)  # "A" only as a double tap

    on_toggle = Mock()
    listener = GlobalHotkeyListener(on_toggle=on_toggle)
    assert listener.set_hotkey(0x78, 1)
    assert listener.detector.handle_tap(timestamp=10.0)  # one tap starts
    assert listener.detector.is_listening
    assert listener.detector.handle_tap(timestamp=12.0)  # one tap stops
    assert not listener.detector.is_listening
    assert not listener.set_hotkey(0x1B, 1) and listener.vk == 0x78  # rejected, old kept


def test_shortcut_saved_from_settings_applies_live(monkeypatch):
    import io
    from src.bridge import StdioBridge
    from tests.test_bridge import _make_fake_daemon
    monkeypatch.setattr("src.bridge.save_merged_settings", lambda values: None)
    daemon = _make_fake_daemon()
    daemon.hotkey_listener.set_hotkey = Mock(return_value=True)
    bridge = StdioBridge(daemon=daemon, out_stream=io.StringIO())
    bridge.handle_message({"cmd": "save_settings", "settings": {"hotkey_vk": 0x13, "hotkey_taps": 1, "hotkey_label": "Pause"}})
    daemon.hotkey_listener.set_hotkey.assert_called_with(0x13, 1)
    assert daemon.config.hotkey_label == "Pause"
