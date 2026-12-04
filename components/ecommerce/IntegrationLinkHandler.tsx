import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { navigationRef } from '../../navigation/navigationRef';

export interface IntegrationReturn {
  status: 'ok' | 'error';
  pendingName?: string; // shop_id marketplace toko baru yang belum diberi nama
  reconnected?: string; // shop_id toko yang disambungkan ulang
  message?: string;
  ts: number; // pembeda antar tautan agar layar memproses tiap tautan sekali
}

/** plexcash://integration?status=ok&pending_name=123 (dikirim halaman /m/integration/done di backend). */
export function parseIntegrationUrl(url: string | null): IntegrationReturn | null {
  if (!url || !url.startsWith('plexcash://integration')) return null;
  const query = url.split('?')[1] || '';
  const p: Record<string, string> = {};
  for (const pair of query.split('&')) {
    const [k, v = ''] = pair.split('=');
    if (!k) continue;
    try { p[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch { /* abaikan pasangan rusak */ }
  }
  return {
    status: p.status === 'ok' ? 'ok' : 'error',
    pendingName: p.pending_name || undefined,
    reconnected: p.reconnected || undefined,
    message: p.message || undefined,
    ts: Date.now(),
  };
}

/**
 * Dipasang sekali di App: menangkap plexcash://integration setelah user menyetujui otorisasi marketplace
 * di browser (aplikasi sedang berjalan di latar maupun dibuka dari nol), lalu membuka layar Integration.
 */
export default function IntegrationLinkHandler() {
  const { isAuthenticated } = useAuth();
  const [pending, setPending] = useState<IntegrationReturn | null>(null);

  useEffect(() => {
    const take = (u: string | null) => {
      try { const l = parseIntegrationUrl(u); if (l) setPending(l); } catch (e) { console.error('[IntegrationLink] tautan tidak valid:', e); }
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => take(url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!pending || !isAuthenticated) return;
    // Pada cold start navigator belum siap: coba berkala sampai siap (maks ~15 detik).
    let tries = 0;
    const tryNavigate = () => {
      if (navigationRef.isReady()) {
        (navigationRef as any).navigate('Integration', { returned: pending });
        setPending(null);
        return true;
      }
      return false;
    };
    if (tryNavigate()) return;
    const timer = setInterval(() => {
      tries += 1;
      if (tryNavigate() || tries > 50) {
        clearInterval(timer);
        if (tries > 50) setPending(null);
      }
    }, 300);
    return () => clearInterval(timer);
  }, [pending, isAuthenticated]);

  return null;
}
