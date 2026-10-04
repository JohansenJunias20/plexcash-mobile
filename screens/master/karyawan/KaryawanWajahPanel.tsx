import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import WajahEnrollModal from '../../transaksi/absensi/WajahEnrollModal';
import { ENDPOINT, SelfieStatus, getAuthHeaders, wajahFotoUrl } from '../../transaksi/absensi/absensiSelfieApi';

/** Tab "Foto Wajah" di Edit Karyawan: lihat foto terdaftar, daftarkan / ganti, atau hapus (untuk absensi selfie). */
export default function KaryawanWajahPanel({ karyawanId, nama }: { karyawanId: number; nama: string }) {
  const navigation = useNavigation();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [status, setStatus] = useState<SelfieStatus | null>(null);
  const [fotoIds, setFotoIds] = useState<number[]>([]);
  const [sudahSetuju, setSudahSetuju] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [headers, setHeaders] = useState<Record<string, string>>({});

  useEffect(() => {
    getAuthHeaders().then(setHeaders).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    try {
      const [st, w] = await Promise.all([
        ApiService.authenticatedRequest(`${ENDPOINT}/status`),
        ApiService.authenticatedRequest(`${ENDPOINT}/wajah/${karyawanId}`),
      ]);
      if (!isCurrent(requestId)) return;
      if (st?.status) setStatus(st);
      if (w?.status) {
        setFotoIds((w.data || []).map((f: { id: number }) => f.id));
        setSudahSetuju(!!w.consent);
      }
    } catch (e) {
      console.error('Gagal memuat foto wajah:', e);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent, karyawanId]);

  useEffect(() => {
    setFotoIds([]);
    load();
    return () => invalidate();
  }, [load, invalidate]);

  const hapus = () => {
    Alert.alert('Hapus data wajah', `Hapus semua foto wajah & persetujuan ${nama}? ${nama} tidak bisa absen sampai didaftarkan ulang.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          const res = await ApiService.authenticatedRequest(`${ENDPOINT}/wajah/${karyawanId}`, { method: 'DELETE' });
          if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menghapus');
          load();
        },
      },
    ]);
  };

  if (loading && !status) return <ActivityIndicator style={{ marginTop: 24 }} color="#f59e0b" />;

  const driveOk = !status || status.drive_connected;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Foto Wajah untuk Absensi</Text>
      {!driveOk ? (
        <TouchableOpacity style={styles.warn} onPress={() => (navigation as any).navigate('Setting')}>
          <Ionicons name="warning" size={18} color="#b45309" />
          <Text style={styles.warnText}>Fitur ini membutuhkan integrasi Google Drive. Ketuk untuk membuka Setting.</Text>
        </TouchableOpacity>
      ) : null}

      {fotoIds.length > 0 ? (
        <>
          <Text style={styles.sub}>{fotoIds.length} foto terdaftar</Text>
          <View style={styles.thumbs}>
            {fotoIds.map((id) => (
              <Image key={id} source={{ uri: wajahFotoUrl(id), headers }} style={styles.thumb} />
            ))}
          </View>
        </>
      ) : (
        <Text style={styles.sub}>Belum ada foto wajah. Daftarkan 3–5 foto agar {nama} bisa absen dengan selfie.</Text>
      )}

      <TouchableOpacity style={[styles.btn, !driveOk && { opacity: 0.5 }]} disabled={!driveOk} onPress={() => setOpen(true)}>
        <Ionicons name="camera" size={18} color="#fff" />
        <Text style={styles.btnText}>{fotoIds.length > 0 ? 'Ganti Foto Wajah' : 'Daftarkan Wajah'}</Text>
      </TouchableOpacity>
      {fotoIds.length > 0 && driveOk ? (
        <TouchableOpacity style={styles.delBtn} onPress={hapus}>
          <Text style={styles.delText}>Hapus Data Wajah</Text>
        </TouchableOpacity>
      ) : null}

      <WajahEnrollModal
        visible={open}
        karyawan={{ id: karyawanId, nama, sudah_setuju: sudahSetuju ? 1 : 0 }}
        info={status}
        onClose={() => setOpen(false)}
        onSaved={load}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  title: { fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 8 },
  sub: { fontSize: 13, color: '#6b7280', marginBottom: 8 },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fef3c7', padding: 10, borderRadius: 8, marginBottom: 10 },
  warnText: { flex: 1, fontSize: 12, color: '#92400e', fontWeight: '600' },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  thumb: { width: 84, height: 84, borderRadius: 8, backgroundColor: '#f3f4f6' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#f59e0b', paddingVertical: 12, borderRadius: 10 },
  btnText: { color: '#fff', fontWeight: '700' },
  delBtn: { alignItems: 'center', paddingVertical: 12 },
  delText: { color: '#dc2626', fontWeight: '700' },
});
