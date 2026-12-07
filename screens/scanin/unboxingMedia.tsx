// Bukti banding paket retur: video unboxing + foto resi, diambil dari kamera HP,
// diunggah ke Google Drive lalu ditautkan sebagai lampiran pesanan (ecommerce_pesanan).
import React from 'react';
import { Alert, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Linking, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import ApiService from '../../services/api';
import { bukaPerekamVideo } from './RekamVideoModal';

export type MediaJenis = 'video' | 'foto';
export type MediaStatus = 'merekam' | 'mengunggah' | 'tersimpan' | 'gagal' | 'batal';
export interface MediaInfo { status: MediaStatus; pesan?: string; link?: string }

// Batas durasi satu rekaman (detik) agar ukuran file tetap wajar untuk diunggah.
export const VIDEO_MAX_DETIK = 300;
// Awalan nama file: dipakai juga untuk mengenali lampiran yang sudah ada.
export const AWALAN: Record<MediaJenis, string> = { video: 'unboxing_', foto: 'resi_' };
export const LABEL: Record<MediaJenis, string> = { video: 'Video unboxing', foto: 'Foto resi' };

// Sama dengan rincian pesanan web: invoice (Tokopedia) atau nomor pesanan.
export const idOrderDari = (d: any): string | null => {
  const id = String(d?.platform || '').toUpperCase() === 'TOKOPEDIA' && d?.invoice ? d.invoice : d?.id_online;
  return id ? String(id) : null;
};

export const lampiranJenis = (files: any[], jenis: MediaJenis) =>
  (files || []).filter(f => String(f?.file_name || '').startsWith(AWALAN[jenis]));

const stempelWaktu = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export const tanya = (judul: string, pesan: string, tidak: string, ya: string) =>
  new Promise<boolean>(resolve =>
    Alert.alert(judul, pesan, [
      { text: tidak, style: 'cancel', onPress: () => resolve(false) },
      { text: ya, onPress: () => resolve(true) },
    ], { cancelable: false })
  );

type Berkas = { uri: string; mimeType?: string };

// Hasil null = dibatalkan pengguna.
async function ambilMedia(jenis: MediaJenis): Promise<Berkas | null> {
  // beri jeda agar kamera pemindai sempat melepas kamera sebelum kamera lain dibuka
  await new Promise(r => setTimeout(r, 300));
  // iOS: kamera sistem selalu merekam suara dan butuh izin mikrofon yang tidak ada di build ini,
  // jadi video direkam dengan perekam di dalam aplikasi (tanpa suara). Butuh <RekamVideoHost /> terpasang.
  if (jenis === 'video' && Platform.OS === 'ios') return bukaPerekamVideo(VIDEO_MAX_DETIK);
  const izin = await ImagePicker.requestCameraPermissionsAsync();
  if (!izin.granted) throw new Error('Izin kamera ditolak');
  const hasil = await ImagePicker.launchCameraAsync(
    jenis === 'video'
      ? { mediaTypes: ['videos'], allowsEditing: false, videoMaxDuration: VIDEO_MAX_DETIK }
      : { mediaTypes: ['images'], allowsEditing: false, quality: 0.7 }
  );
  if (hasil.canceled || !hasil.assets?.length) return null;
  return hasil.assets[0];
}

async function unggahMedia(jenis: MediaJenis, idOrder: string | null, resi: string, asset: Berkas) {
  const ext = (asset.uri.split('?')[0].split('.').pop() || (jenis === 'video' ? 'mp4' : 'jpg')).toLowerCase();
  const nama = (idOrder || resi).replace(/[^a-zA-Z0-9\-_]/g, '_');
  const namaFile = `${AWALAN[jenis]}${nama}_${stempelWaktu(new Date())}.${ext}`;
  const tipe = asset.mimeType
    || (jenis === 'video' ? (ext === 'mov' ? 'video/quicktime' : 'video/mp4') : (ext === 'png' ? 'image/png' : 'image/jpeg'));
  const formData = new FormData();
  formData.append('file', { uri: asset.uri, name: namaFile, type: tipe } as any);

  const up = await ApiService.uploadFile('/google-drive/upload', formData);
  if (!up?.status || !up?.file_id) throw new Error(up?.reason || up?.message || 'Gagal mengunggah ke Google Drive');
  if (String(up.file_id).startsWith('local_')) {
    // Server menyimpan di server sendiri karena Google Drive terputus
    throw new Error('Google Drive terputus, file tidak masuk Google Drive. Hubungkan ulang di Setting.');
  }

  let tertaut = false;
  if (idOrder) {
    const link = await ApiService.post('/google-drive/link-attachments', {
      type: 'ecommerce_pesanan',
      transaction_id: idOrder,
      files: [{ file_id: up.file_id, file_name: up.file_name || namaFile, mime_type: up.mime_type || tipe, web_view_link: up.web_view_link }],
    }).catch(() => null);
    tertaut = !!link?.status;
  }
  return { link: up.web_view_link as string | undefined, tertaut };
}

// Buka kamera (ditunggu), lalu unggah di latar belakang. onSelesai dipanggil setelah unggah selesai (berhasil/gagal).
export async function tangkapLaluUnggah(
  jenis: MediaJenis,
  idOrder: string | null,
  resi: string,
  setInfo: (m: MediaInfo) => void,
  onSelesai?: (berhasil: boolean) => void,
): Promise<void> {
  setInfo({ status: 'merekam' });
  let asset: Berkas | null;
  try {
    asset = await ambilMedia(jenis);
  } catch (e: any) {
    console.error('[ScanIn] Gagal membuka kamera:', e);
    setInfo({ status: 'gagal', pesan: e?.message || 'Gagal membuka kamera' });
    return;
  }
  if (!asset) {
    setInfo({ status: 'batal' });
    return;
  }
  setInfo({ status: 'mengunggah' });
  unggahMedia(jenis, idOrder, resi, asset)
    .then(r => {
      setInfo({
        status: 'tersimpan',
        link: r.link,
        pesan: r.tertaut ? undefined : `${LABEL[jenis]} tersimpan di Google Drive (belum jadi lampiran pesanan)`,
      });
      onSelesai?.(true);
    })
    .catch((e: any) => {
      console.error('[ScanIn] Gagal unggah', jenis, e);
      setInfo({ status: 'gagal', pesan: e?.message || 'Gagal mengunggah' });
      Alert.alert(`${LABEL[jenis]} gagal diunggah`, `Resi ${resi}: ${e?.message || 'Gagal mengunggah'}`);
      onSelesai?.(false);
    });
}

const TAMPIL: Record<MediaStatus, { icon: any; warna: string; teks: (l: string) => string }> = {
  merekam: { icon: 'camera', warna: '#DC2626', teks: l => (l === LABEL.video ? 'Merekam video unboxing...' : 'Mengambil foto resi...') },
  mengunggah: { icon: 'cloud-upload-outline', warna: '#2563EB', teks: l => `Mengunggah ${l.toLowerCase()} ke Google Drive...` },
  tersimpan: { icon: 'cloud-done-outline', warna: '#059669', teks: l => `${l} tersimpan di Google Drive` },
  gagal: { icon: 'alert-circle-outline', warna: '#DC2626', teks: l => `${l} gagal` },
  batal: { icon: 'close-circle-outline', warna: '#6B7280', teks: l => `${l} dibatalkan` },
};

export function MediaStatusBaris({ jenis, info }: { jenis: MediaJenis; info: MediaInfo }) {
  const t = TAMPIL[info.status];
  const teks = info.status === 'gagal' && info.pesan
    ? `${LABEL[jenis]} gagal: ${info.pesan}`
    : info.pesan || t.teks(LABEL[jenis]);
  return (
    <TouchableOpacity style={gaya.baris} disabled={!info.link} onPress={() => info.link && Linking.openURL(info.link)}>
      {info.status === 'mengunggah'
        ? <ActivityIndicator size="small" color={t.warna} />
        : <Ionicons name={t.icon} size={16} color={t.warna} />}
      <Text style={[gaya.teks, { color: t.warna }]} numberOfLines={2}>
        {teks}{info.link ? ' (ketuk untuk buka)' : ''}
      </Text>
    </TouchableOpacity>
  );
}

const gaya = StyleSheet.create({
  baris: { flexDirection: 'row', alignItems: 'center', marginTop: 6, backgroundColor: '#FFFFFF', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' },
  teks: { fontSize: 12, fontWeight: '600', marginLeft: 6, flexShrink: 1 },
});
