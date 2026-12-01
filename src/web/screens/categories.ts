// Kategoriler (under Yönetim): add, rename and delete categories and their sub categories (one level),
// give each one a barcode number for "Kategori bazlı" barcodes, and turn the two-price
// (empty / with helium) pricing on or off for each one.

import { categoryPrefix, isCategoryCode, makeCategoryBarcode, maxCategoryCode } from "../../shared/barcode";
import { categoryCodeFormat, type Category, type CategoryInput } from "../../shared/types";
import { categoryNameError, MAX_CATEGORY_LENGTH } from "../../shared/validate";
import { api } from "../api";
import { getCategories, getSettings, loadCategories } from "../state";
import { confirmDialog, errorMessage, h, openDialog, run, toast, type Screen } from "../ui";

const MAIN = "";

/** Opens the form for a new category (optionally under a main category) or for an existing one. */
function openCategoryForm(opts: { category?: Category; parentId?: number | null } = {}): Promise<Category | null> {
  const { category } = opts;
  const all = getCategories();
  return openDialog<Category>((close) => {
    const name = h("input", { class: "input", maxLength: MAX_CATEGORY_LENGTH, autocomplete: "off", value: category?.name ?? "" });
    const helium = h("input", { type: "checkbox", checked: category?.helium_pricing === 1 });
    // A category with sub categories stays a main category: only one level.
    const parentChoices = all.filter((c) => c.parent_id === null && c.id !== category?.id);
    const parent = h(
      "select",
      { class: "input", disabled: !!category && category.sub_count > 0 },
      h("option", { value: MAIN }, "Yok (ana kategori)"),
      ...parentChoices.map((c) => h("option", { value: String(c.id) }, c.name)),
    );
    parent.value = String(category ? (category.parent_id ?? MAIN) : (opts.parentId ?? MAIN));
    const code = h("input", { class: "input input-number", type: "number", min: 1, step: 1, inputMode: "numeric", autocomplete: "off" });
    const codeError = h("div", { class: "field-error", role: "alert" });
    const prefixText = h("div", { class: "muted small" });
    const nameError = h("div", { class: "field-error", role: "alert" });
    const formError = h("div", { class: "form-error", role: "alert" });
    const saveButton = h("button", { type: "submit", class: "btn btn-primary" }, "Kaydet");
    const format = categoryCodeFormat(getSettings());

    const parentId = () => (parent.value === MAIN ? null : Number(parent.value));
    const digits = () => (parentId() === null ? format.main_digits : format.sub_digits);
    const siblings = () => all.filter((c) => c.parent_id === parentId() && c.id !== category?.id);
    /** null = empty box (no number), NaN = not a whole number. */
    const readCode = (): number | null => (code.value.trim() === "" ? null : Number(code.value));

    /** Sets the number for the chosen main category: the kept number when it is free, else the first free one. */
    function fillCode(keep: number | null) {
      const used = new Set(siblings().map((c) => c.code));
      let wanted: number | null = keep !== null && isCategoryCode(keep, digits()) && !used.has(keep) ? keep : null;
      for (let n = 1; wanted === null && n <= maxCategoryCode(digits()); n++) if (!used.has(n)) wanted = n;
      code.max = String(maxCategoryCode(digits()));
      code.value = wanted === null ? "" : String(wanted);
      checkCode();
    }

    /** Shows the error of the number, or the barcodes it gives. Returns the error text. */
    function checkCode(): string | null {
      const n = readCode();
      const pid = parentId();
      const main = pid === null ? null : all.find((c) => c.id === pid);
      const taken = n === null ? undefined : siblings().find((c) => c.code === n);
      const error =
        n !== null && !isCategoryCode(n, digits())
          ? `1 ile ${maxCategoryCode(digits())} arasında bir tam sayı yazın (Ayarlar'da ${digits()} hane).`
          : taken
            ? `Bu numara "${taken.full_name}" kategorisinde kullanılıyor.`
            : null;
      codeError.textContent = error ?? "";
      code.classList.toggle("invalid", !!error);
      if (error) prefixText.textContent = "";
      else if (n === null) prefixText.textContent = "Numara yoksa bu kategori için kategori bazlı barkod oluşturulamaz.";
      else if (main && !main.prefix) prefixText.textContent = `"${main.name}" kategorisinin numarası yok. Önce ona bir numara verin.`;
      else {
        const prefix = main ? categoryPrefix(format, main.code!, n) : categoryPrefix(format, n);
        prefixText.textContent = `Bu kategorinin barkodları: ${makeCategoryBarcode(prefix, 1, format.length)}, ${makeCategoryBarcode(prefix, 2, format.length)}…`;
      }
      return error;
    }

    parent.addEventListener("change", () => fillCode(category && parentId() === category.parent_id ? category.code : null));
    code.addEventListener("input", checkCode);
    fillCode(category ? category.code : null);
    // An existing category without a number keeps it empty until the user types one.
    if (category && category.code === null) {
      code.value = "";
      checkCode();
    }

    async function save(e: Event) {
      e.preventDefault();
      formError.textContent = "";
      const error = categoryNameError(name.value.trim());
      nameError.textContent = error ?? "";
      name.classList.toggle("invalid", !!error);
      if (error) return name.focus();
      if (checkCode()) return code.focus();
      const input: CategoryInput = {
        name: name.value.trim(),
        helium_pricing: helium.checked,
        parent_id: parentId(),
        code: readCode(),
      };
      // Turning helium pricing off clears the helium price of the products in the category.
      if (category?.helium_pricing && !helium.checked && category.product_count > 0) {
        const ok = await confirmDialog(
          `"${category.name}" kategorisindeki ${category.product_count} ürünün helyumlu fiyatı silinecek. Devam edilsin mi?`,
          "Evet, devam et",
        );
        if (!ok) return;
      }
      saveButton.disabled = true;
      try {
        close(category ? await api.updateCategory(category.id, input) : await api.createCategory(input));
      } catch (err) {
        formError.textContent = errorMessage(err);
      } finally {
        saveButton.disabled = false;
      }
    }

    const title = category ? "Kategoriyi Düzenle" : parent.value === MAIN ? "Yeni Kategori" : "Yeni Alt Kategori";
    setTimeout(() => name.focus(), 0);
    return [
      h(
        "form",
        { class: "form", novalidate: true, onsubmit: save },
        h("h2", {}, title),
        h("label", { class: "field" }, h("span", {}, "Kategori adı"), name, nameError),
        h(
          "label",
          { class: "field" },
          h("span", {}, "Üst kategori"),
          parent,
          category && category.sub_count > 0 && h("div", { class: "muted small" }, "Alt kategorisi olan bir kategori ana kategori olarak kalır."),
        ),
        h("label", { class: "field" }, h("span", {}, "Barkod numarası (boş = numara yok)"), code, codeError, prefixText),
        h("label", { class: "check" }, helium, " Boş ve helyumlu olarak iki satış fiyatı var (balon gibi)"),
        h("div", { class: "muted small" }, "Bu seçenek açıksa ürün formunda ikinci fiyat sorulur. Satışta ürünün yanında \"Helyumlu\" kutusu çıkar."),
        formError,
        h("div", { class: "dialog-actions" }, h("button", { type: "button", class: "btn", onclick: () => close(null) }, "Vazgeç"), saveButton),
      ),
    ];
  });
}

