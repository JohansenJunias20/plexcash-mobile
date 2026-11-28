/**
 * Tautan dari Iklan Shopee ke layar lain (Master Barang, Kelola Online & Harga, Kartu Stok, Laporan Barang, Diskon, Flash Sale).
 * Cermin logika web (Server/view/.../IklanShopee/adLinks.ts), tanpa React supaya mudah diuji.
 * Data dari GET /get/ecommerce/shopee/item-variants yang sudah memfilter id_ecommerce toko terpilih (aturan 31).
 */

export interface VariantBound {
  type: 'masterbarang' | 'bundling';
  id: number;
  nama: string;
  sku: string;
}
export interface VariantPromo { id: number; price: number }
export interface AdVariantRow {
  model_id: number;
  name: string;
  sku: string;
  current_price: number | null;
  original_price: number | null;
  stock: number | null;
  bound: VariantBound | null;
  flash: VariantPromo | null;
  discount: VariantPromo | null;
}
export interface VariantCacheEntry {
  status: 'ok' | 'error';
  models: AdVariantRow[];
  error?: string;
  promoFailed?: boolean;
  noVariant?: boolean;
}

export interface LinkAccess {
  masterBarang: boolean;
  laporanBarang: boolean;
  diskon: boolean;
  flashSale: boolean;
}

export type BindState = 'bound' | 'bundling' | 'unbound' | 'multi' | 'loading' | 'error';
export interface BindInfo {
  state: BindState;
  master?: { id: number; sku: string; nama: string };
  bundling?: { id: number; sku: string; nama: string };
  count?: number;
}

const asBind = (b: VariantBound | null | undefined): BindInfo => {
  if (!b) return { state: 'unbound' };
  if (b.type === 'masterbarang') return { state: 'bound', master: { id: Number(b.id), sku: String(b.sku || ''), nama: String(b.nama || '') } };
  return { state: 'bundling', bundling: { id: Number(b.id), sku: String(b.sku || ''), nama: String(b.nama || '') } };
};

/** modelId diisi = satu varian; kosong = level produk (satu master unik -> bound; beberapa -> multi). */
export function resolveBind(entry: VariantCacheEntry | null | undefined, modelId?: number | null): BindInfo {
  if (!entry) return { state: 'loading' };
  if (entry.status === 'error') return { state: 'error' };
  if (modelId != null) {
    const m = entry.models.find((x) => Number(x.model_id) === Number(modelId));
    return asBind(m ? m.bound : null);
  }
  const masters = new Map<number, { id: number; sku: string; nama: string }>();
  let bundlingSeen: { id: number; sku: string; nama: string } | undefined;
  for (const m of entry.models) {
    const b = asBind(m.bound);
    if (b.state === 'bound' && b.master) masters.set(b.master.id, b.master);
    else if (b.state === 'bundling' && b.bundling && !bundlingSeen) bundlingSeen = b.bundling;
  }
  if (masters.size === 1) return { state: 'bound', master: Array.from(masters.values())[0] };
  if (masters.size > 1) return { state: 'multi', count: masters.size };
  if (bundlingSeen) return { state: 'bundling', bundling: bundlingSeen };
  return { state: 'unbound' };
}

export type LinkKey = 'master' | 'online' | 'kartustok' | 'laporan' | 'diskon' | 'flash';
export interface LinkEntry {
  key: LinkKey;
  label: string;
  sub: string;
  enabled: boolean;
  /** alasan bila nonaktif (tampil di bawah judul) */
  reason?: string;
  hint?: string;
}

const NO_ACCESS = 'Akun ini tidak punya izin membuka menu tersebut';

function masterReason(b: BindInfo): string | undefined {
  switch (b.state) {
    case 'bound': return undefined;
    case 'unbound': return 'belum terikat';
    case 'bundling': return 'Terikat ke bundling (belum terikat ke master barang)';
    case 'multi': return `Produk ini punya ${b.count} varian terikat ke barang berbeda. Pilih varian-nya lebih dulu.`;
    case 'loading': return 'Memuat ikatan varian...';
    case 'error': return 'Gagal memuat ikatan varian';
  }
}

