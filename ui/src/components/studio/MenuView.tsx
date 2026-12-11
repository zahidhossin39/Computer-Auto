import { useMemo, useState } from "react";
import { AppWindow, Globe, Search, ShieldAlert, Volume2, X } from "lucide-react";
import type { IntentCommand } from "../../types";
import { Card, PageTitle } from "./kit";

const GROUPS = [
  ["apps", "Apps & windows", AppWindow],
  ["web", "Browser & web", Globe],
  ["sound", "Sound & system", Volume2],
] as const;
type Group = (typeof GROUPS)[number][0];

function groupOf(raw: string): Group {
  const c = (raw || "").toLowerCase();
  if (c.includes("app") || c.includes("window")) return "apps";
  if (c.includes("browser") || c.includes("web") || c.includes("search") || c.includes("tab")) return "web";
  return "sound";
}

function title(cmd: IntentCommand): string {
  return cmd.description || cmd.name.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());
}

export function MenuView({ intents, onRun }: { intents: IntentCommand[]; onRun: (text: string) => void }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<Group | "all">("all");

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return intents.filter((cmd) =>
      (group === "all" || groupOf(cmd.category) === group) &&
      (!needle || `${cmd.name} ${cmd.description ?? ""} ${cmd.phrases.join(" ")}`.toLowerCase().includes(needle))
    );
  }, [intents, q, group]);

  return (
    <div>
      <PageTitle title="Menu" sub={`${intents.length} things Mochi always knows. They run instantly and cost nothing. Click a phrase to try it.`} />

      <div className="flex items-center gap-2 mb-4">
        <label className="flex-1 min-w-0 flex items-center gap-2 h-10 px-3.5 rounded-full bg-card ring-[1.5px] ring-inset ring-line focus-within:ring-ink-soft">
          <Search className="w-4 h-4 text-ink-soft shrink-0" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find something to say (volume, tab, notepad)"
            aria-label="Search the menu"
            className="flex-1 min-w-0 bg-transparent outline-none text-[13.5px] placeholder:text-ink-soft"
          />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="w-6 h-6 rounded-full hover:bg-side flex items-center justify-center">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </label>
        {([["all", "All"], ...GROUPS.map(([g, l]) => [g, l.split(" ")[0]])] as [Group | "all", string][]).map(([g, l]) => (
          <button
            key={g}
            type="button"
            onClick={() => setGroup(g)}
            aria-pressed={group === g}
            className={`h-10 px-3.5 rounded-full text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors ${group === g ? "bg-ink text-on-ink" : "bg-side hover:brightness-95"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {items.length === 0 && (
        <Card className="px-6 py-10 text-center">
          <p className="font-display text-[19px] font-medium">Nothing on the menu matches “{q}”.</p>
          <p className="text-[13px] text-ink-soft mt-1">Say it anyway. Mochi works it out on screen and adds it to Learned.</p>
        </Card>
      )}

      <div className="columns-1 md:columns-2 gap-3">
        {GROUPS.filter(([g]) => items.some((m) => groupOf(m.category) === g)).map(([g, label, Icon]) => (
          <Card key={g} className="mb-3 break-inside-avoid p-1.5">
            <h2 className="px-3 pt-2 pb-1 font-display text-[16px] font-semibold flex items-center gap-2">
              <Icon className="w-4 h-4 text-ink-soft" aria-hidden /> {label}
            </h2>
            <ul>
              {items.filter((m) => groupOf(m.category) === g).map((cmd) => (
                <li key={cmd.name} className="px-3 py-2 rounded-xl hover:bg-canvas">
                  <div className="flex items-center gap-2 text-[13.5px] font-bold">
                    {title(cmd)}
                    {cmd.destructive && (
                      <span title="Asks before doing this" className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-accent">
                        <ShieldAlert className="w-3.5 h-3.5" /> asks first
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {cmd.phrases.slice(0, 4).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onRun(p)}
                        title={`Try “${p}”`}
                        className="h-6 px-2 rounded-full text-[12px] bg-side text-ink-soft hover:bg-sage-soft hover:text-sage transition-colors"
                      >
                        “{p}”
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
