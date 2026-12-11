// Settings, in the corner shop style. Every change saves by itself.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, Eye, EyeOff, Loader2, PlugZap, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import { listModels, testConnection } from "../../lib/bridge";
import { RobotMascot3D } from "../RobotMascot3D";
import { DEFAULT_MASCOT_CUSTOMIZATION, MASCOT_PRESETS } from "../mascotRig";
import type { AppSettings, ConnectionTestResult, DownloadProgress, ModelInfo, UpdateStatus } from "../../types";
import { FALLBACK_MODELS, ModelPicker } from "./ModelPicker";
import { ShortcutCard } from "./ShortcutCard";
import { Button, Paper, Row, Segmented, SlipTitle, Switch, Tag } from "./kit";

interface SettingsViewProps {
  settings: AppSettings;
  downloadProgress: DownloadProgress;
  updateStatus: UpdateStatus;
  onSaveSettings: (next: Partial<AppSettings>) => Promise<void>;
  onDownloadModel: () => void;
  onCancelDownload: () => void;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
}

type ProviderPresetId = "openrouter" | "google" | "anthropic" | "openai" | "custom";

interface ProviderPreset {
  id: ProviderPresetId;
  label: string;
  baseUrl: string;
  defaultModel?: string;
  hint: string;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash",
    hint: "Unified API for Gemini, Claude, GPT, Grok, Qwen & Llama",
  },
  {
    id: "google",
    label: "Google AI Studio",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    hint: "Direct Gemini API (OpenAI-compatible endpoint)",
  },
  {
    id: "anthropic",
    label: "Anthropic (via OpenRouter)",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-sonnet-4.5",
    hint: "Claude Sonnet / Opus / Haiku routed via OpenRouter",
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o",
    hint: "Direct OpenAI GPT-5 / GPT-4.1 / GPT-4o API",
  },
  {
    id: "custom",
    label: "Custom / Local",
    baseUrl: "",
    hint: "Ollama, LM Studio, vLLM, or any OpenAI-compatible server",
  },
];

function detectPreset(baseUrl: string, model: string): ProviderPresetId {
  const lower = (baseUrl || "").toLowerCase();
  if (lower.includes("generativelanguage.googleapis.com")) return "google";
  if (lower.includes("api.openai.com")) return "openai";
  if (lower.includes("openrouter.ai")) {
    return model.startsWith("anthropic/") ? "anthropic" : "openrouter";
  }
  return "custom";
}

