import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, ActivityIndicator, Modal, Switch, Alert,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

interface IEditItem {
  tipe: 'barang' | 'bundling'; id_item: number; nama: string | null; sku: string | null;
  hargajual: number | null; hargajual2: number | null;
}

interface Props {
  visible: boolean;
  /** null = buat aturan baru */
  grupId: number | null;
  onClose: () => void;
  onSaved: () => void;
}

const rupiah = (v: number | null | undefined) => (v === null || v === undefined ? '-' : 'Rp' + Math.round(v).toLocaleString('id-ID'));
const keyOf = (x: { tipe: string; id_item: number }) => `${x.tipe}:${x.id_item}`;

/**
 * Buat / ubah aturan Urutan Harga Variasi (setara form di website).
 * Urutan di daftar = urutan harga: nomor 1 harus paling murah, makin ke bawah makin mahal.
 */
export default function UrutanHargaEditorModal({ visible, grupId, onClose, onSaved }: Props): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const loadGuard = useRequestGuard();
  const searchGuard = useRequestGuard();
  const [nama, setNama] = useState('');
  const [basis, setBasis] = useState<'online' | 'offline'>('online');
  const [strict, setStrict] = useState(false);
  const [aktif, setAktif] = useState(true);
  const [items, setItems] = useState<IEditItem[]>([]);
  const [q, setQ] = useState('');
  const [hasil, setHasil] = useState<IEditItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Muat aturan yang diedit / kosongkan form untuk aturan baru
  useEffect(() => {
    if (!visible) return;
    setQ(''); setHasil([]);
    if (!grupId) {
      loadGuard.invalidate();
      setNama(''); setBasis('online'); setStrict(false); setAktif(true); setItems([]); setLoading(false);
      return;
    }
    const requestId = loadGuard.begin();
    setLoading(true);
    // Kosongkan data aturan sebelumnya agar tidak sempat tampil
    setNama(''); setItems([]);
    (async () => {
      try {
        const res = await ApiService.get(`/api/urutan-harga/${grupId}`);
        if (!loadGuard.isCurrent(requestId)) return;
        if (res?.status) {
          const d = res.data;
          setNama(d.nama || ''); setBasis(d.basis === 'offline' ? 'offline' : 'online');
          setStrict(!!d.strict); setAktif(!!d.aktif);
          setItems((d.items || []).filter((i: any) => !i.hilang).map((i: any) => ({
            tipe: i.tipe, id_item: i.id_item, nama: i.nama, sku: i.sku, hargajual: i.hargajual, hargajual2: i.hargajual2,
          })));
        } else {
          Alert.alert('Gagal', res?.reason || 'Gagal memuat aturan');
          onClose();
        }
      } catch (e: any) {
        if (!loadGuard.isCurrent(requestId)) return;
        Alert.alert('Gagal', e?.message || 'Gagal memuat aturan');
        onClose();
      } finally {
        if (loadGuard.isCurrent(requestId)) setLoading(false);
      }
    })();
  }, [visible, grupId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cari barang / bundling (tunda 400 ms setelah berhenti mengetik)
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      searchGuard.invalidate();
      setHasil([]); setSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      const requestId = searchGuard.begin();
      setSearching(true);
      try {
        const res = await ApiService.get(`/api/urutan-harga/cari?q=${encodeURIComponent(term)}`);
        if (!searchGuard.isCurrent(requestId)) return;
        setHasil(res?.status ? (res.data || []) : []);
      } catch (_) {
        if (searchGuard.isCurrent(requestId)) setHasil([]);
      } finally {
        if (searchGuard.isCurrent(requestId)) setSearching(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const tambah = useCallback((it: IEditItem) => {
    setItems(prev => (prev.some(p => keyOf(p) === keyOf(it)) ? prev : [...prev, it]));
  }, []);
  const hapus = (idx: number) => setItems(prev => prev.filter((_, i) => i !== idx));
  const geser = (idx: number, arah: -1 | 1) => setItems(prev => {
    const j = idx + arah;
    if (j < 0 || j >= prev.length) return prev;
    const next = [...prev];
    [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  });

  const simpan = async () => {
    if (!nama.trim()) { Alert.alert('Nama kosong', 'Nama aturan wajib diisi.'); return; }
    if (items.length < 2) { Alert.alert('Barang kurang', 'Aturan minimal berisi 2 barang agar ada yang dibandingkan.'); return; }
    setSaving(true);
    try {
      const body = { nama: nama.trim(), basis, strict, aktif, items: items.map(i => ({ tipe: i.tipe, id_item: i.id_item })) };
      const res = grupId ? await ApiService.patch(`/api/urutan-harga/${grupId}`, body) : await ApiService.post('/api/urutan-harga', body);
      if (res?.status) { onSaved(); } else { Alert.alert('Gagal menyimpan', res?.reason || 'Terjadi kesalahan'); }
    } catch (e: any) {
      Alert.alert('Gagal menyimpan', e?.message || 'Terjadi kesalahan');
    } finally {
      setSaving(false);
    }
  };

  const sudahDipilih = (it: IEditItem) => items.some(p => keyOf(p) === keyOf(it));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={[styles.container, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.headBtn} onPress={onClose} disabled={saving}>
            <Ionicons name="close" size={26} color="#374151" />
          </TouchableOpacity>
          <Text style={styles.title}>{grupId ? 'Ubah Aturan' : 'Aturan Baru'}</Text>
          <TouchableOpacity style={styles.headBtn} onPress={simpan} disabled={saving || loading}>
            {saving ? <ActivityIndicator size="small" color="#f59e0b" /> : <Text style={styles.saveText}>Simpan</Text>}
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.center}><ActivityIndicator size="large" color="#f59e0b" /></View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Nama aturan</Text>
            <TextInput style={styles.input} value={nama} onChangeText={setNama} placeholder="mis. Palu Kambing" placeholderTextColor="#9CA3AF" />

            <Text style={styles.label}>Bandingkan harga</Text>
            <View style={styles.segment}>
              {(['online', 'offline'] as const).map(b => (
                <TouchableOpacity key={b} style={[styles.segBtn, basis === b && styles.segBtnOn]} onPress={() => setBasis(b)}>
                  <Text style={[styles.segText, basis === b && styles.segTextOn]}>{b === 'online' ? 'Harga Jual Online' : 'Harga Jual Offline'}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>Harga sama dianggap melanggar</Text>
                <Text style={styles.hint}>Bila aktif, harga di urutan berikutnya harus benar-benar lebih mahal.</Text>
              </View>
              <Switch value={strict} onValueChange={setStrict} trackColor={{ true: '#fbbf24' }} />
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>Aturan aktif</Text>
                <Text style={styles.hint}>Aturan nonaktif tidak ikut diperiksa.</Text>
              </View>
              <Switch value={aktif} onValueChange={setAktif} trackColor={{ true: '#fbbf24' }} />
            </View>

            <Text style={[styles.label, { marginTop: 16 }]}>Urutan barang ({items.length})</Text>
            <Text style={styles.hint}>Nomor 1 harus paling murah, makin ke bawah makin mahal. Gunakan panah untuk mengatur urutan.</Text>
            {items.length === 0 && <Text style={styles.empty}>Belum ada barang. Cari dan tambahkan di bawah.</Text>}
            {items.map((it, idx) => (
              <View key={keyOf(it)} style={styles.itemRow}>
                <Text style={styles.itemNo}>{idx + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{it.nama}{it.tipe === 'bundling' ? '  • Bundling' : ''}</Text>
                  <Text style={styles.itemSub}>{it.sku || '-'}  •  Offline {rupiah(it.hargajual)}  •  Online {rupiah(it.hargajual2)}</Text>
                </View>
                <TouchableOpacity style={styles.iconBtn} onPress={() => geser(idx, -1)} disabled={idx === 0}>
                  <Ionicons name="chevron-up" size={22} color={idx === 0 ? '#D1D5DB' : '#374151'} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={() => geser(idx, 1)} disabled={idx === items.length - 1}>
                  <Ionicons name="chevron-down" size={22} color={idx === items.length - 1 ? '#D1D5DB' : '#374151'} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={() => hapus(idx)}>
                  <Ionicons name="trash-outline" size={20} color="#DC2626" />
                </TouchableOpacity>
              </View>
            ))}

            <Text style={[styles.label, { marginTop: 20 }]}>Tambah barang</Text>
            <TextInput
              style={styles.input} value={q} onChangeText={setQ} placeholder="Cari nama atau SKU (min. 2 huruf)"
              placeholderTextColor="#9CA3AF" autoCapitalize="none" autoCorrect={false}
            />
            {searching && <ActivityIndicator style={{ marginVertical: 10 }} color="#f59e0b" />}
            {!searching && q.trim().length >= 2 && hasil.length === 0 && <Text style={styles.empty}>Tidak ada barang yang cocok.</Text>}
            {hasil.map(it => {
              const ada = sudahDipilih(it);
              return (
                <TouchableOpacity key={keyOf(it)} style={[styles.resultRow, ada && { opacity: 0.45 }]} onPress={() => tambah(it)} disabled={ada}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{it.nama}{it.tipe === 'bundling' ? '  • Bundling' : ''}</Text>
                    <Text style={styles.itemSub}>{it.sku || '-'}  •  Offline {rupiah(it.hargajual)}  •  Online {rupiah(it.hargajual2)}</Text>
                  </View>
                  <Ionicons name={ada ? 'checkmark-circle' : 'add-circle'} size={24} color={ada ? '#16A34A' : '#f59e0b'} />
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 10,
    backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  headBtn: { minWidth: 64, paddingVertical: 6, paddingHorizontal: 8, alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  saveText: { fontSize: 16, fontWeight: '700', color: '#f59e0b' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginTop: 12, marginBottom: 6 },
  hint: { fontSize: 12, color: '#6B7280', marginTop: 2, lineHeight: 17 },
  input: {
    backgroundColor: 'white', borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, color: '#111827',
  },
  segment: { flexDirection: 'row', gap: 8 },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB', backgroundColor: 'white', alignItems: 'center' },
  segBtnOn: { backgroundColor: '#FEF3C7', borderColor: '#f59e0b' },
  segText: { fontSize: 13, color: '#374151' },
  segTextOn: { fontWeight: '700', color: '#92400E' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  switchTitle: { fontSize: 14, color: '#111827', fontWeight: '500' },
  empty: { fontSize: 13, color: '#6B7280', marginVertical: 10 },
  itemRow: {
    flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'white', borderRadius: 8, borderWidth: 1,
    borderColor: '#e5e7eb', paddingVertical: 8, paddingLeft: 10, paddingRight: 4, marginTop: 8,
  },
  itemNo: { width: 22, fontSize: 13, color: '#6B7280', fontWeight: '700' },
  itemName: { fontSize: 14, color: '#111827', fontWeight: '500' },
  itemSub: { fontSize: 11, color: '#6B7280', marginTop: 2 },
  iconBtn: { padding: 6 },
  resultRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'white', borderRadius: 8, borderWidth: 1,
    borderColor: '#e5e7eb', padding: 10, marginTop: 8,
  },
});
