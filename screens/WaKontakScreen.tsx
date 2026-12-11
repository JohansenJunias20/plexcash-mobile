import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useIsFocused, DrawerActions } from '@react-navigation/native';
import { useRequestGuard } from '../hooks/useRequestGuard';
import {
  MAKS_NOMOR_DEFAULT,
  WaKontak,
  WaKontakKode,
  emitWaKontakChanged,
  formatNomor,
  pesanError,
  subscribeWaKontakChanged,
  urlBukaWhatsApp,
  urlHubungiRm,
  waKontakApi,
} from '../services/waKontak';

interface Petunjuk {
  kode: string; // 'PLEX 123456'
  kirimKe: string;
  expiresAt: number; // ms (jam perangkat; dihitung dari berlaku_menit supaya tidak terpengaruh zona waktu server)
}

const POLL_MS = 4000;

const formatSisa = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

const labelStatus = (k: WaKontak): { teks: string; bg: string; fg: string } => {
  if (k.status === 'menunggu') return { teks: 'Menunggu verifikasi', bg: '#fef3c7', fg: '#b45309' };
  if (k.sumber === 'klaim_wa') return { teks: 'Terhubung lewat WA', bg: '#dbeafe', fg: '#1d4ed8' };
  return { teks: 'Aktif', bg: '#dcfce7', fg: '#15803d' };
};

