# Numera UI review — December 2026

**Scope.** Every in-app flow was walked live at app.numera.now, at 1440px and 375px wide. The signed-in workspace has 1 account and about 18 transactions from 2024 to Jan 2025, with no customers and no documents. Alongside that, the UI code was read end to end: shell, shared components, transactions, documents, accounts, customers, reports, settings, audit, dashboard, open finances, MCP consent and auth. Nothing was saved, imported or deleted in the app.

**Legend.** 👁 = seen in the live app. 🔎 = found in code (file:line given). ✅ = finding re-checked by hand.

---

## 1. TL;DR

The app has a lot of capability: double-entry bookkeeping, statuses, documents, reconciliation, integrations, audit and MCP. The UI hasn't kept up. Four themes stand out:

1. **Several UI bugs show wrong numbers or lose work** (§2). Fix these before any visual work.
2. **The look comes from the original "finance SaaS starter"**: a black header band with white cards pulled up over it using negative margins. On mobile those margins make cards cover the nav. Replace it with a proper app shell (§3.1).
3. **Two component systems** (signalco + shadcn), **four select/combobox implementations**, **five table variants**, no colour tokens, and a half-built dark mode. Consolidate before redesigning (§3.2).
4. **The core flows need more care than the visuals.** The default period hides all your data, every transaction row is red, legacy transactions show no amount, imports run blind, statuses can change in three places with different rules, and there is no onboarding (§4).

Suggested order: **Phase 0 bug fixes (1–2 days) → Phase 1 foundation → Phase 2 tables and forms → Phase 3 flow redesigns** (§6).

---

## 2. Fix first: bugs presented as UI

