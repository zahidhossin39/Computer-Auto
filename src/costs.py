"""What Computer-Auto has spent on cloud AI, read from the provider's own bill line.

Every paid OpenRouter response carries `usage.cost` in USD (verified for chat/completions
and the Jev decisions endpoint). Each call is appended to costs.jsonl; totals are kept in
memory so the UI meter is free to refresh. Local speech (Parakeet) and learned shortcuts
never call out, so they never appear here: they cost $0.
"""

from __future__ import annotations

import json
import os
import threading
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

SERVICES = ("vision", "jev", "speech")


def _default_path() -> Path:
    override = os.environ.get("COMPUTER_AUTO_COSTS_PATH")
    if override:
        return Path(override)
    from src.config import get_appdata_dir
    return get_appdata_dir() / "costs.jsonl"


def cost_from_usage(usage: Any) -> float:
    """USD charged for one call. With your own provider key (BYOK) `cost` is only
    OpenRouter's fee and the provider bills `upstream_inference_cost` on top."""
    if not isinstance(usage, dict):
        return 0.0
    try:
        cost = float(usage.get("cost") or 0.0)
        if usage.get("is_byok"):
            details = usage.get("cost_details") or {}
            cost += float(details.get("upstream_inference_cost") or 0.0)
        return max(0.0, cost)
    except (TypeError, ValueError):
        return 0.0


class CostLedger:
    def __init__(self, path: Optional[Path] = None):
        self._path_override = path
        self._lock = threading.Lock()
        self._loaded_from: Optional[Path] = None
        self._days: Dict[str, Dict[str, float]] = {}
        self._session: Dict[str, float] = defaultdict(float)
        self._session_calls = 0
        self.on_change: Optional[Callable[[Dict[str, Any]], None]] = None

    @property
    def path(self) -> Path:
        return self._path_override or _default_path()

    def _ensure_loaded(self) -> None:
        path = self.path
        if self._loaded_from == path:
            return
        if (
            self._path_override is None
            and not os.environ.get("COMPUTER_AUTO_COSTS_PATH")
            and not path.exists()
        ):
            from src.config import get_app_dir
            legacy = get_app_dir() / "costs.jsonl"
            if legacy != path and legacy.is_file():
                try:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(legacy.read_text(encoding="utf-8"), encoding="utf-8")
                except OSError:
                    pass
        self._days = {}
        if path.exists():
            with open(path, encoding="utf-8") as f:
                for line in f:
                    try:
                        e = json.loads(line)
                        self._add_to_day(str(e["day"]), str(e["service"]), float(e["cost"]))
                    except (ValueError, KeyError, TypeError):
                        continue  # a torn line from a crash never breaks the meter
        self._loaded_from = path

    def _add_to_day(self, day: str, service: str, cost: float) -> None:
        d = self._days.setdefault(day, {"total": 0.0, "calls": 0.0, **{s: 0.0 for s in SERVICES}})
        d["total"] += cost
        d["calls"] += 1
        d[service] = d.get(service, 0.0) + cost

    def record(self, service: str, cost: float, model: str = "") -> None:
        """One paid call. Zero-cost calls (free models) are still counted as calls."""
        if service not in SERVICES:
            service = "vision"
        cost = max(0.0, float(cost or 0.0))
        today = date.today().isoformat()
        entry = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "day": today,
            "service": service,
            "cost": round(cost, 8),
            "model": model,
        }
        with self._lock:
            self._ensure_loaded()
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with open(self.path, "a", encoding="utf-8") as f:
                    f.write(json.dumps(entry) + "\n")
            except OSError as e:
                print(f"[COSTS]: could not save ({e})")
            self._add_to_day(today, service, cost)
            self._session[service] += cost
            self._session_calls += 1
        cb = self.on_change
        if cb is not None:
            try:
                cb(self.summary())
            except Exception:
                pass

    def session_total(self) -> float:
        with self._lock:
            return sum(self._session.values())

    def summary(self) -> Dict[str, Any]:
        with self._lock:
            self._ensure_loaded()
            today = date.today().isoformat()
            days: List[Dict[str, Any]] = []
            for day in sorted(self._days):
                d = self._days[day]
                days.append({"day": day, "total": round(d["total"], 8), "calls": int(d["calls"]),
                             **{s: round(d.get(s, 0.0), 8) for s in SERVICES}})
            t = self._days.get(today, {})
            first = days[0]["day"] if days else today
            return {
                "session": round(sum(self._session.values()), 8),
                "session_calls": self._session_calls,
                "session_by_service": {s: round(self._session.get(s, 0.0), 8) for s in SERVICES},
                "today": round(t.get("total", 0.0), 8),
                "today_by_service": {s: round(t.get(s, 0.0), 8) for s in SERVICES},
                "all_time": round(sum(d["total"] for d in days), 8),
                "first_day": first,
                "days_used": len(days),
                "days_since_first": (date.today() - date.fromisoformat(first)).days + 1,
                "days": days[-90:],
            }


ledger = CostLedger()


def record_usage(service: str, response_json: Any, model: str = "") -> float:
    """Record a call from its parsed OpenRouter JSON; returns the cost."""
    usage = response_json.get("usage") if isinstance(response_json, dict) else None
    cost = cost_from_usage(usage)
    if usage is not None:
        ledger.record(service, cost, model)
    return cost
