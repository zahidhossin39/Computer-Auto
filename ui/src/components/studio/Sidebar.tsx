// The studio sidebar. Mochi lives here and is built once: switching tabs or going to the
// small window never rebuilds the 3D scene (each rebuild froze the window for ~0.8 s).
import React, { memo } from "react";
import { BookOpen, Home, Maximize2, Mic, Minimize2, Minus, Moon, Pin, PinOff, Settings, ShieldAlert, Sparkles, Sun, Wallet, X } from "lucide-react";
import { RobotMascot3D } from "../RobotMascot3D";
import type { MascotCustomization } from "../mascotRig";
import type { MascotState, NavTab } from "../../types";
import { shortcutPhrase } from "../../lib/keys";
import { Button, dollars } from "./kit";

const TABS: [NavTab, string, React.ReactNode][] = [
  ["home", "Home", <Home key="h" className="w-[17px] h-[17px]" />],
  ["menu", "Menu", <BookOpen key="m" className="w-[17px] h-[17px]" />],
  ["learned", "Learned", <Sparkles key="l" className="w-[17px] h-[17px]" />],
  ["costs", "Costs", <Wallet key="c" className="w-[17px] h-[17px]" />],
  ["settings", "Settings", <Settings key="s" className="w-[17px] h-[17px]" />],
];

/** Only re-renders when its own props change, not on every parent update. */
const Mochi = memo(RobotMascot3D);

function IconBtn({ label, onClick, children, danger = false }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`w-8 h-8 rounded-full flex items-center justify-center text-ink-soft transition-colors ${danger ? "hover:bg-danger hover:text-white" : "hover:bg-side hover:text-ink"}`}
    >
      {children}
    </button>
  );
}

export interface WindowControls {
  compact: boolean;
  onToggleCompact: () => void;
  pinned: boolean;
  onTogglePin: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onMinimize: () => void;
  onClose: () => void;
}

