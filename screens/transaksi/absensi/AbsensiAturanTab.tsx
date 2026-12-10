import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { ENDPOINT } from './absensiSelfieApi';

interface Aturan {
  enabled: boolean;
  jam_batas: string;
  wajib_cetak: boolean;
  wajib_scanout: boolean;
  status: string[];
  platform: string[];
  toko: string[];
  maks_hari: number | null;
}
type ModeAbsen = 'mudah' | 'sulit';
interface AturanIstirahat { enabled: boolean; potong_jam_kerja: boolean; maks_menit: number | null }
interface Toko { shop_id: string; platform: string; name: string }
export interface PesananItem {
  id_online: string;
  platform: string;
  toko: string;
  tanggal_order: string;
  status: string;
  belum_cetak: boolean;
  belum_scanout: boolean;
}
interface Tertunda { total: number; capped: boolean; items: PesananItem[]; jam_batas: string; aktif: boolean }

/**
 * Tab "Aturan": absen pulang tidak bisa dilakukan selama masih ada pesanan yang belum dicetak resi / belum scan out.
 * Pengaturan tersimpan per toko (sama dengan website > Karyawan > Jadwal & Gaji > Aturan Pulang; di mobile: Karyawan > edit karyawan > tab Aturan Pulang). Bawaan: nonaktif.
 */
