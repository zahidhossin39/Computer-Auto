import React from "react";
import { BookOpen, Minimize2, Maximize2, Minus, Moon, Pin, PinOff, Receipt, Settings, Sparkles, Store, Sun, X } from "lucide-react";
import type { NavTab } from "../../types";

const TABS: [NavTab, string, React.ReactNode][] = [
  ["counter", "Counter", <Store key="c" className="w-4 h-4" />],
  ["menu", "Menu", <BookOpen key="m" className="w-4 h-4" />],
  ["learned", "Learned", <Sparkles key="l" className="w-4 h-4" />],
  ["receipts", "Receipts", <Receipt key="r" className="w-4 h-4" />],
  ["settings", "Settings", <Settings key="s" className="w-4 h-4" />],
];

interface Props {
  tab: NavTab;
  onTab: (t: NavTab) => void;
  today: number;
  learnedBadge: number;
  compact: boolean;
  onToggleCompact: () => void;
  pinned: boolean;
  onTogglePin: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onMinimize: () => void;
  onClose: () => void;
}

function IconBtn({ label, onClick, children, danger = false }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${danger ? "hover:bg-danger hover:text-white" : "hover:bg-paper"}`}
    >
      {children}
    </button>
  );
}

export function ShopHeader(p: Props) {
  return (
    <header data-tauri-drag-region className="flex items-center gap-2 px-4 pt-3 pb-2 select-none">
      <span data-tauri-drag-region className="font-display text-[20px] leading-none mr-2 whitespace-nowrap">Computer-Auto</span>
      {!p.compact && (
        <nav aria-label="Sections" className="flex gap-0.5 min-w-0 overflow-x-auto">
          {TABS.map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => p.onTab(id)}
              aria-current={p.tab === id ? "page" : undefined}
              className={`relative flex items-center gap-1.5 h-8 px-3 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors ${p.tab === id ? "bg-ink text-paper" : "hover:bg-paper"}`}
            >
              {icon}
              {label}
              {id === "learned" && p.learnedBadge > 0 && (
                <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gum text-[#3a2e6b] text-[10.5px] font-bold flex items-center justify-center">
                  {p.learnedBadge}
                </span>
              )}
            </button>
          ))}
        </nav>
      )}
      <div data-tauri-drag-region className="flex-1 h-8" />
      <button
        type="button"
        onClick={() => p.onTab("receipts")}
        title="Spent today on cloud AI. Open receipts"
        className="flex items-baseline gap-2 px-3.5 h-9 rounded-xl bg-[#2a2150] text-[#ffd86b] shrink-0 ring-1 ring-line"
      >
        <span className="text-[10.5px] font-bold text-[#f5f0ff] opacity-80 tracking-wide">TODAY</span>
        <span className="font-display text-[17px] tabular leading-9">${p.today.toFixed(4)}</span>
      </button>
      <div className="flex items-center ml-1 shrink-0">
        <IconBtn label={p.compact ? "Full window" : "Small window"} onClick={p.onToggleCompact}>
          {p.compact ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}
        </IconBtn>
        <IconBtn label={p.pinned ? "Stop keeping on top" : "Keep on top"} onClick={p.onTogglePin}>
          {p.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
        </IconBtn>
        <IconBtn label={p.theme === "dark" ? "Day shop" : "Night shop"} onClick={p.onToggleTheme}>
          {p.theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </IconBtn>
        <IconBtn label="Minimize" onClick={p.onMinimize}><Minus className="w-4 h-4" /></IconBtn>
        <IconBtn label="Close" onClick={p.onClose} danger><X className="w-4 h-4" /></IconBtn>
      </div>
    </header>
  );
}
