"""Tier 2 Vision Agent: a vision model on OpenRouter plans GUI actions from screenshots."""

import base64
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
import io
import json
import math
import os
import re
import threading
import time
from typing import List, Optional, Tuple
from PIL import Image
import pyautogui
import requests

from src import costs, jev
from src.executor.guardrail import SafetyGuardrail
from src.executor.windows import send_hotkey, type_text
from src.vision import uia

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

OPENROUTER_BASE = "https://openrouter.ai/api/v1"
_session = requests.Session()  # keep-alive across the 2+ calls per step
_pool = ThreadPoolExecutor(max_workers=4)  # a call Jev beat keeps running; don't let it block the next
# Tried in order when the chosen model's provider is rate-limited (429) or down
FALLBACK_MODELS = ["google/gemini-2.5-flash", "qwen/qwen3-vl-30b-a3b-instruct"]
MAX_LISTED_ELEMENTS = 80
INTERACTIVE_UIA_KINDS = {
    "Button", "Edit", "Document", "ComboBox", "MenuItem", "TabItem",
    "Hyperlink", "ListItem", "CheckBox", "RadioButton", "TreeItem",
}


@dataclass
class VisionAction:
    action: str  # click, double_click, right_click, type, hotkey, scroll, wait, done, none
    x: Optional[int] = None
    y: Optional[int] = None
    text: Optional[str] = None
    keys: List[str] = field(default_factory=list)
    submit: bool = False  # press Enter after typing
    final: bool = False  # this action alone finishes the request: no look afterwards
    direction: str = "down"  # for scroll
    explanation: str = ""
    element: str = ""  # exact UIA name of the element acted on: lets a success be replayed


SYSTEM_PROMPT = """You are a desktop GUI automation agent working step by step.
You get the user request, the steps already taken, and a fresh screenshot of the screen.
Decide the ONE next action that moves the task forward. When the screenshot shows the task
is complete, answer "done". If the task is impossible, answer "none".

You ARE the assistant carrying out the request: never wait for an assistant, app or window to
act for you, and never click the app that is running you. For standard editing use the keyboard
instead of hunting through menus: ctrl+a select all, ctrl+c copy, ctrl+v paste, ctrl+z undo,
ctrl+s save, ctrl+f find. Use "wait" only for a page that is
still loading. If a step you already took did not change the screen, do something different
instead of repeating it: a keyboard action ("hotkey") is often more reliable than a click, and
a "type" action may also carry the "element" of the field to type into (it is clicked first)
and "submit": true to press Enter afterwards, so a search is ONE action, not three.
Set "final": true when this one action completes the whole request (opening a tab, pressing a
shortcut, clicking the one button asked for, submitting a search): the task then ends without
another look, so the same thing is never done twice.

Clickable elements are marked on the screenshot with red numbered boxes and listed as
"[number] Kind 'Name'". When a matching element is in that list, answer with its integer
number in "element" instead of guessing coordinates. Only if the thing to click has no box,
describe it in "target" precisely enough to find it visually. Never repeat an action whose
previous step says "(the screen did not change)" — choose a different element, a keyboard
shortcut, or return "done"/"none".

You MUST respond strictly with a single valid JSON object (no markdown fences or prose)
conforming to this schema:
{
  "action": "click" | "double_click" | "right_click" | "type" | "hotkey" | "scroll" | "wait" | "done" | "none",
  "element": integer (number of the marked element to click, or to scroll over),
  "direction": "up" | "down" (for scroll: moves about half a page),
  "target": string (visual description, only when no marked element fits),
  "text": string (text to type, if action is type),
  "submit": true/false (press Enter after typing, e.g. to run a search),
  "final": true/false (this action alone completes the request),
  "keys": list of strings (keys to press, e.g. ["ctrl", "c"]),
  "explanation": string (brief explanation of what you are clicking/doing)
}
"""


def _to_data_url(img: Image.Image) -> str:
    """JPEG is ~3x smaller than PNG; also keep payload under Claude's 5MB image limit."""
    rgb = img.convert("RGB")
    for quality, scale in ((85, 1.0), (75, 1.0), (75, 0.75), (70, 0.5)):
        work = rgb
        if scale < 1.0:
            work = rgb.resize(
                (max(1, int(rgb.width * scale)), max(1, int(rgb.height * scale))),
                Image.Resampling.LANCZOS,
            )
        buf = io.BytesIO()
        work.save(buf, "JPEG", quality=quality)
        raw = buf.getvalue()
        if len(raw) <= 3_500_000 or scale == 0.5:
            return "data:image/jpeg;base64," + base64.b64encode(raw).decode()
    return "data:image/jpeg;base64," + base64.b64encode(raw).decode()


