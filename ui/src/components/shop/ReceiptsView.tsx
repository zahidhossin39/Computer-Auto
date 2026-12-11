import { useMemo, useState } from "react";
import type { CostDay, CostSummary } from "../../types";
import { Paper, TearEdge, localDay, money } from "./kit";

const SERVICES: ["vision" | "jev" | "speech", string, string][] = [
  ["vision", "Working things out on screen", "The vision model looks at your screen for new tasks."],
  ["jev", "Understanding what you meant", "Jev turns loose phrasing into a known command."],
  ["speech", "Cloud speech-to-text", "Only when Settings uses a cloud model instead of Parakeet."],
];

function lastDays(days: CostDay[], n: number): CostDay[] {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const out: CostDay[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = localDay(d);
    out.push(byDay.get(key) ?? { day: key, total: 0, calls: 0, vision: 0, jev: 0, speech: 0 });
  }
  return out;
}

function niceDay(iso: string, today: string): string {
  if (iso === today) return "Today";
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

export function ReceiptsView({ costs }: { costs: CostSummary | null }) {
  const today = localDay();
  const chart = useMemo(() => lastDays(costs?.days ?? [], 30), [costs]);
  const [sel, setSel] = useState<string>(today);
  const max = Math.max(...chart.map((d) => d.total), 0.0001);
  const allDays = costs?.days ?? [];
  const selected = chart.find((d) => d.day === sel) ?? allDays.find((d) => d.day === sel) ?? chart[chart.length - 1];

  if (!costs) {
    return <div className="flex-1 flex items-center justify-center text-ink-soft text-[14px]">Opening the till…</div>;
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-5">
      <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-4 items-start">
        <div className="flex flex-col gap-4">
          <Paper className="p-5">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <div className="text-[12.5px] font-semibold text-ink-soft">Spent in total</div>
                <div className="font-display text-[40px] leading-none tabular mt-1">${costs.all_time.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[12.5px] font-semibold text-ink-soft">Today</div>
                <div className="font-display text-[24px] leading-none tabular mt-1">${costs.today.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[12.5px] font-semibold text-ink-soft">This session</div>
                <div className="font-display text-[24px] leading-none tabular mt-1">${costs.session.toFixed(4)}</div>
              </div>
            </div>
            <p className="text-[13px] text-ink-soft mt-3">
              Running for <b className="text-ink">{costs.days_since_first} {costs.days_since_first === 1 ? "day" : "days"}</b> (since{" "}
              {niceDay(costs.first_day, today)}), used on {costs.days_used} {costs.days_used === 1 ? "day" : "days"}. Local listening and
              learned shortcuts are always free.
            </p>

            <div className="mt-5 flex items-end gap-[3px] h-36" role="group" aria-label="Spend for each of the last 30 days">
              {chart.map((d) => (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => setSel(d.day)}
                  aria-pressed={sel === d.day}
                  aria-label={`${niceDay(d.day, today)}: ${money(d.total)}`}
                  title={`${niceDay(d.day, today)}: ${money(d.total)}`}
                  className={`flex-1 rounded-t-[5px] transition-colors ${sel === d.day ? "bg-gum" : d.day === today ? "bg-mint" : d.total ? "bg-line hover:bg-ink-soft" : "bg-wall"}`}
                  style={{ height: `${Math.max(4, (d.total / max) * 100)}%` }}
                />
              ))}
            </div>
            <div className="flex justify-between text-[11.5px] text-ink-soft mt-1.5">
              <span>{niceDay(chart[0].day, today)}</span>
              <span>Last 30 days · tap a day</span>
              <span>Today</span>
            </div>
          </Paper>

          <Paper className="p-5">
            <h2 className="text-[16px] font-bold">Every day</h2>
            {allDays.length === 0 ? (
              <p className="text-[13px] text-ink-soft mt-2">No paid calls yet. Everything so far ran for free.</p>
            ) : (
              <ul className="mt-2 max-h-64 overflow-y-auto pr-1">
                {[...allDays].reverse().map((d) => (
                  <li key={d.day}>
                    <button
                      type="button"
                      onClick={() => setSel(d.day)}
                      className={`w-full flex items-center gap-3 py-2 px-2 rounded-lg text-left text-[13.5px] ${sel === d.day ? "bg-wall" : "hover:bg-wall"}`}
                    >
                      <span className="flex-1">{niceDay(d.day, today)}</span>
                      <span className="text-ink-soft text-[12.5px]">{d.calls} cloud calls</span>
                      <span className="w-20 text-right font-semibold tabular">{money(d.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Paper>
        </div>

        <section className="drop-shadow-[0_6px_10px_rgb(var(--shadow)/0.12)] lg:sticky lg:top-0">
          <TearEdge top />
          <div className="px-5 py-4 bg-paper font-till">
            <div className="text-center font-bold tracking-[0.15em] text-[13px]">RECEIPT · {niceDay(selected.day, today).toUpperCase()}</div>
            <div className="text-center text-[11.5px] text-ink-soft mb-3">{selected.calls} cloud calls</div>
            {SERVICES.map(([key, label, hint]) => (
              <div key={key} className="py-2 border-t border-dashed border-line">
                <div className="flex text-[13px]">
                  <span>{label}</span>
                  <span className="ml-auto tabular font-bold">{selected[key] ? selected[key].toFixed(4) : "0.0000"}</span>
                </div>
                <div className="text-[11px] text-ink-soft font-body">{hint}</div>
              </div>
            ))}
            <div className="py-2 border-t border-dashed border-line flex text-[13px]">
              <span>Local listening + learned shortcuts</span>
              <span className="ml-auto font-bold">FREE</span>
            </div>
            <div className="flex text-[15px] font-bold pt-2 mt-1 border-t-2 border-ink">
              <span>TOTAL</span>
              <span className="ml-auto tabular">${selected.total.toFixed(4)}</span>
            </div>
            <p className="text-[11px] text-ink-soft text-center mt-3 font-body">Amounts are what OpenRouter charged for each call.</p>
          </div>
          <TearEdge />
        </section>
      </div>
    </div>
  );
}
