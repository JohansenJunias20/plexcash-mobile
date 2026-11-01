import { API_BASE_URL } from './api';

/**
 * Cari masterbarang dari hasil scan/ketik: coba kolom barcode dulu, lalu SKU
 * (banyak barang tidak punya barcode, hanya SKU yang tertera di label/resi).
 * Mengembalikan baris pertama yang cocok, atau null bila keduanya tidak ketemu.
 * Melempar error bila server menjawab status false (gagal, bukan "tidak ada").
 */
export async function findMasterBarangByCode(code: string, token: string): Promise<any | null> {
  for (const field of ['barcode', 'sku']) {
    const url = `${API_BASE_URL}/get/masterbarang/condition/and/0/1?query=${field}:equal:${encodeURIComponent(code)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const json = await res.json();
    if (!json.status) throw new Error(json.reason || json.message || 'Gagal mencari barang');
    if (Array.isArray(json.data) && json.data.length > 0) return json.data[0];
  }
  return null;
}
