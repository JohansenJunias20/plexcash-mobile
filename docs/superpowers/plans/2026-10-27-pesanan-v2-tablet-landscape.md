# Tablet Landscape View for Pesanan V2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide an expansive, multi-column web-like order card and toolbar layout for Pesanan V2 on tablet landscape orientation in `plexseller-mobile`, while preserving the exact existing phone & portrait mobile screen without any regression.

**Architecture:** Use the existing `useOrientation()` hook to detect `isTablet && isLandscape`. Create a dedicated component `PesananV2WebOrderCard.tsx` that mirrors the exact header, horizontal columns (Produk & thumbnail, Total Qty, Total Harga & HPP, Alamat, Tanggal & Catatan, Kurir & Resi), and footer action bar from the web's `Pesanan V2.tsx`. In `PesananV2Screen.tsx`, switch between `PesananV2WebOrderCard` (tablet landscape) and `PesananV2OrderCard` (portrait/phone) seamlessly while sharing all underlying business logic and state.

**Tech Stack:** React Native, Expo, TypeScript, `@expo/vector-icons`, `moment`, `expo-clipboard`, `react-native-flash-message`.

**Spec:** Direct request to replicate the web Pesanan V2 card layout (`Server/view/Components/core/Ecommerce/Pesanan V2/Pesanan V2.tsx`) for tablet landscape mode in `plexseller-mobile/screens/ecommerce/PesananV2Screen.tsx`.

## Global Constraints
- Target workspace: `c:\Users\johansen\Documents\github\plexseller-mobile`.
- Phone and portrait tablet modes MUST remain completely unchanged and functional.
- Zero breaking changes to `OrderDetail` navigation parameters or API contract (Rule 34 backward-compatibility).
- Strict adherence to Rule 35: Preserve `fetchIdRef` anti-stale guard on all fetches.
- No DDL in runtime (Rule 33).
- Must run local TypeScript verification without any new compilation errors.
- Commit locally in `plexseller-mobile` when complete without pushing (Rule 15 & Rule 34).

## Review Focus
1. Orientation Transition: Rotating tablet between landscape and portrait smoothly switches between `PesananV2WebOrderCard` and `PesananV2OrderCard` without re-fetching or losing selection state.
2. Order Selection & Bulk Actions: Checkbox toggle in tablet landscape card synchronizes with `selectedOrders` Set and bulk action toolbar.
3. Multi-item Display: Orders with multiple items cleanly display first item + clickable badge to view remaining items in a lightweight modal.
4. HPP & Profit Info: Respects `access?.master?.show_hpp` permission before displaying modal/profit info.
5. Action Buttons: Actions (Detail, Cetak Label, Terima Pesanan, Tolak Pesanan, Pengingat Pembayaran) trigger identical callbacks and navigations as mobile cards.

---

### Task 1: Create `PesananV2WebOrderCard` Component

**Files:**
- Create: `c:\Users\johansen\Documents\github\plexseller-mobile\components\PesananV2WebOrderCard.tsx`

**Interfaces:**
- Consumes: Order data object, status flags, callbacks identical to `PesananV2OrderCardProps`.
- Produces: `PesananV2WebOrderCard` React component rendering a wide multi-column card matching `Pesanan V2.tsx` on web.

- [ ] **Step 1: Define `PesananV2WebOrderCardProps` interface matching `PesananV2OrderCard`**
  Ensure all props (`order`, `isSelected`, `onToggleSelect`, `onPress`, `isUnpaidTab`, `isPesananBaruTab`, `isReminded`, `onOpenTemplateSetting`, `onReminderSuccess`, `onAcceptOrder`, `isAccepting`, `scheduledInfo`, `onCancelSchedule`, `onRejectOrder`, `hideCheckbox`, `hideActions`, `showItemPrice`, `highlightSkus`) are strictly typed.

- [ ] **Step 2: Implement Web Card Header**
  Implement:
  - Left colored border indicator matching status color.
  - Checkbox with selection state.
  - Status badge (e.g. PESANAN BARU, SIAP DIKIRIM, etc.).
  - Nomor Pesanan (selectable, blue text).
  - Chips: Booking SN, Dibatalkan oleh, Sudah/Belum Dibuat penjualan, Sudah/Belum Lunas.
  - Right: Platform badge (Shopee, Tokopedia, TikTok, Lazada, Blibli) with icon/styling, Nama Toko (ecommerce_name), Batas Kirim / Waktu tersisa, Mini badges (Sudah/Belum Pack, Sudah/Belum Cetak).

