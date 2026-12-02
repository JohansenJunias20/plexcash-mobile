import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Modal, TouchableOpacity, FlatList, ActivityIndicator, Switch, StyleSheet, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import moment from 'moment';
import ApiService from '../services/api';
import { useRequestGuard } from '../hooks/useRequestGuard';

// Bentuk data sama dengan GET /scanout/export-log (dicatat web saat Export PDF Scan Out)
interface ExportLogEkspedisi {
  nama: string;
  di_pdf: number;
  di_periode: number;
  di_periode_scan: number;
  status: 'LENGKAP' | 'SEBAGIAN' | 'TIDAK_DISERTAKAN';
}

interface ExportLogRow {
  id: number;
  waktu_export: string;
  user_email: string;
  tipe: string;
  cakupan: string;
  filter: Record<string, any>;
  ekspedisi: ExportLogEkspedisi[];
  jumlah_ekspedisi_tidak_disertakan: number;
  total_baris: number;
  nama_file: string;
}

const TIPE_LABEL: Record<string, string> = { orders: 'Data Pesanan', summary: 'Jumlah Pesanan', ekspedisi: 'Per Ekspedisi' };

// Waktu dari server sudah berupa jam dinding WIB; hanya diformat, tidak dikonversi zona
const formatWaktu = (w: string) => moment(w, 'YYYY-MM-DD HH:mm:ss').format('DD/MM/YYYY HH:mm:ss');

interface Props {
  visible: boolean;
  onClose: () => void;
}

/**
 * Riwayat Export PDF Scan Out (bukti serah terima): siapa, kapan, ekspedisi apa yang disertakan / tidak disertakan.
 * Hanya baca; export PDF-nya sendiri dibuat dari web.
 */