export function WindowButtons(p: WindowControls) {
  return (
    <div className="flex items-center shrink-0">
      <IconBtn label={p.compact ? "Full window" : "Small window"} onClick={p.onToggleCompact}>
        {p.compact ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}
      </IconBtn>
      <IconBtn label={p.pinned ? "Stop keeping on top" : "Keep on top"} onClick={p.onTogglePin}>
        {p.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
      </IconBtn>
      <IconBtn label={p.theme === "dark" ? "Light mode" : "Dark mode"} onClick={p.onToggleTheme}>
        {p.theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </IconBtn>
      <IconBtn label="Minimize" onClick={p.onMinimize}><Minus className="w-4 h-4" /></IconBtn>
      <IconBtn label="Close" onClick={p.onClose} danger><X className="w-4 h-4" /></IconBtn>
    </div>
  );
}

interface Props {
  tab: NavTab;
  onTab: (t: NavTab) => void;
  window: WindowControls;
  state: MascotState;
  statusText: string;
  audioLevel: number;
  listening: boolean;
  customization: Partial<MascotCustomization>;
  shortcutLabel: string;
  shortcutTaps: number;
  today: number;
  allTime: number;
  learnedBadge: number;
  onToggle: () => void;
  onPanic: () => void;
  onConfirmGuardrail: (ok: boolean) => void;
  /** Extra content under Mochi in the small window (the type box). */
  children?: React.ReactNode;
}

function buttonText(listening: boolean, state: MascotState): string {
  if (!listening) return "Start listening";
  if (state === "processing" || state === "executing") return "Working on it…";
  if (state === "guardrail") return "Waiting for you";
  return "Listening";
}

export function Sidebar(p: Props) {
  const compact = p.window.compact;
  const phrase = shortcutPhrase(p.shortcutLabel, p.shortcutTaps);
  return (
    <aside className={`${compact ? "flex-1 min-w-0" : "w-[232px] shrink-0"} flex flex-col p-3 gap-3 bg-side`}>
      <div data-tauri-drag-region className="flex items-center gap-2 pl-2 h-8">
        <span data-tauri-drag-region className="font-display text-[18px] font-bold flex-1 truncate">Computer-Auto</span>
        {compact && <WindowButtons {...p.window} />}
      </div>

      <div className={`rounded-2xl overflow-hidden flex flex-col ${compact ? "flex-1 min-h-0" : ""}`} style={{ background: "linear-gradient(180deg, var(--sage-soft), var(--card))" }}>
        <div className={compact ? "flex-1 min-h-[160px]" : "h-[150px]"}>
          <Mochi state={p.state} audioLevel={p.audioLevel} theme={p.window.theme} compact customization={p.customization} onClick={p.onToggle} />
        </div>
        <div className="px-3 pb-3">
          {p.state === "guardrail" ? (
            <div role="alert" className="rounded-xl bg-butter text-butter-ink p-2.5">
              <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold"><ShieldAlert className="w-4 h-4 shrink-0" /> Mochi needs your OK</div>
              <div className="text-[12px] text-ink mt-0.5 line-clamp-2" title={p.statusText}>{p.statusText}</div>
              <div className="flex gap-1.5 mt-2">
                <Button tone="ink" size="sm" className="flex-1" onClick={() => p.onConfirmGuardrail(true)}>Yes, do it</Button>
                <Button tone="ghost" size="sm" onClick={() => p.onConfirmGuardrail(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={p.onToggle}
              aria-pressed={p.listening}
              className={`w-full h-11 rounded-full flex items-center justify-center gap-2 text-[14px] font-extrabold text-white transition-colors ${p.listening ? "bg-sage" : "bg-[#262138] dark:bg-[#3b3450]"}`}
            >
              <Mic className="w-4 h-4" aria-hidden />
              {buttonText(p.listening, p.state)}
              {p.listening && (
                <span className="flex gap-0.5 items-end h-3.5" aria-hidden>
                  {[0.6, 1, 0.6].map((k, i) => (
                    <span key={i} className="w-1 rounded-full bg-white transition-[height] duration-100" style={{ height: `${30 + Math.min(1, p.audioLevel) * 70 * k}%` }} />
                  ))}
                </span>
              )}
            </button>
          )}
          {p.listening ? (
            <button type="button" onClick={p.onPanic} className="block w-full text-[11.5px] text-center mt-1.5 text-ink-soft hover:text-danger">
              Stop everything · Esc
            </button>
          ) : (
            <button type="button" onClick={() => p.onTab("settings")} className="block w-full text-[11.5px] text-center mt-1.5 text-ink-soft hover:text-ink" title="Change the shortcut">
              or {phrase[0].toLowerCase() + phrase.slice(1)}
            </button>
          )}
        </div>
      </div>

      {compact ? (
        p.children
      ) : (
        <>
          <nav aria-label="Sections" className="flex flex-col gap-0.5">
            {TABS.map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => p.onTab(id)}
                aria-current={p.tab === id ? "page" : undefined}
                className={`h-9 px-3 rounded-xl flex items-center gap-2.5 text-[14px] font-bold transition-colors ${p.tab === id ? "bg-card text-ink shadow-[0_1px_2px_rgb(var(--shadow)/0.12)]" : "text-ink-soft hover:text-ink"}`}
              >
                {icon}
                {label}
                {id === "learned" && p.learnedBadge > 0 && (
                  <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold text-white bg-accent flex items-center justify-center">
                    {p.learnedBadge}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <button type="button" onClick={() => p.onTab("costs")} className="mt-auto rounded-2xl px-3.5 py-3 text-left bg-card hover:brightness-[0.98]">
            <div className="text-[11.5px] font-bold text-ink-soft">Spent today</div>
            <div className="font-display text-[20px] font-semibold tabular">{dollars(p.today)}</div>
            <div className="text-[11.5px] text-ink-soft">{dollars(p.allTime)} all time</div>
          </button>
        </>
      )}
    </aside>
  );
}
