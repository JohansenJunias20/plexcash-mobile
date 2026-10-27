import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission } from 'react-native-vision-camera';
import { Ionicons } from '@expo/vector-icons';
import { useScreenInsets } from '../../../hooks/useScreenInsets';

export interface RekamanAbsen {
  videoUri: string;
  /** foto diam sesaat sebelum merekam (bukti untuk supervisor); null bila perangkat tidak mendukung foto + video bersamaan */
  fotoUri: string | null;
  durasiMs: number;
}

interface Props {
  visible: boolean;
  instruction?: string;
  title?: string;
  /** Mode FOTO (pendaftaran wajah): dipanggil dengan path file JPEG (file://...) */
  onCaptured?: (uri: string) => void;
  /** Mode REKAM (absen versi lama): isi `steps` (2 gerakan berurutan) dan `onRecorded` */
  steps?: string[];
  onRecorded?: (r: RekamanAbsen) => void;
  /** Mode POSE (absen sekarang): isi `pose` (teks pose acak) dan `onPosed`; satu foto diambil setelah hitung mundur */
  pose?: string;
  onPosed?: (uri: string) => void;
  onClose: () => void;
}

const BERSIAP_MS = 1500;
const LANGKAH_MS = 2800;
const POSE_HITUNG_DETIK = 5; // waktu bagi karyawan untuk mengambil pose sebelum foto diambil

const toUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);
const tunggu = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Kamera depan layar penuh. Hanya dari kamera langsung (tanpa galeri).
 * - Mode foto: satu jepretan (pendaftaran wajah).
 * - Mode rekam: rekaman ±6 detik tanpa suara, karyawan melakukan 2 gerakan berurutan sesuai perintah di layar.
 * - Mode pose: hitung mundur, lalu SATU foto saat karyawan memperagakan pose acak dari server (dinilai AI Qwen yang hanya menerima gambar).
 */
