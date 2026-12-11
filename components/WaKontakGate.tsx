import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/api';
import { navigationRef } from '../navigation/navigationRef';
import { useRequestGuard } from '../hooks/useRequestGuard';
import { useScreenInsets } from '../hooks/useScreenInsets';
import {
  WaKontak,
  emitWaKontakChanged,
  formatNomor,
  pesanError,
  subscribeWaKontakChanged,
  waKontakApi,
} from '../services/waKontak';

const REFRESH_MS = 3 * 60 * 1000; // segarkan ringkasan tiap 3 menit (selama app aktif)
const NANTI_MS = 3 * 24 * 60 * 60 * 1000; // dialog sambutan tidak muncul lagi selama 3 hari setelah "Nanti"
const JEDA_DIALOG_MS = 2500; // beri waktu layar awal/modal lain (update, alarm) tampil dulu

const bukaLayar = () => {
  if (navigationRef.isReady()) (navigationRef as any).navigate('WaKontak');
};

/** Banner pemberitahuan: nomor yang terhubung lewat WhatsApp dan perlu disetujui/ditolak. */
function BannerTinjau({
  item,
  jumlah,
  busy,
  onSetujui,
  onTolak,
}: {
  item: WaKontak;
  jumlah: number;
  busy: boolean;
  onSetujui: () => void;
  onTolak: () => void;
}) {
  const insets = useScreenInsets(); // di dalam SafeAreaProvider milik gerbang ini (aplikasi tak punya provider di root)
  return (
    <View style={[styles.banner, { top: insets.top + 4 }]} pointerEvents="box-none">
      <View style={styles.bannerRow}>
        <Ionicons name="logo-whatsapp" size={20} color="#16a34a" />
        <Text style={styles.bannerText}>
          Nomor {formatNomor(item.nomor)} terhubung ke database Anda lewat WhatsApp
          {jumlah > 1 ? ` (+${jumlah - 1} nomor lain)` : ''}. Apakah Anda mengenalnya?
        </Text>
      </View>
      <View style={styles.bannerBtns}>
        <TouchableOpacity style={[styles.bBtn, styles.bSetuju]} onPress={onSetujui} disabled={busy}>
          {busy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.bSetujuText}>Setujui</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.bBtn, styles.bTolak]} onPress={onTolak} disabled={busy}>
          <Text style={styles.bTolakText}>Tolak</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/**
 * Gerbang global fitur Kontak WhatsApp (dipasang sekali di App.tsx, di dalam NavigationContainer):
 * 1. Dialog sambutan "Daftarkan nomor WhatsApp Anda" (bila belum ada nomor aktif; "Nanti" menahannya 3 hari).
 * 2. Banner di atas aplikasi untuk nomor yang terhubung lewat WA dan perlu ditinjau (Setujui / Tolak).
 * Tidak menampilkan apa pun bila belum login.
 */
