import ApiService from './api';

// Tipe sama dengan respons /get/dashboard/widgets/* di backend (lihat Server/Controllers/Master/DashboardWidgets.ts)
export interface WidgetSetting {
  key: string;
  label: string;
  type: 'boolean' | 'number' | 'select';
  default: any;
  options?: { value: any; label: string }[];
}

export interface CatalogItem {
  id: string;
  title: string;
  description: string;
  group: 'bawaan' | 'monitoring';
  platforms: ('web' | 'mobile')[];
  kind: 'kartu' | 'order' | 'retur' | 'barang' | 'chat' | 'karyawan' | 'winning' | 'saldo' | 'dp' | 'top_jual' | 'po' | 'kilat' | 'iklan';
  settings?: WidgetSetting[];
}

export interface LayoutItem {
  id: string;
  config: Record<string, any>;
}

export interface BucketData {
  key: string;
  label: string;
  pending: boolean;
  note: string | null;
  count: number | null;
}

export interface WidgetData {
  widget: string;
  kind: 'order' | 'retur' | 'barang' | 'chat' | 'karyawan' | 'winning' | 'saldo' | 'dp' | 'top_jual' | 'po' | 'kilat' | 'iklan';
  total: number;
  preview?: { key: string; label: string; items: { title: string; value: string }[] }[] | null;
  buckets: BucketData[];
  info: string | null;
  meta: {
    tanpa_estimasi?: number; estimasi?: number; tanpa_hpp?: number; dihitung?: number;
    // widget saldo_belum_ditarik (dihitung di background server, di-cache)
    // widget dp_beli_sebagian / preorder_pending_lama: hari = batas umur Pre Order, total = nilai Pre Order
    hari?: number; total?: number; sebagian?: boolean;
    nominal?: number; jumlah?: number; computing?: boolean; gagal?: number; tanpa_penjualan?: number; nominal_tanpa_penjualan?: number;
    // widget dibatalkan_harian: jumlah per pembatal (pembeli/seller/sistem/tidak_diketahui)
    pembatal?: Record<string, number>;
    // widget iklan_hari_ini: nominal = biaya iklan hari ini, total_isi = isi saldo hari ini (tanpa PPN)
    total_isi?: number; gmv?: number; habis?: number; mentok?: number; hampir?: number; belum_diatur?: number; tanpa_riwayat?: number;
  } | null;
}

export interface WidgetDetail {
  widget: string;
  title: string;
  kind: 'order' | 'retur' | 'barang' | 'chat' | 'karyawan' | 'winning' | 'saldo' | 'dp' | 'top_jual' | 'po' | 'kilat' | 'iklan';
  bucket: string;
  total: number;
  truncated: boolean;
  rows: any[];
  id_onlines: string[];
  /** Widget resi_dicetak_hari_ini: tanggal (YYYY-MM-DD) yang dipilih lewat `hari` */
  tanggal?: string | null;
}

/** Widget bawaan yang dikenali app lama, dipakai bila katalog dari server gagal dimuat. */
export const BUILTIN_IDS = ['pesanan_online', 'scanout_progress', 'belum_bind', 'belum_upload', 'peringatan_toko'];

export const configKey = (config?: Record<string, any>) => JSON.stringify(config || {});

export const defaultConfigFor = (def: CatalogItem): Record<string, any> => {
  const c: Record<string, any> = {};
  for (const s of def.settings || []) c[s.key] = s.default;
  return c;
};

export async function fetchDashboardLayout(): Promise<{
  layout: LayoutItem[];
  catalog: CatalogItem[];
  persisted: boolean;
}> {
  const res = await ApiService.authenticatedRequest('/get/dashboard/widgets/layout');
  if (!res?.status) throw new Error(res?.reason || 'Gagal memuat susunan widget');
  return { layout: res.data.layout.widgets, catalog: res.data.catalog, persisted: !!res.data.persisted };
}

