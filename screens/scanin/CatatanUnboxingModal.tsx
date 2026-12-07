// Dialog catatan setelah video unboxing direkam (opsional), mis. "barang hilang", "paket kosong", "barang rusak".
// Dibuka dari fungsi (mintaCatatanUnboxing) lewat registri host, sama seperti RekamVideoModal:
// <CatatanUnboxingHost /> ikut dirender oleh <RekamVideoHost />, jadi terpasang di ScanInScreen dan modal Riwayat.
import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const PILIHAN = ['Barang hilang', 'Paket kosong', 'Barang rusak', 'Barang tidak sesuai', 'Jumlah kurang'];
export const CATATAN_MAKS = 1000;

type Pembuka = (resi: string) => Promise<string>;
let pembuka: Pembuka[] = [];

/** Hasil '' = dilewati (atau host tidak terpasang). */
export function mintaCatatanUnboxing(resi: string): Promise<string> {
  const buka = pembuka[pembuka.length - 1];
  return buka ? buka(resi) : Promise.resolve('');
}

export function CatatanUnboxingHost() {
  const [resi, setResi] = useState<string | null>(null);
  const [teks, setTeks] = useState('');
  const janji = useRef<((t: string) => void) | null>(null);

  useEffect(() => {
    const buka: Pembuka = r => new Promise<string>(resolve => {
      janji.current?.('');
      janji.current = resolve;
      setTeks('');
      setResi(r);
    });
    pembuka.push(buka);
    return () => {
      pembuka = pembuka.filter(f => f !== buka);
      janji.current?.('');
      janji.current = null;
    };
  }, []);

  const tutup = (hasil: string) => {
    const j = janji.current;
    janji.current = null;
    setResi(null);
    // tunggu animasi tutup agar dialog berikutnya (tanya foto resi / kamera) bisa tampil di iOS
    if (j) setTimeout(() => j(hasil.trim()), 500);
  };

  const pilih = (p: string) => {
    setTeks(t => {
      const ada = t.split(/,\s*/).map(s => s.trim().toLowerCase());
      if (ada.includes(p.toLowerCase())) return t;
      return t.trim() ? `${t.trim().replace(/,$/, '')}, ${p}` : p;
    });
  };

  if (resi === null) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => tutup('')}>
      <KeyboardAvoidingView style={gaya.latar} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={gaya.kartu}>
          <View style={gaya.kepala}>
            <Ionicons name="document-text-outline" size={20} color="#B45309" />
            <Text style={gaya.judul}>Catatan video unboxing</Text>
          </View>
          <Text style={gaya.sub}>Resi {resi}. Boleh dikosongkan.</Text>
          <View style={gaya.chips}>
            {PILIHAN.map(p => (
              <TouchableOpacity key={p} style={gaya.chip} onPress={() => pilih(p)}>
                <Text style={gaya.chipTeks}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={gaya.input}
            value={teks}
            onChangeText={setTeks}
            placeholder="Contoh: barang rusak, layar pecah"
            placeholderTextColor="#9CA3AF"
            multiline
            maxLength={CATATAN_MAKS}
            textAlignVertical="top"
          />
          <View style={gaya.tombolBaris}>
            <TouchableOpacity style={[gaya.tombol, gaya.lewati]} onPress={() => tutup('')}>
              <Text style={gaya.lewatiTeks}>Lewati</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[gaya.tombol, gaya.simpan, !teks.trim() && { opacity: 0.5 }]}
              disabled={!teks.trim()}
              onPress={() => tutup(teks)}
            >
              <Text style={gaya.simpanTeks}>Simpan</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const gaya = StyleSheet.create({
  latar: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 20 },
  kartu: { backgroundColor: '#fff', borderRadius: 14, padding: 16 },
  kepala: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  judul: { fontSize: 17, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 13, color: '#6B7280', marginTop: 4, marginBottom: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  chip: { backgroundColor: '#FFF7ED', borderColor: '#FDBA74', borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipTeks: { color: '#9A3412', fontSize: 13, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, minHeight: 90, padding: 10, fontSize: 15, color: '#111827' },
  tombolBaris: { flexDirection: 'row', gap: 10, marginTop: 14 },
  tombol: { flex: 1, borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  lewati: { backgroundColor: '#F3F4F6' },
  lewatiTeks: { color: '#374151', fontWeight: '700', fontSize: 15 },
  simpan: { backgroundColor: '#f59e0b' },
  simpanTeks: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
