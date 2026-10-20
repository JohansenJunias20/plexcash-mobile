// Peringatan "retur resep belum diatur" (paritas dengan website: Retur Online, Pesanan V2, Scan In).
// Backend: POST /ecommerce/returonline/cek-resep (hanya membaca). Bila pengecekan gagal TIDAK memblokir retur —
// pengaman utama ada di server (penjualan resep tanpa Barang Tujuan Retur ditolak).
import { Alert } from 'react-native';
import ApiService from '../api';

export interface ResepReturMasalah {
  id_online: string;
  id_recipe: number;
  nama: string;
  sku: string;
  alasan: string;
}

const PETUNJUK_DEFAULT =
  'Buka menu Master → Recipe → ubah resep tersebut → bagian "Konfigurasi Retur Stok" → pilih "Barang Tujuan Retur" → Simpan.';

export async function cekResepReturBelumDiatur(
  idOnlines: (string | null | undefined)[]
): Promise<{ masalah: ResepReturMasalah[]; petunjuk: string }> {
  const ids = [...new Set(idOnlines.map((s) => String(s ?? '').trim()).filter(Boolean))];
  if (ids.length === 0) return { masalah: [], petunjuk: PETUNJUK_DEFAULT };
  try {
    const res = await ApiService.post('/ecommerce/returonline/cek-resep', { id_online: ids });
    if (!res?.status) return { masalah: [], petunjuk: PETUNJUK_DEFAULT };
    return { masalah: res.data || [], petunjuk: res.petunjuk || PETUNJUK_DEFAULT };
  } catch {
    return { masalah: [], petunjuk: PETUNJUK_DEFAULT };
  }
}

export function pesanResepReturBelumDiatur(
  masalah: ResepReturMasalah[],
  petunjuk: string = PETUNJUK_DEFAULT,
  maxBaris = 6
): string {
  const baris = masalah
    .slice(0, maxBaris)
    .map((m) => `• Pesanan ${m.id_online}: resep "${m.nama}" (SKU ${m.sku}) ${m.alasan}`);
  if (masalah.length > maxBaris) baris.push(`• …dan ${masalah.length - maxBaris} lainnya`);
  return (
    `${baris.join('\n')}\n\n` +
    'Tanpa "Barang Tujuan Retur", stok retur dikembalikan ke komponen resep asal dan bisa masuk ke barang yang salah ' +
    `(bukan ke barang/gudang buffer).\n${petunjuk}`
  );
}

/** true = lanjut (tidak ada masalah, atau user memilih tetap lanjut). */
export async function konfirmasiResepRetur(
  idOnlines: (string | null | undefined)[],
  aksi: string
): Promise<boolean> {
  const { masalah, petunjuk } = await cekResepReturBelumDiatur(idOnlines);
  if (masalah.length === 0) return true;
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      '⚠️ Retur resep belum diatur',
      `${pesanResepReturBelumDiatur(masalah, petunjuk)}\n\nTetap lanjut ${aksi}?`,
      [
        { text: 'Batal', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Tetap Lanjut', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
