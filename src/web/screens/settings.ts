// Ayarlar: one form in section cards (Genel, Etiket tipleri with its preview, Yazıcı) plus Yedek and Güncelleme.
// The Kaydet bar stays at the top of the screen. Kaydet saves the settings and the label type that is open
// in the Etiket tipleri card.

import { BARCODE_MODE_NAMES, BARCODE_MODES, categoryFormatError, categoryPrefix, makeCategoryBarcode, maxCategoryCode, type BarcodeMode } from "../../shared/barcode";
import {
  HALF_DIRECTION_NAMES,
  HALF_DIRECTIONS,
  LABEL_LAYOUTS,
  LABEL_TYPE_LABELS,
  LABEL_TYPE_RANGES,
  LAYOUT_NAMES,
  MAX_LABEL_TYPE_NAME,
  hasDirection,
  labelTypeErrors,
  usesBarcodeHeight,
  type HalfDirection,
  type LabelLayout,
  type LabelType,
  type LabelTypeInput,
  type LabelTypeNumberKey,
} from "../../shared/labelTypes";
import {
  PRINTER_LANGUAGE_NAMES,
  PRINTER_LANGUAGES,
  SETTING_LABELS,
  SETTING_RANGES,
  settingsErrors,
  type NumericSettingKey,
  type PrinterLanguage,
  type Settings,
} from "../../shared/types";
import { api } from "../api";
import { getLabelTypes, getSettings, loadLabelTypes, setSettings } from "../state";
import { confirmDialog, errorMessage, h, openDialog, run, toast, type Screen } from "../ui";
import { createUpdatePanel } from "../updater";
import { labelPreview, labelTypeOption, printDirect, SAMPLE_PRODUCT } from "./labels";

/** [label type field, input step] */
const TYPE_FIELDS: [LabelTypeNumberKey, number][] = [
  ["width_mm", 0.5],
  ["height_mm", 0.5],
  ["paper_width_mm", 0.5],
  ["print_x_mm", 0.5],
  ["gap_mm", 0.5],
  ["margin_mm", 0.5],
  ["barcode_height_mm", 1],
  ["name_font_pt", 0.5],
  ["price_font_pt", 1],
  ["digits_font_pt", 0.5],
];
/** Number fields that a label type does not use. */
function hiddenFields(t: Pick<LabelTypeInput, "layout" | "direction">): LabelTypeNumberKey[] {
  const hidden: LabelTypeNumberKey[] = [];
  if (!usesBarcodeHeight(t)) hidden.push("barcode_height_mm");
  if (t.layout === "katlanir") hidden.push("digits_font_pt");
  return hidden;
}
const PRINTER_FIELDS: [NumericSettingKey, number][] = [
  ["print_density", 1],
  ["print_speed", 1],
  ["print_offset_x_mm", 0.5],
  ["print_offset_y_mm", 0.5],
];
const PPLA_FIELDS: [NumericSettingKey, number][] = [["ppla_head_width_mm", 1]];
const STOCK_FIELDS: [NumericSettingKey, number][] = [["low_stock_threshold", 1]];
const BARCODE_FIELDS: [NumericSettingKey, number][] = [
  ["category_main_digits", 1],
  ["category_sub_digits", 1],
  ["category_barcode_length", 1],
];
const NO_PRINTER = "";

type Input = HTMLInputElement | HTMLSelectElement;

