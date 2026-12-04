import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import * as FileSystem from 'expo-file-system/legacy'; // API lama (writeAsStringAsync dll.) hanya ada di /legacy sejak SDK 54
import * as Sharing from 'expo-sharing';
import ApiService from '../../../services/api';
import AppDateTimePicker from '../../../components/AppDateTimePicker';
import PreOrderBarangModal from '../../../components/PreOrderBarangModal';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { usePreOrderNavigation } from '../../../hooks/usePreOrderNavigation';
import { useAccess } from '../../../context/AccessContext';

const PAGE_SIZE = 30;

const currency = (num: number) => {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(num);
};

function formatTanggal(tgl: string | null | undefined): string {
  if (!tgl || tgl === '1970-01-01' || tgl === '1970-01-01T00:00:00.000Z') return 'Belum pernah terjual';
  return moment(tgl).format('DD MMM YYYY');
}

const formatMarkup = (m: number | string | null | undefined) =>
  m == null || m === '' ? '-' : `${Number(m).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;

// Kunci sortir = kunci di server (GET /get/laporan/barang-tidak-laku?sort_by=)
type SortKey =
  | 'hari_tidak_terjual' | 'markup' | 'stok' | 'preorder_pending_qty' | 'hpp' | 'hargajual2'
  | 'umur_barang' | 'terakhir_terjual' | 'nama' | 'kategori' | 'merk';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'hari_tidak_terjual', label: 'Lama Tidak Terjual' },
  { key: 'markup', label: 'Markup' },
  { key: 'stok', label: 'Stok' },
  { key: 'preorder_pending_qty', label: 'Pre Order' },
  { key: 'hpp', label: 'HPP' },
  { key: 'hargajual2', label: 'Harga Jual Online' },
  { key: 'umur_barang', label: 'Umur Barang' },
  { key: 'terakhir_terjual', label: 'Terakhir Terjual' },
  { key: 'nama', label: 'Nama Barang' },
  { key: 'kategori', label: 'Kategori' },
  { key: 'merk', label: 'Merk' },
];

// Nama kunci = nama parameter di server
interface Filters {
  nama: string; sku: string; kategori: string; merk: string; satuan: string;
  stok_min: string; stok_max: string;
  hpp_min: string; hpp_max: string;
  hj2_min: string; hj2_max: string;
  markup_min: string; markup_max: string;
  preorder_min: string; preorder_max: string;
  hari_min: string; hari_max: string;
  umur_min: string; umur_max: string;
  terjual_dari: string; terjual_sampai: string;
  dibeli_dari: string; dibeli_sampai: string;
  belum_terjual: string;
}

const EMPTY_FILTERS: Filters = {
  nama: '', sku: '', kategori: '', merk: '', satuan: '',
  stok_min: '', stok_max: '', hpp_min: '', hpp_max: '', hj2_min: '', hj2_max: '',
  markup_min: '', markup_max: '', preorder_min: '', preorder_max: '',
  hari_min: '', hari_max: '', umur_min: '', umur_max: '',
  terjual_dari: '', terjual_sampai: '', dibeli_dari: '', dibeli_sampai: '',
  belum_terjual: '',
};

const FILTER_LABELS: Record<keyof Filters, string> = {
  nama: 'Nama', sku: 'SKU', kategori: 'Kategori', merk: 'Merk', satuan: 'Satuan',
  stok_min: 'Stok ≥', stok_max: 'Stok ≤', hpp_min: 'HPP ≥', hpp_max: 'HPP ≤',
  hj2_min: 'HJ2 ≥', hj2_max: 'HJ2 ≤', markup_min: 'Markup ≥ (%)', markup_max: 'Markup ≤ (%)',
  preorder_min: 'Pre Order ≥', preorder_max: 'Pre Order ≤',
  hari_min: 'Tidak terjual ≥ (hari)', hari_max: 'Tidak terjual ≤ (hari)',
  umur_min: 'Umur ≥ (hari)', umur_max: 'Umur ≤ (hari)',
  terjual_dari: 'Terjual dari', terjual_sampai: 'Terjual sampai',
  dibeli_dari: 'Order dari', dibeli_sampai: 'Order sampai',
  belum_terjual: 'Belum pernah terjual',
};

type DateKey = 'terjual_dari' | 'terjual_sampai' | 'dibeli_dari' | 'dibeli_sampai';

interface Summary { total: number; belum_terjual: number; nilai_tertahan: number }

function describeFilters(f: Filters): string[] {
  return (Object.keys(f) as (keyof Filters)[])
    .filter(k => f[k].trim() !== '')
    .map(k => (k === 'belum_terjual' ? FILTER_LABELS[k] : `${FILTER_LABELS[k]} ${f[k].trim()}`));
}

// Hanya kirim isian yang terisi
function filterParams(f: Filters): Record<string, string> {
  const out: Record<string, string> = {};
  (Object.keys(f) as (keyof Filters)[]).forEach(k => {
    const v = f[k].trim();
    if (v !== '') out[k] = v;
  });
  return out;
}

export default function BarangTidakLakuTab() {
  const { begin, isCurrent } = useRequestGuard();
  // HPP, markup, dan nilai tertahan hanya untuk akun berizin Show HPP (server juga mengosongkannya)
  const { access } = useAccess();
  const canSeeHpp = !!access?.master?.show_hpp;
  const [data, setData] = useState<any[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, belum_terjual: 0, nilai_tertahan: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [minStok, setMinStok] = useState('1');

  const [sortKey, setSortKey] = useState<SortKey>('hari_tidak_terjual');
  const [sortDesc, setSortDesc] = useState(true);
  const [sortOpen, setSortOpen] = useState(false);

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [datePicker, setDatePicker] = useState<DateKey | null>(null);
  const [exporting, setExporting] = useState(false);
  const [preOrderModalItem, setPreOrderModalItem] = useState<{ id: number; nama: string } | null>(null);
  const { canOpenPreOrder, openPreOrder } = usePreOrderNavigation();
  const loadingMoreRef = useRef(false);
  // Gambar produk per id master (undefined = belum dimuat, null = tidak ada). Berkunci id, jadi respons terlambat tak bisa salah tampil.
  const [images, setImages] = useState<Record<number, string | null>>({});
  const imageRequested = useRef<Set<number>>(new Set());

  const queryString = (p: number, f: Filters, key: SortKey, desc: boolean, min: string, withSummary: boolean) => {
    const params: Record<string, string> = {
      min_stok: String(parseInt(min) || 0),
      sort_by: key,
      sort_dir: desc ? 'desc' : 'asc',
      page: String(p),
      page_size: String(PAGE_SIZE),
      skip_summary: withSummary ? '0' : '1',
      ...filterParams(f),
    };
    return Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  };

  // Ganti filter/min stok = ambil ulang + hitung total; ganti urutan = halaman 1 tanpa hitung ulang total
  const loadFirstPage = useCallback(async (
    f: Filters, key: SortKey, desc: boolean, min: string, withSummary: boolean
  ) => {
    const requestId = begin();
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setLoading(true);
    try {
      const res = await ApiService.get(`/get/laporan/barang-tidak-laku?${queryString(1, f, key, desc, min, withSummary)}`);
      if (!isCurrent(requestId)) return;
      if (res && res.status && Array.isArray(res.data)) {
        setData(res.data);
        setPage(1);
        if (res.summary) setSummary(res.summary);
      } else {
        setData([]);
        setSummary({ total: 0, belum_terjual: 0, nilai_tertahan: 0 });
      }
    } catch (error) {
      if (!isCurrent(requestId)) return;
      console.error('Error fetching barang tidak laku:', error);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMoreRef.current || data.length >= summary.total) return;
    const requestId = begin();
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const next = page + 1;
    try {
      const res = await ApiService.get(`/get/laporan/barang-tidak-laku?${queryString(next, filters, sortKey, sortDesc, minStok, false)}`);
      if (!isCurrent(requestId)) return;
      if (res && res.status && Array.isArray(res.data)) {
        setData(prev => {
          const seen = new Set(prev.map((r: any) => r.id));
          return [...prev, ...res.data.filter((r: any) => !seen.has(r.id))];
        });
        setPage(next);
      }
    } catch (error) {
      if (!isCurrent(requestId)) return;
      console.error('Error loading more barang tidak laku:', error);
    } finally {
      if (isCurrent(requestId)) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [loading, data.length, summary.total, page, filters, sortKey, sortDesc, minStok, begin, isCurrent]);

  useEffect(() => {
    loadFirstPage(EMPTY_FILTERS, 'hari_tidak_terjual', true, '1', true);
  }, [loadFirstPage]);

  useEffect(() => {
    const ids = data.map((r: any) => Number(r.id)).filter(id => id && !imageRequested.current.has(id));
    if (ids.length === 0) return;
    ids.forEach(id => imageRequested.current.add(id));
    (async () => {
      for (let i = 0; i < ids.length; i += 20) {
        const chunk = ids.slice(i, i + 20);
        let found: Record<number, string | null> = {};
        try {
          const res = await ApiService.get(`/get/ecommerce/images/batch?productIds=${encodeURIComponent(JSON.stringify(chunk))}`);
          chunk.forEach(id => { found[id] = (res && res.status && res.data && res.data[id]) || null; });
        } catch {
          chunk.forEach(id => { found[id] = null; });
        }
        setImages(prev => ({ ...prev, ...found }));
      }
    })();
  }, [data]);

  const activeFilterTexts = useMemo(() => describeFilters(filters), [filters]);
  const sortLabel = SORT_OPTIONS.find(o => o.key === sortKey)?.label || '';

  const pickSort = (key: SortKey) => {
    let nextKey = sortKey;
    let nextDesc = sortDesc;
    if (key === sortKey) {
      nextDesc = !sortDesc;
    } else {
      nextKey = key;
      nextDesc = !['nama', 'kategori', 'merk'].includes(key); // teks A-Z, lainnya terbesar dulu
    }
    setSortKey(nextKey);
    setSortDesc(nextDesc);
    loadFirstPage(filters, nextKey, nextDesc, minStok, false);
  };

  const applyFilters = () => {
    setFilters(draft);
    setFilterOpen(false);
    setDatePicker(null);
    loadFirstPage(draft, sortKey, sortDesc, minStok, true);
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setDraft(EMPTY_FILTERS);
    loadFirstPage(EMPTY_FILTERS, sortKey, sortDesc, minStok, true);
  };

  const openFilter = () => {
    setDraft(filters);
    setFilterOpen(true);
  };

  const exportPdf = async () => {
    if (summary.total === 0) {
      Alert.alert('Info', 'Tidak ada data untuk diekspor.');
      return;
    }
    setExporting(true);
    try {
      const subtitle = [
        activeFilterTexts.length ? `Filter: ${activeFilterTexts.join(', ')}` : '',
        `Urut: ${sortLabel} ${sortDesc ? '↓' : '↑'}`,
      ].filter(Boolean).join('   |   ');
      // Server membuat PDF dari filter & urutan yang sama (semua hasil, bukan hanya yang sudah tampil)
      const res = await ApiService.post('/post/laporan/barang-tidak-laku/pdf', {
        min_stok: String(parseInt(minStok) || 0),
        sort_by: sortKey,
        sort_dir: sortDesc ? 'desc' : 'asc',
        ...filterParams(filters),
        subtitle,
      });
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
    const markup = item.markup == null ? null : Number(item.markup);
    const preorder = Number(item.preorder_pending_qty) || 0;

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          {images[item.id] ? (
            <Image source={{ uri: images[item.id] as string }} style={styles.thumb} resizeMode="contain" />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              {images[item.id] === undefined ? <ActivityIndicator size="small" color="#9CA3AF" /> : <Ionicons name="image-outline" size={20} color="#D1D5DB" />}
            </View>
          )}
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
          {canSeeHpp && (
            <View style={styles.row}>
              <Text style={styles.label}>HPP</Text>
              <Text style={styles.value}>{currency(Number(item.hpp) || 0)}</Text>
            </View>
          )}
          <View style={styles.row}>
            <Text style={styles.label}>Harga Jual Online</Text>
            <Text style={styles.value}>{currency(Number(item.hargajual2) || 0)}</Text>
          </View>
          {canSeeHpp && (
            <View style={styles.row}>
              <Text style={styles.label}>Markup (HJ2 vs HPP)</Text>
              <Text style={[styles.value, markup != null && markup < 0 && { color: '#dc2626' }]}>
                {formatMarkup(markup)}
              </Text>
            </View>
          )}
          <View style={styles.row}>
            <Text style={styles.label}>Pre Order (pending)</Text>
            {preorder > 0 ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setPreOrderModalItem({ id: item.id, nama: item.nama })}
              >
                <Text style={[styles.value, { fontWeight: 'bold', color: '#2563eb', textDecorationLine: 'underline' }]}>
                  {preorder}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.value}>0</Text>
            )}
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

  const textField = (key: keyof Filters, label?: string) => (
    <View style={{ flex: 1 }}>
      <Text style={styles.fieldLabel}>{label || FILTER_LABELS[key]}</Text>
      <TextInput
        style={styles.fieldInput}
        value={draft[key]}
        onChangeText={(t) => setDraft(d => ({ ...d, [key]: t }))}
        autoCapitalize="none"
        placeholderTextColor="#9ca3af"
      />
    </View>
  );

  const numField = (key: keyof Filters, label: string) => (
    <View style={{ flex: 1 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.fieldInput}
        value={draft[key]}
        onChangeText={(t) => setDraft(d => ({ ...d, [key]: t }))}
        keyboardType="numbers-and-punctuation"
        placeholderTextColor="#9ca3af"
      />
    </View>
  );

  const dateField = (key: DateKey, label: string) => (
    <View style={{ flex: 1 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.dateBox}>
        <TouchableOpacity style={{ flex: 1 }} onPress={() => setDatePicker(key)}>
          <Text style={[styles.dateText, !draft[key] && { color: '#9ca3af' }]}>
            {draft[key] ? moment(draft[key]).format('DD MMM YYYY') : 'Pilih'}
          </Text>
        </TouchableOpacity>
        {!!draft[key] && (
          <TouchableOpacity onPress={() => setDraft(d => ({ ...d, [key]: '' }))} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color="#9ca3af" />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  const rangeRow = (a: [keyof Filters, string], b: [keyof Filters, string]) => (
    <View style={styles.fieldRow}>{numField(a[0], a[1])}{numField(b[0], b[1])}</View>
  );

  const hasMore = data.length < summary.total;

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
        <TouchableOpacity style={styles.btnTampilkan} onPress={() => loadFirstPage(filters, sortKey, sortDesc, minStok, true)}>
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
          <TouchableOpacity onPress={resetFilters}>
            <Text style={styles.resetText}>Reset</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Summary (seluruh hasil filter, bukan hanya yang sudah tampil) */}
      <View style={styles.summaryContainer}>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryTitle}>Total Produk</Text>
          <Text style={styles.summaryValue}>{summary.total}</Text>
        </View>
        <View style={[styles.summaryBox, { backgroundColor: '#fef3c7' }]}>
          <Text style={styles.summaryTitle}>Belum Pernah Terjual</Text>
          <Text style={[styles.summaryValue, { color: '#d97706' }]}>{summary.belum_terjual}</Text>
        </View>
        {canSeeHpp && (
          <View style={[styles.summaryBox, { backgroundColor: '#fee2e2' }]}>
            <Text style={styles.summaryTitle}>Nilai Stok Tertahan</Text>
            <Text style={[styles.summaryValue, { color: '#dc2626' }]}>{currency(summary.nilai_tertahan)}</Text>
          </View>
        )}
      </View>

      {/* List: paginasi server, halaman berikutnya dimuat saat menggulir ke bawah */}
      <FlatList
        data={data}
        keyExtractor={(item) => item.id.toString()}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={loading && !loadingMore} onRefresh={() => loadFirstPage(filters, sortKey, sortDesc, minStok, true)} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color="#3b82f6" /> :
          data.length > 0 ? <Text style={styles.footerText}>{data.length} dari {summary.total}{hasMore ? ' — gulir untuk memuat lagi' : ''}</Text> : null
        }
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {activeFilterTexts.length > 0 ? 'Tidak ada barang yang cocok dengan filter.' : 'Tidak ada data barang tidak laku.'}
              </Text>
            </View>
          ) : <ActivityIndicator style={{ marginTop: 30 }} color="#3b82f6" />
        }
      />

      {/* Modal Sortir */}
      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setSortOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Urutkan Berdasarkan</Text>
            <Text style={styles.sheetHint}>Ketuk lagi pilihan yang sama untuk membalik urutan.</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {SORT_OPTIONS.filter(o => canSeeHpp || (o.key !== 'hpp' && o.key !== 'markup')).map(o => {
                const active = o.key === sortKey;
                return (
                  <TouchableOpacity key={o.key} style={[styles.sortRow, active && styles.sortRowActive]} onPress={() => pickSort(o.key)}>
                    <Text style={[styles.sortText, active && { color: '#1d4ed8', fontWeight: 'bold' }]}>{o.label}</Text>
                    {active && <Ionicons name={sortDesc ? 'arrow-down' : 'arrow-up'} size={18} color="#1d4ed8" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity style={styles.sheetClose} onPress={() => setSortOpen(false)}>
              <Text style={styles.sheetCloseText}>Selesai</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Modal Filter (semua isian berlaku bersamaan, diproses server) */}
      <Modal visible={filterOpen} transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { maxHeight: '90%' }]}>
            <Text style={styles.sheetTitle}>Filter Barang</Text>
            <Text style={styles.sheetHint}>Semua isian yang diisi harus terpenuhi sekaligus.</Text>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <View style={styles.fieldRow}>{textField('nama', 'Nama barang')}</View>
              <View style={styles.fieldRow}>{textField('sku')}{textField('satuan')}</View>
              <View style={styles.fieldRow}>{textField('kategori')}{textField('merk')}</View>
              {rangeRow(['stok_min', 'Stok min'], ['stok_max', 'Stok maks'])}
              {canSeeHpp && rangeRow(['hpp_min', 'HPP min'], ['hpp_max', 'HPP maks'])}
              {rangeRow(['hj2_min', 'Harga Jual Online min'], ['hj2_max', 'Harga Jual Online maks'])}
              {canSeeHpp && rangeRow(['markup_min', 'Markup min (%)'], ['markup_max', 'Markup maks (%)'])}
              {rangeRow(['preorder_min', 'Pre Order min'], ['preorder_max', 'Pre Order maks'])}
              {rangeRow(['hari_min', 'Tidak terjual ≥ (hari)'], ['hari_max', 'Tidak terjual ≤ (hari)'])}
              {rangeRow(['umur_min', 'Umur min (hari)'], ['umur_max', 'Umur maks (hari)'])}
              <View style={styles.fieldRow}>
                {dateField('terjual_dari', 'Terakhir terjual dari')}
                {dateField('terjual_sampai', 'Terakhir terjual sampai')}
              </View>
              <View style={styles.fieldRow}>
                {dateField('dibeli_dari', 'Order terakhir dari')}
                {dateField('dibeli_sampai', 'Order terakhir sampai')}
              </View>
              <TouchableOpacity
                style={styles.checkRow}
                onPress={() => setDraft(d => ({ ...d, belum_terjual: d.belum_terjual === '1' ? '' : '1' }))}
              >
                <Ionicons name={draft.belum_terjual === '1' ? 'checkbox' : 'square-outline'} size={22} color="#3b82f6" />
                <Text style={styles.checkText}>Hanya yang belum pernah terjual</Text>
              </TouchableOpacity>
            </ScrollView>
            <View style={styles.sheetActions}>
              <TouchableOpacity style={styles.btnGhost} onPress={() => setDraft(EMPTY_FILTERS)}>
                <Text style={styles.btnGhostText}>Kosongkan</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnGhost} onPress={() => setFilterOpen(false)}>
                <Text style={styles.btnGhostText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnPrimary} onPress={applyFilters}>
                <Text style={styles.btnPrimaryText}>Terapkan</Text>
              </TouchableOpacity>
            </View>
          </View>
          {/* Picker dirender di dalam modal filter agar tampil di iOS */}
          {datePicker && (
            <AppDateTimePicker
              value={draft[datePicker] ? moment(draft[datePicker]).toDate() : new Date()}
              mode="date"
              display="default"
              onChange={(event: any, date?: Date) => {
                const key = datePicker;
                setDatePicker(null);
                if (event?.type === 'set' && date && key) {
                  setDraft(d => ({ ...d, [key]: moment(date).format('YYYY-MM-DD') }));
                }
              }}
            />
          )}
        </KeyboardAvoidingView>
      </Modal>

      <PreOrderBarangModal
        visible={!!preOrderModalItem}
        itemId={preOrderModalItem?.id ?? null}
        itemNama={preOrderModalItem?.nama}
        onClose={() => setPreOrderModalItem(null)}
        onOpenPreOrder={
          canOpenPreOrder
            ? (poId) => {
                setPreOrderModalItem(null);
                openPreOrder(poId);
              }
            : undefined
        }
        onOpenPreOrderMenu={
          canOpenPreOrder
            ? () => {
                setPreOrderModalItem(null);
                openPreOrder();
              }
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 52, height: 52, borderRadius: 6, marginRight: 10, backgroundColor: '#F3F4F6' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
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
  footerText: {
    textAlign: 'center',
    fontSize: 11,
    color: '#9ca3af',
    marginVertical: 8,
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
  dateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  dateText: {
    fontSize: 14,
    color: '#111827',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    marginBottom: 6,
  },
  checkText: {
    fontSize: 14,
    color: '#374151',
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
