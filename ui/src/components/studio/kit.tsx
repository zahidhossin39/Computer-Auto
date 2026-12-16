// Studio look: small shared parts. Colors come from the CSS variables in studio.css.
import React from "react";

/** Dollars with 4 decimals; a zero amount reads "Free". */
export function money(v: number, digits = 4): string {
  if (!v) return "Free";
  if (v < 0.0001) return "<$0.0001";
  return `$${v.toFixed(digits)}`;
}

/** Dollars for a total, where zero should still read as "$0.0000". */
export function dollars(v: number): string {
  if (v > 0 && v < 0.0001) return "<$0.0001";
  return `$${(v || 0).toFixed(4)}`;
}

/** YYYY-MM-DD in local time, matching the day the Python cost ledger writes (date.today()). */
export function localDay(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function duration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The studio's card: warm white with a soft shadow. */
export function Card({ children, className = "", as: El = "section", style }: {
  children: React.ReactNode; className?: string; as?: "section" | "div" | "li"; style?: React.CSSProperties;
}) {
  return <El className={`rounded-2xl bg-card card-shadow ${className}`} style={style}>{children}</El>;
}

/** Page heading: a soft serif title with one plain line under it. */
export function PageTitle({ title, sub, right }: { title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 mb-4">
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-[26px] leading-tight font-semibold">{title}</h1>
        {sub && <p className="text-[13.5px] text-ink-soft mt-0.5">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function CardTitle({ title, hint, right }: { title: string; hint?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 mb-1">
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-[17px] leading-tight font-semibold">{title}</h2>
        {hint && <p className="text-[12.5px] text-ink-soft mt-1">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

export function Tag({ children, tone }: { children: React.ReactNode; tone: "free" | "learned" | "short" | "skip" | "warn" }) {
  const cls = {
    free: "bg-sage-soft text-sage",
    learned: "bg-lilac text-lilac-ink",
    short: "bg-butter text-butter-ink",
    skip: "bg-side text-ink-soft",
    warn: "bg-butter text-butter-ink",
  }[tone];
  return <span className={`inline-flex items-center px-2 py-[2px] rounded-full text-[11px] font-extrabold whitespace-nowrap ${cls}`}>{children}</span>;
}

type BtnTone = "ink" | "soft" | "lilac" | "ghost" | "danger";
export function Button({ tone = "ink", size = "md", className = "", children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: BtnTone; size?: "sm" | "md";
}) {
  const tones: Record<BtnTone, string> = {
    ink: "bg-ink text-on-ink hover:opacity-90",
    soft: "bg-side text-ink hover:brightness-95",
    lilac: "bg-lilac text-lilac-ink hover:brightness-95",
    ghost: "bg-transparent text-ink hover:bg-side",
    danger: "bg-transparent text-danger hover:bg-side",
  };
  const sizes = size === "sm" ? "h-8 px-3.5 text-[12.5px]" : "h-10 px-4 text-[13.5px]";
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-full font-extrabold whitespace-nowrap transition-[filter,opacity,background-color] active:translate-y-px disabled:opacity-40 disabled:pointer-events-none ${tones[tone]} ${sizes} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${checked ? "bg-sage" : "bg-line"}`}
    >
      <span
        className="absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white shadow transition-[left] duration-200"
        style={{ left: checked ? 19 : 3 }}
      />
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex p-0.5 rounded-full bg-side">
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`h-7 px-3 rounded-full text-[12.5px] font-bold whitespace-nowrap transition-colors ${value === v ? "bg-card shadow-[0_1px_2px_rgba(0,0,0,0.12)]" : "text-ink-soft hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children, active = false }: { children: React.ReactNode; active?: boolean }) {
  return (
    <kbd
      className={`inline-flex items-center justify-center px-2 py-1 rounded-lg text-[12px] font-extrabold font-sans ${active ? "bg-butter text-butter-ink" : "bg-side text-ink"}`}
      style={{ boxShadow: "0 2px 0 var(--line)" }}
    >
      {children}
    </kbd>
  );
}

/** A labelled row inside a settings card. */
export function Row({ title, hint, children }: { title: string; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-3 border-t border-line first:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-bold">{title}</div>
        {hint && <div className="text-[12.5px] text-ink-soft">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
