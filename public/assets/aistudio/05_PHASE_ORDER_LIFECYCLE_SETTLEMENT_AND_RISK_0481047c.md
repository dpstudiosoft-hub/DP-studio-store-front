# Phase 5 — Order Lifecycle (7 States), Post-Delivery Settlement, Return-to-Sender & Daily KPIs

> **Critical Goal:** Guarantee **100% parity** in order state transitions, carry-over queue hygiene, stock restoration idempotency, auto-yellow risk flagging, daily settlement KPIs, historical record retention, and invoice parity.

---

## 1. Exact 7-State Order Machine (`ALLOWED_ORDER_TRANSITIONS`)
Enforce identically in **BOTH** TypeScript (`src/lib/commerce.ts`) **AND** PostgreSQL (`update_order_status_atomic`):

```ts
export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['pending', 'confirmed', 'shipped', 'cancelled'],
  confirmed: ['confirmed', 'shipped', 'delivered', 'returned_to_sender', 'cancelled'],
  shipped: ['shipped', 'delivered', 'returned_to_sender', 'cancelled'],
  delivered: ['delivered', 'settled', 'returned_to_sender'],
  settled: ['settled'],
  returned_to_sender: ['returned_to_sender'],
  cancelled: ['cancelled'],
};
```

- `pending` **cannot** jump straight to `delivered`, `settled`, or `returned_to_sender`.
- `settled`, `returned_to_sender`, and `cancelled` are **terminal states**.
- **NEVER hard-delete historical orders** (`archived_at` + History filter preserve full future Accounts/Ledger sync).

---

## 2. Active Carry-Over Queue vs History Toggle (`GET /api/admin/orders`)
- **Default View (Active Operational Queue):** Shows `pending`, `confirmed`, `shipped`, and unsettled `delivered` orders **across all days** (`status=not.in.(settled,returned_to_sender)`). **Yesterday's unsettled orders MUST NEVER disappear at midnight!**
- **History View (`?status=history`):** Shows terminal **`settled` + `returned_to_sender`** orders cleanly inside a **"History / Settled & Returned"** toggle/filter.
- **Exact Response Contract:** Preserve the **5-key `statusCounts`** (`pending`, `confirmed`, `shipped`, `delivered`, `cancelled`) computed via single-RPC `get_order_status_counts()` (with safe multi-query fallback), alongside sibling:
  - `historyCounts` (`settled`, `returned_to_sender`)
  - `dailySettlement` (`settledCount`, `settledAmountBDT`, `returnedTodayCount`) via `get_daily_settlement_summary(p_day)`

---

## 3. Quick Actions on `Delivered` Rows (`AdminPortal.tsx`)
1. **`Payment Received` (`delivered -> settled`):**
   - Promotes `pending_cod -> verified` while **preserving `delivered_at`**.
   - Sets `settled_at`.
   - Removes row from active `Delivered` queue into **History / Settled & Returned**.
   - Increments **Today Settled** KPI & `settledAmountBDT`.
   - Writes `order.settled` audit event to `public.system_logs`.
2. **`Return to Sender` (`confirmed | shipped | delivered -> returned_to_sender`):**
   - Distinct from `cancelled`!
   - Executes **idempotent `stock_restored_at IS NULL` stock restore** (never double-restores!).
   - Calls `record_customer_return_risk(p_customer_key, p_returned_at)` atomically incrementing `return_count` and setting `last_return_at`.
   - **Auto-Yellow Rule:** Automatically marks customer risk flag **`'yellow'`** when `return_count >= 2` **ONLY if** no manual admin lock (`'red'` or `'green'`) is set! Manual overrides via `POST /api/admin/risk-flags` remain unrestricted and **preserve `return_count` & `account_id`**.
   - Writes `order.returned_to_sender` audit event to `public.system_logs`.

---

## 4. KPIs, Optimistic Updates, Analytics & Terminal Guards
- **Strict Realized Paid-and-Delivered Accounting Rule (`isOrderRealizedPaidAndDelivered`):**
  - Revenue (`totalRevenue`, `todayRevenue`, SQL `get_admin_order_analytics`) and Customer Loyalty Progress count money **ONLY** when `status === 'settled' || (status === 'delivered' && paymentVerificationStatus === 'verified')`.
  - Pending, confirmed, shipped, unsettled COD `delivered`, cancelled, and returned orders **NEVER** count as realized revenue or loyalty spend!
