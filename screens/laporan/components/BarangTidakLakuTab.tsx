import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  Modal,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

const currency = (num: number) => {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(num);
};

function formatTanggal(tgl: string | null | undefined): string {
  if (!tgl || tgl === '1970-01-01' || tgl === '1970-01-01T00:00:00.000Z') return 'Belum pernah terjual';
  return moment(tgl).format('DD MMM YYYY');
}

// Markup = (Harga Jual 2 - HPP) / HPP x 100; kosong bila HPP belum ada
function hitungMarkup(item: any): number | null {
  const hpp = Number(item?.hpp) || 0;
  if (hpp <= 0) return null;
  return ((Number(item?.hargajual2) || 0) - hpp) / hpp * 100;
}

const formatMarkup = (m: number | null) =>
  m == null ? '-' : `${m.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;

type SortKey = 'hari_tidak_terjual' | 'markup' | 'stok' | 'preorder_pending_qty' | 'hpp' | 'umur_barang' | 'nama';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'hari_tidak_terjual', label: 'Lama Tidak Terjual' },
  { key: 'markup', label: 'Markup' },
  { key: 'stok', label: 'Stok' },
  { key: 'preorder_pending_qty', label: 'Pre Order' },
  { key: 'hpp', label: 'HPP' },
  { key: 'umur_barang', label: 'Umur Barang' },
  { key: 'nama', label: 'Nama Barang' },
];

const sortValue = (item: any, key: SortKey): number | string | null => {
  switch (key) {
    case 'markup': return hitungMarkup(item);
    case 'umur_barang': return item.umur_barang == null ? null : Number(item.umur_barang);
    case 'nama': return String(item.nama || '').toLowerCase();
    default: return Number(item[key]) || 0;
  }
};

interface Filters {
  q: string;
  kategori: string;
  merk: string;
  stokMin: string;
  stokMax: string;
  markupMin: string;
  markupMax: string;
  preorderMin: string;
  hariMin: string;
}

const EMPTY_FILTERS: Filters = {
  q: '', kategori: '', merk: '', stokMin: '', stokMax: '',
  markupMin: '', markupMax: '', preorderMin: '', hariMin: '',
};

const toNum = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = parseFloat(t);
  return isNaN(n) ? null : n;
};

const includes = (hay: any, needle: string) => String(hay || '').toLowerCase().includes(needle.trim().toLowerCase());

// Semua filter yang diisi harus terpenuhi sekaligus (AND)
function matchesFilters(item: any, f: Filters): boolean {
  if (f.q.trim() && !(includes(item.nama, f.q) || includes(item.sku, f.q))) return false;
  if (f.kategori.trim() && !includes(item.kategori, f.kategori)) return false;
  if (f.merk.trim() && !includes(item.merk, f.merk)) return false;

  const stok = Number(item.stok) || 0;
  const stokMin = toNum(f.stokMin), stokMax = toNum(f.stokMax);
  if (stokMin != null && stok < stokMin) return false;
  if (stokMax != null && stok > stokMax) return false;

  const mkMin = toNum(f.markupMin), mkMax = toNum(f.markupMax);
  if (mkMin != null || mkMax != null) {
    const m = hitungMarkup(item);
    if (m == null) return false;
    if (mkMin != null && m < mkMin) return false;
    if (mkMax != null && m > mkMax) return false;
  }

  const poMin = toNum(f.preorderMin);
  if (poMin != null && (Number(item.preorder_pending_qty) || 0) < poMin) return false;

  const hariMin = toNum(f.hariMin);
  if (hariMin != null && (Number(item.hari_tidak_terjual) || 0) < hariMin) return false;

  return true;
}

function describeFilters(f: Filters): string[] {
  const out: string[] = [];
  if (f.q.trim()) out.push(`Cari "${f.q.trim()}"`);
  if (f.kategori.trim()) out.push(`Kategori "${f.kategori.trim()}"`);
  if (f.merk.trim()) out.push(`Merk "${f.merk.trim()}"`);
  if (f.stokMin.trim() || f.stokMax.trim()) out.push(`Stok ${f.stokMin.trim() || '…'}–${f.stokMax.trim() || '…'}`);
  if (f.markupMin.trim() || f.markupMax.trim()) out.push(`Markup ${f.markupMin.trim() || '…'}–${f.markupMax.trim() || '…'}%`);
  if (f.preorderMin.trim()) out.push(`Pre Order ≥ ${f.preorderMin.trim()}`);
  if (f.hariMin.trim()) out.push(`Tidak terjual ≥ ${f.hariMin.trim()} hari`);
  return out;
}

export default function BarangTidakLakuTab() {
  const { begin, isCurrent } = useRequestGuard();
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [minStok, setMinStok] = useState('1');

  const [sortKey, setSortKey] = useState<SortKey>('hari_tidak_terjual');
  const [sortDesc, setSortDesc] = useState(true);
  const [sortOpen, setSortOpen] = useState(false);

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const fetchData = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    try {
      const response = await ApiService.get(`/get/laporan/barang-tidak-laku?min_stok=${minStok}&limit=2000`);
      if (!isCurrent(requestId)) return;
      if (response && response.status && response.data) {
        setData(response.data);
      } else {
        setData([]);
      }
    } catch (error) {
      if (!isCurrent(requestId)) return;
      console.error('Error fetching barang tidak laku:', error);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [minStok, begin, isCurrent]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Filter multi-kolom lalu sortir; nilai kosong (mis. HPP belum ada) selalu di paling bawah
  const view = useMemo(() => {
    const filtered = data.filter(item => matchesFilters(item, filters));
    const dir = sortDesc ? -1 : 1;
    return filtered.slice().sort((a, b) => {
      const va = sortValue(a, sortKey), vb = sortValue(b, sortKey);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb)) * dir;
      return ((va as number) - (vb as number)) * dir;
    });
  }, [data, filters, sortKey, sortDesc]);

  const activeFilterTexts = useMemo(() => describeFilters(filters), [filters]);
  const sortLabel = SORT_OPTIONS.find(o => o.key === sortKey)?.label || '';

  const pickSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDesc(d => !d);
    } else {
      setSortKey(key);
      setSortDesc(key !== 'nama'); // nama default A-Z, lainnya terbesar dulu
    }
  };

  const openFilter = () => {
    setDraft(filters);
    setFilterOpen(true);
  };

  const exportPdf = async () => {
    if (view.length === 0) {
      Alert.alert('Info', 'Tidak ada data untuk diekspor.');
      return;
    }
    setExporting(true);
    try {
      const subtitle = [
        activeFilterTexts.length ? `Filter: ${activeFilterTexts.join(', ')}` : '',
        `Urut: ${sortLabel} ${sortDesc ? '↓' : '↑'}`,
      ].filter(Boolean).join('   |   ');
      const rows = view.map(r => ({
        nama: r.nama, sku: r.sku, kategori: r.kategori, stok: r.stok, satuan: r.satuan,
        hpp: r.hpp, hargajual2: r.hargajual2, preorder_pending_qty: r.preorder_pending_qty,
        terakhir_terjual: r.terakhir_terjual, hari_tidak_terjual: r.hari_tidak_terjual,
      }));
      const res = await ApiService.post('/post/laporan/barang-tidak-laku/pdf', { rows, subtitle });
      if (!res || !res.status || !res.base64) {
        Alert.alert('Gagal', res?.reason || 'Gagal membuat PDF');
        return;
      }
      const fileUri = `${(FileSystem as any).cacheDirectory || ''}barang-tidak-laku-${moment().format('YYYYMMDD-HHmm')}.pdf`;
      await FileSystem.writeAsStringAsync(fileUri, res.base64, {
        encoding: (FileSystem as any).EncodingType?.Base64 || 'base64',
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: 'Laporan Barang Tidak Laku', UTI: 'com.adobe.pdf' });
      } else {
        Alert.alert('Tidak Didukung', 'Fitur berbagi berkas tidak tersedia di perangkat ini.');
      }
    } catch (e: any) {
      Alert.alert('Gagal', e?.message || 'Gagal mengekspor PDF');
    } finally {
      setExporting(false);
    }
  };

  const renderItem = ({ item }: { item: any }) => {
    const isNeverSold = !item.terakhir_terjual || moment(item.terakhir_terjual).year() === 1970;
    const markup = hitungMarkup(item);
    const preorder = Number(item.preorder_pending_qty) || 0;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemName}>{item.nama}</Text>
            <Text style={styles.itemSku}>SKU: {item.sku}</Text>
          </View>
          <View style={styles.stokBadge}>
            <Text style={styles.stokText}>{item.stok} {item.satuan}</Text>
          </View>
        </View>

        <View style={styles.cardBody}>
          <View style={styles.row}>
            <Text style={styles.label}>Kategori/Merk</Text>
            <Text style={styles.value}>{item.kategori || '-'} / {item.merk || '-'}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>HPP</Text>
            <Text style={styles.value}>{currency(item.hpp)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Harga Jual 2</Text>
            <Text style={styles.value}>{currency(item.hargajual2 || 0)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Markup (HJ2 vs HPP)</Text>
            <Text style={[styles.value, markup != null && markup < 0 && { color: '#dc2626' }]}>
              {formatMarkup(markup)}
            </Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Pre Order (pending)</Text>
            <Text style={[styles.value, preorder > 0 && { fontWeight: 'bold', color: '#d97706' }]}>{preorder}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Tgl Order Terakhir</Text>
            <Text style={styles.value}>
              {!item.terakhir_dibeli || moment(item.terakhir_dibeli).year() === 1970
                ? 'Belum pernah beli'
                : formatTanggal(item.terakhir_dibeli)}
            </Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Terakhir Terjual</Text>
            <Text style={[styles.value, isNeverSold && { color: '#dc2626' }]}>
              {isNeverSold ? 'Belum pernah terjual' : formatTanggal(item.terakhir_terjual)}
            </Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Lama Tidak Terjual</Text>
            <Text style={[styles.value, { fontWeight: 'bold' }]}>
              {item.hari_tidak_terjual >= 3650
                ? 'Belum pernah terjual'
                : `${item.hari_tidak_terjual} hari`}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  const totalNilai = view.reduce((sum, r) => sum + ((r.stok || 0) * (r.hpp || 0)), 0);
  const neverSold = view.filter(r => !r.terakhir_terjual || moment(r.terakhir_terjual).year() === 1970).length;

  const field = (label: string, key: keyof Filters, opts?: { numeric?: boolean; placeholder?: string }) => (
    <View style={{ flex: 1 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.fieldInput}
        value={draft[key]}
        onChangeText={(t) => setDraft(d => ({ ...d, [key]: t }))}
        keyboardType={opts?.numeric ? 'numbers-and-punctuation' : 'default'}
        placeholder={opts?.placeholder}
        placeholderTextColor="#9ca3af"
        autoCapitalize="none"
      />
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Filter Header */}
      <View style={styles.filterContainer}>
        <View style={styles.inputContainer}>
          <Text style={styles.inputLabel}>Min Stok:</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={minStok}
            onChangeText={setMinStok}
          />
        </View>
        <TouchableOpacity style={styles.btnTampilkan} onPress={fetchData}>
          <Ionicons name="refresh" size={18} color="white" />
          <Text style={styles.btnText}>Tampilkan</Text>
        </TouchableOpacity>
      </View>

      {/* Sortir / Filter / Export */}
      <View style={styles.toolbar}>
        <TouchableOpacity style={styles.toolBtn} onPress={() => setSortOpen(true)}>
          <Ionicons name="swap-vertical" size={16} color="#1d4ed8" />
          <Text style={styles.toolBtnText} numberOfLines={1}>{sortLabel} {sortDesc ? '↓' : '↑'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.toolBtn} onPress={openFilter}>
          <Ionicons name="funnel" size={16} color="#1d4ed8" />
          <Text style={styles.toolBtnText}>Filter{activeFilterTexts.length ? ` (${activeFilterTexts.length})` : ''}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.toolBtn, exporting && { opacity: 0.6 }]} onPress={exportPdf} disabled={exporting}>
          {exporting ? <ActivityIndicator size="small" color="#1d4ed8" /> : <Ionicons name="document-text" size={16} color="#1d4ed8" />}
          <Text style={styles.toolBtnText}>PDF</Text>
        </TouchableOpacity>
      </View>

      {activeFilterTexts.length > 0 && (
        <View style={styles.activeFilterBar}>
          <Text style={styles.activeFilterText} numberOfLines={2}>{activeFilterTexts.join(' • ')}</Text>
          <TouchableOpacity onPress={() => setFilters(EMPTY_FILTERS)}>
            <Text style={styles.resetText}>Reset</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Summary */}
      <View style={styles.summaryContainer}>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryTitle}>{view.length === data.length ? 'Total Produk' : `Tampil (dari ${data.length})`}</Text>
          <Text style={styles.summaryValue}>{view.length}</Text>
        </View>
        <View style={[styles.summaryBox, { backgroundColor: '#fef3c7' }]}>
          <Text style={styles.summaryTitle}>Belum Pernah Terjual</Text>
          <Text style={[styles.summaryValue, { color: '#d97706' }]}>{neverSold}</Text>
        </View>
        <View style={[styles.summaryBox, { backgroundColor: '#fee2e2' }]}>
          <Text style={styles.summaryTitle}>Nilai Stok Tertahan</Text>
          <Text style={[styles.summaryValue, { color: '#dc2626' }]}>{currency(totalNilai)}</Text>
        </View>
      </View>

      {/* List */}
      <FlatList
        data={view}
        keyExtractor={(item) => item.id.toString()}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} />}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {data.length > 0 ? 'Tidak ada barang yang cocok dengan filter.' : 'Tidak ada data barang tidak laku.'}
              </Text>
            </View>
          ) : null
        }
      />

      {/* Modal Sortir */}
      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setSortOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Urutkan Berdasarkan</Text>
            <Text style={styles.sheetHint}>Ketuk lagi pilihan yang sama untuk membalik urutan.</Text>
            {SORT_OPTIONS.map(o => {
              const active = o.key === sortKey;
              return (
                <TouchableOpacity key={o.key} style={[styles.sortRow, active && styles.sortRowActive]} onPress={() => pickSort(o.key)}>
                  <Text style={[styles.sortText, active && { color: '#1d4ed8', fontWeight: 'bold' }]}>{o.label}</Text>
                  {active && <Ionicons name={sortDesc ? 'arrow-down' : 'arrow-up'} size={18} color="#1d4ed8" />}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity style={styles.sheetClose} onPress={() => setSortOpen(false)}>
              <Text style={styles.sheetCloseText}>Selesai</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Modal Filter (semua isian berlaku bersamaan) */}
      <Modal visible={filterOpen} transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { maxHeight: '88%' }]}>
            <Text style={styles.sheetTitle}>Filter Barang</Text>
            <Text style={styles.sheetHint}>Semua isian yang diisi harus terpenuhi sekaligus.</Text>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <View style={styles.fieldRow}>{field('Cari nama / SKU', 'q')}</View>
              <View style={styles.fieldRow}>
                {field('Kategori', 'kategori')}
                {field('Merk', 'merk')}
              </View>
              <View style={styles.fieldRow}>
                {field('Stok min', 'stokMin', { numeric: true })}
                {field('Stok maks', 'stokMax', { numeric: true })}
              </View>
              <View style={styles.fieldRow}>
                {field('Markup min (%)', 'markupMin', { numeric: true })}
                {field('Markup maks (%)', 'markupMax', { numeric: true })}
              </View>
              <View style={styles.fieldRow}>
                {field('Pre Order min', 'preorderMin', { numeric: true, placeholder: 'mis. 1' })}
                {field('Tidak terjual ≥ (hari)', 'hariMin', { numeric: true, placeholder: 'mis. 90' })}
              </View>
            </ScrollView>
            <View style={styles.sheetActions}>
              <TouchableOpacity style={styles.btnGhost} onPress={() => setDraft(EMPTY_FILTERS)}>
                <Text style={styles.btnGhostText}>Kosongkan</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnGhost} onPress={() => setFilterOpen(false)}>
                <Text style={styles.btnGhostText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnPrimary} onPress={() => { setFilters(draft); setFilterOpen(false); }}>
                <Text style={styles.btnPrimaryText}>Terapkan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f3f4f6',
  },
  filterContainer: {
    flexDirection: 'row',
    padding: 12,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: '#e5e7eb',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputLabel: {
    marginRight: 8,
    fontWeight: 'bold',
    color: '#374151',
  },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    width: 60,
    textAlign: 'center',
  },
  btnTampilkan: {
    backgroundColor: '#3b82f6',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
  },
  btnText: {
    color: 'white',
    fontWeight: 'bold',
    marginLeft: 4,
  },
  toolbar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  toolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  toolBtnText: {
    color: '#1d4ed8',
    fontWeight: '600',
    fontSize: 12,
    flexShrink: 1,
  },
  activeFilterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 8,
    padding: 8,
    backgroundColor: '#eff6ff',
    borderRadius: 8,
  },
  activeFilterText: {
    flex: 1,
    fontSize: 11,
    color: '#1e3a8a',
  },
  resetText: {
    color: '#dc2626',
    fontWeight: 'bold',
    fontSize: 12,
  },
  summaryContainer: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
  },
  summaryBox: {
    flex: 1,
    backgroundColor: '#dbeafe',
    padding: 10,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  summaryTitle: {
    fontSize: 10,
    color: '#4b5563',
    marginBottom: 4,
    textAlign: 'center',
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1d4ed8',
    textAlign: 'center',
  },
  listContent: {
    padding: 12,
  },
  card: {
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: '#f3f4f6',
    paddingBottom: 8,
    marginBottom: 8,
  },
  itemName: {
    fontWeight: 'bold',
    fontSize: 15,
    color: '#111827',
  },
  itemSku: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  stokBadge: {
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
  },
  stokText: {
    fontWeight: 'bold',
    fontSize: 12,
    color: '#374151',
  },
  cardBody: {
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 12,
    color: '#6b7280',
  },
  value: {
    fontSize: 12,
    color: '#374151',
  },
  emptyContainer: {
    padding: 24,
    alignItems: 'center',
  },
  emptyText: {
    color: '#6b7280',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  sheet: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 18,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  sheetHint: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
    marginBottom: 10,
  },
  sortRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  sortRowActive: {
    backgroundColor: '#eff6ff',
  },
  sortText: {
    fontSize: 14,
    color: '#374151',
  },
  sheetClose: {
    marginTop: 10,
    alignItems: 'center',
    paddingVertical: 10,
  },
  sheetCloseText: {
    color: '#1d4ed8',
    fontWeight: 'bold',
  },
  fieldRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 12,
    color: '#374151',
    marginBottom: 4,
    fontWeight: '600',
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: '#111827',
  },
  sheetActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
  },
  btnGhost: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
  },
  btnGhostText: {
    color: '#374151',
    fontWeight: '600',
  },
  btnPrimary: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#3b82f6',
  },
  btnPrimaryText: {
    color: 'white',
    fontWeight: 'bold',
  },
});
