import { useEffect, useState } from "react";
import { Keyboard } from "lucide-react";
import type { AppSettings } from "../../types";
import { isTypingKey, keyFromEvent, validShortcut } from "../../lib/keys";
import { Button, Kbd, Card, Row, Segmented, CardTitle } from "./kit";

interface Props {
  settings: AppSettings;
  onSave: (patch: Partial<AppSettings>) => void;
}

export function ShortcutCard({ settings, onSave }: Props) {
  const vk = settings.hotkey_vk ?? 0xa2;
  const taps = (settings.hotkey_taps ?? 2) as 1 | 2;
  const label = settings.hotkey_label || "Left Ctrl";
  const [capturing, setCapturing] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setCapturing(false);
        setNote("Esc is the emergency stop, so it can't turn listening on. Pick another key.");
        return;
      }
      const picked = keyFromEvent(e);
      if (!picked) {
        setNote("That key can't be used. Try Left Ctrl, Pause, F9 or another key.");
        return;
      }
      let nextTaps = taps;
      if (taps === 1 && isTypingKey(picked.vk)) {
        nextTaps = 2;
        setNote(`${picked.label} is a typing key, so it needs a double tap. Otherwise typing would turn listening on.`);
      } else {
        setNote(null);
      }
      setCapturing(false);
      onSave({ hotkey_vk: picked.vk, hotkey_label: picked.label, hotkey_taps: nextTaps });
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [capturing, taps, onSave]);

  const setTaps = (t: 1 | 2) => {
    if (!validShortcut(vk, t)) {
      setNote(`${label} is a typing key, so it needs a double tap.`);
      return;
    }
    setNote(null);
    onSave({ hotkey_vk: vk, hotkey_label: label, hotkey_taps: t });
  };

  return (
    <Card className="px-5 pt-4 pb-2">
      <CardTitle title="Listening shortcut" hint="Works anywhere on your computer, even when this window is hidden." />
      <div className="mt-2">
        <Row title="Key" hint={capturing ? "Press the key you want. Esc cancels." : "Click to pick a different key."}>
          <button
            type="button"
            onClick={() => { setNote(null); setCapturing((c) => !c); }}
            className={`h-9 min-w-[104px] px-3 rounded-xl text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 ${capturing ? "bg-butter text-butter-ink" : "bg-side"}`}
            style={{ boxShadow: "0 2px 0 var(--line)" }}
          >
            <Keyboard className="w-4 h-4" aria-hidden />
            {capturing ? "Press a key…" : label}
          </button>
        </Row>
        <Row title="Taps">
          <Segmented<1 | 2> label="How many taps" value={taps} onChange={setTaps} options={[[1, "Single"], [2, "Double"]]} />
        </Row>
        <p className="text-[12.5px] text-ink-soft -mt-1 pb-3" aria-live="polite">
          {note ??
            (taps === 2
              ? `Double-tap ${label} to start listening; one tap stops it.`
              : `Tap ${label} to start listening, tap again to stop.`)}
        </p>
        <Row title="Stop everything" hint="Stops the current task and turns listening off.">
          <Kbd>Esc</Kbd>
        </Row>
        <Row title="Back to the default" hint="Double-tap Left Ctrl.">
          <Button tone="ghost" size="sm" disabled={vk === 0xa2 && taps === 2}
            onClick={() => { setNote(null); onSave({ hotkey_vk: 0xa2, hotkey_label: "Left Ctrl", hotkey_taps: 2 }); }}>
            Reset
          </Button>
        </Row>
      </div>
    </Card>
  );
}