- **Top 4 KPI Boxes + Sidebar Summary:** Show exact **all-time** totals (`Pending`, `Confirmed`, `Shipped`, `Delivered`; `Delivery Pending = confirmed + shipped`, `Delivery Done = delivered`), while keeping `Today Orders` / `Today Revenue` (realized paid-and-delivered only!).
- **Daily Settlement Strip + Sidebar Daily Summary:** Display **`Today Settled` count & BDT amount** and **`Return to Sender` today count**.
- **`handleOrderUpdate`:** Optimistically updates `statusCounts`, drops rows that no longer match an active status filter, and quietly refreshes.
- **Analytics Tab (`AdminAnalyticsSection.tsx`):** Show **7-status breakdown bars** matching `get_admin_order_analytics`.
- **Clients History (`GET /api/admin/clients-history`):** Exclude `returned_to_sender` from lifetime net spend; display **`Returns: N`** badge alongside manual Green/Yellow/Red overrides.
- **Customer Portal Safe Soft-Hide:** Customers may hide past purchase rows from their own history box via **`localStorage` soft-hide** (with **Restore hidden** button) — **NEVER hard-delete real DB orders**!
- **Payment Callback & Meta CAPI `Purchase` Guards:** Block late gateway callbacks or duplicate Meta CAPI `Purchase` fires against terminal `settled` / `returned_to_sender` orders.
- **Order Timeline (`OrderStatusTimeline.tsx`):** Support all 7 states cleanly.
- **A4 Luxury Web & Backend PDF Invoice Parity:** Browser A4 preview/print (`LuxuryCommercialInvoice.tsx`, `maxWidth: '210mm'`, `@page { size: A4 portrait; margin: 8mm }`) & server `/api/orders/invoice` (`%PDF-1.4`) match line-for-line: **DP Fashion's own brand crest logo**, dual-calendar strip (**Gregorian date** + **revised 2019 Bangladesh Bangla calendar** + exact **`Asia/Dhaka` `BST`** purchase time), itemized SKU/color/size, subtotal, **split discounts (`Category Discount`, `Promo Discount`, `Total Discount` + `(Max Cap Applied)` notice)**, 3-zone delivery fee, grand total, payment verification status, and DP Fashion contact footer.

---

## 5. Copy-Paste Prompt for Phase 5
```text
Execute Phase 5 using 05_PHASE_ORDER_LIFECYCLE_SETTLEMENT_AND_RISK.md.
Verify and implement the complete 7-state order lifecycle, strict realized paid-and-delivered accounting rule (`isOrderRealizedPaidAndDelivered`: `settled` OR `delivered && verified`), post-delivery COD settlement (`Payment Received`), `Return to Sender` with idempotent `stock_restored_at IS NULL` restore, auto-yellow risk tracking at `return_count >= 2` (preserving manual Red/Green locks), active carry-over queue vs History toggle, exact 5-key `statusCounts` + `historyCounts` + `dailySettlement`, Daily KPI strip, 7-status Analytics bars, `clients-history` net spend exclusion, safe `localStorage` customer history soft-hide, audit logs, payment/CAPI terminal guards, and A4 crest invoice parity (Gregorian + revised 2019 Bangladesh Bangla calendar + exact `Asia/Dhaka` BST time + split discounts).
- Keep DP Fashion branding/logo on invoices and UI copy.
- Never hard-delete historical orders.
- Run build, `tsc --noEmit`, and tests (including strict accounting, settlement, idempotent return stock restore, and auto-yellow risk tests).
Return a PASS/FAIL table for every checklist item below.
```

---

## 6. Phase 5 Verification Checklist
- [ ] `ALLOWED_ORDER_TRANSITIONS` matches exact 7-state map in both TS and SQL
- [ ] Active queue carries over unsettled `Delivered` orders across days; `?status=history` shows `settled` + `returned_to_sender`
- [ ] `delivered -> settled` (`Payment Received`) preserves `delivered_at`, promotes `pending_cod -> verified`, logs `order.settled`
- [ ] `confirmed/shipped/delivered -> returned_to_sender` restores stock **once** (`stock_restored_at IS NULL`), logs `order.returned_to_sender`
- [ ] `return_count >= 2` auto-marks `'yellow'` without overwriting manual `'red'`/`'green'`; manual overrides preserve `return_count` & `account_id`
- [ ] Exact 5-key `statusCounts` + `historyCounts` + `dailySettlement` returned via RPCs
- [ ] Strict realized paid-and-delivered accounting rule (`isOrderRealizedPaidAndDelivered`: `settled` OR `delivered && verified`) enforced across Admin revenue KPIs, SQL `get_admin_order_analytics`, and Customer Loyalty Progress
- [ ] Top KPIs, sidebar Daily Summary, Today Settled / Return strip, `Returns: N` badges, and 7-status Analytics bars all accurate
- [ ] `clients-history` excludes `returned_to_sender` from lifetime net spend
- [ ] Customer Portal history hide uses `localStorage` soft-hide + Restore button (never deletes DB orders)
- [ ] Payment callbacks & Meta CAPI `Purchase` guarded against terminal settled/returned orders
- [ ] Historical orders are **never hard-deleted**
- [ ] A4 Web & `%PDF-1.4` invoices match line-for-line (**DP Fashion logo**, Gregorian + revised 2019 Bangladesh Bangla calendar + exact `Asia/Dhaka` BST time, split Category/Promo/Total discounts + cap notice)
