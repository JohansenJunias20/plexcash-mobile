import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList, Alert, ActivityIndicator, Linking, TextInput } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, useCameraDevice, useCodeScanner } from 'react-native-vision-camera';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useNavigation, DrawerActions, useIsFocused } from '@react-navigation/native';
import ApiService from '../../services/api';
import { ResepReturMasalah, pesanResepReturBelumDiatur } from '../../services/ecommerce/returResepWarning';
import { Audio } from 'expo-av';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';

type VideoStatus = 'merekam' | 'mengunggah' | 'tersimpan' | 'gagal' | 'batal';

interface ScannedOrder {
  key: string;
  orderNumber: string;
  timestamp: Date;
  status: 'success' | 'error';
  message?: string;
  video?: VideoStatus;
  videoMessage?: string;
  videoLink?: string;
}

// Pilihan "Video unboxing" disimpan per HP (hanya berlaku bila Google Drive terhubung).
const VIDEO_UNBOXING_KEY = 'scanin_video_unboxing';
// Batas durasi satu rekaman (detik) agar ukuran file tetap wajar untuk diunggah.
const VIDEO_MAX_DETIK = 300;

let scanKeySeq = 0;
const buatKey = () => `${Date.now()}-${++scanKeySeq}`;

const stempelWaktu = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export default function ScanInScreen(): JSX.Element {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [hasPermission, setHasPermission] = useState(false);
  const [scannedOrders, setScannedOrders] = useState<ScannedOrder[]>([]);
  const [scanning, setScanning] = useState(true);
  const [currentScan, setCurrentScan] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [pendingScans, setPendingScans] = useState<Set<string>>(new Set()); // Track pending backend requests
  const [manualInput, setManualInput] = useState('');
  const [isCameraActive, setIsCameraActive] = useState(true);
  const [lastRawScan, setLastRawScan] = useState<string | null>(null); // DEBUG: nilai mentah yang terbaca kamera
  const inputRef = useRef<TextInput>(null);
  const isCooldownRef = useRef(false);
  const device = useCameraDevice('back');
  const isFocused = useIsFocused();

  // Video unboxing: null = status Google Drive belum diketahui
  const [gdriveConnected, setGdriveConnected] = useState<boolean | null>(null);
  const [videoUnboxing, setVideoUnboxing] = useState(false);
  const [sedangRekam, setSedangRekam] = useState(false); // kamera scan dilepas selama kamera rekam terbuka
  const gdriveReqRef = useRef(0);
  const videoAktif = videoUnboxing && gdriveConnected === true;
  const videoAktifRef = useRef(videoAktif);
  useEffect(() => { videoAktifRef.current = videoAktif; }, [videoAktif]);

  useEffect(() => {
    AsyncStorage.getItem(VIDEO_UNBOXING_KEY).then(v => setVideoUnboxing(v === '1')).catch(() => {});
  }, []);

  // Cek ulang setiap layar dibuka lagi (mis. setelah menghubungkan Google Drive di Setting)
  useEffect(() => {
    if (!isFocused) return;
    const reqId = ++gdriveReqRef.current;
    ApiService.get('/google-drive/status')
      .then(res => { if (reqId === gdriveReqRef.current) setGdriveConnected(!!(res?.status && res?.connected)); })
      .catch(() => { if (reqId === gdriveReqRef.current) setGdriveConnected(false); });
  }, [isFocused]);

  const toggleVideoUnboxing = () => {
    if (gdriveConnected !== true) {
      Alert.alert(
        'Google Drive belum terhubung',
        'Video unboxing disimpan ke Google Drive. Hubungkan Google Drive di menu Setting terlebih dahulu.',
        [
          { text: 'Tutup', style: 'cancel' },
          { text: 'Buka Setting', onPress: () => (navigation as any).navigate('Setting') },
        ]
      );
      return;
    }
    const baru = !videoUnboxing;
    setVideoUnboxing(baru);
    AsyncStorage.setItem(VIDEO_UNBOXING_KEY, baru ? '1' : '0').catch(() => {});
  };

  const ubahOrder = (key: string, patch: Partial<ScannedOrder>) => {
    setScannedOrders(prev => prev.map(o => (o.key === key ? { ...o, ...patch } : o)));
  };

  const unggahVideo = async (key: string, resi: string, data: any, asset: ImagePicker.ImagePickerAsset) => {
    ubahOrder(key, { video: 'mengunggah', videoMessage: undefined });
    try {
      const ext = (asset.uri.split('?')[0].split('.').pop() || 'mp4').toLowerCase();
      const namaResi = (data?.id_online || resi).replace(/[^a-zA-Z0-9\-_]/g, '_');
      const namaFile = `unboxing_${namaResi}_${stempelWaktu(new Date())}.${ext}`;
      const formData = new FormData();
      formData.append('file', {
        uri: asset.uri,
        name: namaFile,
        type: asset.mimeType || (ext === 'mov' ? 'video/quicktime' : 'video/mp4'),
      } as any);

      const up = await ApiService.uploadFile('/google-drive/upload', formData);
      if (!up?.status || !up?.file_id) {
        throw new Error(up?.reason || up?.message || 'Gagal mengunggah ke Google Drive');
      }
      if (String(up.file_id).startsWith('local_')) {
        // Server menyimpan di server sendiri karena Google Drive terputus
        throw new Error('Google Drive terputus, video tidak masuk Google Drive. Hubungkan ulang di Setting.');
      }

      // Tautkan sebagai lampiran pesanan (terlihat di rincian pesanan web)
      const idOrder = String(data?.platform || '').toUpperCase() === 'TOKOPEDIA' && data?.invoice
        ? data.invoice
        : data?.id_online;
      let tertaut = false;
      if (idOrder) {
        const link = await ApiService.post('/google-drive/link-attachments', {
          type: 'ecommerce_pesanan',
          transaction_id: idOrder,
          files: [{ file_id: up.file_id, file_name: up.file_name || namaFile, mime_type: up.mime_type, web_view_link: up.web_view_link }],
        }).catch(() => null);
        tertaut = !!link?.status;
      }

      ubahOrder(key, {
        video: 'tersimpan',
        videoLink: up.web_view_link,
        videoMessage: tertaut ? 'Video tersimpan di Google Drive & lampiran pesanan' : 'Video tersimpan di Google Drive',
      });
    } catch (e: any) {
      console.error('[ScanIn] Gagal unggah video unboxing:', e);
      ubahOrder(key, { video: 'gagal', videoMessage: e?.message || 'Gagal mengunggah video' });
      Alert.alert('Video unboxing gagal diunggah', `Resi ${resi}: ${e?.message || 'Gagal mengunggah video'}`);
    }
  };

  // Buka kamera rekam. Selesai (atau batal) baru scan berikutnya dibuka; unggah berjalan di latar belakang.
  const rekamUnboxing = async (key: string, resi: string, data: any) => {
    ubahOrder(key, { video: 'merekam' });
    setSedangRekam(true);
    let asset: ImagePicker.ImagePickerAsset | null = null;
    try {
      // beri jeda agar kamera pemindai melepas kamera sebelum kamera sistem dibuka
      await new Promise((r) => setTimeout(r, 300));
      const izin = await ImagePicker.requestCameraPermissionsAsync();
      if (!izin.granted) {
        ubahOrder(key, { video: 'gagal', videoMessage: 'Izin kamera ditolak' });
        return;
      }
      const hasil = await ImagePicker.launchCameraAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
        videoMaxDuration: VIDEO_MAX_DETIK,
      });
      if (hasil.canceled || !hasil.assets?.length) {
        ubahOrder(key, { video: 'batal', videoMessage: 'Rekaman dibatalkan' });
        return;
      }
      asset = hasil.assets[0];
    } catch (e: any) {
      console.error('[ScanIn] Gagal membuka kamera rekam:', e);
      ubahOrder(key, { video: 'gagal', videoMessage: e?.message || 'Gagal membuka kamera' });
      return;
    } finally {
      setSedangRekam(false);
    }
    if (asset) unggahVideo(key, resi, data, asset);
  };

  const codeScanner = useCodeScanner({
    codeTypes: ['qr', 'code-128', 'code-39', 'ean-13', 'ean-8'],
    onCodeScanned: (codes) => {
      if (isCooldownRef.current) return;
      if (codes.length > 0 && codes[0].value) {
        const rawValue = codes[0].value;
        // Normalisasi agresif: hapus karakter kontrol & non-printable
        // Karakter tak terlihat (\r \n \t \0 dll) sering menyebabkan mismatch antara scan kamera vs ketik manual
        const normalizedValue = rawValue
          .replace(/[\x00-\x1F\x7F]/g, '') // hapus semua control characters (termasuk \r \n \t)
          .replace(/[\u200B-\u200D\uFEFF]/g, '') // hapus zero-width spaces
          .trim();
        console.log(`[ScanIn] Kamera membaca raw: "${rawValue}" (len=${rawValue.length}), normalized: "${normalizedValue}" (len=${normalizedValue.length})`);
        // Tampilkan juga karakter code point untuk debugging karakter tersembunyi
        const hexDump = [...rawValue].map(c => `${c}(${c.charCodeAt(0)})`).join(' ');
        console.log(`[ScanIn] Hex dump: ${hexDump}`);
        setLastRawScan(rawValue); // simpan raw untuk ditampilkan di UI debug
        handleBarcodeScanned({ data: normalizedValue });
      }
    },
  });

  useEffect(() => {
    checkPermission();
    // Cleanup sounds on unmount
    return () => {
      // Audio sounds are managed individually in playSound with unloadAsync
    };
  }, []);

  const playSound = async (type: 'success' | 'warning' | 'error') => {
    try {
      const { sound } = await Audio.Sound.createAsync(
        type === 'success' 
          ? require('../../assets/sounds/success.mp3') 
          : type === 'warning' 
            ? require('../../assets/sounds/warning.mp3') 
            : require('../../assets/sounds/error.mp3')
      );
      await sound.playAsync();
      
      // Unload sound after playing (approximate duration)
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          sound.unloadAsync();
        }
      });
    } catch (error) {
      console.log('Error playing sound:', error);
    }
  };

  const checkPermission = async () => {
    const status = await Camera.getCameraPermissionStatus();
    setHasPermission(status === 'granted');
  };

  const requestPermission = async () => {
    const status = await Camera.requestCameraPermission();
    if (status === 'denied') {
      await Linking.openSettings();
    }
    setHasPermission(status === 'granted');
  };

  // CATATAN: Filter isOrderNumber() dihapus karena ekspedisi GTL menggunakan
  // id_online (nomor pesanan, 14 digit) sebagai barcode fisik di label paketnya.
  // Backend /scanin/scan sudah mendukung pencarian berdasarkan no_resi MAUPUN id_online,
  // sehingga semua format barcode bisa langsung dikirim ke backend untuk divalidasi.

  const handleManualSubmit = () => {
    const trimmedInput = manualInput.trim();
    if (trimmedInput) {
      handleBarcodeScanned({ data: trimmedInput });
      setManualInput(''); // Clear input after submission
    }
  };

  const handleBarcodeScanned = async ({ data }: { data: string }) => {
    if (processing || isCooldownRef.current) return;

    // Check if this resi is already being processed (prevent duplicate scans)
    if (pendingScans.has(data)) {
      console.log(`Ignoring duplicate scan for resi: ${data} (already pending)`);
      return; // Silently ignore - no alert, no haptic
    }

    // Lock immediately (synchronously) so a code re-detected on the very next
    // camera frame can't slip through before React state (processing) updates.
    // Every exit path below must reset this via setTimeout.
    isCooldownRef.current = true;

    setScanning(false);
    setProcessing(true);
    setCurrentScan(data);

    // Add to pending scans to prevent duplicates while waiting for backend
    setPendingScans(prev => new Set(prev).add(data));

    try {
      // Send to backend for validation and storage
      const response = await ApiService.authenticatedRequest('/scanin/scan', {
        method: 'POST',
        body: JSON.stringify({ resi: data }),
      });

      // Remove from pending scans after backend responds
      setPendingScans(prev => {
        const newSet = new Set(prev);
        newSet.delete(data);
        return newSet;
      });

      if (response?.status) {
        // Trigger SHORT success vibration (light and quick)
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await playSound('success');

        // Peringatan: resep pada pesanan ini belum punya "Barang Tujuan Retur" (stok retur bisa masuk barang yang salah)
        const peringatanResep: ResepReturMasalah[] = (response.data?.peringatan_resep || []).map((m: any) => ({
          ...m,
          id_online: response.data?.id_online || data,
        }));

        // Success - resi scanned and saved
        const orderKey = buatKey();
        const rekamVideo = videoAktifRef.current;
        const newOrder: ScannedOrder = {
          key: orderKey,
          orderNumber: data,
          timestamp: new Date(response.data.time_scan),
          status: 'success',
          message: peringatanResep.length > 0
            ? `${response.message} — ⚠️ resep "${peringatanResep[0].nama}"${peringatanResep.length > 1 ? ` (+${peringatanResep.length - 1} lainnya)` : ''} belum punya Barang Tujuan Retur`
            : response.message,
        };

        setScannedOrders(prev => [newOrder, ...prev]);

        const bukaScanLagi = () => {
          setCurrentScan(null);
          setProcessing(false);
          // Re-enable scanning after 1 second cooldown
          setTimeout(() => { setScanning(true); isCooldownRef.current = false; }, 1000);
        };
        // Video unboxing aktif: rekam dulu, scan berikutnya dibuka setelah kamera rekam ditutup
        const lanjutScan = rekamVideo
          ? () => { rekamUnboxing(orderKey, data, response.data).finally(bukaScanLagi); }
          : bukaScanLagi;

        if (peringatanResep.length > 0) {
          Alert.alert('⚠️ Retur resep belum diatur', pesanResepReturBelumDiatur(peringatanResep), [{ text: 'OK', onPress: lanjutScan }]);
        } else {
          // NO ALERT for success - only visual feedback (green card) and haptic
          lanjutScan();
        }
      } else {
        // Trigger HEAVY error vibration (stronger and more noticeable)
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        await playSound('error');

        // Error - resi already exists or validation failed
        const errorOrder: ScannedOrder = {
          key: buatKey(),
          orderNumber: data,
          timestamp: new Date(),
          status: 'error',
          message: response?.reason || 'Unknown error',
        };

        setScannedOrders(prev => [errorOrder, ...prev]);

        Alert.alert(
          '✗ Scan Gagal',
          response?.data?.message || response?.reason || 'Resi sudah pernah di-scan sebelumnya',
          [
            {
              text: 'OK',
              onPress: () => {
                setCurrentScan(null);
                setProcessing(false);
                // Re-enable scanning after 1 second cooldown
                setTimeout(() => { setScanning(true); isCooldownRef.current = false; }, 1000);
              }
            }
          ]
        );
      }
    } catch (error) {
      console.error('Error scanning barcode:', error);

      // Remove from pending scans on error
      setPendingScans(prev => {
        const newSet = new Set(prev);
        newSet.delete(data);
        return newSet;
      });

      // Trigger HEAVY error vibration (stronger and more noticeable)
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      await playSound('error');

      const errorOrder: ScannedOrder = {
        key: buatKey(),
        orderNumber: data,
        timestamp: new Date(),
        status: 'error',
        message: 'Network error',
      };

      setScannedOrders(prev => [errorOrder, ...prev]);

      Alert.alert(
        '✗ Error',
        'Gagal menghubungi server. Periksa koneksi internet Anda.',
        [
          {
            text: 'OK',
            onPress: () => {
              setCurrentScan(null);
              setProcessing(false);
              // Re-enable scanning after 1 second cooldown
              setTimeout(() => { setScanning(true); isCooldownRef.current = false; }, 1000);
            }
          }
        ]
      );
    }
  };

  const clearScans = () => {
    Alert.alert(
      'Hapus Semua Scan',
      'Apakah Anda yakin ingin menghapus semua resi yang sudah di-scan?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => setScannedOrders([])
        }
      ]
    );
  };

  const removeOrder = (key: string) => {
    setScannedOrders(prev => prev.filter(o => o.key !== key));
  };

  const VIDEO_TAMPIL: Record<VideoStatus, { icon: any; warna: string; teks: string }> = {
    merekam: { icon: 'videocam', warna: '#DC2626', teks: 'Merekam video unboxing...' },
    mengunggah: { icon: 'cloud-upload-outline', warna: '#2563EB', teks: 'Mengunggah video ke Google Drive...' },
    tersimpan: { icon: 'cloud-done-outline', warna: '#059669', teks: 'Video tersimpan di Google Drive' },
    gagal: { icon: 'alert-circle-outline', warna: '#DC2626', teks: 'Video gagal' },
    batal: { icon: 'close-circle-outline', warna: '#6B7280', teks: 'Rekaman dibatalkan' },
  };



  const renderScannedOrder = ({ item, index }: { item: ScannedOrder; index: number }) => (
    <View style={[
      styles.orderCard,
      item.status === 'error' ? styles.errorCard : styles.successCard
    ]}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
          <Ionicons
            name={item.status === 'success' ? 'checkmark-circle' : 'close-circle'}
            size={24}
            color={item.status === 'success' ? '#10B981' : '#FFFFFF'}
          />
          <Text style={[
            styles.orderNumber,
            item.status === 'error' && styles.errorOrderNumber
          ]}>
            {item.orderNumber}
          </Text>
        </View>
        <Text style={[
          styles.orderTime,
          item.status === 'error' && styles.errorOrderTime
        ]}>
          {item.timestamp.toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          })}
        </Text>
        {item.video && (
          <TouchableOpacity
            style={styles.videoStatusRow}
            disabled={!item.videoLink}
            onPress={() => item.videoLink && Linking.openURL(item.videoLink)}
          >
            {item.video === 'mengunggah'
              ? <ActivityIndicator size="small" color={VIDEO_TAMPIL[item.video].warna} />
              : <Ionicons name={VIDEO_TAMPIL[item.video].icon} size={16} color={item.status === 'error' ? '#FFFFFF' : VIDEO_TAMPIL[item.video].warna} />}
            <Text style={[styles.videoStatusText, { color: VIDEO_TAMPIL[item.video].warna }]} numberOfLines={2}>
              {item.videoMessage || VIDEO_TAMPIL[item.video].teks}{item.videoLink ? ' (ketuk untuk putar)' : ''}
            </Text>
          </TouchableOpacity>
        )}
        {item.message && item.status === 'error' && (
          <View style={styles.errorMessageContainer}>
            <Ionicons name="warning" size={16} color="#FFFFFF" />
            <Text style={styles.errorMessage}>{item.message}</Text>
          </View>
        )}
      </View>
      <TouchableOpacity
        style={styles.removeButton}
        onPress={() => removeOrder(item.key)}
      >
        <Ionicons
          name="trash-outline"
          size={20}
          color={item.status === 'error' ? '#FFFFFF' : '#EF4444'}
        />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={[styles.safeContainer, { paddingTop: insets.top }]}>
      {/* Header with Hamburger Menu - ALWAYS VISIBLE */}
      <View style={styles.topHeader}>
        <TouchableOpacity
          style={styles.hamburgerButton}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Scan In</Text>
        <TouchableOpacity
          style={styles.cameraToggleButton}
          onPress={() => setIsCameraActive(prev => !prev)}
        >
          <Ionicons 
            name={isCameraActive ? "videocam" : "videocam-off"} 
            size={24} 
            color={isCameraActive ? "#10B981" : "#EF4444"} 
          />
        </TouchableOpacity>
        <View style={styles.headerRight} />
      </View>

      {/* Body Content */}
      {!hasPermission ? (
        <LinearGradient colors={['#fbbf24', '#f59e0b', '#d97706']} style={styles.container}>
          <View style={styles.permissionContainer}>
            <Ionicons name="camera-outline" size={64} color="white" />
            <Text style={styles.permissionTitle}>Izin Kamera Diperlukan</Text>
            <Text style={styles.permissionText}>
              Kami memerlukan akses kamera untuk scan nomor resi dari paket retur.
            </Text>
            <TouchableOpacity style={styles.permissionButton} onPress={requestPermission}>
              <Text style={styles.permissionButtonText}>Lanjutkan</Text>
            </TouchableOpacity>
          </View>
        </LinearGradient>
      ) : (
        <View style={styles.container}>
          {/* Camera View - Camera always stays mounted to prevent layout recalculation */}
          <View style={styles.cameraContainer}>
            {device == null ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color="#f59e0b" />
                <Text style={styles.loadingText}>Memuat kamera...</Text>
              </View>
            ) : (
              <Camera
                style={styles.camera}
                device={device}
                isActive={isCameraActive && isFocused && !sedangRekam}
                codeScanner={codeScanner}
              >
                <View style={styles.overlay}>
                  <View style={styles.scanArea}>
                    <View style={[styles.corner, styles.topLeft]} />
                    <View style={[styles.corner, styles.topRight]} />
                    <View style={[styles.corner, styles.bottomLeft]} />
                    <View style={[styles.corner, styles.bottomRight]} />
                  </View>
                  <Text style={styles.instructionText}>
                    Scan nomor resi dari paket retur
                  </Text>
                  {currentScan && (
                    <View style={styles.scanFeedback}>
                      <Ionicons name="checkmark-circle" size={48} color="#10B981" />
                      <Text style={styles.scanFeedbackText}>Berhasil di-scan!</Text>
                    </View>
                  )}
                </View>
              </Camera>
            )}
            {/* Disabled overlay - absolute positioned so Camera never unmounts */}
            {!isCameraActive && (
              <View style={styles.cameraDisabledOverlay}>
                <Ionicons name="videocam-off" size={64} color="rgba(255,255,255,0.5)" />
                <Text style={styles.cameraDisabledText}>Kamera Dinonaktifkan</Text>
                <TouchableOpacity
                  style={styles.enableCameraButton}
                  onPress={() => setIsCameraActive(true)}
                >
                  <Text style={styles.enableCameraButtonText}>Aktifkan Kamera</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Manual Input Section for Bluetooth Scanner */}
          <View style={styles.manualInputContainer}>
            <View style={styles.inputWrapper}>
              <Ionicons name="barcode-outline" size={24} color="#6B7280" style={styles.inputIcon} />
              <TextInput
                ref={inputRef}
                style={styles.manualInput}
                value={manualInput}
                onChangeText={setManualInput}
                onSubmitEditing={handleManualSubmit}
                placeholder="Scan dengan Bluetooth scanner atau ketik manual"
                placeholderTextColor="#9CA3AF"
                returnKeyType="done"
                autoCapitalize="none"
                autoCorrect={false}
                blurOnSubmit={false}
              />
              {manualInput.length > 0 && (
                <TouchableOpacity
                  style={styles.clearInputButton}
                  onPress={() => setManualInput('')}
                >
                  <Ionicons name="close-circle" size={20} color="#9CA3AF" />
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              style={[styles.submitButton, !manualInput.trim() && styles.submitButtonDisabled]}
              onPress={handleManualSubmit}
              disabled={!manualInput.trim() || processing}
            >
              <Ionicons name="checkmark" size={20} color="white" />
            </TouchableOpacity>
          </View>

          {/* Pilihan Video unboxing: hanya bisa dicentang bila Google Drive sudah terhubung */}
          <TouchableOpacity
            style={[styles.videoOption, gdriveConnected !== true && styles.videoOptionDisabled]}
            onPress={toggleVideoUnboxing}
            activeOpacity={0.7}
          >
            <Ionicons
              name={videoAktif ? 'checkbox' : 'square-outline'}
              size={24}
              color={gdriveConnected === true ? (videoAktif ? '#f59e0b' : '#6B7280') : '#D1D5DB'}
            />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={[styles.videoOptionTitle, gdriveConnected !== true && { color: '#9CA3AF' }]}>Video unboxing</Text>
              <Text style={styles.videoOptionDesc}>
                {gdriveConnected === null
                  ? 'Memeriksa Google Drive...'
                  : gdriveConnected
                    ? 'Setelah resi di-scan, kamera merekam video. Hasilnya disimpan ke Google Drive.'
                    : 'Hubungkan Google Drive di menu Setting agar bisa dipakai.'}
              </Text>
            </View>
            {gdriveConnected === false && <Ionicons name="lock-closed" size={18} color="#9CA3AF" />}
          </TouchableOpacity>

          {/* DEBUG: Tampilkan nilai mentah yang terbaca kamera */}
          {lastRawScan !== null && (
            <View style={styles.debugContainer}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <Ionicons name="bug-outline" size={14} color="#6B7280" />
                <Text style={styles.debugLabel}>  Kamera terbaca (raw):</Text>
              </View>
              <Text style={styles.debugValue} selectable>
                "{lastRawScan}"
              </Text>
              <Text style={styles.debugMeta}>
                panjang: {lastRawScan.length} karakter | 
                codes: {[...lastRawScan].map(c => c.charCodeAt(0)).join(',')}
              </Text>
              <TouchableOpacity
                style={styles.debugCopyButton}
                onPress={() => {
                  setManualInput(lastRawScan.replace(/[\x00-\x1F\x7F]/g, '').trim());
                }}
              >
                <Text style={styles.debugCopyText}>→ Salin ke input manual</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Scanned Orders List */}
          <View style={styles.listContainer}>
            <View style={styles.listHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="list" size={20} color="#111827" />
                <Text style={styles.listTitle}>Resi yang Di-scan ({scannedOrders.length})</Text>
              </View>
              {scannedOrders.length > 0 && (
                <TouchableOpacity onPress={clearScans}>
                  <Text style={styles.clearButton}>Hapus Semua</Text>
                </TouchableOpacity>
              )}
            </View>

            {scannedOrders.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="scan-outline" size={48} color="#9CA3AF" />
                <Text style={styles.emptyText}>Belum ada resi yang di-scan</Text>
                <Text style={styles.emptySubtext}>
                  Arahkan kamera ke barcode atau QR code pada paket retur
                </Text>
              </View>
            ) : (
              <FlatList
                data={scannedOrders}
                keyExtractor={(item) => item.key}
                renderItem={renderScannedOrder}
                contentContainerStyle={styles.listContent}
              />
            )}
          </View>

          {/* Status Indicator */}
          <View style={styles.statusBar}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <View style={[styles.statusDot, { backgroundColor: processing ? '#F59E0B' : (scanning ? '#10B981' : '#EF4444') }]} />
              <Text style={styles.statusText}>
                {processing ? 'Menyimpan ke database...' : (scanning ? 'Siap scan' : 'Kamera dijeda')}
              </Text>
            </View>
            {processing && <ActivityIndicator size="small" color="#F59E0B" style={{ marginLeft: 8 }} />}
            {!processing && !scanning && (
              <TouchableOpacity
                style={styles.scanAgainButton}
                onPress={() => {
                  setCurrentScan(null);
                  setScanning(true);
                }}
              >
                <Ionicons name="scan-outline" size={16} color="white" />
                <Text style={styles.scanAgainText}>Scan Lagi</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safeContainer: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb'
  },
  hamburgerButton: { padding: 5 },
  topHeaderTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center', marginLeft: 38 },
  cameraToggleButton: { padding: 5, marginRight: 8 },
  headerRight: { width: 38 },
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#6B7280',
  },
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  permissionTitle: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginTop: 20,
    marginBottom: 15,
  },
  permissionText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 30,
  },
  permissionButton: {
    backgroundColor: '#10B981',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 25,
  },
  permissionButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  cameraContainer: {
    height: 300,
    position: 'relative',
    overflow: 'hidden',
  },
  camera: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanArea: {
    width: 250,
    height: 150,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: '#f59e0b',
    borderWidth: 3,
  },
  topLeft: {
    top: 0,
    left: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  topRight: {
    top: 0,
    right: 0,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderRightWidth: 0,
    borderTopWidth: 0,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderLeftWidth: 0,
    borderTopWidth: 0,
  },
  instructionText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
    marginTop: 30,
    backgroundColor: 'rgba(0,0,0,0.7)',
    padding: 10,
    borderRadius: 8,
  },
  scanFeedback: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: [{ translateX: -50 }, { translateY: -50 }],
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.8)',
    padding: 20,
    borderRadius: 12,
  },
  scanFeedbackText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    marginTop: 8,
  },
  listContainer: {
    flex: 1,
    backgroundColor: 'white',
  },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  listTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#111827',
    marginLeft: 8,
  },
  clearButton: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    padding: 12,
  },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    borderLeftWidth: 4,
  },
  successCard: {
    backgroundColor: '#f9fafb',
    borderLeftColor: '#10B981',
  },
  errorCard: {
    backgroundColor: '#DC2626',
    borderLeftColor: '#991B1B',
    borderWidth: 2,
    borderColor: '#991B1B',
  },
  orderNumber: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginLeft: 8,
  },
  errorOrderNumber: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  orderTime: {
    fontSize: 12,
    color: '#6B7280',
    marginLeft: 32,
  },
  errorOrderTime: {
    color: '#FEE2E2',
  },
  errorMessageContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 32,
    marginTop: 6,
    backgroundColor: 'rgba(0,0,0,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  errorMessage: {
    fontSize: 12,
    color: '#FFFFFF',
    marginLeft: 6,
    fontWeight: '600',
  },
  removeButton: {
    padding: 8,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  statusBar: {
    backgroundColor: 'white',
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusText: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },
  manualInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    gap: 8,
  },
  inputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
  },
  inputIcon: {
    marginRight: 8,
  },
  manualInput: {
    flex: 1,
    fontSize: 16,
    color: '#111827',
    paddingVertical: 12,
  },
  clearInputButton: {
    padding: 4,
  },
  submitButton: {
    backgroundColor: '#10B981',
    borderRadius: 8,
    padding: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButtonDisabled: {
    backgroundColor: '#D1D5DB',
  },
  cameraDisabledOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  cameraDisabledText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 16,
    marginTop: 12,
    marginBottom: 20,
  },
  enableCameraButton: {
    backgroundColor: '#10B981',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  enableCameraButtonText: {
    color: 'white',
    fontWeight: '600',
  },
  scanAgainButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f59e0b',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
  },
  scanAgainText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '600',
  },
  videoOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  videoOptionDisabled: {
    backgroundColor: '#F9FAFB',
  },
  videoOptionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  videoOptionDesc: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  videoStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 32,
    marginTop: 6,
    gap: 6,
  },
  videoStatusText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  // Debug panel styles
  debugContainer: {
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: '#FEF9C3',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE047',
    padding: 10,
  },
  debugLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '600',
  },
  debugValue: {
    fontSize: 13,
    color: '#1F2937',
    fontFamily: 'monospace',
    fontWeight: '700',
    marginVertical: 4,
    flexWrap: 'wrap',
  },
  debugMeta: {
    fontSize: 10,
    color: '#9CA3AF',
    fontFamily: 'monospace',
    flexWrap: 'wrap',
  },
  debugCopyButton: {
    marginTop: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#F59E0B',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  debugCopyText: {
    color: 'white',
    fontSize: 11,
    fontWeight: '600',
  },
});