export default function SelfieCameraModal({ visible, instruction, title, onCaptured, steps, onRecorded, pose, onPosed, onClose }: Props) {
  const modeRekam = !!(steps && steps.length && onRecorded);
  const modePose = !modeRekam && !!(pose && onPosed);
  const [hitung, setHitung] = useState(0);
  const insets = useScreenInsets();
  const device = useCameraDevice('front');
  const format = useCameraFormat(
    device,
    modeRekam
      ? [{ videoResolution: { width: 640, height: 480 } }, { photoResolution: { width: 1280, height: 960 } }, { fps: 24 }]
      : [{ photoResolution: { width: 1280, height: 960 } }]
  );
  const { hasPermission, requestPermission } = useCameraPermission();
  const camera = useRef<Camera>(null);
  const batal = useRef(false);
  const [taking, setTaking] = useState(false);
  const [fase, setFase] = useState<'siap' | 'bersiap' | 'merekam'>('siap');
  const [langkah, setLangkah] = useState(0);

  useEffect(() => {
    if (visible && !hasPermission) requestPermission();
  }, [visible, hasPermission, requestPermission]);

  useEffect(() => {
    if (visible) {
      batal.current = false;
      setFase('siap');
      setLangkah(0);
      setTaking(false);
    }
  }, [visible]);

  const tutup = () => {
    batal.current = true;
    try {
      camera.current?.cancelRecording?.();
    } catch {
      /* tidak sedang merekam */
    }
    onClose();
  };

  const ambilFoto = async () => {
    if (!camera.current || taking) return;
    setTaking(true);
    try {
      const photo = await camera.current.takePhoto({ flash: 'off', enableShutterSound: true });
      onCaptured?.(toUri(photo.path));
    } catch (e) {
      console.error('takePhoto gagal:', e);
    } finally {
      setTaking(false);
    }
  };

  const ambilPose = async () => {
    if (!camera.current || taking || !onPosed) return;
    setTaking(true);
    setFase('bersiap');
    try {
      for (let i = POSE_HITUNG_DETIK; i > 0; i--) {
        if (batal.current) return;
        setHitung(i);
        await tunggu(1000);
      }
      if (batal.current) return;
      const photo = await camera.current.takePhoto({ flash: 'off', enableShutterSound: true });
      if (batal.current) return;
      onPosed(toUri(photo.path));
    } catch (e) {
      console.error('foto pose gagal:', e);
    } finally {
      setTaking(false);
      setFase('siap');
    }
  };

  const rekam = async () => {
    if (!camera.current || taking || !steps || !onRecorded) return;
    setTaking(true);
    setFase('bersiap');
    setLangkah(0);
    try {
      await tunggu(BERSIAP_MS); // beri waktu karyawan menatap kamera sebelum merekam
      if (batal.current) return;

      let fotoUri: string | null = null;
      try {
        const photo = await camera.current.takePhoto({ flash: 'off', enableShutterSound: false });
        fotoUri = toUri(photo.path);
      } catch {
        fotoUri = null; // foto + video bersamaan tidak didukung di perangkat ini; rekaman tetap lanjut
      }
      if (batal.current) return;

      const mulai = Date.now();
      const hasil = await new Promise<{ path: string } | null>((resolve) => {
        let selesai = false;
        const done = (v: { path: string } | null) => {
          if (!selesai) {
            selesai = true;
            resolve(v);
          }
        };
        camera.current!.startRecording({
          fileType: 'mp4',
          onRecordingFinished: (v) => done({ path: v.path }),
          onRecordingError: (e) => {
            console.error('rekam gagal:', e);
            done(null);
          },
        });
        setFase('merekam');
        (async () => {
          for (let i = 0; i < steps.length; i++) {
            if (batal.current) break;
            setLangkah(i);
            await tunggu(LANGKAH_MS);
          }
          try {
            await camera.current?.stopRecording();
          } catch (e) {
            console.error('stopRecording gagal:', e);
            done(null);
          }
        })();
      });

      if (batal.current) return;
      if (!hasil) return;
      onRecorded({ videoUri: toUri(hasil.path), fotoUri, durasiMs: Date.now() - mulai });
    } finally {
      setTaking(false);
      setFase('siap');
    }
  };

  const teksPetunjuk = (() => {
    if (modePose && fase === 'bersiap') return `${pose}\nFoto diambil dalam ${hitung} detik`;
    if (!modeRekam) return instruction;
    if (fase === 'merekam' && steps) return `Gerakan ${langkah + 1} dari ${steps.length}: ${steps[langkah]}`;
    if (fase === 'bersiap') return 'Bersiap... tatap kamera, rekaman dimulai sebentar lagi';
    return instruction;
  })();

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={tutup}>
      <View style={styles.root}>
        {device && hasPermission ? (
          <Camera
            ref={camera}
            style={StyleSheet.absoluteFill}
            device={device}
            format={format}
            isActive={visible}
            photo
            video={modeRekam}
            audio={false}
            // Bitrate absolut (Mbps), bukan pengali relatif: 6 detik ≈ 0,75 MB. Dengan "low" iPhone bisa menghasilkan belasan MB
            // (format 720p/1080p), terlalu berat diunggah lewat 4G sehingga koneksi putus di tengah jalan.
            videoBitRate={1}
          />
        ) : (
          <View style={styles.center}>
            <Text style={styles.msg}>
              {!hasPermission ? 'Izin kamera diperlukan untuk selfie absen.' : 'Kamera depan tidak tersedia.'}
            </Text>
          </View>
        )}
        <View style={[styles.top, { top: insets.top }]}>
          <TouchableOpacity onPress={tutup} style={styles.closeBtn}>
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
          {title ? <Text style={styles.title}>{title}</Text> : null}
        </View>
        {teksPetunjuk ? (
          <View style={[styles.instruction, { top: insets.top + 60 }, fase === 'merekam' && styles.instructionRec]}>
            {fase === 'merekam' ? <View style={styles.recDot} /> : null}
            <Text style={styles.instructionText}>{teksPetunjuk}</Text>
          </View>
        ) : null}
        <View style={[styles.bottom, { bottom: Math.max(40, insets.bottom + 16) }]}>
          <TouchableOpacity
            style={[styles.shutter, (!device || !hasPermission || taking) && { opacity: 0.5 }]}
            disabled={!device || !hasPermission || taking}
            onPress={modeRekam ? rekam : modePose ? ambilPose : ambilFoto}
          >
            {taking ? <ActivityIndicator color="#f59e0b" /> : <View style={[styles.shutterInner, modeRekam && styles.shutterRec]} />}
          </TouchableOpacity>
          {modeRekam && fase === 'siap' ? <Text style={styles.bottomHint}>Tekan untuk mulai merekam (±6 detik)</Text> : null}
          {modePose && fase === 'siap' ? <Text style={styles.bottomHint}>Tekan, lalu peragakan pose sampai foto diambil</Text> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  msg: { color: '#fff', textAlign: 'center', fontSize: 15 },
  top: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  closeBtn: { backgroundColor: '#0008', borderRadius: 20, padding: 6 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 4 },
  instruction: { position: 'absolute', left: 16, right: 16, backgroundColor: '#f59e0bee', borderRadius: 10, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  instructionRec: { backgroundColor: '#b91c1cee' },
  recDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#fff' },
  instructionText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 8 },
  bottomHint: { color: '#fff', fontSize: 13, textShadowColor: '#000', textShadowRadius: 4 },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
  shutterRec: { backgroundColor: '#ef4444' },
});
