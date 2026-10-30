export type WarehouseType = 'CUSTOM' | 'SHOPEE_BOOKING_PENDING';

export interface WarehouseRecord {
  id: number;
  name: string;
  shop_id: number | null;
  type: WarehouseType;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  shop_name?: string | null;
  total_skus: number;
  total_on_hand: number;
}

export interface GrosirLevel {
  level?: number;
  min_qty: number;
  harga_grosir: number;
}

export interface WarehouseStockItem {
  id: number;
  sku: string;
  nama: string | null;
  merk: string;
  on_hand: number;
  reserved: number;
  available: number;
  harga_jual: number | null;
  hpp: number | null;
  master_hpp: number;
  hpp_manual_override: boolean;
  grosir_levels: GrosirLevel[];
}

export interface EcommerceShop {
  id: number;
  name: string;
  platform: string;
  shop_id?: string;
}

export interface WarehouseKartuStokRow {
  tanggal: string;
  from: string;
  id?: number | string;
  id_induk?: number;
  online_id?: string;
  id_online?: string;
  masuk: number;
  keluar: number;
  totalqty?: number;
  shop_name?: string;
  nama?: string;
  keterangan?: string;
  harga?: number;
  hpp?: number;
  href?: string;
}

/**
 * Menghitung persentase margin dari HPP (paritas penuh dengan WarehousePricesModal.tsx di web).
 * Rumus: ((harga - hpp) / hpp) * 100
 */
export function calcMarginPercent(harga: number | string, hpp: number): string {
  if (harga === '' || harga === null || harga === undefined) return '';
  const h = Number(harga);
  if (!hpp || hpp <= 0 || Number.isNaN(h)) return '';
  return (((h - hpp) / hpp) * 100).toFixed(2);
}

/**
 * Menghitung nominal harga dari HPP dan persentase margin (paritas penuh dengan WarehousePricesModal.tsx di web).
 * Rumus: Math.round(hpp * (1 + persen / 100))
 */
export function calcHargaFromMargin(persen: number | string, hpp: number): string {
  if (persen === '' || persen === null || persen === undefined) return '';
  const p = Number(persen);
  if (!hpp || hpp <= 0 || Number.isNaN(p)) return '';
  return Math.round(hpp * (1 + p / 100)).toString();
}

