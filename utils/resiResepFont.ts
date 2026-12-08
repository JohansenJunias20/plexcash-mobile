import ApiService from '../services/api';

/** Ukuran huruf (pt) rincian resep di resi, dari Setting web `resi_resep_font`. Gagal/kosong = 6 pt (bawaan). */
export async function fetchResepFontPt(): Promise<number> {
  try {
    const result = await ApiService.get('/get/settings');
    const value = Number(result?.data?.find((s: any) => s.setting === 'resi_resep_font')?.value);
    return value === 8 || value === 10 ? value : 6;
  } catch {
    return 6;
  }
}
