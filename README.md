# Warehouse Blueprint

A small local-first web app for mapping warehouse storage blocks, assigning products to individual **floors** (shelf levels) of each block, importing a picking list from Excel/CSV, and generating an optimised walking route that workers follow in a large-button picking mode.

Built with React 19, TypeScript, Vite, Tailwind CSS 4 and IndexedDB (via `idb`). No backend: all data stays in the browser.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

On first launch choose **Load sample warehouse** to explore a 24×16 layout (blocks A–G, aisles, a wall, two entrances, one exit, 15 products), or create a blank layout.

| Script | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Typecheck and build to `dist/` |
| `npm run typecheck` | TypeScript only |
| `npm test` | Unit tests (Vitest): pathfinding, route ordering, import matching, spreadsheet parsing, IndexedDB persistence |
| `npm run test:e2e` | End-to-end workflow tests (Playwright). Set `PLAYWRIGHT_CHROMIUM_PATH` to use a preinstalled Chromium instead of `npx playwright install chromium`. |

## Android app (APK)

The app is wrapped for Android with [Capacitor](https://capacitorjs.com/) (`android/` folder, config in `capacitor.config.ts`).

**Install on a phone:** every push to this branch runs the *Android APK* GitHub Actions workflow, which builds the APK and attaches it to the **`apk-latest` release** on the repository's Releases page. Open that page on the phone, download `WarehouseBlueprint.apk`, and open it. Android will ask you to allow *Install unknown apps* for your browser or file manager the first time.

- It is a **debug-signed** build intended for sideloading inside your team, not for the Play Store. The workflow caches its signing key, so newer APKs install as updates and keep the data on the phone. If the cache ever expires (GitHub deletes caches unused for 7 days), the next APK has a different signature: export a backup in Settings, uninstall, install the new APK and restore the backup.
- All data stays on the phone (the app's own storage). Files the app makes (*Export backup*, *Download sample CSV*, the Pick Order PDF and Excel files) are saved to the phone's **Documents/WarehouseBlueprint** folder and then offered in Android's share sheet (open, print, Drive, email, …). Closing the share sheet keeps the saved file. On Android 10 and older, saving to Documents asks for storage permission; without it, only the share sheet is offered.

**Build locally** (needs Android Studio / the Android SDK and Java 21):

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug   # → android/app/build/outputs/apk/debug/app-debug.apk
```

After changing web code, always run `npm run build && npx cap sync android` before building the APK. The launcher icon (adaptive, with an Android 13 themed/monochrome layer) and splash screens are committed PNGs in `android/app/src/main/res`; `assets/` holds the source images.

## Interface

- **Design system**: deep-violet accent on cool-gray surfaces, white cards with subtle borders, green/amber/red for success/warning/danger, tabular numerals for quantities, SKUs and measurements. Tokens live in `src/index.css` (`@theme`), shared components in `src/components/ui.tsx` (buttons, inputs, selects, segmented controls, collapsible sections, cards, stats, badges, callouts, dialog/bottom sheet), icons in `src/components/icons.tsx` (inline SVG, no icon dependency).
- **Navigation**: a sidebar on desktop (with the layout switcher and save status), an icon rail on tablets, and a top bar + bottom navigation on phones. The bottom navigation hides while typing and during picking.
- **Confirmations**: destructive actions (delete block/layout/product/list, discard session, restore backup, clear data) ask in an in-app dialog (`src/components/confirm.tsx`) instead of the browser's `confirm()`.
- **Keyboard shortcuts on the map** (desktop): `V` select, `B` block, `A` aisle, `W` wall, `E` erase, `I` entrance, `O` exit, `Esc` back to Select / close the panel, `Delete` removes the selection.

## Workflow

1. **Warehouse Map** — a top-down grid editor.
   - *Add block*: tap a cell for a 1×1 block, or drag a rectangle for a bigger one. Blocks get IDs A, B, C…
   - *Move group* (G): tap blocks to pick or unpick them, or drag a box on the floor to pick every block it touches; then drag any picked block to move them all together (a preview shows where they land, red where one would not fit), or use the arrow buttons (arrow keys on a keyboard) to move them one cell at a time. *All* picks every block, *Clear* drops the picks. A move is all or nothing: if one block would overlap another block, a wall, an entrance/exit or leave the grid, nothing moves.
   - **Block colours** (on by default; Settings → Map preferences): every stocked block gets a colour, and blocks that hold the same product (directly or through other shared products) get the same colour. The map's *Details* list shows each product's colour.
   - *Select / Move*: click a block to open its side panel; drag blocks or entrance/exit markers to move them. Overlaps, walls and out-of-bounds moves are rejected.
   - *Add aisle*, *Wall / obstacle*, *Erase*: paint cells. Walls and blocks are never walked through.
   - *Set entrance* / *Set exit*: any number of each; pick which to use per route.
   - The map always fits the screen: **pinch with two fingers** (or scroll the mouse wheel) to zoom, drag with two fingers — or drag empty floor with *Select / Move* — to move around; *Fit* resets the view.
   - The **units button** in the map's top-left corner shows the total stock of the layout; tap it for every product with its blocks/floors and quantities (by product or by block).
   - *Floors per new block* (chosen when creating a layout, changeable under *Layout*) sets how many floors each newly drawn block gets (default 3).
   - Resize the grid, rename or delete the layout, and set floors per new block under *Layout*; keep several layouts (switch in the sidebar / top bar). On phones the block panel opens as a bottom sheet.
   - A mode strip shows whether you are selecting or **editing** (drawing tools): editing tints the strip and frames the map in violet; *Done* (or `Esc`) returns to Select.
   - Block states: empty (dashed), has stock (violet tint), selected (violet outline with corner handles and halo), on route (violet), current destination (green, pulsing), completed (light green). Aisles are sand-coloured, walls hatched charcoal, entrances green `IN`, exits red `OUT`. Grid lines are stronger every 5 cells.
2. **Block panel** — a header with the block ID, its total units and the *Outgoing* switch; then **Assign product** (choose the floor F1, F2…, search an existing product or create a new one, enter the quantity); the floors with their products and quantities (edit inline, remove, rename or delete a floor) and a small *Add floor*; then *Position & size* and *Copy block* (both collapsed) and delete. A product whose units per pack were never set (imported products, older data) is asked for it once when it is first assigned; the number is saved to the product and stock is then entered as packs + loose pieces (56 packs + 6 = 678 units with 12 per pack). **Stacks**: the assign form also has *In stack × Layers* (7 in a layer × 9 layers = 63 packs, or units for a product without packs), which fills the packs; the layers button on a product in a floor recounts it the same way and sets its quantity (*Set 63 packs*). **Copy next to it** (← ↑ ↓ →): each press puts an empty copy (same size and floors, no stock) right next to the block and opens it, so pressing the same arrow again adds another copy in a row. *Copy block*: a column step, row step and number of copies; copies get the next free IDs and the same size, floors and product quantities, with a preview on the map. Tapping a search result picks it with one tap: the search box keeps the focus, so the phone keyboard does not close and move the sheet first.
3. **Products** — catalogue (SKU, barcode, name, category, **units per pack**). *Import products (.json)* adds products from a file like `{"products":[{"sku":"8809260947153","name":"Cheese Ball 42g"}]}` (or a plain array); SKUs that already exist are left unchanged and no stock is created. A table (cards on phones) shows each product with SKU/barcode, total stock with its pack breakdown and every location; filter by search, stock status and category chips. A product can have stock on several floors/blocks; each is a separate inventory record.
4. **Import Picking List** — a six-step flow with a step bar (1 Upload, 2 Preview, 3 Map columns, 4 Resolve products, 5 Validate quantities & locations, 6 Confirm & create); steps with open problems show a red count. Upload `.xlsx`, `.xls` or `.csv` (or use the built-in sample); columns are auto-suggested from headers. Rows can be filtered by Errors / Warnings / Ready / Excluded. Each row shows its status:
   - matched by SKU (or barcode; or exact name only when the file has no SKU),
   - **unknown SKU** → pick the product manually (name matches are only *suggested*),
   - **no registered location** → register one inline or exclude the row,
   - **stored in several locations** → choose one, or press *Auto-choose* (prefers blocks already on the route, splits if one location lacks stock),
   - invalid quantity → edit it; stock shortfalls are warnings.
   The list can only be created once every row is resolved or excluded. Locations are never guessed.
5. **Picking Route** — choose list, entrance and exit. Shows the path on a zoomable blueprint with numbered stops, total walking distance, block count, floors and units, and a timeline from the entrance (`IN`) through the numbered stops (picks grouped floor by floor) to the exit (`OUT`), with the walking distance of each leg. Tap a stop or block to highlight its leg.
6. **Pick Order** — the products in the order they sit on the shelves (walking order), and sorting of goods-movement documents into that order so the picker walks the warehouse once; dispatch of confirmed documents from the outgoing blocks; returns; and a day report. Four tabs:
   - *Product order*: a numbered list (seeded with the saved 96-product order, categories *Dog*, *L* and *ml*). Drag a product by its handle to reorder it; drag a category header to move all its products. Drop a product between two products of a category and it joins that category. Tap the number for *Move to top / bottom*, *Move to position N*, *Category*, *New category with this product* and *Remove from list*. Tap a category name to rename, move, collapse or delete it; deleting a category keeps its products in place. Search covers name, barcode and category, and dragging is off while searching. Undo goes back 40 steps. Also: *Add from catalog* (catalog products not in the list yet, matched by barcode or SKU, go into the category of the same name), *List PDF*, *List Excel* and *Restore saved order*. The list is stored with the app's data, so it is included in backups.
   - *Sort a document*: choose or drop an `.xlsx`, `.xls` or text `.pdf` movement document (the barcode column «Баар код» is the key). Rows are re-sorted into the list order, and the № column is renumbered. Rows of the same product (different expiry dates) stay together. Products that are not in the list go last, and *Add to the end of the list* adds them. Excel files keep their title, footer, styles, merges and same-row formulas. ERP PDFs are rebuilt into a table from their text. Download the sorted Excel file (A4 print setup, header row repeated) or an A4 pick sheet PDF with an «Авсан» tick column. *Fit the PDF on one A4 page* (on by default) shrinks the text from 8.6 pt down to 5.4 pt until it fits. ExcelJS, pdf.js and pdfmake are loaded only when a document is opened.
     **Dispatch** (Гарж байгаа): a card under the drop zone shows the distribution employee read from the document («Түгээгч: 1020 - Энхбат», or a receiving warehouse named `1020~Энхбат`), its № and date, the product and unit counts, and where each product would be taken from. *Confirm dispatch* takes the quantities from the **outgoing blocks** (switch *Outgoing block* on in a block's panel on the Map; outgoing blocks are amber on the map) in block-code, then floor order. Units that are not there (or products not in the catalog) are recorded as *short*; stock never goes below 0. A confirmed document shows *Dispatched* with *Undo dispatch* and cannot be confirmed twice. Opening a document adds its employee to the employee list.
   - *Returns* (Буцаалт): *Distributor return* — choose the distribution employee from the list. Employees are added only from the names in uploaded documents; there is no other way to add one. The goods loaded on their latest dispatch day (less what they already returned) are listed; enter what came back and the outgoing floor it goes to (default: the outgoing floor that already holds the product). *Sales rep return* (Худалдааны төлөөлөгчийн буцаалт) — type the sales representative's name. Both can *Add a product* from the catalog. *Confirm return* adds the goods to the outgoing blocks.
   - *Day report*: pick a day (‹ › jump between days with records). Totals dispatched, returned, net out and short; per employee, what was loaded on them and what came back; sales rep returns; every product; and every record, each with *Undo* (reverses its stock change; undone records stay listed). Dispatches and returns are kept in IndexedDB and in backups.
7. **Worker Mode** — mobile-first, without the app navigation while picking. One stop at a time: `STOP 1 of 4 · BLOCK A`, then large rows like *Floor 1 — Sweet Snack 001 — Collect 5* with **Collected** / **Skip** buttons. *Complete block*, *Next*, *Previous* in a bar at the bottom of the screen, a progress bar, the live map (a *Live map* tab on phones), and a finish screen listing anything skipped with *Go back to Block X*. Sessions are saved continuously; unfinished ones can be resumed after a reload from the Worker Mode screen.
8. **Settings** — grouped into *Warehouse configuration* (layout name, floors per new block), *Map preferences* (legend, stored on the device), *Walking distance & routing* (metres per grid cell, “walk on aisles only”), *Backup & restore* (JSON export/restore) and *Sample data & reset*.

## Data model

```
Warehouse { id, name, width, height, cells{ "x,y": aisle|wall }, points[ entrance|exit ] }
Block     { id, warehouseId, code, x, y, w, h, floors[ { id, level, name } ], outgoing? }
Product   { id, sku, barcode, name, category }
InventoryRecord { id, productId, warehouseId, blockId, floorId, quantity }   // one per product per floor
PickList  { id, warehouseId, name, lines[ { productId, sku, quantity, blockId, floorId } ] }
PickSession { id, pickListId, route (snapshot), itemStatus{ lineId: pending|collected|skipped }, currentStop, status }
Movement  { id, kind: dispatch|return|repReturn, warehouseId, day (YYYY-MM-DD), person{ code?, name }, fileName?, docNo?, docDate?,
            lines[ { barcode, name, productId, quantity, moves[ { blockId, floorId, quantity } ], short } ], undoneAt? }
Settings.employees[ { code?, name } ]   // distribution employees, from documents only
```

IndexedDB version 2 adds the `movements` store; older databases are upgraded in place and older backups restore with no movements.

Block and floor are separate fields everywhere; the display code `A-F2` is derived (`block.code` + `-F` + `floor.level`), so renaming a block updates all its location codes.

## Routing

- **Physical route on the 2-D blueprint only.** Every block with at least one pick becomes exactly **one stop**; floors are vertical positions at that stop and add no walking distance.
- The worker stands on a walkable cell orthogonally adjacent to the block (an *access cell*). Blocks and walls are obstacles; with *walk on aisles only*, only aisle cells (and entrances/exits) are walkable.
- **Stop order**: a distance matrix (entrance, stops, exit) is built from one BFS distance field per stop (unit-cost grid, identical to A* distances). The order is solved **exactly with Held–Karp** for up to 11 stops, otherwise **nearest-neighbour + 2-opt**, with the entrance and exit as fixed endpoints.
- **Legs**: each leg is then computed with **A\*** (Manhattan heuristic, 4-directional movement) from where the worker stands to the nearest access cell of the next block. The reported total is the sum of these actual legs.
- Unreachable blocks, unreachable exits and lines whose block/floor was deleted are reported, not silently dropped.

Pick order: `src/domain/pickOrder/` holds the order list model (`model.ts`), the Excel sorter (`sortExcel.ts`), the ERP PDF table parser (`parsePdf.ts`), the A4 PDF layout (`pdfLayout.ts`) and the browser loading and export code (`documents.ts`). Tests run on the real samples in `fixtures/pick-order/`. Dispatch, returns and the day report: `src/domain/dispatch.ts` (reading the employee, allocation from outgoing blocks, return targets, day totals) and `src/pages/dispatch/`.

Code: `src/domain/grid.ts` (walk grid, A*, BFS), `src/domain/routing.ts` (grouping, ordering, plan), `src/domain/matching.ts` (import matching), `src/domain/spreadsheet.ts` (file parsing).

## Project layout

```
src/
  domain/      pure logic + tests (types, grid/A*, routing, matching, spreadsheet, sample data)
  db/          IndexedDB schema and batched writes
  store/       Zustand stores (app data with write-behind persistence, UI, import draft)
  components/  Blueprint SVG, zoom/pan viewport, block panel, UI primitives, icons, confirm dialog
  pages/       Map, Products, Import, Route, Pick Order, Worker, Settings
e2e/           Playwright end-to-end tests (desktop workflow, phone layout, pick order, dispatch and returns)
fixtures/      sample documents used by the tests
```

## Known limitations

- **SheetJS (`xlsx`) advisory**: the npm-published `xlsx@0.18.5` has known advisories (prototype pollution, ReDoS) with no fix on npm; SheetJS publishes fixed builds only on its own CDN. Exposure here is limited (files are chosen by the user, parsed locally, capped at 10 MB, and the library is lazy-loaded only for Excel files), but you may want to switch to the official build: `npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`.
- Data is per browser/device (IndexedDB). Use Settings → Export backup to move it.
- Movement is 4-directional on the grid; diagonal shortcuts across open floor are not modelled.
- A stop's access cell is chosen as the nearest one on arrival; for very long blocks the order optimiser treats any side of the block as equivalent.
