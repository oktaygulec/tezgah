// Satış: scan items (or pick a favorite with "Ürün seç") into an order, then complete it with a payment
// type ("Nakit", "Kredi Kartı" or "IBAN" button) or cancel it.
// The "Not" button adds a free text note to the order; Satışlar shows it.
// Balloon lines have a "Helyumlu" box that switches the line to the helium price.
// Discounts: each line has an "İndirim" button (percent or amount, taken from the line total) and the
// footer has a "Sepet indirimi" button (taken from the subtotal after the line discounts).
// The "Bahşiş" button next to it adds a tip on top of the total: a new total to collect, or an amount.

import { describeDiscount, discountShapeError, type Discount } from "../../shared/discount";
import { formatMoney } from "../../shared/money";
import { addToCart, MAX_QUANTITY, parseQuantity, priceOrder, setLineDiscount, setLineHelium, type CartLine, type PricedLine } from "../../shared/order";
import { describeTip, tipError, tipKurus, tipShapeError, type Tip } from "../../shared/tip";
import { paymentLabel, salePrice, type PaymentType, type Product } from "../../shared/types";
import { api, ApiError, findProduct } from "../api";
import { openDiscountDialog } from "../discountDialog";
import { thumbnail } from "../image";
import { openProductForm } from "../productForm";
import { matchesSearch, sortByName } from "../search";
import { getCategories } from "../state";
import { openNoteDialog } from "../noteDialog";
import { openTipDialog } from "../tipDialog";
import { confirmDialog, errorSound, h, openDialog, run, scanField, toast, type Screen } from "../ui";

type Pick = { product: Product; helium: boolean };

/** "Ürün seç": a grid of the favorite products, grouped by category. Resolves with the chosen product. */
async function pickFavorite(): Promise<Pick | null> {
  const favorites = sortByName((await api.products()).filter((p) => p.favorite === 1));
  return openDialog<Pick>((close) => {
    const search = h("input", { class: "input", type: "search", placeholder: "Favorilerde ara…", autocomplete: "off" });
    const grid = h("div", { class: "fav-groups" });

    const tile = (p: Product) => {
      const choose = (helium: boolean) => close({ product: p, helium });
      const body = [thumbnail(p, "md"), h("div", { class: "fav-name" }, p.name)];
      if (p.helium_price_kurus === null) {
        return h("button", { type: "button", class: "fav-tile", onclick: () => choose(false) }, ...body, h("div", { class: "fav-price" }, formatMoney(p.price_kurus)));
      }
      return h(
        "div",
        { class: "fav-tile fav-tile-two" },
        ...body,
        h(
          "div",
          { class: "fav-choices" },
          h("button", { type: "button", class: "btn", onclick: () => choose(false) }, h("span", { class: "small" }, "Boş"), formatMoney(p.price_kurus)),
          h("button", { type: "button", class: "btn btn-primary", onclick: () => choose(true) }, h("span", { class: "small" }, "Helyumlu"), formatMoney(p.helium_price_kurus)),
        ),
      );
    };

    function render() {
      const shown = favorites.filter((p) => matchesSearch(p, search.value));
      const groups = [
        ...getCategories().map((c) => ({ name: c.full_name, items: shown.filter((p) => p.category_id === c.id) })),
        { name: "Kategorisi olmayanlar", items: shown.filter((p) => !getCategories().some((c) => c.id === p.category_id)) },
      ].filter((g) => g.items.length > 0);
      grid.replaceChildren(
        ...groups.map((g) => h("section", {}, groups.length > 1 && h("h3", {}, g.name), h("div", { class: "fav-grid" }, ...g.items.map(tile)))),
      );
      if (shown.length === 0) {
        grid.append(
          h(
            "div",
            { class: "empty" },
            favorites.length ? "Aramaya uyan favori ürün yok." : "Favori ürün yok. Yönetim → Ürünler ekranında ürünün yanındaki ☆ işaretine tıklayın.",
          ),
        );
      }
    }
    search.addEventListener("input", render);
    // Enter picks the only match (also works when a barcode is scanned into the search box).
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const shown = favorites.filter((p) => matchesSearch(p, search.value));
      if (shown.length === 1) close({ product: shown[0]!, helium: false });
    });
    render();
    setTimeout(() => search.focus(), 0);
    return [
      h("div", { class: "dialog-head" }, h("h2", {}, "Ürün seç")),
      search,
      grid,
    ];
  });
}

