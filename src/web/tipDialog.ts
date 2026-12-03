// "Bahşiş" dialog of Satış: adds a tip on top of the order total. Two modes:
//   - "Toplamı değiştir": type the new amount to collect (₺95 → ₺100); the tip is the difference.
//   - "Tutar ekle": type the tip itself (+₺5).

import { formatMoney, formatMoneyPlain, parseMoney } from "../shared/money";
import { createScanBurstDetector } from "../shared/scanBurst";
import { describeTip, roundUpTotals, tipError, tipKurus, type Tip, type TipMode } from "../shared/tip";
import { errorSound, h, openDialog } from "./ui";

/** Tip buttons of "Tutar ekle" that apply at once, in kuruş. */
const QUICK_AMOUNTS = [500, 1000, 2000, 5000, 10000];

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]);
const SCAN_WARNING = "Barkod okundu, bahşiş uygulanmadı. Bahşiş penceresi açıkken barkod okutmayın.";

const MODE_LABELS: Record<TipMode, string> = { total: "Toplamı değiştir", amount: "Tutar ekle" };

export interface TipDialogOptions {
  /** The order total after all discounts: the tip goes on top of it. */
  total: number;
  current: Tip | null;
}

/** Opens the dialog. Resolves with { tip } (null = remove the tip), or null when it was closed without a change. */
export function openTipDialog(o: TipDialogOptions): Promise<{ tip: Tip | null } | null> {
  return openDialog<{ tip: Tip | null }>((close) => {
    let mode: TipMode = o.current?.mode ?? "total";
    const valueInput = h("input", {
      class: "input discount-input",
      inputMode: "decimal",
      autocomplete: "off",
      spellcheck: false,
      "aria-label": "Bahşiş değeri",
      value: o.current ? formatMoneyPlain(o.current.value) : "",
    });
    const label = h("div", { class: "muted" });
    const preview = h("div", { class: "discount-preview" });
    const error = h("div", { class: "field-error", role: "alert" });
    const quick = h("div", { class: "discount-quick" });
    const quickLabel = h("div", { class: "discount-quick-label muted small" });
    let touched = false;

    const modeButtons = (["total", "amount"] as TipMode[]).map((m) =>
      h(
        "button",
        {
          type: "button",
          class: "btn",
          "data-mode": m,
          onclick: () => {
            if (mode === m) return;
            mode = m;
            valueInput.value = "";
            touched = false;
            update();
            valueInput.focus();
          },
        },
        MODE_LABELS[m],
      ),
    );

    const quickButton = (tip: Tip, text: string) => h("button", { type: "button", class: "btn", onclick: () => close({ tip }) }, text);

    /** Shows the result or the error. Returns the tip when the value is valid. */
    function update(): Tip | null {
      for (const b of modeButtons) {
        const on = b.dataset.mode === mode;
        b.classList.toggle("btn-primary", on);
        b.setAttribute("aria-pressed", String(on));
      }
      label.textContent = mode === "total" ? "Müşteriden alınacak yeni toplamı yazın:" : "Toplama eklenecek bahşişi yazın:";
      quickLabel.textContent = mode === "total" ? "Yuvarla (hemen uygulanır):" : "Hızlı bahşiş (hemen uygulanır):";
      quick.replaceChildren(
        ...(mode === "total"
          ? roundUpTotals(o.total).map((v) => quickButton({ mode: "total", value: v }, formatMoney(v)))
          : QUICK_AMOUNTS.map((v) => quickButton({ mode: "amount", value: v }, `+${formatMoney(v)}`))),
      );
      const text = valueInput.value.trim();
      const kurus = text ? parseMoney(text) : null;
      let message: string | null;
      let tip: Tip | null = null;
      if (!text) message = mode === "total" ? "Yeni toplamı yazın. Örnek: 100" : "Bahşişi yazın. Örnek: 5";
      else if (text.startsWith("-")) message = "Bahşiş eksi olamaz.";
      else if (kurus === null) message = "Tutar anlaşılamadı. Örnek: 2,50";
      else {
        tip = { mode, value: kurus };
        message = tipError(o.total, tip);
      }
      const show = message !== null && (touched || text !== "");
      error.textContent = show ? message! : "";
      valueInput.classList.toggle("invalid", show);
      if (message !== null || !tip) {
        preview.textContent = "";
        return null;
      }
      const add = tipKurus(o.total, tip);
      preview.replaceChildren("Bahşiş: ", h("strong", {}, `+${formatMoney(add)}`), "  →  Tahsil edilecek: ", h("strong", {}, formatMoney(o.total + add)));
      return tip;
    }
    valueInput.addEventListener("input", update);

    // A barcode scanned into the box (fast keys, then Enter) must not become a tip:
    // put the old text back, keep the dialog open and warn.
    const scanDetector = createScanBurstDetector();
    valueInput.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        const before = scanDetector.enter(e.timeStamp);
        if (before === null) return; // a person typed it: the form applies it as before
        e.preventDefault(); // no form submit
        valueInput.value = before;
        update();
        error.textContent = SCAN_WARNING;
        valueInput.classList.add("invalid");
        errorSound();
        valueInput.focus();
        return;
      }
      if (MODIFIER_KEYS.has(e.key)) return; // a scanner presses Shift for letters: not part of the timing
      if (e.key.length === 1 && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) scanDetector.char(e.timeStamp, valueInput.value);
      else scanDetector.reset();
    });

    const form = h(
      "form",
      {
        class: "form discount-form",
        novalidate: true,
        onsubmit: (e: Event) => {
          e.preventDefault();
          touched = true;
          const tip = update();
          if (tip) close({ tip });
          else valueInput.focus();
        },
      },
      h("h2", {}, "Bahşiş"),
      h("div", { class: "muted" }, "Bahşiş ciroya dahil değildir. Raporlarda ayrı gösterilir."),
      h("div", { class: "discount-base" }, "Sipariş toplamı: ", h("strong", {}, formatMoney(o.total))),
      o.current && h("div", { class: "discount-current" }, "Şu anki bahşiş: ", h("strong", {}, describeTip(o.current))),
      h("div", { class: "segmented discount-kinds" }, ...modeButtons),
      label,
      h("div", { class: "discount-value-row" }, valueInput, h("span", { class: "discount-unit" }, "₺")),
      error,
      preview,
      quickLabel,
      quick,
      h(
        "div",
        { class: "dialog-actions" },
        o.current && h("button", { type: "button", class: "btn btn-danger-outline discount-remove", onclick: () => close({ tip: null }) }, "Bahşişi kaldır"),
        h("button", { type: "button", class: "btn", onclick: () => close(null) }, "Vazgeç"),
        h("button", { type: "submit", class: "btn btn-primary" }, "Uygula"),
      ),
    );
    update();
    setTimeout(() => {
      valueInput.focus();
      valueInput.select();
    }, 0);
    return [form];
  });
}
