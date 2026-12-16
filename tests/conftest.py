"""Tests must never drive the real keyboard or mouse: a missed mock once pasted into the
user's focused window. Tests that check input patch these again on top."""

from unittest.mock import MagicMock

import pyautogui
import pytest


@pytest.fixture(autouse=True)
def _no_real_input(monkeypatch, tmp_path):
    from src import history, learned

    for name in ("hotkey", "press", "write", "click", "doubleClick", "rightClick", "scroll",
                 "moveTo", "keyDown", "keyUp", "typewrite", "dragTo"):
        monkeypatch.setattr(pyautogui, name, MagicMock())
    monkeypatch.setattr("src.apps.open_windows", lambda: [])

    # Isolate all tests from the user's real %APPDATA%\Computer-Auto\history.jsonl
    # and learned_commands.json so pytest runs never inject synthetic test commands.
    isolated_history = tmp_path / "history.jsonl"
    isolated_learned = tmp_path / "learned_commands.json"
    monkeypatch.setenv("COMPUTER_AUTO_HISTORY_PATH", str(isolated_history))
    monkeypatch.setenv("COMPUTER_AUTO_LEARNED_PATH", str(isolated_learned))
    monkeypatch.setattr(history, "HISTORY_PATH", isolated_history)
    monkeypatch.setattr(learned, "LEARNED_PATH", isolated_learned)
    # ...and from the real costs.jsonl (the ledger re-reads its path on every call)
    monkeypatch.setenv("COMPUTER_AUTO_COSTS_PATH", str(tmp_path / "costs.jsonl"))
    from src import costs
    monkeypatch.setattr(costs.ledger, "on_change", None)
