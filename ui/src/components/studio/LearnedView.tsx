import { useState } from "react";
import { Check, ChevronRight, Copy, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { LearnedCommand, LearnedCommandStep } from "../../types";
import { Button, Card, PageTitle, Switch } from "./kit";

interface Props {
  commands: LearnedCommand[];
  mcpConfig: string;
  onApprove: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onDelete: (id: string) => void;
  onRefresh: () => void;
}

const DEFAULT_MCP_CONFIG = JSON.stringify(
  { mcpServers: { "computer-auto": { command: "python", args: ["-m", "src.mcp_server"], cwd: "D:\\Vibe-coding\\Computer-Auto" } } },
  null,
  2
);

function keysText(keys: string[]): string {
  return keys.map((k) => (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))).join("+");
}

/** One step in plain words. */
function stepText(s: LearnedCommandStep): string {
  const t = s.target || s.command || s.text || "";
  switch (s.type) {
    case "click_element": return `Click “${t}”`;
    case "type_text": case "type_in_window": return `Type “${t}”`;
    case "hotkey": return `Press ${keysText(s.keys ?? [])}`;
    case "open_app": case "launch_app": return `Open ${t}`;
    case "open_url": return `Open ${t.replace(/^https?:\/\/(www\.)?/, "")}`;
    case "search_in_browser": return `Search “${t}”`;
    case "focus_window": return `Switch to ${t}`;
    case "wait": return "Wait a moment";
    case "say": return `Say “${t}”`;
    default: return `${s.type.replace(/_/g, " ")}${t ? ` ${t}` : ""}`;
  }
}

function phraseOf(cmd: LearnedCommand): string {
  return cmd.triggers?.[0] || cmd.name.replace(/^auto_/, "").replace(/_/g, " ");
}

function since(iso?: string): string {
  return iso ? ` · since ${new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" })}` : "";
}