const CART_KEY = "tezgah.cart";

function loadCart(): CartLine[] {
  const raw = localStorage.getItem(CART_KEY);
  if (!raw) return [];
  try {
    const lines = JSON.parse(raw);
    if (!Array.isArray(lines)) throw new Error("liste değil");
    return lines as CartLine[];
  } catch (e) {
    toast(`Kayıtlı sipariş okunamadı, boş sipariş başlatıldı: ${(e as Error).message}`, "error");
    return [];
  }
}

/** The cart discount is kept apart from the lines, so a cart saved by an older version still loads. */
const CART_DISCOUNT_KEY = "tezgah.cartDiscount";

function loadCartDiscount(): Discount | null {
  const raw = localStorage.getItem(CART_DISCOUNT_KEY);
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    return d === null || discountShapeError(d) ? null : (d as Discount);
  } catch {
    return null;
  }
}

const TIP_KEY = "tezgah.tip";

const NOTE_KEY = "tezgah.note";

function loadNote(): string | null {
  const raw = localStorage.getItem(NOTE_KEY);
  if (!raw) return null;
  try {
    const n = JSON.parse(raw);
    return typeof n === "string" && n.trim() !== "" ? n : null;
  } catch {
    return null;
  }
}

function loadTip(): Tip | null {
  const raw = localStorage.getItem(TIP_KEY);
  if (!raw) return null;
  try {
    const t = JSON.parse(raw);
    return t === null || tipShapeError(t) ? null : (t as Tip);
  } catch {
    return null;
  }
}

