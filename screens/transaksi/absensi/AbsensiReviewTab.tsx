import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Modal, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import moment from 'moment';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { ENDPOINT, STATUS_LABEL, SelfieLog, getAuthHeaders, logFotoUrl } from './absensiSelfieApi';

type StatusFilter = 'review' | '';
type Rentang = 'today' | '7' | '30';

/** Tab "Review": daftar percobaan absen selfie; supervisor menyetujui / menolak yang ragu. */
export default function AbsensiReviewTab({ onChanged }: { onChanged: () => void }) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [status, setStatus] = useState<StatusFilter>('review');
  const [rentang, setRentang] = useState<Rentang>('7');
  const [rows, setRows] = useState<SelfieLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<number | null>(null);
  const [headers, setHeaders] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<number | null>(null);

  useEffect(() => {
    getAuthHeaders().then(setHeaders).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    try {
      const days = rentang === 'today' ? 0 : Number(rentang);
      const q = `start_date=${moment().subtract(days, 'days').format('YYYY-MM-DD')}&end_date=${moment().format('YYYY-MM-DD')}${status ? `&status=${status}` : ''}`;
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/log?${q}`);
      if (!isCurrent(requestId)) return;
      if (res?.status) setRows(res.data || []);
    } catch (e) {
      console.error('Gagal memuat log selfie:', e);
    } finally {
      if (isCurrent(requestId)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [begin, isCurrent, status, rentang]);

  useEffect(() => {
    setRows([]); // jangan tampilkan hasil filter sebelumnya
    load();
    return () => invalidate();
  }, [load, invalidate]);

  const putuskan = (row: SelfieLog, aksi: 'setujui' | 'tolak') => {
    Alert.alert(
      aksi === 'setujui' ? 'Setujui absen?' : 'Tolak absen?',
      `${row.nama} • ${moment(row.waktu).format('DD/MM HH:mm')}`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: aksi === 'setujui' ? 'Setujui' : 'Tolak',
          style: aksi === 'tolak' ? 'destructive' : 'default',
          onPress: async () => {
            setActing(row.id);
            try {
              const res = await ApiService.authenticatedRequest(`${ENDPOINT}/log/${row.id}/putuskan`, { method: 'POST', body: JSON.stringify({ aksi }) });
              if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal memproses');
              else onChanged();
            } catch (e: any) {
              Alert.alert('Error', e.message || 'Gagal memproses');
            } finally {
              setActing(null);
              load();
            }
          },
        },
      ]
    );
  };

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.filters}>
        <Chip label="Perlu review" active={status === 'review'} onPress={() => setStatus('review')} />
        <Chip label="Semua" active={status === ''} onPress={() => setStatus('')} />
        <View style={{ width: 8 }} />
        <Chip label="Hari ini" active={rentang === 'today'} onPress={() => setRentang('today')} />
        <Chip label="7 hari" active={rentang === '7'} onPress={() => setRentang('7')} />
        <Chip label="30 hari" active={rentang === '30'} onPress={() => setRentang('30')} />
      </View>
      <Text style={styles.note}>Foto selfie otomatis dihapus dari Google Drive setelah 30 hari.</Text>
      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={['#f59e0b']} />}
        ListEmptyComponent={loading ? <ActivityIndicator style={{ marginTop: 30 }} color="#f59e0b" /> : <Text style={styles.empty}>Tidak ada data.</Text>}
        renderItem={({ item }) => {
          const st = STATUS_LABEL[item.status] || { label: item.status, bg: '#e5e7eb', fg: '#374151' };
          return (
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {item.ada_foto ? (
                  <TouchableOpacity onPress={() => setPreview(item.id)}>
                    <Image source={{ uri: logFotoUrl(item.id), headers }} style={styles.thumb} />
                  </TouchableOpacity>
                ) : (
                  <View style={[styles.thumb, styles.noThumb]}><Text style={{ color: '#9ca3af', fontSize: 10 }}>no foto</Text></View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.nama}</Text>
                  <Text style={styles.sub}>{moment(item.waktu).format('DD/MM/YYYY HH:mm:ss')}{item.jenis === 'istirahat_keluar' ? '  •  istirahat keluar' : item.jenis === 'istirahat_masuk' ? '  •  istirahat masuk' : item.tipe ? `  •  ${item.tipe}` : ''}</Text>
                  <View style={[styles.badge, { backgroundColor: st.bg }]}><Text style={[styles.badgeText, { color: st.fg }]}>{st.label}</Text></View>
                </View>
              </View>
              <Text style={styles.reason}>{item.alasan || '-'}</Text>
              <Text style={styles.meta}>
                {item.skor != null ? `Skor ${Math.round(Number(item.skor) * 100)}%  •  ` : ''}
                {item.lokasi_nama ? `${item.lokasi_nama}${item.jarak_m != null ? ` (${item.jarak_m} m)` : ''}  •  ` : ''}
                {item.platform || ''}
                {item.diputuskan_oleh ? `  •  oleh ${item.diputuskan_oleh}` : ''}
              </Text>
              {item.status === 'review' ? (
                <View style={styles.actions}>
                  <TouchableOpacity style={[styles.actBtn, { backgroundColor: '#16a34a' }]} disabled={acting === item.id} onPress={() => putuskan(item, 'setujui')}>
                    <Text style={styles.actText}>Setujui</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.actBtn, { backgroundColor: '#dc2626' }]} disabled={acting === item.id} onPress={() => putuskan(item, 'tolak')}>
                    <Text style={styles.actText}>Tolak</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          );
        }}
      />
      <Modal visible={preview !== null} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <TouchableOpacity style={styles.modalBg} activeOpacity={1} onPress={() => setPreview(null)}>
          {preview !== null ? <Image source={{ uri: logFotoUrl(preview), headers }} style={styles.full} resizeMode="contain" /> : null}
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 12, paddingBottom: 4 },
  chip: { backgroundColor: '#f3f4f6', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  chipActive: { backgroundColor: '#f59e0b' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  chipTextActive: { color: '#fff' },
  note: { fontSize: 11, color: '#6b7280', marginHorizontal: 14, marginBottom: 2 },
  empty: { textAlign: 'center', color: '#9ca3af', marginTop: 30 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: '#f3f4f6' },
  noThumb: { alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, marginTop: 4 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  reason: { fontSize: 12, color: '#374151', marginTop: 8 },
  meta: { fontSize: 11, color: '#9ca3af', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  actBtn: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center' },
  actText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  modalBg: { flex: 1, backgroundColor: '#000d', alignItems: 'center', justifyContent: 'center' },
  full: { width: '100%', height: '80%' },
});