export function createCategoriesScreen(): Screen {
  const tbody = h("tbody");
  const modeText = h("p", { class: "muted small" });

  async function load() {
    render(await loadCategories());
  }

  async function add(parentId: number | null = null) {
    const created = await openCategoryForm({ parentId });
    if (!created) return;
    toast(`"${created.full_name}" kategorisi eklendi.`, "success");
    await load();
  }

  async function edit(category: Category) {
    if (!(await openCategoryForm({ category }))) return;
    toast("Kategori kaydedildi.", "success");
    await load();
  }

  async function remove(category: Category) {
    if (!(await confirmDialog(`"${category.full_name}" kategorisi silinsin mi?`, "Evet, sil"))) return;
    await api.deleteCategory(category.id);
    toast("Kategori silindi.", "success");
    await load();
  }

  function render(categories: Category[]) {
    modeText.textContent =
      getSettings().barcode_mode === "category"
        ? `Barkod sistemi: Kategori bazlı (${getSettings().category_barcode_length} hane). "Barkod no" sütunu barkodun kategori kısmıdır.`
        : "Barkod sistemi: Standart. Kategori numaraları yalnızca Ayarlar'da \"Kategori bazlı\" seçilirse kullanılır.";
    tbody.replaceChildren(
      ...categories.map((c) => {
        const sub = c.parent_id !== null;
        const blocked = c.product_count > 0 ? "Kategoride ürün var" : c.sub_count > 0 ? "Kategorinin alt kategorileri var" : "";
        return h(
          "tr",
          { class: sub ? "row-sub" : "" },
          h("td", { class: sub ? "cat-sub" : "strong" }, sub ? `↳ ${c.name}` : c.name),
          h("td", { class: "num" }, c.prefix ?? h("span", { class: "muted" }, "—")),
          h("td", {}, c.helium_pricing ? "Boş / helyumlu (iki fiyat)" : h("span", { class: "muted" }, "Tek fiyat")),
          h("td", { class: "num" }, c.product_count),
          h(
            "td",
            { class: "actions" },
            !sub && h("button", { class: "btn", onclick: () => run(() => add(c.id)) }, "Alt kategori ekle"),
            h("button", { class: "btn", onclick: () => run(() => edit(c)) }, "Düzenle"),
            h("button", { class: "btn btn-danger-outline", disabled: !!blocked, title: blocked, onclick: () => run(() => remove(c)) }, "Sil"),
          ),
        );
      }),
    );
    if (categories.length === 0) tbody.append(h("tr", {}, h("td", { colSpan: 5, class: "empty" }, "Henüz kategori yok. \"Yeni Kategori\" ile ekleyin.")));
  }

  const el = h(
    "section",
    { class: "screen screen-categories" },
    h("div", { class: "toolbar" }, h("button", { class: "btn btn-primary", onclick: () => run(() => add()) }, "Yeni Kategori")),
    modeText,
    h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        { class: "table" },
        h(
          "thead",
          {},
          h("tr", {}, h("th", {}, "Kategori"), h("th", { class: "num" }, "Barkod no"), h("th", {}, "Fiyat"), h("th", { class: "num" }, "Ürün sayısı"), h("th", {}, "")),
        ),
        tbody,
      ),
    ),
    h(
      "p",
      { class: "muted small" },
      "Ürünün kategorisi Ürünler ekranında, ürünü düzenlerken seçilir. İçinde ürün veya alt kategori olan kategori silinemez. Bir numarayı değiştirmek kayıtlı barkodları değiştirmez.",
    ),
  );

  return { id: "kategoriler", el, show: () => run(load) };
}
