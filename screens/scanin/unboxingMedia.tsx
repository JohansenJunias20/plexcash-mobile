// Bukti banding paket retur: video unboxing + foto resi, diambil dari kamera HP,
// diunggah ke Google Drive lalu ditautkan sebagai lampiran pesanan (ecommerce_pesanan).
import React from 'react';
import { Alert, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import ApiService from '../../services/api';
import { bukaPerekamVideo } from './RekamVideoModal';
import { mintaCatatanUnboxing } from './CatatanUnboxingModal';

export type MediaJenis = 'video' | 'foto';
export type MediaStatus = 'merekam' | 'mengunggah' | 'tersimpan' | 'gagal' | 'batal';
export interface MediaInfo { status: MediaStatus; pesan?: string; link?: string; catatan?: string }

// Batas durasi satu rekaman (detik): 3 menit, agar hasil muat di bawah 25 MB.
export const VIDEO_MAX_DETIK = 180;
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
  // Video direkam dengan perekam di dalam aplikasi (ukuran bisa diatur; kamera sistem menghasilkan
  // ratusan MB dan di iOS butuh izin mikrofon yang tidak ada). Butuh <RekamVideoHost /> terpasang.
  if (jenis === 'video') return bukaPerekamVideo(VIDEO_MAX_DETIK);
  const izin = await ImagePicker.requestCameraPermissionsAsync();
  if (!izin.granted) throw new Error('Izin kamera ditolak');
  const hasil = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.7 });
  if (hasil.canceled || !hasil.assets?.length) return null;
  return hasil.assets[0];
}

type Terunggah = { file_id: string; file_name: string; mime_type: string; web_view_link?: string };

async function unggahKeDrive(jenis: MediaJenis, idOrder: string | null, resi: string, asset: Berkas): Promise<Terunggah> {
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
  return { file_id: up.file_id, file_name: up.file_name || namaFile, mime_type: up.mime_type || tipe, web_view_link: up.web_view_link };
}

// Tautkan ke pesanan sebagai lampiran; catatan (opsional) ikut disimpan server.
async function tautkan(idOrder: string | null, f: Terunggah, catatan: string) {
  if (!idOrder) return { tertaut: false, catatanTersimpan: false };
  const link = await ApiService.post('/google-drive/link-attachments', {
    type: 'ecommerce_pesanan',
    transaction_id: idOrder,
    files: [{ ...f, ...(catatan ? { catatan } : {}) }],
  }).catch(() => null);
  return { tertaut: !!link?.status, catatanTersimpan: !!link?.catatan_tersimpan };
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
  // Unggah langsung berjalan; selama itu pengguna boleh mengisi catatan video (mis. barang hilang/rusak).
  const unggah = unggahKeDrive(jenis, idOrder, resi, asset);
  unggah.catch(() => {}); // ditangani di bawah; cegah peringatan unhandled selama dialog catatan terbuka
  const catatan = jenis === 'video' && idOrder ? await mintaCatatanUnboxing(resi) : '';
  if (catatan) setInfo({ status: 'mengunggah', catatan });
  const selesaikan = (proses: Promise<Terunggah>) => proses
    .then(async f => {
      const r = await tautkan(idOrder, f, catatan);
      const pesan = !r.tertaut
        ? `${LABEL[jenis]} tersimpan di Google Drive (belum jadi lampiran pesanan)`
        : catatan && !r.catatanTersimpan
          ? `${LABEL[jenis]} tersimpan, tetapi catatan belum bisa disimpan (server belum diperbarui)`
          : undefined;
      setInfo({ status: 'tersimpan', link: f.web_view_link, catatan: catatan || undefined, pesan });
      onSelesai?.(true);
    })
    .catch((e: any) => {
      console.error('[ScanIn] Gagal unggah', jenis, e);
      setInfo({ status: 'gagal', pesan: e?.message || 'Gagal mengunggah', catatan: catatan || undefined });
      // rekaman masih ada di HP selama aplikasi terbuka: bisa diunggah ulang tanpa merekam lagi
      Alert.alert(`${LABEL[jenis]} gagal diunggah`, `Resi ${resi}: ${e?.message || 'Gagal mengunggah'}`, [
        { text: 'Tutup', style: 'cancel', onPress: () => onSelesai?.(false) },
        {
          text: 'Coba lagi',
          onPress: () => {
            setInfo({ status: 'mengunggah', catatan: catatan || undefined });
            selesaikan(unggahKeDrive(jenis, idOrder, resi, asset!));
          },
        },
      ], { cancelable: false });
    });
  selesaikan(unggah);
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
    <>
    <TouchableOpacity style={gaya.baris} disabled={!info.link} onPress={() => info.link && Linking.openURL(info.link)}>
      {info.status === 'mengunggah'
        ? <ActivityIndicator size="small" color={t.warna} />
        : <Ionicons name={t.icon} size={16} color={t.warna} />}
      <Text style={[gaya.teks, { color: t.warna }]} numberOfLines={2}>
        {teks}{info.link ? ' (ketuk untuk buka)' : ''}
      </Text>
    </TouchableOpacity>
    {info.catatan ? <CatatanTeks catatan={info.catatan} /> : null}
    </>
  );
}

/** Catatan video unboxing (dari dialog setelah rekam / dari server lewat /google-drive/attachments). */
export function CatatanTeks({ catatan }: { catatan: string }) {
  return (
    <Text style={gaya.catatan}>
      <Text style={{ fontWeight: '700' }}>Catatan: </Text>{catatan}
    </Text>
  );
}

const gaya = StyleSheet.create({
  baris: { flexDirection: 'row', alignItems: 'center', marginTop: 6, backgroundColor: '#FFFFFF', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' },
  teks: { fontSize: 12, fontWeight: '600', marginLeft: 6, flexShrink: 1 },
  catatan: { marginTop: 4, fontSize: 12, color: '#9A3412', backgroundColor: '#FFF7ED', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, alignSelf: 'flex-start' },
});
