import { useState } from "react";
import { Check, Copy, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { LearnedCommand, LearnedCommandStep } from "../../types";
import { Button, Paper, SlipTitle, Switch, Tag } from "./kit";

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

function Trick({ cmd, onToggle, onDelete }: { cmd: LearnedCommand; onToggle: Props["onToggle"]; onDelete: Props["onDelete"] }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="py-3 border-t border-dashed border-line first:border-t-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold">“{phraseOf(cmd)}”</div>
          {cmd.triggers.length > 1 && (
            <div className="text-[12px] text-ink-soft">also: {cmd.triggers.slice(1, 4).map((t) => `“${t}”`).join(", ")}</div>
          )}
          <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1.5 text-[12.5px] font-till">
            {cmd.steps.map((s, i) => (
              <li key={i} className="flex items-center gap-1.5">
                {i > 0 && <span aria-hidden className="text-ink-soft">→</span>}
                <span className="px-1.5 py-0.5 rounded bg-wall">{stepText(s)}</span>
              </li>
            ))}
          </ol>
          <div className="text-[11.5px] text-ink-soft mt-1.5">
            Used {cmd.uses ?? 0} {cmd.uses === 1 ? "time" : "times"}
            {cmd.created_at ? ` · since ${new Date(cmd.created_at).toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          <Switch checked={cmd.enabled} onChange={(v) => onToggle(cmd.id, v)} label={`Use “${phraseOf(cmd)}”`} />
          {confirm ? (
            <span className="flex items-center gap-1">
              <Button tone="danger" size="sm" onClick={() => onDelete(cmd.id)}>Delete</Button>
              <Button tone="ghost" size="sm" onClick={() => setConfirm(false)}>Keep</Button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} aria-label={`Delete “${phraseOf(cmd)}”`} title="Delete" className="w-8 h-8 rounded-full flex items-center justify-center text-ink-soft hover:text-danger hover:bg-wall">
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

export function LearnedView({ commands, mcpConfig, onApprove, onToggle, onDelete, onRefresh }: Props) {
  const [copied, setCopied] = useState(false);
  const list = Array.isArray(commands) ? commands : [];
  // Only explicit proposals wait for an OK; a trick the user switched off stays in its list.
  const isSuggestion = (c: LearnedCommand) => !c.enabled && c.suggested === true;
  const suggested = list.filter(isSuggestion);
  const learned = list.filter((c) => !isSuggestion(c));
  const byDoing = learned.filter((c) => c.name.startsWith("auto_"));
  const taught = learned.filter((c) => !c.name.startsWith("auto_"));
  const totalUses = learned.reduce((a, c) => a + (c.uses ?? 0), 0);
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
    <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-5">
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 items-start">
        <div className="flex flex-col gap-4">
          <Paper className="p-5">
            <div className="flex items-start gap-4 flex-wrap">
              <div className="flex-1 min-w-[220px]">
                <h1 className="font-display text-[24px] leading-tight">Mochi’s tricks</h1>
                <p className="text-[13px] text-ink-soft mt-1">
                  When Mochi works out a new task on screen, it remembers how. Next time it runs instantly and costs nothing.
                </p>
              </div>
              <Button tone="ghost" size="sm" onClick={onRefresh} title="Reload and look for new suggestions">
                <RefreshCw className="w-3.5 h-3.5" /> Check again
              </Button>
            </div>
            <div className="flex gap-6 mt-4 flex-wrap">
              <div><div className="font-display text-[26px] leading-none tabular">{learned.length}</div><div className="text-[12px] text-ink-soft mt-1">tricks learned</div></div>
              <div><div className="font-display text-[26px] leading-none tabular">{totalUses}</div><div className="text-[12px] text-ink-soft mt-1">times used instead of the cloud</div></div>
              <div><div className="font-display text-[26px] leading-none tabular">{suggested.length}</div><div className="text-[12px] text-ink-soft mt-1">waiting for your OK</div></div>
            </div>
          </Paper>

          {suggested.length > 0 && (
            <Paper className="p-5 ring-2 ring-gum">
              <SlipTitle title="Suggested for you" hint="Things you asked for more than once. Keep one and it becomes an instant shortcut." right={<Sparkles className="w-5 h-5 text-gum-deep" aria-hidden />} />
              <ul>
                {suggested.map((cmd) => (
                  <li key={cmd.id} className="py-3 border-t border-dashed border-line first:border-t-0 flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><span className="text-[14.5px] font-semibold">“{phraseOf(cmd)}”</span><Tag tone="new">NEW</Tag></div>
                      {cmd.description && <div className="text-[12.5px] text-ink-soft mt-0.5">{cmd.description}</div>}
                      <div className="text-[12.5px] font-till mt-1">{cmd.steps.map(stepText).join(" → ")}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <Button tone="ink" size="sm" onClick={() => onApprove(cmd.id)}><Check className="w-3.5 h-3.5" /> Yes, keep it</Button>
                      <Button tone="ghost" size="sm" onClick={() => onDelete(cmd.id)}>No thanks</Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Paper>
          )}

          <Paper className="p-5">
            <SlipTitle title="Learned by doing" hint="Tasks Mochi worked out on screen once. If one stops working, Mochi drops it and learns it again." />
            {byDoing.length === 0 ? (
              <p className="text-[13px] text-ink-soft py-2">Nothing yet. Ask for something not on the Menu, like “click on custom feed”.</p>
            ) : (
              <ul>{byDoing.map((c) => <Trick key={c.id} cmd={c} onToggle={onToggle} onDelete={onDelete} />)}</ul>
            )}
          </Paper>

          {taught.length > 0 && (
            <Paper className="p-5">
              <SlipTitle title="Taught by you or another AI" hint="Shortcuts approved from suggestions or added by a connected AI." />
              <ul>{taught.map((c) => <Trick key={c.id} cmd={c} onToggle={onToggle} onDelete={onDelete} />)}</ul>
            </Paper>
          )}
        </div>

        <Paper className="p-5 lg:sticky lg:top-0">
          <SlipTitle title="Teach Mochi from another AI" hint="Claude Desktop, Cursor or any MCP app can read what Mochi did and turn slow tasks into new tricks." />
          <ol className="text-[13px] mt-3 space-y-1.5 list-decimal pl-5">
            <li>Copy this setup.</li>
            <li>Paste it into your AI app’s MCP settings.</li>
            <li>Ask it: “look at Computer-Auto’s history and make shortcuts”.</li>
          </ol>
          <pre className="mt-3 p-3 rounded-xl bg-wall text-[11.5px] leading-relaxed font-till overflow-x-auto select-all">{config}</pre>
          <Button tone="gum" size="sm" className="mt-3" onClick={() => void copy()}>
            {copied ? <><Check className="w-3.5 h-3.5" /> Copied</> : <><Copy className="w-3.5 h-3.5" /> Copy setup</>}
          </Button>
          <p className="text-[11.5px] text-ink-soft mt-3">Every taught step is checked: no shell commands, no installers, nothing that deletes files.</p>
        </Paper>
      </div>
    </div>
  );
}
