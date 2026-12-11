import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FloatingOverlay } from "./components/FloatingOverlay";
import { extractMascotCustomization } from "./components/mascotRig";
import { Sidebar, WindowButtons, type WindowControls } from "./components/studio/Sidebar";
import { HomeView } from "./components/studio/HomeView";
import { MenuView } from "./components/studio/MenuView";
import { LearnedView } from "./components/studio/LearnedView";
import { CostsView } from "./components/studio/CostsView";
import { SettingsView } from "./components/studio/SettingsView";
import { Button } from "./components/studio/kit";
import {
  approveLearned,
  cancelDownload,
  checkUpdate,
  clearQueue,
  closeWin,
  confirmGuardrail,
  deleteLearned,
  downloadModel,
  getInitialState,
  getMcpConfig,
  installUpdate,
  listLearned,
  minimizeWin,
  removeQueued,
  runCommand,
  saveSettings,
  setAlwaysOnTop,
  setCompactMode,
  subscribeBridgeEvents,
  toggleLearned,
  toggleMic,
  triggerPanic,
} from "./lib/bridge";
import type {
  AppSettings,
  BridgeEvent,
  CommandLine,
  CostSummary,
  DownloadProgress,
  IntentCommand,
  LearnedCommand,
  MascotState,
  NavTab,
  QueueState,
  UpdateStatus,
} from "./types";

function clock(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function errorText(err: unknown, fallback: string): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return fallback;
}