> **Status:** all B1–B18 are fixed except the ones noted below.
>
> **First batch (#174):** B1, B2, B3, B4, B5, B8, B9, B16, B18.
> - B3 also covers the same missing check in the account, tag and accounting-period delete hooks.
> - B5 also keeps the previous report on screen while a new period loads.
> - B1 also fixes a second save bug: leaving edit mode within 1s of a change dropped that change.
>
> **Second batch:** B6, B7, B10, B11, B12, B13, B14, B15, B17.
> - B6 doesn't change what the totals include. Both reports now list accounts with activity that they leave out (no class, or not under a top-level group), each with an Edit button. Legacy single-entry transactions on included accounts are still not counted.
> - B7 also asks for confirmation before the public page is turned on.
> - B11 makes Confirm the solid button. The signalco Button has no destructive variant, so it isn't red.
> - B14 also replaces the browser's native `confirm()` for documents and document types with the app's dialog.
> - B15 also fixes indentation and expand arrows for codes with gaps (for example "12" → "1234").
> - Still native: the duplicate-invoice prompt during ZIP import (`window.confirm` in `use-import-invoice-zip.ts`).

| # | Problem | Where | Evidence |
|---|---|---|---|
| B1 | **Dashboard layout never saves for a new user.** `hasLoadedFromDb` is only set when the DB already has widgets, so the save effect always returns early. | `components/dashboard/dashboard-sync.tsx:29-52` | 🔎✅ |
| B2 | **The year-close preview shows amounts 10× too large.** It divides milliunits by 100 instead of 1000, and this is the screen right before the irreversible closing entries are created. | `features/accounting-periods/components/year-closing-wizard.tsx:264,274,282` | 🔎✅ |
| B3 | **Deleting a transaction shows "Transaction deleted." even when the server refuses** (for example, a closed period). `response.ok` is never checked. | `features/transactions/api/use-delete-transaction.ts:15-20` | 🔎✅ |
| B4 | **Transactions with one (legacy) account show no amount anywhere in the list.** The `account` branch renders only the account name. Every 2024 row in your data is affected. | `app/(dashboard)/transactions/account-column.tsx:68-84` | 👁🔎✅ |
| B5 | **The balance sheet date picker does nothing.** The page shows a range `DateFilter` (`from`/`to`), but the hook reads only `asOf`. The subtitle says "As of Dec 10, 2026" whatever you pick. | `features/reports/api/use-get-balance-sheet.ts:8-11`, `reports/balance-sheet/page.tsx:154` | 👁🔎✅ |
| B6 | **Reports drop accounts that have no code or class.** "No asset accounts" and "No expense accounts" appear even though Cash carries €2.5k of activity. | `buildAccountHierarchy` in the report pages | 👁 |
| B7 | **The Open Finances title and description fire a mutation on every keystroke** against a value held by the server. Characters get dropped and a toast fires for every key. | `components/open-finances-settings-card.tsx:179-191` | 🔎✅ |
| B8 | **The dashboard KPI delta reads as good news.** Balance going from €0 to –€2,493 shows "+100% from last period" in green. Expenses are shown as a negative number. | `components/data-card.tsx` | 👁 |
| B9 | **The Tags Distribution legend shows "0%" for every tag** while the donut is clearly populated. | `pie-chart-configurable.tsx` / `spending-pie.tsx` | 👁 |
| B10 | **The customer form never shows validation errors** (no `FormMessage`). The edit sheet also leaves out `isOwnFirm`, so it always appears unchecked. | `features/customers/components/customer-form.tsx`, `edit-customer-sheet.tsx:112-122` | 🔎✅ |
| B11 | **The confirm dialog can't be closed with Esc or the X button** (no `onOpenChange`). Cancel and Confirm look identical. 15 places use it. | `hooks/use-confirm.tsx:40-52` | 🔎✅ |
| B12 | **The transaction form can keep the previous transaction's values** (fields are set once and the form has no `key`). Opening a split part and saving can overwrite the other transaction. | `unified-edit-transaction-form.tsx:115-131`, `edit-transaction-sheet.tsx:740` | 🔎 |
| B13 | **ZIP import closes the sheet on completion,** so the per-invoice results screen is never seen. On a thrown error the spinner never stops. | `use-import-invoice-zip.ts:120-126`, `invoice-import.tsx:37-43` | 🔎 |
| B14 | **Deleting a document doesn't refresh any queries.** The row stays visible for up to 60s, and attachment counts go stale. | `features/documents/api/use-documents.ts:254-271` | 🔎 |
| B15 | **Accounts with codes like "CASH" can disappear from the tree.** Every code prefix must be expanded first. Searching with no match also replaces the toolbar with the "No accounts yet" CTA, so you can't clear the search. | `app/(dashboard)/accounts/page.tsx:117-131, 174-201` | 🔎 |
| B16 | **Mobile: the Customers and Documents cards cover the entire nav bar** (`-mt-24` at every width). | `customers/page.tsx:62,78`, `documents/page.tsx:152` | 👁🔎 |
| B17 | **The ledger's running balance is computed after the search filter,** so balances are wrong while searching. | `accounts/[id]/page.tsx:43-103` | 🔎 |
| B18 | **The income statement header is off by one day.** Picking "Jan 01 – Dec 31, 2024" shows "Jan 01, 2024 – Jan 01, 2025". | `reports/income-statement/page.tsx` | 👁 |

---

## 3. Modernization themes (cross-cutting)

### 3.1 App shell and page layout
**Today.** A black header band (`header.tsx:9`, `pb-16 lg:pb-28`). About 20 pages copy `-mt-12 lg:-mt-24` to pull a white card up over it. Settings tabs and dashboard controls sit *inside* the black band and need `bg-white` / `text-white/70` workarounds. The nav switches layout in JS via `useMedia('(max-width: 1024px)')` (`navigation.tsx:78`), so it changes after the page loads, and at exactly 1024px both navs render. On mobile only "Overview" and "Transactions" show next to a hamburger. There are no `loading.tsx` or `error.tsx` files.

**Recommend.**
- **A collapsible left sidebar on desktop** (Overview, Transactions, Documents, Customers, Accounts, Reports; Settings and the user at the bottom). On mobile, a **bottom tab bar** for the 4 main sections plus "More". Drop the black band, use a neutral `bg-muted/40` canvas with white surfaces.
- **One `PageShell` + `PageHeader`** (title, optional description, period picker, primary action, overflow menu). Remove every negative margin. Add `loading.tsx` and `error.tsx` to `(dashboard)`.
- **A global period selector in the shell,** persisted (URL + localStorage). Today, moving between pages via the nav drops `from`/`to`, because nav links are plain `/documents` etc.
- **A ⌘K command palette** (add `cmdk`, which also powers the combobox in §3.2): "New transaction", "Go to account…", "Find customer…", "Import…".
- **Breakpoints in CSS, not JS.** Set `aria-current` on the nav and match the active route by prefix (`/reports/*` and `/accounts/[id]` never highlight today; `navigation.tsx:169,192`). Stop nesting `<Link><Button>` (`nav-button.tsx:25-31`).

### 3.2 One component system, real tokens
- **Two kits are mixed.** `@signalco/ui-primitives` is imported in 68 files; the local shadcn `components/ui/*` is used in a handful. Variant names disagree (`outlined/plain/solid` vs `outline/ghost/secondary`). **Pick one import surface (`@/components/ui/*`),** re-exporting signalco where you keep it. Delete the unused `ui/card`, `ui/checkbox`, `ui/tabs`, `ui/table` and `ui/separator`.
- **Four select/combobox implementations:** react-select in `tag-multi-select.tsx` (with hex inline styles); react-select in `components/select.tsx` (dead code, with its only consumer `use-select-account` also unused); a Radix Select turned into a search box in `account-select.tsx` and `customer-select.tsx` (with different row heights and focus hacks); `country-select.tsx` (a stopPropagation hack). → **One `Combobox`** (Popover + cmdk; supports virtualisation, multi-select and "create new"). Drop react-select. 👁 The tag picker in the transaction sheet visibly differs from the other fields.
- **Colour tokens.** Roughly 340 raw palette classes. Income is blue in charts but emerald in cards. Negative amounts are `red-600` in reports but `rose-500` in cards. The status colour map is copied 3×, plus a 4th palette in `status-progression.tsx`. → Add semantic tokens `--positive`, `--negative`, `--warning`, `--info`, `--chart-1..5`, plus **`<Amount>`** (tabular-nums, sign and colour rules in one place) and **`<StatusBadge>`** components.
- **Dark mode is half built.** `.dark` tokens and 51 `dark:` usages exist, but nothing ever sets `.dark`, and Sonner is hard-coded to `theme="light"`. Either adopt `next-themes` or remove it. Token bugs: `--muted` is defined twice, `--tertiary` has no dark value, and `--bg-selection` is a raw `#000` (`globals.css`).
- **👁 Primary buttons look disabled.** "Add new", "Create Account", "Save changes", "Create transaction" and "Upload" all render as a light grey fill. Make primary solid (brand or near-black), secondary outlined, destructive red and secondary in placement.
- **Outdated pieces:** 57 `forwardRef`/`ElementRef` in `components/ui` (regenerate from current shadcn for React 19); react-icons used in only 3 files (switch to lucide); deprecated `initialFocus` in react-day-picker v9; `next/head` in `app/layout.tsx` is a no-op in the App Router (use `metadata.appleWebApp`); 7 separate `TooltipProvider`s; react-countup ignores reduced motion. Tailwind v4 makes sense after consolidation, depending on whether the signalco preset supports it.

### 3.3 Tables: one pattern everywhere
Five table variants exist today, and they behave differently:
- 👁 **Accounts:** row click opens the *edit sheet*, and the ledger hides behind a hover-only "…" menu.
- 👁 **Transactions:** row click *selects the row* (because `data-table.tsx:269-272` toggles selection whenever `onDelete` is passed). The checkbox column then appears and shifts every column, and "Delete (1)" pushes the table down.
- **Customers** always show checkboxes, and they appear *twice* in bulk mode. Deleting asks for confirmation twice.
- **Accounts "Bulk delete"** toggles state that nothing reads.
- 👁 Header styles differ inside the same table: the Documents "Transaction" and "Actions" headers and the Customers "Website"/"VAT Number" headers use a different size and weight than the sortable headers.

**Recommend one `DataTable` contract:**
- Row click **opens** the record. A checkbox column is always present. Selection shows a **floating bulk bar** (status, tags, account, export, delete).
- Sticky header, compact 40px rows, `aria-sort`, keyboard-reachable rows, "1–25 of 312" plus a page size control. Changing a filter resets to page 1 (today it doesn't: `TransactionsDataTable.tsx:73`).
- **Amount** is its own right-aligned `tabular-nums` column.
- Filters are chips with a "Clear all" control. Columns can be shown or hidden.
- Below `md`, render a **card list** instead of an 8-column horizontal scroll (👁 on mobile today only Status and Date are visible).

### 3.4 Forms and sheets
- **Two oversized single files:** `edit-transaction-sheet.tsx` (1,053 lines) and `unified-edit-transaction-form.tsx` (944 lines). The form tracks each field by hand instead of using react-hook-form with the schema the sheet already imports, and a `console.trace` is left in. Split them into panels on RHF, which also fixes B12.
- **A sticky footer** with Save as the only primary button. Delete and Duplicate go in a "…" menu (👁 today "Delete transaction" and "Delete account" sit at equal weight next to Save). Warn about unsaved changes on close.
- **Labels on the credit → amount → debit row** (none today, `form:543-623`). For non-accountants, offer plain wording ("From" / "To", or "Paid from" / "Category") with the debit/credit terms in a tooltip.
- 8 sheets repeat `SheetContent className="flex flex-col h-full p-0"` plus header and body wrappers. Give `SheetContent` a default layout with `SheetHeader`, `SheetBody` and `SheetFooter`. The base `DialogContent` has no max-height or scrolling.

### 3.5 Feedback, confirmation, undo
- Use **Undo toasts instead of confirm dialogs** for soft deletes. The restore endpoint already exists (`features/audit/api/use-restore-transaction.ts`). Wording is inconsistent today: bulk delete says "cannot be undone", single delete says "move to trash".
- Stop toasting every settings toggle and every dashboard autosave ("Settings updated." on each switch). Show inline "Saved" text instead.
- Replace the native `window.confirm` calls (document delete, ZIP duplicates, document types, customer revert) with the app's confirm dialog.
- Use sentence case in toasts ("Status advanced to completed" is lowercase today). Don't show end users the Azure CORS error text (`documents-tab.tsx:95`).

### 3.6 Status and validation language
- 👁 **Every 2024 transaction row is tinted red** because of a *warning* ("Customer not linked"). When everything is red, nothing stands out. → Only **errors** tint a row; warnings get an amber icon. Add a "**Needs attention (n)**" filter chip and a dashboard widget.
- Status changes happen in three places with different rules: the badge dropdown checks documents and the auto-draft setting, the row menu's "Advance to…" checks neither (`actions.tsx:121-142`), and the sheet has the stepper. → One `useStatusTransition()` used by all three.
- **"Reconciled" is disabled with no reason given** (`edit-transaction-sheet.tsx:446` passes an empty blockers list). The server already returns `conditions` and `requiredDocuments` (`lib/reconciliation.ts:365-372`); show them as a checklist.
- The document-requirement logic is copied 6× and the wording contradicts itself ("before completing" vs the real gate, which is reconciling).
- Drafts render at `opacity-60 italic`, which fails contrast. Use a "Draft" badge instead.

### 3.7 Empty states and first run
👁 Opening the app today shows €0.00, "0% from last period" and "No data for this period" everywhere, because the default period is the current calendar year and the last transaction is from Jan 2025. Accounts shows **Cash €0.00** while the Cash ledger shows **–€2,497.92**, because the list balance is period-scoped with no label saying so.
- **A smart default period:** when the current year is empty, fall back to "Last 12 months" or the period containing the latest transaction, and say so: *"No activity in 2026 · Latest transaction 5 Jan 2025 → View"*.
- **A shared `EmptyState`** (icon, one sentence, primary CTA). Today it's "No results." plain text in Transactions, Documents and Customers.
- **A contextual CTA in Customers:** 👁 0 customers, while every imported transaction carries a payee flagged "Customer not linked" (Vercel, Notion, Amazon DE…). Offer *"Create N customers from imported payees"*.
- **An onboarding checklist** on an empty dashboard: choose bookkeeping mode → set up the chart of accounts (offer a template) → import transactions → add document types → invite your accountant / connect a bank.

### 3.8 Dates and numbers
👁 Three or more date formats are in use: `Jan 01 - Dec 10, 2026` (filters), `30.12.2024` (tables), `December 30th, 2024` (form), and `Jan 01, 2024 - Jan 01, 2025` (report header). Pick one locale-aware short format and one long format, behind `formatDate()`. Use `tabular-nums` for all money (currently used nowhere). Don't hard-code the € prefix in `amount-input`.

### 3.9 Accessibility
- 👁 **Unnamed buttons** in the accessibility tree: the 8 "more actions" buttons, pagination, expand/collapse all, the amount sign toggle, and mobile "Add new" (its label is `hidden` rather than `sr-only`).
- Focus rings are removed with `focus-visible:ring-transparent outline-none` (`nav-button.tsx:35`, `navigation.tsx:93`). Hover-only row actions (`sm:opacity-0`, `accounts/actions.tsx:49`) can't be reached by keyboard or touch.
- Click handlers sit on `Badge` (a plain div) in the status and docs columns. Tooltips are attached to non-focusable SVGs (`validation-indicator.tsx`). Error vs warning differs by colour only.
- `data-card.tsx:80` uses `<h1>` for money values, so the dashboard has several h1s and no real page heading. No page sets `<title>` (every tab is just "Numera").
- `UserAvatar` builds initials from the Clerk user ID, and white text on its green, cyan and orange backgrounds fails contrast.

---

## 4. Flow by flow

### Dashboard
- 👁 There are 3 KPI cards in a 4-column row (one empty slot). "Total" under each title adds nothing. → Use 4 KPIs (Cash position, Income, Expenses, Net) with a sparkline and a correct delta (B8), plus a "Needs attention" card.
- 👁 "Transactions Over Time" is a daily line over a full year: spiky, mostly zero, no y-axis. → Monthly bars of income vs expenses with a net line.
- 👁 Edit mode (a pencil FAB, bottom right) gives widgets no visible handles or remove/configure controls; they only appear on hover, which doesn't work on touch. "Reset Layout" has no confirmation. → A clear edit bar ("Editing dashboard · Done"), always-visible drag handles, labelled icon buttons.
- 👁 The **Widget Store** offers "Financial Summary (Legacy)" and "Analytics Charts (Legacy)", and the "Graph" vs "Chart" naming is confusing. Some data sources always render empty (Graph→Tags, Chart→Transactions), and `refreshRate` is configurable but unused. → Migrate legacy layouts once on the server, then delete the legacy accordion, the migration banner, `data-grid`, `data-charts`, `chart`, `spending-pie` and the outdated README. Rename "Widget Store" to "Add widget" with a preview of each.
- The default layout flashes before the saved one loads. Every save fires a toast.

### Transactions: list
- 👁 There is no Amount column (amounts sit inside the "Transaction" cell between two account names, and don't show at all for legacy rows, B4).
- 👁 Every row is red (§3.6). The search box filters only the linked customer name, so unlinked payees like "Vercel" can't be found, while export uses the payee. There is no status filter.
- The filter row needs about 1050px but only about 700px is available at `md`, and it doesn't wrap. Each filter is at least 288px wide.
- Bulk mode is hidden in the "…" menu, and delete is its only action.
- → Columns: ☐ · Date · Payee/Customer · Description · Accounts (From → To) · **Amount** · Status · Docs · Tags · ⋯. Add Status and "Needs attention" filters, a floating bulk bar, and a mobile card list.

### Transactions: create / edit / split
- 👁 Create has Details / **Import** / Documents tabs. Import duplicates the overflow menu's Import entries, and the Documents tab is a dead placeholder until the transaction is saved. Split is available only after saving.
- 👁 Edit opens with a large 4-step stepper (Draft → Pending → Completed → Reconciled) that takes about a quarter of the sheet. → Show a compact status pill plus a "Next: Complete" button in the header, with the history in the History tab.
- 👁 Legacy transactions show "Cash" in the list, but the edit form opens with *empty* credit and debit pickers.
- 👁 The Documents tab shows two stacked empty boxes (the dropzone, then "No documents attached yet. Drag and drop files above"). "Go to Settings to add document types" is plain text, not a link.
- The rules for automatically moving Draft → Pending differ between create and edit (`use-create-unified-transaction.ts:60-64` vs `sheet:193-198`).

### Import (CSV / ZIP / `/new`)
- **CSV:** the whole page turns into a mapping table, and the original CSV headers are never shown (`import-table.tsx:27-35`). Nothing is mapped automatically. "Continue" works once *any* column is mapped, so unreadable dates silently become today and amounts become 0 (`transactions/page.tsx:110-151`).
- **ZIP:** a blocking `window.confirm` appears for each duplicate. There's no account picker, so every import lands as a draft with no accounts. The results screen is never shown (B13).
- **`/new`:** a full-page copy of the create form plus ZIP import that nothing links to. Delete it.
- → **One Import wizard:** Upload (CSV / ZIP / XML) → Map columns (headers with sample values, auto-mapped) → Preview (per-row errors, duplicate detection, create/update/skip choice, account picker, customer matching) → Results (stays open, links to the imported rows).

### Documents
- 👁 The period filter resets to the current year. "Show Unattached Only" is a toggle button while Accounts uses a switch for the same kind of filter. Upload requires picking a type first.
- You can't attach a document to a transaction from this page. Unattached rows have a pointer cursor but do nothing when clicked. The nav shows an unattached count with nothing behind it.
- → An "Inbox" view of unattached documents, each with suggested matching transactions (amount, date, payee) and one-click "Attach". This is where receipts-to-transactions matching naturally lives.

### Customers
- 👁 An empty table with 6 column headers. → The payee-driven empty state (§3.7).
- There is no customer detail view, only an edit sheet with Details / Bank Accounts / History. Search filters `name` while the list shows the friendly name. On mobile the card covers the nav (B16).
- → A customer detail page: totals, a transactions list, documents, IBANs.

### Accounts and ledger
- 👁 New-account form: "Account type" offers Neutral / Debit only / Credit only, while reports need an account *class* (asset, liability, income, expense…) that is derived from codes and never explained. "Account is open" appears on a *new* account; "Read-only account" has no explanation. The Code placeholder suggests "0001, CASH, VISA", but non-numeric codes break the tree (B15).
- 👁 "Close Year" (irreversible) and "Bulk delete" sit next to Export in the Accounts "…" menu. Year closing also lives in Settings → Accounting.
- 👁 **Ledger:** month rows such as "December 2024 · –€2,493.00" are *closing-balance footers* placed after the month's rows, so they read as headers for the next month. Jan 2025 and Sep 2024 get no row at all. Columns: Date · "Customer (status)" · Amount · Balance; the status appears as tiny grey "pending" text. There's no date filter, edit or export, and the fixed grid gets clipped on mobile.
- → Row click opens the **ledger**; edit goes in the ⋯ menu. Add an explicit **Class** field (Asset / Liability / Equity / Income / Expense) with Type derived from it, and offer a chart-of-accounts template. In the ledger, use sticky month headers with opening and closing balance, a period filter, and a clickable row that opens the transaction.

### Reports
- 👁 The index page is an extra click for only 2 reports, and a button sits inside a link (`reports/page.tsx:49-79`). → Make "Reports" a tabbed page (Income statement · Balance sheet), or put both in the nav as sub-items.
- 👁 Both reports are empty because Cash has no class (B6). Show "**1 account isn't classified** → Fix" instead of "No asset accounts".
- Changing the period replaces the whole page (filter included) with a spinner (no `placeholderData`). There's no export, print or comparison column (previous period). The balance sheet picker is broken (B5).

### Settings
- 👁 Six tabs sit in the black band: General (Default Customer Country + **Tags**) · Accounting · Automation · Integrations · Documents · **Audit**.
- 👁 Integrations is one long page stacking API Keys, Stripe, Bank (Enable Banking, with an RSA key textarea) and Open Finances (about 2,600 lines across 4 cards). The "Enable integration" toggle sits *below* the Sync button that needs it (`bank-integration-card.tsx:1085-1135`).
- Reconciliation conditions (Automation tab) depend on document types (Documents tab) and show an empty card until those exist.
- → A **settings sidebar**:
  - Workspace: General, Accounting & periods, Automation & reconciliation
  - Data: Tags, Document types
  - Connections: integration **tiles** with status ("Connected · last sync 2h ago") that each open their own drawer
  - Developers: API keys, MCP
  - Public page: Open Finances
  - Audit log: move to a top-level page, or keep it under "Security & audit"
- Open Finances: confirm before making finances public (it's a single toggle today), show a **live preview** of the public page, and save title/description on a debounce or with an explicit Save (B7).
- API keys: dismissing the new-key dialog with Esc loses the key without warning.

### Audit log
- 👁 Shows raw IDs (`e3fsh60ysw6oSlkgm5uyzum8`), Clerk user IDs ("by user_2rF0…"), raw field keys (`keyPrefix`, `createdAt`), "empty → value" diffs, and a free-text Resource ID filter.
- → Show resolved names ("API key 'Gredice' created by you"), human field labels, a date range filter, paging past 100, and a link to the record. The Trash tab has no customers section.

### Public Open Finances page, MCP consent, auth
- **Open Finances page:** fetched in the browser, with no page title or share preview. "As of" uses the visitor's clock. Revenue and expenses carry no period label. The URL exposes the Clerk user ID; use a slug instead.
- **MCP consent:** clean already. Add the client app's icon, highlight write/delete scopes, and add a "Not you? Switch account" link.
- **Auth:** production sign-in goes to Clerk's hosted portal (accounts.numera.now). The in-repo `/sign-in` and `/sign-up` pages reference a missing `/wired.svg`, and sign-up says "Welcome Back!". Delete them, or theme the Clerk portal and make these the real pages.

---

## 5. Dead code and cleanup list
- `components/select.tsx` and `features/accounts/hooks/use-select-account.tsx` (unused react-select path)
- `components/ui/{card,checkbox,tabs,table,separator}.tsx` (no imports), and the `yellow` Button variant
- Legacy dashboard widgets: `legacy-widgets-accordion.tsx`, `migration-indicator.tsx`, `data-grid.tsx`, `data-charts.tsx`, `chart.tsx`, `spending-pie.tsx`, `components/dashboard/README.md`. `chart.tsx` and `chart-configurable.tsx` are near-identical, as are `spending-pie.tsx` and `pie-chart-configurable.tsx`.
- `app/(dashboard)/new/page.tsx` (orphaned duplicate of create)
- Four unused helpers in `transactions/validation.ts:203-297`, and the `console.trace` in the transaction form
- react-icons, react-countup and react-select, once replaced
- `app/(auth)/**`, if you keep using the Clerk-hosted portal

---

## 6. Suggested roadmap

**Phase 0: correctness (1–2 days).** Fix B1–B18, starting with B2 (year close), B3 (false delete success), B4 (missing amounts), B1 (dashboard save) and B16 (mobile nav covered). Then the quick wins:
- Add `aria-label`s to icon buttons; make the mobile "Add new" text `sr-only`
- Add `onOpenChange` to the confirm dialog and give Confirm a destructive style
- Add `tabular-nums` to amounts
- Use `bg-popover` instead of `bg-white` in tooltips
- Fix the duplicate tokens in `globals.css`
- Switch react-icons to lucide
- Add `aria-current` and prefix matching to the nav
- Replace `initialFocus` with `autoFocus`

**Phase 1: foundation (about 1 week).**
- `PageShell`/`PageHeader` plus a sidebar and mobile tab bar; remove the negative margins
- A global persisted period with a smart default
- Semantic tokens plus `<Amount>`, `<StatusBadge>`, `<EmptyState>`, `<CardSkeleton>`, `<ChartCard>`
- One `Combobox`
- A single `@/components/ui` import surface; regenerate the shadcn components for React 19
- Decide on dark mode

**Phase 2: tables and forms (about 1–2 weeks).**
- One `DataTable` contract (open on row click, a bulk bar, chips, mobile cards, x–y of N)
- The transaction sheet split into parts on react-hook-form, with a sticky footer
- One status-transition hook, with server-side reconciliation blockers shown as a checklist
- Undo toasts in place of delete confirmations

**Phase 3: flow redesigns (ongoing).**
- The import wizard
- A documents inbox with match suggestions
- Onboarding checklist and chart-of-accounts template
- Dashboard v2 (monthly bars, Needs attention, recent activity)
- Settings sidebar with integration tiles
- Customer detail page
- Ledger v2
- A readable audit log
- An Open Finances live preview
