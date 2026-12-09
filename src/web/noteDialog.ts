// "Not" dialog: free text for an order. Used by Satış (before the order is saved) and by Satışlar
// (to change the note of a saved order). One line; Enter saves.

import { createScanBurstDetector } from "../shared/scanBurst";
import { normalizeNote, ORDER_NOTE_MAX, orderNoteError } from "../shared/types";
import { errorSound, h, openDialog } from "./ui";

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]);
const SCAN_WARNING = "Barkod okundu, nota eklenmedi. Not penceresi açıkken barkod okutmayın.";

export interface NoteDialogOptions {
  /** Line under the title, for example "Sipariş No 12". */
  subtitle?: string;
  current: string | null;
}

/** Opens the dialog. Resolves with { note } (null = no note), or null when it was closed without a change. */
export function openNoteDialog(o: NoteDialogOptions): Promise<{ note: string | null } | null> {
  return openDialog<{ note: string | null }>((close) => {
    const input = h("input", {
      class: "input note-input",
      autocomplete: "off",
      maxLength: ORDER_NOTE_MAX,
      placeholder: "Örnek: Kapora alındı, yarın teslim",
      "aria-label": "Not",
      value: o.current ?? "",
    });
    const error = h("div", { class: "field-error", role: "alert" });

    // A barcode scanned into the box (fast keys, then Enter) must not become the note:
    // put the old text back, keep the dialog open and warn.
    const scanDetector = createScanBurstDetector();
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        const before = scanDetector.enter(e.timeStamp);
        if (before === null) return; // a person typed it: the form saves it
        e.preventDefault();
        input.value = before;
        error.textContent = SCAN_WARNING;
        errorSound();
        input.focus();
        return;
      }
      if (MODIFIER_KEYS.has(e.key)) return;
      if (e.key.length === 1 && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) scanDetector.char(e.timeStamp, input.value);
      else scanDetector.reset();
    });
    input.addEventListener("input", () => (error.textContent = ""));

    const form = h(
      "form",
      {
        class: "form note-form",
        novalidate: true,
        onsubmit: (e: Event) => {
          e.preventDefault();
          const problem = orderNoteError(input.value);
          if (problem) {
            error.textContent = problem;
            input.focus();
            return;
          }
          close({ note: normalizeNote(input.value) });
        },
      },
      h("h2", {}, "Not"),
      o.subtitle && h("div", { class: "muted" }, o.subtitle),
      input,
      error,
      h(
        "div",
        { class: "dialog-actions" },
        o.current && h("button", { type: "button", class: "btn btn-danger-outline", onclick: () => close({ note: null }) }, "Notu sil"),
        h("button", { type: "button", class: "btn", onclick: () => close(null) }, "Vazgeç"),
        h("button", { type: "submit", class: "btn btn-primary" }, "Kaydet"),
      ),
    );
    setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
    return [form];
  });
}
