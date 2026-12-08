import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Alert, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useScreenInsets } from '../../../hooks/useScreenInsets';

interface Props {
  visible: boolean;
  list: { id: number; nama: string }[];
  onClose: () => void;
}

const HARI = ['senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu', 'minggu'];
const SINGKAT: Record<string, string> = { senin: 'Sen', selasa: 'Sel', rabu: 'Rab', kamis: 'Kam', jumat: 'Jum', sabtu: 'Sab', minggu: 'Min' };
const HARI_BAWAAN: Record<string, string[]> = { jam: HARI, kerja: HARI.slice(0, 5), libur: [] };
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

type Aksi = 'tetap' | 'atur' | 'hapus';
const ATURAN = [
  { key: 'max_checkin_time', label: 'Maksimal waktu check-in', jam: true },
  { key: 'min_checkout_time', label: 'Minimal waktu check-out', jam: true },
  { key: 'minimum_hours', label: 'Minimum jam kerja', jam: false },
];

const awal = () => ({
  mode: 'jam',
  hari: HARI,
  masuk: '',
  keluar: '',
  absen: 'tetap',
  gaji_harian: '',
  gaji_bulanan: '',
  penalty_per_minute: '',
  max_penalty_amount: '',
  max_penalty_minutes: '',
  aksi: {} as Record<string, Aksi>,
  nilai: {} as Record<string, string>,
});

type Form = ReturnType<typeof awal>;
type KolomAngka = 'gaji_harian' | 'gaji_bulanan' | 'penalty_per_minute' | 'max_penalty_amount' | 'max_penalty_minutes';

const rupiah = (v: string) => (Number(v) === 0 ? 'dikosongkan' : 'Rp ' + Number(v).toLocaleString('id-ID'));

