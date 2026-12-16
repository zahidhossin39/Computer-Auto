# Computer-Auto (`v2.5.1` — Context & Domain Glossary)

> **Handoff Notice (Nov 2026)**: For current branch status, runtime `%APPDATA%` state, recent features (FIFO queue, MCP self-learning, Mochi 3D mascot, floating Windows overlay experiment), and build/test commands, read **[AGENTS.md](AGENTS.md)** and **[HANDOFF.md](HANDOFF.md)** first. Note also that historical ADRs `0006` and `0007` reflect an earlier Tkinter swing; the active app uses **Tauri v2 + React (`src-tauri/`, `ui/`)** over the Python sidecar (`src/bridge.py`).

Voice-controlled and typed desktop automation system combining a native Rust + Tauri v2 desktop shell, a React + Tailwind CSS + Three.js 3D Mascot (**"Mochi"**) + floating pill overlay UI, instant 5-tier intent routing, FIFO task queueing, MCP self-learning commands, and visual agentic computer use on Windows.

## Architecture Overview

- **Native Desktop Shell (`src-tauri/`)**: Rust + Tauri v2 GUI application (`IMAGE_SUBSYSTEM_WINDOWS_GUI`) managing the `"main"` Command Studio window, standalone `"overlay"` floating pill (`src-tauri/src/overlay.rs`), Windows system tray, global settings sync, GitHub auto-updater, and Layer-2 native fallback (`src-tauri/src/engine.rs`).
- **Frontend UI (`ui/`)**: React + Tailwind CSS + Three.js 3D Mascot (**"Mochi"**) with state animations, customization presets/pickers, live audio spectrum, Spotlight command bar, queue viewer, searchable Commands library (76 intents), inline Guardrail approval cards, offline Parakeet model downloader, MCP command manager (`McpCard.tsx`), and auto-save Settings.
- **Python Runtime & Bridge (`main.py`, `src/bridge.py`)**: JSON-Lines stdio bridge connecting the Tauri shell to `ComputerAutoDaemon` (FIFO capture/execution queue, 5-tier `CommandRouter`, Win32/UIA automation executors, execution history).
- **MCP Server (`src/mcp_server.py`)**: Model Context Protocol stdio server exposing history & learned-command tools (`history.jsonl`, `learned_commands.json`) so external AI agents can convert repeated Vision runs into instant deterministic commands.
- **Intelligence & Speech**: OpenRouter (`google/gemini-2.5-flash` default) for multimodal Vision Agent & cloud STT fallback, `typesafe/jev-1.13` Decisions API for semantic routing, offline **Sherpa-ONNX Parakeet TDT 0.6B (INT8)** for local speech-to-text, and Windows SAPI5 COM for local voice feedback.

## Language

**Utterance**:
The raw speech audio captured from the user during a listening session.
_Avoid_: Recording, voice note, sound bite

**Transcription**:
The text produced by converting an utterance into words.
_Avoid_: Speech text, decoded audio

**Command Router**:
The fast decision engine that classifies a transcription into a predefined system intent or routes it to the visual agent.
_Avoid_: Intent parser, classifier, dispatcher

**System Intent**:
A predefined, deterministic action executed directly via native OS APIs without vision or visual reasoning.
_Avoid_: Shortcut, command, macro

**Vision Agent**:
The multimodal agent (via OpenRouter `google/gemini-2.5-flash` or a local OpenAI-compatible endpoint) that perceives the desktop screen through screenshots and Windows UI Automation (UIA) Set-of-Marks to execute multi-step GUI actions.
_Avoid_: Visual LLM, bot, screen reader

**Listening Session**:
The active period between pressing the hotkey to begin capturing audio and pressing it again to finalize the utterance.
_Avoid_: Recording interval, microphone state

**Mochi (3D Mascot, formerly "Nova")**:
The procedural Three.js 3D lime-hoodie character (`ui/src/components/mascotRig.ts`) rendered inside both the React Command Studio and (on `experiment/floating-mochi-overlay`) the standalone Windows floating pill overlay, reflecting live pipeline states (`ready`, `listening`, `processing`, `executing`, `guardrail`, `error`) and customizable color themes.
_Avoid_: Avatar, character, animated icon, Nova (legacy pre-v2.5 name)

**Learned Command**:
A validated deterministic multi-step workflow stored in `%APPDATA%\Computer-Auto\learned_commands.json` (`src/learned.py`), created by an MCP client or the built-in pattern suggester from repeated Vision tasks in `history.jsonl`.
_Avoid_: Arbitrary shell script, raw macro

**MCP Server**:
The stdio server (`src/mcp_server.py`) exposing execution history and learned-command tools (`get_history`, `get_vision_tasks`, `create_command`, `approve_suggestion`, `test_route`, etc.) to external AI agents.
_Avoid_: Cloud training loop, background LLM crawler

**On-Device STT Engine**:
The CPU-optimized local speech-to-text runtime (`sherpa-onnx` Parakeet TDT 0.6B INT8) converting speech to text without external network requests or GPU requirements.
_Avoid_: Voice transcriber, audio cloud, speech API

**Guardrail Confirmation**:
A required voice or inline UI verification prompt triggered before executing destructive or irreversible desktop actions.
_Avoid_: Safety popup, dialog prompt, permission check

**Panic Key**:
A dedicated physical keypress (Escape) that instantly terminates all active mouse, keyboard, and agent execution threads.
_Avoid_: Kill switch, abort button, cancel key

**Local Voice Feedback (SAPI5 TTS)**:
The offline Windows SAPI5 (`SAPI.SpVoice`) speech synthesizer converting system feedback and guardrail confirmations into spoken audio without external network requests.
_Avoid_: Voice generator, voice clone, cloud TTS

**App Shell**:
The native Rust + Tauri v2 desktop shell (`src-tauri/`) hosting the React + Tailwind + Three.js UI (`ui/`), system tray integration, and the `src/bridge.py` sidecar.
_Avoid_: Tkinter wrapper, Electron app, console window

**Intent Registry**:
The declarative configuration (`intents.yaml`) defining mappings between user voice patterns and deterministic actions.
_Avoid_: Command list, shortcut file, macro table
