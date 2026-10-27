import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useAuth } from '../../context/AuthContext';

// Paritas web: tab "Log Sinkronisasi" di Online (NewOnline.tsx) -> GET /get/ecommerce/stock-sync-log
interface StockSyncLog {
  id: number;
  id_ecommerce: number;
  id_online: string;
  stock: number | null;
  success: number;
  response: string | null;
  timestamp: string;
  from: string;
  platform: string | null;
  shop_name: string | null;
}

interface ShopOption {
  id: number;
  name: string;
  platform: string;
}

interface LogSinkronTabProps {
  productId: number | null;
  from?: 'masterbarang' | 'bundling';
}

const LOG_LIMIT = 30;
const PLATFORMS = [
  { value: '', label: 'Semua Platform' },
  { value: 'SHOPEE', label: 'Shopee' },
  { value: 'TOKOPEDIA', label: 'Tokopedia' },
  { value: 'LAZADA', label: 'Lazada' },
  { value: 'TIKTOK', label: 'TikTok' },
];
const SUMBER_LABEL: Record<string, string> = {
  barang: 'Barang',
  webhook: 'Webhook',
  p_manual: 'Manual',
  unknown: '?',
};
const SUMBER_BG: Record<string, string> = {
  barang: '#dbeafe',
  webhook: '#d1fae5',
  p_manual: '#ede9fe',
  unknown: '#f3f4f6',
};
// Sama dengan pemeriksaan developer di web: kolom Response mentah hanya untuk developer
const DEVELOPER_EMAILS = ['johansen.junias17@gmail.com', 'josoft.josoft@gmail.com'];

const formatWaktu = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
};

const prettyResponse = (raw: string): string => {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
};

