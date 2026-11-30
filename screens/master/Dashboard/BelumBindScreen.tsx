import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

interface TokoSummary { id_ecommerce: number | null; shop_name: string; platform: string; count: number }
interface BindRow { id: number; id_ecommerce: number | null; sku: string | null; nama: string | null; stok: number | null; harga: number | null; shop_name: string | null; platform: string | null; item_key?: string | null }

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
  // Barang yang sudah diarsipkan/dinonaktifkan di Shopee disembunyikan server (dicek live); peringatan bila pengecekan gagal
  const [hidden, setHidden] = useState(0);
  const [liveWarn, setLiveWarn] = useState('');
  const [archivingId, setArchivingId] = useState<number | null>(null);

  const load = useCallback(async (shopId: number | null) => {
    const id = begin(); // permintaan terbaru; respons toko sebelumnya diabaikan
    setLoading(true);
    setError(null);
    setRows([]);
    setHidden(0);
    setLiveWarn('');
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
      setHidden(Number(res.hidden_archived || 0));
      setLiveWarn(res.live_check && res.live_check.ok === false ? String(res.live_check.message || '') : '');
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

  // Arsipkan = nonaktifkan SELURUH produk di Shopee (unlist_item). Pratinjau dulu (server memeriksa pagar), lalu konfirmasi.
  const archive = useCallback(async (item: BindRow) => {
    if (archivingId != null) return;
    setArchivingId(item.id);
    try {
      const pre = await ApiService.authenticatedRequest(`/get/dashboard/belum-bind/arsip-info?id=${encodeURIComponent(String(item.id))}`);
      if (!pre?.status) {
        Alert.alert('Tidak bisa diarsipkan', String(pre?.reason || pre?.message || 'Gagal memuat info produk'));
        setArchivingId(null);
        return;
      }
      const d = pre.data;
      if (d.blocker) { Alert.alert('Tidak bisa diarsipkan', String(d.blocker)); setArchivingId(null); return; }
      if (d.sudah_arsip) { Alert.alert('Sudah diarsipkan', 'Produk ini sudah diarsipkan/dinonaktifkan di Shopee.'); setArchivingId(null); return; }
      if (!d.bisa_diarsipkan) { Alert.alert('Tidak bisa diarsipkan', `Status di Shopee: ${d.status_shopee || 'tidak ditemukan'}.`); setArchivingId(null); return; }
      const terjual = Number(d.terjual || 0);
      const pesan = `${d.nama}\nToko: ${d.shop_name}\n${Number(d.jumlah_varian).toLocaleString('id-ID')} varian`
        + (d.terjual != null ? ` · terjual ${terjual.toLocaleString('id-ID')} (total)` : '')
        + `\n\nSeluruh produk (semua varian) akan dinonaktifkan dan tidak tampil lagi di toko Shopee. Tidak ada yang dihapus; bisa diaktifkan lagi dari Seller Centre.`
        + (terjual > 0 ? `\n\nPERHATIAN: produk ini punya riwayat penjualan. Pastikan bukan produk andalan toko.` : '');
      Alert.alert('Arsipkan produk di Shopee?', pesan, [
        { text: 'Batal', style: 'cancel', onPress: () => setArchivingId(null) },
        {
          text: 'Ya, arsipkan',
          style: 'destructive',
          onPress: async () => {
            try {
              const r = await ApiService.authenticatedRequest('/dashboard/belum-bind/arsip', { method: 'POST', body: JSON.stringify({ id: item.id, confirm: true }) });
              if (!r?.status) {
                Alert.alert('Gagal mengarsipkan', String(r?.reason || r?.message || 'Terjadi kesalahan'));
                return;
              }
              // Satu item = semua variasinya: buang semua barisnya dari daftar, chip toko, dan total
              const removed = Number(r.jumlah_varian || 1);
              setRows((prev) => prev.filter((x) => !(x.id_ecommerce === item.id_ecommerce && x.item_key && x.item_key === item.item_key)));
              setSummary((prev) => prev.map((s) => (s.id_ecommerce === item.id_ecommerce ? { ...s, count: Math.max(0, s.count - removed) } : s)));
              setTotal((t) => Math.max(0, t - removed));
              if (r.confirmed === false) Alert.alert('Perlu dicek', 'Perintah sudah dikirim, tetapi status di Shopee belum terkonfirmasi. Cek di Seller Centre.');
            } catch (e: any) {
              Alert.alert('Gagal mengarsipkan', e?.message || 'Terjadi kesalahan');
            } finally {
              setArchivingId(null);
            }
          },
        },
      ], { cancelable: false });
    } catch (e: any) {
      Alert.alert('Tidak bisa diarsipkan', e?.message || 'Gagal memuat info produk');
      setArchivingId(null);
    }
  }, [archivingId]);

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

      {(hidden > 0 || liveWarn !== '') && (
        <View style={styles.notice}>
          {hidden > 0 && <Text style={styles.noticeText}>{hidden.toLocaleString('id-ID')} barang disembunyikan karena sudah diarsipkan/dinonaktifkan di Shopee.</Text>}
          {liveWarn !== '' && <Text style={[styles.noticeText, { color: '#B45309' }]}>{liveWarn}</Text>}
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
              {item.platform === 'SHOPEE' && (
                <TouchableOpacity onPress={() => archive(item)} disabled={archivingId != null} style={[styles.archiveBtn, archivingId != null && { opacity: 0.5 }]}>
                  {archivingId === item.id ? <ActivityIndicator size="small" color="#B45309" /> : <Ionicons name="archive-outline" size={14} color="#B45309" />}
                  <Text style={styles.archiveBtnText}>Arsipkan</Text>
                </TouchableOpacity>
              )}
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
  notice: { paddingHorizontal: 16, paddingVertical: 6 },
  noticeText: { fontSize: 11, color: '#6B7280' },
  archiveBtn: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8, borderWidth: 1, borderColor: '#F59E0B', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  archiveBtnText: { fontSize: 12, fontWeight: '700', color: '#B45309' },
});
