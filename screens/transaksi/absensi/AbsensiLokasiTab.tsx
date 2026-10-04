import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { ENDPOINT, LokasiAbsen, ambilPosisi } from './absensiSelfieApi';

const KOSONG: LokasiAbsen = { nama: '', latitude: '', longitude: '', radius_m: '100', aktif: 1 };

/** Tab "Lokasi": titik lokasi kerja + radius yang boleh dipakai absen. */
export default function AbsensiLokasiTab({ onChanged }: { onChanged: () => void }) {
  const { begin, isCurrent } = useRequestGuard();
  const [rows, setRows] = useState<LokasiAbsen[]>([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<LokasiAbsen | null>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  const load = useCallback(async () => {
    const requestId = begin();
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/lokasi`);
      if (!isCurrent(requestId)) return;
      if (res?.status) setRows(res.data || []);
    } catch (e) {
      console.error('Gagal memuat lokasi:', e);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load]);

  const pakaiLokasiSaya = async () => {
    setLocating(true);
    try {
      const p = await ambilPosisi();
      if (p.mocked) {
        Alert.alert('Lokasi palsu terdeteksi', 'Matikan aplikasi pemalsu lokasi sebelum menyimpan titik lokasi kerja.');
        return;
      }
      setEdit((cur) => (cur ? { ...cur, latitude: p.latitude.toFixed(7), longitude: p.longitude.toFixed(7) } : cur));
    } catch (e: any) {
      Alert.alert('Lokasi', e.message || 'Lokasi tidak terbaca');
    } finally {
      setLocating(false);
    }
  };

  const simpan = async () => {
    if (!edit) return;
    setSaving(true);
    try {
      const body = JSON.stringify({ ...edit, aktif: edit.aktif ? 1 : 0 });
      const res = await ApiService.authenticatedRequest(edit.id ? `${ENDPOINT}/lokasi/${edit.id}` : `${ENDPOINT}/lokasi`, { method: edit.id ? 'PUT' : 'POST', body });
      if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menyimpan');
      else {
        setEdit(null);
        load();
        onChanged();
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const hapus = (l: LokasiAbsen) => {
    Alert.alert('Hapus lokasi', `Hapus "${l.nama}"?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          const res = await ApiService.authenticatedRequest(`${ENDPOINT}/lokasi/${l.id}`, { method: 'DELETE' });
          if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menghapus');
          load();
          onChanged();
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.info}>
        <Text style={styles.infoText}>Karyawan hanya bisa absen bila berada dalam radius salah satu lokasi aktif. Tambahkan lokasi saat Anda berada di toko/kantor.</Text>
      </View>
      <TouchableOpacity style={styles.addBtn} onPress={() => setEdit({ ...KOSONG })}>
        <Ionicons name="add" size={20} color="#fff" />
        <Text style={styles.addText}>Tambah Lokasi</Text>
      </TouchableOpacity>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color="#f59e0b" />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(l) => String(l.id)}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          ListEmptyComponent={<Text style={styles.empty}>Belum ada lokasi. Absen selfie belum bisa dipakai sebelum minimal satu lokasi ditambahkan.</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.nama}{item.aktif ? '' : '  (nonaktif)'}</Text>
                <TouchableOpacity onPress={() => Linking.openURL(`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=18/${item.latitude}/${item.longitude}`)}>
                  <Text style={styles.link}>{Number(item.latitude).toFixed(6)}, {Number(item.longitude).toFixed(6)}  •  lihat peta</Text>
                </TouchableOpacity>
                <Text style={styles.sub}>Radius {item.radius_m} m</Text>
              </View>
              <TouchableOpacity style={styles.iconBtn} onPress={() => setEdit({ ...item, latitude: String(item.latitude), longitude: String(item.longitude), radius_m: String(item.radius_m) })}>
                <Ionicons name="create-outline" size={20} color="#4b5563" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.iconBtn} onPress={() => hapus(item)}>
                <Ionicons name="trash-outline" size={20} color="#dc2626" />
              </TouchableOpacity>
            </View>
          )}
        />
      )}

      <Modal visible={!!edit} animationType="slide" transparent onRequestClose={() => setEdit(null)}>
        <View style={styles.modalBg}>
          <ScrollView style={styles.sheet} keyboardShouldPersistTaps="handled">
            <Text style={styles.sheetTitle}>{edit?.id ? 'Ubah Lokasi' : 'Tambah Lokasi'}</Text>
            <Text style={styles.label}>Nama lokasi</Text>
            <TextInput style={styles.input} value={edit?.nama || ''} onChangeText={(v) => setEdit({ ...edit!, nama: v })} placeholder="Mis. Toko Pusat" />
            <TouchableOpacity style={styles.locBtn} onPress={pakaiLokasiSaya} disabled={locating}>
              {locating ? <ActivityIndicator color="#f59e0b" /> : <Ionicons name="locate" size={18} color="#f59e0b" />}
              <Text style={styles.locText}>{locating ? 'Membaca lokasi...' : 'Gunakan lokasi saya sekarang'}</Text>
            </TouchableOpacity>
            <Text style={styles.label}>Latitude</Text>
            <TextInput style={styles.input} value={String(edit?.latitude ?? '')} onChangeText={(v) => setEdit({ ...edit!, latitude: v })} keyboardType="numbers-and-punctuation" />
            <Text style={styles.label}>Longitude</Text>
            <TextInput style={styles.input} value={String(edit?.longitude ?? '')} onChangeText={(v) => setEdit({ ...edit!, longitude: v })} keyboardType="numbers-and-punctuation" />
            <Text style={styles.label}>Radius (meter, 10–5000)</Text>
            <TextInput style={styles.input} value={String(edit?.radius_m ?? '')} onChangeText={(v) => setEdit({ ...edit!, radius_m: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
            <View style={styles.switchRow}>
              <Text style={styles.label}>Aktif</Text>
              <Switch value={!!edit?.aktif} onValueChange={(v) => setEdit({ ...edit!, aktif: v ? 1 : 0 })} trackColor={{ true: '#f59e0b' }} />
            </View>
            <View style={styles.btnRow}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: '#e5e7eb' }]} onPress={() => setEdit(null)} disabled={saving}>
                <Text style={{ fontWeight: '700', color: '#374151' }}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: '#f59e0b' }]} onPress={simpan} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={{ fontWeight: '700', color: '#fff' }}>Simpan</Text>}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  info: { backgroundColor: '#dbeafe', margin: 12, marginBottom: 6, padding: 10, borderRadius: 8 },
  infoText: { fontSize: 12, color: '#1e40af' },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#f59e0b', marginHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  addText: { color: '#fff', fontWeight: '700' },
  empty: { textAlign: 'center', color: '#9ca3af', marginTop: 30, paddingHorizontal: 20 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  link: { fontSize: 12, color: '#2563eb', marginTop: 2 },
  sub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  iconBtn: { padding: 8 },
  modalBg: { flex: 1, backgroundColor: '#0006', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '90%' },
  sheetTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8, color: '#111827' },
  label: { fontSize: 12, fontWeight: '600', color: '#4b5563', marginTop: 10, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, fontSize: 14, backgroundColor: '#f9fafb' },
  locBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#f59e0b', borderRadius: 8, paddingVertical: 10, marginTop: 12 },
  locText: { color: '#f59e0b', fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 16, marginBottom: 24 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
});
