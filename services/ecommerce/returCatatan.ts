// Gerbang retur berdasarkan status order (paritas dengan website: kirimPembatalanRetur.ts).
// Backend POST /ecommerce/pembatalan menolak retur pesanan yang statusnya tidak wajar (SELESAI, PESANAN BARU, DIPROSES,
// BELUM DIBAYAR, dst) kecuali ada `catatan` >= 20 karakter (kode penolakan RETUR_BUTUH_CATATAN). Helper ini menangkap penolakan itu, meminta catatan lewat `minta`,
// lalu mengirim ulang HANYA pesanan yang ditolak. Backend tetap pengaman utama (aplikasi lama tanpa gerbang hanya
// melihat pesan penolakan).
import { useCallback, useRef, useState } from 'react';

export const MIN_CATATAN_RETUR = 20;
export const KODE_BUTUH_CATATAN = 'RETUR_BUTUH_CATATAN';

/** Cermin Penjualan.STATUS_RETUR_WAJAR di backend (API/Penjualan.ts); ubah keduanya bersamaan. */
const STATUS_RETUR_WAJAR = ['PERJALANAN', 'SAMPAI TUJUAN', 'PENGIRIMAN GAGAL', 'DIBATALKAN', 'PEMBATALAN', 'DIRETUR', 'LAIN-LAIN'];

/** true = retur untuk status ini wajib catatan >= 20 karakter. Status kosong tidak digerbang (sama dengan backend). */
export function perluCatatanRetur(status?: string | null): boolean {
  const s = String(status ?? '').trim().toUpperCase();
  return s !== '' && !STATUS_RETUR_WAJAR.includes(s);
}

export interface HasilPembatalan {
  status: boolean;
  data: any[];
  reason: any[];
}

/** Meminta catatan ke pengguna; null = pengguna membatalkan. */
export type MintaCatatan = (idOnline: string, pesanServer?: string) => Promise<string | null>;

function normal(res: any): HasilPembatalan {
  return {
    status: !!res?.status,
    data: Array.isArray(res?.data) ? res.data : [],
    reason: Array.isArray(res?.reason) ? res.reason : res?.reason ? [res.reason] : [],
  };
}

/** `post` mengirim daftar pesanan ke /ecommerce/pembatalan dan mengembalikan respons mentahnya. */
export async function kirimPembatalanDenganCatatan(
  post: (items: any[]) => Promise<any>,
  payload: any[],
  minta: MintaCatatan
): Promise<HasilPembatalan> {
  const pertama = normal(await post(payload));
  const ditolak = pertama.reason.filter((r) => r && r.code === KODE_BUTUH_CATATAN);
  if (ditolak.length === 0) return pertama;

  const ulang: any[] = [];
  const dibatalkan: any[] = [];
  for (const r of ditolak) {
    const asal = payload.find((p) => p.id === r.id);
    const catatan = asal ? await minta(String(r.id), r.reason) : null;
    if (asal && catatan) ulang.push({ ...asal, catatan });
    else dibatalkan.push({ id: r.id, reason: `Retur ${r.id} dibatalkan: status pesanan tidak wajar untuk diretur dan catatan alasan tidak diisi.` });
  }
  const kedua = ulang.length > 0 ? normal(await post(ulang)) : { status: true, data: [], reason: [] as any[] };
  const reason = [...pertama.reason.filter((r) => !(r && r.code === KODE_BUTUH_CATATAN)), ...kedua.reason, ...dibatalkan];
  return { status: reason.length === 0, data: [...pertama.data, ...kedua.data], reason };
}

/**
 * Hook: `minta` memunculkan dialog catatan lewat state layar. Pasang `state` ke <CatatanReturModal>:
 *   visible={!!state} pesan={state?.pesan} onCancel={batal} onSubmit={kirim}
 * Catatan: dua <Modal> tidak bisa tampil bersamaan di iOS, jangan panggil `minta` saat ProgressModal terbuka
 * (alur massal meminta catatan SEBELUM progres dibuka).
 */
export function useMintaCatatanRetur() {
  const [state, setState] = useState<{ id: string; pesan?: string } | null>(null);
  const resolver = useRef<((v: string | null) => void) | null>(null);

  const minta: MintaCatatan = useCallback(
    (id, pesan) =>
      new Promise<string | null>((resolve) => {
        resolver.current = resolve;
        setState({ id, pesan });
      }),
    []
  );
  const selesai = useCallback((v: string | null) => {
    const r = resolver.current;
    resolver.current = null;
    setState(null);
    r?.(v);
  }, []);
  const batal = useCallback(() => selesai(null), [selesai]);
  const kirim = useCallback((catatan: string) => selesai(catatan), [selesai]);

  return { minta, state, batal, kirim };
}
