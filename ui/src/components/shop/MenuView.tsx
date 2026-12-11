import { useMemo, useState } from "react";
import { Play, Search, ShieldAlert, X } from "lucide-react";
import type { IntentCommand } from "../../types";
import { Button, Paper, Segmented } from "./kit";

const SECTIONS = ["All", "Apps & windows", "Browser & web", "Sound & system"] as const;
type Section = (typeof SECTIONS)[number];

function sectionOf(raw: string): Exclude<Section, "All"> {
  const c = (raw || "").toLowerCase();
  if (c.includes("app") || c.includes("window")) return "Apps & windows";
  if (c.includes("browser") || c.includes("web") || c.includes("search") || c.includes("tab")) return "Browser & web";
  return "Sound & system";
}

function title(cmd: IntentCommand): string {
  return cmd.description || cmd.name.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());
}

export function MenuView({ intents, onRun }: { intents: IntentCommand[]; onRun: (text: string) => void }) {
  const [q, setQ] = useState("");
  const [section, setSection] = useState<Section>("All");

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const map = new Map<string, IntentCommand[]>();
    for (const cmd of intents) {
      const s = sectionOf(cmd.category);
      if (section !== "All" && s !== section) continue;
      if (needle && !(`${cmd.name} ${cmd.description ?? ""} ${cmd.phrases.join(" ")}`.toLowerCase().includes(needle))) continue;
      map.set(s, [...(map.get(s) ?? []), cmd]);
    }
    return [...map.entries()];
  }, [intents, q, section]);

  const count = groups.reduce((a, [, list]) => a + list.length, 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col px-4 pb-4 gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-2 h-10 px-4 rounded-full bg-paper border-[1.5px] border-line focus-within:border-ink flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-ink-soft" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find something to say… (volume, tab, notepad)"
            aria-label="Search the menu"
            className="flex-1 bg-transparent text-[14px] focus:outline-none placeholder:text-ink-soft"
          />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="w-6 h-6 rounded-full hover:bg-wall flex items-center justify-center">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </label>
        <Segmented<Section> label="Menu section" value={section} onChange={setSection} options={SECTIONS.map((s) => [s, s])} />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <p className="text-[12.5px] text-ink-soft mb-3">
          {count} things Mochi always knows. They run instantly and cost nothing. Anything not on the menu, just ask: Mochi works it out on screen and adds it to <b className="text-ink">Learned</b>.
        </p>
        {count === 0 && (
          <Paper className="p-6 text-center text-[14px] text-ink-soft">Nothing on the menu matches “{q}”. Say it anyway: Mochi will try.</Paper>
        )}
        <div className="columns-1 lg:columns-2 gap-4 [column-fill:_balance]">
          {groups.map(([name, list]) => (
            <Paper key={name} className="p-4 mb-4 break-inside-avoid">
              <h2 className="font-display text-[18px] mb-1">{name}</h2>
              <ul>
                {list.map((cmd) => (
                  <li key={cmd.name} className="flex items-center gap-3 py-2.5 border-t border-dashed border-line first:border-t-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[14px] font-semibold">
                        {title(cmd)}
                        {cmd.destructive && (
                          <span title="Asks before doing this" className="inline-flex items-center gap-0.5 text-[11px] font-bold text-gum-deep">
                            <ShieldAlert className="w-3.5 h-3.5" /> asks first
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] text-ink-soft truncate font-till">
                        say {cmd.phrases.slice(0, 3).map((p) => `“${p}”`).join(" · ")}
                      </div>
                    </div>
                    {cmd.phrases[0] && (
                      <Button tone="ghost" size="sm" onClick={() => onRun(cmd.phrases[0])} aria-label={`Try ${cmd.phrases[0]}`}>
                        <Play className="w-3.5 h-3.5" /> Try it
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Paper>
          ))}
        </div>
      </div>
    </div>
  );
}
