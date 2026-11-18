import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

interface TokoSummary { id_ecommerce: number | null; shop_name: string; platform: string; count: number }
interface BindRow { id: number; id_ecommerce: number | null; sku: string | null; nama: string | null; stok: number | null; harga: number | null; shop_name: string | null; platform: string | null }

const rupiah = (n: any) => `Rp ${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;

// Rincian widget Belum Bind: daftar item marketplace yang belum terikat ke master barang, per toko.
// Server membatasi daftar 500 baris; ringkasan per toko (chip) dihitung dari seluruh data, jadi memilih toko memuat ulang daftar toko itu.
export default function BelumBindScreen() {
  const navigation = useNavigation<any>();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [rows, setRows] = useState<BindRow[]>([]);
  const [summary, setSummary] = useState<TokoSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [shop, setShop] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (shopId: number | null) => {
    const id = begin(); // permintaan terbaru; respons toko sebelumnya diabaikan
    setLoading(true);
    setError(null);
    setRows([]);
    try {
      const res = await ApiService.authenticatedRequest(`/get/dashboard/details/belum-bind${shopId != null ? `?id_ecommerce=${shopId}` : ''}`);
      if (!isCurrent(id)) return;
      if (!res?.status) {
        setError(res?.reason || res?.message || 'Gagal memuat');
        return;
      }
      const data: BindRow[] = res.data || [];
      setRows(data);
      // Server lama belum mengirim summary/total: tetap tampil sebagai daftar biasa tanpa chip toko
      setSummary(res.summary || []);
      setTotal(Number(res.total ?? data.length));
    } catch (e: any) {
      if (!isCurrent(id)) return;
      setError(e?.message || 'Gagal memuat');
    } finally {
      if (isCurrent(id)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load(shop);
    return () => invalidate();
  }, [load, shop, invalidate]);

  const shopTotal = shop == null ? total : (summary.find((s) => s.id_ecommerce === shop)?.count ?? rows.length);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#D97706" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Belum Bind</Text>
          <Text style={styles.headerSub}>{total.toLocaleString('id-ID')} item marketplace belum terikat ke master barang</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('ImportBarang')} style={styles.bindBtn}>
          <Ionicons name="link-outline" size={16} color="#FFF" />
          <Text style={styles.bindBtnText}>Bind</Text>
        </TouchableOpacity>
      </View>

      {summary.length > 0 && (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <TouchableOpacity onPress={() => setShop(null)} style={[styles.chip, shop == null && styles.chipOn]}>
              <Text style={[styles.chipText, shop == null && styles.chipTextOn]}>Semua toko ({total.toLocaleString('id-ID')})</Text>
            </TouchableOpacity>
            {summary.map((s) => {
              const on = shop === s.id_ecommerce;
              return (
                <TouchableOpacity key={String(s.id_ecommerce)} onPress={() => setShop(s.id_ecommerce)} style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{s.shop_name} · {s.platform} ({s.count.toLocaleString('id-ID')})</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {loading && rows.length === 0 ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#D97706" /></View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errText}>{error}</Text>
          <TouchableOpacity onPress={() => load(shop)}><Text style={styles.retry}>Coba lagi</Text></TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => String(r.id)}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(shop); }} colors={['#D97706']} />}
          ListEmptyComponent={<Text style={styles.empty}>Semua item sudah ter-bind.</Text>}
          ListFooterComponent={shopTotal > rows.length ? (
            <Text style={styles.footNote}>Menampilkan {rows.length.toLocaleString('id-ID')} item pertama dari {shopTotal.toLocaleString('id-ID')}{shop == null ? '; pilih satu toko untuk melihat sisanya' : ''}.</Text>
          ) : null}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Text style={styles.nama} numberOfLines={2}>{item.nama || '-'}</Text>
              <Text style={styles.sku}>SKU: {item.sku || '-'}</Text>
              <View style={styles.rowMeta}>
                <View style={styles.tokoTag}>
                  <Ionicons name="storefront-outline" size={12} color="#92400E" />
                  <Text style={styles.tokoText} numberOfLines={1}>{item.shop_name || '-'}{item.platform ? ` · ${item.platform}` : ''}</Text>
                </View>
                <Text style={styles.metaText}>Stok {Number(item.stok || 0).toLocaleString('id-ID')} · {rupiah(item.harga)}</Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#1F2937' },
  headerSub: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  bindBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#D97706', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  bindBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  chips: { paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  chip: { borderWidth: 1, borderColor: '#D1D5DB', backgroundColor: '#FFF', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: '#D97706', borderColor: '#D97706' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#374151' },
  chipTextOn: { color: '#FFF' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  errText: { color: '#DC2626', fontSize: 13 },
  retry: { color: '#B45309', fontWeight: '700', marginTop: 8 },
  list: { padding: 12, paddingBottom: 40, gap: 8 },
  empty: { textAlign: 'center', color: '#6B7280', marginTop: 40 },
  footNote: { textAlign: 'center', color: '#9CA3AF', fontSize: 11, marginTop: 8 },
  row: { backgroundColor: '#FFF', borderRadius: 12, padding: 12, borderLeftWidth: 4, borderLeftColor: '#D97706' },
  nama: { fontSize: 13, fontWeight: '700', color: '#111827' },
  sku: { fontSize: 11, color: '#6B7280', marginTop: 2 },
  rowMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  tokoTag: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FEF3C7', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  tokoText: { flexShrink: 1, fontSize: 11, fontWeight: '700', color: '#92400E' },
  metaText: { fontSize: 11, color: '#4B5563' },
});
