# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A Tauri v2 desktop app on Windows. The UI is React 18 + Tailwind in a WebView2 window, plus a small always-on-top floating pill overlay.)

## Users

Everyday Windows users, not developers. Anyone who wants to tell their computer what to do out loud ("open new tab", "click on custom feed", "make it louder") instead of clicking through it. They use it while doing something else on the PC, often hands-free for long stretches, glancing at the app only to see whether it is listening, what it heard, and what it did.

## Product Purpose

Computer-Auto turns spoken (or typed) requests into actions on the Windows desktop. Known commands run instantly; new requests are worked out by a vision model looking at the screen, and a task that succeeds once is learned so the same request runs instantly next time. Success: you say it and it happens, fast enough that talking is easier than clicking, and you always know what it is costing you.

## Positioning

It learns from you: every new task it figures out once becomes an instant shortcut, so it gets faster the more you use it. Local speech recognition (Parakeet) and learned shortcuts cost nothing; only cloud AI steps cost money, and the app shows exactly how much.

## Operating Context

- Runs beside whatever the user is doing (browser, Discord, Notepad, YouTube). The main window is often small or in the background; the floating pill shows state while other apps have focus.
- Listening is a session: turned on, it keeps hearing commands one after another until turned off.
- A global shortcut toggles listening (today: double-tap Left Ctrl). Esc is the emergency stop.

## Capabilities and Constraints

- Voice and typed commands; FIFO task queue; spoken confirmation for risky actions (guardrail: Approve / Cancel).
- Speech-to-text: local Parakeet (free) or a cloud model through OpenRouter (paid).
- Paid API calls, all through OpenRouter: Jev decisions (intent routing), the vision model, and optional cloud speech-to-text. Local recognition and learned shortcuts are $0.
- Learned commands (`learned_commands.json`) with safety whitelists; an MCP server lets external AIs teach commands.
- Settings persist in both Python and Rust (`AppSettings`); new settings fields must be added to both.
- Requested by the user (2026-12-11): one clear On/Off listening control; user-chosen global shortcut with single-tap and double-tap options, with an easy default; a cost meter showing session, today and all-time spend with a full day-by-day history and per-service breakdown.
- Open: the mascot is called "Mochi" in docs and "Nova" in parts of the UI; one name should win.

## Brand Commitments

- Name: Computer-Auto.
- A 3D mascot (matcha-colored by default, customizable colors, cap and cup) that reacts to listening, thinking and acting states. Keep it.
- Voice from the user: simple and playful, never technical; a general app everyone can use, fun to use and good-looking.

## Evidence on Hand

- Real execution history in `%APPDATA%\Computer-Auto\history.jsonl` (utterance, route, duration, success). Real commands: "open new tab" 62 ms, "click on custom feed" learned after one 1.6 s vision run.
- No testimonials, user counts or pricing claims exist; do not invent any.

## Product Principles

1. Saying it should be easier than clicking it: speed first, every extra second is a failure.
2. Always show the state: listening or not, what it heard, what it did, what it cost.
3. One obvious control for the main thing (listening on/off); everything else stays out of the way.
4. Plain, friendly words; no tiers, models or jargon on the main screen.
5. It gets better with use, and shows when it learned something.

## Accessibility & Inclusion

General audience: readable text sizes, keyboard reachable controls, state never shown by color alone (the listening state also has words and shape).
