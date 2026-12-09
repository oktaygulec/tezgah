// Satışlar (was Siparişler): orders of a day, newest first; click an order to see its lines or cancel it.
// The list can be filtered by payment type (Nakit / Kredi Kartı / IBAN). The detail can correct the payment type.
// The order note (1.15.0) shows under the order number in the list; the detail can change it.
// Discounts (1.10.0) show on the lines and under the lines; old orders have none.
// A tip (bahşiş, 1.13.0) is counted as revenue: the list amount and the day sum include it.
// The detail shows the goods total, the tip and the amount collected.

import { describeDiscount } from "../../shared/discount";
import { formatMoney } from "../../shared/money";
import { formatDateTime, istanbulDay } from "../../shared/time";
import { PAYMENT_LABELS, PAYMENT_TYPES, paymentLabel, savedDiscount, type Order, type OrderLine, type OrderWithLines, type PaymentType } from "../../shared/types";
import { api } from "../api";
import { openNoteDialog } from "../noteDialog";
import { confirmDialog, h, run, toast, type Screen } from "../ui";

/** Payment type as a small badge. Old orders without a payment type get a grey "Belirtilmemiş". */
function paymentBadge(p: PaymentType | null) {
  return h("span", { class: `badge-pay badge-pay-${p ?? "none"}` }, paymentLabel(p));
}

/** Amount of a saved line: the line total, or with a discount the struck total, the discount and the net amount. */
function lineAmountCell(l: OrderLine) {
  const d = savedDiscount(l.discount_kind, l.discount_value);
  if (!d) return h("td", { class: "num" }, formatMoney(l.line_total_kurus));
  const off = l.discount_kurus ?? 0;
  return h(
    "td",
    { class: "num" },
    h("div", { class: "price-old small" }, formatMoney(l.line_total_kurus)),
    h("div", { class: "line-discount small" }, d.kind === "percent" ? `İndirim ${describeDiscount(d)}: −${formatMoney(off)}` : `İndirim −${formatMoney(off)}`),
    h("div", { class: "strong" }, formatMoney(l.line_total_kurus - off)),
  );
}