export function createSaleScreen(): Screen {
  let cart = loadCart();
  let cartDiscount = loadCartDiscount();
  let tip = loadTip();
  let note = loadNote();

  const notice = h("div", { class: "notice", hidden: true });
  const tbody = h("tbody");
  const total = h("div", { class: "sale-total" });
  const breakdown = h("div", { class: "sale-breakdown" });
  const cartDiscountButton = h("button", { class: "btn btn-xl btn-cart-discount", title: "Tüm sepete indirim yap", onclick: () => run(editCartDiscount) });
  const tipButton = h("button", { class: "btn btn-xl btn-tip", title: "Toplama bahşiş ekle", onclick: () => run(editTip) });
  const noteButton = h("button", { class: "btn btn-xl btn-note", onclick: () => run(editNote) });
  // One button for each payment type. Each button saves the order with its payment type.
  const cashButton = h("button", { class: "btn btn-cash btn-xl btn-pay", title: "Nakit ödeme ile siparişi tamamla", onclick: () => run(() => complete("nakit")) }, "Nakit");
  const cardButton = h("button", { class: "btn btn-primary btn-xl btn-pay", title: "Kredi kartı ile siparişi tamamla", onclick: () => run(() => complete("kart")) }, "Kredi Kartı");
  const ibanButton = h("button", { class: "btn btn-iban btn-xl btn-pay", title: "IBAN (havale / EFT) ile siparişi tamamla", onclick: () => run(() => complete("iban")) }, "IBAN");
  const payButtons = [cashButton, cardButton, ibanButton];
  const cancelButton = h("button", { class: "btn btn-danger btn-xl", onclick: () => run(cancel) }, "Siparişi İptal Et");

  async function scan(code: string) {
    const product = await findProduct(code);
    if (product) {
      hideNotice();
      add(product);
    } else {
      unknownBarcode(code);
    }
  }

  const scanInput = scanField("Barkodu okutun…", scan);

  function setCart(lines: CartLine[]) {
    cart = lines;
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    // An empty cart has no cart discount: the next customer starts without one.
    if (cart.length === 0) {
      cartDiscount = null;
      tip = null;
      note = null;
    }
    localStorage.setItem(CART_DISCOUNT_KEY, JSON.stringify(cartDiscount));
    localStorage.setItem(TIP_KEY, JSON.stringify(tip));
    localStorage.setItem(NOTE_KEY, JSON.stringify(note));
    render();
  }

  function setCartDiscount(discount: Discount | null) {
    cartDiscount = discount && discount.value > 0 ? discount : null;
    setCart(cart);
  }

  function setTip(next: Tip | null) {
    tip = next && next.value > 0 ? next : null;
    setCart(cart);
  }

  async function editTip() {
    if (cart.length === 0) {
      toast("Sipariş boş. Önce ürün okutun.", "error");
      return;
    }
    const result = await openTipDialog({ total: priceOrder(cart, cartDiscount).total_kurus, current: tip });
    if (result) setTip(result.tip);
  }

  async function editNote() {
    if (cart.length === 0) {
      toast("Sipariş boş. Önce ürün okutun.", "error");
      return;
    }
    const result = await openNoteDialog({ subtitle: "Not siparişle kaydedilir. Satışlar ekranında görünür.", current: note });
    if (!result) return;
    note = result.note;
    setCart(cart);
  }

  async function editLineDiscount(line: CartLine, priced: PricedLine) {
    const result = await openDiscountDialog({
      title: "Satır indirimi",
      subtitle: `${line.name}: ${line.quantity} adet × ${formatMoney(line.unit_price_kurus)}`,
      baseName: "satır tutarı",
      baseFrom: "satır tutarından",
      base: priced.gross_kurus,
      current: line.discount,
    });
    // The line may have changed while the dialog was open (for example by a scan).
    if (result) setCart(setLineDiscount(cart, cart.find((l) => lineKey(l) === lineKey(line)) ?? line, result.discount));
  }

  async function editCartDiscount() {
    if (cart.length === 0) {
      toast("Sipariş boş. Önce ürün okutun.", "error");
      return;
    }
    const totals = priceOrder(cart, cartDiscount);
    const result = await openDiscountDialog({
      title: "Sepet indirimi",
      subtitle: totals.line_discount_kurus > 0 ? "Satır indirimlerinden sonraki ara toplamdan düşülür." : "Tüm sepetin tutarından düşülür.",
      baseName: "ara toplam",
      baseFrom: "ara toplamdan",
      base: totals.subtotal_kurus,
      current: cartDiscount,
    });
    if (result) setCartDiscount(result.discount);
  }

  function add(product: Product, helium = false) {
    setCart(addToCart(cart, product, helium));
  }

  async function pick() {
    const chosen = await pickFavorite();
    if (!chosen) return;
    hideNotice();
    add(chosen.product, chosen.helium);
  }

  function changeQuantity(line: CartLine, delta: number) {
    const quantity = line.quantity + delta;
    if (quantity > MAX_QUANTITY) return toast(`Adet en fazla ${MAX_QUANTITY} olabilir.`, "error");
    setCart(quantity < 1 ? cart.filter((l) => l !== line) : cart.map((l) => (l === line ? { ...l, quantity } : l)));
  }

  /** Same line in the cart: one line for each product and price choice. */
  const lineKey = (line: CartLine) => `${line.product_id}:${line.helium ? 1 : 0}`;

  /**
   * Quantity box of a line. The new value is applied on Enter or when the box loses focus.
   * A wrong value (empty, 0, decimal, too large) puts the old value back.
   * Text longer than the largest quantity is a barcode scanned into the box: it is sold as a scan.
   */
  function quantityInput(line: CartLine) {
    const input = h("input", {
      class: "input qty-input",
      type: "text", // not "number": a scanned barcode with letters must reach the scan code as typed
      inputMode: "numeric",
      autocomplete: "off",
      spellcheck: false,
      value: String(line.quantity),
      title: "Adet",
      "aria-label": `${line.name} adet`,
      "data-key": lineKey(line),
      onfocus: () => input.select(),
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const text = input.value.trim();
        if (text.length > String(MAX_QUANTITY).length) {
          input.value = String(line.quantity);
          scanInput.focus();
          void run(() => scan(text));
          return;
        }
        input.blur(); // fires "change"; the scan field then gets the focus back
      } else if (e.key === "Escape") {
        input.value = String(line.quantity);
        input.blur();
      }
    });
    input.addEventListener("change", () => {
      const result = parseQuantity(input.value);
      if (typeof result === "string") {
        input.value = String(line.quantity);
        errorSound();
        toast(result, "error");
        return;
      }
      if (result === line.quantity) return;
      // Wait until the focus moves (for example to the box of another line), so render() can keep it.
      setTimeout(() => setCart(cart.map((l) => (l === line ? { ...l, quantity: result } : l))), 0);
    });
    return input;
  }

  function showNotice(kind: "error" | "success", ...content: (Node | string)[]) {
    notice.className = `notice notice-${kind}`;
    notice.replaceChildren(...content);
    notice.hidden = false;
  }

  function hideNotice() {
    notice.hidden = true;
  }

  function unknownBarcode(code: string) {
    errorSound();
    showNotice(
      "error",
      h("span", {}, `Ürün bulunamadı: ${code}`),
      h(
        "button",
        {
          class: "btn btn-primary",
          onclick: () =>
            run(async () => {
              const product = await openProductForm({ barcode: code });
              if (product) {
                hideNotice();
                add(product);
              }
            }),
        },
        "Ürün Ekle",
      ),
    );
  }

  async function complete(payment: PaymentType) {
    if (cart.length === 0) {
      toast("Sipariş boş. Önce ürün okutun.", "error");
      return;
    }
    const priced = priceOrder(cart, cartDiscount);
    const problems = priced.errors;
    if (problems.length > 0) {
      errorSound();
      toast(`${problems[0]} İndirimi düzeltin.`, "error");
      return;
    }
    const tipProblem = tipError(priced.total_kurus, tip);
    if (tipProblem) {
      errorSound();
      toast(`${tipProblem} Bahşişi düzeltin.`, "error");
      return;
    }
    // Disable all payment buttons: a second click must not save the order again.
    for (const b of payButtons) b.disabled = true;
    try {
      // Only the discount kind and value are sent: the server computes the amounts and the total.
      const order = await api.createOrder(
        cart.map((l) => ({
          product_id: l.product_id,
          quantity: l.quantity,
          unit_price_kurus: l.unit_price_kurus,
          helium: !!l.helium,
          discount: l.discount ?? null,
        })),
        payment,
        cartDiscount,
        tipKurus(priced.total_kurus, tip) || null,
        note,
      );
      setCart([]);
      const discountText = order.discount_kurus > 0 ? ` (İndirim: ${formatMoney(order.discount_kurus)})` : "";
      const tipText = order.tip_kurus ? ` Bahşiş: ${formatMoney(order.tip_kurus)}. Tahsil edilen: ${formatMoney(order.total_kurus + order.tip_kurus)}.` : "";
      const noteText = order.note ? ` Not: ${order.note}` : "";
      showNotice(
        "success",
        `Sipariş No ${order.order_no} kaydedildi. Ödeme: ${paymentLabel(order.payment_type)}. Toplam: ${formatMoney(order.total_kurus)}${discountText}.${tipText}${noteText}`,
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await refreshPrices();
      throw e;
    } finally {
      for (const b of payButtons) b.disabled = false;
    }
  }

  /** Updates names and prices in the cart from the database (after a price change). */
  async function refreshPrices() {
    const products = new Map((await api.products()).map((p) => [p.id, p]));
    setCart(
      cart.map((l) => {
        const p = products.get(l.product_id);
        if (!p) return l;
        const helium = !!l.helium && p.helium_price_kurus !== null;
        return {
          ...l,
          name: p.name,
          barcode: p.barcode,
          helium,
          helium_price_kurus: p.helium_price_kurus,
          base_price_kurus: p.price_kurus,
          unit_price_kurus: salePrice(p, helium),
          image_at: p.image_at,
        };
      }),
    );
  }

  async function cancel() {
    if (cart.length === 0) return;
    if (await confirmDialog("Bu sipariş iptal edilsin mi? Okutulan tüm ürünler silinecek.", "Evet, iptal et")) {
      setCart([]);
      hideNotice();
    }
  }

  function heliumBox(line: CartLine) {
    const box = h("input", { type: "checkbox", checked: !!line.helium });
    box.addEventListener("change", () => setCart(setLineHelium(cart, line, box.checked)));
    return h("label", { class: `helium-box${line.helium ? " on" : ""}`, title: "Helyumlu fiyatla sat" }, box, " Helyumlu");
  }

  /** "İndirim" button of a line. With a discount it shows the discount; red when the discount is too large. */
  function discountButton(line: CartLine, priced: PricedLine, invalid: boolean) {
    const d = line.discount;
    return h(
      "button",
      {
        class: `btn btn-discount${d ? " on" : ""}${invalid ? " invalid" : ""}`,
        title: d ? "İndirimi değiştir veya kaldır" : "Bu satıra indirim yap",
        onclick: () => run(() => editLineDiscount(line, priced)),
      },
      d ? `İndirim ${describeDiscount(d)}` : "İndirim",
    );
  }

  /** Amount cell: the line total, or the struck-through total, the discount and the net amount. */
  function amountCell(priced: PricedLine, invalid: boolean) {
    if (priced.line_discount_kurus === 0 && !invalid) return h("td", { class: "num strong" }, formatMoney(priced.gross_kurus));
    return h(
      "td",
      { class: "num" },
      h("div", { class: "price-old small" }, formatMoney(priced.gross_kurus)),
      h("div", { class: `line-discount small${invalid ? " stock-low" : ""}` }, invalid ? "İndirim tutardan büyük" : `−${formatMoney(priced.line_discount_kurus)}`),
      h("div", { class: "strong" }, formatMoney(priced.net_kurus)),
    );
  }

  function renderTotals() {
    const t = priceOrder(cart, cartDiscount);
    const row = (label: string, value: string, cls = "") => h("div", { class: `sale-breakdown-row ${cls}` }, h("span", {}, label), h("span", {}, value));
    const rows: HTMLElement[] = [];
    if (t.discount_kurus > 0 || t.errors.length > 0) {
      rows.push(row("Ara toplam", formatMoney(t.gross_kurus)));
      if (t.line_discount_kurus > 0) rows.push(row("Satır indirimleri", `−${formatMoney(t.line_discount_kurus)}`, "discount"));
    }
    if (cartDiscount) {
      const invalid = t.errors.some((e) => e.startsWith("Sepet indirimi"));
      rows.push(
        row(
          `Sepet indirimi (${describeDiscount(cartDiscount)})`,
          invalid ? "ara toplamdan büyük" : `−${formatMoney(t.cart_discount_kurus)}`,
          invalid ? "discount stock-low" : "discount",
        ),
      );
    }
    // The tip goes on top of the total after the discounts. TOPLAM then shows the amount to collect.
    const tipInvalid = tipError(t.total_kurus, tip) !== null;
    const tipAdd = tipKurus(t.total_kurus, tip);
    if (tip) {
      rows.push(row("Sipariş toplamı", formatMoney(t.total_kurus)));
      rows.push(row(`Bahşiş (${describeTip(tip)})`, tipInvalid ? "toplamdan küçük" : `+${formatMoney(tipAdd)}`, tipInvalid ? "tip stock-low" : "tip"));
    }
    breakdown.replaceChildren(...rows);
    breakdown.hidden = rows.length === 0;
    cartDiscountButton.textContent = cartDiscount ? `Sepet indirimi ${describeDiscount(cartDiscount)}` : "Sepet indirimi";
    cartDiscountButton.classList.toggle("on", !!cartDiscount);
    cartDiscountButton.disabled = cart.length === 0;
    tipButton.textContent = tip && !tipInvalid ? `Bahşiş +${formatMoney(tipAdd)}` : "Bahşiş";
    tipButton.classList.toggle("on", !!tip);
    tipButton.classList.toggle("invalid", tipInvalid);
    tipButton.disabled = cart.length === 0;
    noteButton.textContent = note ? "Not ✓" : "Not";
    noteButton.title = note ? `Not: ${note}` : "Siparişe not ekle";
    noteButton.classList.toggle("on", !!note);
    noteButton.disabled = cart.length === 0;
    total.replaceChildren(h("span", {}, "TOPLAM"), h("strong", {}, formatMoney(t.total_kurus + (tipInvalid ? 0 : tipAdd))));
    return t;
  }

  function render() {
    // render() rebuilds the rows; keep the focus in a quantity box that the user is in.
    const active = document.activeElement;
    const focusedKey = active instanceof HTMLInputElement && tbody.contains(active) && active.classList.contains("qty-input") ? active.dataset.key : undefined;
    const totals = renderTotals();
    tbody.replaceChildren(
      ...cart.map((line, i) => {
        const priced = totals.lines[i]!;
        const invalid = line.discount?.kind === "amount" && line.discount.value > priced.gross_kurus;
        return h(
          "tr",
          {},
          h("td", { class: "col-thumb" }, thumbnail({ id: line.product_id, name: line.name, image_at: line.image_at ?? null })),
          h(
            "td",
            { class: "col-name" },
            h(
              "div",
              { class: "line-name" },
              line.name,
              line.helium_price_kurus !== null && line.helium_price_kurus !== undefined && heliumBox(line),
            ),
            h("div", { class: "muted small" }, line.barcode),
          ),
          h("td", { class: "num" }, formatMoney(line.unit_price_kurus)),
          h(
            "td",
            { class: "qty" },
            h(
              "div",
              { class: "qty-box" },
              h("button", { class: "btn btn-qty", title: "Azalt", onclick: () => changeQuantity(line, -1) }, "−"),
              quantityInput(line),
              h("button", { class: "btn btn-qty", title: "Artır", onclick: () => changeQuantity(line, 1) }, "+"),
            ),
          ),
          amountCell(priced, invalid),
          h(
            "td",
            {},
            h(
              "div",
              { class: "line-actions" },
              discountButton(line, priced, invalid),
              h("button", { class: "btn btn-danger-outline", onclick: () => setCart(cart.filter((l) => l !== line)) }, "Kaldır"),
            ),
          ),
        );
      }),
    );
    if (cart.length === 0) {
      tbody.append(h("tr", {}, h("td", { colSpan: 6, class: "empty" }, "Ürün okutun veya \"Ürün seç\" ile seçin. Ürünler burada listelenir.")));
    }
    if (focusedKey) tbody.querySelector<HTMLInputElement>(`.qty-input[data-key="${focusedKey}"]`)?.focus();
  }

  render();

  const el = h(
    "section",
    { class: "screen screen-sale" },
    h("div", { class: "scanbar scanbar-row" }, scanInput, h("button", { class: "btn btn-xl btn-pick", onclick: () => run(pick) }, "Ürün seç")),
    notice,
    h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        { class: "table sale-table" },
        h(
          "thead",
          {},
          h("tr", {}, h("th", {}, ""), h("th", {}, "Ürün"), h("th", { class: "num" }, "Birim fiyat"), h("th", {}, "Adet"), h("th", { class: "num" }, "Tutar"), h("th", {}, "")),
        ),
        tbody,
      ),
    ),
    h(
      "footer",
      { class: "sale-footer" },
      h("div", { class: "sale-left" }, cancelButton, cartDiscountButton, tipButton, noteButton),
      h("div", { class: "sale-sum" }, breakdown, total),
      h("div", { class: "pay-buttons" }, ...payButtons),
    ),
  );

  return { id: "satis", el, scanInput, show: () => {} };
}
