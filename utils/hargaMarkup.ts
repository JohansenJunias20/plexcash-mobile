/**
 * Harga jual otomatis per customer: HPP master barang + markup persen customer, dibulatkan KE ATAS ke rupiah.
 * Salinan persis dari Server/helper/HargaMarkup.ts di repo web (harus tetap sama).
 * Markup kosong/null = customer tidak diatur -> pemanggil tetap memakai harga jual offline master barang.
 */

/** Normalisasi nilai markup dari DB/form. Mengembalikan null bila kosong/tidak valid/negatif. 0 tetap sah (jual di HPP). */
export function normalisasiMarkupPersen(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw).replace(',', '.'));
  if (!isFinite(n) || n < 0) return null;
  return n;
}

/**
 * Hitung harga = ceil(HPP x (1 + markup/100)). Mengembalikan null bila markup tidak diatur
 * atau HPP tidak valid (<= 0), sehingga pemanggil jatuh ke harga jual offline master barang.
 * Pembulatan 4 desimal sebelum ceil agar 10000 x 1.2 tidak menjadi 12001 akibat galat floating point.
 */
export function hargaDenganMarkup(hpp: unknown, markupPersen: unknown): number | null {
  const markup = normalisasiMarkupPersen(markupPersen);
  if (markup === null) return null;
  const h = typeof hpp === 'number' ? hpp : parseFloat(String(hpp ?? ''));
  if (!isFinite(h) || h <= 0) return null;
  const hasil = (h * (100 + markup)) / 100;
  return Math.ceil(Math.round(hasil * 10000) / 10000);
}