JEV_CLICK_CONFIDENCE = 0.9  # below this the vision model double-checks Jev's pick


def _window_box(hwnd: int, size, origin: Tuple[int, int] = (0, 0)) -> tuple:
    """Screenshot-local rect of the target window clipped to the image, or the full image."""
    try:
        import win32gui
        left, top, right, bottom = win32gui.GetWindowRect(hwnd)
        ox, oy = origin
        box = (max(0, left - ox), max(0, top - oy), min(size[0], right - ox), min(size[1], bottom - oy))
        if box[2] - box[0] > 50 and box[3] - box[1] > 50:
            return box
    except Exception:
        pass
    return (0, 0, size[0], size[1])


def _inside(rect, box, origin: Tuple[int, int] = (0, 0)) -> bool:
    cx = (rect[0] + rect[2]) // 2 - origin[0]
    cy = (rect[1] + rect[3]) // 2 - origin[1]
    return box[0] <= cx < box[2] and box[1] <= cy < box[3]


def _overlap_area(a: Tuple[int, int, int, int], b: Tuple[int, int, int, int]) -> int:
    iw = min(a[2], b[2]) - max(a[0], b[0])
    ih = min(a[3], b[3]) - max(a[1], b[1])
    return iw * ih if iw > 0 and ih > 0 else 0


def _draw_marks(img: Image.Image, elements, box, origin: Tuple[int, int] = (0, 0)) -> Image.Image:
    """Set-of-marks: numbered red boxes so the model answers with a number, not pixels."""
    from PIL import ImageDraw
    img = img.convert("RGB")
    draw = ImageDraw.Draw(img)
    ox, oy = origin
    w, h = img.size
    placed_tags: List[Tuple[int, int, int, int]] = []
    for i, e in enumerate(elements, 1):
        l = e.rect[0] - ox - box[0]
        t = e.rect[1] - oy - box[1]
        r = e.rect[2] - ox - box[0]
        b = e.rect[3] - oy - box[1]
        draw.rectangle((l, t, r, b), outline=(255, 0, 0), width=2)

        label = str(i)
        tw, th = 8 + 7 * len(label), 14
        candidates = [
            (l, t),
            (r - tw, t),
            (l, t - th),
            (l, b - th),
            (r - tw, b - th),
        ]
        best_rect = None
        best_overlap = None
        for cx, cy in candidates:
            cl = max(0, min(w - tw, cx))
            ct = max(0, min(h - th, cy))
            cand = (cl, ct, cl + tw, ct + th)
            ov = sum(_overlap_area(cand, prev) for prev in placed_tags)
            if ov == 0:
                best_rect = cand
                break
            if best_overlap is None or ov < best_overlap:
                best_overlap = ov
                best_rect = cand

        tl, tt, tr, tb = best_rect  # type: ignore[misc]
        placed_tags.append((tl, tt, tr, tb))
        draw.rectangle((tl, tt, tr, tb), fill=(220, 20, 20), outline=(0, 0, 0))
        draw.text((tl + 3, tt + 1), label, fill=(255, 255, 255))
    return img


