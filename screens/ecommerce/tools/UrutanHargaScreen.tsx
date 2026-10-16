import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, RefreshControl, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import UrutanHargaEditorModal from './UrutanHargaEditorModal';

interface IToko { id_ecommerce: number; nama_toko: string; platform: string; jumlah: number }
interface IItem {
  tipe: 'barang' | 'bundling'; id_item: number; urutan: number; nama: string | null; sku: string | null; hilang: boolean;
  hargajual: number | null; hargajual2: number | null; harga: number | null; fallback: boolean; toko: IToko[];
}
interface IPasangan {
  sebelum: { tipe: string; id_item: number; nama: string | null; harga: number };
  sesudah: { tipe: string; id_item: number; nama: string | null; harga: number };
  selisih: number; harga_minimal: number;
}
interface IGrupNonaktif { id: number; nama: string; basis: 'online' | 'offline'; strict: boolean; aktif: boolean; jumlah_item: number }
interface IGrup {
  id: number; nama: string; basis: 'online' | 'offline'; strict: boolean; items: IItem[]; pelanggaran: IPasangan[];
  harga_kosong: { nama: string | null }[]; item_hilang: any[];
}

const rupiah = (v: number | null | undefined) => (v === null || v === undefined ? '-' : 'Rp' + Math.round(v).toLocaleString('id-ID'));
const basisLabel = (b: string) => (b === 'offline' ? 'Harga Jual Offline' : 'Harga Jual Online');

/**
 * Tools > Urutan Harga Variasi. Aturan urutan bisa dibuat/diubah/dihapus di sini maupun di website
 * (ECommerce > Tools > Urutan Harga Variasi); layar ini juga memantau pasangan yang harganya tidak urut.
 */
