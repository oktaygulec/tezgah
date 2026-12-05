# Tezgah

A small offline shop app: products, barcode labels on a thermal printer, price check, and sale orders.
On Windows it ships as one portable `Tezgah.exe`: an Electron window with the Bun server inside as a
helper process. The server listens on `127.0.0.1` only. The data stays in a `data/` folder beside
`Tezgah.exe`. No installer, no browser and no console window.

Shop users: see [KULLANIM.md](KULLANIM.md) (Turkish).

## Requirements

- [Bun](https://bun.sh) 1.4 or newer.
- Node.js 22 or newer (electron-builder runs on Node).
- `cd electron && bun install && node node_modules/electron/install.js` once (Bun does not run Electron's install script).

## Commands

| Task | Command |
| --- | --- |
| Install dependencies | `bun install` |
| Run in dev (data goes to `./data/`) | `bun run dev` |
| Run tests | `bun test` |
| Type check | `bunx tsc --noEmit` |
| Build the release files | `bun run scripts/build.ts` |
| Make the app icon PNG again (after a change to `src/web/icon.svg`) | `bun run scripts/make-icon.ts` |

`bun run dev` opens the browser. Set `TEZGAH_NO_BROWSER=1` to skip that (useful for scripts and tests).

The build writes:

- `dist/Tezgah.exe`: Windows x64, electron-builder "portable" target (about 140 MB). It holds Electron
  45 and the helper `dist/helper/tezgah-server.exe` (the Bun server, built with `--windows-hide-console`).
- `dist/tezgah-mac`: macOS arm64, the Bun server alone, for testing on a Mac. It opens its page in a
  Chrome or Edge app window (`src/server/desktop.ts`).
- `dist/SHA256SUMS.txt`: checksums for the in-app updater.

The build runs on macOS. It needs no Wine. The first build downloads the Bun Windows runtime and the
Electron Windows zip, so the build machine needs internet.
The executables need no internet and no files beside them. HTML, JS and CSS are embedded through the
HTML import in `src/server/main.ts`. The UI uses system fonts, so there are no font files.

## Runtime behaviour

- Windows window (`electron/main.ts`): the portable launcher unpacks the app to a new temporary folder
  (about 420 MB) on each start, then starts Electron. Electron shows "Tezgah açılıyor…", starts the
  helper with `TEZGAH_SHELL=electron`, `TEZGAH_DATA_DIR=<folder of Tezgah.exe>\data` and
  `TEZGAH_EXE_PATH=<Tezgah.exe>`, and loads the page when the helper prints `TEZGAH_READY <url>`.
  Closing the window closes the helper's stdin; the helper then stops cleanly. A second start only
  focuses the open window. Messages of both programs go to `data/tezgah.log`.
- Electron's own profile (page storage such as the open cart) is in `%APPDATA%\Tezgah`.
- Bare server (`tezgah-mac`, `bun run dev`): opens a Chrome/Edge app window, and stops 10 s after the
  last page closes its `/api/live` WebSocket (compiled builds only; `TEZGAH_KEEP_RUNNING=1` turns this off).
- Data: `data/tezgah.db` beside the executable (in dev: the project folder). Created on first start.
- Backup: every start writes `data/backups/tezgah-YYYYMMDD-HHmmss.db` (Istanbul time) with `VACUUM INTO`. The newest 30 are kept.
- Restore: Ayarlar → Yedekten geri yükle sends a `.db` file to `POST /api/restore` (src/server/backup.ts). The server checks
  the file (SQLite header, `quick_check`, Tezgah tables), runs the normal migrations on a temporary copy, refuses a
  backup with tables or columns this version does not know (newer version), writes a backup of the current data, then
  replaces every row in one transaction through `ATTACH`. The open connection stays, so no restart is needed; the page reloads.
- Port: 5757. If a Tezgah already answers `/api/health` there, the new copy opens the browser and exits. If another program uses the port, the next 10 ports are tried. The app connects to the port before it binds, because macOS accepted a second bind to the same port in testing.
- Stock: `products.stock_qty` (whole pieces) plus a `stock_movements` history with a reason per row
  (`initial`, `receive`, `remove`, `count`, `sale`, `sale_cancel`, `import`). A completed order lowers
  the stock, a cancel gives it back, and a delete of a cancelled order changes nothing. Stock may go
  below zero: a sale is never blocked.
- Purchase price: `products.cost_kurus` is optional (NULL = not known). It is copied to
  `order_lines.unit_cost_kurus` at sale time. Reports count profit only for lines with a known cost and
  show the rest as `unknown_cost_revenue_kurus`.
- Reports (`src/server/reports.ts`, `src/shared/report.ts`): Istanbul calendar days, Monday-start weeks,
  cancelled orders left out. Breakdown rows are hours (day), days (week, month) or months (year).
- Categories (1.5): `categories(name, helium_pricing)`. The first start with this table adds `Balon`
  (helium pricing) and `Diğer`. A product in a helium category must have `helium_price_kurus`; any other
  product has NULL there. Turning helium pricing off for a category clears the helium price of its
  products. An order line with `helium: true` is priced at the helium price and stored with `helium = 1`.
- Favorites and photos (1.5): `products.favorite` (0/1) fills the "Ürün seç" dialog of Satış. Photos
  are shrunk in the browser to at most 600 px JPEG and stored as BLOBs in `product_images`, so the
  normal database backups include them. `products.image_at` versions the photo URL for caching.
- UI (1.5): 7 main tabs; Yönetim shows a second row (Ürünler, Kategoriler, Etiket, Raporlar). The CSV
  import and export buttons are hidden; the API endpoints still work.
- Discounts (1.10, `src/shared/discount.ts`, `priceOrder` in `src/shared/order.ts`): a line discount
  (taken from unit price × quantity) and a cart discount (taken from the subtotal after line discounts),
  each `{ kind: "percent" | "amount", value }`. Percent values are hundredths of a percent (1000 = %10,
  0 to 10000); amounts are kuruş and may not exceed their base. A percent discount is rounded to the
  nearest kuruş, half up, with BigInt arithmetic. The client sends only kind and value; the server
  prices the order itself and ignores totals from the client. Stored: `order_lines.discount_kind`,
  `discount_value`, `discount_kurus` and `orders.cart_discount_kind`, `cart_discount_value`,
  `cart_discount_kurus` (NULL = no discount, also for older orders). `orders.total_kurus` is the net
  amount paid; `order_lines.line_total_kurus` stays unit price × quantity. Reports count revenue net of
  all discounts. They spread the cart discount over the lines of an order in proportion to the net line
  totals (largest remainder, ties to the earlier line), so the parts add up exactly.
  Merge rules in the cart: a rescan keeps the line discount; a helium switch keeps it; when two lines
  merge, the same percent stays, and any other combination becomes one amount equal to the sum of both
  discounts in kuruş.
- Order numbers never repeat: a counter table keeps the highest number, also after a delete.
- Money is integer kuruş. Timestamps are ISO 8601 UTC, shown in `Europe/Istanbul`.

## Label printing

Label types (1.10, `src/shared/labelTypes.ts`, table `label_types`): each type has a name, a layout
(`standart`: name, price, barcode; `katlanir`: two halves with the same content, for folded jewelry
labels; `katlanir_barkod`: folded, barcode on the left half and name/price on the right half;
`katlanir_barkod_fiyat`: folded, each half has the barcode and name/price; `direction` puts them side by side
(`yatay`) or one over the other (`dikey_fiyat_ustte`, `dikey_barkod_ustte`; the bars are `barcode_height_mm` high)), the printable size, the roll width (`paper_width_mm`, with an unprintable tail if any), the X
position of the printable part on the roll (`print_x_mm`), the gap, the margin and the content and font
options. The fields other than the name are a JSON object in `label_types.data`; fields added later get
their default on read. The first start of 1.10 copies the old single label settings (`label_width_mm`,
`label_gap_mm`, …) into the first type "Standart <w>×<h>" and adds "Takı 45×10 (katlanır)". The old
setting rows stay, so an older version can still read them. `settings.label_type_id` is the type chosen
on Etiket (the last choice). The printer settings (printer, language, darkness, speed, offsets, 180°)
stay global.

`src/web/label.ts` draws each label on a canvas at 203 dpi (8 dots per mm) and makes it pure black and
white. The canvas is as wide as the roll; the printable part starts at `print_x_mm`. That one image is
used three ways:

1. **Preview:** shown at its real size in mm. Screen-only marks show the tail and the fold line.
2. **Direct printing (default when a printer is chosen in Ayarlar):** the page packs the image into
   bitmap rows (`packMonochrome` in `src/shared/tspl.ts`, 0 bit = black dot) and posts it with the label
   type id to `POST /api/print`. The server builds the job in the printer language of the settings and
   sends it as one RAW job (`src/server/printer.ts`). On Windows this uses the spooler with the "RAW"
   data type through a small PowerShell + C# helper, so the driver, paper size and orientation
   settings are skipped. On macOS/Linux it uses `lp -o raw`.
   - **TSPL** (Xprinter, TSC): `SIZE` (roll width × height), `GAP`, `DIRECTION`, `DENSITY`, `SPEED`,
     `BITMAP`, `PRINT` (`src/shared/tspl.ts`). The roll width is sent, not the printable width, because
     printers with a centred roll find the left edge of the label from `SIZE`.
   - **PPLA** (Argox, Datamax DPL compatible; `src/shared/ppla.ts`): per label, the image is downloaded
     to printer RAM as a 7-bit HEX graphic (`<STX>IAF`), printed with a `1Y` record in a
     `<STX>L … E` format (`D11`, `H` heat, `P` speed, `Q` copies) and deleted (`<STX>xAG`). The file
     header lists the manual pages. PPLA has no label width command, so with "Rulo yazıcıda ortada"
     the image is moved right by (head width − roll width) / 2. 180° is done on the image. Gap
     sensing, start of print and units are left to the printer.
3. **Browser fallback:** one `<img>` per page with `@page { size: <roll w>mm <h>mm; margin: 0 }`.

The barcode uses a whole number of dots per module (2 to 4), so the narrowest bar is at least
0.25 mm. When space is short, the text gets smaller; the bars never do.

For tests, `TEZGAH_PRINT_TO_FILE=<path>` adds a printer named "Test dosyası (TEZGAH_PRINT_TO_FILE)"
whose jobs are appended to that file.

## Updates and releases

**Ayarlar → Güncelleme** checks `https://api.github.com/repos/oktaygulec/tezgah/releases/latest`.
When the release tag is newer than the running version (`package.json` `version`), the app does this:

1. It downloads `Tezgah.exe` (Windows) or `tezgah-mac` (macOS) and `SHA256SUMS.txt` from the release.
2. It checks the SHA-256 of the download. On a mismatch it stops and changes nothing.
3. It renames the running file to `<exe>.old`, then moves the new file into place. Windows allows a rename of a running `.exe`.
4. It stops the server and starts the new file with `--updated <old port>`. The new process waits until the old one has stopped. The open page waits for the new version, then reloads.
   Under Electron the steps differ. The portable launcher keeps `Tezgah.exe` open while the program
   runs, so a rename fails with EBUSY. The helper only writes `Tezgah.exe.new` and exits with code 75.
   Electron then starts a detached batch script (`electron/swap.ts`) and exits. The script waits until
   `Tezgah.exe` is free (up to 120 s). Then it renames it to `Tezgah.exe.old`, moves `Tezgah.exe.new`
   into place and starts it with `--updated <old port>`. If the new file cannot be moved in, the
   script puts the old file back and starts it.
5. The new process deletes `<exe>.old`.

The checksum file comes from the same release, so it only detects a broken download. It does not
protect against a changed release. Anyone with write access to the repository can ship code to every
installed copy. The executables are not code-signed.

To publish a new version:

1. Set the new `version` in `package.json` (for example `1.2.0`) and commit.
2. Run `bun run scripts/build.ts`. This also writes `dist/SHA256SUMS.txt`.
3. Tag and push: `git tag -a v1.2.0 -m "Tezgah 1.2.0" && git push origin main v1.2.0`.
4. Create the release with all three files:
   `gh release create v1.2.0 dist/Tezgah.exe dist/tezgah-mac dist/SHA256SUMS.txt --title "Tezgah 1.2.0" --notes "..."`

Do not mark a release as a draft or pre-release. The `latest` API ignores those.

For tests, `TEZGAH_UPDATE_URL` points the updater at another "latest release" JSON.

## Project layout

```
src/server/      main.ts (start-up, port loop), routes.ts (JSON API), db.ts (SQLite schema + queries),
                 backup.ts, system.ts (data folder, browser open, port probes), update.ts (self-update),
                 printer.ts (printer list, RAW print jobs), stock.ts (stock adjust, goods in, history),
                 reports.ts (sales report, low stock)
src/web/         index.html, app.ts (tabs), api.ts, ui.ts (DOM helpers, dialogs, scan focus),
                 label.ts (label drawing), productForm.ts, stockDialog.ts, discountDialog.ts, search.ts, state.ts, updater.ts,
                 image.ts (photo shrink, thumbnails),
                 screens/ (sale, price = Ürün Sorgula, orders = Satışlar, stockIn, lowStock, products, categories,
                 labels, reports, settings), styles.css, print.css
src/shared/      barcode.ts, discount.ts, money.ts, order.ts, csv.ts, report.ts, stock.ts, time.ts, tspl.ts, ppla.ts,
                 labelTypes.ts, types.ts, validate.ts
tests/           bun test files
electron/         main.ts (Electron window program), electron-builder.yml, build/icon.png
scripts/build.ts builds the release files; scripts/make-icon.ts draws electron/build/icon.png
```

## API

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | `{ app: "tezgah", ok: true, version }` |
| `GET/POST /api/products` | list all / create (optional `stock_qty` = starting stock) |
| `PUT/DELETE /api/products/:id` | update / delete (409 when the product is on an order) |
| `GET /api/products/by-barcode/:barcode` | look up (404 when unknown) |
| `PUT /api/products/:id/favorite` | `{ favorite: boolean }` |
| `GET/PUT/DELETE /api/products/:id/image` | photo: read / upload raw JPEG, PNG or WebP body (max 2 MB) / remove |
| `GET/POST /api/categories` | list (with `product_count`) / create `{ name, helium_pricing }` |
| `PUT/DELETE /api/categories/:id` | update / delete (409 when the category has products) |
| `POST /api/products/import` | CSV text body `barkod;ad;fiyat[;stok[;alis_fiyati]]`; known barcodes are updated; empty optional cells keep the saved value |
| `GET /api/products/export` | CSV download `barkod;ad;fiyat;stok;alis_fiyati` (UTF-8 with BOM) |
| `GET/POST /api/products/:id/stock` | stock history (newest first) / `{ mode: add\|remove\|set, quantity, note }` |
| `GET /api/stock/low` | products with `stock_qty <= low_stock_threshold` (setting, default 5), with `sold_30d` |
| `GET /api/reports/sales?period=day\|week\|month\|year&date=YYYY-MM-DD` | totals, previous-period totals, breakdown, products sold, unsold products, stock value |
| `POST /api/stock/receive` | goods in: `{ lines: [{ product_id, quantity }], note }`, one transaction |
| `GET /api/barcode/next` | next free in-store EAN-13 (`2` + 11-digit sequence + check digit) |
| `GET/POST /api/orders` | list (`?day=YYYY-MM-DD`, Istanbul day; no day = latest 200) / create (`lines[].helium` for the helium price, `lines[].discount` and `cart_discount` as `{ kind, value }`; totals from the client are ignored) |
| `GET/DELETE /api/orders/:id` | order with lines / delete (only a cancelled order) |
| `POST /api/orders/:id/cancel` | cancel a saved order (kept, left out of totals) |
| `GET/PUT /api/settings` | shop and printer settings, `label_type_id` (PUT merges the fields sent) |
| `GET/POST /api/label-types` | list / create a label type |
| `PUT/DELETE /api/label-types/:id` | update (missing fields keep their value) / delete (409 for the last type) |
| `GET /api/printers` | `{ printers, default }` installed printers |
| `POST /api/print` | `{ labels: [{ bitmap, width, height, copies }], label_type_id }` → RAW TSPL or PPLA job to the chosen printer |
| `GET /api/backup` | download the current database |
| `POST /api/restore` | body: a backup `.db` file (max 1 GB) → replaces all data, `{ backup, products, orders }`; the old data goes to `data/backups/` first |
| `GET /api/update` | `{ current, latest, available, notes, url }` from the latest GitHub release |
| `POST /api/update` | download, verify and install the latest release, then restart |

Errors are JSON `{ "error": "<Turkish message>" }`. The server logs unexpected errors to the console.
