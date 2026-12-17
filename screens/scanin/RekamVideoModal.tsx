// Perekam video unboxing di dalam aplikasi (react-native-vision-camera), dipakai di iOS dan Android.
// Bitrate sengaja kecil agar 3 menit muat di bawah 25 MB (batas video bukti); kamera sistem tidak bisa diatur.
// iOS TANPA suara: build iOS saat ini tidak punya izin mikrofon ("missing audio permission").
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission, useMicrophonePermission } from 'react-native-vision-camera';
import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import { CatatanUnboxingHost } from './CatatanUnboxingModal';

export type HasilRekam = { uri: string; mimeType: string } | null; // null = dibatalkan

type Pembuka = (maxDetik: number) => Promise<HasilRekam>;
// Host yang terakhir dipasang (mis. di dalam modal Riwayat yang sedang terbuka) yang dipakai,
// karena iOS hanya bisa menampilkan modal baru dari modal paling atas.
let pembuka: Pembuka[] = [];

export function bukaPerekamVideo(maxDetik: number): Promise<HasilRekam> {
  const buka = pembuka[pembuka.length - 1];
  if (!buka) return Promise.reject(new Error('Perekam video belum siap, tutup lalu buka lagi layarnya'));
  return buka(maxDetik);
}

const toUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);
const mmss = (d: number) => `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`;

/** Pasang sekali di setiap layar/modal yang bisa merekam video unboxing (juga memasang dialog catatan). */
export function RekamVideoHost() {
  const [maxDetik, setMaxDetik] = useState(0); // 0 = tertutup
  const janji = useRef<{ resolve: (h: HasilRekam) => void; reject: (e: Error) => void } | null>(null);

  useEffect(() => {
    const buka: Pembuka = max => new Promise<HasilRekam>((resolve, reject) => {
      janji.current?.resolve(null);
      janji.current = { resolve, reject };
      setMaxDetik(max);
    });
    pembuka.push(buka);
    return () => {
      pembuka = pembuka.filter(f => f !== buka);
      janji.current?.resolve(null);
      janji.current = null;
    };
  }, []);

  const akhiri = (selesai: (j: NonNullable<typeof janji.current>) => void) => {
    const j = janji.current;
    janji.current = null;
    setMaxDetik(0);
    // tunggu animasi tutup selesai agar dialog/kamera berikutnya (foto resi) bisa tampil di iOS
    if (j) setTimeout(() => selesai(j), 700);
  };

  return (
    <>
      {maxDetik ? (
        <RekamVideoModal
          maxDetik={maxDetik}
          onSelesai={h => akhiri(j => j.resolve(h))}
          onGagal={e => akhiri(j => j.reject(e))}
        />
      ) : null}
      {/* dialog catatan setelah video direkam ikut dipasang di sini (ScanInScreen + modal Riwayat) */}
      <CatatanUnboxingHost />
    </>
  );
}

