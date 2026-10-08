import { useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import ApiService from '../services/api';
import { useRequestGuard } from './useRequestGuard';

/** Kunci tabel `settings` (server): '1' = tampilkan detail barang setelah scan Scan Out / Packing. Default off. */
export const SCAN_DETAIL_SETTING_KEY = 'tampil_detail_barang_scan';

// Nilai terakhir yang diketahui, supaya layar yang dibuka ulang tidak berkedip off -> on.
let cachedEnabled = false;

/**
 * Membaca setting "Tampilkan detail barang saat scan" dari server setiap layar mendapat fokus,
 * sehingga perubahan di menu Setting langsung berlaku tanpa restart aplikasi.
 */
export function useScanDetailSetting(): boolean {
  const isFocused = useIsFocused();
  const [enabled, setEnabled] = useState(cachedEnabled);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  useEffect(() => {
    if (!isFocused) return;
    const requestId = begin();
    (async () => {
      try {
        const result = await ApiService.get('/get/settings');
        if (!isCurrent(requestId)) return;
        if (result?.status && Array.isArray(result.data)) {
          const row = result.data.find((s: any) => s.setting === SCAN_DETAIL_SETTING_KEY);
          const on = row?.value === '1' || row?.value === 'true';
          cachedEnabled = on;
          setEnabled(on);
        }
      } catch (e) {
        // Gagal baca setting: biarkan nilai terakhir (default off), scan tetap berjalan normal.
        console.warn('Gagal memuat setting detail barang scan:', e);
      }
    })();
    return () => invalidate();
  }, [isFocused, begin, isCurrent, invalidate]);

  return enabled;
}