export function App() {
  const isOverlayView =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "overlay";
  if (isOverlayView) {
    return <FloatingOverlay />;
  }

  const [tab, setTab] = useState<NavTab>("home");
  const [mascotState, setMascotState] = useState<MascotState>("ready");
  const [statusText, setStatusText] = useState("Mochi is ready.");
  const [audioLevel, setAudioLevel] = useState(0);
  const [listening, setListening] = useState(false);
  const [compact, setCompact] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("light");

  const [lines, setLines] = useState<CommandLine[]>([]);
  const [costs, setCosts] = useState<CostSummary | null>(null);
  const [intents, setIntents] = useState<IntentCommand[]>([]);
  const [queue, setQueue] = useState<QueueState>({ pending: [], running: null });
  const [learned, setLearned] = useState<LearnedCommand[]>([]);
  const [mcpConfig, setMcpConfig] = useState("");
  const [settings, setSettings] = useState<AppSettings>({
    vision_model: "google/gemini-2.5-flash",
    stt_cloud_model: "google/gemini-2.5-flash",
    theme: "light",
    max_vision_steps: 8,
    use_jev: true,
    mascot_preset: "matcha",
    mascot_body_color: "#b5ca4a",
    mascot_trim_color: "#877295",
    mascot_cup_color: "#bed252",
    mascot_show_cap: true,
    mascot_show_cup: true,
    mascot_scale: "compact",
    overlay_enabled: true,
    has_api_key: false,
    has_local_model: false,
    app_version: "2.5.1",
  });
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress>({ active: false, done: 0, total: 0, stage: "" });
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ status: "idle" });
  const [miniInput, setMiniInput] = useState("");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void triggerPanic();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleBridgeEvent = useCallback((ev: BridgeEvent) => {
    switch (ev.event) {
      case "state":
        setMascotState(ev.state || "ready");
        if (typeof ev.text === "string") setStatusText(ev.text);
        if (typeof ev.continuous === "boolean") setListening(ev.continuous);
        break;
      case "audio_level":
        setAudioLevel(typeof ev.level === "number" ? ev.level : 0);
        break;
      case "command": {
        const line: CommandLine = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          at: clock(),
          heard: ev.heard,
          did: ev.did,
          route: ev.route,
          kind: ev.kind,
          ms: ev.ms,
          cost: ev.cost,
          success: ev.success,
          error: ev.error,
        };
        setLines((prev) => [line, ...prev].slice(0, 80));
        break;
      }
      case "costs":
        if (ev.data) setCosts(ev.data);
        break;
      case "settings":
        if (ev.data) {
          setSettings((prev) => ({ ...prev, ...ev.data }));
          if (ev.data.theme === "light" || ev.data.theme === "dark") setTheme(ev.data.theme);
          if (typeof ev.data.always_on_top === "boolean") setPinned(ev.data.always_on_top);
        }
        break;
      case "intents":
        if (Array.isArray(ev.data)) setIntents(ev.data);
        break;
      case "queue":
        setQueue({ pending: Array.isArray(ev.pending) ? ev.pending : [], running: ev.running ?? null });
        break;
      case "learned":
        if (Array.isArray(ev.data)) setLearned(ev.data);
        break;
      case "mcp_config":
        if (typeof ev.data === "string") setMcpConfig(ev.data);
        break;
      case "download_progress": {
        const done = ev.done ?? 0;
        const total = ev.total ?? 0;
        const stage = ev.stage ?? "";
        const finished =
          (total > 0 && done >= total) ||
          stage.toLowerCase().includes("complete") ||
          stage.toLowerCase().includes("cancelled");
        setDownloadProgress({ active: !finished && total > 0, done, total, stage });
        break;
      }
    }
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void (async () => {
      unlisten = await subscribeBridgeEvents(handleBridgeEvent);
      await getInitialState();
      void listLearned();
      void getMcpConfig();
    })();
    return () => unlisten?.();
  }, [handleBridgeEvent]);

  const toggleCompact = async () => {
    const next = !compact;
    setCompact(next);
    await setCompactMode(next);
  };
  const togglePin = async () => {
    const next = !pinned;
    setPinned(next);
    await setAlwaysOnTop(next);
  };
  const toggleTheme = async () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    await saveSettings({ theme: next });
  };
  const run = async (text: string) => {
    if (tab !== "home") setTab("home");
    await runCommand(text);
  };
  const handleCheckUpdate = async () => {
    setUpdateStatus({ status: "checking" });
    try {
      setUpdateStatus(await checkUpdate());
    } catch (err) {
      setUpdateStatus({ status: "error", error: errorText(err, "Couldn't check for updates") });
    }
  };
  const handleInstallUpdate = async () => {
    setUpdateStatus((prev) => ({ ...prev, status: "downloading", error: undefined }));
    try {
      await installUpdate();
    } catch (err) {
      setUpdateStatus((prev) => ({ ...prev, status: "error", error: errorText(err, "Couldn't install the update") }));
    }
  };
  const saveAndApply = async (next: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...next }));
    await saveSettings(next);
    if (typeof next.always_on_top === "boolean") {
      setPinned(next.always_on_top);
      await setAlwaysOnTop(next.always_on_top);
    }
  };

  // Memoized so the 3D Mochi only re-applies colors when they really change.
  const customization = useMemo(
    () => extractMascotCustomization(settings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.mascot_preset, settings.mascot_body_color, settings.mascot_trim_color, settings.mascot_cup_color, settings.mascot_show_cap, settings.mascot_show_cup]
  );
  const onToggle = useCallback(() => void toggleMic(), []);
  const suggestions = learned.filter((c) => !c.enabled && c.suggested === true).length;

  const win: WindowControls = {
    compact,
    onToggleCompact: () => void toggleCompact(),
    pinned,
    onTogglePin: () => void togglePin(),
    theme,
    onToggleTheme: () => void toggleTheme(),
    onMinimize: () => void minimizeWin(),
    onClose: () => void closeWin(),
  };

  return (
    <div className="studio h-screen w-screen flex overflow-hidden select-none">
      <Sidebar
        tab={tab}
        onTab={setTab}
        window={win}
        state={mascotState}
        statusText={statusText}
        audioLevel={audioLevel}
        listening={listening}
        customization={customization}
        shortcutLabel={settings.hotkey_label || "Left Ctrl"}
        shortcutTaps={settings.hotkey_taps ?? 2}
        today={costs?.today ?? 0}
        allTime={costs?.all_time ?? 0}
        learnedBadge={suggestions}
        onToggle={onToggle}
        onPanic={() => void triggerPanic()}
        onConfirmGuardrail={(ok) => void confirmGuardrail(ok)}
      >
        <p className="text-[12.5px] text-center text-ink-soft truncate -mt-1" title={statusText} aria-live="polite">{statusText}</p>
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            const t = miniInput.trim();
            if (!t) return;
            setMiniInput("");
            void runCommand(t);
          }}
          className="flex items-center gap-1.5 h-11 pl-3.5 pr-1 rounded-full bg-card ring-[1.5px] ring-inset ring-line focus-within:ring-ink-soft"
        >
          <input
            value={miniInput}
            onChange={(e) => setMiniInput(e.target.value)}
            placeholder="Type a command…"
            aria-label="Type a command"
            className="flex-1 min-w-0 bg-transparent text-[13.5px] outline-none placeholder:text-ink-soft"
          />
          <Button tone="ink" size="sm" type="submit" disabled={!miniInput.trim()}>Do it</Button>
        </form>
      </Sidebar>

      {!compact && (
        <div className="flex-1 min-w-0 flex flex-col">
          <div data-tauri-drag-region className="h-11 shrink-0 flex items-center justify-end px-3">
            <WindowButtons {...win} />
          </div>
          <main className={`flex-1 min-h-0 px-7 pb-6 ${tab === "home" ? "flex flex-col" : "overflow-y-auto"}`}>
            {tab === "home" && (
              <HomeView
                statusText={statusText}
                listening={listening}
                lines={lines}
                today={costs?.today ?? 0}
                queue={queue}
                onRun={(t) => void run(t)}
                onRemoveQueued={(id) => void removeQueued(id)}
                onClearQueue={() => void clearQueue()}
              />
            )}
            {tab === "menu" && <MenuView intents={intents} onRun={(t) => void run(t)} />}
            {tab === "learned" && (
              <LearnedView
                commands={learned}
                mcpConfig={mcpConfig}
                onApprove={(id) => void approveLearned(id)}
                onToggle={(id, on) => void toggleLearned(id, on)}
                onDelete={(id) => void deleteLearned(id)}
                onRefresh={() => {
                  void listLearned();
                  void getMcpConfig();
                }}
              />
            )}
            {tab === "costs" && <CostsView costs={costs} />}
            {tab === "settings" && (
              <SettingsView
                settings={settings}
                downloadProgress={downloadProgress}
                updateStatus={updateStatus}
                onSaveSettings={saveAndApply}
                onDownloadModel={() => void downloadModel()}
                onCancelDownload={() => void cancelDownload()}
                onCheckUpdate={() => void handleCheckUpdate()}
                onInstallUpdate={() => void handleInstallUpdate()}
              />
            )}
          </main>
        </div>
      )}
    </div>
  );
}

export default App;