function RekamVideoModal({ maxDetik, onSelesai, onGagal }: {
  maxDetik: number;
  onSelesai: (h: HasilRekam) => void;
  onGagal: (e: Error) => void;
}) {
  useKeepAwake(); // layar mati di tengah rekaman 3 menit akan menghentikan kamera
  const insets = useScreenInsets();
  const device = useCameraDevice('back');
  const format = useCameraFormat(device, [{ videoResolution: { width: 1280, height: 720 } }, { fps: 30 }]);
  const { hasPermission, requestPermission } = useCameraPermission();
  const mikrofon = useMicrophonePermission();
  // suara hanya di Android (izin mikrofon ada di build); ditolak = tetap merekam tanpa suara
  const denganSuara = Platform.OS === 'android' && mikrofon.hasPermission;
  const camera = useRef<Camera>(null);
  const [fase, setFase] = useState<'siap' | 'merekam' | 'menyimpan'>('siap');
  const [detik, setDetik] = useState(0);
  const [senter, setSenter] = useState(false);
  const batal = useRef(false);
  const selesai = useRef(false);

  const kirim = (fn: () => void) => {
    if (selesai.current) return;
    selesai.current = true;
    fn();
  };

  useEffect(() => {
    (async () => {
      // berurutan: dua dialog izin sekaligus bisa saling membatalkan di Android
      if (!hasPermission) await requestPermission();
      if (Platform.OS === 'android' && !mikrofon.hasPermission) await mikrofon.requestPermission();
    })().catch(() => {});
  }, []);

  useEffect(() => {
    if (fase !== 'merekam') return;
    const t = setInterval(() => setDetik(d => d + 1), 1000);
    return () => clearInterval(t);
  }, [fase]);

  const berhenti = () => {
    setFase('menyimpan');
    camera.current?.stopRecording().catch(e => kirim(() => onGagal(new Error(e?.message || 'Gagal menghentikan rekaman'))));
  };

  useEffect(() => {
    if (fase === 'merekam' && detik >= maxDetik) berhenti();
  }, [detik, fase, maxDetik]);

  const mulai = () => {
    if (!camera.current || fase !== 'siap') return;
    setDetik(0);
    setFase('merekam');
    camera.current.startRecording({
      fileType: 'mp4',
      onRecordingFinished: v => kirim(() => onSelesai(batal.current ? null : { uri: toUri(v.path), mimeType: 'video/mp4' })),
      onRecordingError: e => kirim(() => (batal.current ? onSelesai(null) : onGagal(new Error(e?.message || 'Gagal merekam video')))),
    });
  };

  const tutup = () => {
    batal.current = true;
    if (fase === 'siap') { kirim(() => onSelesai(null)); return; }
    camera.current?.cancelRecording().catch(() => kirim(() => onSelesai(null)));
  };

  return (
    <Modal visible animationType="slide" onRequestClose={tutup}>
      <View style={gaya.root}>
        {device && hasPermission ? (
          <Camera
            ref={camera}
            style={StyleSheet.absoluteFill}
            device={device}
            format={format}
            isActive
            video
            audio={denganSuara}
            torch={senter ? 'on' : 'off'}
            videoBitRate={0.85} // Mbps: 3 menit ±19 MB + suara ±3 MB, di bawah 25 MB
          />
        ) : (
          <View style={gaya.tengah}>
            <Text style={gaya.pesan}>{!hasPermission ? 'Izin kamera diperlukan untuk merekam video unboxing.' : 'Kamera belakang tidak tersedia.'}</Text>
          </View>
        )}
        <View style={[gaya.atas, { top: insets.top + 8 }]}>
          <TouchableOpacity onPress={tutup} style={gaya.bulat}>
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
          <View style={[gaya.label, fase === 'merekam' && gaya.labelRek]}>
            {fase === 'merekam' ? <View style={gaya.titik} /> : null}
            <Text style={gaya.labelTeks}>
              {fase === 'merekam' ? `${mmss(detik)} / ${mmss(maxDetik)}` : denganSuara ? 'Video unboxing' : 'Video unboxing (tanpa suara)'}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setSenter(s => !s)} style={gaya.bulat} disabled={!device?.hasTorch}>
            <Ionicons name={senter ? 'flash' : 'flash-off'} size={22} color={device?.hasTorch ? '#fff' : '#fff6'} />
          </TouchableOpacity>
        </View>
        <View style={[gaya.bawah, { bottom: Math.max(40, insets.bottom + 16) }]}>
          <TouchableOpacity
            style={[gaya.tombol, (!device || !hasPermission || fase === 'menyimpan') && { opacity: 0.5 }]}
            disabled={!device || !hasPermission || fase === 'menyimpan'}
            onPress={fase === 'merekam' ? berhenti : mulai}
          >
            {fase === 'menyimpan'
              ? <ActivityIndicator color="#fff" />
              : <View style={fase === 'merekam' ? gaya.stop : gaya.rec} />}
          </TouchableOpacity>
          <Text style={gaya.petunjuk}>
            {fase === 'merekam' ? 'Tekan untuk selesai' : fase === 'menyimpan' ? 'Menyimpan video...' : 'Tekan untuk mulai merekam'}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const gaya = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  tengah: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  pesan: { color: '#fff', textAlign: 'center', fontSize: 15 },
  atas: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bulat: { backgroundColor: '#0008', borderRadius: 22, padding: 8 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0008', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  labelRek: { backgroundColor: '#b91c1cee' },
  titik: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#fff' },
  labelTeks: { color: '#fff', fontSize: 15, fontWeight: '700' },
  bawah: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 8 },
  petunjuk: { color: '#fff', fontSize: 13, textShadowColor: '#000', textShadowRadius: 4 },
  tombol: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  rec: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#ef4444' },
  stop: { width: 30, height: 30, borderRadius: 6, backgroundColor: '#ef4444' },
});
