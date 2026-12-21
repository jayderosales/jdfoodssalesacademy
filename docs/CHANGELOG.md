# Changelog

## 2026-12-21 — CEO reports: sales reports (summary, item, category, employee, payment type, receipts, discounts)
- **CEO reports → Sales reports** (new menu item; also linked from CEO reports → Sales): seven tabs for this month, last month, the last 30 days, the year to date or any dates:
  - **Sales summary**: gross sales, discounts, net sales, cost, gross profit, margin, orders and average order, with a by-day table.
  - **Sales by item / by category / by employee** (the order's sales rep): qty, orders, gross, discounts, net, cost, gross profit and margin, with totals.
  - **Sales by payment type**: confirmed payments by method, by date received (money in, not sales).
  - **Receipts**: one row per released order with customer, employee, channel, items, discounts, total and paid status.
  - **Discounts**: any line sold below its price-list price, by kind (% discount, customer/price-list price, price changed on the order) and line by line.
- **⬇ Download Excel (all reports)**: one sheet per report.
- Same basis as the other CEO sales figures (released orders, VAT-inclusive). "Sales by modifier" from POS systems has no equivalent here (orders have no modifiers). New functions `sales_report_lines` and `sales_report_payments` (CEO only), migration 20261221000001 applied to Supabase. Totals are added up in centavos (`src/lib/sales-reports.ts`, unit-tested).
- 367 tests.

## 2026-12-18 — CEO reports: cost of goods sold, with Excel download
- **CEO reports → Cost of goods sold** (new menu item; also a "Cost of goods sold this month" tile on the overview): COGS, sales, gross profit and margin for this month, last month, the last 30 days, the year to date or any dates; a **by product** table with totals; and the cost-of-sales accounts from the books beside it.
- **⬇ Download Excel**: the same figures as a spreadsheet (by product with live formulas and totals, plus a Books sheet).
- COGS comes from the stock ledger: each sale is costed at the average cost on the day the order was released; customer returns put the cost back. Products sold with no cost on record are flagged. New function `ceo_cogs(from, to)` (CEO only), migration 20261218000003 applied to Supabase.
- 354 tests.

## 2026-12-18 — Inventory value at cost and SRP (Costs & prices, CEO reports)
- **Costs & prices** shows each product's **value at cost** and **value at SRP** (on hand × saved cost / SRP) and the **total** at the top and bottom, for all products or the filtered brand/category. Totals are added up exactly in centavos.
- **CEO reports → Inventory on hand (live)**: inventory value at cost, at SRP, potential gross profit, and a **by warehouse** table. It counts products with stock but no cost or SRP so gaps are visible. New function `ceo_inventory_value()` (CEO only), migration 20261218000002 applied to Supabase.
- 353 tests.

## 2026-12-18 — Package-size units: gallon, liter, 500ml, 350ml, 60ml
- New units **gallon, liter, 500ml, 350ml and 60ml**. Each sauce size is its own product counted in bottles, so these units are linked one-to-one to the matching bottle products (49 gallon, 57 liter, 48 × 500 ml, 18 × 350 ml; no 60 ml products yet). Entering "gallon" for P1-GAL on a production report, receipt or count now works and counts as 1 bottle.
- Unit codes may now contain numbers (e.g. 500ml). Migration 20261218000001 applied to Supabase.

## 2026-12-08 — Add bank and e-wallet accounts from Cash and banks
- **Accounting → Cash and banks → + Add a bank or e-wallet account** (finance head / anyone allowed to manage the chart of accounts): type (bank, e-wallet or cash fund), name, optional last 4 digits and a note. It creates a ledger account under Assets with the next free code (1070, 1080, 1090, then 1061–1099), so it shows at once in Cash and banks, statement import, supplier payments, expenses and payment-method mapping.
- Only the last 4 digits are stored (bank details are a restricted data class). Opening balances are entered as a journal entry.
- 349 tests.

## 2026-12-08 — Printable warehouse slip for orders
- **Print warehouse slip** on every placed order (and **Print slip** on each Fulfilment card) opens a one-page slip and the print dialog: order number, customer (code, mobile, email), **deliver-to** name, phone and address, **courier**, **notes** (boxed), items with tick boxes and quantities (no prices), the pick list by bin/lot/expiry (earliest expiry first), payment status, and sign-off lines for picked / checked / packed / handed to courier, plus tracking no. and box count.
- Unpaid prepaid orders print a "NOT YET PAID: do not hand to the courier" banner; cancelled or returned orders print "DO NOT SHIP". Print → Save as PDF also works.

## 2026-12-07 — Email sends through Brevo; product photos
- **Emails now go out through Brevo** (owner signed up 2026-12-07). Set **BREVO_API_KEY** and **EMAIL_FROM** in Vercel; Resend still works if RESEND_API_KEY is set instead (Brevo wins if both are). One shared sender handles order emails, staff notification emails and lead blasts. Optional EMAIL_REPLY_TO.
- Lead blasts send each email separately with a List-Unsubscribe header; one bad address no longer fails the whole batch.
- **Every product has a photo**: 306 matched from the company Google Drive folder, the rest show the JD Foods logo until a real photo is added (scripts/data/2026-12-07_product_photos.sql, already applied). Photos load only while the Drive files stay shared "anyone with the link".
- 347 tests.

## 2026-12-07 — New orders alert the executives by email
- **Every placed order** (online shop or staff, prepaid or credit) now notifies the **CEO, COO, CFO and CMO** in the app bell and by **email**: "New order SO-…: ₱total", with the customer, the channel and a link to the order. Before this, only the sales head and operations manager were told, in the app only.
- Which roles count as executives is a setting (`app_settings.executive_roles`). Each person can still switch the email off under Notifications.
- **Staff notification emails now actually send.** Any rule marked "Also email" (e.g. customer payments to check) goes out through Resend, right after the action and in the daily cron. Each email is retried up to 3 times and skipped after 3 days. Company email delivery is switched on.
- **Customers get emails for staff-entered orders too** (phone, field, walk-in), not only online-shop orders. The email goes to the order's email or the customer's email on file. Credit orders get an "order confirmed" email.
- 344 tests. Migrations 20261211000004 and 20261211000005 applied to Supabase.

## 2026-12-07 — Email blasts to leads
- **Leads → Email blast**: write one email and send it to **all leads with an email address**, or only to leads in chosen **stages** (New, Contacted, Qualified, Proposal, Negotiation, Won, Lost). It shows how many leads it will reach before you send.
- `{{name}}` and `{{business}}` personalise each email. Each email carries the logo and an **unsubscribe link**. Unsubscribed addresses are never emailed again, and each address gets only one email per blast, even if several leads share it.
- **Save and email me a test** before sending. Once sent, a blast can't be edited. Progress (sent, waiting, failed, skipped) shows on the blast page. A blast can be stopped part-way.
- Sent through Resend in batches of 100, in the background. A provider error is retried up to 3 times per address.
- Who can send: sales head, marketing (CMO) and the CEO (new permission `sales.campaigns.send`).
- Also: `/api/cron` is now reachable by Vercel Cron (it was being redirected to the sign-in page).
- 342 tests. Migration 20261211000003 applied to Supabase.

## 2026-12-07 — Proof of payment on orders, approval from the order
- **Staff order page**: record a payment with a photo of the receipt, or **Add proof** to a payment still waiting. Each payment shows **View proof of payment**.
- **Payment approval on the order**: finance sees **Confirm payment** and **Reject** next to each waiting payment, with the proof. The person who recorded a payment can't confirm it.
- **Customer order page**: while a payment is being checked, the customer can still **add or replace the proof photo**. It attaches to the same payment (no duplicate payment) and finance is notified.
- 335 tests. Migration 20261211000002 applied to Supabase.

## 2026-12-07 — Sales: repricing by price list and negotiated discount
- **Price lists can be a % off SRP** (Sales → Prices: e.g. Reseller 15%, Distributor 25%, Corporate 10%). A fixed price for a product on a list still wins, and customer-specific prices still win over both.
- **Change prices on an order** (order page → "Change prices"): apply another price list (the customer is a reseller, distributor or corporate account) and/or an agreed price or extra discount per line. Allowed until a payment is confirmed. Then prices lock.
- **Rep discount limit**: reps can go up to 10% below the price list on their own (setting on Sales → Prices, admins only). Bigger discounts need the sales head or CEO. Enforced in the database.
- Shop customers get an **"updated total" email** (with the bank details) when a placed order is repriced.
- Checkout requires the proof-of-payment upload. Email is required at checkout.
- 333 tests. Migration 20261211000001 applied to Supabase.

## 2026-11-26 — Shop: order emails, email required, logo
- **Email is required at checkout.**
- **Customer emails** for shop orders: order confirmation (items, total, bank details, link to upload proof), payment confirmed, ready for the courier (pickup address), shipped (courier + tracking), delivered, cancelled (with the reason). Each step sends once. Emails go out right after the action, plus a daily backup run (Vercel cron, needs CRON_SECRET). They stay queued if email isn't set up yet, and are skipped after 3 days.
- Sent through Resend once RESEND_API_KEY and EMAIL_FROM are set in Vercel (and the sending domain is verified in Resend).
- **Logo**: the shop header, landing page, login page and customer emails use the logo uploaded in **Settings → Branding** (wide logos like the oval JD Foods logo are supported). The placeholder shows until one is uploaded.
- Text messages (SMS) not built yet. Planned for "order placed" and "payment confirmed" once a provider is chosen.
- 330 tests. Migration 20261210000004 applied to Supabase.

## 2026-11-26 — Shop: bank details and proof-of-payment upload
- **Checkout** now shows where to pay (bank, account name, account number, with copy buttons) and lets the customer attach a photo or PDF of their proof of payment before placing the order. Phone photos are shrunk before upload.
- **Order page**: same bank details. One form takes a photo, a reference number, or both (bank transfer, GCash or Maya).
- Proofs are stored privately. Guests have no account, so the server stores them after checking the order number + mobile. A pending payment is created and finance gets the usual notification. **Sales → Payments** shows "View proof of payment" (10-minute private link, finance and sales heads only). Nothing is confirmed automatically.
- Bank details are settings: **Settings → Online shop** (bank, account name, account number). Set to Unionbank · Jay De Rosales Venture Corporation · 002610027479.
- **Inventory → Products** has an **Available** column (sellable quantity across warehouses). Opening stock of 100 per product (385 products, ₱0 cost until real costs are entered) was loaded into Plaridel FG warehouse.
- 326 tests. Migrations 20261210000002–03 applied to Supabase.

## 2026-11-26 — Speed, whole-app simulation, Scan a document moved
- **Server moved to Singapore** (Vercel region sin1, next to the database). It ran in Washington, USA, so every database call crossed the Pacific twice (~200 ms each, several per page).
- **Reports 80–130× faster at volume.** Row-level security checked permissions once per row; now broad checks run once per query (same access rules, all role tests pass). With a year of data: CEO snapshot 18.9 s → 0.17 s, trial balance 7.7 s → 0.06 s, sales breakdowns 3.3 s → 0.04 s.
- **Faster page shell**: the top-bar approvals count and other layout data load in one parallel round trip; the "last active" update runs after the page is sent.
- **Whole-app simulation** (supabase/tests/simulation.test.ts): one business day through every module (buy, receive, QA, bill, pay supplier, sell, pay, pack, release, deliver, petty cash, production, transmittal, CEO reports) with the books checked, plus a year of volume with every report timed (fails if any report takes over 1 s).
- **Scan a document** moved from the main sidebar to a tab in Inventory and in Accounting (each showing only its own document types). The barcode scanner tab is now "Scan barcode".
- 325 tests. Migration 20261210000001 applied to Supabase.

## 2026-11-26 — Phase 6: CEO reports (Command Center)
- New **CEO reports** section (CEO only). **Overview**: sales today, month to date and year to date (vs last month), gross profit and margin, sales vs target with the month's pace, a 30-day daily sales chart, cash and bank, customers overdue, supplier bills due in 7 days, payments to confirm, inventory value, out of stock / below minimum, near-expiry, today's production, orders waiting for stock, approvals waiting for you, escalated items, unposted accounting events. Every number links to its details.
- **Sales**: daily, month to date, year to date, any date range, by channel, brand, rep, top customers and top products, vs monthly and year-to-date targets.
- **Production**: the daily manufacturing production report (by day, with lots and the supervisor's report) and a 7-day grid by product.
- **Incomplete orders**: the daily incomplete-fulfilment report (paid orders waiting for stock, missing items, days waiting) and the products still to make or buy.
- **Receivables** and **Payables** reports: aging summary, by customer / supplier, bills due within 7 days, payments waiting for approval or release. Uses the same figures as Accounting.
- **Training**: each rep's skill score, level, at-risk flag, quizzes passed, roleplays in the last 30 days, last training, next to sales this month vs their target.
- **Targets**: monthly company targets for the year and per-rep targets. Reps can see their own target.
- **Morning summary** at 7:00 Manila: yesterday's sales, month and year to date vs target, collections, overdue customers, bills due, approvals, production and stock alerts. Shows in the notification bell now and arrives by email once email (Resend) is switched on.
- 323 tests (3 new CEO-report DB tests). Migration 20261209000001 applied to Supabase.

## 2026-11-26 — Fulfilment: incomplete orders; Accounting: disbursements
- **Fulfilment → Incomplete — waiting for stock** (new first column): paid or credit-approved orders that still miss items (usually pre-orders, or stock that ran out) move out of To pack / Packing. Each card shows "SKU short N (available now: M)". The normal button appears as soon as available stock covers the shortage, and stock is reserved automatically at Ready for pickup.
- **Products short** card under the board: what all incomplete orders still need per product, what's available, and what's still to make or buy.
- **Accounting → Disbursements** (new tab): all money out for a period (default this month) in one list: paid supplier payments, petty cash released, and company-paid expenses. Shows totals by type and by account paid from, status (expense journals waiting for the CEO are flagged), and links to the payment, request or journal (plus the receipt photo).
- Record a company-paid expense from Disbursements: **Scan a receipt** (the AI reads it), or **Record an expense** by typing it. Both create a draft journal (expense + input VAT / cash) for the CEO.
- 320 tests (3 new shortage unit tests). No database change.

## 2026-11-26 — Manufacturing: daily production report
- New **Manufacturing** tab (sidebar) for the production supervisor: start the day's report (date, plant, shift/line), add what was made (finished good, quantity and unit, lot no., mfg date, expiry), then **Submit**, which locks it. No approval step.
- Expiry defaults to mfg date + the product's shelf life. Only finished goods can be reported, and the same product + lot can't be reported twice. Photos can be attached.
- The overview shows output by product for today and any date range (default: last 7 days), plus your reports not yet submitted.
- Record only for now (owner's choice): inventory isn't changed. Finished goods still go into stock through Inventory → Receipts.
- Who sees it: Manufacturing personnel, Operations manager and COO can report; QA can view. The CEO and auditors see everything.
- 317 tests (3 new production DB tests). Migration 20261208000001 applied to Supabase.

## 2026-11-26 — Scan a document (photo encoding)
- **Take a photo, check, save.** New **Scan a document** page (sidebar, and buttons on Receipts, Transfers, Supplier invoices, Payments and petty cash). The AI reads the photo or PDF into a form next to the picture. Every field can be corrected, names are matched to products, suppliers, customers and locations, and nothing is saved until a person confirms. A scan never posts, approves or moves stock by itself.
- **Inventory:** a *supplier delivery slip* becomes a receipt against its PO (quantities, lots and expiry prefilled; lots go to QA quarantine) or a draft stock receipt when there's no PO. *Goods sent between sites* becomes a draft transfer that picks released stock earliest-expiry first (or the lot on the slip).
- **Accounting:** a *supplier bill* becomes a draft supplier invoice (with its PO, or as an expense bill that goes to the CEO). An *expense receipt* liquidates a released petty cash request, or becomes a draft journal (expense + input VAT / cash) when paid from a company account. A *customer payment slip* becomes a pending payment for finance to confirm.
- **Document transmittals** (new): list the invoices, ORs, cheques and other papers sent to accounting (scan or type). Accounting ticks each one off when it arrives. The sender can't receive their own transmittal.
- **Petty cash liquidation:** released requests show their receipts against the amount and what's left to liquidate or return. The same official receipt (store + OR no.) can't be claimed twice.
- Records made from a scan show the **scanned original**. Everyone signed in can now see the names of expense accounts (for liquidations), but no balances.
- Reading photos needs `ANTHROPIC_API_KEY` in Vercel. Without it, the scan is saved and the form opens empty to type in.
- 313 unit/DB tests (5 new scan/transmittal/expense DB tests, 4 matching unit tests). Migration 20261207000001 applied to Supabase.

## 2026-11-26 — Phase 5a: accounting core
- **The books post themselves.** Sales post at *Ready for pickup* (receivables, sales by brand and channel, output VAT). Confirmed customer payments, stock movements (cost of goods sold, losses, samples, gains) and cost revaluations post too. So do matched supplier invoices (goods received not invoiced, price variance, input VAT, payables), paid supplier payments and released petty cash. Returns and voids reverse the original entry.
- **Parallel run:** every entry is marked *test* until the finance head starts the official books (Periods & setup). Starting deletes the test entries and opening balances are pasted from the Excel trial balance.
- **Chart of accounts:** a starting Philippine chart (57 accounts, accountant to review), payment method → bank account mapping. Accounts used by automatic postings can't be repurposed, and no account can be deleted.
- **Journals and ledger:** manual entries go to the CEO and post on approval, posted entries are locked (reversal only), and journals must balance (DB). The ledger has running balances and every line links to its journal and source document.
- **Periods:** close, reopen, lock. Nothing posts into a closed or locked month. A month can't close while events are unposted or manual journals are pending. **Unposted queue** with the reason and Retry.
- **Receivables and payables aging** (not yet due, 1–30, 31–60, 61–90, 90+), drill to each order or invoice.
- **Supplier payments:** pick a supplier and every ready invoice is added. Withholding tax is calculated at the supplier's rate on the net-of-VAT amount. The CEO approves, then finance marks it paid with the bank reference and attaches proof. Can't pay more than is open.
- **Banks:** balances, statement import (paste CSV), auto-match (same amount within 3 days), manual match/unmatch, lists of what's unmatched on each side. **Petty cash release** posts the expense.
- **Reports:** profit and loss, balance sheet, trial balance (all with "official only" switch), monthly VAT (output − input), withholding tax for BIR 2307. Every number links to the ledger.
- 304 unit/DB tests (16 accounting DB tests, aging unit tests). Migrations 20261206000001–02 applied to Supabase.

## 2026-11-26 — Phase 4: procurement
- **Suppliers**: accreditation (pending → approved → blocked with a reason), contacts, documents (BIR 2303, FDA LTO, quotes), payment terms, VAT status, and **bank details visible to finance only** (every view logged). Supplier price list per item and unit, with MOQ, lead time and last price paid.
- **Purchase requests**: any staff member asks for items; the buyer orders them or declines with a reason. Inventory → Reorder has a "Create purchase request" button for everything below its minimum.
- **Purchase orders**: from requests or from scratch, VAT-inclusive or exclusive pricing, discounts, totals split into net and VAT. **Every PO goes to the CEO.** Approved POs are locked (Revise = back to draft and a new approval). Print / Save as PDF for the supplier, then mark it sent. Cancel or close with a reason.
- **Receiving against a PO**: the PO page has a Receive section (qty, lot, expiry). Lots go to QA quarantine as before, cost is the PO price without VAT, over-receipt beyond 5% is blocked (setting), and the PO moves to partly received or received.
- **Supplier invoices with 3-way match**: prefilled with what was received and not yet billed. Matching checks price (1% tolerance, setting) and quantity received; duplicate supplier invoice numbers are blocked. A match means "ready to pay"; variances (including charges not on the PO) go to the CEO.
- **Procurement overview**: requests to order, POs waiting for the CEO, late deliveries, variances, spend this month by supplier, and supplier performance (on time, fill rate, QA rejects).
- VAT rate (12%) is a setting marked "needs verification" until the accountant confirms it.
- 285 unit/DB tests (9 new procurement DB tests). Migration 20261205000001 applied to Supabase.

## 2026-11-26 — Phase 3: sales, CRM and online shop
- **Public landing page** at `/` and **online shop** at `/shop`: catalog by brand and category with search, product pages, cart, one-page checkout with no account needed, order page with payment instructions and reference entry, and order tracking by order number + mobile. Guests pay SRP; signed-in customers see their price list.
- **Customers** with price lists (Retail = SRP, Regular, Corporate, Distributor, Reseller), customer-specific prices, contacts, addresses, credit terms and limit, on-hold flag, opening balance, and a 360 page (owes, overdue, orders, payments, activity).
- **CRM**: leads pipeline board (new → won/lost, lost needs a reason), convert lead to customer, calls/messages/tasks, and **field visits with GPS check-in**.
- **Sales orders** from every channel in one pipeline. Stock is **reserved (FEFO) when placed** and **deducted only at "Ready for pickup"**, which the database allows only when the order is paid or credit-approved. Discounts need permission. Credit orders over the limit, overdue or on hold go to the CEO.
- **Payments**: bank transfer, GCash, Maya, cash or cheque. Customers can send their reference from the order page. Finance confirms, and whoever recorded a payment can't confirm it. PayMongo checkout and webhook are built and switched off until the keys are set.
- **Fulfilment board** (to pack → packing → waiting for courier → with courier), pick list by lot and bin, courier and tracking number (the customer pays the courier), delivered, and returns into a non-sellable RETURNS bin.
- **Billing invoices** issued at release, plus an **official SI register** (booklets) with duplicate blocking and alerts for skipped numbers, numbers outside any booklet, and invoices without an SI.
- Unpaid shop orders auto-cancel after 48 hours (setting) and free their stock. **Settings → Online shop** holds the payment instructions. Products get a shop description and photo link.
- 271 unit/DB tests (20 new sales DB tests, 13 new unit tests). Migrations 20261204000001–02 applied to Supabase.

## 2026-11-26 — Phase 2: products, inventory & warehouse
- **Product master**: 393 SKUs loaded from the May 2026 SRP list (5 brands, 34 categories, 18 pre-order). Units and conversions, barcodes, bundles, shelf life, FDA CPR fields. The Academy's training "products" table is now `academy_products`.
- **Product cost and price editing**: cost card on each product page and a bulk **Costs & prices** sheet (SRP + cost, margin, changed cells highlighted). Changing cost while stock is on hand is a revaluation: reason required, logged with the value difference.
- **Stock ledger**: append-only movements, balances by location/bin/batch, moving weighted-average cost, no negative stock, QA gate (only released batches can leave), FEFO reservations.
- **Documents**: receipts, two-step transfers (in transit, short receipts alert the ops manager), adjustments and cycle counts through approvals (≤ ₱5,000 operations manager, above CEO), blind counts with offline save on the phone.
- **Batches & expiry**: QA release/hold/reject, near-expiry alerts and automatic expiry each night (pg_cron), heat-map.
- **Reorder** levels and suggestions, **Scan** page (camera or SKU), inventory health overview (value, near-expiry, slow-moving, quarantine).
- Import templates for products and opening stock.
- 239 unit/DB tests. Migrations 20261203000001…06 applied to Supabase (06 tightens function grants flagged by the security advisor).

## 2026-11-26 — Phase 1b: shared engines
- **Document numbering** (gapless, per year), **attachments** on any record (private, 5-minute links, phone camera), **event outbox** with automatic retry and a Background jobs screen.
- **Notifications**: rules + personal preferences, live bell (Realtime), Notifications page, mark read. Email built but switched off until Resend is set up.
- **Escalation** in working hours (Mon–Sat 8:00–17:00 Manila, PH holidays): 24h → supervisor, 48h → CEO + executive risk feed on the dashboard. pg_cron runs it every 15 minutes.
- **Approval engine**: amount-based policies, inbox (desktop + phone) with count in the top bar, approve / reject / return with comment, no self-approval, delegation, cancel, full audit.
- **Petty cash requests** (reference document): up to ₱50,000 → Operations manager, above → CEO; receipts as attachments.
- **Shared components**: DataTable (search, filters, date range, sort, column chooser, saved views, Excel export, phone cards), RecordPage, KpiCard, StatusBadge, MoneyInput, QtyWithUoM, DateRangePicker, Scanner.
- **Import tool**: upload Excel/CSV → match columns → row-level errors → import all-or-nothing; templates for employees and locations.
- **Settings**: approval policies, working hours & holidays, notifications & escalation, document numbering, background jobs.
- 211 unit/DB tests. Migrations 20261202000001…04 applied to Supabase.

## 2026-11-26 — Public address
- Vercel project now answers on **app.jdfoods.ph** (jdfoods.vercel.app was taken by another account). `NEXT_PUBLIC_SITE_URL` updated for production. Waiting on the DNS record and Supabase redirect URLs (docs/SETUP_ACCOUNTS.md).

## 2026-11-26 — Phase 1a: Foundation (platform)
- **Organization:** entities (one: JD Foods), locations (type, holds inventory, pickup point), departments (head), positions, employees (supervisor line, loop-proof). Academy branches became locations. Screens under Administration → Organization.
- **RBAC:** permission catalog, 21 built-in roles (20 from PROMPTS.md + Operations manager), custom roles, role grants scoped to a location/department with optional end date. `has_permission*` SQL helpers; a role manager can only grant roles whose permissions they hold, never to themselves; at least one Super administrator always remains. Academy owner/manager/rep moved onto RBAC (owner → Super administrator + CEO, manager → Sales head, rep → Sales representative); `profiles.role` is now a read-only cache of the Academy level.
- **MFA enforced in the database** for staff (aal2 required for any data except one's own profile); TOTP enrol/verify page; admin "reset two-step sign-in". Switch in Settings for rollout.
- **Sign-in security:** login history incl. failed attempts, remembered devices + new-device email, idle sign-out (browser timer + server check), configurable timeouts.
- **External self-registration** (customer/distributor/supplier) → pending → admin approval → portal role; portal placeholder page.
- **Audit v2:** field-level diffs, restricted flag, append-only audit log, every table audited or explicitly exempt (DB test), restricted-read log, History panel on user/employee/role pages, audit search with filters.
- **App shell:** permission-driven sidebar with sections, top bar (Ctrl+K search, notifications, user menu), Settings (company profile, sign-in security, branding, training settings, privacy), "coming soon" module pages for admins.
- **Tooling:** ESLint, Prettier config, Playwright (smoke + Phase 1a flow), GitHub Actions CI, PWA manifest + service worker + offline page.
- **Tests:** 176 unit/DB tests (37 RBAC matrix/rules, 11 audit/registration/sign-in, existing 33 Academy RLS tests kept passing) + 3 Playwright smoke tests.
- Migrations `20261201000001…05` applied to the Supabase project (via the Supabase connector); starter Kamuning office and 9 departments added.

## 2026-11-26 — Follow-up answers recorded
- Shopify Advanced, petty cash ₱50k (ops manager), Supabase data resettable, SI booklets, manual courier booking from 2 pickup locations with client-paid shipping, separate distributor/reseller lists + customer-specific prices. Docs updated; 2 questions still open.

## 2026-11-26 — Kickoff answers recorded
- Recorded the 10 kickoff answers in OPEN_QUESTIONS.md and their design effects in DECISIONS.md (single entity, SI monitoring, courier-only delivery, CEO-centred approvals).
- Updated CLAUDE.md (business facts, approval seeds, escalation ladder), the phase plan (1a, 3b, 10) and COMPANY_FACTS.md. Added 6 follow-up questions.
- Checked the uncommitted Academy work: typecheck passes, 111/111 tests pass.

## 2026-11-25 — JD FOODS OS kickoff (Prompt 0)
- Decided to grow the Sales Academy repo into JD FOODS OS (see DECISIONS.md).
- Added draft CLAUDE.md, docs skeleton (MODULES, OPEN_QUESTIONS, DECISIONS, CHANGELOG, COMPANY_FACTS), adjusted phase plan (docs/plans/phase-plan.md), accounts list (docs/SETUP_ACCOUNTS.md) and extended .env.example.
- No application code changed.

## Before 2026-11-25 — JD Foods Sales Academy
- Phases 1–3 (auth, roles, teams, schema + RLS, content, learning paths, quizzes, AI roleplay, manager review), Reports page, team sign-up links. See git history and README.md.