/** Daftar tujuan (urutan tetap) untuk satu produk/varian. Nama menu = nama asli di aplikasi mobile. */
export function buildLinkEntries(modelId: number | null, entry: VariantCacheEntry | null | undefined, access: LinkAccess): LinkEntry[] {
  const bind = resolveBind(entry, modelId);
  const needsMaster = (allowed: boolean) => {
    if (!allowed) return { enabled: false, reason: NO_ACCESS };
    if (!bind.master) return { enabled: false, reason: masterReason(bind) };
    return { enabled: true } as { enabled: boolean; reason?: string };
  };
  const flashModel = modelId != null && entry ? entry.models.find((x) => Number(x.model_id) === Number(modelId)) : null;
  return [
    { key: 'master', label: 'Master Barang', sub: 'Buka data barang ini', ...needsMaster(access.masterBarang) },
    { key: 'online', label: 'Kelola Online & Harga', sub: 'Ikatan produk marketplace dan harga online', ...needsMaster(access.masterBarang) },
    { key: 'kartustok', label: 'Kartu Stok', sub: 'Riwayat keluar masuk stok barang ini', ...needsMaster(access.masterBarang) },
    { key: 'laporan', label: 'Laporan Barang', sub: 'Grafik dan ringkasan penjualan barang ini', ...needsMaster(access.laporanBarang) },
    { key: 'diskon', label: 'Diskon & Promo', sub: 'Promo toko yang memuat produk ini', ...needsMaster(access.diskon) },
    {
      key: 'flash', label: 'Flash Sale Shopee', sub: 'Sesi Flash Sale yang memuat produk ini',
      enabled: access.flashSale, reason: access.flashSale ? undefined : NO_ACCESS,
      hint: flashModel && flashModel.flash ? 'sedang ikut Flash Sale' : undefined,
    },
  ];
}

/** Normalisasi respons item-variants (+ promo_only untuk produk tanpa varian), sama dengan web. */
export function normalizeVariantResponse(itemId: number, res: any, promoOnlyRes?: any): VariantCacheEntry {
  const primaryOk = !!(res && res.status);
  const poOk = !!(promoOnlyRes && promoOnlyRes.status);
  if (!primaryOk && !poOk) return { status: 'error', models: [], error: String((res && (res.reason || res.message)) || (promoOnlyRes && promoOnlyRes.reason) || 'Gagal memuat varian') };
  const data = primaryOk ? (res.data || {}) : {};
  const models: AdVariantRow[] = (data.models || []).map((m: any) => ({
    model_id: Number(m.model_id),
    name: String(m.name || ''),
    sku: String(m.sku || ''),
    current_price: m.current_price == null ? null : Number(m.current_price),
    original_price: m.original_price == null ? null : Number(m.original_price),
    stock: m.stock == null ? null : Number(m.stock),
    bound: m.bound || null,
    flash: m.flash || null,
    discount: m.discount || null,
  }));
  if (models.length > 0) return { status: 'ok', models, promoFailed: !!data.promo_check_failed };
  const po = poOk ? (promoOnlyRes.data || {}) : data;
  const boundById = (po.bound_by_id || data.bound_by_id || {}) as { [k: string]: VariantBound | null };
  const byModel = (po.by_model || data.by_model || {}) as { [k: string]: { flash: VariantPromo | null; discount: VariantPromo | null } };
  const promos = byModel['0'] || { flash: null, discount: null };
  return {
    status: 'ok',
    noVariant: true,
    promoFailed: !!(po.promo_check_failed || data.promo_check_failed),
    models: [{
      model_id: 0, name: '(produk tanpa varian)', sku: '', current_price: null, original_price: null, stock: null,
      bound: boundById[String(itemId)] || null, flash: promos.flash || null, discount: promos.discount || null,
    }],
  };
}

/** ID item Shopee yang dikirim ke layar Diskon / Flash Sale (produk induk + varian bila ada), pola sama dengan detail pesanan. */
export function marketplaceItemIds(itemId: number, modelId: number | null): string {
  return [itemId, modelId && modelId > 0 ? modelId : null].filter((v) => v !== null && v !== undefined).join(',');
}
