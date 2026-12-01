/**
 * Tautan antar Pembelian <-> Pelunasan <-> DP Beli (hanya baca, memakai endpoint generik yang sudah ada):
 *  - pelunasan_dp_source: DP mana yang dipakai membayar sebuah pelunasan (id_dp + jenis: DP Beli atau DP Valas)
 *  - detailpelunasanhutang: nota pembelian apa saja yang dilunasi sebuah pelunasan
 * Tabel/kolom bisa belum ada di tenant lama, jadi semua pemanggilan gagal-senyap (hasil kosong).
 */
import ApiService from './api';

export interface DpSumber {
  id_dp: number;
  /** 'dpbeli' = DP Beli biasa, 'valas_dp_pembelian' = DP Beli Valas */
  source_type: 'dpbeli' | 'valas_dp_pembelian';
  nominal: number;
}

export interface PemakaianDp {
  id_pelunasan: number;
  nominal: number;
  /** Nota pembelian yang dilunasi pelunasan itu */
  pembelianIds: number[];
}

/** DP yang dipakai tiap pelunasan, kunci = id_pelunasan. */
export async function muatSumberDpPelunasan(pelunasanIds: number[]): Promise<Record<number, DpSumber[]>> {
  const out: Record<number, DpSumber[]> = {};
  await Promise.all(
    Array.from(new Set(pelunasanIds)).map(async (idPel) => {
      try {
        const r = await ApiService.get(`/get/pelunasan_dp_source/condition/and/id_pelunasan:equal:${idPel}`);
        if (r?.status && Array.isArray(r.data)) {
          out[idPel] = r.data.map((x: any) => ({
            id_dp: Number(x.id_dp),
            source_type: x.source_type === 'valas_dp_pembelian' ? 'valas_dp_pembelian' : 'dpbeli',
            nominal: Math.abs(Number(x.nominal) || 0),
          }));
        }
      } catch {
        // tabel belum ada di tenant lama
      }
    })
  );
  return out;
}

/** Pelunasan yang memakai sebuah DP Beli (bukan DP Valas), beserta nota pembelian yang dilunasinya. */
export async function muatPemakaianDpBeli(idDp: number): Promise<PemakaianDp[]> {
  try {
    const r = await ApiService.get(`/get/pelunasan_dp_source/condition/and/id_dp:equal:${idDp}`);
    if (!(r?.status && Array.isArray(r.data))) return [];
    const rows = r.data.filter((x: any) => x.source_type !== 'valas_dp_pembelian');
    const out: PemakaianDp[] = [];
    for (const x of rows) {
      const idPel = Number(x.id_pelunasan);
      let pembelianIds: number[] = [];
      try {
        const d = await ApiService.get(`/get/detailpelunasanhutang/condition/and/id_pelunasan:equal:${idPel}`);
        if (d?.status && Array.isArray(d.data)) {
          pembelianIds = d.data.map((y: any) => Number(y.id_pembelian) || 0).filter((n: number) => n > 0);
        }
      } catch {
        // abaikan, tautan pelunasan tetap tampil
      }
      out.push({ id_pelunasan: idPel, nominal: Math.abs(Number(x.nominal) || 0), pembelianIds });
    }
    return out;
  } catch {
    return [];
  }
}
