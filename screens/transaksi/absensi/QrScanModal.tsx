import React, { useEffect, useRef } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, useCameraDevice, useCameraPermission, useCodeScanner } from 'react-native-vision-camera';
import { Ionicons } from '@expo/vector-icons';
import { useScreenInsets } from '../../../hooks/useScreenInsets';

interface Props {
  visible: boolean;
  /** Teks bantuan di layar (mis. nama karyawan / pesan kesalahan scan sebelumnya) */
  hint?: string;
  onScanned: (code: string) => void;
  onClose: () => void;
}

/** Pemindai QR layar penuh (kamera belakang) untuk QR dinamis di layar absensi kantor. */
export default function QrScanModal({ visible, hint, onScanned, onClose }: Props) {
  const insets = useScreenInsets();
  const device = useCameraDevice('back');
  const { hasPermission, requestPermission } = useCameraPermission();
  const sudah = useRef(false);

  useEffect(() => {
    if (visible) {
      sudah.current = false;
      if (!hasPermission) requestPermission();
    }
  }, [visible, hasPermission, requestPermission]);

  const scanner = useCodeScanner({
    codeTypes: ['qr'],
    onCodeScanned: (codes) => {
      const v = codes.find((c) => c.value)?.value;
      if (!v || sudah.current) return;
      sudah.current = true; // satu kode per pembukaan modal
      onScanned(v);
    },
  });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        {hasPermission && device ? (
          <Camera style={StyleSheet.absoluteFill} device={device} isActive={visible} codeScanner={scanner} />
        ) : (
          <View style={styles.center}>
            <Ionicons name="camera" size={56} color="#9ca3af" />
            <Text style={styles.msg}>
              {hasPermission ? 'Kamera tidak ditemukan.' : 'Izin kamera dibutuhkan untuk memindai QR absensi.'}
            </Text>
          </View>
        )}
        <View style={styles.overlay} pointerEvents="box-none">
          <View style={styles.frame} />
          <Text style={styles.hint}>{hint || 'Arahkan kamera ke QR di layar absensi kantor'}</Text>
        </View>
        <TouchableOpacity style={[styles.close, { top: insets.top + 4 }]} onPress={onClose}>
          <Ionicons name="close" size={26} color="#fff" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  msg: { color: '#e5e7eb', fontSize: 14, textAlign: 'center' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  frame: { width: 240, height: 240, borderWidth: 3, borderColor: '#fff', borderRadius: 16 },
  hint: { marginTop: 24, color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, marginHorizontal: 24 },
  close: { position: 'absolute', right: 20, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 20, padding: 8 },
});