export async function saveDashboardLayout(widgets: LayoutItem[]): Promise<{ ok: boolean; layout?: LayoutItem[]; reason?: string }> {
  try {
    const res = await ApiService.authenticatedRequest('/post/dashboard/widgets/layout', {
      method: 'POST',
      body: JSON.stringify({ layout: { widgets } }),
    });
    if (!res?.status) return { ok: false, reason: res?.reason || 'Gagal menyimpan' };
    return { ok: true, layout: res.data.layout.widgets };
  } catch (e: any) {
    return { ok: false, reason: e?.message || 'Gagal menyimpan' };
  }
}

/** force = minta server menghitung ulang (hanya berpengaruh untuk widget ber-cache; server membatasi frekuensinya). */
export async function fetchWidgetData(widgetId: string, config: Record<string, any>, force = false): Promise<WidgetData> {
  const res = await ApiService.authenticatedRequest(
    `/get/dashboard/widgets/data?widget=${encodeURIComponent(widgetId)}&config=${encodeURIComponent(configKey(config))}${force ? '&refresh=1' : ''}`
  );
  if (!res?.status) throw new Error(res?.reason || 'Gagal memuat widget');
  return res.data;
}

/** hari = 0 hari ini, 1 kemarin, 2 dua hari lalu (hanya dipakai widget resi_dicetak_hari_ini; server lama mengabaikannya).
 * sb=1 (Resi Dicetak): minta pesanan Standard by Booking yang cocok hari itu; server lama mengabaikannya. */
export async function fetchWidgetDetail(widgetId: string, bucket: string, config: Record<string, any>, hari = 0): Promise<WidgetDetail> {
  const res = await ApiService.authenticatedRequest(
    `/get/dashboard/widgets/detail?widget=${encodeURIComponent(widgetId)}&bucket=${encodeURIComponent(bucket)}&config=${encodeURIComponent(configKey(config))}${hari > 0 ? `&hari=${hari}` : ''}${widgetId === 'resi_dicetak_hari_ini' ? '&sb=1' : ''}`
  );
  if (!res?.status) throw new Error(res?.reason || 'Gagal memuat detail');
  return res.data;
}

const mapKilatStatus = (s?: string) => {
  switch ((s || '').toUpperCase()) {
    case 'READY_TO_SHIP': case 'RETRY_SHIP': case 'PROCESSED':
    case 'MATCHED': case 'ARRANGED': return 'DIPROSES';
    case 'SHIPPED': return 'PERJALANAN';
    case 'COMPLETED': return 'SELESAI';
    case 'CANCELLED': return 'DIBATALKAN';
    case 'IN_CANCEL': return 'PEMBATALAN';
    default: return s || 'UNKNOWN';
  }
};

/**
 * Data kartu untuk pesanan Pengiriman Kilat/booking yang tidak punya pesanan tersimpan (kode booking saja).
 * Sumbernya sama dengan layar Pesanan V2 (API marketplace, 10 hari terakhir) dan bentuk hasilnya sama dengan
 * baris Kilat di sana, sehingga PesananV2OrderCard menampilkannya identik dengan kartu Standard.
 * Kunci hasil = id_online baris widget (kode booking atau nomor pesanan). Yang tidak ditemukan tidak ikut dikembalikan.
 */