def _parse_json(text: str) -> dict:
    """Models wrap JSON in prose or fences, or echo the schema first: scan every {...} and
    keep the last one that parses and names an action (a greedy regex spliced two together)."""
    dec, found, i = json.JSONDecoder(), None, text.find("{")
    while i != -1:
        try:
            obj, end = dec.raw_decode(text, i)
            if isinstance(obj, dict) and "action" in obj:
                found = obj
            i = text.find("{", end)
        except ValueError:
            i = text.find("{", i + 1)
    if found is None:
        # Salvage JSON truncated mid-explanation when a thinking model hits max_tokens.
        act_m = re.search(r'"action"\s*:\s*"([^"]+)"', text)
        if act_m:
            salvaged: dict = {"action": act_m.group(1)}
            elem_m = re.search(r'"element"\s*:\s*(\d+)', text)
            if elem_m:
                salvaged["element"] = int(elem_m.group(1))
            x_m = re.search(r'"x"\s*:\s*(-?\d+(?:\.\d+)?)', text)
            y_m = re.search(r'"y"\s*:\s*(-?\d+(?:\.\d+)?)', text)
            if x_m and y_m:
                salvaged["x"] = float(x_m.group(1))
                salvaged["y"] = float(y_m.group(1))
            txt_m = re.search(r'"text"\s*:\s*"((?:[^"\\]|\\.)*)"', text)
            if txt_m:
                salvaged["text"] = txt_m.group(1)
            dir_m = re.search(r'"direction"\s*:\s*"([^"]+)"', text)
            if dir_m:
                salvaged["direction"] = dir_m.group(1)
            tgt_m = re.search(r'"target"\s*:\s*"((?:[^"\\]|\\.)*)"', text)
            if tgt_m:
                salvaged["target"] = tgt_m.group(1)
            keys_m = re.search(r'"keys"\s*:\s*\[([^\]]*)\]', text)
            if keys_m:
                salvaged["keys"] = re.findall(r'"([^"]+)"', keys_m.group(1))
            if '"submit": true' in text.lower() or '"submit":true' in text.lower():
                salvaged["submit"] = True
            if '"final": true' in text.lower() or '"final":true' in text.lower():
                salvaged["final"] = True
            return salvaged
        raise ValueError(f"no JSON action in model reply: {text[:80]!r}")
    return found


def _parse_coords(text: str) -> dict:
    """Parse grounding coordinates from JSON object, list of points, or [x, y] arrays."""
    dec = json.JSONDecoder()
    idx = 0
    while idx < len(text):
        obj_i = text.find("{", idx)
        arr_i = text.find("[", idx)
        candidates = [p for p in (obj_i, arr_i) if p != -1]
        if not candidates:
            break
        start = min(candidates)
        try:
            parsed, end = dec.raw_decode(text, start)
            if isinstance(parsed, dict):
                if "x" in parsed and "y" in parsed:
                    return parsed
                for key in ("point", "coordinates", "bbox"):
                    coords = parsed.get(key)
                    if isinstance(coords, (list, tuple)) and len(coords) >= 2:
                        return {"x": coords[0], "y": coords[1]}
            elif isinstance(parsed, list) and parsed:
                first = parsed[0]
                if isinstance(first, dict) and "x" in first and "y" in first:
                    return first
                if len(parsed) >= 2 and all(isinstance(v, (int, float)) for v in parsed[:2]):
                    return {"x": parsed[0], "y": parsed[1]}
            idx = end
        except ValueError:
            idx = start + 1
    raise ValueError(f"no JSON coordinates in model reply: {text[:80]!r}")