- [ ] **Step 3: Implement Web Card Multi-Column Body**
  Create horizontal flex row with columns:
  - **Kolom Produk (flex: 3.5)**: Thumbnail image (with fallback icon), product title (2 lines max), SKU, Variasi, `Qty x Harga Jual`, "+ X produk lainnya" button opening full items modal, and Catatan Pembeli.
  - **Kolom Total Qty (flex: 1)**: Label "Total Qty", value `total_items`.
  - **Kolom Total Harga & Margin (flex: 2)**: Label "Total Harga", formatted nominal, Info icon for HPP tooltip/modal (if `show_hpp` allowed), Payment method badge (COD / Transfer).
  - **Kolom Alamat (flex: 2.2)**: Label "Alamat / Pembeli", buyer username, buyer city.
  - **Kolom Tanggal (flex: 1.8)**: Label "Tanggal Pesanan", formatted datetime, Catatan Penjual.
  - **Kolom Kurir & Resi (flex: 1.8)**: Label "Kurir", courier name, label "Nomor Resi", resi code with copy button.

- [ ] **Step 4: Implement Web Card Footer with Action Buttons**
  Implement:
  - "Detail Pesanan" button (calls `onPress`).
  - "Cetak Label" button (if resi available or print supported).
  - "Terima Pesanan" / "Tolak Pesanan" buttons (for PESANAN BARU tab).
  - "Ingatkan Pembeli" button (for BELUM DIBAYAR tab).
  - "Terima/Tolak Pembatalan" buttons (for PEMBATALAN tab).
  - "Buat Penjualan" indicator/button if applicable.

- [ ] **Step 5: Verify Component Compilation**
  Check that `PesananV2WebOrderCard.tsx` has no syntax or typing errors.

---

### Task 2: Integrate Tablet Landscape Layout in `PesananV2Screen`

**Files:**
- Modify: `c:\Users\johansen\Documents\github\plexseller-mobile\screens\ecommerce\PesananV2Screen.tsx`

**Interfaces:**
- Consumes: `useOrientation` from `../../hooks/useOrientation`, `PesananV2WebOrderCard` from `../../components/PesananV2WebOrderCard`.
- Produces: Dual-mode rendering in `PesananV2Screen` based on `isTablet && isLandscape`.

- [ ] **Step 1: Import `useOrientation` and `PesananV2WebOrderCard`**
  Add hook call `const orientation = useOrientation();` and compute `isTabletLandscape = orientation.isTablet && orientation.isLandscape;`.

- [ ] **Step 2: Update `FlatList` `renderItem` to switch components**
  If `isTabletLandscape` is true, render `<PesananV2WebOrderCard ... />` with all existing props and callbacks wired up.
  If false, continue rendering `<PesananV2OrderCard ... />`.

- [ ] **Step 3: Enhance Tablet Landscape Header & Filter Bar**
  When `isTabletLandscape`:
  - Show a wide filter/search bar that takes advantage of horizontal space.
  - Display search input, store filter dropdown, and action buttons side-by-side cleanly.
  - Add tablet-optimized horizontal padding to `listContent` for clean card borders.

- [ ] **Step 4: Verify Orientation Switch Responsiveness**
  Ensure rotating between landscape and portrait dynamically updates the view without losing user inputs, scroll position, or selections.

---

### Task 3: TypeScript Compilation & Verification

**Files:**
- Test/Verify in `c:\Users\johansen\Documents\github\plexseller-mobile`

- [ ] **Step 1: Run TypeScript compiler check**
  Run: `npx tsc --noEmit` in `plexseller-mobile` directory to ensure zero compilation or typing errors.

- [ ] **Step 2: Verify rule compliance**
  Verify Rule 34 (backward-compatible, mobile commit only), Rule 35 (anti-stale response intact), Rule 37 (no build conflict).

- [ ] **Step 3: Commit changes locally in `plexseller-mobile`**
  Run local git commit with descriptive message (e.g. `feat(mobile): add web-style tablet landscape view for Pesanan V2`).