export function formatRupiah(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'Rp 0';
  const num = Number(value);
  if (Number.isNaN(num)) return 'Rp 0';
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export function normalizeWarehouse(raw: any): WarehouseRecord {
  const rawType = String(raw?.type || 'CUSTOM').toUpperCase();
  const type: WarehouseType =
    rawType === 'SHOPEE_BOOKING_PENDING' ? 'SHOPEE_BOOKING_PENDING' : 'CUSTOM';
  const isActiveRaw = raw?.is_active;
  const isActive =
    isActiveRaw === undefined || isActiveRaw === null
      ? true
      : isActiveRaw === true || isActiveRaw === 1 || isActiveRaw === '1' || String(isActiveRaw).toLowerCase() === 'true';

  return {
    id: Number(raw?.id) || 0,
    name: String(raw?.name || ''),
    shop_id: raw?.shop_id !== null && raw?.shop_id !== undefined && raw?.shop_id !== '' ? Number(raw.shop_id) : null,
    type,
    is_active: isActive,
    created_at: raw?.created_at ? String(raw.created_at) : undefined,
    updated_at: raw?.updated_at ? String(raw.updated_at) : undefined,
    shop_name: raw?.shop_name ? String(raw.shop_name) : null,
    total_skus: Number(raw?.total_skus) || 0,
    total_on_hand: Number(raw?.total_on_hand) || 0,
  };
}

export function normalizeWarehouseItem(raw: any): WarehouseStockItem {
  const onHand = Number(raw?.on_hand) || 0;
  const reserved = Number(raw?.reserved) || 0;
  const available =
    raw?.available !== undefined && raw?.available !== null
      ? Math.max(0, Number(raw.available) || 0)
      : Math.max(0, onHand - reserved);

  const hargaJual =
    raw?.harga_jual !== null && raw?.harga_jual !== undefined && raw?.harga_jual !== ''
      ? Number(raw.harga_jual)
      : null;

  const hpp =
    raw?.hpp !== null && raw?.hpp !== undefined && raw?.hpp !== ''
      ? Number(raw.hpp)
      : null;

  const grosirLevels: GrosirLevel[] = Array.isArray(raw?.grosir_levels)
    ? raw.grosir_levels
        .map((g: any, idx: number) => ({
          level: Number(g?.level) || idx + 1,
          min_qty: Number(g?.min_qty) || 0,
          harga_grosir: Number(g?.harga_grosir) || 0,
        }))
        .sort((a: GrosirLevel, b: GrosirLevel) => (a.level || 0) - (b.level || 0))
    : [];

  return {
    id: Number(raw?.id) || 0,
    sku: String(raw?.sku || ''),
    nama: raw?.nama !== null && raw?.nama !== undefined ? String(raw.nama) : null,
    merk: String(raw?.merk || ''),
    on_hand: onHand,
    reserved,
    available,
    harga_jual: hargaJual !== null && !Number.isNaN(hargaJual) ? hargaJual : null,
    hpp: hpp !== null && !Number.isNaN(hpp) ? hpp : null,
    master_hpp: Number(raw?.master_hpp) || 0,
    hpp_manual_override: Boolean(raw?.hpp_manual_override),
    grosir_levels: grosirLevels,
  };
}

export function filterWarehouses(
  list: WarehouseRecord[],
  query: string,
  typeFilter: 'ALL' | WarehouseType
): WarehouseRecord[] {
  const q = query.trim().toLowerCase();
  return list.filter((w) => {
    if (typeFilter !== 'ALL' && w.type !== typeFilter) return false;
    if (!q) return true;
    return (
      w.name.toLowerCase().includes(q) ||
      (w.shop_name && w.shop_name.toLowerCase().includes(q)) ||
      String(w.id).includes(q) ||
      w.type.toLowerCase().includes(q)
    );
  });
}

export function filterWarehouseItems(items: WarehouseStockItem[], query: string): WarehouseStockItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (it) =>
      it.sku.toLowerCase().includes(q) ||
      (it.nama && it.nama.toLowerCase().includes(q)) ||
      it.merk.toLowerCase().includes(q) ||
      String(it.id).includes(q)
  );
}

export function summarizeWarehouses(list: WarehouseRecord[]) {
  return list.reduce(
    (acc, w) => {
      acc.totalWarehouses += 1;
      acc.totalSkus += Number(w.total_skus) || 0;
      acc.totalOnHand += Number(w.total_on_hand) || 0;
      return acc;
    },
    { totalWarehouses: 0, totalSkus: 0, totalOnHand: 0 }
  );
}

export function summarizeWarehouseItems(items: WarehouseStockItem[]) {
  return items.reduce(
    (acc, it) => {
      acc.totalSkus += 1;
      acc.totalOnHand += Number(it.on_hand) || 0;
      acc.totalReserved += Number(it.reserved) || 0;
      acc.totalAvailable += Number(it.available) || 0;
      return acc;
    },
    { totalSkus: 0, totalOnHand: 0, totalReserved: 0, totalAvailable: 0 }
  );
}

/**
 * Menentukan apakah kolom harga pada baris Kartu Stok merepresentasikan HPP/harga beli
 * sehingga wajib disembunyikan bila akun tidak memiliki izin `master.show_hpp`.
 */
export function isHppSensitiveMovement(fromRaw: string | undefined): boolean {
  const norm = String(fromRaw || '').toUpperCase().trim().replace(/[\s_-]+/g, '.');
  return (
    norm === 'BELI' ||
    norm === 'RETUR.BELI' ||
    norm === 'STOK.OPNAME' ||
    norm === 'TRANSFER.KELUAR' ||
    norm === 'TRANSFER.MASUK' ||
    norm === 'PRE.ORDER' ||
    norm === 'PRODUKSI.MASUK' ||
    norm === 'PRODUKSI.KELUAR'
  );
}
