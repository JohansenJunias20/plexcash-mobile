import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission } from 'react-native-vision-camera';
import { Ionicons } from '@expo/vector-icons';

interface Props {
  visible: boolean;
  instruction?: string;
  title?: string;
  /** dipanggil dengan path file JPEG (file://...) */
  onCaptured: (uri: string) => void;
  onClose: () => void;
}

/** Kamera depan layar penuh untuk selfie absen / foto wajah. Hanya dari kamera langsung (tanpa galeri). */
export default function SelfieCameraModal({ visible, instruction, title, onCaptured, onClose }: Props) {
  const device = useCameraDevice('front');
  const format = useCameraFormat(device, [{ photoResolution: { width: 1280, height: 960 } }]);
  const { hasPermission, requestPermission } = useCameraPermission();
  const camera = useRef<Camera>(null);
  const [taking, setTaking] = useState(false);

  useEffect(() => {
    if (visible && !hasPermission) requestPermission();
  }, [visible, hasPermission, requestPermission]);

  const ambil = async () => {
    if (!camera.current || taking) return;
    setTaking(true);
    try {
      const photo = await camera.current.takePhoto({ flash: 'off', enableShutterSound: true });
      onCaptured(photo.path.startsWith('file://') ? photo.path : `file://${photo.path}`);
    } catch (e) {
      console.error('takePhoto gagal:', e);
    } finally {
      setTaking(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        {device && hasPermission ? (
          <Camera ref={camera} style={StyleSheet.absoluteFill} device={device} format={format} isActive={visible} photo />
        ) : (
          <View style={styles.center}>
            <Text style={styles.msg}>
              {!hasPermission ? 'Izin kamera diperlukan untuk selfie absen.' : 'Kamera depan tidak tersedia.'}
            </Text>
          </View>
        )}
        <View style={styles.top}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
          {title ? <Text style={styles.title}>{title}</Text> : null}
        </View>
        {instruction ? (
          <View style={styles.instruction}>
            <Text style={styles.instructionText}>{instruction}</Text>
          </View>
        ) : null}
        <View style={styles.bottom}>
          <TouchableOpacity style={[styles.shutter, (!device || !hasPermission || taking) && { opacity: 0.5 }]} disabled={!device || !hasPermission || taking} onPress={ambil}>
            {taking ? <ActivityIndicator color="#f59e0b" /> : <View style={styles.shutterInner} />}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  msg: { color: '#fff', textAlign: 'center', fontSize: 15 },
  top: { position: 'absolute', top: 40, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  closeBtn: { backgroundColor: '#0008', borderRadius: 20, padding: 6 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 4 },
  instruction: { position: 'absolute', top: 100, left: 16, right: 16, backgroundColor: '#f59e0bee', borderRadius: 10, padding: 12 },
  instructionText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  bottom: { position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
});
