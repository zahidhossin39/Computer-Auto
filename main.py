# CRITICAL: Attach to user's interactive 'Default' desktop BEFORE any GUI/audio/hook imports!
import sys
if sys.platform == "win32":
    try:
        import ctypes
        user32 = ctypes.windll.user32
        hDesk = user32.OpenDesktopW("Default", 0, False, 0x01FF)
        if hDesk:
            user32.SetThreadDesktop(hDesk)
    except Exception:
        pass

import argparse
import inspect
import re
import threading
import time
import winsound
from typing import Callable, Optional

# Ensure UTF-8 output on Windows consoles
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

import os
from pathlib import Path
from typing import Optional

import numpy as np

from src.config import active_stt_cloud_model, get_app_dir, load_config, load_settings

try:
    from dotenv import load_dotenv
    env_file = get_app_dir() / ".env"
    if env_file.is_file():
        load_dotenv(dotenv_path=env_file)
except Exception:
    pass
from src import apps, costs, learned
from src.audio.recorder import AudioRecorder
from src.trigger.hotkey import GlobalHotkeyListener
from src.stt.engine import SpeechRecognizer, download_parakeet_model
from src.router.router import CommandRouter
from src.executor.windows import WindowsExecutor
from src.executor.guardrail import SafetyGuardrail
from src.vision.capture import ScreenCapture
from src.vision.agent import VisionAgent
from src.tts.piper import VoiceFeedback
from src.ui.shell import AppShell

try:
    from src import history
except ImportError:
    history = None


def _supports_kwarg(fn, name: str) -> bool:
    """Return True if callable `fn` accepts keyword argument `name`."""
    try:
        params = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return False
    return name in params or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())