// Layar "Kontak WhatsApp" (paritas menu Kontak WhatsApp di website).
export default function WaKontakScreen() {
  const navigation = useNavigation<any>();
  const isFocused = useIsFocused();
  const loadGuard = useRequestGuard();
  const actionGuard = useRequestGuard();

  const [kontak, setKontak] = useState<WaKontak[]>([]);
  const [maks, setMaks] = useState(MAKS_NOMOR_DEFAULT);
  const [nomorRm, setNomorRm] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [nomorBaru, setNomorBaru] = useState('');
  const [labelBaru, setLabelBaru] = useState('');
  const [busy, setBusy] = useState<string | null>(null); // 'tambah' | `kode:${id}` | `hapus:${id}` | `label:${id}` | `tinjau:${id}`
  const [formError, setFormError] = useState<string | null>(null);

  const [petunjuk, setPetunjuk] = useState<Record<number, Petunjuk>>({});
  const petunjukRef = useRef<Record<number, Petunjuk>>({});
  const [sukses, setSukses] = useState<string[]>([]); // nomor yang baru berhasil terhubung
  const [now, setNow] = useState(Date.now());
  const [appAktif, setAppAktif] = useState(AppState.currentState === 'active');

  const [editId, setEditId] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState('');

  const setPetunjukSemua = useCallback((fn: (p: Record<number, Petunjuk>) => Record<number, Petunjuk>) => {
    petunjukRef.current = fn(petunjukRef.current);
    setPetunjuk(petunjukRef.current);
  }, []);

  const load = useCallback(
    async (mode: 'awal' | 'refresh' | 'diam' = 'awal') => {
      const requestId = loadGuard.begin();
      if (mode === 'awal') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      try {
        const res = await waKontakApi.daftar();
        if (!loadGuard.isCurrent(requestId)) return;
        if (!res?.status || !Array.isArray(res.kontak)) {
          if (mode !== 'diam') setError(pesanError(res, 'Gagal memuat daftar kontak WhatsApp'));
          return;
        }
        setError(null);
        setKontak(res.kontak);
        if (res.maks_nomor) setMaks(res.maks_nomor);
        if (res.nomor_rm) setNomorRm(res.nomor_rm);

        // Nomor yang tadi menunggu lalu kini aktif = verifikasi berhasil
        const berhasil: string[] = [];
        const sisa = { ...petunjukRef.current };
        Object.keys(sisa).forEach((key) => {
          const id = Number(key);
          const item = res.kontak!.find((k) => k.id === id);
          if (!item) {
            delete sisa[id]; // nomor sudah dihapus
          } else if (item.status === 'aktif') {
            berhasil.push(item.nomor);
            delete sisa[id];
          }
        });
        if (Object.keys(sisa).length !== Object.keys(petunjukRef.current).length) {
          setPetunjukSemua(() => sisa);
        }
        if (berhasil.length > 0) {
          setSukses((s) => [...s, ...berhasil]);
          emitWaKontakChanged();
        }
      } catch (e: any) {
        if (!loadGuard.isCurrent(requestId)) return;
        if (mode !== 'diam') setError(e?.message || 'Gagal memuat daftar kontak WhatsApp');
      } finally {
        if (loadGuard.isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [loadGuard, setPetunjukSemua]
  );

  // Muat saat layar dibuka; hentikan/abaikan permintaan saat ditinggalkan
  useEffect(() => {
    load('awal');
    return () => {
      loadGuard.invalidate();
      actionGuard.invalidate();
    };
  }, [load, loadGuard, actionGuard]);

  // Segarkan saat layar kembali fokus (mis. setelah dari WhatsApp)
  const pernahFokus = useRef(false);
  useEffect(() => {
    if (!isFocused) return;
    if (!pernahFokus.current) {
      pernahFokus.current = true; // fokus pertama sudah ditangani pemuatan awal
      return;
    }
    load('diam');
  }, [isFocused, load]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppAktif(s === 'active'));
    return () => sub.remove();
  }, []);

  // Perubahan dari gerbang global (mis. setujui/tolak lewat banner)
  useEffect(() => subscribeWaKontakChanged(() => load('diam')), [load]);

  const adaMenunggu = kontak.some((k) => k.status === 'menunggu');
  const adaPetunjuk = Object.keys(petunjuk).length > 0;

  // Polling tiap 4 detik selama ada nomor menunggu, layar fokus, dan app aktif
  const pollBerjalan = useRef(false);
  useEffect(() => {
    if (!adaMenunggu || !isFocused || !appAktif) return;
    const timer = setInterval(async () => {
      if (pollBerjalan.current) return; // jangan menumpuk bila server lambat (respons yang selalu usang tak akan pernah terpakai)
      pollBerjalan.current = true;
      try {
        await load('diam');
      } finally {
        pollBerjalan.current = false;
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [adaMenunggu, isFocused, appAktif, load]);

  // Detik berjalan untuk hitung mundur
  useEffect(() => {
    if (!adaPetunjuk || !isFocused || !appAktif) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [adaPetunjuk, isFocused, appAktif]);

  const simpanPetunjuk = (id: number, res: WaKontakKode) => {
    if (!res.kode_verifikasi || !res.kirim_ke) return;
    const menit = res.berlaku_menit && res.berlaku_menit > 0 ? res.berlaku_menit : 15;
    setPetunjukSemua((p) => ({
      ...p,
      [id]: { kode: res.kode_verifikasi!, kirimKe: res.kirim_ke!, expiresAt: Date.now() + menit * 60 * 1000 },
    }));
    setNow(Date.now());
  };

  const tambah = async () => {
    if (busy) return;
    const nomor = nomorBaru.trim();
    if (!nomor) {
      setFormError('Isi nomor WhatsApp terlebih dulu.');
      return;
    }
    setFormError(null);
    setBusy('tambah');
    const requestId = actionGuard.begin();
    try {
      const res = await waKontakApi.tambah(nomor, labelBaru.trim());
      if (!actionGuard.isCurrent(requestId)) return;
      if (!res?.status || !res.id) {
        setFormError(pesanError(res, 'Gagal menambah nomor'));
        return;
      }
      simpanPetunjuk(res.id, res);
      setNomorBaru('');
      setLabelBaru('');
      emitWaKontakChanged();
      await load('diam');
    } catch (e: any) {
      if (!actionGuard.isCurrent(requestId)) return;
      setFormError(e?.message || 'Gagal menambah nomor');
    } finally {
      if (actionGuard.isCurrent(requestId)) setBusy(null);
    }
  };

  const mintaKodeBaru = async (k: WaKontak) => {
    if (busy) return;
    setBusy(`kode:${k.id}`);
    const requestId = actionGuard.begin();
    try {
      const res = await waKontakApi.kodeBaru(k.id);
      if (!actionGuard.isCurrent(requestId)) return;
      if (!res?.status) {
        Alert.alert('Gagal', pesanError(res, 'Gagal meminta kode baru'));
        return;
      }
      simpanPetunjuk(k.id, res);
      await load('diam');
    } catch (e: any) {
      if (!actionGuard.isCurrent(requestId)) return;
      Alert.alert('Gagal', e?.message || 'Gagal meminta kode baru');
    } finally {
      if (actionGuard.isCurrent(requestId)) setBusy(null);
    }
  };

  const simpanLabel = async (k: WaKontak) => {
    if (busy) return;
    setBusy(`label:${k.id}`);
    const requestId = actionGuard.begin();
    try {
      const res = await waKontakApi.ubahLabel(k.id, editLabel.trim());
      if (!actionGuard.isCurrent(requestId)) return;
      if (!res?.status) {
        Alert.alert('Gagal', pesanError(res, 'Gagal menyimpan label'));
        return;
      }
      setEditId(null);
      await load('diam');
    } catch (e: any) {
      if (!actionGuard.isCurrent(requestId)) return;
      Alert.alert('Gagal', e?.message || 'Gagal menyimpan label');
    } finally {
      if (actionGuard.isCurrent(requestId)) setBusy(null);
    }
  };

  const hapusSungguhan = async (k: WaKontak) => {
    setBusy(`hapus:${k.id}`);
    const requestId = actionGuard.begin();
    try {
      const res = await waKontakApi.hapus(k.id);
      if (!actionGuard.isCurrent(requestId)) return;
      if (!res?.status) {
        Alert.alert('Gagal', pesanError(res, 'Gagal menghapus nomor'));
        return;
      }
      setPetunjukSemua((p) => {
        const { [k.id]: _buang, ...sisa } = p;
        return sisa;
      });
      emitWaKontakChanged();
      await load('diam');
    } catch (e: any) {
      if (!actionGuard.isCurrent(requestId)) return;
      Alert.alert('Gagal', e?.message || 'Gagal menghapus nomor');
    } finally {
      if (actionGuard.isCurrent(requestId)) setBusy(null);
    }
  };

  const hapus = (k: WaKontak) => {
    if (busy) return;
    Alert.alert(
      'Hapus nomor?',
      `${formatNomor(k.nomor)} tidak akan dikenali lagi oleh asisten WhatsApp PlexSeller sebagai milik database ini.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => hapusSungguhan(k) },
      ]
    );
  };

  const tinjauSungguhan = async (k: WaKontak, aksi: 'setujui' | 'tolak') => {
    setBusy(`tinjau:${k.id}`);
    const requestId = actionGuard.begin();
    try {
      const res = await waKontakApi.tinjau(k.id, aksi);
      if (!actionGuard.isCurrent(requestId)) return;
      if (!res?.status) {
        Alert.alert('Gagal', pesanError(res, 'Gagal memproses nomor'));
        return;
      }
      emitWaKontakChanged();
      await load('diam');
    } catch (e: any) {
      if (!actionGuard.isCurrent(requestId)) return;
      Alert.alert('Gagal', e?.message || 'Gagal memproses nomor');
    } finally {
      if (actionGuard.isCurrent(requestId)) setBusy(null);
    }
  };

  const tinjau = (k: WaKontak, aksi: 'setujui' | 'tolak') => {
    if (busy) return;
    if (aksi === 'setujui') {
      tinjauSungguhan(k, 'setujui');
      return;
    }
    Alert.alert(
      'Tolak nomor ini?',
      `${formatNomor(k.nomor)} tidak akan terhubung ke database Anda. Pastikan Anda memang tidak mengenal nomor ini.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Tolak', style: 'destructive', onPress: () => tinjauSungguhan(k, 'tolak') },
      ]
    );
  };

  const bukaWhatsApp = async (p: Petunjuk) => {
    try {
      await Linking.openURL(urlBukaWhatsApp(p.kirimKe, p.kode));
    } catch {
      Alert.alert('WhatsApp tidak bisa dibuka', `Buka WhatsApp secara manual lalu kirim pesan "${p.kode}" ke ${formatNomor(p.kirimKe)}.`);
    }
  };

  const hubungiRm = async () => {
    try {
      await Linking.openURL(urlHubungiRm(nomorRm));
    } catch {
      Alert.alert('WhatsApp tidak bisa dibuka', 'Silakan hubungi RM kami lewat WhatsApp secara manual.');
    }
  };

  const penuh = kontak.length >= maks;

  const renderPetunjuk = (k: WaKontak) => {
    const p = petunjuk[k.id];
    if (!p) return null;
    const sisaMs = p.expiresAt - now;
    const kedaluwarsa = sisaMs <= 0;
    return (
      <View style={styles.petunjukCard}>
        <Text style={styles.petunjukJudul}>Kirim pesan ini dari nomor {formatNomor(k.nomor)}</Text>
        <Text style={styles.petunjukKode} selectable>
          {p.kode}
        </Text>
        <Text style={styles.petunjukInfo}>
          Kirim ke WhatsApp PlexSeller {formatNomor(p.kirimKe)}. Kami tidak mengirim pesan apa pun ke nomor Anda.
        </Text>
        {kedaluwarsa ? (
          <Text style={styles.kedaluwarsaText}>Kode sudah kedaluwarsa. Minta kode baru.</Text>
        ) : (
          <Text style={styles.sisaText}>Berlaku {formatSisa(sisaMs)} lagi</Text>
        )}
        <View style={styles.rowBtns}>
          {!kedaluwarsa && (
            <TouchableOpacity style={[styles.btn, styles.btnWa]} onPress={() => bukaWhatsApp(p)}>
              <Ionicons name="logo-whatsapp" size={16} color="#fff" />
              <Text style={styles.btnText}>Buka WhatsApp</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.btn, styles.btnLight]}
            onPress={() => mintaKodeBaru(k)}
            disabled={!!busy}
          >
            {busy === `kode:${k.id}` ? (
              <ActivityIndicator size="small" color="#b45309" />
            ) : (
              <Text style={styles.btnLightText}>Minta kode baru</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderItem = (k: WaKontak) => {
    const st = labelStatus(k);
    const meninjau = !!k.perlu_ditinjau;
    const sedangEdit = editId === k.id;
    return (
      <View key={k.id} style={styles.item}>
        <View style={styles.itemTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemNomor}>{formatNomor(k.nomor)}</Text>
            {sedangEdit ? (
              <View style={styles.editRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={editLabel}
                  onChangeText={setEditLabel}
                  placeholder="Label (mis. Admin gudang)"
                  placeholderTextColor="#9ca3af"
                  maxLength={60}
                  autoFocus
                />
                <TouchableOpacity style={styles.iconBtn} onPress={() => simpanLabel(k)} disabled={!!busy}>
                  {busy === `label:${k.id}` ? (
                    <ActivityIndicator size="small" color="#15803d" />
                  ) : (
                    <Ionicons name="checkmark" size={22} color="#15803d" />
                  )}
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={() => setEditId(null)}>
                  <Ionicons name="close" size={22} color="#6b7280" />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.labelRow}
                onPress={() => {
                  setEditId(k.id);
                  setEditLabel(k.label || '');
                }}
              >
                <Text style={k.label ? styles.itemLabel : styles.itemLabelKosong} numberOfLines={1}>
                  {k.label || 'Tambah label'}
                </Text>
                <Ionicons name="pencil" size={13} color="#9ca3af" style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            )}
          </View>
          <View style={[styles.chip, { backgroundColor: st.bg }]}>
            <Text style={[styles.chipText, { color: st.fg }]}>{st.teks}</Text>
          </View>
          <TouchableOpacity style={styles.iconBtn} onPress={() => hapus(k)} disabled={!!busy}>
            {busy === `hapus:${k.id}` ? (
              <ActivityIndicator size="small" color="#dc2626" />
            ) : (
              <Ionicons name="trash-outline" size={20} color="#dc2626" />
            )}
          </TouchableOpacity>
        </View>

        {meninjau && (
          <View style={styles.tinjauBox}>
            <Text style={styles.tinjauText}>Nomor ini terhubung ke database Anda lewat WhatsApp. Apakah Anda mengenalnya?</Text>
            <View style={styles.rowBtns}>
              <TouchableOpacity style={[styles.btn, styles.btnOk]} onPress={() => tinjau(k, 'setujui')} disabled={!!busy}>
                {busy === `tinjau:${k.id}` ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnText}>Setujui</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnTolak]} onPress={() => tinjau(k, 'tolak')} disabled={!!busy}>
                <Text style={styles.btnTolakText}>Tolak</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {k.status === 'menunggu' && (
          petunjuk[k.id] ? (
            renderPetunjuk(k)
          ) : (
            <View style={styles.menungguBox}>
              <Text style={styles.petunjukInfo}>
                Nomor ini belum diverifikasi. Minta kode baru lalu kirim dari nomor tersebut ke WhatsApp PlexSeller.
              </Text>
              <TouchableOpacity
                style={[styles.btn, styles.btnWa, { alignSelf: 'flex-start' }]}
                onPress={() => mintaKodeBaru(k)}
                disabled={!!busy}
              >
                {busy === `kode:${k.id}` ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnText}>Minta kode</Text>}
              </TouchableOpacity>
            </View>
          )
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Kontak WhatsApp</Text>
        <View style={styles.headerRight} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#f59e0b" />
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load('refresh')} tintColor="#f59e0b" />}
          >
            <View style={styles.intro}>
              <Ionicons name="logo-whatsapp" size={22} color="#16a34a" />
              <Text style={styles.introText}>
                Daftarkan nomor WhatsApp Anda agar asisten WhatsApp PlexSeller mengenali nomor itu sebagai milik toko Anda.
                Caranya: tambahkan nomor di bawah, lalu kirim pesan berisi kode dari nomor itu ke WhatsApp PlexSeller.
                Kami tidak mengirim pesan apa pun ke nomor Anda.
              </Text>
            </View>

            {sukses.map((nomor, i) => (
              <View key={`${nomor}-${i}`} style={styles.suksesCard}>
                <View style={styles.suksesTop}>
                  <Ionicons name="checkmark-circle" size={22} color="#15803d" />
                  <Text style={styles.suksesText}>Berhasil! {formatNomor(nomor)} sudah terhubung ke database Anda.</Text>
                  <TouchableOpacity onPress={() => setSukses((s) => s.filter((_, j) => j !== i))}>
                    <Ionicons name="close" size={20} color="#6b7280" />
                  </TouchableOpacity>
                </View>
                <TouchableOpacity style={[styles.btn, styles.btnWa, { alignSelf: 'flex-start' }]} onPress={hubungiRm}>
                  <Ionicons name="logo-whatsapp" size={16} color="#fff" />
                  <Text style={styles.btnText}>Hubungi RM kami</Text>
                </TouchableOpacity>
              </View>
            ))}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="cloud-offline-outline" size={32} color="#cbd5e1" />
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity style={[styles.btn, styles.btnWa]} onPress={() => load('awal')}>
                  <Text style={styles.btnText}>Coba Lagi</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionTitle}>Nomor terdaftar</Text>
                  <Text style={styles.counter}>
                    {kontak.length} dari {maks}
                  </Text>
                </View>

                {kontak.length === 0 ? (
                  <View style={styles.kosong}>
                    <Text style={styles.kosongText}>Belum ada nomor. Tambahkan nomor WhatsApp pertama Anda di bawah.</Text>
                  </View>
                ) : (
                  kontak.map(renderItem)
                )}

                <View style={styles.formCard}>
                  <Text style={styles.sectionTitle}>Tambah nomor</Text>
                  {penuh ? (
                    <Text style={styles.petunjukInfo}>Batas {maks} nomor sudah tercapai. Hapus salah satu nomor untuk menambah yang baru.</Text>
                  ) : (
                    <>
                      <TextInput
                        style={styles.input}
                        value={nomorBaru}
                        onChangeText={setNomorBaru}
                        placeholder="Nomor WhatsApp, mis. 0812 3456 7890"
                        placeholderTextColor="#9ca3af"
                        keyboardType="phone-pad"
                        maxLength={20}
                      />
                      <TextInput
                        style={[styles.input, { marginTop: 8 }]}
                        value={labelBaru}
                        onChangeText={setLabelBaru}
                        placeholder="Label (opsional), mis. Admin gudang"
                        placeholderTextColor="#9ca3af"
                        maxLength={60}
                      />
                      {!!formError && <Text style={styles.formError}>{formError}</Text>}
                      <TouchableOpacity
                        style={[styles.btn, styles.btnWa, { marginTop: 12, alignSelf: 'flex-start' }, !!busy && { opacity: 0.6 }]}
                        onPress={tambah}
                        disabled={!!busy}
                      >
                        {busy === 'tambah' ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <>
                            <Ionicons name="add" size={18} color="#fff" />
                            <Text style={styles.btnText}>Tambah & minta kode</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  hamburgerButton: { padding: 5 },
  topHeaderTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  headerRight: { width: 38 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 40 },
  intro: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  introText: { flex: 1, fontSize: 13, lineHeight: 19, color: '#166534' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 6 },
  counter: { fontSize: 13, color: '#6b7280', fontWeight: '600', marginBottom: 6 },
  kosong: { backgroundColor: 'white', borderRadius: 10, padding: 16, marginBottom: 14 },
  kosongText: { color: '#6b7280', fontSize: 13 },
  item: { backgroundColor: 'white', borderRadius: 10, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemNomor: { fontSize: 16, fontWeight: '700', color: '#111827' },
  labelRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2, paddingVertical: 2 },
  itemLabel: { fontSize: 13, color: '#4b5563', flexShrink: 1 },
  itemLabelKosong: { fontSize: 13, color: '#9ca3af', fontStyle: 'italic' },
  editRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  chip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, maxWidth: 120 },
  chipText: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
  iconBtn: { padding: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    fontSize: 14,
    color: '#111827',
    backgroundColor: 'white',
  },
  formCard: { backgroundColor: 'white', borderRadius: 10, padding: 14, marginTop: 6, borderWidth: 1, borderColor: '#e5e7eb' },
  formError: { color: '#dc2626', fontSize: 13, marginTop: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  btnWa: { backgroundColor: '#16a34a' },
  btnOk: { backgroundColor: '#16a34a' },
  btnTolak: { backgroundColor: '#fee2e2' },
  btnTolakText: { color: '#b91c1c', fontWeight: '700', fontSize: 13 },
  btnLight: { backgroundColor: '#fef3c7' },
  btnLightText: { color: '#b45309', fontWeight: '700', fontSize: 13 },
  btnText: { color: 'white', fontWeight: '700', fontSize: 13 },
  rowBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  petunjukCard: { marginTop: 12, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 10, padding: 12 },
  petunjukJudul: { fontSize: 13, fontWeight: '600', color: '#92400e' },
  petunjukKode: { fontSize: 30, fontWeight: '800', color: '#111827', textAlign: 'center', letterSpacing: 2, marginVertical: 10 },
  petunjukInfo: { fontSize: 12, color: '#6b7280', lineHeight: 17 },
  sisaText: { fontSize: 13, color: '#b45309', fontWeight: '700', marginTop: 8 },
  kedaluwarsaText: { fontSize: 13, color: '#dc2626', fontWeight: '700', marginTop: 8 },
  menungguBox: { marginTop: 10, gap: 8 },
  tinjauBox: { marginTop: 10, backgroundColor: '#eff6ff', borderRadius: 8, padding: 10 },
  tinjauText: { fontSize: 13, color: '#1e40af' },
  suksesCard: { backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#86efac', borderRadius: 10, padding: 12, marginBottom: 14, gap: 10 },
  suksesTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  suksesText: { flex: 1, fontSize: 14, fontWeight: '600', color: '#166534' },
  errorBox: { alignItems: 'center', gap: 10, padding: 24, backgroundColor: 'white', borderRadius: 10 },
  errorText: { fontSize: 13, color: '#6b7280', textAlign: 'center' },
});
