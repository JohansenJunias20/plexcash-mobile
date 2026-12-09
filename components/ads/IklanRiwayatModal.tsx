import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import { useRequestGuard } from '../../hooks/useRequestGuard';

// Riwayat Pengaturan Iklan Shopee (GET /get/shopee/ads/riwayat), cermin dialog di website.

interface Baris {
  id: number;
  waktu_ms: number;
  waktu_sebelumnya_ms: number | null;
  nama_iklan: string;
  field: string;
  nilai_lama: string | null;
  nilai_baru: string | null;
  sumber: 'plexseller' | 'shopee';
  oleh: string | null;
}

export interface RiwayatTarget {
  shopId: number;
  /** null = semua iklan toko; 0 = Iklan Produk Otomatis */
  campaignId: number | null;
  judul: string;
}

const LABEL: { [k: string]: string } = {
  status: 'Status', modal: 'Modal', target_roas: 'Target ROAS', nama: 'Nama iklan',
  iklan_baru: 'Iklan dibuat', produk_tambah: 'Produk ditambahkan', produk_keluar: 'Produk dikeluarkan',
};

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const waktu = (ms: number) => {
  const d = new Date(ms);
  const dua = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${dua(d.getHours())}.${dua(d.getMinutes())}`;
};

export default function IklanRiwayatModal({ target, onClose }: { target: RiwayatTarget | null; onClose: () => void }) {
  const insets = useScreenInsets();
  const [rows, setRows] = useState<Baris[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [dicek, setDicek] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const guard = useRequestGuard();

  const muat = useCallback(async (beforeId?: number) => {
    if (!target) return;
    const requestId = guard.begin();
    setLoading(true);
    setError('');
    try {
      const q = `id_ecommerce=${target.shopId}`
        + (target.campaignId === null ? '' : `&campaign_id=${target.campaignId}`)
        + (beforeId ? `&before_id=${beforeId}` : '');
      const res = await ApiService.get(`/get/shopee/ads/riwayat?${q}`);
      if (!guard.isCurrent(requestId)) return;
      if (!res?.status) throw new Error(res?.message || res?.reason || 'Gagal memuat riwayat');
      setRows((prev) => (beforeId ? [...prev, ...res.data.rows] : res.data.rows));
      setHasMore(res.data.has_more);
      setDicek(res.data.terakhir_dicek_ms);
    } catch (e: any) {
      if (guard.isCurrent(requestId)) setError(String(e?.message || e));
    } finally {
      if (guard.isCurrent(requestId)) setLoading(false);
    }
  }, [target, guard]);

  useEffect(() => {
    guard.invalidate();
    setRows([]);
    setHasMore(false);
    setDicek(null);
    setError('');
    setLoading(false);
    muat();
  }, [muat, guard]);

  const renderItem = ({ item: r }: { item: Baris }) => (
    <View style={styles.row}>
      <View style={styles.rowTop}>
        <Text style={[styles.meta, { flex: 1 }]}>
          {r.sumber === 'shopee' && r.waktu_sebelumnya_ms
            ? `antara ${waktu(r.waktu_sebelumnya_ms)} dan ${waktu(r.waktu_ms)}`
            : waktu(r.waktu_ms)}
        </Text>
        <Text style={[styles.chip, r.sumber === 'shopee' ? styles.chipShopee : styles.chipPlex]}>
          {r.sumber === 'shopee' ? 'Di Shopee' : `PlexSeller${r.oleh ? ` · ${r.oleh.split('@')[0]}` : ''}`}
        </Text>
      </View>
      {target?.campaignId === null && <Text style={styles.nama} numberOfLines={2}>{r.nama_iklan || '-'}</Text>}
      <Text style={styles.isi}>
        <Text style={{ fontWeight: '700' }}>{LABEL[r.field] || r.field}: </Text>
        {r.nilai_lama !== null ? `${r.nilai_lama} → ` : ''}{r.nilai_baru ?? '-'}
      </Text>
    </View>
  );

  return (
    <Modal visible={!!target} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.full, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8}><Ionicons name="close" size={24} color="#374151" /></TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Riwayat Pengaturan</Text>
            <Text style={styles.meta} numberOfLines={1}>{target?.judul}</Text>
          </View>
        </View>
        <FlatList
          data={rows}
          keyExtractor={(r) => String(r.id)}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          ListHeaderComponent={
            <Text style={[styles.meta, { padding: 14 }]}>
              Perubahan di Shopee dicek tiap ±1 jam{dicek ? ` (terakhir ${waktu(dicek)})` : ''}, termasuk produk yang
              dikeluarkan atau ditambahkan lagi di Iklan Produk Otomatis. Modal dan target ROAS Iklan Produk Otomatis yang
              diubah di Shopee tidak tercatat, begitu juga perubahan sebelum pencatatan dipasang.
            </Text>
          }
          ListFooterComponent={
            <View style={{ padding: 14, alignItems: 'center' }}>
              {loading && <ActivityIndicator color="#4f46e5" />}
              {!!error && <Text style={[styles.meta, { color: '#b91c1c' }]}>{error}</Text>}
              {!loading && !error && !rows.length && <Text style={styles.meta}>Belum ada perubahan yang tercatat.</Text>}
              {!loading && hasMore && (
                <TouchableOpacity onPress={() => muat(rows[rows.length - 1]?.id)}>
                  <Text style={styles.more}>Muat lebih lama</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  title: { fontSize: 16, fontWeight: '700', color: '#111827' },
  meta: { fontSize: 12, color: '#6B7280' },
  row: { paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6', gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { fontSize: 11, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  chipShopee: { backgroundColor: '#FEF3C7', color: '#92400E' },
  chipPlex: { backgroundColor: '#E0E7FF', color: '#3730A3' },
  nama: { fontSize: 13, color: '#374151' },
  isi: { fontSize: 13.5, color: '#111827' },
  more: { color: '#4f46e5', fontWeight: '700', fontSize: 13 },
});