def _thumb(img):
    """Coarse fingerprint of the screen: equal thumbnails mean nothing visibly changed."""
    from PIL import Image
    if not isinstance(img, Image.Image):
        return None
    return img.convert("L").resize((48, 27)).point(lambda v: v // 16).tobytes()


class ComputerAutoDaemon:
    """Central daemon tying hotkeys, UI control center, speech, routing, and execution together."""

    # Spoken/typed replies that resolve a pending guardrail confirmation
    CONFIRM_WORDS = {
        "yes", "yeah", "yep", "yup", "confirm", "confirmed", "proceed",
        "do it", "sure", "go ahead", "ok", "okay", "affirmative",
    }
    MAX_VISION_STEPS = 8  # ponytail: fixed cap per command, make configurable if tasks need more
    REPEAT_WORDS = {
        "repeat", "repeat that", "again", "do that again", "do it again", "one more time", "once more",
        "more", "a little more", "little more", "a bit more", "a little bit more", "some more", "keep going",
    }
    CANCEL_WORDS = {
        "no", "nope", "cancel", "abort", "stop", "nevermind", "never mind", "dont", "don't",
    }

    def __init__(
        self,
        mock_stt: bool = False,
        mock_vision: bool = False,
        ui_mode: str = "app",
        show_hud: Optional[bool] = None,
    ):
        print("=" * 60)
        print(" Initializing Computer-Auto Voice Automation System")
        print("=" * 60)

        # Handle backward-compatible show_hud parameter
        if show_hud is not None:
            ui_mode = "hud" if show_hud else "none"

        self.ui_mode = ui_mode
        self.config = load_config()

        # The mic picked in Settings ("3: Microphone ..."), else AUDIO_DEVICE_INDEX
        saved_dev = load_settings().get("audio_device", "")
        dev_idx = int(saved_dev.split(":")[0]) if saved_dev[:1].isdigit() else None
        dev_env = os.environ.get("AUDIO_DEVICE_INDEX")
        if dev_env is not None and dev_env.strip().isdigit():
            dev_idx = int(dev_env.strip())

        self.recorder = AudioRecorder(sample_rate=self.config.sample_rate, device_index=dev_idx)
        self.recorder.on_silence = self._on_audio_silence_detected
        model_dir = Path(self.config.stt_model_dir)
        if not model_dir.is_absolute():
            model_dir = get_app_dir() / model_dir
        self.recognizer = SpeechRecognizer(
            model_dir=str(model_dir), mock_mode=mock_stt,
            cloud_model=active_stt_cloud_model(self.config),
        )
        self.router = CommandRouter(intents=self.config.intents, use_jev=self.config.use_jev)
        threading.Thread(target=apps.load, daemon=True).start()  # "open <app>" index, ~1s
        self.executor = WindowsExecutor()
        self.guardrail = SafetyGuardrail()
        self.capture = ScreenCapture()
        self.vision = VisionAgent(
            model_name=self.config.vision_model, mock_mode=mock_vision,
            api_key=self.config.vision_api_key or None, api_base=self.config.vision_api_base,
        )
        self.tts = VoiceFeedback()
        self.recorder.is_muted = lambda: getattr(self.tts, "is_speaking", False) is True
        self._exec_lock = threading.Lock()
        self._queue_cond = threading.Condition(self._exec_lock)
        self._is_executing = False
        self._run_id = 0
        self._cancel_event = threading.Event()
        self._task_seq = 0
        self._task_queue: list[dict] = []
        self._priority_guardrail_queue: list[dict] = []
        self._running_task: Optional[dict] = None
        self.on_queue_change: Optional[Callable[[list[dict], Optional[dict]], None]] = None
        self._listening_lock = threading.Lock()
        self._listening_active = False
        self._pending_confirmation: Optional[str] = None
        self._pending_vision_context: Optional[dict] = None
        self._download_lock = threading.Lock()
        self._download_cancel_event: Optional[threading.Event] = None
        self._last_command = ""  # for "repeat that"
        self.continuous = False  # a listening session is active: re-arm the mic after every command

        self.hotkey_listener = GlobalHotkeyListener(
            threshold_ms=self.config.double_tap_threshold_ms,
            vk=getattr(self.config, "hotkey_vk", 0xA2),
            taps=getattr(self.config, "hotkey_taps", 2),
            on_toggle=lambda _state: self.toggle_session(),
            on_panic=self.on_panic_key,
        )

        self.ui = None
        if self.ui_mode in ("app", "hud"):  # "hud" kept as an alias for the old flag
            self.ui = AppShell(
                daemon=self,
                on_toggle_listening=self.on_ui_toggle_click,
                on_panic=self.on_panic_key,
                on_run_command=self.on_manual_command,
            )
            self.ui.init_ui()
            if hasattr(self.ui, "set_audio_level") and hasattr(self.recorder, "on_level"):
                self.recorder.on_level = self.ui.set_audio_level

        # Backward compatibility alias
        self.hud = self.ui

    def on_manual_command(self, cmd: str) -> None:
        """Queue manual command execution on the background worker so UI stays responsive."""
        self.enqueue_command(cmd)

    def _next_task_id_unlocked(self) -> str:
        self._task_seq += 1
        return f"q-{self._task_seq}"

    def get_queue_snapshot(self) -> tuple:
        """Return (pending_items, running_item) for UI queue events."""
        with self._exec_lock:
            pending = [
                {"id": str(item["id"]), "text": str(item["text"])}
                for item in self._task_queue
                if not item.get("cancelled")
            ]
            running = (
                {"id": str(self._running_task["id"]), "text": str(self._running_task["text"])}
                if self._running_task is not None
                else None
            )
            return pending, running

    def _notify_queue_changed(self) -> None:
        pending, running = self.get_queue_snapshot()
        if callable(self.on_queue_change):
            try:
                self.on_queue_change(pending, running)
            except Exception:
                pass
        if hasattr(self.ui, "update_queue"):
            try:
                self.ui.update_queue(pending, running)
            except Exception:
                pass

    def clear_queue(self) -> list:
        """Clear all pending tasks from the FIFO queue without stopping the running task."""
        with self._exec_lock:
            cleared = [
                {"id": str(item["id"]), "text": str(item["text"])}
                for item in self._task_queue
            ]
            for item in self._task_queue:
                item["cancelled"] = True
                ev = item.get("done_event")
                if ev is not None:
                    ev.set()
            self._task_queue.clear()
            self._queue_cond.notify_all()
        self._notify_queue_changed()
        self.ui_log("[QUEUE]: Cleared pending task queue.")
        return cleared

    def remove_queued(self, task_id: str) -> bool:
        """Remove a single pending task by ID from the FIFO queue."""
        target_id = str(task_id or "").strip()
        removed = False
        with self._exec_lock:
            kept = []
            for item in self._task_queue:
                if not removed and str(item.get("id")) == target_id:
                    removed = True
                    item["cancelled"] = True
                    ev = item.get("done_event")
                    if ev is not None:
                        ev.set()
                else:
                    kept.append(item)
            self._task_queue = kept
            if removed:
                self._queue_cond.notify_all()
        self._notify_queue_changed()
        return removed

    def wait_for_queue(self, timeout: float = 5.0) -> bool:
        """Wait until the running task and all pending queued tasks finish."""
        deadline = time.monotonic() + timeout
        with self._exec_lock:
            while self._is_executing or (
                self._task_queue and self._pending_confirmation is None
            ) or bool(self._priority_guardrail_queue):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return False
                self._queue_cond.wait(timeout=min(0.05, remaining))
            return True

    def _on_audio_silence_detected(self) -> None:
        """Invoked when voice activity ended and silence is detected."""
        if self.recorder.is_recording or self.hotkey_listener.detector.is_listening:
            print("[VAD]: Speech finished — auto-stopping recording...")
            self.hotkey_listener.detector.is_listening = False
            self.on_listening_toggle(False)

    def _restore_if_minimised(self, hwnd: int) -> int:
        """A minimised window shows no elements and is not on screen, so the agent would
        act blind. Restore it and let it paint before we look."""
        try:
            import win32con
            import win32gui
            if hwnd and win32gui.IsIconic(hwnd):
                print("[VISION]: target window was minimised, restoring it")
                win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
                for _ in range(10):  # wait for the restore, not a fixed guess
                    time.sleep(0.1)
                    if not win32gui.IsIconic(hwnd):
                        break
                time.sleep(0.25)  # and let it paint
        except Exception:
            pass
        return hwnd

    def _set_ui_visible(self, visible: bool) -> None:
        """Ghost our own window during a vision run: shrunk, half-faded, click-through.

        It used to withdraw entirely, which could leave the app invisible with no way back.
        """
        if hasattr(self.ui, "set_ghost"):
            self.ui.set_ghost(not visible)

    def update_ui(self, state: str, message: str, detail: str = "") -> None:
        """Thread-safe UI status update dispatching to active UI."""
        if self.ui:
            self.ui.update_state(state, message, detail)

    def ui_log(self, message: str) -> None:
        """Log message to visible app console if available."""
        if hasattr(self.ui, "log"):
            self.ui.log(message)

    def play_sound(self, frequency: int, duration_ms: int = 80) -> None:
        """Play feedback audio chime."""
        try:
            winsound.Beep(frequency, duration_ms)
        except Exception:
            pass

    def toggle_session(self) -> None:
        """Double-tap / mic button: start a listening session, or end the running one.

        A session keeps listening and runs each command as it is spoken; the
        detector's own flip-flop state is ignored so a tap during processing
        ends the session instead of desyncing.
        """
        self.continuous = not self.continuous
        self.hotkey_listener.detector.is_listening = self.continuous
        print(f"[SESSION]: {'started' if self.continuous else 'ended'}")
        self.ui_log(f"[SESSION]: {'started' if self.continuous else 'ended'}")
        if self.continuous:
            self.play_sound(880, 100)
            self.recorder._noise = None  # a new session re-measures the room once
        self.on_listening_toggle(self.continuous)

    on_ui_toggle_click = toggle_session

    def on_listening_toggle(self, is_listening: bool) -> None:

        """Invoked when listening state changes (via hotkey or UI click).

        Idempotent: duplicate toggles (e.g. VAD auto-stop racing a manual
        double-tap stop) are ignored so only one transcription worker runs.
        """
        with self._listening_lock:
            if is_listening == self._listening_active:
                return
            self._listening_active = is_listening

        if is_listening:
            if not self.continuous:  # no beep spam while looping
                self.play_sound(880, 100)
            print("\n[LISTENING] Recording audio... (Double-tap Left Ctrl or click Stop)")
            self.update_ui(
                "listening",
                "Listening... (Speak your command)",
                "Double-tap Ctrl or click Stop when done",
            )
            self.ui_log("[LISTENING]: Audio recording started...")
            self.recorder.on_silence = self._on_audio_silence_detected
            if _supports_kwarg(self.recorder.start, "keep_noise"):
                self.recorder.start(keep_noise=self.continuous)
            else:
                self.recorder.start()
            if self.recorder.last_error:
                print(f"[AUDIO WARNING]: {self.recorder.last_error}")
                self.ui_log(f"[AUDIO WARNING]: {self.recorder.last_error}")
            if not self.recorder.is_recording:
                # Mic failed to open: revert listening state so the next
                # double-tap/click starts cleanly instead of toggling the wrong way.
                with self._listening_lock:
                    self._listening_active = False
                self.hotkey_listener.detector.is_listening = False
                self.continuous = False  # else the session looks on with nothing listening
                self.update_ui(
                    "error",
                    "Microphone failed to start",
                    (self.recorder.last_error or "Unknown audio error")[:45],
                )
        else:
            if not self.continuous:
                self.play_sound(550, 100)
            print("[PROCESSING] Transcribing speech utterance...")
            self.update_ui(
                "processing",
                "Processing Speech...",
                "Transcribing audio with Parakeet TDT...",
            )
            self.ui_log("[PROCESSING]: Transcribing speech...")
            # Process in worker thread so UI never freezes
            threading.Thread(target=self._process_recording_worker, daemon=True).start()

    def _wait_for_tts_before_rearm(self) -> None:
        """Wait for active TTS speech plus a short acoustic tail before re-arming the mic."""
        tts = getattr(self, "tts", None)
        if tts is None:
            return
        is_speaking = getattr(tts, "is_speaking", False)
        if isinstance(is_speaking, bool) and is_speaking:
            wait_fn = getattr(tts, "wait_until_done", None)
            if callable(wait_fn):
                deadline = time.monotonic() + 10.0
                while self.continuous and time.monotonic() < deadline:
                    if wait_fn(timeout=0.1):
                        break
            tail_end = time.monotonic() + 0.25
            while self.continuous and time.monotonic() < tail_end:
                time.sleep(0.05)

    def _process_recording_worker(self) -> None:
        try:
            self._transcribe_and_handle()
        finally:
            if self.continuous:
                self._wait_for_tts_before_rearm()
            if self.continuous:
                self.hotkey_listener.detector.is_listening = True
                self.on_listening_toggle(True)

    def download_offline_model(
        self, progress_cb: Optional[Callable[[int, int, str], None]] = None
    ) -> bool:
        """Download and load the offline Parakeet STT model, preventing overlapping runs."""
        if not self._download_lock.acquire(blocking=False):
            self.ui_log("[STT]: Offline model download already in progress.")
            return False

        cancel_ev = threading.Event()
        self._download_cancel_event = cancel_ev
        try:
            raw_dir = getattr(self.recognizer, "model_dir", None)
            if raw_dir:
                target_dir = Path(raw_dir)
            elif self.config.stt_model_dir:
                target_dir = Path(self.config.stt_model_dir)
            else:
                target_dir = Path("models") / "parakeet-tdt-0.6b-int8"
            if not target_dir.is_absolute():
                target_dir = get_app_dir() / target_dir

            self.recognizer.model_dir = target_dir
            download_parakeet_model(target_dir, progress_cb=progress_cb, cancel_event=cancel_ev)
            ok = bool(self.recognizer.reload_local_model())
            self.update_ui(
                "ready",
                "Offline voice model ready" if ok else "Offline model setup incomplete",
            )
            self.ui_log(
                "[STT]: Offline Parakeet model ready." if ok else "[STT]: Offline model files downloaded, reload incomplete."
            )
            return ok
        except InterruptedError:
            self.ui_log("[STT]: Offline model download canceled.")
            self.update_ui("ready", "Download canceled")
            return False
        except Exception as e:
            print(f"[STT]: Model download failed: {e}")
            self.ui_log(f"[STT]: Model download failed: {e}")
            self.update_ui("ready", "Model download failed", str(e)[:45])
            return False
        finally:
            self._download_cancel_event = None
            self._download_lock.release()

    def cancel_model_download(self) -> None:
        """Signal any active offline model download to cancel."""
        ev = self._download_cancel_event
        if ev is not None:
            ev.set()

    def _transcribe_and_handle(self) -> None:
        samples = self.recorder.stop()
        if self.continuous:
            # Listen for the next command while this one is transcribed and run: the mic used
            # to stay off until all of that finished, so the start of the next command was lost.
            self.hotkey_listener.detector.is_listening = True
            self.on_listening_toggle(True)

        if len(samples) == 0:
            err_msg = self.recorder.last_error or "Audio buffer empty (silence or device unready)"
            print(f"[WARNING] No audio captured: {err_msg}")
            if not self._is_executing:
                self.update_ui("ready", "Ready — No speech heard", err_msg[:45])
            self.ui_log(f"[AUDIO WARNING]: No audio captured -> {err_msg}")
            return

        if not self.continuous and float(np.max(np.abs(samples))) < 0.03:
            # The session was just turned off and the mic only heard the room (peaks 0.016-0.022
            # in real logs): nothing was said, so there is nothing to transcribe or warn about.
            print("[SESSION]: ended, nothing more was said")
            return

        if not getattr(self.recognizer, "is_ready", True):
            msg = "Offline voice model not downloaded — download in Settings or pick Cloud STT"
            print(f"[STT]: {msg}")
            if not self._is_executing:
                self.update_ui("ready", msg, "Open Settings to download")
            self.ui_log(f"[STT]: {msg}")
            return

        text = self.recognizer.transcribe(samples, sample_rate=self.recorder.sample_rate)
        if not text:
            if not getattr(self.recognizer, "is_ready", True):
                msg = "Offline voice model not downloaded — download in Settings or pick Cloud STT"
                if not self._is_executing:
                    self.update_ui("ready", msg, "Open Settings to download")
                self.ui_log(f"[STT]: {msg}")
                return
            print("[WARNING] Could not recognize speech.")
            if not self._is_executing:
                self.update_ui("ready", "Ready — Could not recognize audio", "Speak clearly into mic")
            self.ui_log("[STT]: No speech recognized (silence or low volume).")
            return

        if hasattr(self.ui, "set_transcript"):
            self.ui.set_transcript(text)
        self.ui_log(f"[STT TRANSCRIPTION]: \"{text}\"")
        self.enqueue_command(text)
        if self.continuous:
            # Give fast Tier-1 intents (guardrail prompt / say) a brief moment to start TTS
            # so _wait_for_tts_before_rearm can detect active speech before re-opening the mic.
            time.sleep(0.025)

    def on_panic_key(self) -> None:
        """Invoked when user presses Escape."""
        print("\n[PANIC] Emergency stop triggered! Stopping all actions.")
        self.continuous = False  # panic always ends the session
        self.recorder.stop()
        with self._exec_lock:
            self._run_id += 1
            self._cancel_event.set()
            self._is_executing = False
            self._running_task = None
            for item in self._priority_guardrail_queue:
                item["cancelled"] = True
                ev = item.get("done_event")
                if ev is not None:
                    ev.set()
            self._priority_guardrail_queue.clear()
            for item in self._task_queue:
                item["cancelled"] = True
                ev = item.get("done_event")
                if ev is not None:
                    ev.set()
            self._task_queue.clear()
            self._queue_cond.notify_all()
        self._pending_confirmation = None
        self._pending_vision_context = None
        self._notify_queue_changed()
        if hasattr(self.tts, "stop"):
            self.tts.stop()
        with self._listening_lock:
            self._listening_active = False
        # Keep the hotkey detector in sync even when panic came from the UI,
        # otherwise the next double-tap toggles the wrong direction.
        self.hotkey_listener.detector.is_listening = False
        self.hotkey_listener.detector.last_tap_time = 0.0
        self._set_ui_visible(True)
        self.play_sound(400, 200)
        self.update_ui("ready", "Aborted (Panic Key)", "Action halted")
        self.ui_log("[PANIC]: Emergency stop triggered via Escape key.")

    def _record_history(
        self,
        utterance: str,
        route: str,
        intent_name: Optional[str],
        actions: list,
        success: bool,
        duration_ms: int,
        error: Optional[str] = None,
    ) -> None:
        """Safely record an executed command to src.history without ever raising."""
        self._emit_command_done(utterance, route, intent_name, actions, success, duration_ms, error)
        try:
            hist_mod = history
            if hist_mod is None:
                from src import history as hist_mod  # type: ignore[no-redef]
            if hist_mod is not None and hasattr(hist_mod, "record_event"):
                hist_mod.record_event(
                    utterance=utterance,
                    route=route,
                    intent_name=intent_name,
                    actions=actions,
                    success=success,
                    duration_ms=max(0, int(duration_ms)),
                    error=error,
                )
        except Exception:
            pass

    def _emit_command_done(self, utterance, route, intent_name, actions, success, duration_ms, error=None,
                           kind: Optional[str] = None) -> None:
        """One line for the UI's receipt: what was heard, what was done, how long, what it cost."""
        if not hasattr(self.ui, "command_done"):
            return
        try:
            cost = max(0.0, costs.ledger.session_total() - getattr(self, "_cmd_cost_start", 0.0))
            explanation = ""
            for a in reversed(actions or []):
                if isinstance(a, dict) and a.get("explanation"):
                    explanation = str(a["explanation"])
                    break
            if kind is None:
                if getattr(self, "_cmd_learned", False):
                    kind = "learned"
                elif route == "learned":
                    kind = "shortcut"
                else:
                    kind = "done" if success else "failed"
            did = explanation if route == "vision" and explanation else (
                (intent_name or "").replace("auto_", "").replace("_", " ").replace(",", ", ").strip().capitalize()
            )
            self.ui.command_done({
                "heard": utterance, "did": did or ("Done" if success else "Didn't work"),
                "route": route, "intent": intent_name, "success": bool(success), "kind": kind,
                "ms": max(0, int(duration_ms)), "cost": round(cost, 8), "error": error or "",
            })
        except Exception:
            pass

    def _infer_route_name(self, route_res) -> str:
        explicit = getattr(route_res, "route", None)
        if explicit in ("keyword", "slot", "jev", "learned", "vision"):
            return explicit
        if getattr(route_res, "is_vision", False):
            return "vision"
        intent = getattr(route_res, "intent", None)
        cat = getattr(intent, "category", "") if intent else ""
        if cat == "slot":
            return "slot"
        if cat == "learned":
            return "learned"
        return "keyword"

    def _run_intent(self, intent, utterance: str, confirmed: bool) -> tuple:
        """Execute one deterministic intent.

        Returns (completed_not_parked: bool, exec_success: bool, action_records: list[dict], error: Optional[str]).
        """
        print(f"[TIER 1 ROUTER]: Matched intent '{intent.name}' ({intent.category})")
        self.ui_log(f"[TIER 1 ROUTER]: Matched intent '{intent.name}' ({intent.category})")

        # Check Guardrails
        if not confirmed and self.guardrail.requires_confirmation(utterance, intent.is_destructive):
            warning = self.guardrail.format_confirmation_prompt(utterance)
            print(f"[GUARDRAIL]: {warning}")
            self._pending_confirmation = utterance
            self.update_ui("guardrail", "Confirmation Required", "Say 'yes' to confirm or 'no' to cancel")
            self.ui_log(f"[GUARDRAIL]: {warning}")
            self.tts.speak(warning)
            return False, False, [], None

        # Execute action
        self.update_ui(
            "executing",
            f"Executing: {intent.name}",
            f"Command: {intent.action.command or intent.action.target}",
        )

        # Support multi-step learned commands if attached on intent.steps
        steps_list = getattr(intent, "steps", None)
        actions_to_run = list(steps_list) if isinstance(steps_list, list) and steps_list else [intent.action]
        action_records = []
        overall_ok = True
        err_msg = None

        for act in actions_to_run:
            act_type = getattr(act, "type", "") if not isinstance(act, dict) else str(act.get("type") or "")
            act_cmd = getattr(act, "command", None) if not isinstance(act, dict) else act.get("command")
            act_target = getattr(act, "target", None) if not isinstance(act, dict) else act.get("target")
            act_args = list(getattr(act, "args", None) or []) if not isinstance(act, dict) else list(act.get("args") or [])
            act_keys = list(getattr(act, "keys", None) or []) if not isinstance(act, dict) else list(act.get("keys") or [])

            action_records.append({
                "type": act_type,
                "command": act_cmd,
                "target": act_target,
                "args": act_args,
                "keys": act_keys,
            })

            if act_type == "system_action" and act_cmd:
                self.executor.execute_system_action(act_cmd)
                print(f"[EXECUTED]: Action '{act_cmd}' dispatched.")
                self.ui_log(f"[EXECUTED]: Dispatched '{act_cmd}'")
            elif act_type == "launch_app":
                act_obj = act if not isinstance(act, dict) else intent.action
                success = self.executor.launch_app(act_obj)
                if success:
                    print(f"[EXECUTED]: Launched '{act_target}'.")
                    self.ui_log(f"[EXECUTED]: Launched '{act_target}'")
                else:
                    overall_ok = False
                    err_msg = f"Could not launch '{act_target}'"
                    print(f"[ERROR]: Could not launch '{act_target}'.")
                    self.ui_log(f"[ERROR]: Failed to launch '{act_target}'")
            elif act_type == "say":
                print(f"[ANSWER]: {act_target}")
                self.ui_log(f"[ANSWER]: {act_target}")
                self.tts.speak(act_target)
            elif act_type == "wait":
                wait_ms = getattr(act, "wait_ms", None) if not isinstance(act, dict) else act.get("wait_ms")
                if wait_ms is None:
                    wait_ms = act_target or act_cmd
                try:
                    delay_s = float(wait_ms) / 1000.0 if wait_ms is not None else 0.5
                except (TypeError, ValueError):
                    delay_s = 0.5
                time.sleep(max(0.0, min(5.0, delay_s)))
            elif act_type == "click_element":
                clicked = False
                try:
                    from src import learned as _learned_mod
                    if hasattr(_learned_mod, "execute_click_element"):
                        clicked = bool(_learned_mod.execute_click_element(act_target or act_cmd, self.executor))
                except Exception:
                    pass
                if not clicked:
                    overall_ok = False
                    err_msg = f"Element '{act_target or act_cmd}' not found"
                    break  # later steps would type or click into the wrong place
            elif act_type in (
                "hotkey", "open_app", "type_text", "type_in_window", "search_in_browser", "open_url",
                "focus_window", "close_window", "minimize_window", "maximize_window", "restore_window",
            ):
                act_obj = act if not isinstance(act, dict) else intent.action
                ok = self.executor.run_action(act_obj)
                if not ok:
                    overall_ok = False
                    err_msg = f"{act_type} failed"
                print(f"[EXECUTED]: {act_type} {act_keys or act_cmd or act_target} ({'ok' if ok else 'failed'})")
                self.ui_log(f"[EXECUTED]: {intent.name} ({'ok' if ok else 'failed'})")

        self.update_ui("ready", f"Executed: {intent.name}", f"\"{utterance}\"")
        return True, overall_ok, action_records, err_msg

    def _settle(self, step) -> None:
        """Give a just-launched app time to open and take focus before the next step."""
        time.sleep(2.0 if step.intent.action.type in ("launch_app", "open_app", "open_url") else 0.3)

    _TRAILING_PAYLOAD_RE = re.compile(
        r"^(?:type|dictate|google|search\s+google\s+for|search\s+web\s+for|look\s+up|search\s+\w+\s+for)\s+.+",
        re.I,
    )
    _COMPOUND_SEP_RE = re.compile(r"\s*,?\s*\b(?:and then|then|and)\b\s*", re.I)

    def _split_compound(self, utterance: str) -> tuple:
        """"open chrome and search for cats" -> ([open chrome], "search for cats"): the known
        leading parts run instantly, only the rest goes to the vision agent.

        Once a segment begins a trailing-payload command (e.g. "type ...", "google ..."),
        the entire remainder of the utterance stays attached so internal "and"s are preserved.
        """
        seps = list(self._COMPOUND_SEP_RE.finditer(utterance))
        if not seps:
            return [], utterance
        known = []
        pos = 0
        for sep in seps:
            segment = utterance[pos:sep.start()].strip()
            if not segment:
                pos = sep.end()
                continue
            if self._TRAILING_PAYLOAD_RE.match(segment):
                remainder = utterance[pos:].strip()
                r = self.router.route(remainder)
                if r.is_vision or not r.intent:
                    return known, remainder if known else utterance
                known.append(r)
                return known, ""
            r = self.router.route(segment)
            if r.is_vision or not r.intent:
                return known, utterance[pos:].strip() if known else utterance
            known.append(r)
            pos = sep.end()

        tail = utterance[pos:].strip()
        if tail:
            r = self.router.route(tail)
            if r.is_vision or not r.intent:
                return known, tail if known else utterance
            known.append(r)
        return known, ""

    def _classify_confirmation(self, utterance: str) -> Optional[bool]:
        """Classify a spoken/typed reply to a pending guardrail prompt.

        Returns True to confirm, False to cancel, or None if it is an unrelated command.
        """
        norm = " ".join(re.sub(r"[^\w\s]", "", utterance).lower().split())
        if not norm:
            return None
        if norm in self.CONFIRM_WORDS:
            return True
        if norm in self.CANCEL_WORDS:
            return False
        for phrase in ("go ahead", "do it"):
            if norm.startswith(phrase + " "):
                return True
        for phrase in ("never mind", "do not", "dont", "stop it", "stop that"):
            if norm.startswith(phrase + " "):
                return False
        first = norm.split()[0]
        if first in {"yes", "yeah", "yep", "yup", "confirm", "confirmed", "proceed", "sure", "ok", "okay", "affirmative"}:
            return True
        if first in {"no", "nope", "cancel", "abort", "nevermind"}:
            return False
        return None

    def _is_guardrail_reply(self, utterance: str, confirmed: bool = False) -> bool:
        if confirmed or self._pending_confirmation is None:
            return False
        return self._classify_confirmation(utterance) is not None

    def confirm_pending(self, approved: bool, asynchronous: Optional[bool] = None) -> None:
        """Resolve a pending guardrail confirmation from UI buttons or external callers."""
        if self._pending_confirmation is None:
            return
        reply = "yes" if approved else "no"
        if asynchronous is None:
            asynchronous = self.ui is not None and not hasattr(self.ui, "_mock_name")
        if asynchronous:
            self.enqueue_command(reply)
        else:
            self.handle_command(reply)

    def _is_run_active(self, run_id: int, cancel_event: threading.Event) -> bool:
        return not cancel_event.is_set() and self._is_executing and self._run_id == run_id

    def _sleep_interruptible(self, seconds: float, run_id: int, cancel_event: threading.Event) -> bool:
        steps = max(1, int(round(seconds / 0.1)))
        step_len = seconds / steps
        for _ in range(steps):
            if not self._is_run_active(run_id, cancel_event):
                return False
            time.sleep(step_len)
        return self._is_run_active(run_id, cancel_event)

    def _run_vision_loop(
        self,
        utterance: str,
        run_id: int,
        cancel_event: threading.Event,
        confirmed: bool = False,
        pending_ctx: Optional[dict] = None,
    ) -> dict:
        """Execute Tier 2 visual navigation loop with panic cancellation and mid-loop guardrail support."""
        print("[TIER 2 VISION]: Unscripted command -> routing to vision model...")
        self.update_ui("executing", "Vision Agent Planning...", "Analyzing screen with vision model...")
        self.ui_log("[TIER 2 VISION]: Routing to vision model...")

        # Our Control Center is always-on-top: in the screenshot it covered the
        # target window, and the model kept "waiting for Computer-Auto to finish".
        self._set_ui_visible(False)

        if pending_ctx is not None:
            history_steps = list(pending_ctx.get("history", []))
            recorded_actions = list(pending_ctx.get("recorded_actions", []))
            seen = set(pending_ctx.get("seen", ()))
            start_step = int(pending_ctx.get("step", 1))
            prev_thumb = pending_ctx.get("prev_thumb")
            approved_action = pending_ctx.get("action")
        else:
            history_steps = []
            recorded_actions = []
            seen = set()
            start_step = 1
            prev_thumb = None
            approved_action = None

        cfg_steps = getattr(self.config, "max_vision_steps", self.MAX_VISION_STEPS)
        max_steps = cfg_steps if isinstance(cfg_steps, int) and cfg_steps > 0 else self.MAX_VISION_STEPS
        consecutive_waits = 0
        supports_grab_hwnd = _supports_kwarg(self.capture.grab_screen, "hwnd")
        supports_origin = _supports_kwarg(self.vision.plan_action, "origin")
        supports_cancel = _supports_kwarg(self.vision.plan_action, "cancel_event")

        for step in range(start_step, max_steps + 1):
            if not self._is_run_active(run_id, cancel_event):
                return {"parked": False, "success": False, "actions": recorded_actions, "error": "cancelled"}

            if approved_action is not None:
                action = approved_action
                approved_action = None
            else:
                # Re-read the target window every step: a click may open or focus a new one
                hwnd = self.executor._get_active_window() or 0
                hwnd = self._restore_if_minimised(hwnd)
                if supports_grab_hwnd:
                    img, w, h = self.capture.grab_screen(hwnd=hwnd)
                else:
                    img, w, h = self.capture.grab_screen()
                origin = getattr(self.capture, "last_origin", (0, 0))
                if not isinstance(origin, tuple) or len(origin) != 2:
                    origin = (0, 0)
                # Tell the model when its last action changed nothing it can see, so it
                # tries something else instead of assuming it worked.
                thumb = _thumb(img)
                if history_steps and prev_thumb is not None and thumb is not None and prev_thumb == thumb:
                    history_steps[-1] += " (the screen did not change)"
                prev_thumb = thumb
                plan_kwargs = {"hwnd": hwnd}
                if supports_origin:
                    plan_kwargs["origin"] = origin
                if supports_cancel:
                    plan_kwargs["cancel_event"] = cancel_event
                action = self.vision.plan_action(utterance, img, history_steps, **plan_kwargs)
                if not self._is_run_active(run_id, cancel_event):  # Esc while the model was thinking: don't act
                    return {"parked": False, "success": False, "actions": recorded_actions, "error": "cancelled"}

            print(f"[AGENT STEP {step}]: {action.action} at ({action.x}, {action.y}) | {action.explanation}")
            self.ui_log(f"[AGENT STEP {step}]: {action.action} at ({action.x}, {action.y}) -> {action.explanation}")

            if action.action == "done":
                self.update_ui("ready", "Visual Task Completed", action.explanation[:45])
                return {"parked": False, "success": True, "actions": recorded_actions, "error": None}
            if action.action == "none":
                self.update_ui("ready", "Vision Action Failed", action.explanation[:45])
                self.ui_log(f"[TIER 2 VISION ERROR]: {action.explanation}")
                return {"parked": False, "success": False, "actions": recorded_actions, "error": action.explanation}

            if not confirmed and self.guardrail.requires_confirmation(action.explanation):
                warning = self.guardrail.format_confirmation_prompt(action.explanation)
                print(f"[GUARDRAIL]: {warning}")
                self._pending_confirmation = utterance
                self._pending_vision_context = {
                    "command": utterance,
                    "action": action,
                    "history": list(history_steps),
                    "recorded_actions": list(recorded_actions),
                    "seen": set(seen),
                    "step": step,
                    "prev_thumb": prev_thumb,
                }
                self.update_ui("guardrail", "Confirmation Required", "Say 'yes' to confirm or 'no' to cancel")
                self.ui_log(f"[GUARDRAIL]: {warning}")
                self.tts.speak(warning)
                return {"parked": True, "success": False, "actions": recorded_actions, "error": None}

            if action.action == "wait":
                consecutive_waits += 1
                if consecutive_waits > 3:
                    print("[TIER 2 VISION]: waited too many times, stopping.")
                    self.update_ui("ready", "Stopped: action had no effect", action.explanation[:45])
                    self.ui_log("[TIER 2 VISION]: Consecutive waits exceeded limit -> stopped.")
                    return {
                        "parked": False,
                        "success": False,
                        "actions": recorded_actions,
                        "error": "Consecutive waits exceeded limit",
                    }
                recorded_actions.append({
                    "action": "wait",
                    "x": action.x,
                    "y": action.y,
                    "text": action.text,
                    "keys": list(action.keys or []),
                    "target": getattr(action, "target", None) or action.explanation,
                    "explanation": action.explanation,
                })
                history_steps.append(f"wait: {action.explanation}")
                if not self._sleep_interruptible(1.0, run_id, cancel_event):
                    return {"parked": False, "success": False, "actions": recorded_actions, "error": "cancelled"}
                continue

            consecutive_waits = 0

            # Action signature: accurately identify duplicates across different action types
            if action.action == "type":
                sig = ("type", action.text, action.x, action.y)
            elif action.action == "hotkey":
                sig = ("hotkey", tuple(action.keys))
            elif action.action == "scroll":
                sig = ("scroll", action.direction)
            else:
                sig = (action.action, action.x, action.y)

            # proposed before: it already happened or does nothing (scrolling on is fine)
            if sig in seen and action.action != "scroll":
                print("[TIER 2 VISION]: same action had no effect, stopping.")
                self.update_ui("ready", "Stopped: action had no effect", action.explanation[:45])
                self.ui_log("[TIER 2 VISION]: Same action repeated with no effect -> stopped.")
                return {
                    "parked": False,
                    "success": False,
                    "actions": recorded_actions,
                    "error": "Same action repeated with no effect",
                }

            self.update_ui("executing", f"Vision step {step}: {action.action}", action.explanation[:45])
            ok = self.vision.execute_action(action)
            recorded_actions.append({
                "action": action.action,
                "x": action.x,
                "y": action.y,
                "text": action.text,
                "keys": list(action.keys or []),
                "target": getattr(action, "target", None) or action.explanation,
                "submit": bool(getattr(action, "submit", False)),
                "direction": getattr(action, "direction", "down"),
                "explanation": action.explanation,
                "element": getattr(action, "element", ""),
                "ok": bool(ok),
            })
            seen.add(sig)
            if ok and action.final:
                print("[TIER 2 VISION]: final action done.")
                self.update_ui("ready", "Visual Task Completed", action.explanation[:45])
                return {"parked": False, "success": True, "actions": recorded_actions, "error": None}
            history_steps.append(f"{action.action}: {action.explanation}" + ("" if ok else " (FAILED)"))
            if not self._sleep_interruptible(0.5, run_id, cancel_event):
                return {"parked": False, "success": False, "actions": recorded_actions, "error": "cancelled"}

        self.update_ui("ready", "Vision stopped", f"Hit {max_steps}-step limit")
        self.ui_log(f"[TIER 2 VISION]: Stopped after {max_steps} steps.")
        return {
            "parked": False,
            "success": False,
            "actions": recorded_actions,
            "error": f"Hit {max_steps}-step limit",
        }

    def enqueue_command(self, utterance: str, confirmed: bool = False) -> Optional[dict]:
        """Push an utterance into the FIFO task queue without blocking the caller.

        Guardrail confirmation replies ("yes"/"no"/"cancel") bypass the regular FIFO queue
        and resolve the pending confirmation ahead of any queued tasks.
        """
        should_start = False
        run_id = 0
        cancel_event: Optional[threading.Event] = None
        is_priority = False

        with self._exec_lock:
            if self._is_guardrail_reply(utterance, confirmed):
                is_priority = True
                item = {
                    "id": self._next_task_id_unlocked(),
                    "text": utterance,
                    "confirmed": confirmed,
                    "cancelled": False,
                    "priority_guardrail": True,
                    "done_event": threading.Event(),
                }
                self._priority_guardrail_queue.append(item)
                if not self._is_executing:
                    should_start = True
                    self._is_executing = True
                    self._run_id += 1
                    run_id = self._run_id
                    cancel_event = threading.Event()
                    self._cancel_event = cancel_event
                self._queue_cond.notify_all()
            else:
                item = {
                    "id": self._next_task_id_unlocked(),
                    "text": utterance,
                    "confirmed": confirmed,
                    "cancelled": False,
                    "priority_guardrail": False,
                    "done_event": threading.Event(),
                }
                self._task_queue.append(item)
                if not self._is_executing and (
                    self._pending_confirmation is None or len(self._task_queue) == 1
                ):
                    should_start = True
                    self._is_executing = True
                    self._run_id += 1
                    run_id = self._run_id
                    cancel_event = threading.Event()
                    self._cancel_event = cancel_event
                else:
                    print(f"[QUEUE]: Queued \"{utterance}\" (position {len(self._task_queue)})")
                    self.ui_log(f"[QUEUE]: Queued \"{utterance}\" (#{len(self._task_queue)})")
                self._queue_cond.notify_all()

        if not is_priority:
            self._notify_queue_changed()

        if should_start and cancel_event is not None:
            threading.Thread(
                target=self._drain_queue_worker,
                args=(run_id, cancel_event),
                daemon=True,
            ).start()
        return item

    def handle_command(self, utterance: str, confirmed: bool = False) -> None:
        """Process transcribed speech or typed command.

        If another task is currently running, the utterance is placed into the FIFO
        task queue (never dropped) and executed in order by the active worker.
        Guardrail confirmation replies ("yes"/"no"/"cancel") bypass the regular queue.
        """
        queued_while_busy = False
        is_priority = False
        with self._exec_lock:
            is_priority = self._is_guardrail_reply(utterance, confirmed)
            item = {
                "id": self._next_task_id_unlocked(),
                "text": utterance,
                "confirmed": confirmed,
                "cancelled": False,
                "priority_guardrail": is_priority,
                "done_event": threading.Event(),
            }
            if self._is_executing:
                queued_while_busy = True
                if is_priority:
                    self._priority_guardrail_queue.append(item)
                else:
                    self._task_queue.append(item)
                    print(f"[QUEUE]: Action in progress -> queued \"{utterance}\" (position {len(self._task_queue)})")
                    self.ui_log(f"[QUEUE]: Queued \"{utterance}\" (#{len(self._task_queue)})")
                self._queue_cond.notify_all()
            else:
                if is_priority:
                    self._priority_guardrail_queue.insert(0, item)
                else:
                    self._task_queue.append(item)
                self._is_executing = True
                self._run_id += 1
                run_id = self._run_id
                cancel_event = threading.Event()
                self._cancel_event = cancel_event

        if queued_while_busy:
            if not is_priority:
                self._notify_queue_changed()
            return

        self._drain_queue_worker(run_id, cancel_event)

    def _drain_queue_worker(self, run_id: int, cancel_event: threading.Event) -> None:
        """Process priority guardrail replies and the FIFO task queue in order."""
        try:
            while True:
                with self._exec_lock:
                    if cancel_event.is_set() or self._run_id != run_id or not self._is_executing:
                        return
                    if self._priority_guardrail_queue:
                        item = self._priority_guardrail_queue.pop(0)
                        is_priority = True
                    elif self._task_queue:
                        item = self._task_queue.pop(0)
                        is_priority = False
                    else:
                        self._running_task = None
                        self._is_executing = False
                        break

                    if item.get("cancelled"):
                        ev = item.get("done_event")
                        if ev is not None:
                            ev.set()
                        continue

                    if not is_priority:
                        self._running_task = {"id": str(item["id"]), "text": str(item["text"])}

                self._notify_queue_changed()
                try:
                    parked_on_guardrail = self._execute_single_command(
                        item["text"],
                        run_id=run_id,
                        cancel_event=cancel_event,
                        confirmed=bool(item.get("confirmed", False)),
                    )
                finally:
                    ev = item.get("done_event")
                    if ev is not None:
                        ev.set()

                if parked_on_guardrail:
                    with self._exec_lock:
                        if (
                            self._pending_confirmation is not None
                            and not self._priority_guardrail_queue
                            and self._run_id == run_id
                        ):
                            self._running_task = None
                            self._is_executing = False
                            break
        finally:
            is_current = False
            with self._exec_lock:
                if self._run_id == run_id:
                    self._is_executing = False
                    self._running_task = None
                    is_current = True
                    self._queue_cond.notify_all()
            if is_current:
                self._set_ui_visible(True)
                self._notify_queue_changed()

    def _execute_single_command(
        self,
        utterance: str,
        run_id: int,
        cancel_event: threading.Event,
        confirmed: bool = False,
    ) -> bool:
        """Execute a single command from the queue.

        Returns True if execution parked on a guardrail confirmation prompt, False otherwise.
        """
        start_t = time.monotonic()
        self._cmd_cost_start = costs.ledger.session_total()
        self._cmd_learned = False
        pending_vision_ctx = None

        # Resolve any pending guardrail confirmation first
        if self._pending_confirmation is not None and not confirmed:
            decision = self._classify_confirmation(utterance)
            if decision is True:
                pending = self._pending_confirmation
                pending_vision_ctx = self._pending_vision_context
                self._pending_confirmation = None
                self._pending_vision_context = None
                print(f"[GUARDRAIL]: Confirmed -> executing \"{pending}\"")
                self.ui_log(f"[GUARDRAIL]: Confirmed -> executing \"{pending}\"")
                utterance = pending
                confirmed = True
            elif decision is False:
                self._pending_confirmation = None
                self._pending_vision_context = None
                print("[GUARDRAIL]: User cancelled the pending action.")
                self.update_ui("ready", "Action cancelled", "Confirmation declined")
                self.ui_log("[GUARDRAIL]: User cancelled the pending action.")
                self.tts.speak("Action cancelled.")
                return False
            else:
                # A different command supersedes the pending confirmation
                self._pending_confirmation = None
                self._pending_vision_context = None

        if pending_vision_ctx is not None:
            vision_res = self._run_vision_loop(
                utterance, run_id, cancel_event, confirmed=True, pending_ctx=pending_vision_ctx
            )
            if vision_res.get("parked"):
                return True
            duration_ms = int(round((time.monotonic() - start_t) * 1000))
            self._record_history(
                utterance=utterance,
                route="vision",
                intent_name=None,
                actions=vision_res.get("actions", []),
                success=bool(vision_res.get("success", False)),
                duration_ms=duration_ms,
                error=vision_res.get("error"),
            )
            return False

        norm = " ".join(re.sub(r"[^\w\s]", "", utterance).lower().split())
        if norm in self.REPEAT_WORDS:
            if not self._last_command:
                self.ui_log("[ANSWER]: Nothing to repeat yet")
                return False
            utterance = self._last_command
        elif norm:
            self._last_command = utterance
        print(f"[UTTERANCE]: \"{utterance}\"")
        self.update_ui("processing", f"Routing: \"{utterance}\"", "Classifying intent...")
        self.ui_log(f"[COMMAND]: Processing \"{utterance}\"")

        route = self.router.route(utterance)
        if not route.is_vision and route.intent is None:
            if route.route == "ignored":
                print(f"[IGNORED]: \"{utterance}\" is not a command")
                self.ui_log(f"[IGNORED]: \"{utterance}\" doesn't sound like a command")
                self._emit_command_done(utterance, "ignored", None, [], True,
                                        int(round((time.monotonic() - start_t) * 1000)), kind="ignored")
            self.update_ui("ready", "Ready — No command heard", "")
            return False

        orig_utterance = utterance
        recorded_actions: list = []
        overall_ok = True
        error_msg: Optional[str] = None

        # 1. Tier 1: deterministic intents - one, or a chain like "open notepad and type hi"
        steps, rest = ([route], "") if not route.is_vision else self._split_compound(utterance)
        for i, r in enumerate(steps):
            if not self._is_run_active(run_id, cancel_event):
                return False
            if i:
                self._settle(steps[i - 1])
            completed, step_ok, step_actions, step_err = self._run_intent(r.intent, r.command, confirmed)
            if not completed:
                return True
            recorded_actions.extend(step_actions)
            if not step_ok and len(steps) == 1 and learned.is_auto_learned(r.intent):
                # A recipe learned from an earlier vision run no longer fits the screen: forget
                # it and let vision do the task (a success re-learns the current way).
                print(f"[LEARNED]: '{r.intent.name}' failed ({step_err}); using vision instead")
                self.ui_log(f"[LEARNED]: Saved shortcut no longer fits; asking vision")
                learned.delete_command(getattr(r.intent, "learned_id", "") or "")
                steps, rest = [], utterance
                break
            if not step_ok:
                overall_ok = False
                if error_msg is None:
                    error_msg = step_err
        if steps and rest:
            self._settle(steps[-1])
            utterance = rest
            print(f"[TIER 2 VISION]: rest of the command: \"{rest}\"")

        # 2. Tier 2: Unscripted Visual Navigation via vision model
        if rest:
            vision_res = self._run_vision_loop(utterance, run_id, cancel_event, confirmed=confirmed)
            if vision_res.get("parked"):
                return True
            recorded_actions.extend(vision_res.get("actions", []))
            if not vision_res.get("success", False):
                overall_ok = False
                if error_msg is None:
                    error_msg = vision_res.get("error")
            elif not steps:
                # The whole command was a vision task and it worked: remember how, so the next
                # time this is said it runs as a learned command in well under a second.
                saved = learned.learn_from_vision(orig_utterance, vision_res.get("actions", []))
                if saved:
                    self._cmd_learned = True
                    print(f"[LEARNED]: \"{orig_utterance}\" -> {len(saved['steps'])} steps, instant next time")
                    self.ui_log(f"[LEARNED]: Next time \"{orig_utterance}\" runs instantly")
            route_name = "vision"
            intent_name = None
        else:
            route_name = self._infer_route_name(steps[0]) if steps else "keyword"
            intent_name = (
                steps[0].intent.name
                if len(steps) == 1 and steps[0].intent
                else (",".join(s.intent.name for s in steps if s.intent) or None)
            )

        duration_ms = int(round((time.monotonic() - start_t) * 1000))
        self._record_history(
            utterance=orig_utterance,
            route=route_name,
            intent_name=intent_name,
            actions=recorded_actions,
            success=overall_ok,
            duration_ms=duration_ms,
            error=error_msg,
        )
        return False


    def shutdown(self) -> None:
        """Clean shutdown."""
        self.hotkey_listener.stop()
        print("\nShutting down Computer-Auto...")

    def run(self, interactive_repl: bool = False) -> None:
        """Start daemon loop."""
        self.hotkey_listener.start()
        print("\n[ACTIVE] Computer-Auto is running!")
        print("  -> Press [Double-Tap Left Ctrl] OR click the UI button to speak.")
        print("  -> Press [Escape] at any time as the Panic Key.")
        print("  -> Press [Ctrl + C] in this console to exit.")

        if self.ui:
            if not getattr(self.recognizer, "is_ready", True):
                self.update_ui(
                    "ready",
                    "Offline voice model missing — open Settings to download",
                    "Typed commands still work",
                )
            try:
                self.ui.mainloop()
            except KeyboardInterrupt:
                pass
            self.shutdown()
            return

        if interactive_repl:
            print("\n[INTERACTIVE] Text Mode active (Type commands and hit Enter):")
            try:
                while True:
                    cmd = input("\nComputer-Auto> ").strip()
                    if not cmd:
                        continue
                    if cmd.lower() in ["exit", "quit"]:
                        break
                    self.handle_command(cmd)
            except KeyboardInterrupt:
                pass
        else:
            try:
                while True:
                    time.sleep(0.5)
            except KeyboardInterrupt:
                pass

        self.shutdown()


def main():
    class _TeeStdout:
        """Mirror every print to both the console and logs/app.log."""

        def __init__(self, stream):
            self._stream = stream
            log_dir = get_app_dir() / "logs"
            log_dir.mkdir(exist_ok=True)
            self._log = open(log_dir / "app.log", "a", encoding="utf-8", buffering=1)

        def write(self, message):
            self._stream.write(message)
            self._log.write(message)

        def flush(self):
            self._stream.flush()
            self._log.flush()

        def __getattr__(self, name):
            return getattr(self._stream, name)

    sys.stdout = _TeeStdout(sys.stdout)

    parser = argparse.ArgumentParser(description="Computer-Auto Voice Automation Engine")
    parser.add_argument(
        "--interactive", "-i", action="store_true", help="Run interactive terminal command loop without GUI"
    )
    parser.add_argument(
        "--mock-stt", action="store_true", help="Use mock STT engine without loading weights"
    )
    parser.add_argument(
        "--mock-vision", action="store_true", help="Use mock vision agent without calling the vision API"
    )
    parser.add_argument(
        "--hud", action="store_true", help="Use mini floating HUD pill instead of Desktop Control Center"
    )
    parser.add_argument(
        "--no-ui", "--no-hud", action="store_true", help="Disable all visual GUI interfaces"
    )
    args = parser.parse_args()

    if args.interactive or args.no_ui:
        ui_mode = "none"
    elif args.hud:
        ui_mode = "hud"
    else:
        ui_mode = "app"

    daemon = ComputerAutoDaemon(
        mock_stt=args.mock_stt,
        mock_vision=args.mock_vision,
        ui_mode=ui_mode,
    )
    daemon.run(interactive_repl=args.interactive)


if __name__ == "__main__":
    main()
