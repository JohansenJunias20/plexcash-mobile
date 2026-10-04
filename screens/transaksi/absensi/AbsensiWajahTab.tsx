import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import SelfieCameraModal from './SelfieCameraModal';
import { ENDPOINT, KaryawanSelfie, SelfieStatus } from './absensiSelfieApi';

const MIN_FOTO = 3;
const MAX_FOTO = 5;
const PETUNJUK = ['Menghadap lurus ke kamera', 'Sedikit menengok ke kiri', 'Sedikit menengok ke kanan', 'Tersenyum (opsional)', 'Dengan/tanpa kacamata (opsional)'];

/** Tab "Wajah": daftarkan 3–5 foto wajah per karyawan + persetujuan; hapus data wajah. */
export default function AbsensiWajahTab({ info, reloadKey, onChanged }: { info: SelfieStatus | null; reloadKey: number; onChanged: () => void }) {
  const { begin, isCurrent } = useRequestGuard();
  const [rows, setRows] = useState<KaryawanSelfie[]>([]);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<KaryawanSelfie | null>(null);
  const [fotos, setFotos] = useState<string[]>([]);
  const [setuju, setSetuju] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);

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

  const buka = (k: KaryawanSelfie) => {
    setTarget(k);
    setFotos([]);
    setSetuju(k.sudah_setuju > 0);
  };

  const simpan = async () => {
    if (!target) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fotos.forEach((uri, i) => fd.append('foto', { uri, name: `wajah_${i + 1}.jpg`, type: 'image/jpeg' } as any));
      if (setuju) {
        fd.append('consent', '1');
        fd.append('consent_version', info?.consent_version || '1.0');
      }
      const res = await ApiService.uploadFile(`${ENDPOINT}/wajah/${target.id}`, fd);
      if (!res?.status) {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan foto wajah');
      } else {
        Alert.alert('Berhasil', `Foto wajah ${target.nama} tersimpan (${res.jumlah} foto).`);
        setTarget(null);
        load();
        onChanged();
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal menyimpan foto wajah');
    } finally {
      setSaving(false);
    }
  };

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

  const perluSetuju = !!target && target.sudah_setuju === 0;
  const bisaSimpan = fotos.length >= MIN_FOTO && (!perluSetuju || setuju) && !saving;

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
              <TouchableOpacity style={styles.btn} onPress={() => buka(item)}>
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

      <Modal visible={!!target} animationType="slide" onRequestClose={() => !saving && setTarget(null)}>
        <ScrollView style={styles.sheet} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <Text style={styles.sheetTitle}>Daftarkan Wajah — {target?.nama}</Text>
          <View style={styles.tip}>
            <Text style={styles.tipText}>
              Ambil {MIN_FOTO}–{MAX_FOTO} foto. Wajah harus jelas dan cukup terang, tanpa masker/kacamata hitam.
              {fotos.length < MAX_FOTO ? ` Berikutnya: ${PETUNJUK[Math.min(fotos.length, PETUNJUK.length - 1)]}.` : ''}
            </Text>
          </View>
          <View style={styles.thumbs}>
            {fotos.map((uri, i) => (
              <View key={uri}>
                <Image source={{ uri }} style={styles.thumb} />
                <TouchableOpacity style={styles.removeBtn} onPress={() => setFotos((c) => c.filter((_, j) => j !== i))}>
                  <Text style={{ color: '#dc2626', fontWeight: '700' }}>×</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
          {fotos.length < MAX_FOTO ? (
            <TouchableOpacity style={styles.camBtn} onPress={() => setCameraOpen(true)} disabled={saving}>
              <Ionicons name="camera" size={20} color="#fff" />
              <Text style={styles.camText}>Ambil Foto {fotos.length + 1}</Text>
            </TouchableOpacity>
          ) : null}

          {perluSetuju ? (
            <View style={styles.consent}>
              <Text style={styles.consentTitle}>Persetujuan Karyawan</Text>
              <Text style={styles.consentText}>{info?.consent_text}</Text>
              <TouchableOpacity style={styles.checkRow} onPress={() => setSetuju((v) => !v)}>
                <Ionicons name={setuju ? 'checkbox' : 'square-outline'} size={24} color="#f59e0b" />
                <Text style={styles.checkText}>{target?.nama} telah membaca dan menyetujui pernyataan di atas</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.footerRow}>
            <TouchableOpacity style={[styles.footBtn, { backgroundColor: '#e5e7eb' }]} onPress={() => setTarget(null)} disabled={saving}>
              <Text style={{ fontWeight: '700', color: '#374151' }}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.footBtn, { backgroundColor: '#f59e0b', opacity: bisaSimpan ? 1 : 0.5 }]} onPress={simpan} disabled={!bisaSimpan}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={{ fontWeight: '700', color: '#fff' }}>Simpan ({fotos.length}/{MIN_FOTO}+)</Text>}
            </TouchableOpacity>
          </View>
          {saving ? <Text style={styles.savingNote}>Memeriksa kualitas foto & menyimpan ke Google Drive...</Text> : null}
        </ScrollView>
        <SelfieCameraModal
          visible={cameraOpen}
          title={target?.nama}
          instruction={PETUNJUK[Math.min(fotos.length, PETUNJUK.length - 1)]}
          onCaptured={(uri) => {
            setFotos((c) => [...c, uri].slice(0, MAX_FOTO));
            setCameraOpen(false);
          }}
          onClose={() => setCameraOpen(false)}
        />
      </Modal>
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
  sheet: { flex: 1, backgroundColor: '#fff', paddingTop: 40 },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: '#111827', marginBottom: 10 },
  tip: { backgroundColor: '#dbeafe', padding: 10, borderRadius: 8 },
  tipText: { color: '#1e40af', fontSize: 13 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  thumb: { width: 84, height: 84, borderRadius: 8 },
  removeBtn: { position: 'absolute', top: 2, right: 2, backgroundColor: '#fffc', borderRadius: 10, width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  camBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#f59e0b', paddingVertical: 12, borderRadius: 10 },
  camText: { color: '#fff', fontWeight: '700' },
  consent: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, padding: 12, marginTop: 16 },
  consentTitle: { fontWeight: '700', marginBottom: 6, color: '#111827' },
  consentText: { fontSize: 12, color: '#374151', lineHeight: 18 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  checkText: { flex: 1, fontSize: 12, color: '#111827' },
  footerRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  footBtn: { flex: 1, paddingVertical: 13, borderRadius: 10, alignItems: 'center' },
  savingNote: { textAlign: 'center', color: '#6b7280', fontSize: 12, marginTop: 10 },
});
