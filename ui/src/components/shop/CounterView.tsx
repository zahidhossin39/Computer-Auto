import React, { useState } from "react";
import { OctagonX, ShieldAlert, X } from "lucide-react";
import { RobotMascot3D } from "../RobotMascot3D";
import type { MascotCustomization } from "../mascotRig";
import type { CommandLine, MascotState, QueueState } from "../../types";
import { shortcutPhrase } from "../../lib/keys";
import { Button, Kbd, Tag, TearEdge, duration, tillAmount } from "./kit";

interface Props {
  state: MascotState;
  statusText: string;
  audioLevel: number;
  listening: boolean;
  theme: "dark" | "light";
  customization: Partial<MascotCustomization>;
  lines: CommandLine[];
  sessionCost: number;
  queue: QueueState;
  shortcutLabel: string;
  shortcutTaps: number;
  onToggle: () => void;
  onPanic: () => void;
  onRun: (text: string) => void;
  onConfirmGuardrail: (approved: boolean) => void;
  onRemoveQueued: (id: string) => void;
  onClearQueue: () => void;
  onOpenShortcuts: () => void;
}

function keyCaption(listening: boolean, state: MascotState): string {
  if (!listening) return "Tap to listen";
  if (state === "processing" || state === "executing") return "Doing it…";
  if (state === "guardrail") return "Waiting for you";
  return "Listening";
}

function ReceiptLine({ line, newest }: { line: CommandLine; newest: boolean }) {
  const skipped = line.kind === "ignored";
  return (
    <li
      className={`relative py-2.5 border-t border-dashed border-line font-till transition-opacity duration-500 ${newest ? "receipt-print" : "opacity-60"}`}
    >
      <div className="flex items-baseline gap-2 text-[13px]">
        <span className="opacity-60 tabular shrink-0">{line.at}</span>
        <span className="font-bold truncate">“{line.heard}”</span>
        <span className="ml-auto tabular font-bold shrink-0">{skipped ? "—" : tillAmount(line.cost)}</span>
      </div>
      <div className="flex items-center gap-2 mt-1 text-[12px] text-ink-soft">
        <span className="truncate">{line.kind === "failed" && line.error ? line.error : line.did}</span>
        {!skipped && <span className="tabular shrink-0">· {duration(line.ms)}</span>}
        <span className="ml-auto flex gap-1 shrink-0 font-body">
          {skipped && <Tag tone="skip">SKIPPED</Tag>}
          {line.kind === "failed" && <Tag tone="warn">DIDN’T WORK</Tag>}
          {!skipped && line.kind !== "failed" && line.cost === 0 && <Tag tone="free">FREE</Tag>}
          {line.kind === "shortcut" && <Tag tone="new">SHORTCUT</Tag>}
        </span>
      </div>
      {line.kind === "learned" && (
        <span
          className="absolute right-16 top-1.5 px-2 py-0.5 text-[11px] font-body font-bold rounded-[4px] -rotate-[8deg] border-2 border-gum text-gum-deep tracking-[0.06em]"
          title="Learned: next time this runs instantly, for free"
        >
          LEARNED
        </span>
      )}
    </li>
  );
}

