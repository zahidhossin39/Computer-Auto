import { useEffect, useState } from "react";
import { Keyboard } from "lucide-react";
import type { AppSettings } from "../../types";
import { isTypingKey, keyFromEvent, validShortcut } from "../../lib/keys";
import { Button, Kbd, Paper, Row, Segmented, SlipTitle } from "./kit";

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
    <Paper className="p-5">
      <SlipTitle
        title="Listening shortcut"
        hint="Works anywhere on your computer, even when this window is hidden."
        right={<Keyboard className="w-5 h-5 text-ink-soft" aria-hidden />}
      />
      <div className="flex items-center gap-3 flex-wrap mt-3">
        <Kbd big active={capturing}>{capturing ? "Press a key…" : label}</Kbd>
        <Segmented<1 | 2> label="How many taps" value={taps} onChange={setTaps} options={[[1, "Single tap"], [2, "Double tap"]]} />
        {capturing ? (
          <Button tone="ghost" onClick={() => setCapturing(false)}>Cancel</Button>
        ) : (
          <Button tone="gum" onClick={() => { setNote(null); setCapturing(true); }}>Change key</Button>
        )}
      </div>
      <p className="text-[12.5px] text-ink-soft mt-3" aria-live="polite">
        {note ??
          (taps === 2
            ? `Double-tap ${label} to start listening; one tap stops it.`
            : `Tap ${label} to start listening, tap again to stop.`)}
      </p>
      <div className="mt-4">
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
    </Paper>
  );
}