def _extract_message_text(resp_json: dict) -> str:
    """Extract text from OpenAI/OpenRouter chat completion JSON across string or block formats."""
    choices = resp_json.get("choices") or []
    if not choices:
        err = resp_json.get("error")
        if isinstance(err, dict) and err.get("message"):
            raise RuntimeError(f"Provider error: {err['message']}")
        raise ValueError("Empty choices in vision model response")
    msg = choices[0].get("message") or {}
    content = msg.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: List[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "\n".join(parts)
    return str(content or "")


def _format_api_error(status_code: int, body_text: str, model_name: str) -> str:
    """Format HTTP provider errors into clear, UI-actionable messages."""
    detail = ""
    try:
        parsed = json.loads(body_text)
        if isinstance(parsed, dict):
            err = parsed.get("error")
            if isinstance(err, dict):
                detail = str(err.get("message") or "").strip()
            elif isinstance(err, str):
                detail = err.strip()
    except Exception:
        pass
    if not detail:
        detail = body_text.strip()[:120]

    if status_code in (401, 403):
        return f"Invalid API key — check Settings (HTTP {status_code})"
    if status_code == 402:
        return f"API quota or credits exceeded — check billing (HTTP 402)"
    if status_code == 404:
        return f"Model '{model_name}' not found on provider (HTTP 404)"
    if status_code == 429:
        return f"Rate limited by provider (HTTP 429): {detail[:80]}"
    return f"Vision API HTTP {status_code}: {detail[:100]}"


def _select_elements(raw_elements, box, origin: Tuple[int, int]) -> list:
    """Keep elements inside *box*, prioritizing named/interactive controls up to MAX_LISTED_ELEMENTS."""
    inside = [e for e in raw_elements if _inside(e.rect, box, origin=origin)]
    if len(inside) <= MAX_LISTED_ELEMENTS:
        return inside
    prioritized = [
        e for e in inside
        if (getattr(e, "name", "") or "").strip() or getattr(e, "kind", "") in INTERACTIVE_UIA_KINDS
    ]
    return (prioritized or inside)[:MAX_LISTED_ELEMENTS]


def _coerce_element_index(value) -> Optional[int]:
    """Accept integer or digit-string element indices (rejecting booleans)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


class VisionAgent:
    """Plans one GUI action at a time from a screenshot via an OpenRouter vision model."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model_name: str = "qwen/qwen3-vl-8b-instruct",
        mock_mode: bool = False,
        api_base: str = OPENROUTER_BASE,
    ):
        self.api_base = api_base.rstrip("/")  # OpenAI-compatible: OpenRouter, OpenAI, LM Studio...
        self.api_key = api_key or os.environ.get("OPENROUTER_API_KEY")
        self.model_name = model_name
        self._explicit_mock = bool(mock_mode)
        self.mock_mode = self._explicit_mock or (not self.api_key and "openrouter.ai" in self.api_base)
        self.guardrail = SafetyGuardrail()

    def _effective_api_key(self) -> Optional[str]:
        if self.api_key and str(self.api_key).strip():
            return str(self.api_key).strip()
        if "openrouter.ai" in self.api_base:
            env_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
            if env_key:
                self.api_key = env_key
                if not self._explicit_mock:
                    self.mock_mode = False
                return env_key
        return None

    def _ask(
        self,
        image_url: str,
        text: str,
        system: str = "",
        cancel_event: Optional[threading.Event] = None,
        expect_coords: bool = False,
    ) -> dict:
        messages = [{"role": "system", "content": system}] if system else []
        messages.append({"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": image_url}},
            {"type": "text", "text": text},
        ]})
        body: dict = {"model": self.model_name, "messages": messages, "max_tokens": 1024}
        lower_model = self.model_name.lower()
        is_reasoning = any(tok in lower_model for tok in ("/o1", "/o3", "/o4", "gpt-5"))
        if not is_reasoning:
            body["temperature"] = 0
        if "openrouter.ai" in self.api_base:  # other endpoints reject the unknown field
            # If the provider is busy, OpenRouter tries these instead of failing the task
            body["models"] = [self.model_name] + [m for m in FALLBACK_MODELS if m != self.model_name]
            body["provider"] = {"sort": "latency"}  # measured: qwen 0.7s steady vs 0.9-2.0s
        key = self._effective_api_key()
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        parser = _parse_coords if expect_coords else _parse_json
        last_err = ""
        json_retries_left = 2

        for attempt in range(3):
            if cancel_event is not None and cancel_event.is_set():
                raise RuntimeError("vision request cancelled")
            try:
                r = _session.post(
                    self.api_base + "/chat/completions",
                    headers=headers,
                    json=body,
                    timeout=60,
                )
            except requests.RequestException as exc:
                last_err = f"Network error reaching vision API: {exc}"
                if attempt < 2:
                    time.sleep(1.0)
                    continue
                raise RuntimeError(last_err) from exc

            if r.status_code == 200:
                data = r.json()
                costs.record_usage("vision", data, str(data.get("model") or self.model_name))
                reply_text = _extract_message_text(data)
                try:
                    return parser(reply_text)
                except ValueError as parse_err:
                    last_err = str(parse_err)
                    if json_retries_left > 0:
                        json_retries_left -= 1
                        repair_msg = (
                            "Your previous reply was not valid JSON. Return ONLY a single valid JSON object "
                            + ('{"x": int, "y": int}.' if expect_coords else 'matching the action schema.')
                        )
                        body["messages"] = list(messages) + [
                            {"role": "assistant", "content": reply_text[:500]},
                            {"role": "user", "content": repair_msg},
                        ]
                        continue
                    raise RuntimeError(f"Malformed JSON from vision model: {last_err}") from parse_err

            # Some reasoning/OpenAI-compatible models reject temperature=0 with HTTP 400
            if r.status_code == 400 and "temperature" in body and "temperature" in r.text.lower():
                body.pop("temperature", None)
                continue

            last_err = _format_api_error(r.status_code, r.text, self.model_name)
            if r.status_code not in (429, 500, 502, 503, 529):  # not worth retrying
                raise RuntimeError(last_err)

            wait = min(float(r.headers.get("retry-after") or 2 * (attempt + 1)), 8.0)
            print(f"[VISION]: {r.status_code} from the model, retrying in {wait:.0f}s")
            remaining = wait
            while remaining > 0:
                if cancel_event is not None and cancel_event.is_set():
                    raise RuntimeError("vision request cancelled")
                step = min(0.1, remaining)
                time.sleep(step)
                remaining -= step
        raise RuntimeError(last_err or "Vision model unavailable after retries")

    def plan_action(
        self,
        user_command: str,
        screenshot: Image.Image,
        history: Optional[List[str]] = None,
        hwnd: int = 0,
        origin: Tuple[int, int] = (0, 0),
        cancel_event: Optional[threading.Event] = None,
    ) -> VisionAction:
        """Ask the model for the next single action toward the user's request."""
        if cancel_event is not None and cancel_event.is_set():
            return VisionAction(action="none", explanation="Cancelled")

        self._effective_api_key()
        if self._explicit_mock:
            return VisionAction(
                action="click",
                x=origin[0] + screenshot.width // 2,
                y=origin[1] + screenshot.height // 2,
                explanation="Mock center click",
            )
        if self.mock_mode:
            return VisionAction(
                action="none",
                explanation="OpenRouter API key missing — add your key in Settings.",
            )

        # Work on the target window only: sharper image, fewer distractions, and the
        # OS tells us its elements by name so clicks land on exact rects.
        box = _window_box(hwnd, screenshot.size, origin=origin)
        crop = screenshot.crop(box)
        raw_elements = (
            uia.list_elements(hwnd, cancel_event=cancel_event)
            if cancel_event is not None
            else uia.list_elements(hwnd)
        )
        elements = _select_elements(raw_elements, box, origin=origin)
        listing = "\n".join(f"[{i}] {e.kind} '{e.name}'" for i, e in enumerate(elements, 1))

        image = _to_data_url(_draw_marks(crop, elements, box, origin=origin))
        steps = "\n".join(f"{i}. {h}" for i, h in enumerate(history or [], 1)) or "(none yet)"
        prompt = (f"User Request: {user_command}\nSteps already taken:\n{steps}\n"
                  f"Marked elements:\n{listing or '(none)'}")

        # Race: the vision model starts now; if Jev meanwhile finds one obvious click, that
        # wins and the model's answer is simply dropped (saves Jev's ~0.7s when it says none).
        planned = _pool.submit(
            self._plan, image, prompt, elements, crop.size, box, origin, cancel_event
        )
        # Fast path: one obvious click on a named element needs no vision result at all.
        if not history and elements:
            picked = jev.choose(
                {"command": user_command, "elements_in_reading_order": listing},
                "Which single element should be clicked to fully carry out this command? "
                "Answer none if it needs typing, several steps, or no element fits.",
                {**{str(i): f"{e.kind} '{e.name}'" for i, e in enumerate(elements, 1)},
                 "none": "No single click completes the command"},
            )
            if cancel_event is not None and cancel_event.is_set():
                return VisionAction(action="none", explanation="Cancelled")
            if picked and picked[0] != "none" and picked[1] >= JEV_CLICK_CONFIDENCE:
                e = elements[int(picked[0]) - 1]
                return VisionAction("click", *e.center, final=True, explanation=f"Click {e.kind} '{e.name}'",
                                    element=e.name)

        return planned.result()

    def _plan(
        self,
        image: str,
        prompt: str,
        elements,
        crop_size,
        box,
        origin: Tuple[int, int] = (0, 0),
        cancel_event: Optional[threading.Event] = None,
    ) -> VisionAction:
        try:
            data = self._ask(image, prompt, SYSTEM_PROMPT, cancel_event=cancel_event)
            if data.get("action") in ("click", "double_click", "right_click") and not (
                    data.get("element") or data.get("target")):
                # A click with nothing to click wastes a whole step; ask once more, plainly.
                nudge = ('\n\nYour last answer was a click with no element and no target. '
                         'Answer again with "element": <number>.')
                data = self._ask(image, prompt + nudge, SYSTEM_PROMPT, cancel_event=cancel_event)
            elif data.get("action") == "type" and not str(data.get("text") or ""):
                nudge = ('\n\nYour last answer was "type" with empty "text". '
                         'Provide the exact "text" to type, or choose another action.')
                data = self._ask(image, prompt + nudge, SYSTEM_PROMPT, cancel_event=cancel_event)
            x = y = None
            element_name = ""
            n = _coerce_element_index(data.get("element"))
            act = data.get("action")
            if act in ("click", "double_click", "right_click", "type", "scroll") and n is not None and 1 <= n <= len(elements):
                x, y = elements[n - 1].center
                element_name = elements[n - 1].name
            elif act == "type":
                # No target given: type into the window's own text area rather than
                # blindly at whatever happens to hold focus.
                field = next((e for e in elements if e.kind in ("Document", "Edit")), None)
                if field:
                    x, y = field.center
                    element_name = field.name
                elif data.get("target"):
                    x, y = self._locate(data["target"], image, crop_size, cancel_event=cancel_event)
                    x, y = x + box[0] + origin[0], y + box[1] + origin[1]
            elif act in ("click", "double_click", "right_click") and data.get("target"):
                x, y = self._locate(data["target"], image, crop_size, cancel_event=cancel_event)
                x, y = x + box[0] + origin[0], y + box[1] + origin[1]  # crop -> global screen coordinates
            return VisionAction(
                action=data.get("action", "none"),
                x=x,
                y=y,
                text=data.get("text"),
                submit=bool(data.get("submit")),
                final=bool(data.get("final")),
                direction="up" if str(data.get("direction", "")).lower() == "up" else "down",
                keys=data.get("keys") or [],
                explanation=data.get("explanation", ""),
                element=element_name,
            )
        except Exception as e:
            return VisionAction(action="none", explanation=str(e))

    def _locate(
        self,
        target: str,
        image_url: str,
        size,
        cancel_event: Optional[threading.Event] = None,
    ) -> tuple:
        """Second call: pure grounding. Asking the planner for coordinates directly was
        inaccurate; a dedicated "find this element" call measured 3/3 on the taskbar."""
        d = self._ask(
            image_url,
            'Return only JSON {"x": int, "y": int}: the center of '
            f"{target}, with coordinates normalized to 0-1000 over the image.",
            cancel_event=cancel_event,
            expect_coords=True,
        )
        raw_x, raw_y = d.get("x"), d.get("y")
        if (
            isinstance(raw_x, bool)
            or isinstance(raw_y, bool)
            or not isinstance(raw_x, (int, float))
            or not isinstance(raw_y, (int, float))
            or not math.isfinite(raw_x)
            or not math.isfinite(raw_y)
        ):
            raise ValueError(f"invalid coordinates from _locate: {d!r}")
        nx = max(0.0, min(1000.0, float(raw_x)))
        ny = max(0.0, min(1000.0, float(raw_y)))
        return round(nx * size[0] / 1000), round(ny * size[1] / 1000)

    def execute_action(self, action: VisionAction) -> bool:
        """Execute the planned visual action via PyAutoGUI."""
        try:
            has_xy = action.x is not None and action.y is not None
            if action.action == "click" and has_xy:
                pyautogui.click(action.x, action.y)
                return True
            elif action.action == "double_click" and has_xy:
                pyautogui.doubleClick(action.x, action.y)
                return True
            elif action.action == "right_click" and has_xy:
                pyautogui.rightClick(action.x, action.y)
                return True
            elif action.action == "scroll":
                if has_xy:
                    pyautogui.moveTo(action.x, action.y)  # the wheel scrolls what is under the mouse
                pyautogui.scroll(-600 if action.direction == "down" else 600)
                return True
            elif action.action == "type" and action.text:
                if action.x is not None and action.y is not None:
                    pyautogui.click(action.x, action.y)  # focus the field first
                    time.sleep(0.15)
                type_text(action.text)
                if action.submit:
                    time.sleep(0.05)
                    send_hotkey("enter")
                return True
            elif action.action == "hotkey" and action.keys:
                send_hotkey(*action.keys)
                return True
            elif action.action == "wait":
                return True
            return False
        except Exception:
            return False