export default function WaKontakGate(): React.JSX.Element | null {
  const { isAuthenticated, user } = useAuth();
  const email = (user as any)?.email || '';
  const guard = useRequestGuard();
  const aksiGuard = useRequestGuard();
  const sambutanGuard = useRequestGuard();

  const [notifikasi, setNotifikasi] = useState<WaKontak[]>([]);
  const [busy, setBusy] = useState(false);
  const [tampilSambutan, setTampilSambutan] = useState(false);

  const sambutanDicek = useRef(false); // dialog hanya dievaluasi sekali per sesi login (tidak berulang saat pindah layar)
  const timerSambutan = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kunciNanti = useRef<string>('');
  const emailRef = useRef(email);
  emailRef.current = email;

  const bersihkanTimer = () => {
    if (timerSambutan.current) {
      clearTimeout(timerSambutan.current);
      timerSambutan.current = null;
    }
  };

  const evaluasiSambutan = useCallback(async (jumlahAktif: number) => {
    if (sambutanDicek.current) return;
    sambutanDicek.current = true;
    if (jumlahAktif > 0) return;
    const sambutanId = sambutanGuard.begin();
    try {
      let db = 'unknown';
      try {
        const r = await ApiService.getCurrentDatabase();
        if (r?.status && r.data) db = String(r.data);
      } catch {
        /* pakai 'unknown' */
      }
      if (!sambutanGuard.isCurrent(sambutanId)) return; // sudah logout / ganti akun
      const kunci = `wa_kontak_nanti:${db}:${emailRef.current}`;
      kunciNanti.current = kunci;
      const tersimpan = await AsyncStorage.getItem(kunci);
      if (!sambutanGuard.isCurrent(sambutanId)) return;
      const waktu = tersimpan ? Number(tersimpan) : 0;
      if (waktu && Date.now() - waktu < NANTI_MS) return;
      bersihkanTimer();
      timerSambutan.current = setTimeout(() => {
        timerSambutan.current = null;
        // jangan menutupi layar Kontak WhatsApp itu sendiri
        if (navigationRef.isReady() && navigationRef.getCurrentRoute()?.name === 'WaKontak') return;
        setTampilSambutan(true);
      }, JEDA_DIALOG_MS);
    } catch {
      /* gagal membaca penyimpanan: lewati dialog */
    }
  }, [sambutanGuard]);

  const refresh = useCallback(async () => {
    const requestId = guard.begin();
    try {
      const res = await waKontakApi.ringkas();
      if (!guard.isCurrent(requestId)) return;
      if (!res?.status) return; // termasuk tabel_belum_ada: diam saja, jangan mengganggu pengguna
      setNotifikasi(Array.isArray(res.notifikasi) ? res.notifikasi : []);
      await evaluasiSambutan(Number(res.jumlah_aktif || 0));
    } catch {
      /* jaringan putus: coba lagi pada penyegaran berikutnya */
    }
  }, [guard, evaluasiSambutan]);

  // Mulai/berhenti mengikuti status login (juga saat ganti akun: dialog sambutan dievaluasi ulang)
  useEffect(() => {
    guard.invalidate();
    aksiGuard.invalidate();
    sambutanGuard.invalidate();
    bersihkanTimer();
    sambutanDicek.current = false;
    setTampilSambutan(false);
    setBusy(false);
    if (!isAuthenticated) {
      setNotifikasi([]);
      return;
    }
    refresh();
    return () => {
      guard.invalidate();
      sambutanGuard.invalidate();
      bersihkanTimer();
    };
  }, [isAuthenticated, email, refresh, guard, aksiGuard, sambutanGuard]);

  // Segarkan saat app aktif kembali dan berkala
  useEffect(() => {
    if (!isAuthenticated) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, REFRESH_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [isAuthenticated, refresh]);

  // Layar Kontak WhatsApp memberi tahu bila ada perubahan
  useEffect(() => {
    if (!isAuthenticated) return;
    return subscribeWaKontakChanged(() => {
      refresh();
    });
  }, [isAuthenticated, refresh]);

  const tutupNanti = async () => {
    setTampilSambutan(false);
    try {
      if (kunciNanti.current) await AsyncStorage.setItem(kunciNanti.current, String(Date.now()));
    } catch {
      /* diabaikan */
    }
  };

  const daftarSekarang = () => {
    setTampilSambutan(false);
    bukaLayar();
  };

  const tinjauSungguhan = async (item: WaKontak, aksi: 'setujui' | 'tolak') => {
    setBusy(true);
    const requestId = aksiGuard.begin();
    try {
      const res = await waKontakApi.tinjau(item.id, aksi);
      if (!aksiGuard.isCurrent(requestId)) return;
      if (!res?.status) {
        Alert.alert('Gagal', pesanError(res, 'Gagal memproses nomor'));
        return;
      }
      setNotifikasi((n) => n.filter((x) => x.id !== item.id));
      emitWaKontakChanged(); // layar Kontak WhatsApp (bila terbuka) + penyegaran ringkasan
    } catch (e: any) {
      if (!aksiGuard.isCurrent(requestId)) return;
      Alert.alert('Gagal', e?.message || 'Gagal memproses nomor');
    } finally {
      if (aksiGuard.isCurrent(requestId)) setBusy(false);
    }
  };

  const tolak = (item: WaKontak) => {
    Alert.alert(
      'Tolak nomor ini?',
      `${formatNomor(item.nomor)} tidak akan terhubung ke database Anda. Pastikan Anda memang tidak mengenal nomor ini.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Tolak', style: 'destructive', onPress: () => tinjauSungguhan(item, 'tolak') },
      ]
    );
  };

  if (!isAuthenticated) return null;
  const item = notifikasi[0];
  if (!item && !tampilSambutan) return null;

  // Aplikasi tidak punya SafeAreaProvider di root; pasang provider sendiri (pola yang sama dengan PoAturLinkHandler).
  return (
    <SafeAreaProvider style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {item && (
        <BannerTinjau
          item={item}
          jumlah={notifikasi.length}
          busy={busy}
          onSetujui={() => tinjauSungguhan(item, 'setujui')}
          onTolak={() => tolak(item)}
        />
      )}
      <Modal visible={tampilSambutan} transparent animationType="fade" statusBarTranslucent onRequestClose={tutupNanti}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <View style={styles.dialogIcon}>
              <Ionicons name="logo-whatsapp" size={34} color="#16a34a" />
            </View>
            <Text style={styles.dialogTitle}>Daftarkan nomor WhatsApp Anda</Text>
            <Text style={styles.dialogBody}>
              Dengan mendaftarkan nomor WhatsApp, asisten PlexSeller di WhatsApp akan mengenali Anda sebagai pemilik toko ini dan
              bisa membantu lebih cepat. Cukup kirim satu pesan berisi kode dari nomor Anda; kami tidak mengirim pesan apa pun ke nomor Anda.
            </Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={daftarSekarang}>
              <Text style={styles.primaryText}>Daftarkan sekarang</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={tutupNanti}>
              <Text style={styles.secondaryText}>Nanti</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 10,
    right: 10,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#86efac',
    padding: 12,
    zIndex: 9999,
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  bannerRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, color: '#111827' },
  bannerBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
  bBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, minWidth: 80, alignItems: 'center' },
  bSetuju: { backgroundColor: '#16a34a' },
  bSetujuText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  bTolak: { backgroundColor: '#fee2e2' },
  bTolakText: { color: '#b91c1c', fontWeight: '700', fontSize: 13 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, backgroundColor: '#fff', borderRadius: 16, padding: 20, alignItems: 'center' },
  dialogIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#dcfce7', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  dialogTitle: { fontSize: 18, fontWeight: '700', color: '#111827', textAlign: 'center' },
  dialogBody: { fontSize: 13, lineHeight: 19, color: '#4b5563', textAlign: 'center', marginTop: 8, marginBottom: 16 },
  primaryBtn: { width: '100%', backgroundColor: '#16a34a', paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: { width: '100%', paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  secondaryText: { color: '#6b7280', fontWeight: '600', fontSize: 15 },
});