export function createSettingsScreen(): Screen {
  const shopName = h("input", { class: "input", maxLength: 100 });
  const numbers = new Map<NumericSettingKey, HTMLInputElement>();
  const formError = h("div", { class: "form-error", role: "alert" });
  const versionText = h("div", {});
  const printerSelect = h("select", { class: "input" });
  const languageSelect = h(
    "select",
    { class: "input" },
    ...PRINTER_LANGUAGES.map((l) => h("option", { value: l }, PRINTER_LANGUAGE_NAMES[l])),
  );
  const barcodeMode = h("select", { class: "input" }, ...BARCODE_MODES.map((m) => h("option", { value: m }, BARCODE_MODE_NAMES[m])));
  const barcodeModeHint = h("p", { class: "muted small" });
  const rotate = h("input", { type: "checkbox" });
  const centerMedia = h("input", { type: "checkbox" });
  const printerStatus = h("div", { class: "muted small" });

  // Label type editor
  const typeSelect = h("select", { class: "input", "aria-label": "Düzenlenen etiket tipi" });
  const typeName = h("input", { class: "input", maxLength: MAX_LABEL_TYPE_NAME });
  const layoutSelect = h("select", { class: "input" }, ...LABEL_LAYOUTS.map((l) => h("option", { value: l }, LAYOUT_NAMES[l])));
  const directionSelect = h("select", { class: "input" }, ...HALF_DIRECTIONS.map((d) => h("option", { value: d }, HALF_DIRECTION_NAMES[d])));
  const typeNumbers = new Map<LabelTypeNumberKey, HTMLInputElement>();
  const showName = h("input", { type: "checkbox" });
  const showPrice = h("input", { type: "checkbox" });
  const showPriceError = h("div", { class: "field-error", role: "alert" });
  const preview = h("div", { class: "label-preview" });
  /** The label type open in the editor. */
  let editing: LabelType | null = null;
  let settingsDirty = false;
  let typeDirty = false;

  const numberInput = (min: number, max: number, step: number) => h("input", { class: "input input-number input-fill", type: "number", min, max, step });
  for (const [key, step] of [...PRINTER_FIELDS, ...PPLA_FIELDS, ...STOCK_FIELDS, ...BARCODE_FIELDS]) numbers.set(key, numberInput(...SETTING_RANGES[key], step));
  for (const [key, step] of TYPE_FIELDS) typeNumbers.set(key, numberInput(...LABEL_TYPE_RANGES[key], step));

  /** Error line under each checked input. Keys: "s.<setting>" and "t.<label type field>". */
  const fieldErrors = new Map<string, { input: Input; error: HTMLElement }>();
  const errorLine = (key: string, input: Input) => {
    const error = h("div", { class: "field-error", role: "alert" });
    fieldErrors.set(key, { input, error });
    return error;
  };
  const field = (text: string, input: Input, key: string, compact = true) =>
    h("label", { class: compact ? "field field-compact" : "field" }, h("span", {}, text), input, errorLine(key, input));
  const settingField = ([key]: [NumericSettingKey, number]) => field(SETTING_LABELS[key], numbers.get(key)!, `s.${key}`);
  const typeFieldEls = new Map<LabelTypeNumberKey, HTMLElement>();
  const typeField = ([key]: [LabelTypeNumberKey, number]) => {
    const el = field(LABEL_TYPE_LABELS[key], typeNumbers.get(key)!, `t.${key}`);
    typeFieldEls.set(key, el);
    return el;
  };

  const saveButton = h("button", { type: "submit", class: "btn btn-primary" }, "Kaydet");
  const dirtyText = h("span", { class: "muted small" });
  const testButton = h("button", { type: "button", class: "btn", onclick: () => run(testPrint) }, "Kaydet ve deneme etiketi yazdır");
  const newTypeButton = h("button", { type: "button", class: "btn", onclick: () => run(newType) }, "Yeni tip");
  const deleteTypeButton = h("button", { type: "button", class: "btn btn-danger-outline", onclick: () => run(deleteType) }, "Sil");
  const pplaBlock = h(
    "div",
    { class: "ppla-block" },
    h("label", { class: "check" }, centerMedia, " Rulo yazıcıda ortada duruyor (Argox)"),
    h("div", { class: "fields-grid" }, ...PPLA_FIELDS.map(settingField)),
    h(
      "p",
      { class: "muted small" },
      "PPLA'da etiket genişliği komutu yoktur. Rulo ortadaysa Tezgah görüntüyü kafanın ortasına kaydırır. Baskı sola veya sağa kayıksa önce bu kutuyu deneyin, sonra Sağa kaydır ile ince ayar yapın. OS-214EX için kafa genişliği 108 mm.",
    ),
  );

  function markDirty() {
    dirtyText.textContent = settingsDirty || typeDirty ? "Kaydedilmemiş değişiklik var." : "";
  }

  /** Marks invalid fields; returns true when the form can be saved. */
  function checkForm(s: Settings, t: LabelTypeInput | null): boolean {
    const errors: Record<string, string | undefined> = {};
    for (const [key, message] of Object.entries(settingsErrors(s))) errors[`s.${key}`] = message;
    if (t) for (const [key, message] of Object.entries(labelTypeErrors(t))) errors[`t.${key}`] = message;
    for (const [key, { input, error }] of fieldErrors) {
      const message = errors[key] ?? "";
      error.textContent = message;
      input.classList.toggle("invalid", !!message);
      input.setAttribute("aria-invalid", message ? "true" : "false");
    }
    const ok = Object.values(errors).every((m) => !m);
    saveButton.disabled = !ok;
    testButton.disabled = !ok;
    newTypeButton.disabled = !ok;
    return ok;
  }

  /** Fills the printer list; the saved printer stays selectable even when Windows does not list it now. */
  async function loadPrinters(selected: string) {
    printerStatus.textContent = "Yazıcılar okunuyor…";
    let names: string[] = [];
    try {
      const list = await api.printers();
      names = list.printers;
      printerStatus.textContent = names.length ? `${names.length} yazıcı bulundu.` : "Bilgisayarda yazıcı bulunamadı.";
    } catch (e) {
      printerStatus.textContent = errorMessage(e);
    }
    const options = [h("option", { value: NO_PRINTER }, "Yazıcı yok: tarayıcının yazdırma penceresi kullanılır")];
    for (const name of names) options.push(h("option", { value: name }, name));
    if (selected && !names.includes(selected)) options.push(h("option", { value: selected }, `${selected} (şu an bulunamadı)`));
    printerSelect.replaceChildren(...options);
    printerSelect.value = selected;
  }

  function fill(s: Settings) {
    shopName.value = s.shop_name;
    for (const [key, input] of numbers) input.value = String(s[key]);
    rotate.checked = s.print_rotate_180;
    centerMedia.checked = s.ppla_center_media;
    languageSelect.value = s.printer_language;
    barcodeMode.value = s.barcode_mode;
    showLanguageFields();
    showBarcodeModeHint();
  }

  function showBarcodeModeHint() {
    const byCategory = barcodeMode.value === "category";
    barcodeFields.hidden = !byCategory;
    const f = {
      main_digits: readNumber(numbers.get("category_main_digits")!),
      sub_digits: readNumber(numbers.get("category_sub_digits")!),
      length: readNumber(numbers.get("category_barcode_length")!),
    };
    const ok = !categoryFormatError(f);
    const example = (main: number, sub: number | null) => makeCategoryBarcode(categoryPrefix(f, main, sub), 1, f.length);
    barcodeModeHint.textContent = !byCategory
      ? "Standart: 2 ile başlayan 13 haneli mağaza içi barkod (EAN-13)."
      : "Kategori bazlı: ana kategori no + alt kategori no (yoksa sıfır) + sıfırlar + ürün no." +
        (ok
          ? ` Örnek: Takı 1 / Küpe 1, ilk ürün → ${example(1, 1)}. Çanta 2, ilk ürün → ${example(2, null)}.` +
            ` En çok ${maxCategoryCode(f.main_digits)} ana kategori, her birinde ${maxCategoryCode(f.sub_digits)} alt kategori.`
          : "") +
        " Numaraları Yönetim → Kategoriler ekranında verin. Haneleri ilk üründen önce seçin: sonra değiştirirseniz eski barkodlar eski düzende kalır.";
  }


  function showLanguageFields() {
    pplaBlock.hidden = languageSelect.value !== "ppla";
  }

  /** Opens a label type in the editor. */
  function fillType(t: LabelType | null) {
    editing = t;
    typeSelect.replaceChildren(...getLabelTypes().map(labelTypeOption));
    if (!t) return;
    typeSelect.value = String(t.id);
    typeName.value = t.name;
    layoutSelect.value = t.layout;
    directionSelect.value = t.direction;
    for (const [key, input] of typeNumbers) input.value = String(t[key]);
    showName.checked = t.show_name;
    showPrice.checked = t.show_price;
    showLayoutFields();
    deleteTypeButton.disabled = getLabelTypes().length <= 1;
    typeDirty = false;
  }

  function showLayoutFields() {
    const layout = layoutSelect.value as LabelLayout;
    const hidden = hiddenFields({ layout, direction: directionSelect.value as HalfDirection });
    for (const [key, el] of typeFieldEls) el.hidden = hidden.includes(key);
    directionField.hidden = !hasDirection(layout);
  }

  function readForm(): Settings {
    const s: Settings = {
      ...getSettings(),
      shop_name: shopName.value.trim(),
      printer_name: printerSelect.value,
      printer_language: languageSelect.value as PrinterLanguage,
      barcode_mode: barcodeMode.value as BarcodeMode,
      print_rotate_180: rotate.checked,
      ppla_center_media: centerMedia.checked,
    };
    // An empty box is NaN, so it fails the check instead of becoming 0.
    for (const [key, input] of numbers) s[key] = readNumber(input);
    return s;
  }

  function readType(): LabelTypeInput | null {
    if (!editing) return null;
    const t: LabelTypeInput = {
      ...editing,
      name: typeName.value.trim(),
      layout: layoutSelect.value as LabelLayout,
      direction: directionSelect.value as HalfDirection,
      show_name: showName.checked,
      show_price: showPrice.checked,
    };
    for (const [key, input] of typeNumbers) t[key] = readNumber(input);
    return t;
  }

  /** Saves the settings and the open label type. Returns the saved label type. */
  async function saveForm(): Promise<LabelType | null> {
    const t = readType();
    let saved: LabelType | null = null;
    if (editing && t) saved = await api.updateLabelType(editing.id, t);
    setSettings(await api.saveSettings(readForm()));
    await loadLabelTypes();
    if (saved) fillType(saved);
    settingsDirty = typeDirty = false;
    markDirty();
    return saved;
  }

  /** Saves the form, then prints one sample label of the open label type to the chosen printer. */
  async function testPrint() {
    formError.textContent = "";
    if (!printerSelect.value) {
      formError.textContent = "Deneme için önce bir yazıcı seçin.";
      return;
    }
    try {
      const type = await saveForm();
      if (!type) throw new Error("Önce bir etiket tipi seçin.");
      await printDirect([{ product: SAMPLE_PRODUCT, copies: 1 }], type);
      toast(`Deneme etiketi yazıcıya gönderildi (${type.name}).`, "success");
      renderPreview();
    } catch (err) {
      formError.textContent = errorMessage(err);
    }
  }

  /** Adds a new label type: a copy of the values in the editor (the open type itself is not changed). */
  async function newType() {
    const t = readType();
    if (!t) return;
    const names = new Set(getLabelTypes().map((x) => x.name.toLocaleLowerCase("tr")));
    let name = `${t.name} (kopya)`.slice(0, MAX_LABEL_TYPE_NAME);
    for (let i = 2; names.has(name.toLocaleLowerCase("tr")); i++) name = `${t.name} (kopya ${i})`.slice(0, MAX_LABEL_TYPE_NAME);
    const created = await api.createLabelType({ ...t, name });
    await loadLabelTypes();
    fillType(created);
    markDirty();
    renderPreview();
    typeName.focus();
    toast(`Yeni etiket tipi eklendi: ${created.name}. Adını ve ölçülerini değiştirip Kaydet'e basın.`, "success");
  }

  async function deleteType() {
    if (!editing) return;
    if (!(await confirmDialog(`"${editing.name}" etiket tipi silinsin mi?`, "Sil"))) return;
    await api.deleteLabelType(editing.id);
    const [types, settings] = await Promise.all([loadLabelTypes(), api.settings()]);
    setSettings(settings);
    fillType(types.find((t) => t.id === settings.label_type_id) ?? types[0] ?? null);
    markDirty();
    renderPreview();
    toast("Etiket tipi silindi.", "success");
  }

  async function switchType() {
    const next = getLabelTypes().find((t) => t.id === Number(typeSelect.value)) ?? null;
    if (typeDirty && editing && !(await confirmDialog("Bu etiket tipindeki kaydedilmemiş değişiklikler kaybolacak. Devam edilsin mi?", "Devam et"))) {
      typeSelect.value = String(editing.id);
      return;
    }
    fillType(next);
    markDirty();
    renderPreview();
  }
  typeSelect.addEventListener("change", () => run(switchType));

  /** Checks the form and shows a live preview of the values (not yet saved). */
  function renderPreview() {
    const s = readForm();
    const t = readType();
    const ok = checkForm(s, t);
    showPriceError.textContent = fieldErrors.get("t.show_price")?.error.textContent ?? "";
    preview.replaceChildren(
      h("div", { class: "muted small" }, "Önizleme (gerçek boyut)"),
      !t
        ? h("div", { class: "form-error" }, "Etiket tipi yok.")
        : ok
          ? labelPreview(SAMPLE_PRODUCT, t, s)
          : h("div", { class: "form-error" }, "Önizleme için kırmızı işaretli alanları düzeltin."),
    );
  }

  async function save(e: Event) {
    e.preventDefault();
    formError.textContent = "";
    if (!checkForm(readForm(), readType())) return;
    try {
      await saveForm();
      toast("Ayarlar kaydedildi.", "success");
      renderPreview();
    } catch (err) {
      formError.textContent = errorMessage(err);
    }
  }

  const card = (title: string, cls: string, ...children: (Node | string | false)[]) =>
    h("section", { class: `settings-card ${cls}` }, h("h2", {}, title), ...children);

  const barcodeFields = h("div", { class: "fields-grid" }, ...BARCODE_FIELDS.map(settingField));
  const general = card(
    "Genel",
    "card-general",
    h("label", { class: "field" }, h("span", {}, "Dükkan adı"), shopName, errorLine("s.shop_name", shopName)),
    ...STOCK_FIELDS.map(settingField),
    h("p", { class: "muted small" }, "Stoğu bu sayı veya daha az olan ürünler Azalan Stok ekranında listelenir."),
    field("Barkod sistemi (Barkod oluştur)", barcodeMode, "s.barcode_mode", false),
    barcodeFields,
    barcodeModeHint,
  );

  const directionField = field("Yön (her yarımda barkod ve fiyat)", directionSelect, "t.direction");
  // The show_price error line is shown under the check boxes (a check box has no room for it).
  fieldErrors.set("t.show_price", { input: showPrice, error: h("div", {}) });
  const label = card(
    "Etiket tipleri",
    "card-label",
    h("p", { class: "muted small" }, "Her rulo için bir etiket tipi kaydedin. Etiket ekranında yazdırmadan önce tipi seçersiniz."),
    h("div", { class: "row" }, typeSelect, newTypeButton, deleteTypeButton),
    h(
      "div",
      { class: "label-settings" },
      h(
        "div",
        {},
        h(
          "div",
          { class: "fields-grid" },
          field("Tipin adı", typeName, "t.name"),
          field("Düzen", layoutSelect, "t.layout"),
          directionField,
          ...TYPE_FIELDS.map(typeField),
        ),
        h("div", { class: "row checks" }, h("label", { class: "check" }, showName, " Ürün adını göster"), h("label", { class: "check" }, showPrice, " Fiyatı göster")),
        showPriceError,
        h(
          "p",
          { class: "muted small" },
          "Kuyruklu takı etiketi: Etiket genişliği basılan kısımdır (iki yarım birlikte). Rulo genişliği arka kağıdın tüm genişliğidir (kuyruk dahil). Basılan kısım soldaysa soldan uzaklık 0 olur.",
        ),
      ),
      preview,
    ),
  );

  const printer = card(
    "Yazıcı",
    "card-printer",
    h(
      "p",
      { class: "muted small" },
      "Yazıcı seçilirse Yazdır düğmesi etiketleri pencere açmadan doğrudan yazıcıya gönderir. Yazıcının dilini seçin: Xprinter ve TSC için TSPL, Argox için PPLA.",
    ),
    h(
      "label",
      { class: "field" },
      h("span", {}, "Etiket yazıcısı"),
      h("div", { class: "row" }, printerSelect, h("button", { type: "button", class: "btn", onclick: () => run(() => loadPrinters(printerSelect.value)) }, "Yenile")),
    ),
    printerStatus,
    field("Yazıcı dili", languageSelect, "s.printer_language", false),
    h("div", { class: "fields-grid" }, ...PRINTER_FIELDS.map(settingField)),
    h("label", { class: "check" }, rotate, " Etiketi 180° çevir (baskı ters çıkıyorsa)"),
    pplaBlock,
    h("div", { class: "row" }, testButton),
  );

  const restoreInput = h("input", { type: "file", accept: ".db", hidden: true });
  const restoreButton = h("button", { type: "button", class: "btn btn-danger-outline", onclick: () => restoreInput.click() }, "Yedekten geri yükle");
  restoreInput.addEventListener("change", () => run(restoreBackup));

  /** Replaces all data with the chosen backup file, then reloads the page (lists and settings change). */
  async function restoreBackup() {
    const file = restoreInput.files?.[0];
    restoreInput.value = ""; // the same file can be chosen again
    if (!file) return;
    const ok = await confirmDialog(
      `"${file.name}" yedeği geri yüklensin mi? Şu anki tüm ürünler, satışlar, kategoriler ve ayarlar silinir. Yerlerine bu yedektekiler gelir. Program önce şu anki verilerin bir yedeğini alır.`,
      "Geri yükle",
    );
    if (!ok) return;
    restoreButton.disabled = true;
    restoreButton.textContent = "Geri yükleniyor…";
    try {
      const result = await api.restoreBackup(file);
      await openDialog<true>((close) => [
        h("p", { class: "dialog-message" }, `Yedek geri yüklendi: ${result.products} ürün, ${result.orders} satış.`),
        h("p", { class: "muted small" }, `Önceki veriler bu dosyaya kaydedildi: data\\backups\\${result.backup}`),
        h("p", { class: "muted small" }, "Başka bir Tezgah penceresi açıksa onu kapatıp yeniden açın."),
        h("div", { class: "dialog-actions" }, h("button", { type: "button", class: "btn btn-primary", autofocus: true, onclick: () => close(true) }, "Tamam")),
      ]);
      location.reload();
    } finally {
      restoreButton.disabled = false;
      restoreButton.textContent = "Yedekten geri yükle";
    }
  }

  const system = card(
    "Yedek ve güncelleme",
    "card-system",
    h("p", { class: "muted small" }, "Veritabanının şu anki hâlini bilgisayarınıza indirir. Ürün fotoğrafları da yedeğin içindedir."),
    h("a", { class: "btn", href: "/api/backup", download: "" }, "Veritabanı yedeği indir"),
    h(
      "p",
      { class: "muted small" },
      "Yedekten geri yükle: bir yedek dosyası (.db) seçin. Şu anki tüm veriler yedektekilerle değişir. Program önce şu anki verilerin bir yedeğini data\\backups klasörüne kaydeder.",
    ),
    restoreButton,
    restoreInput,
    h("hr", {}),
    versionText,
    createUpdatePanel(),
  );

  const form = h(
    "form",
    { class: "settings-page", novalidate: true, onsubmit: save },
    h("div", { class: "settings-bar" }, h("h2", {}, "Ayarlar"), dirtyText, formError, saveButton),
    h("div", { class: "settings-grid" }, general, label, printer, system),
  );

  // The update panel and backup link are not settings: their clicks do not mark the form as changed.
  // The label type list is not a value either: choosing another type is handled by switchType.
  const onEdit = (isType: boolean) => (e: Event) => {
    if (e.target === typeSelect) return;
    if (isType) typeDirty = true;
    else settingsDirty = true;
    if (e.target === layoutSelect || e.target === directionSelect) showLayoutFields();
    if (e.target === languageSelect) showLanguageFields();
    if (e.target === barcodeMode || BARCODE_FIELDS.some(([key]) => e.target === numbers.get(key))) showBarcodeModeHint();
    markDirty();
    renderPreview();
  };
  for (const part of [general, printer]) {
    part.addEventListener("input", onEdit(false));
    part.addEventListener("change", onEdit(false));
  }
  label.addEventListener("input", onEdit(true));
  label.addEventListener("change", onEdit(true));
  const el = h("section", { class: "screen screen-settings" }, form);

  return {
    id: "ayarlar",
    el,
    show: () =>
      run(async () => {
        const [settings, types] = await Promise.all([api.settings(), loadLabelTypes()]);
        setSettings(settings);
        versionText.textContent = `Kurulu sürüm: ${(await api.health()).version}`;
        fill(settings);
        fillType(types.find((t) => t.id === settings.label_type_id) ?? types[0] ?? null);
        settingsDirty = typeDirty = false;
        markDirty();
        renderPreview();
        await loadPrinters(settings.printer_name);
      }),
  };
}

function readNumber(input: HTMLInputElement): number {
  return input.value.trim() === "" ? Number.NaN : Number(input.value.replace(",", "."));
}