function Trick({ cmd, onToggle, onDelete }: { cmd: LearnedCommand; onToggle: Props["onToggle"]; onDelete: Props["onDelete"] }) {
  const [confirm, setConfirm] = useState(false);
  const phrase = phraseOf(cmd);
  return (
    <Card as="li" className={`p-4 flex flex-col transition-opacity ${cmd.enabled ? "" : "opacity-70"}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-display text-[17px] leading-snug font-semibold break-words">“{phrase}”</div>
          <div className="text-[12px] text-ink-soft mt-0.5">
            {cmd.name.startsWith("auto_") ? "Learned by doing" : "Taught by you or another AI"}
            {cmd.triggers.length > 1 ? ` · also “${cmd.triggers[1]}”` : ""}
          </div>
        </div>
        <Switch checked={cmd.enabled} onChange={(v) => onToggle(cmd.id, v)} label={`Use “${phrase}”`} />
      </div>
      <ol className="mt-3 space-y-1.5 flex-1">
        {cmd.steps.map((s, i) => (
          <li key={i} className="flex items-center gap-2 text-[13px] min-w-0">
            <span className="w-5 h-5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 bg-lilac text-lilac-ink">{i + 1}</span>
            <span className="truncate" title={stepText(s)}>{stepText(s)}</span>
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2 mt-3 pt-3 text-[12px] text-ink-soft border-t border-dashed border-line">
        <span className="flex-1">Used {cmd.uses ?? 0}×{since(cmd.created_at)}</span>
        {confirm ? (
          <>
            <button type="button" onClick={() => onDelete(cmd.id)} className="font-extrabold text-danger">Delete</button>
            <button type="button" onClick={() => setConfirm(false)} className="font-bold text-ink">Keep</button>
          </>
        ) : (
          <button type="button" aria-label={`Delete “${phrase}”`} title="Delete" onClick={() => setConfirm(true)} className="w-7 h-7 -mr-1 rounded-full flex items-center justify-center hover:text-danger hover:bg-side">
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </Card>
  );
}

export function LearnedView({ commands, mcpConfig, onApprove, onToggle, onDelete, onRefresh }: Props) {
  const [copied, setCopied] = useState(false);
  const list = Array.isArray(commands) ? commands : [];
  // Only explicit proposals wait for an OK; a trick the user switched off stays in its list.
  const isSuggestion = (c: LearnedCommand) => !c.enabled && c.suggested === true;
  const suggested = list.filter(isSuggestion);
  const known = list.filter((c) => !isSuggestion(c));
  const totalUses = known.reduce((a, c) => a + (c.uses ?? 0), 0);
  const config = (mcpConfig || "").trim() || DEFAULT_MCP_CONFIG;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(config);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the text stays selectable */
    }
  };

  return (
    <div>
      <PageTitle
        title="Learned"
        sub={
          known.length
            ? `${known.length} ${known.length === 1 ? "trick" : "tricks"} Mochi picked up, used ${totalUses} ${totalUses === 1 ? "time" : "times"} instead of the cloud. Each one runs instantly, for free.`
            : "When Mochi works out a new task on screen, it remembers how. Next time it runs instantly, for free."
        }
        right={<Button tone="ghost" size="sm" onClick={onRefresh} title="Reload and look for new suggestions"><RefreshCw className="w-3.5 h-3.5" /> Check again</Button>}
      />

      {suggested.map((cmd) => (
        <Card key={cmd.id} className="px-4 py-3 mb-3 flex items-center gap-3 !bg-butter">
          <Sparkles className="w-5 h-5 shrink-0 text-butter-ink" aria-hidden />
          <div className="min-w-0 flex-1 text-[13.5px]">
            <b>You’ve asked for “{phraseOf(cmd)}” a few times.</b> Keep it as a shortcut?
            <div className="text-[12.5px] text-ink-soft truncate" title={cmd.steps.map(stepText).join(" → ")}>
              It will {cmd.steps.map(stepText).join(" → ").replace(/^\w/, (m) => m.toLowerCase())}
            </div>
          </div>
          <Button tone="ink" size="sm" onClick={() => onApprove(cmd.id)}><Check className="w-3.5 h-3.5" /> Keep it</Button>
          <Button tone="ghost" size="sm" onClick={() => onDelete(cmd.id)}>No thanks</Button>
        </Card>
      ))}

      {known.length === 0 ? (
        <Card className="px-6 py-10 text-center">
          <p className="font-display text-[19px] font-medium">No tricks yet.</p>
          <p className="text-[13px] text-ink-soft mt-1">Ask for something that isn’t on the Menu, like “click on custom feed”. Mochi works it out once and keeps it here.</p>
        </Card>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {known.map((c) => <Trick key={c.id} cmd={c} onToggle={onToggle} onDelete={onDelete} />)}
        </ul>
      )}

      <details className="mt-3 rounded-2xl bg-side group">
        <summary className="cursor-pointer list-none px-4 py-3 text-[13.5px] font-extrabold flex items-center gap-2">
          <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" aria-hidden /> Teach Mochi from another AI (Claude, Cursor…)
        </summary>
        <div className="px-4 pb-4">
          <ol className="text-[13px] space-y-1 list-decimal pl-5">
            <li>Copy this setup.</li>
            <li>Paste it into your AI app’s MCP settings.</li>
            <li>Ask it: “look at Computer-Auto’s history and make shortcuts”.</li>
          </ol>
          <pre className="mt-2 p-3 rounded-xl bg-card text-[11.5px] leading-relaxed font-mono overflow-x-auto select-all">{config}</pre>
          <div className="flex items-center gap-3 mt-2">
            <Button tone="ink" size="sm" onClick={() => void copy()}>
              {copied ? <><Check className="w-3.5 h-3.5" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy setup</>}
            </Button>
            <span className="text-[12px] text-ink-soft">Every taught step is checked: no shell commands, no installers, nothing that deletes files.</span>
          </div>
        </div>
      </details>
    </div>
  );
}
