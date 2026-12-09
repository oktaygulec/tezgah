// Thin fetch wrapper: every failure becomes an ApiError with a Turkish message.

import type {
  Category,
  CategoryInput,
  ImportResult,
  NewOrder,
  NewOrderLine,
  Order,
  OrderWithLines,
  PaymentType,
  Product,
  ProductInput,
  Settings,
  HealthResponse,
  LowStockItem,
  SalesReport,
  PrinterList,
  PrintLabelInput,
  UpdateInfo,
  PriceBatch,
  PriceBatchResult,
  PriceUndoResult,
  RestoreResult,
} from "../shared/types";
import type { PriceChange } from "../shared/bulkPrice";
import type { Discount } from "../shared/discount";
import type { LabelType, LabelTypeInput } from "../shared/labelTypes";
import type { StockMode, StockMovement } from "../shared/stock";
import type { PeriodKind } from "../shared/report";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown, rawBody?: string | Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : rawBody instanceof Blob ? { "Content-Type": rawBody.type } : undefined,
      body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiError(0, "Sunucuya bağlanılamadı. Tezgah penceresi açık mı?");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(res.status, `Sunucudan beklenmeyen yanıt (${res.status}).`);
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string })?.error ?? `Sunucu hatası (${res.status}).`);
  }
  return data as T;
}

export const api = {
  products: () => request<Product[]>("GET", "/api/products"),
  productByBarcode: (barcode: string) =>
    request<Product>("GET", `/api/products/by-barcode/${encodeURIComponent(barcode)}`),
  createProduct: (input: ProductInput, initialStock = 0) =>
    request<Product>("POST", "/api/products", { ...input, stock_qty: initialStock }),
  adjustStock: (id: number, body: { mode: StockMode; quantity: number; note: string }) =>
    request<Product>("POST", `/api/products/${id}/stock`, body),
  stockMovements: (id: number) => request<StockMovement[]>("GET", `/api/products/${id}/stock`),
  lowStock: () => request<LowStockItem[]>("GET", "/api/stock/low"),
  /** With a payment type, the report counts only orders of that type (see SalesReport.payment). */
  salesReport: (period: PeriodKind, date: string, payment?: PaymentType) =>
    request<SalesReport>("GET", `/api/reports/sales?period=${period}&date=${date}${payment ? `&payment=${payment}` : ""}`),
  receiveStock: (lines: { product_id: number; quantity: number }[], note: string) =>
    request<{ products: number; pieces: number }>("POST", "/api/stock/receive", { lines, note }),
  updateProduct: (id: number, input: ProductInput) => request<Product>("PUT", `/api/products/${id}`, input),
  deleteProduct: (id: number) => request<{ ok: true }>("DELETE", `/api/products/${id}`),
  setFavorite: (id: number, favorite: boolean) => request<Product>("PUT", `/api/products/${id}/favorite`, { favorite }),
  uploadImage: (id: number, image: Blob) => request<Product>("PUT", `/api/products/${id}/image`, undefined, image),
  deleteImage: (id: number) => request<Product>("DELETE", `/api/products/${id}/image`),
  applyPriceChanges: (changes: PriceChange[], description: string) =>
    request<PriceBatchResult>("POST", "/api/prices/bulk", { changes, description }),
  lastPriceBatch: () => request<PriceBatch | null>("GET", "/api/prices/bulk/last"),
  undoPriceBatch: (id: number) => request<PriceUndoResult>("POST", `/api/prices/bulk/${id}/undo`),
  categories: () => request<Category[]>("GET", "/api/categories"),
  createCategory: (input: CategoryInput) => request<Category>("POST", "/api/categories", input),
  updateCategory: (id: number, input: CategoryInput) => request<Category>("PUT", `/api/categories/${id}`, input),
  deleteCategory: (id: number) => request<{ ok: true }>("DELETE", `/api/categories/${id}`),
  nextBarcode: (categoryId: number | null) =>
    request<{ barcode: string }>("GET", `/api/barcode/next${categoryId === null ? "" : `?category_id=${categoryId}`}`),
  importCsv: (text: string) => request<ImportResult>("POST", "/api/products/import", undefined, text),
  orders: (day?: string, payment?: PaymentType) => {
    const q = new URLSearchParams();
    if (day) q.set("day", day);
    if (payment) q.set("payment", payment);
    const qs = q.toString();
    return request<Order[]>("GET", qs ? `/api/orders?${qs}` : "/api/orders");
  },
  order: (id: number) => request<OrderWithLines>("GET", `/api/orders/${id}`),
  deleteOrder: (id: number) => request<{ ok: true }>("DELETE", `/api/orders/${id}`),
  cancelOrder: (id: number) => request<OrderWithLines>("POST", `/api/orders/${id}/cancel`),
  /** Corrects the payment type of a saved order. Works for old orders without a type too. */
  updateOrderPayment: (id: number, payment_type: PaymentType) =>
    request<OrderWithLines>("PUT", `/api/orders/${id}/payment`, { payment_type }),
  /** Changes the note of a saved order. Null or an empty note removes it. */
  updateOrderNote: (id: number, note: string | null) => request<OrderWithLines>("PUT", `/api/orders/${id}/note`, { note }),
  /** The server prices the order and computes the discounts and the total itself. */
  createOrder: (
    lines: NewOrderLine[],
    payment_type: PaymentType,
    cart_discount: Discount | null = null,
    tip_kurus: number | null = null,
    note: string | null = null,
  ) => request<OrderWithLines>("POST", "/api/orders", { lines, payment_type, cart_discount, tip_kurus, note } satisfies NewOrder),
  settings: () => request<Settings>("GET", "/api/settings"),
  saveSettings: (s: Settings) => request<Settings>("PUT", "/api/settings", s),
  /** Remembers the label type chosen on Etiket; the other settings stay as they are on the server. */
  chooseLabelType: (id: number) => request<Settings>("PUT", "/api/settings", { label_type_id: id }),
  printers: () => request<PrinterList>("GET", "/api/printers"),
  /** Prints on the chosen printer; the label type gives the roll size and gap. */
  print: (labels: PrintLabelInput[], labelTypeId: number) =>
    request<{ ok: true; count: number }>("POST", "/api/print", { labels, label_type_id: labelTypeId }),
  labelTypes: () => request<LabelType[]>("GET", "/api/label-types"),
  createLabelType: (input: LabelTypeInput) => request<LabelType>("POST", "/api/label-types", input),
  updateLabelType: (id: number, input: LabelTypeInput) => request<LabelType>("PUT", `/api/label-types/${id}`, input),
  deleteLabelType: (id: number) => request<{ ok: true }>("DELETE", `/api/label-types/${id}`),
  /** Replaces all data with a backup file (.db). The server saves the current data first. */
  restoreBackup: (file: File) =>
    request<RestoreResult>("POST", "/api/restore", undefined, file.slice(0, file.size, "application/octet-stream")),
  health: () => request<HealthResponse>("GET", "/api/health"),
  checkUpdate: () => request<UpdateInfo>("GET", "/api/update"),
  installUpdate: () => request<{ ok: true; version: string }>("POST", "/api/update"),
};

/** Looks up a barcode; null when it is not registered. Other errors are thrown. */
export async function findProduct(barcode: string): Promise<Product | null> {
  try {
    return await api.productByBarcode(barcode);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}
