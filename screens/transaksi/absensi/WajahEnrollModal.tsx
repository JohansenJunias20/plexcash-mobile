import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import SelfieCameraModal from './SelfieCameraModal';
import { ENDPOINT, SelfieStatus } from './absensiSelfieApi';

const MIN_FOTO = 3;
const MAX_FOTO = 5;
const PETUNJUK = ['Menghadap lurus ke kamera', 'Sedikit menengok ke kiri', 'Sedikit menengok ke kanan', 'Tersenyum (opsional)', 'Dengan/tanpa kacamata (opsional)'];

interface Props {
  visible: boolean;
  karyawan: { id: number; nama: string; sudah_setuju: number } | null;
  info: SelfieStatus | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Modal pendaftaran 3–5 foto wajah + persetujuan karyawan. Dipakai di tab Absensi > Wajah dan Edit Karyawan. */
export default function WajahEnrollModal({ visible, karyawan, info, onClose, onSaved }: Props) {
  const insets = useScreenInsets();
  const [fotos, setFotos] = useState<string[]>([]);
  const [setuju, setSetuju] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && karyawan) {
      setFotos([]);
      setSetuju(karyawan.sudah_setuju > 0);
    }
  }, [visible, karyawan]);

  const perluSetuju = !!karyawan && karyawan.sudah_setuju === 0;
  const bisaSimpan = fotos.length >= MIN_FOTO && (!perluSetuju || setuju) && !saving;

  const simpan = async () => {
    if (!karyawan) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fotos.forEach((uri, i) => fd.append('foto', { uri, name: `wajah_${i + 1}.jpg`, type: 'image/jpeg' } as any));
      if (setuju) {
        fd.append('consent', '1');
        fd.append('consent_version', info?.consent_version || '1.0');
      }
      const res = await ApiService.uploadFile(`${ENDPOINT}/wajah/${karyawan.id}`, fd);
      if (!res?.status) {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan foto wajah');
      } else {
        Alert.alert('Berhasil', `Foto wajah ${karyawan.nama} tersimpan (${res.jumlah} foto).`);
        onSaved();
        onClose();
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal menyimpan foto wajah');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !saving && onClose()}>
      <ScrollView style={[styles.sheet, { paddingTop: insets.top }]} contentContainerStyle={{ padding: 16, paddingBottom: 40 + insets.bottom }}>
        <Text style={styles.sheetTitle}>Foto Wajah — {karyawan?.nama}</Text>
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
              <Text style={styles.checkText}>{karyawan?.nama} telah membaca dan menyetujui pernyataan di atas</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={styles.footerRow}>
          <TouchableOpacity style={[styles.footBtn, { backgroundColor: '#e5e7eb' }]} onPress={onClose} disabled={saving}>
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
        title={karyawan?.nama}
        instruction={PETUNJUK[Math.min(fotos.length, PETUNJUK.length - 1)]}
        onCaptured={(uri) => {
          setFotos((c) => [...c, uri].slice(0, MAX_FOTO));
          setCameraOpen(false);
        }}
        onClose={() => setCameraOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: '#fff' },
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