export default function ScanOutExportLogModal({ visible, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<ExportLogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hanyaTidakDisertakan, setHanyaTidakDisertakan] = useState(false);
  const guard = useRequestGuard();

  const load = useCallback(async (hanya: boolean) => {
    const requestId = guard.begin();
    setLoading(true);
    setError(null);
    try {
      const qs = `limit=100${hanya ? '&hanya_tidak_disertakan=1' : ''}`;
      const res = await ApiService.get(`/scanout/export-log?${qs}`);
      if (!guard.isCurrent(requestId)) return;
      if (!res?.status) throw new Error(res?.reason || 'Gagal memuat riwayat export');
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch (e: any) {
      if (!guard.isCurrent(requestId)) return;
      setRows([]);
      setError(e?.message || 'Gagal memuat riwayat export');
    } finally {
      if (guard.isCurrent(requestId)) setLoading(false);
    }
  }, [guard]);

  useEffect(() => {
    if (!visible) {
      guard.invalidate();
      return;
    }
    setRows([]);
    load(hanyaTidakDisertakan);
    return () => guard.invalidate();
  }, [visible, hanyaTidakDisertakan, load, guard]);

  const renderItem = ({ item }: { item: ExportLogRow }) => {
    const included = item.ekspedisi.filter((e) => e.status === 'LENGKAP');
    const partial = item.ekspedisi.filter((e) => e.status === 'SEBAGIAN');
    const missing = item.ekspedisi.filter((e) => e.status === 'TIDAK_DISERTAKAN');
    const cakupan = item.cakupan === 'baris_dipilih' ? 'Baris dicentang' : item.filter?.resi ? `Resi ${item.filter.resi}` : item.filter?.periode || 'Filter';
    return (
      <View style={[styles.card, missing.length > 0 && styles.cardMissing]}>
        <View style={styles.cardHead}>
          <Text style={styles.cardId}>#{item.id}</Text>
          <Text style={styles.cardTime}>{formatWaktu(item.waktu_export)}</Text>
        </View>
        <Text style={styles.line}>Pembuat: {item.user_email || '-'}</Text>
        <Text style={styles.line}>
          {TIPE_LABEL[item.tipe] || item.tipe} · {cakupan} · {Number(item.total_baris || 0).toLocaleString('id-ID')} baris
        </Text>
        {(included.length > 0 || partial.length > 0) && (
          <>
            <Text style={styles.sectionLabel}>Disertakan</Text>
            <View style={styles.chips}>
              {included.map((e) => (
                <Text key={e.nama} style={[styles.chip, styles.chipOk]}>{e.nama} ({e.di_pdf})</Text>
              ))}
              {partial.map((e) => (
                <Text key={e.nama} style={[styles.chip, styles.chipWarn]}>{e.nama} sebagian ({e.di_pdf}/{e.di_periode})</Text>
              ))}
            </View>
          </>
        )}
        {missing.length > 0 ? (
          <>
            <Text style={[styles.sectionLabel, { color: '#B91C1C' }]}>Tidak disertakan (ada paketnya)</Text>
            <View style={styles.chips}>
              {missing.map((e) => (
                <Text key={e.nama} style={[styles.chip, styles.chipBad]}>{e.nama} ({e.di_periode} paket, {e.di_periode_scan} scan)</Text>
              ))}
            </View>
          </>
        ) : (
          <Text style={styles.noMissing}>Tidak ada ekspedisi yang terlewat</Text>
        )}
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.headerBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="arrow-back" size={24} color="#f59e0b" />
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1}>Riwayat Export PDF Scan Out</Text>
          <TouchableOpacity onPress={() => load(hanyaTidakDisertakan)} disabled={loading} style={styles.headerBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="refresh" size={22} color={loading ? '#D1D5DB' : '#6B7280'} />
          </TouchableOpacity>
        </View>
        <View style={styles.filterRow}>
          <Text style={styles.filterLabel}>Hanya yang ada ekspedisi TIDAK disertakan</Text>
          <Switch value={hanyaTidakDisertakan} onValueChange={setHanyaTidakDisertakan} trackColor={{ true: '#f59e0b' }} />
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <FlatList
          data={rows}
          keyExtractor={(r) => String(r.id)}
          renderItem={renderItem}
          contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 16 }}
          refreshControl={<RefreshControl refreshing={loading && rows.length > 0} onRefresh={() => load(hanyaTidakDisertakan)} colors={['#f59e0b']} />}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator style={{ marginTop: 32 }} color="#f59e0b" />
            ) : error ? null : (
              <Text style={styles.empty}>
                {hanyaTidakDisertakan ? 'Tidak ada export dengan ekspedisi yang tidak disertakan.' : 'Belum ada riwayat export.'}
              </Text>
            )
          }
          ListFooterComponent={rows.length > 0 ? <Text style={styles.footer}>Export PDF dibuat dari web; riwayat ini hanya untuk dilihat.</Text> : null}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  headerBtn: { padding: 6 },
  title: { flex: 1, fontSize: 17, fontWeight: '800', color: '#111827', marginHorizontal: 6 },
  filterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  filterLabel: { flex: 1, fontSize: 13, color: '#374151', paddingRight: 12 },
  error: { margin: 12, color: '#DC2626', fontSize: 13 },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#E5E7EB' },
  cardMissing: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  cardId: { fontSize: 15, fontWeight: '800', color: '#111827' },
  cardTime: { fontSize: 13, fontWeight: '700', color: '#4B5563' },
  line: { fontSize: 13, color: '#4B5563', marginTop: 2 },
  sectionLabel: { fontSize: 12, fontWeight: '800', color: '#6B7280', marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: 'hidden' },
  chipOk: { backgroundColor: '#E5E7EB', color: '#374151' },
  chipWarn: { backgroundColor: '#FEF3C7', color: '#B45309' },
  chipBad: { backgroundColor: '#FEE2E2', color: '#B91C1C' },
  noMissing: { fontSize: 12, color: '#6B7280', marginTop: 8 },
  empty: { textAlign: 'center', color: '#9CA3AF', marginTop: 40, paddingHorizontal: 24 },
  footer: { textAlign: 'center', color: '#9CA3AF', fontSize: 12, marginTop: 8 },
});