function Pilihan({ nilai, opsi, onPilih }: { nilai: string; opsi: [string, string][]; onPilih: (v: string) => void }) {
  return (
    <View style={styles.chipRow}>
      {opsi.map(([v, label]) => (
        <TouchableOpacity key={v} style={[styles.chip, nilai === v && styles.chipOn]} onPress={() => onPilih(v)}>
          <Text style={[styles.chipText, nilai === v && styles.chipTextOn]}>{label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/**
 * Ubah banyak karyawan sekaligus (paritas dengan "Edit Massal" di website > Karyawan).
 * Kolom yang kosong tidak diubah.
 */
export default function KaryawanEditMassalModal({ visible, list, onClose }: Props) {
  const insets = useScreenInsets();
  const [langkah, setLangkah] = useState<'pilih' | 'ubah'>('pilih');
  const [cari, setCari] = useState('');
  const [ids, setIds] = useState<number[]>([]);
  const [f, setF] = useState<Form>(awal);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setLangkah('pilih');
    setCari('');
    setIds([]);
    setF(awal());
  }, [visible]);

  const set = (patch: Partial<Form>) => setF((lama) => ({ ...lama, ...patch }));
  const tampil = list.filter((k) => k.nama?.toLowerCase().includes(cari.trim().toLowerCase()));
  const semuaDipilih = tampil.length > 0 && tampil.every((k) => ids.includes(k.id));

  const pilihSemua = () =>
    setIds((s) => (semuaDipilih ? s.filter((id) => !tampil.some((k) => k.id === id)) : Array.from(new Set([...s, ...tampil.map((k) => k.id)]))));

  const simpan = async () => {
    const salahJam = f.mode !== 'libur' && [f.masuk, f.keluar].some((v) => v && !TIME_RE.test(v));
    if (salahJam) return Alert.alert('Validasi', 'Jam harus berformat HH:mm, contoh 08:00');

    const ringkasan: string[] = [];
    const namaHari = f.hari.map((h) => SINGKAT[h]).join(', ');
    if (f.mode === 'libur' && f.hari.length) ringkasan.push(`Libur: ${namaHari}`);
    if (f.mode === 'kerja') ringkasan.push(`Hari kerja ${namaHari}: ${f.masuk || '?'} - ${f.keluar || '?'}`);
    if (f.mode === 'jam' && f.masuk) ringkasan.push(`Jam masuk ${f.masuk} (${namaHari})`);
    if (f.mode === 'jam' && f.keluar) ringkasan.push(`Jam keluar ${f.keluar} (${namaHari})`);
    if (f.absen !== 'tetap') ringkasan.push(f.absen === 'bebas' ? 'Bebas jadwal (tidak wajib absen)' : 'Wajib absen');
    if (f.gaji_harian) ringkasan.push(`Gaji harian ${rupiah(f.gaji_harian)}`);
    if (f.gaji_bulanan) ringkasan.push(`Gaji bulanan ${rupiah(f.gaji_bulanan)}`);
    if (f.penalty_per_minute) ringkasan.push(`Denda per menit Rp ${Number(f.penalty_per_minute).toLocaleString('id-ID')}`);
    if (f.max_penalty_amount) ringkasan.push(`Maksimal denda ${Number(f.max_penalty_amount) === 0 ? 'tanpa batas' : rupiah(f.max_penalty_amount)}`);
    if (f.max_penalty_minutes) ringkasan.push(`Maksimal menit denda ${Number(f.max_penalty_minutes) === 0 ? 'tanpa batas' : f.max_penalty_minutes}`);

    const kehadiran: Record<string, string | null> = {};
    for (const a of ATURAN) {
      if (f.aksi[a.key] === 'hapus') {
        kehadiran[a.key] = null;
        ringkasan.push(`Hapus aturan "${a.label}"`);
      }
      if (f.aksi[a.key] === 'atur') {
        const v = f.nilai[a.key] || '';
        if (a.jam ? !TIME_RE.test(v) : !(Number(v) > 0)) {
          return Alert.alert('Validasi', `Isi "${a.label}" ${a.jam ? 'dengan format HH:mm' : 'dengan angka lebih dari 0'}`);
        }
        kehadiran[a.key] = v;
        ringkasan.push(`${a.label}: ${v}`);
      }
    }
    if (ringkasan.length === 0) return Alert.alert('Validasi', 'Belum ada yang diubah. Isi minimal satu kolom.');

    const kirim = async () => {
      try {
        setSaving(true);
        const res = await ApiService.authenticatedRequest('/api/karyawan/bulk-edit', {
          method: 'PUT',
          body: JSON.stringify({
            karyawan_ids: ids,
            jadwal: {
              mode: f.mode,
              hari: f.hari,
              masuk: f.masuk,
              keluar: f.keluar,
              is_exempt: f.absen === 'tetap' ? undefined : f.absen === 'bebas',
            },
            gaji: { gaji_harian: f.gaji_harian, gaji_bulanan: f.gaji_bulanan },
            denda: {
              penalty_per_minute: f.penalty_per_minute,
              max_penalty_amount: f.max_penalty_amount,
              max_penalty_minutes: f.max_penalty_minutes,
            },
            kehadiran,
          }),
        });
        if (!res?.status) return Alert.alert('Gagal', res?.reason || 'Gagal menyimpan');
        const d = res.data;
        const dilewati = d.dilewati.map((x: any) => `${x.nama} - ${x.bagian}: ${x.alasan}`).join('\n');
        Alert.alert(
          'Selesai',
          `${d.total} karyawan diproses. Berubah: jam kerja ${d.diubah.jadwal}, gaji ${d.diubah.gaji}, denda ${d.diubah.denda}, aturan kehadiran ${d.diubah.kehadiran}.` +
            (dilewati ? `\n\nDilewati:\n${dilewati}` : '')
        );
        onClose();
      } catch (e: any) {
        Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
      } finally {
        setSaving(false);
      }
    };

    Alert.alert(`Ubah ${ids.length} karyawan?`, ringkasan.join('\n'), [
      { text: 'Batal', style: 'cancel' },
      { text: 'Ubah', onPress: kirim },
    ]);
  };

  const angka = (key: KolomAngka, label: string) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} value={f[key]} onChangeText={(v) => set({ [key]: v.replace(/[^0-9]/g, '') })} placeholder="Tidak diubah" placeholderTextColor="#9ca3af" keyboardType="numeric" />
    </View>
  );

  const waktu = (value: string, onChange: (v: string) => void, label: string) => (
    <View style={[styles.field, { flex: 1 }]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} value={value} onChangeText={onChange} placeholder="Tidak diubah" placeholderTextColor="#9ca3af" keyboardType="numbers-and-punctuation" maxLength={5} />
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => (langkah === 'ubah' ? setLangkah('pilih') : onClose())}>
      <KeyboardAvoidingView style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]} behavior={Platform.select({ ios: 'padding', android: undefined })}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.headerBtn} onPress={() => (langkah === 'ubah' ? setLangkah('pilih') : onClose())} disabled={saving}>
            <Ionicons name={langkah === 'ubah' ? 'arrow-back' : 'close'} size={24} color="#f59e0b" />
          </TouchableOpacity>
          <Text style={styles.title}>{langkah === 'pilih' ? 'Edit Massal: Pilih Karyawan' : `Ubah ${ids.length} Karyawan`}</Text>
          <View style={styles.headerBtn} />
        </View>

        {langkah === 'pilih' ? (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <TextInput style={styles.input} value={cari} onChangeText={setCari} placeholder="Cari nama..." placeholderTextColor="#9ca3af" />
            <TouchableOpacity style={styles.row} onPress={pilihSemua}>
              <Ionicons name={semuaDipilih ? 'checkbox' : 'square-outline'} size={20} color={semuaDipilih ? '#f59e0b' : '#9ca3af'} />
              <Text style={[styles.name, { fontWeight: '700' }]}>Pilih semua ({tampil.length})</Text>
            </TouchableOpacity>
            {tampil.map((k) => {
              const on = ids.includes(k.id);
              return (
                <TouchableOpacity key={k.id} style={styles.row} onPress={() => setIds((s) => (on ? s.filter((x) => x !== k.id) : [...s, k.id]))}>
                  <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? '#f59e0b' : '#9ca3af'} />
                  <Text style={styles.name}>{k.nama}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.hint}>Hanya kolom yang diisi yang diubah. Isi angka 0 untuk mengosongkan atau tanpa batas.</Text>

            <Text style={styles.section}>Jam Kerja</Text>
            <Pilihan nilai={f.mode} opsi={[['jam', 'Ubah jam'], ['kerja', 'Jadikan hari kerja'], ['libur', 'Jadikan libur']]} onPilih={(mode) => set({ mode, hari: HARI_BAWAAN[mode] })} />
            {f.mode === 'jam' ? <Text style={styles.hint}>Hari libur milik tiap karyawan tetap libur.</Text> : null}
            <View style={styles.chipRow}>
              {HARI.map((h) => {
                const on = f.hari.includes(h);
                return (
                  <TouchableOpacity key={h} style={[styles.chip, on && styles.chipOn]} onPress={() => set({ hari: HARI.filter((x) => (x === h ? !on : f.hari.includes(x))) })}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{SINGKAT[h]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {f.mode !== 'libur' ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {waktu(f.masuk, (masuk) => set({ masuk }), 'Jam masuk')}
                {waktu(f.keluar, (keluar) => set({ keluar }), 'Jam keluar')}
              </View>
            ) : null}
            <Text style={styles.label}>Status absen</Text>
            <Pilihan nilai={f.absen} opsi={[['tetap', 'Tidak diubah'], ['wajib', 'Wajib absen'], ['bebas', 'Bebas jadwal']]} onPilih={(absen) => set({ absen })} />

            <Text style={styles.section}>Gaji</Text>
            {angka('gaji_harian', 'Gaji harian (Rp)')}
            {angka('gaji_bulanan', 'Gaji bulanan (Rp)')}

            <Text style={styles.section}>Denda Terlambat</Text>
            {angka('penalty_per_minute', 'Denda per menit (Rp)')}
            {angka('max_penalty_amount', 'Maksimal denda per hari (Rp)')}
            {angka('max_penalty_minutes', 'Maksimal menit dihitung')}

            <Text style={styles.section}>Aturan Kehadiran</Text>
            {ATURAN.map((a) => (
              <View key={a.key} style={styles.field}>
                <Text style={styles.label}>{a.label}</Text>
                <Pilihan nilai={f.aksi[a.key] || 'tetap'} opsi={[['tetap', 'Tidak diubah'], ['atur', 'Atur'], ['hapus', 'Hapus']]} onPilih={(v) => set({ aksi: { ...f.aksi, [a.key]: v as Aksi } })} />
                {f.aksi[a.key] === 'atur' ? (
                  <TextInput
                    style={styles.input}
                    value={f.nilai[a.key] || ''}
                    onChangeText={(v) => set({ nilai: { ...f.nilai, [a.key]: a.jam ? v : v.replace(',', '.').replace(/[^0-9.]/g, '') } })}
                    placeholder={a.jam ? '08:30' : '8'}
                    placeholderTextColor="#9ca3af"
                    keyboardType={a.jam ? 'numbers-and-punctuation' : 'decimal-pad'}
                    maxLength={5}
                  />
                ) : null}
              </View>
            ))}
          </ScrollView>
        )}

        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.saveBtn, (ids.length === 0 || saving) && { opacity: 0.5 }]}
            disabled={ids.length === 0 || saving}
            onPress={() => (langkah === 'pilih' ? setLangkah('ubah') : simpan())}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.saveText}>{langkah === 'pilih' ? `Lanjut (${ids.length} dipilih)` : `Terapkan ke ${ids.length} Karyawan`}</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  headerBtn: { width: 32 },
  title: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700', color: '#111827' },
  content: { padding: 14, paddingBottom: 30 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  name: { flex: 1, fontSize: 14, color: '#111827' },
  section: { fontSize: 15, fontWeight: '700', color: '#111827', marginTop: 16, marginBottom: 8 },
  field: { marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '600', color: '#374151', marginBottom: 4 },
  hint: { fontSize: 11, color: '#6b7280', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#111827', backgroundColor: '#fff' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#d1d5db' },
  chipOn: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#6b7280' },
  chipTextOn: { color: '#b45309' },
  footer: { padding: 12, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  saveBtn: { backgroundColor: '#f59e0b', borderRadius: 8, paddingVertical: 13, alignItems: 'center' },
  saveText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