export async function fetchKilatCardsByIds(idOnlines: string[], rows: any[]): Promise<Record<string, any>> {
  const wanted = new Set(idOnlines.map(String));
  const out: Record<string, any> = {};
  if (wanted.size === 0) return out;

  const ecomRes = await ApiService.authenticatedRequest('/get/ecommerce');
  const ecommerceList: any[] = (ecomRes?.status ? ecomRes.data || [] : []).filter((e: any) => e.status === 'APPROVED');
  if (ecommerceList.length === 0) return out;

  const now = Math.floor(Date.now() / 1000);
  const start = now - 10 * 24 * 3600;
  const res = await ApiService.authenticatedRequest(
    `/get/ecommerce/order/date/${start}/${now}?id_ecommerce=${ecommerceList.map((e: any) => e.id).join(',')}&mode=cepat&booking_only=1&t=${Date.now()}`
  );
  let bookings: any[] = res?.status && Array.isArray(res.bookings) ? res.bookings : [];
  bookings = bookings.filter((b: any) => wanted.has(String(b.booking_sn)) || wanted.has(String(b.order_sn)));
  if (bookings.length === 0) return out;

  // Status penjualan/retur/lunas dari server (sama dengan Pesanan V2); gagal = dianggap belum
  try {
    const st = await ApiService.authenticatedRequest('/get/pesanan-v2/kilat-status', {
      method: 'POST',
      body: JSON.stringify({ items: bookings.map((b: any) => ({ booking_sn: b.booking_sn || '', order_sn: b.order_sn || '' })) }),
    });
    if (st?.status && st.data) {
      bookings = bookings.map((b: any) => {
        const s = st.data[b.booking_sn || b.order_sn];
        return s ? { ...b, has_penjualan: !!s.has_penjualan, isReturned: !!s.has_retur, lunas: !!s.has_lunas, id_penjualan: s.id_penjualan ?? null, order_status: s.order_status ?? null } : b;
      });
    }
  } catch { /* tanpa status tambahan kartu tetap tampil */ }

  const rowByKey = new Map<string, any>();
  for (const r of rows) rowByKey.set(String(r.id_online), r);

  for (const o of bookings) {
    const key = [o.booking_sn, o.order_sn].map(String).find((k) => wanted.has(k));
    if (!key) continue;
    const row = rowByKey.get(key);
    const ecomId = o.id_ecommerce || o.ecommerce_id;
    out[key] = {
      ...o,
      isBookingOrder: true,
      id_online: o.order_sn || o.booking_sn,
      booking_sn: o.booking_sn,
      order_sn: o.order_sn || o.booking_sn,
      ecommerce_id: ecomId,
      ecommerce_name: ecommerceList.find((e: any) => e.id === ecomId)?.name || row?.shop_name || `Shop ID: ${ecomId}`,
      platform: o.platform || row?.platform || 'SHOPEE',
      status: o.order_status || mapKilatStatus(o.booking_status || o.status),
      buyer_username: o.recipient_address?.name || o.buyer_username || '-',
      buyer_city: o.recipient_address?.city || o.buyer_city || '-',
      nama_kurir: o.shipping_carrier || o.nama_kurir || '-',
      no_resi: o.tracking_number || o.no_resi || o.booking_sn || '-',
      tanggal_order: o.create_time || o.created_at || o.tanggal_order || row?.tanggal_order || null,
      total_harga: o.total_amount || o.total_price || o.total_harga || 0,
      items: (o.items || []).map((item: any) => ({
        sku: item.sku || '-',
        nama: item.name || item.nama || '-',
        qty: item.qty || 1,
        harga_jual: item.price || item.harga_jual || 0,
        varian: item.varian || '',
        image: item.image_url || item.image || null,
      })),
      orderType: 'PENGIRIMAN KILAT',
      // Widget ini memang daftar resi yang sudah dicetak
      print: true,
      print_timestamp: o.print_timestamp || row?.last_print || null,
    };
  }
  return out;
}

/** Ambil data lengkap pesanan (format sama dengan layar Pesanan V2) untuk daftar id_online tertentu. */
export async function fetchOrdersByIds(idOnlines: string[]): Promise<any[]> {
  // URL dipecah per 80 id agar tidak melewati batas panjang request line di nginx
  const parts: string[][] = [];
  for (let i = 0; i < idOnlines.length; i += 80) parts.push(idOnlines.slice(i, i + 80));
  const results = await Promise.all(
    parts.map((part) =>
      ApiService.authenticatedRequest(
        `/get/pesanan-v2/orders?id_onlines=${encodeURIComponent(part.join(','))}&status=SEMUA&page=1&per_page=${Math.max(10, part.length)}&skip_counts=true&t=${Date.now()}`
      )
    )
  );
  const out: any[] = [];
  for (const res of results) if (res?.status) out.push(...(res.data || []));
  return out;
}
