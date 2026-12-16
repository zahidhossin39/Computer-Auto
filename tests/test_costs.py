"""Cost meter: every paid OpenRouter call is recorded from its own usage.cost line."""

from unittest.mock import MagicMock, patch

from src import costs
from src.costs import CostLedger, cost_from_usage

# Real shapes captured from OpenRouter on 2026-12-11
JEV_RESPONSE = {
    "model": "typesafe/jev-1.13",
    "answers": {"q": {"choice": "volume_up", "confidence": 0.97}},
    "usage": {"input_tokens": 317, "output_tokens": 33, "cost": 1.3314e-05, "is_byok": False,
              "cost_details": {"upstream_inference_cost": 1.3314e-05}},
}
CHAT_RESPONSE = {
    "model": "z-ai/glm-4.7-flash",
    "choices": [{"message": {"content": '{"action": "done", "explanation": "ok"}'}}],
    "usage": {"prompt_tokens": 14, "completion_tokens": 3, "cost": 1.14e-06, "is_byok": False,
              "cost_details": {"upstream_inference_cost": 1.14e-06}},
}


def test_cost_comes_from_the_bill_line_and_byok_adds_the_provider_charge():
    assert cost_from_usage({"cost": 0.0012}) == 0.0012
    # Own provider key: usage.cost is only OpenRouter's fee; the provider bills the rest
    assert cost_from_usage({"cost": 0.0001, "is_byok": True,
                            "cost_details": {"upstream_inference_cost": 0.002}}) == 0.0021
    assert cost_from_usage(None) == 0.0
    assert cost_from_usage({"cost": "junk"}) == 0.0


def test_ledger_totals_session_today_all_time_and_survives_restart(tmp_path):
    path = tmp_path / "costs.jsonl"
    led = CostLedger(path)
    led.record("vision", 0.0011, "glm")
    led.record("jev", 0.00004)
    led.record("speech", 0.0005)
    s = led.summary()
    assert abs(s["session"] - 0.00164) < 1e-9 and s["session_calls"] == 3
    assert abs(s["today"] - 0.00164) < 1e-9
    assert s["today_by_service"]["vision"] == 0.0011
    assert s["days_used"] == 1 and s["days"][-1]["calls"] == 3

    # A crash can leave a torn last line; history must still load
    with open(path, "a", encoding="utf-8") as f:
        f.write('{"day": "2026-12-01", "serv')
    reopened = CostLedger(path)
    s2 = reopened.summary()
    assert abs(s2["all_time"] - 0.00164) < 1e-9
    assert s2["session"] == 0  # a new app run starts a new session


def test_history_is_kept_per_day(tmp_path):
    path = tmp_path / "costs.jsonl"
    path.write_text(
        '{"day": "2026-12-01", "service": "vision", "cost": 0.01}\n'
        '{"day": "2026-12-03", "service": "jev", "cost": 0.002}\n', encoding="utf-8")
    s = CostLedger(path).summary()
    assert [d["day"] for d in s["days"]] == ["2026-12-01", "2026-12-03"]
    assert s["first_day"] == "2026-12-01" and s["days_used"] == 2
    assert abs(s["all_time"] - 0.012) < 1e-9


def test_jev_vision_and_cloud_speech_calls_are_recorded():
    from src import jev
    from src.stt.engine import SpeechRecognizer
    from src.vision.agent import VisionAgent

    ok = lambda body: MagicMock(status_code=200, json=lambda: body, raise_for_status=lambda: None)  # noqa: E731
    with patch.dict("os.environ", {"OPENROUTER_API_KEY": "k"}), \
         patch.object(jev._session, "post", return_value=ok(JEV_RESPONSE)):
        assert jev.choose({"s": 1}, "pick", {"volume_up": "up", "none": "else"})[0] == "volume_up"

    agent = VisionAgent(api_key="k")
    with patch("src.vision.agent._session.post", return_value=ok(CHAT_RESPONSE)):
        agent._ask(None, "plan", "system")

    rec = SpeechRecognizer(mock_mode=True, cloud_model="openai/gpt-4o-transcribe")
    with patch.dict("os.environ", {"OPENROUTER_API_KEY": "k"}), \
         patch("requests.post",
               return_value=ok({"text": "open new tab", "usage": {"cost": 0.0005}})):
        import numpy as np
        rec._transcribe_cloud(np.zeros(16000, dtype=np.float32), 16000)

    by = costs.ledger.summary()["today_by_service"]
    assert by["jev"] > 0 and by["vision"] > 0 and abs(by["speech"] - 0.0005) < 1e-9


def test_bridge_sends_costs_at_start_and_after_each_paid_call():
    import io, json
    from src.bridge import StdioBridge

    from tests.test_bridge import _make_fake_daemon
    out = io.StringIO()
    bridge = StdioBridge(daemon=_make_fake_daemon(), out_stream=out)
    bridge.handle_message({"cmd": "get_state"})
    costs.ledger.record("vision", 0.002)
    events = [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]
    cost_events = [e for e in events if e.get("event") == "costs"]
    assert len(cost_events) >= 2
    assert abs(cost_events[-1]["data"]["today"] - 0.002) < 1e-9


def test_default_path_uses_appdata_when_env_unset(monkeypatch):
    from src.config import get_appdata_dir

    monkeypatch.delenv("COMPUTER_AUTO_COSTS_PATH", raising=False)
    assert costs._default_path() == get_appdata_dir() / "costs.jsonl"
