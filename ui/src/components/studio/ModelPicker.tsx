// Model list and picker for Settings. The fallback list is used when the provider cannot be reached.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, RefreshCw, Search } from "lucide-react";
import type { ModelInfo } from "../../types";

export const FALLBACK_MODELS: ModelInfo[] = [
  {
    id: "google/gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "Google Gemini",
    context_length: 1048576,
    input_modalities: ["text", "image", "audio", "file"],
    pricing_prompt: "0.0000003",
    pricing_completion: "0.0000025",
    supports_vision: true,
    supports_audio: true,
  },
  {
    id: "google/gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    provider: "Google Gemini",
    context_length: 1048576,
    input_modalities: ["text", "image", "audio", "file"],
    pricing_prompt: "0.00000125",
    pricing_completion: "0.00001",
    supports_vision: true,
    supports_audio: true,
  },
  {
    id: "google/gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash Lite",
    provider: "Google Gemini",
    context_length: 1048576,
    input_modalities: ["text", "image", "audio", "file"],
    pricing_prompt: "0.0000001",
    pricing_completion: "0.0000004",
    supports_vision: true,
    supports_audio: true,
  },
  {
    id: "anthropic/claude-sonnet-4.5",
    name: "Claude Sonnet 4.5",
    provider: "Anthropic Claude",
    context_length: 1000000,
    input_modalities: ["text", "image", "file"],
    pricing_prompt: "0.000003",
    pricing_completion: "0.000015",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "anthropic/claude-opus-4.1",
    name: "Claude Opus 4.1",
    provider: "Anthropic Claude",
    context_length: 200000,
    input_modalities: ["text", "image"],
    pricing_prompt: "0.000015",
    pricing_completion: "0.000075",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "anthropic/claude-haiku-4.5",
    name: "Claude Haiku 4.5",
    provider: "Anthropic Claude",
    context_length: 200000,
    input_modalities: ["text", "image"],
    pricing_prompt: "0.000001",
    pricing_completion: "0.000005",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "openai/gpt-5",
    name: "OpenAI GPT-5",
    provider: "OpenAI",
    context_length: 400000,
    input_modalities: ["text", "image", "file"],
    pricing_prompt: "0.00000125",
    pricing_completion: "0.00001",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "openai/gpt-4.1",
    name: "OpenAI GPT-4.1",
    provider: "OpenAI",
    context_length: 1047576,
    input_modalities: ["text", "image"],
    pricing_prompt: "0.000002",
    pricing_completion: "0.000008",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "openai/gpt-4o",
    name: "OpenAI GPT-4o",
    provider: "OpenAI",
    context_length: 128000,
    input_modalities: ["text", "image"],
    pricing_prompt: "0.0000025",
    pricing_completion: "0.00001",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "openai/gpt-4o-mini",
    name: "OpenAI GPT-4o Mini",
    provider: "OpenAI",
    context_length: 128000,
    input_modalities: ["text", "image"],
    pricing_prompt: "0.00000015",
    pricing_completion: "0.0000006",
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "openai/gpt-audio",
    name: "OpenAI GPT Audio",
    provider: "OpenAI",
    context_length: 128000,
    input_modalities: ["text", "audio"],
    supports_vision: false,
    supports_audio: true,
  },
  {
    id: "openai/gpt-audio-mini",
    name: "OpenAI GPT Audio Mini",
    provider: "OpenAI",
    context_length: 128000,
    input_modalities: ["text", "audio"],
    supports_vision: false,
    supports_audio: true,
  },
  {
    id: "x-ai/grok-4.20",
    name: "xAI Grok 4.20",
    provider: "xAI",
    context_length: 2000000,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "x-ai/grok-4.5",
    name: "xAI Grok 4.5",
    provider: "xAI",
    context_length: 256000,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "qwen/qwen2.5-vl-72b-instruct",
    name: "Qwen 2.5 VL 72B Instruct",
    provider: "Qwen",
    context_length: 32768,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "qwen/qwen3-vl-30b-a3b-instruct",
    name: "Qwen 3 VL 30B A3B",
    provider: "Qwen",
    context_length: 262144,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "qwen/qwen3-vl-8b-instruct",
    name: "Qwen 3 VL 8B",
    provider: "Qwen",
    context_length: 131072,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "meta-llama/llama-4-maverick",
    name: "Meta Llama 4 Maverick",
    provider: "Meta",
    context_length: 1048576,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "meta-llama/llama-4-scout",
    name: "Meta Llama 4 Scout",
    provider: "Meta",
    context_length: 327680,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "mistralai/mistral-large-2512",
    name: "Mistral Large 3",
    provider: "Mistral",
    context_length: 262144,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "mistralai/mistral-medium-3-5",
    name: "Mistral Medium 3.5",
    provider: "Mistral",
    context_length: 131072,
    input_modalities: ["text", "image"],
    supports_vision: true,
    supports_audio: false,
  },
  {
    id: "mistralai/voxtral-small-24b-2507",
    name: "Mistral Voxtral Small 24B",
    provider: "Mistral",
    context_length: 32768,
    input_modalities: ["text", "audio"],
    supports_vision: false,
    supports_audio: true,
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash",
    provider: "DeepSeek",
    context_length: 163840,
    input_modalities: ["text"],
    supports_vision: false,
    supports_audio: false,
  },
  {
    id: "deepseek/deepseek-chat-v3-0324",
    name: "DeepSeek Chat V3",
    provider: "DeepSeek",
    context_length: 163840,
    input_modalities: ["text"],
    supports_vision: false,
    supports_audio: false,
  },
];

