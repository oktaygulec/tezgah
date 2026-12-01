// "İndirim" dialog of Satış: sets a percent or amount discount on one line or on the whole cart.

import { describeDiscount, discountError, discountKurus, parseDiscountValue, percentText, type Discount, type DiscountKind } from "../shared/discount";
import { formatMoney, formatMoneyPlain } from "../shared/money";
import { h, openDialog } from "./ui";

/** Percent buttons that apply at once. */
const QUICK_PERCENTS = [5, 10, 15, 20, 25, 50];

export interface DiscountDialogOptions {
  /** "Satır indirimi" or "Sepet indirimi". */
  title: string;
  /** Line name, or a note about the base. */
  subtitle: string;
  /** Name of the base in the dialog ("satır tutarı", "ara toplam"). */
  baseName: string;
  /** The same name in the ablative, for error messages ("satır tutarından", "ara toplamdan"). */
  baseFrom: string;
  /** The amount the discount is taken from. */
  base: number;
  current: Discount | null | undefined;
}

/**
 * Opens the dialog. Resolves with { discount } (null = remove the discount),
 * or null when the dialog was closed without a change.
 */
export function openDiscountDialog(o: DiscountDialogOptions): Promise<{ discount: Discount | null } | null> {
  return openDialog<{ discount: Discount | null }>((close) => {
    let kind: DiscountKind = o.current?.kind ?? "percent";
    const valueInput = h("input", {
      class: "input discount-input",
      inputMode: "decimal",
      autocomplete: "off",
      spellcheck: false,
      "aria-label": "İndirim değeri",
      value: o.current ? (o.current.kind === "percent" ? percentText(o.current.value) : formatMoneyPlain(o.current.value)) : "",
    });
    const unit = h("span", { class: "discount-unit" });
    const preview = h("div", { class: "discount-preview" });
    const error = h("div", { class: "field-error", role: "alert" });
    let touched = false;

    const kindButtons = (["percent", "amount"] as DiscountKind[]).map((k) =>
      h(
        "button",
        {
          type: "button",
          class: "btn",
          "data-kind": k,
          onclick: () => {
            if (kind === k) return;
            kind = k;
            valueInput.value = "";
            touched = false;
            update();
            valueInput.focus();
          },
        },
        k === "percent" ? "Yüzde (%)" : "Tutar (₺)",
      ),
    );

    const quick = h(
      "div",
      { class: "discount-quick" },
      ...QUICK_PERCENTS.map((p) =>
        h("button", { type: "button", class: "btn", onclick: () => close({ discount: { kind: "percent", value: p * 100 } }) }, `%${p}`),
      ),
    );

    /** Shows the result or the error. Returns the discount when the value is valid. */
    function update(): Discount | null {
      for (const b of kindButtons) {
        const on = b.dataset.kind === kind;
        b.classList.toggle("btn-primary", on);
        b.setAttribute("aria-pressed", String(on));
      }
      unit.textContent = kind === "percent" ? "%" : "₺";
      valueInput.placeholder = kind === "percent" ? "Örnek: 10" : "Örnek: 5,00";
      const parsed = parseDiscountValue(kind, valueInput.value);
      let message: string | null = typeof parsed === "string" ? parsed : null;
      let discount: Discount | null = null;
      if (typeof parsed === "number") {
        discount = { kind, value: parsed };
        message = parsed === 0 ? "İndirim sıfırdan büyük olmalı." : discountError(o.base, discount, o.baseFrom);
      }
      const show = message !== null && (touched || valueInput.value.trim() !== "");
      error.textContent = show ? message! : "";
      valueInput.classList.toggle("invalid", show);
      if (message !== null || !discount) {
        preview.textContent = "";
        return null;
      }
      const off = discountKurus(o.base, discount);
      preview.replaceChildren("İndirim: ", h("strong", {}, `−${formatMoney(off)}`), "  →  Ödenecek: ", h("strong", {}, formatMoney(o.base - off)));
      return discount;
    }
    valueInput.addEventListener("input", update);

    const form = h(
      "form",
      {
        class: "form discount-form",
        novalidate: true,
        onsubmit: (e: Event) => {
          e.preventDefault();
          touched = true;
          const discount = update();
          if (discount) close({ discount });
          else valueInput.focus();
        },
      },
      h("h2", {}, o.title),
      h("div", { class: "muted" }, o.subtitle),
      h("div", { class: "discount-base" }, `${o.baseName.charAt(0).toLocaleUpperCase("tr-TR")}${o.baseName.slice(1)}: `, h("strong", {}, formatMoney(o.base))),
      o.current && h("div", { class: "discount-current" }, "Şu anki indirim: ", h("strong", {}, describeDiscount(o.current))),
      h("div", { class: "segmented discount-kinds" }, ...kindButtons),
      h("div", { class: "discount-value-row" }, valueInput, unit),
      error,
      preview,
      h("div", { class: "discount-quick-label muted small" }, "Hızlı yüzde (hemen uygulanır):"),
      quick,
      h(
        "div",
        { class: "dialog-actions" },
        o.current && h("button", { type: "button", class: "btn btn-danger-outline discount-remove", onclick: () => close({ discount: null }) }, "İndirimi kaldır"),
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