export function CounterView(p: Props) {
  const [text, setText] = useState("");
  const working = p.state === "processing" || p.state === "executing";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    p.onRun(t);
    setText("");
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[minmax(250px,0.9fr)_1.1fr] gap-4 px-4 pb-4 overflow-y-auto md:overflow-hidden">
      {/* Mochi behind the counter, one big till key */}
      <section className="relative flex flex-col items-center justify-end rounded-2xl overflow-hidden bg-counter min-h-[400px]">
        <div className="absolute top-0 inset-x-0 flex" aria-hidden>
          {Array.from({ length: 9 }).map((_, i) => (
            <span key={i} className={`h-5 flex-1 rounded-b-full ${i % 2 ? "bg-paper" : "bg-gum"}`} />
          ))}
        </div>
        <div className="flex-1 w-full min-h-[190px] mt-8 -mb-4 relative z-0">
          <RobotMascot3D
            state={p.state}
            audioLevel={p.audioLevel}
            theme={p.theme}
            compact
            customization={p.customization}
            onClick={p.onToggle}
          />
        </div>
        <div className="w-full rounded-t-2xl bg-mint px-5 pt-5 pb-4 flex flex-col items-center gap-3 relative z-10">
          <button
            type="button"
            onClick={p.onToggle}
            aria-pressed={p.listening}
            aria-label={p.listening ? "Turn listening off" : "Turn listening on"}
            className="w-32 h-32 rounded-full flex flex-col items-center justify-center text-[#3a2e6b] transition-[transform,box-shadow,background-color] duration-200 active:translate-y-1"
            style={{
              background: p.listening ? "var(--gum)" : "var(--butter)",
              boxShadow: p.listening
                ? "0 2px 0 var(--mint-deep), 0 6px 14px rgb(var(--shadow) / 0.2)"
                : "0 8px 0 var(--butter-deep), 0 14px 22px rgb(var(--shadow) / 0.24)",
              transform: p.listening ? "translateY(6px)" : undefined,
            }}
          >
            <span className="font-display text-[34px] leading-none">{p.listening ? "ON" : "OFF"}</span>
            <span className="text-[11.5px] mt-1.5 font-semibold">{keyCaption(p.listening, p.state)}</span>
          </button>
          <button type="button" onClick={p.onOpenShortcuts} className="text-[12.5px] text-[#21463a] hover:underline underline-offset-2">
            or {shortcutPhrase(p.shortcutLabel, p.shortcutTaps).toLowerCase()} <Kbd>change</Kbd>
          </button>
          <div className="w-full flex items-center gap-2">
            <p className="flex-1 min-w-0 text-[12px] text-[#21463a] truncate" title={p.statusText} aria-live="polite">
              {p.statusText}
            </p>
            <button
              type="button"
              onClick={p.onPanic}
              title="Stop the current task and turn listening off (Esc)"
              className="flex items-center gap-1 h-7 px-2.5 rounded-full text-[12px] font-semibold text-[#9b1c3c] hover:bg-[#ffe3ea] shrink-0"
            >
              <OctagonX className="w-3.5 h-3.5" /> Stop · Esc
            </button>
          </div>
        </div>
      </section>

      {/* The receipt */}
      <section className="min-h-0 flex flex-col gap-3">
        {p.state === "guardrail" && (
          <div role="alert" className="rounded-2xl bg-butter text-[#3a2e6b] p-3.5 flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-bold">Mochi needs your OK</div>
              <div className="text-[12.5px] truncate" title={p.statusText}>{p.statusText}</div>
            </div>
            <Button tone="ink" size="sm" onClick={() => p.onConfirmGuardrail(true)}>Yes, do it</Button>
            <Button tone="ghost" size="sm" className="!text-[#3a2e6b] hover:!bg-[#ffe9a8]" onClick={() => p.onConfirmGuardrail(false)}>Cancel</Button>
          </div>
        )}
        <div className="flex-1 min-h-[260px] flex flex-col drop-shadow-[0_6px_10px_rgb(var(--shadow)/0.12)]">
          <TearEdge top />
          <div className="flex-1 min-h-0 overflow-y-auto px-4 bg-paper">
            <div className="text-center py-2 font-till">
              <div className="font-bold tracking-[0.2em] text-[13px]">COMPUTER-AUTO</div>
              <div className="text-[11px] text-ink-soft">today’s receipt · Mochi at your service</div>
            </div>
            {p.lines.length === 0 ? (
              <p className="py-10 text-center text-[13px] font-till text-ink-soft">
                Nothing yet. Turn listening on and say “open new tab”.
              </p>
            ) : (
              <ul aria-label="Commands this session">
                {p.lines.map((l, i) => <ReceiptLine key={l.id} line={l} newest={i === 0} />)}
              </ul>
            )}
          </div>
          <div className="px-4 py-2.5 flex items-baseline bg-paper border-t-2 border-ink font-till">
            <span className="font-bold text-[13px]">SESSION TOTAL</span>
            {working && <span className="ml-3 text-[11.5px] text-ink-soft">ringing up…</span>}
            <span className="ml-auto font-bold tabular text-[15px]">${p.sessionCost.toFixed(4)}</span>
          </div>
          <TearEdge />
        </div>

        {(p.queue.pending.length > 0) && (
          <div className="flex items-center gap-2 flex-wrap text-[12.5px]">
            <span className="font-semibold">Up next:</span>
            {p.queue.pending.map((q) => (
              <span key={q.id} className="inline-flex items-center gap-1 h-7 pl-3 pr-1 rounded-full bg-paper">
                “{q.text}”
                <button type="button" aria-label={`Remove ${q.text}`} onClick={() => p.onRemoveQueued(q.id)} className="w-5 h-5 rounded-full hover:bg-wall flex items-center justify-center">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <Button tone="ghost" size="sm" onClick={p.onClearQueue}>Clear</Button>
          </div>
        )}

        <form onSubmit={submit} className="flex items-center gap-2 rounded-full pl-4 pr-1.5 py-1.5 bg-paper border-[1.5px] border-line focus-within:border-ink">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Or type a command…"
            aria-label="Type a command"
            className="flex-1 min-w-0 bg-transparent text-[14px] focus:outline-none placeholder:text-ink-soft"
          />
          <Button tone="ink" size="sm" type="submit" disabled={!text.trim()}>Ring it up</Button>
        </form>
      </section>
    </div>
  );
}