const PROVIDER_ORDER = [
  "Google Gemini",
  "Anthropic Claude",
  "OpenAI",
  "xAI",
  "Qwen",
  "Meta",
  "Mistral",
  "DeepSeek",
];

function formatContext(ctx?: number | null): string | null {
  if (!ctx || ctx <= 0) return null;
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M`;
  if (ctx >= 1_000) return `${Math.round(ctx / 1_000)}k`;
  return String(ctx);
}

function formatUsdPer1M(perToken?: string | null): string | null {
  if (perToken == null || perToken === "") return null;
  const num = Number(perToken);
  if (!Number.isFinite(num) || num < 0) return null;
  const perM = num * 1_000_000;
  if (perM === 0) return "$0";
  if (perM < 0.01) return `$${perM.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (perM < 1) return `$${perM.toFixed(2)}`;
  return `$${perM.toFixed(2).replace(/\.00$/, "")}`;
}

function formatModelCost(
  prompt?: string | null,
  completion?: string | null
): { label: string; isFree: boolean } | null {
  const p = formatUsdPer1M(prompt);
  const c = formatUsdPer1M(completion);
  if (!p && !c) return null;
  if (p === "$0" && (c === "$0" || !c)) {
    return { label: "Free", isFree: true };
  }
  if (p && c) {
    return { label: `${p} / ${c} per 1M`, isFree: false };
  }
  return { label: `${p || c}/1M`, isFree: false };
}

interface PickerProps {
  label: string;
  hint?: string;
  value: string;
  models: ModelInfo[];
  mode: "vision" | "audio";
  loading?: boolean;
  isLive?: boolean;
  onChange: (id: string) => void;
  onRefresh?: () => void;
}

function PriceTag({ prompt, completion }: { prompt?: string | null; completion?: string | null }) {
  const cost = formatModelCost(prompt, completion);
  if (!cost) return null;
  return (
    <span
      title="Price per million words-pieces in / out"
      className={`shrink-0 px-1.5 py-[1px] rounded-[4px] text-[10.5px] font-bold ${cost.isFree ? "bg-sage-soft text-sage" : "bg-butter text-ink"}`}
    >
      {cost.label}
    </span>
  );
}

export function ModelPicker({ label, hint, value, models, mode, loading = false, isLive = false, onChange, onRefresh }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [capableOnly, setCapableOnly] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); }
    };
    document.addEventListener("mousedown", outside);
    window.addEventListener("keydown", esc, { capture: true });
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", esc, { capture: true });
    };
  }, [open]);

  const selected = useMemo(() => models.find((m) => m.id === value), [models, value]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, ModelInfo[]>();
    for (const m of models) {
      if (capableOnly && !(mode === "vision" ? m.supports_vision : m.supports_audio)) continue;
      if (q && !`${m.id} ${m.name} ${m.provider}`.toLowerCase().includes(q)) continue;
      map.set(m.provider, [...(map.get(m.provider) || []), m]);
    }
    return Array.from(map.keys())
      .sort((a, b) => {
        const ia = PROVIDER_ORDER.indexOf(a), ib = PROVIDER_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      })
      .map((provider) => ({ provider, items: map.get(provider) || [] }));
  }, [models, query, capableOnly, mode]);

  const typed = query.trim();
  const exact = models.some((m) => m.id.toLowerCase() === typed.toLowerCase());
  const pick = (id: string) => { onChange(id); setOpen(false); setQuery(""); };

  return (
    <div ref={boxRef} className="relative">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-[14px] font-semibold">{label}</span>
        <span className="text-[11px] text-ink-soft">{isLive ? `${models.length} available` : "saved list"}</span>
        {onRefresh && (
          <button type="button" onClick={onRefresh} disabled={loading} aria-label="Reload the model list" title="Reload the model list"
            className="ml-auto w-7 h-7 rounded-full flex items-center justify-center text-ink-soft hover:bg-canvas disabled:opacity-45">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        )}
      </div>
      {hint && <p className="text-[12.5px] text-ink-soft -mt-1 mb-1.5">{hint}</p>}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-canvas text-left hover:brightness-[0.98]"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold truncate">{selected ? selected.name : value || "Pick a model"}</span>
          <span className="block text-[11.5px] font-mono text-ink-soft truncate">{value}</span>
        </span>
        {selected && <PriceTag prompt={selected.pricing_prompt} completion={selected.pricing_completion} />}
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-2xl bg-card p-2.5 shadow-[0_12px_32px_rgb(var(--shadow)/0.22)] ring-1 ring-line">
          <div className="flex items-center gap-2">
            <label className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search, or paste a model ID"
                aria-label="Search models"
                autoFocus
                className="w-full h-9 pl-8 pr-3 rounded-full bg-canvas text-[13px] outline-none"
              />
            </label>
            <button
              type="button"
              aria-pressed={capableOnly}
              onClick={() => setCapableOnly((c) => !c)}
              className={`h-9 px-3 rounded-full text-[12px] font-semibold shrink-0 ${capableOnly ? "bg-ink text-on-ink" : "bg-canvas text-ink"}`}
            >
              {mode === "vision" ? "Can see screens" : "Can hear"}
            </button>
          </div>
          <div role="listbox" aria-label={label} className="max-h-64 overflow-y-auto mt-2 pr-1">
            {typed && !exact && (
              <button type="button" onClick={() => pick(typed)} className="w-full text-left px-3 py-2 rounded-xl text-[12.5px] font-semibold bg-canvas hover:brightness-95 mb-1">
                Use <span className="font-mono">{typed}</span>
              </button>
            )}
            {groups.length === 0 ? (
              <p className="py-5 text-center text-[12.5px] text-ink-soft">No models match.</p>
            ) : (
              groups.map((g) => (
                <div key={g.provider}>
                  <div className="sticky top-0 bg-card px-2 pt-2 pb-1 text-[11px] font-bold text-ink-soft">{g.provider}</div>
                  {g.items.map((m) => {
                    const on = m.id === value;
                    const ctx = formatContext(m.context_length);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="option"
                        aria-selected={on}
                        onClick={() => pick(m.id)}
                        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left ${on ? "bg-canvas" : "hover:bg-canvas"}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold truncate">{m.name}</span>
                          <span className="block text-[11px] font-mono text-ink-soft truncate">{m.id}{ctx ? ` · ${ctx} memory` : ""}</span>
                        </span>
                        <PriceTag prompt={m.pricing_prompt} completion={m.pricing_completion} />
                        {on && <Check className="w-4 h-4 shrink-0 text-sage" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
