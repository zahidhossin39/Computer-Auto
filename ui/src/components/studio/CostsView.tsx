import { useMemo, useState } from "react";
import type { CostDay, CostSummary } from "../../types";
import { Card, PageTitle, Tag, dollars, localDay, money } from "./kit";

const SERVICES: ["vision" | "jev" | "speech", string, string, string][] = [
  ["vision", "Looking at your screen", "For tasks Mochi doesn’t know yet.", "var(--lilac-ink)"],
  ["jev", "Understanding loose phrasing", "Turns “make it louder” into a known command.", "var(--accent)"],
  ["speech", "Cloud speech", "Only when Hearing is set to Cloud.", "var(--butter-ink)"],
];

/** Shown until the first "costs" event arrives, or when the backend never sends one. */
const EMPTY: CostSummary = {
  session: 0, session_calls: 0, session_by_service: { vision: 0, jev: 0, speech: 0 },
  today: 0, today_by_service: { vision: 0, jev: 0, speech: 0 },
  all_time: 0, first_day: localDay(), days_used: 0, days_since_first: 1, days: [],
};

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
  return new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

export function CostsView({ costs: live }: { costs: CostSummary | null }) {
  const costs = live ?? EMPTY;
  const today = localDay();
  const chart = useMemo(() => lastDays(costs.days, 30), [costs.days]);
  const [sel, setSel] = useState(today);
  const max = Math.max(...chart.map((d) => d.total), 0.0001);
  const selected = chart.find((d) => d.day === sel) ?? costs.days.find((d) => d.day === sel) ?? chart[chart.length - 1];
  const days = costs.days_since_first;

  return (
    <div>
      <PageTitle
        title="Costs"
        sub={`Mochi has helped for ${days} ${days === 1 ? "day" : "days"}. Listening and learned tricks are always free.`}
      />
      <div className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-3 items-start">
        <div className="flex flex-col gap-3">
          <Card className="p-5">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <div className="text-[12px] font-bold text-ink-soft">All time</div>
                <div className="font-display text-[36px] leading-none mt-1 tabular font-semibold">{dollars(costs.all_time)}</div>
              </div>
              <div>
                <div className="text-[12px] font-bold text-ink-soft">Today</div>
                <div className="font-display text-[22px] leading-none mt-1 tabular">{dollars(costs.today)}</div>
              </div>
              <div>
                <div className="text-[12px] font-bold text-ink-soft">This session</div>
                <div className="font-display text-[22px] leading-none mt-1 tabular">{dollars(costs.session)}</div>
              </div>
            </div>
            <div className="flex items-end gap-[3px] h-32 mt-6" role="group" aria-label="Spend for each of the last 30 days">
              {chart.map((d) => (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => setSel(d.day)}
                  aria-pressed={sel === d.day}
                  aria-label={`${niceDay(d.day, today)}: ${money(d.total)}`}
                  title={`${niceDay(d.day, today)}: ${money(d.total)}`}
                  className="flex-1 rounded-[4px] transition-[filter] hover:brightness-90"
                  style={{
                    height: `${Math.max(3, (d.total / max) * 100)}%`,
                    background: sel === d.day ? "var(--accent)" : d.total ? "var(--lilac-ink)" : "var(--line)",
                    opacity: sel === d.day || !d.total ? 1 : 0.45,
                  }}
                />
              ))}
            </div>
            <div className="flex justify-between text-[11.5px] text-ink-soft mt-1.5">
              <span>{niceDay(chart[0].day, today)}</span>
              <span>Last 30 days · click a day</span>
              <span>Today</span>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="font-display text-[16px] font-semibold">Every day</h2>
            {costs.days.length === 0 ? (
              <p className="text-[13px] text-ink-soft mt-1.5">No paid calls yet. Everything so far ran for free.</p>
            ) : (
              <ul className="mt-2 max-h-64 overflow-y-auto pr-1">
                {[...costs.days].reverse().map((d) => (
                  <li key={d.day}>
                    <button
                      type="button"
                      onClick={() => setSel(d.day)}
                      className={`w-full flex items-center gap-3 py-2 px-2 rounded-lg text-left text-[13.5px] ${sel === d.day ? "bg-side" : "hover:bg-canvas"}`}
                    >
                      <span className="flex-1">{niceDay(d.day, today)}</span>
                      <span className="text-ink-soft text-[12.5px]">{d.calls} cloud {d.calls === 1 ? "call" : "calls"}</span>
                      <span className="w-20 text-right font-bold tabular">{money(d.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card className="p-5 md:sticky md:top-0">
          <h2 className="font-display text-[16px] font-semibold">
            Where {sel === today ? "today’s" : `${niceDay(selected.day, today)}’s`} money went
          </h2>
          <p className="text-[12px] text-ink-soft">{selected.calls} cloud {selected.calls === 1 ? "call" : "calls"}</p>
          <ul className="mt-3 space-y-3">
            {SERVICES.map(([key, label, hint, color]) => (
              <li key={key} className="flex items-start gap-2.5 text-[13px]">
                <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ background: color }} />
                <span className="flex-1 min-w-0">
                  <span className="block">{label}</span>
                  <span className="block text-[11.5px] text-ink-soft">{hint}</span>
                </span>
                <b className="tabular">{dollars(selected[key])}</b>
              </li>
            ))}
            <li className="flex items-center gap-2.5 text-[13px]">
              <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-sage" />
              <span className="flex-1">Listening + learned tricks</span>
              <Tag tone="free">FREE</Tag>
            </li>
          </ul>
          <div className="flex items-baseline pt-3 mt-3 border-t border-line">
            <span className="font-bold text-[13.5px]">Total</span>
            <span className="ml-auto font-display text-[20px] font-semibold tabular">{dollars(selected.total)}</span>
          </div>
          <p className="text-[11.5px] text-ink-soft mt-3">
            {live ? "Amounts are what OpenRouter charged for each call." : "Waiting for the cost meter. Shows zeros until it reports."}
          </p>
        </Card>
      </div>
    </div>
  );
}
