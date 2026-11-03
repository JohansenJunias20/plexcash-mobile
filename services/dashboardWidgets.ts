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
  kind: 'kartu' | 'order' | 'retur' | 'barang' | 'chat' | 'karyawan' | 'winning' | 'saldo';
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
  kind: 'order' | 'retur' | 'barang' | 'chat' | 'karyawan' | 'winning' | 'saldo';
  total: number;
  preview?: { key: string; label: string; items: { title: string; value: string }[] }[] | null;
  buckets: BucketData[];
  info: string | null;
  meta: {
    tanpa_estimasi?: number; estimasi?: number; tanpa_hpp?: number; dihitung?: number;
    // widget saldo_belum_ditarik (dihitung di background server, di-cache)
    nominal?: number; jumlah?: number; computing?: boolean; gagal?: number; tanpa_penjualan?: number; nominal_tanpa_penjualan?: number;
    // widget dibatalkan_harian: jumlah per pembatal (pembeli/seller/sistem/tidak_diketahui)
    pembatal?: Record<string, number>;
  } | null;
}

export interface WidgetDetail {
  widget: string;
  title: string;
  kind: 'order' | 'retur' | 'barang' | 'chat' | 'karyawan' | 'winning' | 'saldo';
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

/** hari = 0 hari ini, 1 kemarin, 2 dua hari lalu (hanya dipakai widget resi_dicetak_hari_ini; server lama mengabaikannya). */
export async function fetchWidgetDetail(widgetId: string, bucket: string, config: Record<string, any>, hari = 0): Promise<WidgetDetail> {
  const res = await ApiService.authenticatedRequest(
    `/get/dashboard/widgets/detail?widget=${encodeURIComponent(widgetId)}&bucket=${encodeURIComponent(bucket)}&config=${encodeURIComponent(configKey(config))}${hari > 0 ? `&hari=${hari}` : ''}`
  );
  if (!res?.status) throw new Error(res?.reason || 'Gagal memuat detail');
  return res.data;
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