export default function UrutanHargaScreen(): React.JSX.Element {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { begin, isCurrent } = useRequestGuard();
  const [grups, setGrups] = useState<IGrup[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [hanyaMelanggar, setHanyaMelanggar] = useState(false);
  const [nonaktif, setNonaktif] = useState<IGrupNonaktif[]>([]);
  const [editor, setEditor] = useState<{ visible: boolean; id: number | null }>({ visible: false, id: null });

  const load = useCallback(async (pull = false) => {
    const requestId = begin();
    if (pull) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const [res, daftar] = await Promise.all([
        ApiService.get('/api/urutan-harga/pelanggaran'),
        ApiService.get('/api/urutan-harga').catch(() => null),
      ]);
      if (!isCurrent(requestId)) return;
      if (res?.status) {
        setGrups(res.data.grup || []);
        setTotal(res.data.total_pelanggaran || 0);
        setNonaktif(daftar?.status ? (daftar.data || []).filter((g: IGrupNonaktif) => !g.aktif) : []);
      } else {
        setError(res?.reason || 'Gagal memeriksa urutan harga');
      }
    } catch (e: any) {
      if (isCurrent(requestId)) setError(e?.message || 'Gagal memeriksa urutan harga');
    } finally {
      if (isCurrent(requestId)) { setLoading(false); setRefreshing(false); }
    }
  }, [begin, isCurrent]);

  useEffect(() => { load(); }, [load]);

  const bukaEditor = (id: number | null) => setEditor({ visible: true, id });
  const tutupEditor = () => setEditor(e => ({ ...e, visible: false }));

  const konfirmasiHapus = (id: number, nama: string) => {
    Alert.alert('Hapus aturan?', `Aturan "${nama}" akan dihapus. Harga barang tidak berubah.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive',
        onPress: async () => {
          try {
            const res = await ApiService.delete(`/api/urutan-harga/${id}`, {});
            if (res?.status) load(); else Alert.alert('Gagal', res?.reason || 'Gagal menghapus aturan');
          } catch (e: any) {
            Alert.alert('Gagal', e?.message || 'Gagal menghapus aturan');
          }
        },
      },
    ]);
  };

  const melanggar = (g: IGrup) => g.pelanggaran.length > 0;
  const tampil = [...grups]
    .filter(g => !hanyaMelanggar || melanggar(g))
    .sort((a, b) => Number(melanggar(b)) - Number(melanggar(a)));

  const renderGrup = (g: IGrup) => {
    return (
      <View key={g.id} style={[styles.card, melanggar(g) && styles.cardBad]}>
        <View style={styles.cardHead}>
          <Ionicons name={melanggar(g) ? 'alert-circle' : 'checkmark-circle'} size={22} color={melanggar(g) ? '#DC2626' : '#16A34A'} />
          <Text style={styles.cardTitle}>{g.nama}</Text>
          <TouchableOpacity style={styles.cardBtn} onPress={() => bukaEditor(g.id)}>
            <Ionicons name="create-outline" size={21} color="#374151" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.cardBtn} onPress={() => konfirmasiHapus(g.id, g.nama)}>
            <Ionicons name="trash-outline" size={20} color="#DC2626" />
          </TouchableOpacity>
        </View>
        <Text style={styles.cardSub}>
          {basisLabel(g.basis)}{g.strict ? ' • harga sama dianggap melanggar' : ''}
        </Text>

        {g.pelanggaran.map((p, i) => (
          <View key={i} style={styles.alertBad}>
            <Text style={styles.alertText}>
              <Text style={styles.bold}>{p.sebelum.nama}</Text> ({rupiah(p.sebelum.harga)}) {p.selisih === 0 ? 'sama dengan' : 'lebih mahal dari'}{' '}
              <Text style={styles.bold}>{p.sesudah.nama}</Text> ({rupiah(p.sesudah.harga)}). Naikkan{' '}
              <Text style={styles.bold}>{p.sesudah.nama}</Text> minimal ke {rupiah(p.harga_minimal)}, atau turunkan{' '}
              <Text style={styles.bold}>{p.sebelum.nama}</Text>.
            </Text>
          </View>
        ))}
        {g.harga_kosong.length > 0 && (
          <View style={styles.alertWarn}>
            <Text style={styles.alertText}>Harga belum diisi (dilewati): {g.harga_kosong.map(h => h.nama).join(', ')}.</Text>
          </View>
        )}
        {g.item_hilang.length > 0 && (
          <View style={styles.alertWarn}>
            <Text style={styles.alertText}>{g.item_hilang.length} barang di aturan ini sudah dihapus dari master. Buka tombol ubah untuk merapikannya.</Text>
          </View>
        )}

        {g.items.map(it => {
          const sama = (x: { tipe: string; id_item: number }) => x.tipe === it.tipe && x.id_item === it.id_item;
          const bad = g.pelanggaran.some(p => sama(p.sebelum) || sama(p.sesudah));
          return (
            <View key={`${it.tipe}:${it.id_item}`} style={[styles.itemRow, bad && styles.itemRowBad]}>
              <Text style={styles.itemNo}>{it.urutan}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemName}>{it.hilang ? '(barang dihapus)' : it.nama}{it.tipe === 'bundling' ? '  • Bundling' : ''}</Text>
                <Text style={styles.itemPrice}>
                  Offline {rupiah(it.hargajual)}  •  Online {rupiah(it.hargajual2)}{it.fallback ? ' (pakai offline)' : ''}
                </Text>
                {it.toko.length > 0 && (
                  <Text style={styles.itemToko}>{it.toko.map(t => `${t.nama_toko} (${t.jumlah})`).join(', ')}</Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Urutan Harga Variasi</Text>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => bukaEditor(null)}>
          <Ionicons name="add-circle" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => load()} disabled={loading || refreshing}>
          <Ionicons name="refresh" size={24} color="#6B7280" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#f59e0b" /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        >
          {!!error && <View style={styles.alertBad}><Text style={styles.alertText}>{error}</Text></View>}

          {!error && grups.length === 0 && (
            <View style={styles.alertInfo}>
              <Text style={styles.alertText}>Belum ada aturan aktif. Buat aturan untuk memantau urutan harga antar ukuran atau variasi.</Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={() => bukaEditor(null)}>
                <Text style={styles.primaryBtnText}>Buat Aturan</Text>
              </TouchableOpacity>
            </View>
          )}

          {!error && grups.length > 0 && (
            <>
              <View style={total > 0 ? styles.alertBad : styles.alertOk}>
                <Text style={styles.alertText}>
                  {total > 0
                    ? `${total} pasangan harga tidak urut di ${grups.filter(melanggar).length} dari ${grups.length} grup.`
                    : `Semua ${grups.length} grup sudah urut.`}
                </Text>
              </View>
              <TouchableOpacity style={styles.filterRow} onPress={() => setHanyaMelanggar(v => !v)}>
                <Ionicons name={hanyaMelanggar ? 'checkbox' : 'square-outline'} size={22} color="#f59e0b" />
                <Text style={styles.filterText}>Hanya tampilkan yang melanggar</Text>
              </TouchableOpacity>
              {tampil.map(renderGrup)}
            </>
          )}

          {!error && nonaktif.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <Text style={styles.sectionTitle}>Aturan nonaktif (tidak diperiksa)</Text>
              {nonaktif.map(g => (
                <View key={g.id} style={styles.nonaktifRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{g.nama}</Text>
                    <Text style={styles.itemPrice}>{g.jumlah_item} barang  •  {basisLabel(g.basis)}</Text>
                  </View>
                  <TouchableOpacity style={styles.cardBtn} onPress={() => bukaEditor(g.id)}>
                    <Ionicons name="create-outline" size={21} color="#374151" />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.cardBtn} onPress={() => konfirmasiHapus(g.id, g.nama)}>
                    <Ionicons name="trash-outline" size={20} color="#DC2626" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      <UrutanHargaEditorModal
        visible={editor.visible}
        grupId={editor.id}
        onClose={tutupEditor}
        onSaved={() => { tutupEditor(); load(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  topHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  hamburgerButton: { padding: 5 },
  topHeaderTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: '#e5e7eb' },
  cardBad: { borderColor: '#FCA5A5' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#111827', flex: 1 },
  cardSub: { fontSize: 12, color: '#6B7280', marginTop: 2, marginBottom: 8 },
  bold: { fontWeight: '700' },
  alertBad: { backgroundColor: '#FEF2F2', borderRadius: 8, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#FECACA' },
  alertWarn: { backgroundColor: '#FFFBEB', borderRadius: 8, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#FDE68A' },
  alertOk: { backgroundColor: '#F0FDF4', borderRadius: 8, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#BBF7D0' },
  alertInfo: { backgroundColor: '#EFF6FF', borderRadius: 8, padding: 10, borderWidth: 1, borderColor: '#BFDBFE' },
  alertText: { fontSize: 13, color: '#374151', lineHeight: 19 },
  cardBtn: { padding: 6 },
  primaryBtn: { marginTop: 10, backgroundColor: '#f59e0b', borderRadius: 8, paddingVertical: 10, alignItems: 'center' },
  primaryBtnText: { color: 'white', fontWeight: '700', fontSize: 14 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: '#6B7280', marginBottom: 8 },
  nonaktifRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingVertical: 8, paddingLeft: 12, paddingRight: 4, marginBottom: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 10 },
  filterText: { fontSize: 14, color: '#374151' },
  itemRow: { flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 6, borderTopWidth: 1, borderTopColor: '#F3F4F6', gap: 8 },
  itemRowBad: { backgroundColor: '#FEF2F2' },
  itemNo: { width: 22, fontSize: 13, color: '#6B7280', fontWeight: '600' },
  itemName: { fontSize: 14, color: '#111827', fontWeight: '500' },
  itemPrice: { fontSize: 12, color: '#4B5563', marginTop: 2 },
  itemToko: { fontSize: 11, color: '#6B7280', marginTop: 2 },
});
