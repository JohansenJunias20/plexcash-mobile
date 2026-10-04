import { useCallback, useMemo, useRef } from 'react';

/**
 * Pengaman respons usang (stale response).
 *
 * Masalah yang dicegah: user berpindah toko/filter/tab saat permintaan sebelumnya belum selesai.
 * Permintaan lama yang selesai belakangan lalu menimpa data pilihan yang baru (data toko sebelumnya
 * muncul sesaat, baru kemudian diganti data toko yang dipilih).
 *
 * Pemakaian di fungsi fetch:
 *
 *   const { begin, isCurrent } = useRequestGuard();
 *
 *   const fetchData = useCallback(async () => {
 *     const requestId = begin();                 // tandai ini permintaan terbaru
 *     setLoading(true);
 *     try {
 *       const res = await ApiService.get(...);
 *       if (!isCurrent(requestId)) return;       // sudah ada permintaan yang lebih baru -> abaikan hasil ini
 *       setData(res.data);
 *     } finally {
 *       if (isCurrent(requestId)) setLoading(false);  // jangan matikan loading milik permintaan yang lebih baru
 *     }
 *   }, [begin, isCurrent, ...]);
 *
 * invalidate() membatalkan semua permintaan yang sedang berjalan tanpa memulai yang baru
 * (mis. saat pindah toko dan permintaan lama tidak boleh lagi menulis state).
 */
export function useRequestGuard() {
  const counter = useRef(0);
  const begin = useCallback(() => ++counter.current, []);
  const isCurrent = useCallback((id: number) => id === counter.current, []);
  const invalidate = useCallback(() => {
    counter.current += 1;
  }, []);
  // Objek stabil (tidak berubah antar render) agar aman dipakai di dependency useCallback/useEffect
  return useMemo(() => ({ begin, isCurrent, invalidate }), [begin, isCurrent, invalidate]);
}