export default function AbsensiAturanTab() {
  const { begin, isCurrent } = useRequestGuard();
  const previewGuard = useRequestGuard();
  const [aturan, setAturan] = useState<Aturan | null>(null);
  const [toko, setToko] = useState<Toko[]>([]);
  const [statusOpsi, setStatusOpsi] = useState<string[]>([]);
  const [platformOpsi, setPlatformOpsi] = useState<string[]>([]);
  const [maksHari, setMaksHari] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tertunda, setTertunda] = useState<Tertunda | null>(null);
  const [memeriksa, setMemeriksa] = useState(false);
  // Absen istirahat (server baru). null = server lama belum mendukung -> kartunya disembunyikan.
  const [istirahat, setIstirahat] = useState<AturanIstirahat | null>(null);
  const [maksMenit, setMaksMenit] = useState('');
  const [savingIstirahat, setSavingIstirahat] = useState(false);
  // Mode absensi (aturan global). null = server lama belum mendukung -> kartunya disembunyikan.
  const [modeAbsen, setModeAbsen] = useState<ModeAbsen | null>(null);
  const [savingMode, setSavingMode] = useState(false);

  const load = useCallback(async () => {
    const requestId = begin();
    try {
      const [res, ri, rm] = await Promise.all([
        ApiService.authenticatedRequest(`${ENDPOINT}/aturan`),
        ApiService.authenticatedRequest(`${ENDPOINT}/istirahat`).catch(() => null),
        ApiService.authenticatedRequest(`${ENDPOINT}/mode`).catch(() => null),
      ]);
      if (!isCurrent(requestId)) return;
      if (rm?.status && (rm.mode === 'mudah' || rm.mode === 'sulit')) setModeAbsen(rm.mode);
      if (ri?.status && ri.aturan) {
        setIstirahat(ri.aturan);
        setMaksMenit(ri.aturan.maks_menit != null ? String(ri.aturan.maks_menit) : '');
      }
      if (res?.status) {
        setAturan(res.aturan);
        setMaksHari(res.aturan.maks_hari != null ? String(res.aturan.maks_hari) : '');
        setToko(res.toko || []);
        setStatusOpsi(res.status_opsi || []);
        setPlatformOpsi(res.platform_opsi || []);
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal memuat aturan');
      }
    } catch (e: any) {
      console.error('Gagal memuat aturan:', e);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !aturan) return <ActivityIndicator style={{ marginTop: 30 }} color="#f59e0b" />;

  const set = (patch: Partial<Aturan>) => setAturan({ ...aturan, ...patch });
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const simpan = async () => {
    setSaving(true);
    try {
      const body = { ...aturan, maks_hari: maksHari.trim() === '' ? null : Number(maksHari) };
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/aturan`, { method: 'PUT', body: JSON.stringify(body) });
      if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menyimpan');
      else {
        setAturan(res.aturan);
        Alert.alert('Tersimpan', 'Aturan absen pulang disimpan.');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const simpanMode = async () => {
    if (!modeAbsen) return;
    setSavingMode(true);
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/mode`, { method: 'PUT', body: JSON.stringify({ mode: modeAbsen }) });
      if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menyimpan');
      else {
        setModeAbsen(res.mode);
        Alert.alert('Tersimpan', `Mode absensi: ${res.mode === 'mudah' ? 'Tidak ketat (1 gerakan)' : 'Ketat (2 gerakan)'}.`);
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal menyimpan');
    } finally {
      setSavingMode(false);
    }
  };

  const simpanIstirahat = async () => {
    if (!istirahat) return;
    setSavingIstirahat(true);
    try {
      const body = { ...istirahat, maks_menit: maksMenit.trim() === '' ? null : Number(maksMenit) };
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/istirahat`, { method: 'PUT', body: JSON.stringify(body) });
      if (!res?.status) Alert.alert('Gagal', res?.reason || 'Gagal menyimpan');
      else {
        setIstirahat(res.aturan);
        Alert.alert('Tersimpan', 'Pengaturan absen istirahat disimpan.');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal menyimpan');
    } finally {
      setSavingIstirahat(false);
    }
  };

  const lihat = async () => {
    const requestId = previewGuard.begin();
    setMemeriksa(true);
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/pesanan-tertunda`);
      if (!previewGuard.isCurrent(requestId)) return;
      if (res?.status) setTertunda(res);
      else Alert.alert('Gagal', res?.reason || 'Gagal memeriksa pesanan');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Gagal memeriksa pesanan');
    } finally {
      if (previewGuard.isCurrent(requestId)) setMemeriksa(false);
    }
  };

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <View style={styles.info}>
        <Text style={styles.infoText}>
          Bila aktif, karyawan tidak bisa absen pulang selama masih ada pesanan yang belum beres. Karyawan bisa meminta izin pulang yang masuk
          antrean Review untuk disetujui supervisor. Aturan hanya membaca data pesanan.
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.label}>{aturan.enabled ? 'Aturan AKTIF' : 'Aturan nonaktif'}</Text>
          <Switch value={aturan.enabled} onValueChange={(v) => set({ enabled: v })} trackColor={{ true: '#f59e0b' }} />
        </View>

        <Text style={styles.sub}>Jam batas (HH:mm)</Text>
        <TextInput style={styles.input} value={aturan.jam_batas} onChangeText={(v) => set({ jam_batas: v })} placeholder="15:50" keyboardType="numbers-and-punctuation" maxLength={5} />
        <Text style={styles.help}>Pesanan yang masuk sebelum jam ini (hari ini dan hari-hari sebelumnya) harus sudah beres. Pesanan setelah jam ini tidak menghalangi.</Text>

        <Text style={styles.sub}>Pesanan dianggap belum beres bila</Text>
        <View style={styles.row}>
          <Text style={styles.flex}>Resi belum dicetak</Text>
          <Switch value={aturan.wajib_cetak} onValueChange={(v) => set({ wajib_cetak: v })} trackColor={{ true: '#f59e0b' }} />
        </View>
        <View style={styles.row}>
          <Text style={styles.flex}>Belum di-scan out (aktifkan hanya bila toko memakai scan out)</Text>
          <Switch value={aturan.wajib_scanout} onValueChange={(v) => set({ wajib_scanout: v })} trackColor={{ true: '#f59e0b' }} />
        </View>

        <Text style={styles.sub}>Status pesanan yang dihitung</Text>
        <View style={styles.chips}>
          {statusOpsi.map((s) => (
            <Chip key={s} label={s} active={aturan.status.includes(s)} onPress={() => set({ status: toggle(aturan.status, s) })} />
          ))}
        </View>

        <Text style={styles.sub}>Platform (kosong = semua)</Text>
        <View style={styles.chips}>
          {platformOpsi.map((p) => (
            <Chip key={p} label={p} active={aturan.platform.includes(p)} onPress={() => set({ platform: toggle(aturan.platform, p) })} />
          ))}
        </View>

        <Text style={styles.sub}>Toko (kosong = semua toko)</Text>
        <View style={styles.chips}>
          {toko.map((t) => (
            <Chip key={t.shop_id} label={t.name} active={aturan.toko.includes(t.shop_id)} onPress={() => set({ toko: toggle(aturan.toko, t.shop_id) })} />
          ))}
          {toko.length === 0 ? <Text style={styles.help}>Belum ada toko marketplace aktif.</Text> : null}
        </View>

        <Text style={styles.sub}>Hanya pesanan maksimal berumur (hari)</Text>
        <TextInput style={styles.input} value={maksHari} onChangeText={(v) => setMaksHari(v.replace(/[^0-9]/g, ''))} placeholder="kosong = semua" keyboardType="number-pad" />
        <Text style={styles.help}>Bawaan 3: hanya pesanan 3 hari ke belakang sampai saat absen yang dihitung, sehingga tumpukan lama tidak menghalangi absen pulang selamanya. Kosongkan untuk menghitung SEMUA umur pesanan.</Text>

        <TouchableOpacity style={[styles.btn, saving && { opacity: 0.6 }]} onPress={simpan} disabled={saving}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Simpan Aturan</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btnOutline, memeriksa && { opacity: 0.6 }]} onPress={lihat} disabled={memeriksa}>
          {memeriksa ? <ActivityIndicator color="#f59e0b" /> : <Text style={styles.btnOutlineText}>Lihat pesanan yang menghalangi sekarang</Text>}
        </TouchableOpacity>
      </View>

      {modeAbsen ? (
        <View style={styles.card}>
          <Text style={styles.label}>Mode absensi wajah</Text>
          <Text style={styles.help}>
            Berlaku untuk semua karyawan. Di kedua mode daftar wajah tetap 3 foto (lurus, menengok kiri, menengok kanan), dan lokasi kerja, deteksi lokasi palsu (fake GPS), QR kantor (bila diwajibkan), serta pencocokan wajah selalu dicek. Yang berbeda: jumlah gerakan saat absen dan ketatnya pemeriksaan foto saat daftar wajah.
          </Text>
          <View style={[styles.chips, { marginTop: 10 }]}>
            <Chip label="Tidak ketat (1 gerakan)" active={modeAbsen === 'mudah'} onPress={() => setModeAbsen('mudah')} />
            <Chip label="Ketat (2 gerakan)" active={modeAbsen === 'sulit'} onPress={() => setModeAbsen('sulit')} />
          </View>
          <Text style={styles.help}>
            {modeAbsen === 'mudah'
              ? 'Tidak ketat: absen cukup selfie dengan satu gerakan kepala/wajah (mis. menoleh atau tersenyum). Saat daftar wajah, foto yang kurang bagus dibuang selama masih ada 3 foto layak. Lebih cepat, tetapi lebih mudah dikelabui foto.'
              : 'Ketat (bawaan): absen selfie dengan dua gerakan sekaligus, satu gerakan kepala/wajah dan satu gestur tangan (mis. dua jari). Saat daftar wajah, semua foto wajib jelas (tidak gelap/buram) dan harus ada foto lurus serta menengok. Lebih aman terhadap foto cetak/layar.'}
          </Text>
          <TouchableOpacity style={[styles.btn, savingMode && { opacity: 0.6 }]} onPress={simpanMode} disabled={savingMode}>
            {savingMode ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Simpan Mode Absensi</Text>}
          </TouchableOpacity>
        </View>
      ) : null}

      {istirahat ? (
        <View style={styles.card}>
          <Text style={styles.label}>Absen istirahat</Text>
          <Text style={styles.help}>
            Bila aktif, di tab Absen muncul pilihan Mulai Istirahat dan Selesai Istirahat (dengan selfie wajah) setelah karyawan absen masuk. Jam masuk dan jam pulang tidak berubah oleh istirahat. Bawaan nonaktif.
          </Text>
          <View style={styles.row}>
            <Text style={styles.flex}>{istirahat.enabled ? 'Absen istirahat AKTIF' : 'Absen istirahat nonaktif'}</Text>
            <Switch value={istirahat.enabled} onValueChange={(v) => setIstirahat({ ...istirahat, enabled: v })} trackColor={{ true: '#f59e0b' }} />
          </View>
          <View style={styles.row}>
            <Text style={styles.flex}>Lama istirahat dipotong dari jam kerja (memengaruhi total jam kerja, aturan minimum jam kerja, dan gaji)</Text>
            <Switch value={istirahat.potong_jam_kerja} onValueChange={(v) => setIstirahat({ ...istirahat, potong_jam_kerja: v })} trackColor={{ true: '#f59e0b' }} />
          </View>
          <Text style={styles.sub}>Batas lama istirahat (menit)</Text>
          <TextInput style={styles.input} value={maksMenit} onChangeText={(v) => setMaksMenit(v.replace(/[^0-9]/g, ''))} placeholder="kosong = tanpa batas" keyboardType="number-pad" />
          <Text style={styles.help}>Opsional. Bila istirahat lebih lama dari ini, absen kembali bekerja masuk antrean Review supervisor (tidak ditolak). Istirahat yang tidak ditutup saat pulang tidak dipotong dari jam kerja.</Text>
          <TouchableOpacity style={[styles.btn, savingIstirahat && { opacity: 0.6 }]} onPress={simpanIstirahat} disabled={savingIstirahat}>
            {savingIstirahat ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Simpan Pengaturan Istirahat</Text>}
          </TouchableOpacity>
        </View>
      ) : null}

      {tertunda ? (
        <View style={styles.card}>
          <Text style={styles.label}>
            {tertunda.total === 0
              ? 'Tidak ada pesanan yang menghalangi saat ini.'
              : `${tertunda.capped ? tertunda.total + '+' : tertunda.total} pesanan menghalangi (jam batas ${tertunda.jam_batas})`}
          </Text>
          {!tertunda.aktif ? <Text style={styles.warn}>Aturan masih nonaktif; ini hanya pratinjau.</Text> : null}
          {tertunda.items.map((i) => (
            <View key={i.id_online} style={styles.item}>
              <Text style={styles.itemTitle}>{i.id_online}</Text>
              <Text style={styles.itemSub}>
                {i.toko} • {i.platform} • {i.tanggal_order} • {[i.belum_cetak && 'belum cetak', i.belum_scanout && 'belum scan out'].filter(Boolean).join(', ')}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  info: { backgroundColor: '#dbeafe', padding: 10, borderRadius: 8, marginBottom: 10 },
  infoText: { fontSize: 12, color: '#1e40af' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, gap: 8 },
  flex: { flex: 1, fontSize: 13, color: '#374151' },
  label: { fontSize: 14, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 12, fontWeight: '700', color: '#4b5563', marginTop: 14, marginBottom: 6 },
  help: { fontSize: 11, color: '#6b7280', marginTop: 4 },
  warn: { fontSize: 12, color: '#b45309', marginTop: 6 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, fontSize: 14, backgroundColor: '#f9fafb' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: '#f3f4f6', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  chipActive: { backgroundColor: '#f59e0b' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  chipTextActive: { color: '#fff' },
  btn: { backgroundColor: '#f59e0b', paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 18 },
  btnText: { color: '#fff', fontWeight: '700' },
  btnOutline: { borderWidth: 1, borderColor: '#f59e0b', paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 10 },
  btnOutlineText: { color: '#f59e0b', fontWeight: '700' },
  item: { borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingVertical: 8, marginTop: 6 },
  itemTitle: { fontSize: 13, fontWeight: '700', color: '#111827' },
  itemSub: { fontSize: 11, color: '#6b7280', marginTop: 2 },
});
