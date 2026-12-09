import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import SelfieCameraModal from './SelfieCameraModal';
import QrScanModal from './QrScanModal';
import type { PesananItem } from './AbsensiAturanTab';
import { ENDPOINT, JenisIstirahat, KaryawanSelfie, Posisi, ambilPosisi, getDeviceId } from './absensiSelfieApi';

interface Hasil {
  ok: boolean;
  hasil?: string;
  message: string;
}

/** Pesanan yang menghalangi absen pulang (aturan di tab Aturan). */
interface Tertahan {
  total: number;
  capped: boolean;
  items: PesananItem[];
  jam_batas: string;
  syarat?: string;
}

/** Tab "Absen": pilih siapa yang diabsenkan -> lokasi + tantangan -> selfie -> hasil. */
export default function AbsenSelfieTab({ reloadKey, onDone }: { reloadKey: number; onDone: () => void }) {
  const { begin, isCurrent } = useRequestGuard();
  const cekGuard = useRequestGuard();
  const [tertahan, setTertahan] = useState<Tertahan | null>(null);
  const [mintaIzin, setMintaIzin] = useState(false);
  const [list, setList] = useState<KaryawanSelfie[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<KaryawanSelfie | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<{ token: string; text: string; steps: string[] } | null>(null);
  const [posisi, setPosisi] = useState<Posisi | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrProof, setQrProof] = useState<string | null>(null);
  const [qrVerifying, setQrVerifying] = useState(false);
  const [sending, setSending] = useState(false);
  const [hasil, setHasil] = useState<Hasil | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Absen istirahat: aktif bila diaktifkan di pengaturan (server lama tidak mengirim flag ini -> selalu false, perilaku lama).
  const [istirahatAktif, setIstirahatAktif] = useState(false);
  const [pilih, setPilih] = useState(false); // layar pilihan istirahat / pulang
  const [jenis, setJenis] = useState<JenisIstirahat | null>(null); // jenis scan yang sedang direkam (null = masuk/pulang biasa)

  const load = useCallback(async () => {
    const requestId = begin();
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/karyawan`);
      if (!isCurrent(requestId)) return;
      if (res?.status) {
        setIstirahatAktif(!!res.istirahat_aktif);
        setList(res.data || []);
        setSelected((cur) => (cur ? (res.data || []).find((k: KaryawanSelfie) => k.id === cur.id) || null : null));
      }
    } catch (e) {
      console.error('Gagal memuat karyawan:', e);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? list.filter((k) => k.nama.toLowerCase().includes(q)) : list;
  }, [list, search]);

  const reset = () => {
    setSelected(null);
    setChallenge(null);
    setPosisi(null);
    setHasil(null);
    setError(null);
    setCameraOpen(false);
    setQrOpen(false);
    setQrProof(null);
    setTertahan(null);
    setMintaIzin(false);
    setPilih(false);
    setJenis(null);
    cekGuard.invalidate();
  };

  // jns = null -> absen masuk / pulang seperti biasa; isi untuk absen istirahat keluar / masuk kembali.
  const mulai = async (k: KaryawanSelfie, izin: boolean = false, jns: JenisIstirahat | null = null) => {
    setError(null);
    setHasil(null);
    setTertahan(null);
    setMintaIzin(izin);
    setJenis(jns);
    setPilih(false);
    setBusy(true);
    try {
      // Aturan absen pulang: cek SEBELUM merekam supaya karyawan tahu lebih awal (server tetap menegakkan saat /absen).
      // Tidak berlaku untuk absen istirahat.
      if (!izin && !jns) {
        const requestId = cekGuard.begin();
        const cek = await ApiService.authenticatedRequest(`${ENDPOINT}/cek-pulang?karyawan_id=${k.id}`).catch(() => null);
        if (!cekGuard.isCurrent(requestId)) return;
        if (cek?.status && cek.blocked && cek.pending) {
          setTertahan({ ...cek.pending, syarat: cek.syarat });
          return;
        }
      }
      const [ch, pos] = await Promise.all([ApiService.authenticatedRequest(`${ENDPOINT}/challenge?karyawan_id=${k.id}&mode=foto`), ambilPosisi()]);
      if (!ch?.status) throw new Error(ch?.reason || 'Gagal memulai sesi absen');
      // Server lama (belum mendukung absen foto) mengabaikan mode=foto dan membalas tantangan video.
      if (ch.mode !== 'foto') throw new Error('Server belum mendukung absen foto. Hubungi admin untuk memperbarui server.');
      setChallenge({ token: ch.token, text: ch.text, steps: Array.isArray(ch.steps) && ch.steps.length ? ch.steps : [ch.text] });
      setPosisi(pos);
      setQrProof(null);
      // Bila kantor mewajibkan QR (diatur di web > Absensi > QR Kantor): pindai QR dulu, baru selfie.
      if (ch.qr_wajib) setQrOpen(true);
      else setCameraOpen(true);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  // Tukar kode QR hasil scan dengan bukti singkat dari server, lalu lanjut ke selfie.
  const onQrScanned = async (code: string) => {
    if (!selected) return;
    const karyawanId = selected.id;
    setQrVerifying(true);
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/qr/verify`, {
        method: 'POST',
        body: JSON.stringify({ karyawan_id: karyawanId, code }),
      });
      if (!res?.status || !res.proof) throw new Error(res?.reason || 'QR tidak valid');
      setQrProof(res.proof);
      setQrOpen(false);
      setCameraOpen(true);
    } catch (e: any) {
      // Tutup lalu buka ulang pemindai agar bisa mencoba lagi dengan pesan kesalahan di layar utama.
      setQrOpen(false);
      setError(e.message || String(e));
    } finally {
      setQrVerifying(false);
    }
  };

  const kirim = async (fotoUri: string) => {
    if (!selected || !challenge || !posisi) return;
    setCameraOpen(false);
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('karyawan_id', String(selected.id));
      fd.append('token', challenge.token);
      if (qrProof) fd.append('qr_proof', qrProof);
      if (mintaIzin) fd.append('minta_izin', '1');
      if (jenis) fd.append('jenis', jenis);
      fd.append('latitude', String(posisi.latitude));
      fd.append('longitude', String(posisi.longitude));
      if (posisi.accuracy != null) fd.append('accuracy', String(posisi.accuracy));
      fd.append('location_timestamp', String(posisi.timestamp));
      fd.append('mocked', posisi.mocked ? 'true' : 'false');
      fd.append('platform', Platform.OS);
      fd.append('device_id', await getDeviceId());
      fd.append('modus', 'foto');
      fd.append('foto', { uri: fotoUri, name: 'selfie.jpg', type: 'image/jpeg' } as any);
      const res = await ApiService.uploadFile(`${ENDPOINT}/absen`, fd);
      if (typeof res !== 'object' || res === null) throw new Error('Respons server tidak valid');
      if (res.code === 'PESANAN_BELUM_BERES' && res.pending) {
        // Server menolak karena aturan absen pulang (mis. pesanan baru masuk saat merekam)
        setTertahan({ ...res.pending, syarat: undefined });
        return;
      }
      setHasil({ ok: !!res.status && res.hasil !== 'ditolak', hasil: res.hasil, message: res.message || res.reason || 'Selesai' });
      if (res.status) onDone();
    } catch (e: any) {
      const putus = /network request failed|timed out|network connection was lost/i.test(String(e?.message || e));
      setHasil({
        ok: false,
        message: putus
          ? 'Koneksi terputus saat mengirim foto. Pastikan sinyal stabil (pindah ke area dengan sinyal lebih baik atau gunakan Wi-Fi), lalu coba lagi.'
          : 'Gagal mengirim absen: ' + (e.message || e),
      });
    } finally {
      setSending(false);
      load();
    }
  };

  if (sending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#f59e0b" />
        <Text style={styles.sendingText}>Mengunggah foto, memeriksa lokasi dan mencocokkan wajah...</Text>
      </View>
    );
  }

  if (pilih && selected) {
    const sedang = !!selected.sedang_istirahat;
    const menit = Math.round(selected.menit_istirahat || 0);
    return (
      <ScrollView contentContainerStyle={styles.tertahanWrap}>
        <Ionicons name="cafe" size={64} color="#f59e0b" style={{ alignSelf: 'center' }} />
        <Text style={styles.tertahanTitle}>{selected.nama}</Text>
        <Text style={styles.tertahanText}>
          {sedang
            ? `Sedang istirahat sejak ${String(selected.istirahat_sejak || '').substring(0, 5)}. Absen kembali bekerja saat istirahat selesai.`
            : `Masuk ${selected.jam_masuk ? selected.jam_masuk.substring(0, 5) : '-'}${menit > 0 ? `  •  istirahat hari ini ${menit} menit` : ''}. Pilih yang mau dilakukan.`}
        </Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => mulai(selected, false, sedang ? 'istirahat_masuk' : 'istirahat_keluar')} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>{sedang ? 'Selesai Istirahat (Kembali Bekerja)' : 'Mulai Istirahat'}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.outlineBtn} onPress={() => mulai(selected)} disabled={busy}>
          <Text style={styles.outlineBtnText}>Absen Pulang</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.linkBtn} onPress={reset}>
          <Text style={styles.linkText}>Batal</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  if (tertahan && selected) {
    return (
      <ScrollView contentContainerStyle={styles.tertahanWrap}>
        <Ionicons name="alert-circle" size={64} color="#b45309" style={{ alignSelf: 'center' }} />
        <Text style={styles.tertahanTitle}>Belum bisa absen pulang</Text>
        <Text style={styles.tertahanText}>
          Masih ada {tertahan.capped ? `${tertahan.total}+` : tertahan.total} pesanan yang belum {tertahan.syarat || 'beres'} (batas jam {tertahan.jam_batas}).
          Selesaikan dulu, atau minta izin pulang ke supervisor.
        </Text>
        {tertahan.items.slice(0, 10).map((i) => (
          <View key={i.id_online} style={styles.tertahanItem}>
            <Text style={styles.name}>{i.id_online}</Text>
            <Text style={styles.sub}>{i.toko} • {i.platform} • {i.tanggal_order}</Text>
            <Text style={[styles.sub, { color: '#b45309' }]}>{[i.belum_cetak && 'belum dicetak', i.belum_scanout && 'belum scan out'].filter(Boolean).join(', ')}</Text>
          </View>
        ))}
        {tertahan.total > 10 ? <Text style={styles.sub}>…dan {tertahan.capped ? `${tertahan.total - 10}+` : tertahan.total - 10} pesanan lainnya.</Text> : null}
        <TouchableOpacity style={styles.primaryBtn} onPress={() => selected && mulai(selected)} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Cek Lagi</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.outlineBtn} onPress={() => selected && mulai(selected, true)} disabled={busy}>
          <Text style={styles.outlineBtnText}>Minta Izin Pulang</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.linkBtn} onPress={reset}>
          <Text style={styles.linkText}>Batal</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  if (hasil) {
    const warn = hasil.ok && hasil.hasil === 'review';
    const color = hasil.ok ? (warn ? '#b45309' : '#15803d') : '#b91c1c';
    return (
      <View style={styles.center}>
        <Ionicons name={hasil.ok ? (warn ? 'time' : 'checkmark-circle') : 'close-circle'} size={72} color={color} />
        <Text style={[styles.resultText, { color }]}>{hasil.message}</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={reset}>
          <Text style={styles.primaryBtnText}>Absen Karyawan Lain</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const belumSiap = (k: KaryawanSelfie) => k.jumlah_wajah === 0 || k.sudah_setuju === 0;

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color="#9ca3af" />
        <TextInput style={styles.searchInput} placeholder="Cari nama karyawan..." value={search} onChangeText={setSearch} />
      </View>
      <Text style={styles.hint}>Pilih siapa yang diabsenkan, lalu foto diri sendiri dengan pose acak di lokasi kerja.</Text>
      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color="#f59e0b" />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(k) => String(k.id)}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          ListEmptyComponent={<Text style={styles.empty}>Tidak ada karyawan.</Text>}
          renderItem={({ item }) => {
            const siap = !belumSiap(item);
            return (
              <TouchableOpacity
                style={[styles.row, !siap && { opacity: 0.6 }]}
                disabled={busy}
                onPress={() => {
                  setSelected(item);
                  // Absen istirahat aktif dan sudah masuk (belum pulang): tawarkan istirahat atau pulang; selain itu langsung absen.
                  if (siap && istirahatAktif && item.jam_masuk && !item.jam_keluar) { setError(null); setHasil(null); setPilih(true); }
                  else if (siap) mulai(item);
                  else setError(`Foto wajah ${item.nama} belum didaftarkan / disetujui. Daftarkan dulu di menu Karyawan > Foto Wajah.`);
                }}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{item.nama.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.nama}</Text>
                  <Text style={styles.sub}>
                    {siap ? `Masuk ${item.jam_masuk ? item.jam_masuk.substring(0, 5) : '-'}  •  Keluar ${item.jam_keluar ? item.jam_keluar.substring(0, 5) : '-'}${item.sedang_istirahat ? '  •  Sedang istirahat' : ''}` : 'Wajah belum didaftarkan'}
                  </Text>
                </View>
                {busy && selected?.id === item.id ? <ActivityIndicator color="#f59e0b" /> : <Ionicons name="camera" size={22} color={siap ? '#f59e0b' : '#d1d5db'} />}
              </TouchableOpacity>
            );
          }}
        />
      )}
      <QrScanModal
        visible={qrOpen}
        hint={qrVerifying ? 'Memeriksa QR...' : selected ? `Pindai QR di layar absensi kantor untuk ${selected.nama}` : undefined}
        onScanned={onQrScanned}
        onClose={() => setQrOpen(false)}
      />
      <SelfieCameraModal
        visible={cameraOpen}
        title={selected?.nama}
        instruction={challenge ? (challenge.steps.length > 1 ? `Tatap kamera lalu peragakan pose ini sekaligus: ${challenge.text}` : `Tatap kamera lalu lakukan gerakan ini: ${challenge.text}`) : undefined}
        pose={challenge?.text}
        onPosed={kirim}
        onClose={() => setCameraOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  sendingText: { fontSize: 14, color: '#4b5563', textAlign: 'center' },
  resultText: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  primaryBtn: { backgroundColor: '#f59e0b', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 10, marginTop: 8 },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  outlineBtn: { borderWidth: 1, borderColor: '#f59e0b', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 10, marginTop: 10, alignItems: 'center' },
  outlineBtnText: { color: '#f59e0b', fontWeight: '700', fontSize: 14 },
  linkBtn: { alignItems: 'center', paddingVertical: 14 },
  linkText: { color: '#6b7280', fontWeight: '600' },
  tertahanWrap: { padding: 20, paddingBottom: 40 },
  tertahanTitle: { fontSize: 18, fontWeight: '800', color: '#111827', textAlign: 'center', marginTop: 8 },
  tertahanText: { fontSize: 14, color: '#374151', textAlign: 'center', marginVertical: 12, lineHeight: 20 },
  tertahanItem: { backgroundColor: '#fff', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 6 },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', margin: 12, marginBottom: 4, borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 10, gap: 6 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14 },
  hint: { fontSize: 12, color: '#6b7280', marginHorizontal: 14, marginBottom: 4 },
  errorBox: { backgroundColor: '#fee2e2', marginHorizontal: 12, padding: 10, borderRadius: 8 },
  errorText: { color: '#b91c1c', fontSize: 13 },
  empty: { textAlign: 'center', color: '#9ca3af', marginTop: 30 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#e5e7eb', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#fef3c7', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700', color: '#b45309' },
  name: { fontSize: 14, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
});