export function createOrdersScreen(): Screen {
  const dayInput = h("input", { class: "input", type: "date", value: istanbulDay() });
  dayInput.addEventListener("change", () => run(load));
  const paymentSelect = h(
    "select",
    { class: "input input-auto" },
    h("option", { value: "" }, "Tümü"),
    ...PAYMENT_TYPES.map((p) => h("option", { value: p }, PAYMENT_LABELS[p])),
  );
  paymentSelect.addEventListener("change", () => run(load));
  const selectedPayment = () => (paymentSelect.value || undefined) as PaymentType | undefined;
  const tbody = h("tbody");
  const summary = h("div", { class: "strong" });
  const emptyDetail = h("div", { class: "muted" }, "Satırlarını görmek için bir sipariş seçin.");
  const detail = h("div", { class: "order-detail" }, emptyDetail);
  let openId: number | null = null;

  async function load() {
    renderList(await api.orders(dayInput.value || undefined, selectedPayment()));
  }

  function renderList(orders: Order[]) {
    tbody.replaceChildren(
      ...orders.map((o) =>
        h(
          "tr",
          { class: `clickable${o.cancelled_at ? " cancelled" : ""}${o.id === openId ? " selected" : ""}`, onclick: () => run(() => openOrder(o.id)) },
          h(
            "td",
            { class: "strong" },
            `No ${o.order_no}`,
            o.cancelled_at && h("span", { class: "badge-cancelled" }, "İPTAL"),
            o.note && h("div", { class: "small order-note-short", title: o.note }, o.note),
          ),
          h("td", {}, formatDateTime(o.created_at)),
          h("td", {}, paymentBadge(o.payment_type)),
          h("td", { class: "num" }, o.line_count),
          h(
            "td",
            { class: "num strong order-amount" },
            formatMoney(o.total_kurus + (o.tip_kurus ?? 0)),
            o.discount_kurus > 0 && h("div", { class: "order-discount" }, `İndirim ${formatMoney(o.discount_kurus)}`),
            !!o.tip_kurus && h("div", { class: "order-tip" }, `Bahşiş +${formatMoney(o.tip_kurus)}`),
          ),
        ),
      ),
    );
    const payment = selectedPayment();
    if (orders.length === 0) {
      const text = payment ? `Bu gün için ${PAYMENT_LABELS[payment]} ile ödenen sipariş yok.` : "Bu gün için sipariş yok.";
      tbody.append(h("tr", {}, h("td", { colSpan: 5, class: "empty" }, text)));
    }
    const active = orders.filter((o) => !o.cancelled_at);
    const cancelled = orders.length - active.length;
    const tips = active.reduce((s, o) => s + (o.tip_kurus ?? 0), 0);
    const sum = active.reduce((s, o) => s + o.total_kurus, 0) + tips;
    summary.textContent =
      `${active.length} sipariş${payment ? ` (${PAYMENT_LABELS[payment]})` : ""}, toplam ${formatMoney(sum)}` +
      (tips ? ` (${formatMoney(tips)} bahşiş dahil)` : "") +
      (cancelled ? ` (${cancelled} iptal edilen sipariş toplama dahil değil)` : "");
  }

  async function cancel(order: OrderWithLines) {
    const ok = await confirmDialog(
      `Sipariş No ${order.order_no} (${formatMoney(order.total_kurus)}) iptal edilsin mi? Bu işlem geri alınamaz.`,
      "Evet, iptal et",
    );
    if (!ok) return;
    const updated = await api.cancelOrder(order.id);
    toast(`Sipariş No ${updated.order_no} iptal edildi.`, "success");
    await load();
    renderDetail(updated);
  }

  /** Corrects the payment type of a saved order (also cancelled ones and old ones without a type). */
  async function changePayment(order: OrderWithLines, payment: PaymentType) {
    if (order.payment_type === payment) return;
    const ok = await confirmDialog(
      `Sipariş No ${order.order_no} için ödeme türü "${paymentLabel(order.payment_type)}" yerine "${PAYMENT_LABELS[payment]}" olsun mu?`,
      "Evet, değiştir",
      false,
    );
    if (!ok) return;
    const updated = await api.updateOrderPayment(order.id, payment);
    toast(`Sipariş No ${updated.order_no} ödeme türü: ${paymentLabel(updated.payment_type)}.`, "success");
    renderDetail(updated);
    await load();
  }

  /** Adds, changes or removes the note of a saved order. */
  async function editNote(order: OrderWithLines) {
    const result = await openNoteDialog({ subtitle: `Sipariş No ${order.order_no}`, current: order.note });
    if (!result || result.note === order.note) return;
    const updated = await api.updateOrderNote(order.id, result.note);
    toast(updated.note ? `Sipariş No ${updated.order_no} notu kaydedildi.` : `Sipariş No ${updated.order_no} notu silindi.`, "success");
    renderDetail(updated);
    await load();
  }

  async function remove(order: OrderWithLines) {
    const ok = await confirmDialog(
      `İptal edilmiş Sipariş No ${order.order_no} kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`,
      "Evet, kalıcı olarak sil",
    );
    if (!ok) return;
    await api.deleteOrder(order.id);
    toast(`Sipariş No ${order.order_no} silindi.`, "success");
    openId = null;
    detail.replaceChildren(emptyDetail);
    await load();
  }

  async function openOrder(id: number) {
    openId = id;
    renderDetail(await api.order(id));
    await load();
  }

  function renderDetail(order: OrderWithLines) {
    const lines = h(
      "table",
      { class: "table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Ürün"), h("th", { class: "num" }, "Birim"), h("th", { class: "num" }, "Adet"), h("th", { class: "num" }, "Tutar"))),
      h(
        "tbody",
        {},
        ...order.lines.map((l) =>
          h(
            "tr",
            {},
            h("td", {}, l.name, l.helium === 1 && h("span", { class: "badge-helium" }, "Helyumlu"), h("div", { class: "muted small" }, l.barcode)),
            h("td", { class: "num" }, formatMoney(l.unit_price_kurus)),
            h("td", { class: "num" }, l.quantity),
            lineAmountCell(l),
          ),
        ),
      ),
    );
    // Sums under the lines, only when the order has a discount.
    const lineDiscounts = order.lines.reduce((s, l) => s + (l.discount_kurus ?? 0), 0);
    const gross = order.lines.reduce((s, l) => s + l.line_total_kurus, 0);
    const cart = savedDiscount(order.cart_discount_kind, order.cart_discount_value);
    const sumRow = (label: string, value: string, cls = "") => h("div", { class: `sale-breakdown-row ${cls}` }, h("span", {}, label), h("span", {}, value));
    const sums =
      order.discount_kurus > 0 || cart
        ? h(
            "div",
            { class: "order-sums" },
            sumRow("Ara toplam", formatMoney(gross)),
            lineDiscounts > 0 && sumRow("Satır indirimleri", `−${formatMoney(lineDiscounts)}`, "discount"),
            cart && sumRow(`Sepet indirimi (${describeDiscount(cart)})`, `−${formatMoney(order.cart_discount_kurus ?? 0)}`, "discount"),
          )
        : null;
    // h() skips false values, so the optional parts can stay inline.
    const body = h(
      "div",
      {},
      h("h2", {}, `Sipariş No ${order.order_no}`),
      h("div", { class: "muted" }, formatDateTime(order.created_at)),
      h(
        "div",
        { class: "order-payment" },
        "Ödeme: ",
        paymentBadge(order.payment_type),
        // The current type is highlighted; a click on the other type asks first, then saves it.
        h(
          "div",
          { class: "segmented", title: "Ödeme türünü değiştir" },
          ...PAYMENT_TYPES.map((p) =>
            h(
              "button",
              {
                class: p === order.payment_type ? "btn btn-primary" : "btn",
                "aria-pressed": String(p === order.payment_type),
                onclick: () => run(() => changePayment(order, p)),
              },
              PAYMENT_LABELS[p],
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "order-note" },
        h("div", { class: `order-note-text${order.note ? "" : " muted"}` }, order.note ? `Not: ${order.note}` : "Not yok."),
        h("button", { class: "btn", onclick: () => run(() => editNote(order)) }, order.note ? "Notu değiştir" : "Not ekle"),
      ),
      order.cancelled_at && h("div", { class: "notice notice-error" }, `İptal edildi: ${formatDateTime(order.cancelled_at)}`),
      lines,
      sums,
      h("div", { class: `order-total${order.cancelled_at ? " struck" : ""}` }, "Toplam: ", h("strong", {}, formatMoney(order.total_kurus))),
      !!order.tip_kurus &&
        h(
          "div",
          { class: "order-sums" },
          sumRow("Bahşiş", `+${formatMoney(order.tip_kurus)}`, "tip"),
          sumRow("Tahsil edilen", formatMoney(order.total_kurus + order.tip_kurus)),
        ),
      h(
        "div",
        { class: "order-actions" },
        order.cancelled_at
          ? h("button", { class: "btn btn-danger-outline", onclick: () => run(() => remove(order)) }, "Siparişi Sil")
          : h("button", { class: "btn btn-danger", onclick: () => run(() => cancel(order)) }, "Siparişi İptal Et"),
      ),
    );
    detail.replaceChildren(body);
  }

  const el = h(
    "section",
    { class: "screen screen-orders" },
    h(
      "div",
      { class: "orders-left" },
      h(
        "div",
        { class: "toolbar" },
        h("label", { class: "row" }, "Gün: ", dayInput),
        h("button", { class: "btn", onclick: () => { dayInput.value = istanbulDay(); void run(load); } }, "Bugün"),
        h("button", { class: "btn", onclick: () => { dayInput.value = ""; void run(load); } }, "Son 200 sipariş"),
        h("label", { class: "row" }, "Ödeme: ", paymentSelect),
      ),
      summary,
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "table" },
          h("thead", {}, h("tr", {}, h("th", {}, "Sipariş"), h("th", {}, "Tarih"), h("th", {}, "Ödeme"), h("th", { class: "num" }, "Satır"), h("th", { class: "num" }, "Toplam"))),
          tbody,
        ),
      ),
    ),
    detail,
  );

  return { id: "satislar", el, show: () => run(load) };
}
