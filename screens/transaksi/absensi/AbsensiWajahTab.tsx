import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import WajahEnrollModal from './WajahEnrollModal';
import { ENDPOINT, KaryawanSelfie, SelfieStatus } from './absensiSelfieApi';

/** Tab "Wajah": daftar karyawan + status foto wajah. Pendaftaran lewat WajahEnrollModal (juga ada di Edit Karyawan). */
export default function AbsensiWajahTab({ info, reloadKey, onChanged }: { info: SelfieStatus | null; reloadKey: number; onChanged: () => void }) {
  const { begin, isCurrent } = useRequestGuard();
  const [rows, setRows] = useState<KaryawanSelfie[]>([]);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<KaryawanSelfie | null>(null);

  const load = useCallback(async () => {
    const requestId = begin();
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/karyawan`);
      if (!isCurrent(requestId)) return;
      if (res?.status) setRows(res.data || []);
    } catch (e) {
      console.error('Gagal memuat karyawan:', e);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const hapus = (k: KaryawanSelfie) => {
    Alert.alert('Hapus data wajah', `Hapus semua foto wajah & persetujuan ${k.nama}? ${k.nama} tidak bisa absen sampai didaftarkan ulang.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          const res = await ApiService.authenticatedRequest(`${ENDPOINT}/wajah/${k.id}`, { method: 'DELETE' });
          if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menghapus');
          load();
          onChanged();
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color="#f59e0b" />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(k) => String(k.id)}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.nama}</Text>
                <Text style={[styles.sub, { color: item.jumlah_wajah > 0 ? '#15803d' : '#9ca3af' }]}>
                  {item.jumlah_wajah > 0 ? `${item.jumlah_wajah} foto terdaftar` : 'Belum didaftarkan'}
                </Text>
              </View>
              <TouchableOpacity style={styles.btn} onPress={() => setTarget(item)}>
                <Text style={styles.btnText}>{item.jumlah_wajah > 0 ? 'Ganti' : 'Daftarkan'}</Text>
              </TouchableOpacity>
              {item.jumlah_wajah > 0 ? (
                <TouchableOpacity style={styles.iconBtn} onPress={() => hapus(item)}>
                  <Ionicons name="trash-outline" size={20} color="#dc2626" />
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        />
      )}
      <WajahEnrollModal
        visible={!!target}
        karyawan={target}
        info={info}
        onClose={() => setTarget(null)}
        onSaved={() => {
          load();
          onChanged();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb', gap: 8 },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 12, marginTop: 2 },
  btn: { backgroundColor: '#fef3c7', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnText: { color: '#b45309', fontWeight: '700', fontSize: 12 },
  iconBtn: { padding: 6 },
});