export default function LogSinkronTab({ productId, from = 'masterbarang' }: LogSinkronTabProps): JSX.Element {
  const { user } = useAuth();
  const isDeveloper = DEVELOPER_EMAILS.includes(String((user as any)?.email || '').toLowerCase());

  const [logs, setLogs] = useState<StockSyncLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [platformFilter, setPlatformFilter] = useState('');
  const [shopFilter, setShopFilter] = useState('');
  const [shops, setShops] = useState<ShopOption[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const { begin, isCurrent, invalidate } = useRequestGuard();
  const { begin: beginShops, isCurrent: isCurrentShops } = useRequestGuard();

  const fetchLogs = useCallback(
    async (targetPage: number, platform: string, shop: string) => {
      if (!productId) {
        invalidate();
        setLogs([]);
        setTotal(0);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      // Permintaan lama (barang/filter/halaman sebelumnya) tidak boleh menimpa hasil yang terbaru
      const requestId = begin();
      setLoading(true);
      try {
        const qs =
          `id_database=${productId}&from=${from === 'bundling' ? 'bundling' : 'barang'}` +
          `&page=${targetPage}&limit=${LOG_LIMIT}&platform=${encodeURIComponent(platform)}&id_ecommerce=${encodeURIComponent(shop)}`;
        const res = await ApiService.authenticatedRequest(`/get/ecommerce/stock-sync-log?${qs}`);
        if (!isCurrent(requestId)) return;
        if (res?.status && Array.isArray(res.data)) {
          setLogs(res.data);
          setTotal(Number(res.total) || 0);
          setPage(targetPage);
          setExpandedId(null);
        }
      } catch (err) {
        if (!isCurrent(requestId)) return;
        console.error('Gagal memuat log sinkronisasi:', err);
      } finally {
        if (isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [productId, from, begin, isCurrent, invalidate]
  );

  // Ganti barang: kosongkan data lama lalu muat dari halaman 1 (filter dipertahankan seperti di web)
  useEffect(() => {
    setLogs([]);
    setTotal(0);
    setPage(1);
    setExpandedId(null);
    fetchLogs(1, platformFilter, shopFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, from]);

  useEffect(() => {
    const reqId = beginShops();
    (async () => {
      try {
        const res = await ApiService.authenticatedRequest('/get/ecommerce');
        if (!isCurrentShops(reqId)) return;
        if (res?.status && Array.isArray(res.data)) {
          setShops(res.data.filter((s: any) => s.status === 'APPROVED'));
        }
      } catch (err) {
        if (!isCurrentShops(reqId)) return;
        console.warn('Gagal memuat daftar toko:', err);
      }
    })();
  }, [beginShops, isCurrentShops]);

  const applyPlatform = (value: string) => {
    setPlatformFilter(value);
    fetchLogs(1, value, shopFilter);
  };
  const applyShop = (value: string) => {
    setShopFilter(value);
    fetchLogs(1, platformFilter, value);
  };
  const onRefresh = () => {
    setRefreshing(true);
    fetchLogs(page, platformFilter, shopFilter);
  };

  const totalPages = Math.max(1, Math.ceil(total / LOG_LIMIT));

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.title}>Log Sinkronisasi Stok</Text>
        <Text style={styles.subtitle}>
          Riwayat setiap percobaan sinkronisasi stok ke marketplace ({total} entri)
        </Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
          {PLATFORMS.map((p) => (
            <TouchableOpacity
              key={p.value || 'all'}
              style={[styles.chip, platformFilter === p.value && styles.chipActive]}
              onPress={() => applyPlatform(p.value)}
            >
              <Text style={[styles.chipText, platformFilter === p.value && styles.chipTextActive]}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        {shops.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
            <TouchableOpacity
              style={[styles.chip, shopFilter === '' && styles.chipActive]}
              onPress={() => applyShop('')}
            >
              <Text style={[styles.chipText, shopFilter === '' && styles.chipTextActive]}>Semua Toko</Text>
            </TouchableOpacity>
            {shops.map((s) => (
              <TouchableOpacity
                key={s.id}
                style={[styles.chip, shopFilter === String(s.id) && styles.chipActive]}
                onPress={() => applyShop(String(s.id))}
              >
                <Text style={[styles.chipText, shopFilter === String(s.id) && styles.chipTextActive]}>
                  {s.name} ({s.platform})
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {loading && logs.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#f59e0b" />
          </View>
        ) : logs.length === 0 ? (
          <Text style={styles.empty}>Belum ada log sinkronisasi untuk produk ini.</Text>
        ) : (
          <>
            {logs.map((log) => {
              const ok = log.success === 1;
              const expanded = expandedId === log.id;
              const canExpand = isDeveloper && !!log.response;
              return (
                <TouchableOpacity
                  key={log.id}
                  activeOpacity={canExpand ? 0.7 : 1}
                  onPress={() => canExpand && setExpandedId(expanded ? null : log.id)}
                  style={styles.card}
                >
                  <View style={styles.cardTop}>
                    <Text style={styles.waktu}>{formatWaktu(log.timestamp)}</Text>
                    <View style={[styles.badge, { backgroundColor: ok ? '#dcfce7' : '#fee2e2' }]}>
                      <Text style={[styles.badgeText, { color: ok ? '#166534' : '#991b1b' }]}>
                        {ok ? '✅ Berhasil' : '❌ Gagal'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.shop} numberOfLines={1}>
                    {log.shop_name || `ID ${log.id_ecommerce}`}
                    {log.platform ? ` · ${log.platform}` : ''}
                  </Text>
                  <View style={styles.cardRow}>
                    <Text style={styles.meta}>
                      ID Online: <Text style={styles.mono}>{log.id_online || '-'}</Text>
                    </Text>
                    <Text style={styles.meta}>
                      Stok: <Text style={styles.mono}>{log.stock !== null ? log.stock : '-'}</Text>
                    </Text>
                  </View>
                  <View style={styles.cardRow}>
                    <View style={[styles.sumber, { backgroundColor: SUMBER_BG[log.from] || '#f3f4f6' }]}>
                      <Text style={styles.sumberText}>{SUMBER_LABEL[log.from] || log.from}</Text>
                    </View>
                    {canExpand && (
                      <View style={styles.responseToggle}>
                        <Text style={styles.responseToggleText}>{expanded ? 'Tutup Response' : 'Lihat Response'}</Text>
                        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color="#6b7280" />
                      </View>
                    )}
                  </View>
                  {canExpand && expanded && (
                    <View style={styles.responseBox}>
                      <Text selectable style={styles.responseText}>
                        {prettyResponse(log.response as string)}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}

            {total > LOG_LIMIT && (
              <View style={styles.pager}>
                <TouchableOpacity
                  style={[styles.pagerBtn, (page <= 1 || loading) && styles.pagerBtnDisabled]}
                  disabled={page <= 1 || loading}
                  onPress={() => fetchLogs(page - 1, platformFilter, shopFilter)}
                >
                  <Text style={styles.pagerBtnText}>← Prev</Text>
                </TouchableOpacity>
                <Text style={styles.pagerInfo}>
                  Halaman {page} dari {totalPages}
                </Text>
                <TouchableOpacity
                  style={[styles.pagerBtn, (page >= totalPages || loading) && styles.pagerBtnDisabled]}
                  disabled={page >= totalPages || loading}
                  onPress={() => fetchLogs(page + 1, platformFilter, shopFilter)}
                >
                  <Text style={styles.pagerBtnText}>Next →</Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  content: { padding: 16, paddingBottom: 40 },
  title: { fontSize: 15, fontWeight: '700', color: '#111827' },
  subtitle: { fontSize: 12, color: '#6b7280', marginTop: 2, marginBottom: 10 },
  chipRow: { marginBottom: 8, flexGrow: 0 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginRight: 8,
  },
  chipActive: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  chipText: { fontSize: 12, color: '#4b5563', fontWeight: '500' },
  chipTextActive: { color: '#b45309', fontWeight: '700' },
  center: { paddingVertical: 40, alignItems: 'center' },
  empty: { textAlign: 'center', color: '#9ca3af', fontSize: 13, paddingVertical: 40 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  waktu: { fontSize: 12, color: '#6b7280' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  shop: { fontSize: 13, fontWeight: '600', color: '#111827', marginTop: 6 },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  meta: { fontSize: 12, color: '#6b7280' },
  mono: { fontFamily: 'monospace', color: '#374151' },
  sumber: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  sumberText: { fontSize: 11, fontWeight: '500', color: '#374151' },
  responseToggle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  responseToggleText: { fontSize: 11, color: '#6b7280', textDecorationLine: 'underline' },
  responseBox: { backgroundColor: '#1e293b', borderRadius: 8, padding: 10, marginTop: 8 },
  responseText: { fontSize: 11, color: '#e2e8f0', fontFamily: 'monospace' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  pagerBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#f59e0b',
    backgroundColor: '#ffffff',
  },
  pagerBtnDisabled: { opacity: 0.4 },
  pagerBtnText: { fontSize: 12, fontWeight: '600', color: '#b45309' },
  pagerInfo: { fontSize: 12, color: '#6b7280' },
});