const inputCls = "w-full h-10 px-3.5 rounded-xl bg-wall text-[13.5px] outline-none placeholder:text-ink-soft";

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  downloadProgress,
  updateStatus,
  onSaveSettings,
  onDownloadModel,
  onCancelDownload,
  onCheckUpdate,
  onInstallUpdate,
}) => {
  const initialBase =
    settings.vision_api_base || settings.base_url || "https://openrouter.ai/api/v1";
  const initialModel = settings.vision_model || "google/gemini-2.5-flash";
  const initialKey = settings.vision_api_key || settings.openrouter_api_key || "";

  const [apiKey, setApiKey] = useState(initialKey);
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState(initialBase);
  const [presetId, setPresetId] = useState<ProviderPresetId>(() =>
    detectPreset(initialBase, initialModel)
  );
  const [visionModel, setVisionModel] = useState(initialModel);
  const [sttCloudModel, setSttCloudModel] = useState(
    settings.stt_cloud_model || "google/gemini-2.5-flash"
  );
  const [maxSteps, setMaxSteps] = useState(settings.max_vision_steps || 8);
  const [sttEngine, setSttEngine] = useState<"parakeet" | "cloud">(
    settings.stt_engine || "parakeet"
  );
  const [alwaysOnTop, setAlwaysOnTop] = useState(Boolean(settings.always_on_top));
  const [useJev, setUseJev] = useState(settings.use_jev ?? true);
  const [mascotPreset, setMascotPreset] = useState(
    settings.mascot_preset || DEFAULT_MASCOT_CUSTOMIZATION.preset
  );
  const [mascotBodyColor, setMascotBodyColor] = useState(
    settings.mascot_body_color || DEFAULT_MASCOT_CUSTOMIZATION.bodyColor
  );
  const [mascotTrimColor, setMascotTrimColor] = useState(
    settings.mascot_trim_color || DEFAULT_MASCOT_CUSTOMIZATION.trimColor
  );
  const [mascotCupColor, setMascotCupColor] = useState(
    settings.mascot_cup_color || DEFAULT_MASCOT_CUSTOMIZATION.cupColor
  );
  const [mascotShowCap, setMascotShowCap] = useState(
    settings.mascot_show_cap ?? DEFAULT_MASCOT_CUSTOMIZATION.showCap
  );
  const [mascotShowCup, setMascotShowCup] = useState(
    settings.mascot_show_cup ?? DEFAULT_MASCOT_CUSTOMIZATION.showCup
  );
  const [mascotScale, setMascotScale] = useState<"mini" | "compact" | "standard">(
    settings.mascot_scale || "compact"
  );
  const [overlayEnabled, setOverlayEnabled] = useState(
    settings.overlay_enabled ?? true
  );
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [liveModels, setLiveModels] = useState<ModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<ConnectionTestResult | null>(null);

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editingKeyRef = useRef(false);
  const latestValuesRef = useRef({
    apiKey: initialKey,
    baseUrl: initialBase,
    visionModel: initialModel,
    sttCloudModel: settings.stt_cloud_model || "google/gemini-2.5-flash",
    maxSteps: settings.max_vision_steps || 8,
    sttEngine: (settings.stt_engine || "parakeet") as "parakeet" | "cloud",
    alwaysOnTop: Boolean(settings.always_on_top),
    useJev: settings.use_jev ?? true,
    mascotPreset: settings.mascot_preset || DEFAULT_MASCOT_CUSTOMIZATION.preset,
    mascotBodyColor: settings.mascot_body_color || DEFAULT_MASCOT_CUSTOMIZATION.bodyColor,
    mascotTrimColor: settings.mascot_trim_color || DEFAULT_MASCOT_CUSTOMIZATION.trimColor,
    mascotCupColor: settings.mascot_cup_color || DEFAULT_MASCOT_CUSTOMIZATION.cupColor,
    mascotShowCap: settings.mascot_show_cap ?? DEFAULT_MASCOT_CUSTOMIZATION.showCap,
    mascotShowCup: settings.mascot_show_cup ?? DEFAULT_MASCOT_CUSTOMIZATION.showCup,
    mascotScale: (settings.mascot_scale || "compact") as "mini" | "compact" | "standard",
    overlayEnabled: settings.overlay_enabled ?? true,
  });

  latestValuesRef.current = {
    apiKey,
    baseUrl,
    visionModel,
    sttCloudModel,
    maxSteps,
    sttEngine,
    alwaysOnTop,
    useJev,
    mascotPreset,
    mascotBodyColor,
    mascotTrimColor,
    mascotCupColor,
    mascotShowCap,
    mascotShowCup,
    mascotScale,
    overlayEnabled,
  };

  const availableModels = liveModels.length > 0 ? liveModels : FALLBACK_MODELS;

  const fetchLiveModels = useCallback(
    async (targetBase: string, targetKey?: string) => {
      setLoadingModels(true);
      try {
        const res = await listModels(targetBase, targetKey || undefined);
        if (Array.isArray(res.models) && res.models.length > 0) {
          setLiveModels(res.models);
        } else {
          setLiveModels([]);
        }
      } catch {
        setLiveModels([]);
      } finally {
        setLoadingModels(false);
      }
    },
    []
  );

  useEffect(() => {
    const nextBase =
      settings.vision_api_base || settings.base_url || "https://openrouter.ai/api/v1";
    const nextModel = settings.vision_model || "google/gemini-2.5-flash";
    const incomingKey = settings.vision_api_key || settings.openrouter_api_key || "";
    if (!editingKeyRef.current && incomingKey) {
      setApiKey(incomingKey);
    }
    setBaseUrl(nextBase);
    setVisionModel(nextModel);
    setPresetId(detectPreset(nextBase, nextModel));
    setSttCloudModel(settings.stt_cloud_model || "google/gemini-2.5-flash");
    setMaxSteps(settings.max_vision_steps || 8);
    setSttEngine(settings.stt_engine || "parakeet");
    setAlwaysOnTop(Boolean(settings.always_on_top));
    setUseJev(settings.use_jev ?? true);
    if (settings.mascot_preset) setMascotPreset(settings.mascot_preset);
    if (settings.mascot_body_color) setMascotBodyColor(settings.mascot_body_color);
    if (settings.mascot_trim_color) setMascotTrimColor(settings.mascot_trim_color);
    if (settings.mascot_cup_color) setMascotCupColor(settings.mascot_cup_color);
    if (typeof settings.mascot_show_cap === "boolean") {
      setMascotShowCap(settings.mascot_show_cap);
    }
    if (typeof settings.mascot_show_cup === "boolean") {
      setMascotShowCup(settings.mascot_show_cup);
    }
    if (settings.mascot_scale) setMascotScale(settings.mascot_scale);
    if (typeof settings.overlay_enabled === "boolean") {
      setOverlayEnabled(settings.overlay_enabled);
    }
  }, [settings]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (settings.has_api_key) {
      void fetchLiveModels(
        settings.vision_api_base || settings.base_url || "https://openrouter.ai/api/v1",
        settings.vision_api_key || settings.openrouter_api_key || undefined
      );
    }
  }, [
    settings.has_api_key,
    settings.vision_api_base,
    settings.base_url,
    settings.vision_api_key,
    settings.openrouter_api_key,
    fetchLiveModels,
  ]);

  const persistSettings = useCallback(
    async (overrides: Partial<AppSettings> = {}, refreshModels = false) => {
      const cur = latestValuesRef.current;
      const cleanBase =
        (overrides.vision_api_base ?? cur.baseUrl).trim() ||
        "https://openrouter.ai/api/v1";
      const nextKey = (
        overrides.vision_api_key ??
        overrides.openrouter_api_key ??
        cur.apiKey
      ).trim();

      const payload: Partial<AppSettings> = {
        vision_api_base: cleanBase,
        vision_model: overrides.vision_model ?? cur.visionModel,
        stt_cloud_model: overrides.stt_cloud_model ?? cur.sttCloudModel,
        max_vision_steps: overrides.max_vision_steps ?? cur.maxSteps,
        stt_engine: overrides.stt_engine ?? cur.sttEngine,
        always_on_top: overrides.always_on_top ?? cur.alwaysOnTop,
        use_jev: overrides.use_jev ?? cur.useJev,
        mascot_preset: overrides.mascot_preset ?? cur.mascotPreset,
        mascot_body_color: overrides.mascot_body_color ?? cur.mascotBodyColor,
        mascot_trim_color: overrides.mascot_trim_color ?? cur.mascotTrimColor,
        mascot_cup_color: overrides.mascot_cup_color ?? cur.mascotCupColor,
        mascot_show_cap: overrides.mascot_show_cap ?? cur.mascotShowCap,
        mascot_show_cup: overrides.mascot_show_cup ?? cur.mascotShowCup,
        mascot_scale: overrides.mascot_scale ?? cur.mascotScale,
        overlay_enabled: overrides.overlay_enabled ?? cur.overlayEnabled,
      };
      if (nextKey) {
        payload.vision_api_key = nextKey;
        payload.openrouter_api_key = nextKey;
      }

      setSaving(true);
      try {
        await onSaveSettings(payload);
        if (refreshModels && nextKey) {
          void fetchLiveModels(cleanBase, nextKey);
        }
        setToast("Auto-saved");
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(null), 1800);
      } finally {
        setSaving(false);
      }
    },
    [onSaveSettings, fetchLiveModels]
  );

  const scheduleAutoSave = useCallback(
    (overrides: Partial<AppSettings> = {}, refreshModels = false) => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveTimerRef.current = setTimeout(() => {
        autoSaveTimerRef.current = null;
        void persistSettings(overrides, refreshModels);
      }, 400);
    },
    [persistSettings]
  );

  const handleSelectPreset = (preset: ProviderPreset) => {
    setPresetId(preset.id);
    setConnResult(null);
    if (preset.id === "custom") {
      const nextCustom =
        !baseUrl ||
        baseUrl.includes("openrouter.ai") ||
        baseUrl.includes("googleapis.com") ||
        baseUrl.includes("api.openai.com")
          ? "http://localhost:11434/v1"
          : baseUrl;
      setBaseUrl(nextCustom);
      void persistSettings({ vision_api_base: nextCustom });
      return;
    }
    setBaseUrl(preset.baseUrl);
    const patch: Partial<AppSettings> = { vision_api_base: preset.baseUrl };
    if (preset.defaultModel) {
      setVisionModel(preset.defaultModel);
      patch.vision_model = preset.defaultModel;
    }
    void persistSettings(patch);
    if (apiKey.trim() || settings.has_api_key) {
      void fetchLiveModels(preset.baseUrl, apiKey.trim() || undefined);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await testConnection(
        baseUrl.trim() || "https://openrouter.ai/api/v1",
        apiKey.trim() || undefined,
        visionModel
      );
      setConnResult(res);
      if (res.ok) {
        void fetchLiveModels(
          baseUrl.trim() || "https://openrouter.ai/api/v1",
          apiKey.trim() || undefined
        );
      }
    } catch (err) {
      setConnResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingConn(false);
    }
  };

  const downloadPct =
    downloadProgress.total > 0
      ? Math.min(
          100,
          Math.round((downloadProgress.done / downloadProgress.total) * 100)
        )
      : 0;

  const resetLook = () => {
    const d = DEFAULT_MASCOT_CUSTOMIZATION;
    setMascotPreset(d.preset);
    setMascotBodyColor(d.bodyColor);
    setMascotTrimColor(d.trimColor);
    setMascotCupColor(d.cupColor);
    setMascotShowCap(true);
    setMascotShowCup(true);
    void persistSettings({
      mascot_preset: d.preset,
      mascot_body_color: d.bodyColor,
      mascot_trim_color: d.trimColor,
      mascot_cup_color: d.cupColor,
      mascot_show_cap: true,
      mascot_show_cup: true,
    });
  };

  const colorField = (label: string, value: string, set: (v: string) => void, key: keyof AppSettings) => (
    <label className="flex items-center gap-2.5 h-10 pl-1.5 pr-3 rounded-full bg-wall cursor-pointer">
      <input
        type="color"
        value={value}
        onChange={(e) => {
          const val = e.target.value;
          setMascotPreset("custom");
          set(val);
          scheduleAutoSave({ mascot_preset: "custom", [key]: val });
        }}
        className="w-7 h-7 rounded-full cursor-pointer bg-transparent border-0 p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
      />
      <span className="text-[12.5px] font-semibold">{label}</span>
    </label>
  );

  const busyUpdate = updateStatus.status === "checking" || updateStatus.status === "downloading";

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-6">
      <div aria-live="polite" className="fixed bottom-5 right-5 z-50">
        {(saving || toast) && (
          <span className="inline-flex items-center gap-2 h-9 px-4 rounded-full bg-ink text-paper text-[12.5px] font-semibold shadow-[0_6px_18px_rgb(var(--shadow)/0.25)]">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            {saving ? "Saving…" : "Saved"}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start max-w-[1100px] mx-auto">
        <div className="flex flex-col gap-4">
          <ShortcutCard settings={settings} onSave={(patch) => void onSaveSettings(patch)} />

          {/* Cloud AI: the paid part. */}
          <Paper className="p-5">
            <SlipTitle
              title="Cloud AI"
              hint="Used only when Mochi has to look at your screen or understand loose phrasing. Everything else runs on this PC for free."
              right={settings.has_api_key ? <Tag tone="free">CONNECTED</Tag> : <Tag tone="warn">NEEDS A KEY</Tag>}
            />

            <div className="mt-3">
              <div className="text-[14px] font-semibold mb-1.5">Provider</div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Provider">
                {PROVIDER_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={presetId === p.id}
                    title={p.hint}
                    onClick={() => handleSelectPreset(p)}
                    className={`h-8 px-3.5 rounded-full text-[12.5px] font-semibold ${presetId === p.id ? "bg-ink text-paper" : "bg-wall hover:brightness-95"}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block mt-4">
              <span className="block text-[14px] font-semibold mb-1.5">API key</span>
              <span className="relative block">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  autoComplete="off"
                  spellCheck={false}
                  onFocus={() => { editingKeyRef.current = true; }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setApiKey(val);
                    if (val.trim()) scheduleAutoSave({ vision_api_key: val.trim(), openrouter_api_key: val.trim() }, true);
                  }}
                  onBlur={() => {
                    editingKeyRef.current = false;
                    const val = apiKey.trim();
                    if (val) void persistSettings({ vision_api_key: val, openrouter_api_key: val }, true);
                  }}
                  placeholder={settings.has_api_key ? settings.masked_key || "Saved" : "Paste your key here"}
                  className={`${inputCls} pr-11 font-till`}
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? "Hide key" : "Show key"}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-ink-soft hover:bg-paper"
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </span>
            </label>

            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <Button tone="gum" size="sm" onClick={() => void handleTestConnection()} disabled={testingConn}>
                {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}
                {testingConn ? "Checking…" : "Check it works"}
              </Button>
              {connResult && (
                <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold min-w-0 ${connResult.ok ? "text-mint-deep" : "text-danger"}`}>
                  {connResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                  <span className="truncate">{connResult.message}</span>
                </span>
              )}
            </div>

            <div className="mt-5">
              <ModelPicker
                label="Screen model"
                hint="Looks at the screen and clicks for tasks Mochi doesn’t know yet."
                value={visionModel}
                models={availableModels}
                mode="vision"
                loading={loadingModels}
                isLive={liveModels.length > 0}
                onChange={(id) => {
                  setVisionModel(id);
                  setPresetId(detectPreset(baseUrl, id));
                  void persistSettings({ vision_model: id });
                }}
                onRefresh={() => void fetchLiveModels(baseUrl.trim() || "https://openrouter.ai/api/v1", apiKey.trim() || undefined)}
              />
            </div>

            <div className="mt-4">
              <Row title="Understand loose phrasing" hint="“make it louder” → volume up. A tiny cloud call when a phrase isn’t on the Menu.">
                <Switch checked={useJev} label="Understand loose phrasing" onChange={(v) => { setUseJev(v); void persistSettings({ use_jev: v }); }} />
              </Row>
              <Row title="Most steps per task" hint="Mochi gives up after this many screen looks. Fewer steps cost less.">
                <span className="flex items-center gap-3">
                  <input
                    type="range"
                    min={3}
                    max={20}
                    value={maxSteps}
                    aria-label="Most steps per task"
                    onChange={(e) => { const v = Number(e.target.value); setMaxSteps(v); scheduleAutoSave({ max_vision_steps: v }); }}
                    className="w-28 accent-[var(--gum-deep)] cursor-pointer"
                  />
                  <span className="w-6 text-right font-till font-bold tabular">{maxSteps}</span>
                </span>
              </Row>
            </div>

            <details className="mt-2 group">
              <summary className="cursor-pointer text-[12.5px] font-semibold text-ink-soft py-1 select-none">Server address (for custom or local AI)</summary>
              <input
                type="text"
                value={baseUrl}
                aria-label="Server address"
                spellCheck={false}
                onChange={(e) => {
                  const next = e.target.value;
                  setBaseUrl(next);
                  setPresetId(detectPreset(next, visionModel));
                  scheduleAutoSave({ vision_api_base: next });
                }}
                onBlur={() => void persistSettings({ vision_api_base: baseUrl })}
                className={`${inputCls} font-till mt-2`}
              />
            </details>
          </Paper>

          {/* Hearing */}
          <Paper className="p-5">
            <SlipTitle
              title="Hearing"
              hint="How Mochi turns your voice into text."
              right={settings.has_local_model ? <Tag tone="free">ON THIS PC</Tag> : <Tag tone="plain">NOT DOWNLOADED</Tag>}
            />
            <div className="mt-3">
              <Segmented<"parakeet" | "cloud">
                label="Speech engine"
                value={sttEngine}
                onChange={(mode) => { setSttEngine(mode); void persistSettings({ stt_engine: mode }); }}
                options={[["parakeet", "On this PC · free"], ["cloud", "Cloud · paid"]]}
              />
              <p className="text-[12.5px] text-ink-soft mt-2">
                {sttEngine === "parakeet"
                  ? "Fast and private. If the PC model is missing, the cloud model below is used instead."
                  : "Sends each phrase to the cloud model below. A little more accurate, costs a little."}
              </p>
            </div>

            <div className="mt-4">
              <ModelPicker
                label={sttEngine === "cloud" ? "Cloud speech model" : "Backup speech model"}
                value={sttCloudModel}
                models={availableModels}
                mode="audio"
                loading={loadingModels}
                isLive={liveModels.length > 0}
                onChange={(id) => { setSttCloudModel(id); void persistSettings({ stt_cloud_model: id }); }}
                onRefresh={() => void fetchLiveModels(baseUrl.trim() || "https://openrouter.ai/api/v1", apiKey.trim() || undefined)}
              />
            </div>

            <div className="mt-4">
              {downloadProgress.active ? (
                <div>
                  <div className="flex justify-between text-[12.5px] mb-1.5">
                    <span className="text-ink-soft truncate">{downloadProgress.stage || "Downloading…"}</span>
                    <span className="font-till font-bold tabular">{downloadPct}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-wall overflow-hidden" role="progressbar" aria-valuenow={downloadPct} aria-valuemin={0} aria-valuemax={100} aria-label="Download progress">
                    <div className="h-full bg-mint-deep transition-[width] duration-300" style={{ width: `${downloadPct}%` }} />
                  </div>
                  <Button tone="danger" size="sm" className="mt-2" onClick={onCancelDownload}>Cancel download</Button>
                </div>
              ) : (
                <Button tone={settings.has_local_model ? "ghost" : "ink"} size="sm" onClick={onDownloadModel}>
                  <Download className="w-3.5 h-3.5" />
                  {settings.has_local_model ? "Download the PC model again (600 MB)" : "Download the PC model (600 MB)"}
                </Button>
              )}
            </div>
          </Paper>
        </div>

        <div className="flex flex-col gap-4">
          {/* Mochi's look */}
          <Paper className="p-5">
            <SlipTitle
              title="Mochi’s look"
              hint="Changes here show up on the counter and on the floating Mochi."
              right={
                <Button tone="ghost" size="sm" onClick={resetLook}>
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </Button>
              }
            />
            <div className="h-56 rounded-2xl bg-counter mt-3 relative overflow-hidden">
              <RobotMascot3D
                state="ready"
                compact
                audioLevel={0}
                theme={settings.theme}
                customization={{
                  preset: mascotPreset,
                  bodyColor: mascotBodyColor,
                  trimColor: mascotTrimColor,
                  cupColor: mascotCupColor,
                  showCap: mascotShowCap,
                  showCup: mascotShowCup,
                }}
              />
            </div>
            <div className="flex flex-wrap gap-1.5 mt-4" role="radiogroup" aria-label="Colors">
              {MASCOT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={mascotPreset === p.id}
                  onClick={() => {
                    setMascotPreset(p.id);
                    setMascotBodyColor(p.bodyColor);
                    setMascotTrimColor(p.trimColor);
                    setMascotCupColor(p.cupColor);
                    void persistSettings({ mascot_preset: p.id, mascot_body_color: p.bodyColor, mascot_trim_color: p.trimColor, mascot_cup_color: p.cupColor });
                  }}
                  className={`flex items-center gap-2 h-9 pl-1.5 pr-3.5 rounded-full text-[12.5px] font-semibold ${mascotPreset === p.id ? "bg-ink text-paper" : "bg-wall hover:brightness-95"}`}
                >
                  <span className="flex -space-x-1.5" aria-hidden>
                    <span className="w-6 h-6 rounded-full ring-2 ring-paper" style={{ background: p.bodyColor }} />
                    <span className="w-6 h-6 rounded-full ring-2 ring-paper" style={{ background: p.trimColor }} />
                  </span>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              {colorField("Body", mascotBodyColor, setMascotBodyColor, "mascot_body_color")}
              {colorField("Cap & trim", mascotTrimColor, setMascotTrimColor, "mascot_trim_color")}
              {colorField("Cup", mascotCupColor, setMascotCupColor, "mascot_cup_color")}
            </div>
            <div className="mt-3">
              <Row title="Cap">
                <Switch checked={mascotShowCap} label="Show the cap" onChange={(v) => { setMascotShowCap(v); void persistSettings({ mascot_show_cap: v }); }} />
              </Row>
              <Row title="Drink cup">
                <Switch checked={mascotShowCup} label="Show the drink cup" onChange={(v) => { setMascotShowCup(v); void persistSettings({ mascot_show_cup: v }); }} />
              </Row>
            </div>
          </Paper>

          {/* Window */}
          <Paper className="p-5">
            <SlipTitle title="Window" />
            <Row title="Floating Mochi" hint="A small Mochi that stays on top of other apps. Drag it anywhere.">
              <Switch checked={overlayEnabled} label="Floating Mochi" onChange={(v) => { setOverlayEnabled(v); void persistSettings({ overlay_enabled: v }); }} />
            </Row>
            {overlayEnabled && (
              <Row title="Floating Mochi size">
                <Segmented<"mini" | "compact" | "standard">
                  label="Floating Mochi size"
                  value={mascotScale}
                  onChange={(sz) => { setMascotScale(sz); void persistSettings({ mascot_scale: sz }); }}
                  options={[["mini", "Small"], ["compact", "Medium"], ["standard", "Large"]]}
                />
              </Row>
            )}
            <Row title="Keep this window on top" hint="Stays above other windows while you work.">
              <Switch checked={alwaysOnTop} label="Keep this window on top" onChange={(v) => { setAlwaysOnTop(v); void persistSettings({ always_on_top: v }); }} />
            </Row>
          </Paper>

          {/* Updates */}
          <Paper className="p-5">
            <SlipTitle title="Updates" hint={<>You have version <span className="font-till font-bold">{settings.app_version || "2.5.1"}</span>.</>} />
            <div className="flex items-center gap-3 mt-3 flex-wrap">
              {updateStatus.status === "available" || updateStatus.status === "downloading" ? (
                <Button tone="ink" onClick={onInstallUpdate} disabled={updateStatus.status === "downloading"}>
                  {updateStatus.status === "downloading" ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  {updateStatus.status === "downloading" ? "Installing…" : `Install ${updateStatus.version ?? "update"}`}
                </Button>
              ) : (
                <Button tone="ghost" className="bg-wall" onClick={onCheckUpdate} disabled={busyUpdate}>
                  <RefreshCw className={`w-4 h-4 ${updateStatus.status === "checking" ? "animate-spin" : ""}`} />
                  {updateStatus.status === "checking" ? "Checking…" : "Check for updates"}
                </Button>
              )}
              {updateStatus.status === "up_to_date" && <span className="text-[12.5px] font-semibold text-mint-deep">You’re up to date.</span>}
            </div>
            {updateStatus.status === "error" && updateStatus.error && (
              <p className="text-[12.5px] text-danger mt-2">{updateStatus.error}</p>
            )}
          </Paper>
        </div>
      </div>
    </div>
  );
};
