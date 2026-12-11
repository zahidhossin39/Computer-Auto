import React, { useState } from "react";
import { X } from "lucide-react";
import type { CommandLine, QueueState } from "../../types";
import { Button, Card, PageTitle, Tag, dollars, duration, money } from "./kit";

interface Props {
  statusText: string;
  listening: boolean;
  lines: CommandLine[];
  today: number;
  queue: QueueState;
  onRun: (text: string) => void;
  onRemoveQueued: (id: string) => void;
  onClearQueue: () => void;
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

const TRY = ["open new tab", "make it louder", "open notepad"];

function Line({ line, first }: { line: CommandLine; first: boolean }) {
  const skipped = line.kind === "ignored";
  const failed = line.kind === "failed";
  const said =
    line.kind === "learned" ? "Worked it out and learned it. Next time it’s instant." :
    failed && line.error ? line.error : line.did;
  return (
    <li className={`flex items-center gap-3 px-4 py-2.5 border-t border-line first:border-t-0 ${first ? "line-in" : ""}`}
      style={line.kind === "learned" ? { background: "color-mix(in srgb, var(--lilac) 45%, transparent)" } : undefined}>
      <span className="w-[60px] shrink-0 whitespace-nowrap text-[12px] tabular text-ink-soft">{line.at}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[14px] font-bold truncate ${skipped ? "text-ink-soft" : ""}`}>“{line.heard}”</span>
        <span className="block text-[12.5px] text-ink-soft truncate" title={said}>
          {said}{!skipped && line.ms ? ` · ${duration(line.ms)}` : ""}
        </span>
      </span>
      {line.kind === "learned" && <Tag tone="learned">✦ LEARNED</Tag>}
      {line.kind === "shortcut" && <Tag tone="short">SHORTCUT</Tag>}
      {skipped && <Tag tone="skip">SKIPPED</Tag>}
      {failed && <Tag tone="warn">DIDN’T WORK</Tag>}
      <span className="w-16 text-right text-[12.5px] font-bold tabular shrink-0">
        {skipped || failed ? "" : line.cost ? money(line.cost) : <Tag tone="free">FREE</Tag>}
      </span>
    </li>
  );
}

export function HomeView(p: Props) {
  const [text, setText] = useState("");
  const done = p.lines.filter((l) => l.kind !== "ignored");
  const free = done.filter((l) => l.kind !== "failed" && l.cost === 0).length;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    p.onRun(t);
    setText("");
  };

  return (
    <div className="flex flex-col h-full">
      <PageTitle
        title={`${greeting()}.`}
        sub={<span aria-live="polite">{p.listening ? p.statusText || "Mochi is listening. Just talk." : "Turn listening on in the sidebar, or type below."}</span>}
      />

      <div className="grid grid-cols-3 gap-3 mb-4">
        {([
          ["Commands this session", String(done.length)],
          ["Ran for free", done.length ? `${Math.round((free / done.length) * 100)}%` : "—"],
          ["Spent today", dollars(p.today)],
        ] as const).map(([k, v]) => (
          <Card key={k} className="px-4 py-3">
            <div className="text-[12px] font-bold text-ink-soft">{k}</div>
            <div className="font-display text-[22px] mt-0.5 tabular font-semibold">{v}</div>
          </Card>
        ))}
      </div>

      <Card className="flex-1 min-h-[180px] overflow-y-auto">
        {p.lines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <p className="font-display text-[19px] font-medium">Nothing yet this session.</p>
            <p className="text-[13px] text-ink-soft mt-1">Try one of these:</p>
            <div className="flex flex-wrap gap-2 justify-center mt-3">
              {TRY.map((s) => (
                <button key={s} type="button" onClick={() => p.onRun(s)} className="h-8 px-3 rounded-full text-[13px] font-bold bg-canvas hover:bg-side">
                  “{s}”
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ul aria-label="What Mochi did this session">
            {p.lines.map((l, i) => <Line key={l.id} line={l} first={i === 0} />)}
          </ul>
        )}
      </Card>

      {p.queue.pending.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap text-[12.5px] mt-3">
          <span className="font-bold">Up next:</span>
          {p.queue.pending.map((q) => (
            <span key={q.id} className="inline-flex items-center gap-1 h-7 pl-3 pr-1 rounded-full bg-card card-shadow">
              “{q.text}”
              <button type="button" aria-label={`Remove ${q.text}`} onClick={() => p.onRemoveQueued(q.id)} className="w-5 h-5 rounded-full hover:bg-side flex items-center justify-center">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <Button tone="ghost" size="sm" onClick={p.onClearQueue}>Clear</Button>
        </div>
      )}

      <form onSubmit={submit} className="mt-3 flex items-center gap-2 h-12 pl-4 pr-1.5 rounded-full bg-card ring-[1.5px] ring-inset ring-line focus-within:ring-ink-soft shrink-0">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a command for Mochi…"
          aria-label="Type a command"
          className="flex-1 min-w-0 bg-transparent outline-none text-[14px] placeholder:text-ink-soft"
        />
        <Button tone="ink" size="sm" type="submit" disabled={!text.trim()} className="h-9">Do it</Button>
      </form>
    </div>
  );
}
