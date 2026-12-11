// Corner shop counter: small shared parts. Colors come from the CSS variables in shop.css.
import React from "react";

export function money(v: number, digits = 4): string {
  if (!v) return "Free";
  if (v < 0.0001) return "<$0.0001";
  return `$${v.toFixed(digits)}`;
}

export function tillAmount(v: number): string {
  if (!v) return "0.0000";
  if (v < 0.0001) return "<0.0001";
  return v.toFixed(4);
}

/** YYYY-MM-DD in local time, matching the day the Python cost ledger writes (date.today()). */
export function localDay(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function duration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The torn edge of a receipt. `top` points the teeth up. */
export function TearEdge({ top = false, className = "" }: { top?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 200 8"
      preserveAspectRatio="none"
      className={`block w-full h-2 ${className}`}
      style={{ transform: top ? "scaleY(-1)" : undefined }}
      aria-hidden
    >
      <path d={`M0 8 ${Array.from({ length: 25 }, (_, i) => `L${i * 8 + 4} 0 L${i * 8 + 8} 8`).join(" ")} Z`} fill="var(--paper)" />
    </svg>
  );
}

/** A paper slip: the shop's card. */
export function Paper({ children, className = "", as: Tag = "section" }: {
  children: React.ReactNode; className?: string; as?: "section" | "div" | "li";
}) {
  return <Tag className={`rounded-2xl bg-paper ${className}`}>{children}</Tag>;
}

export function Tag({ children, tone }: { children: React.ReactNode; tone: "free" | "new" | "skip" | "warn" | "plain" }) {
  const cls = {
    free: "bg-mint text-[#1f3d33]",
    new: "bg-gum text-[#3a2e6b]",
    skip: "bg-line text-ink",
    warn: "bg-butter text-[#3a2e6b]",
    plain: "bg-wall text-ink",
  }[tone];
  return <span className={`inline-flex items-center px-1.5 py-[1px] rounded-[4px] text-[10.5px] font-bold tracking-wide ${cls}`}>{children}</span>;
}

type BtnTone = "ink" | "gum" | "butter" | "ghost" | "danger";
export function Button({ tone = "ink", size = "md", className = "", children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: BtnTone; size?: "sm" | "md";
}) {
  const tones: Record<BtnTone, string> = {
    ink: "bg-ink text-paper hover:brightness-110",
    gum: "bg-gum text-[#3a2e6b] hover:brightness-105",
    butter: "bg-butter text-[#3a2e6b] hover:brightness-105",
    ghost: "bg-transparent text-ink hover:bg-wall",
    danger: "bg-transparent text-danger hover:bg-wall",
  };
  const sizes = size === "sm" ? "h-8 px-3 text-[12.5px]" : "h-10 px-4 text-[13.5px]";
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-[filter,background-color,transform] active:translate-y-px disabled:opacity-45 disabled:pointer-events-none ${tones[tone]} ${sizes} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

/** On/off switch drawn as a little till toggle. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${checked ? "bg-mint-deep" : "bg-line"}`}
    >
      <span
        className="absolute top-1 w-5 h-5 rounded-full bg-paper shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-[left] duration-200"
        style={{ left: checked ? 24 : 4 }}
      />
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full p-1 bg-wall">
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`h-8 px-3.5 rounded-full text-[12.5px] font-semibold transition-colors ${value === v ? "bg-ink text-paper" : "text-ink hover:bg-paper"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children, big = false, active = false }: { children: React.ReactNode; big?: boolean; active?: boolean }) {
  return (
    <kbd
      className={`inline-flex items-center justify-center rounded-lg font-semibold ${big ? "min-w-[120px] h-12 px-4 text-lg font-display font-normal" : "px-1.5 py-0.5 text-[12px]"} ${active ? "bg-butter text-[#3a2e6b]" : "bg-wall text-ink"}`}
      style={{ boxShadow: big ? "0 3px 0 var(--line)" : undefined }}
    >
      {children}
    </kbd>
  );
}

/** A labelled row inside a settings slip. */
export function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-3.5 border-t border-dashed border-line first:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold">{title}</div>
        {hint && <div className="text-[12.5px] text-ink-soft mt-0.5">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export function SlipTitle({ title, hint, right }: { title: string; hint?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 mb-2">
      <div className="min-w-0 flex-1">
        <h2 className="text-[17px] font-bold leading-tight">{title}</h2>
        {hint && <p className="text-[12.5px] text-ink-soft mt-1">{hint}</p>}
      </div>
      {right}
    </div>
  );
}
