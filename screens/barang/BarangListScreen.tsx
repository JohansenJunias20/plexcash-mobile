import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions, useFocusEffect } from '@react-navigation/native';
import { AppStackParamList } from '../../navigation/RootNavigator';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import ApiService, { API_BASE_URL } from '../../services/api';
import { getTokenAuth } from '../../services/token';
import { useAuth } from '../../context/AuthContext';
import NewOnlineModal from '../../components/NewOnlineModal';
import KartuStokModal from '../../components/KartuStokModal';
import PreOrderBarangModal from '../../components/PreOrderBarangModal';
import WarehouseStockModal from '../../components/WarehouseStockModal';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { usePreOrderNavigation } from '../../hooks/usePreOrderNavigation';
import { useAccess } from '../../context/AccessContext';
import {
  BulkPriceModal,
  BulkEditModal,
  BulkRakModal,
  BulkSkipReportModal,
  BulkSkipItem,
} from './components/BarangBulkModals';

// Types aligned with web Item interface (subset used for list)
export interface Item {
  id: number;
  nama: string;
  sku: string;
  kategori: string;
  merk: string;
  satuan: string;
  stok: number;
  hargajual: number;
  hargajual2: number;
  hpp: number;
  dpp: number;
  jumlah_online: number;
  sync_stock: boolean;
  total_warehouse_stock: number;
  total_warehouse_reserved: number;
  terjual: number;
}

// Type for sync result per marketplace
interface SyncPlatformResult {
  platform: string;
  shop_id: string;
  shop_name: string;
  success: boolean;
  error?: string;
  // Field tambahan dari laporan sync harga (server lama tidak mengirimnya)
  queued?: boolean;
  skipped?: boolean;
  warnings?: string[];
}

type Nav = NativeStackNavigationProp<AppStackParamList, 'BarangList'>;

function BulkAction({ icon, label, onPress, color = '#374151' }: { icon: any; label: string; onPress: () => void; color?: string }) {
  return (
    <TouchableOpacity style={styles.bulkAction} onPress={onPress} activeOpacity={0.7}>
      <Ionicons name={icon} size={22} color={color} />
      <Text style={[styles.bulkActionText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function BarangListScreen() {
  const navigation = useNavigation<Nav>();
  const { signOut } = (require('../../context/AuthContext') as any).useAuth?.() || {};
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [searchBy, setSearchBy] = useState<'nama' | 'sku'>('nama');
  const [sortOption, setSortOption] = useState<'default' | 'terjual_desc' | 'terjual_asc' | 'stok_desc'>('default');
  const [filters, setFilters] = useState<{ merk?: string; kategori?: string; uploadFilter?: 'all' | 'not_uploaded' | 'uploaded'; jumlah_online?: number | null }>({ uploadFilter: 'all', jumlah_online: null });
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [showActionSheet, setShowActionSheet] = useState(false);
  const [showOnlineModal, setShowOnlineModal] = useState(false);
  const [showKartuStok, setShowKartuStok] = useState(false);
  const [kartuStokItemId, setKartuStokItemId] = useState<number | null>(null);
  const [kartuStokItemNama, setKartuStokItemNama] = useState<string>('');
  const [showPreOrder, setShowPreOrder] = useState(false);
  const [warehouseModalItem, setWarehouseModalItem] = useState<Item | null>(null);
  const { begin: beginListFetch, isCurrent: isCurrentListFetch } = useRequestGuard();
  const { access } = useAccess();

  // ---- Mode pilih (seleksi massal) ----
  // Disimpan sebagai Map id -> item agar data (mis. stok) tetap ada walau daftar dimuat ulang / dicari lagi.
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<Map<number, Item>>(new Map());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkPriceField, setBulkPriceField] = useState<'hargajual' | 'hargajual2' | null>(null);
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [showBulkRak, setShowBulkRak] = useState(false);
  const [skipReport, setSkipReport] = useState<{
    field: 'hargajual' | 'hargajual2';
    operation: 'increase' | 'decrease';
    updated: number;
    skippedCount: number;
    items: BulkSkipItem[];
  } | null>(null);
  const canCreate = !!access?.actions?.create;
  // Mode "pilih produk yang disalin": ketuk satu produk -> buka formulir produk baru yang terisi dari produk itu
  const [copyPickMode, setCopyPickMode] = useState(false);
  const bukaSalin = (id: number) => {
    setCopyPickMode(false);
    exitSelection(); // dipanggil saat runtime (fungsi didefinisikan di bawah)
    navigation.navigate('BarangEdit', { copyFromId: id });
  };
  const pilihCaraTambah = () => {
    Alert.alert('Tambah Produk', 'Mau buat produk baru dari awal, atau salin dari produk yang sudah ada?', [
      { text: 'Produk Baru (kosong)', onPress: () => navigation.navigate('BarangEdit') },
      { text: 'Salin dari Produk Lain', onPress: () => setCopyPickMode(true) },
      { text: 'Batal', style: 'cancel' },
    ]);
  };
  const canUpdate = !!access?.actions?.update;
  const canDelete = !!access?.actions?.delete;
  const canRak = !!access?.master?.rak;
  const canSeeHpp = !!access?.master?.show_hpp;
  const selectedIds = useMemo(() => Array.from(selected.keys()), [selected]);

  // PO pending di modal bisa diketuk untuk membuka menu Pre Order (hanya bila akun punya akses menunya)
  const { canOpenPreOrder, openPreOrder } = usePreOrderNavigation();

  const handleOpenPreOrder = (poId: number) => {
    setShowPreOrder(false);
    openPreOrder(poId);
  };

  const handleOpenPreOrderMenu = () => {
    setShowPreOrder(false);
    openPreOrder();
  };

  // Sync settings from server
  const [syncStockEnabled, setSyncStockEnabled] = useState(false);
  const [syncPriceEnabled, setSyncPriceEnabled] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // Sync result modal state
  const [showSyncResultModal, setShowSyncResultModal] = useState(false);
  const [syncResultLoading, setSyncResultLoading] = useState(false);
  const [syncResultProductName, setSyncResultProductName] = useState('');
  const [syncResultData, setSyncResultData] = useState<SyncPlatformResult[] | null>(null);
  const [syncResultDisabled, setSyncResultDisabled] = useState(false);
  const [syncResultDisabledReason, setSyncResultDisabledReason] = useState('');
  const [syncPriceResult, setSyncPriceResult] = useState<{
    success: boolean;
    error?: string;
    disabled?: boolean;          // Sinkron Harga Otomatis mati -> warning saja
    platforms?: SyncPlatformResult[];  // laporan per toko (server baru)
  } | null>(null);
  // Hindari hasil sync produk sebelumnya menimpa modal produk yang baru (aturan stale response)
  const syncRunRef = React.useRef(0);

  const PAGE_SIZE = 30;

  // Determine sync button label based on settings
  const syncButtonLabel = useMemo(() => {
    if (syncStockEnabled && syncPriceEnabled) return 'Sync Stok & Harga';
    if (syncStockEnabled) return 'Sync Stok';
    if (syncPriceEnabled) return 'Sync Harga';
    return null; // both disabled → hide button
  }, [syncStockEnabled, syncPriceEnabled]);

  // Load sync settings from server
  const loadSyncSettings = async () => {
    try {
      const data = await ApiService.get('/get/settings');
      if (data && data.status && Array.isArray(data.data)) {
        const settings = data.data;
        const stockSetting = settings.find((s: any) => s.setting === 'sync_stock');
        const priceSetting = settings.find((s: any) => s.setting === 'sync_price');
        setSyncStockEnabled(stockSetting?.value === 'true');
        setSyncPriceEnabled(priceSetting?.value === 'true');
      }
    } catch (e) {
      console.warn('[BARANG] Failed to load sync settings:', e);
    } finally {
      setSettingsLoaded(true);
    }
  };

  const fetchItems = async (reset = false) => {
    if (reset) {
      setPage(0);
      setHasMore(true);
      setItems([]);
    }
    if (!hasMore && !reset) return;

    const start = reset ? 0 : page * PAGE_SIZE;
    const end = start + PAGE_SIZE;

    const qs = new URLSearchParams();
    qs.set('start', String(start));
    qs.set('end', String(end));

    const sku = searchBy === 'sku' ? query : '';
    const nama = searchBy === 'nama' ? query : '';

    qs.set('sku', sku);
    qs.set('nama', nama);
    qs.set('merk', filters.merk || '');
    qs.set('kategori', filters.kategori || '');
    if (sortOption === 'terjual_desc') {
      qs.set('sortBy', 'terjual');
      qs.set('sortOrder', 'desc');
    } else if (sortOption === 'terjual_asc') {
      qs.set('sortBy', 'terjual');
      qs.set('sortOrder', 'asc');
    } else if (sortOption === 'stok_desc') {
      qs.set('sortBy', 'stok');
      qs.set('sortOrder', 'desc');
    }
    const requestId = beginListFetch();

    try {
      console.log('📋 [BARANG] Starting data fetch via ApiService');
      setLoading(true);
      const endpoint = `/get/masterbarang/search?${qs.toString()}`;
      const data = await ApiService.get(endpoint);
      if (!isCurrentListFetch(requestId)) return;

      if (data && typeof data === 'object' && data.status) {
        const newItems: Item[] = data.data.map((it: any) => ({
          id: it.id,
          nama: it.nama,
          sku: it.sku,
          kategori: it.kategori,
          merk: it.merk,
          satuan: it.satuan,
          stok: Number(it.stok) || 0,
          hargajual: Number(it.hargajual) || 0,
          hargajual2: Number(it.hargajual2) || 0,
          hpp: Number(it.hpp) || 0,
          dpp: Number(it.dpp) || 0,
          jumlah_online: Number(it.jumlah_online) || 0,
          sync_stock: Boolean(it.sync_stock),
          total_warehouse_stock: Number(it.total_warehouse_stock) || 0,
          total_warehouse_reserved: Number(it.total_warehouse_reserved) || 0,
          terjual: Number(it.terjual) || 0,
        }));

        setItems(prev => (reset ? newItems : [...prev, ...newItems]));
        setHasMore(newItems.length >= PAGE_SIZE);
        setPage(prev => (reset ? 1 : prev + 1));
      } else {
        const reason = typeof data === 'object' ? data?.reason : String(data);
        console.warn('Fetch error:', reason);
      }
    } catch (e: any) {
      if (!isCurrentListFetch(requestId)) return;
      console.error('Fetch items error', e);
      if (e?.message !== 'Forbidden' && e?.message !== 'Unauthorized') {
        Alert.alert('Error', 'Gagal mengambil data barang. Silakan periksa koneksi Anda.');
      }
    } finally {
      if (isCurrentListFetch(requestId)) setLoading(false);
      if (isCurrentListFetch(requestId) && refreshing) setRefreshing(false);
    }
  };

  // Reload sync settings every time screen comes into focus (e.g. after changing settings)
  useFocusEffect(
    React.useCallback(() => {
      loadSyncSettings();
    }, [])
  );

  useEffect(() => {
    fetchItems(true);
  }, [searchBy, sortOption]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchItems(true);
  };

  const handleActionSheet = (item: Item) => {
    setSelectedItem(item);
    setShowActionSheet(true);
  };

  const handleKartuStok = () => {
    if (selectedItem) {
      setShowActionSheet(false);
      navigation.navigate('Kartustok', { id: selectedItem.id });
    }
  };

  const openKartuStokInline = (item: Item) => {
    setKartuStokItemId(item.id);
    setKartuStokItemNama(item.nama);
    setShowKartuStok(true);
  };

  const handlePreOrder = () => {
    if (selectedItem) {
      setShowActionSheet(false);
      setShowPreOrder(true);
    }
  };

  const handleOnline = () => {
    if (selectedItem) {
      setShowActionSheet(false);
      setShowOnlineModal(true);
    }
  };

  const handleSyncStock = async () => {
    if (!selectedItem) return;
    setShowActionSheet(false);
    const runId = ++syncRunRef.current;
    const isCurrent = () => runId === syncRunRef.current;

    // Reset result state and show modal
    setSyncResultProductName(selectedItem.nama || selectedItem.sku);
    setSyncResultData(null);
    setSyncResultDisabled(false);
    setSyncResultDisabledReason('');
    setSyncPriceResult(null);
    setSyncResultLoading(true);
    setShowSyncResultModal(true);

    try {
      const token = await getTokenAuth();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const body = JSON.stringify([{ id_barang: selectedItem.id }]);

      // Sync stock if enabled
      if (syncStockEnabled) {
        try {
          const stockRes = await fetch(`${API_BASE_URL}/ecommerce/sync/stock`, {
            method: 'POST',
            headers,
            body,
          });
          const stockData = await stockRes.json();
          if (!isCurrent()) return;

          if (stockData.status) {
            const syncData = stockData.data;
            if (syncData?.disabled) {
              setSyncResultDisabled(true);
              setSyncResultDisabledReason(syncData.reason || 'Sync stok dinonaktifkan di pengaturan.');
              setSyncResultData([]);
            } else {
              setSyncResultData(syncData?.platforms || []);
            }
          } else {
            setSyncResultData([
              {
                platform: 'ERROR',
                shop_id: '',
                shop_name: 'System',
                success: false,
                error: stockData.reason || 'Sync stok gagal',
              },
            ]);
          }
        } catch (err) {
          if (!isCurrent()) return;
          setSyncResultData([
            {
              platform: 'ERROR',
              shop_id: '',
              shop_name: 'System',
              success: false,
              error: String(err),
            },
          ]);
        }
      }

      // Sync price if enabled
      if (syncPriceEnabled) {
        try {
          const priceRes = await fetch(`${API_BASE_URL}/ecommerce/sync/price`, {
            method: 'POST',
            headers,
            body,
          });
          const priceData = await priceRes.json();
          if (!isCurrent()) return;
          if (!priceData.status) {
            setSyncPriceResult({ success: false, error: priceData.reason || 'Sync harga gagal' });
          } else if (priceData.data?.disabled) {
            setSyncPriceResult({ success: true, disabled: true, error: priceData.data.reason || 'Sync harga dinonaktifkan di pengaturan.' });
          } else if (Array.isArray(priceData.data?.platforms)) {
            const platforms: SyncPlatformResult[] = priceData.data.platforms;
            setSyncPriceResult({ success: platforms.every(p => p.success || p.skipped), platforms });
          } else {
            // Server lama: tidak ada laporan per toko
            setSyncPriceResult({ success: true });
          }
        } catch (err) {
          if (!isCurrent()) return;
          setSyncPriceResult({ success: false, error: String(err) });
        }
      }
    } finally {
      if (isCurrent()) setSyncResultLoading(false);
    }
  };

  // ---------------- Seleksi massal ----------------
  const exitSelection = () => {
    setSelectionMode(false);
    setSelected(new Map());
  };

  const toggleSelect = (item: Item) => {
    setSelected(prev => {
      const next = new Map(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item);
      return next;
    });
  };

  const startSelection = (item?: Item) => {
    setSelectionMode(true);
    if (item) setSelected(new Map([[item.id, item]]));
  };

  const allLoadedSelected = items.length > 0 && items.every(it => selected.has(it.id));
  const toggleSelectAllLoaded = () => {
    setSelected(prev => {
      const next = new Map(prev);
      if (items.every(it => next.has(it.id))) items.forEach(it => next.delete(it.id));
      else items.forEach(it => next.set(it.id, it));
      return next;
    });
  };

  // Tombol Back Android menutup mode pilih dulu
  useEffect(() => {
    if (!selectionMode) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exitSelection();
      return true;
    });
    return () => sub.remove();
  }, [selectionMode]);

  // Setelah aksi massal sukses: keluar dari mode pilih dan muat ulang daftar
  const afterBulkSuccess = () => {
    exitSelection();
    fetchItems(true);
  };

  const onPricePress = (field: 'hargajual' | 'hargajual2') => {
    if (field === 'hargajual2' && settingsLoaded && !syncPriceEnabled) {
      Alert.alert(
        'Harga Jual Online Tidak Bisa Diubah',
        'Harga Jual Online menjadi dasar harga di marketplace, jadi hanya bisa diubah bila "Sinkron Harga Otomatis" menyala agar perubahannya ikut terkirim. Aktifkan dulu di Pengaturan. Harga Jual Offline tetap bisa diubah kapan saja.'
      );
      return;
    }
    setBulkPriceField(field);
  };

  const handleBulkSyncStock = (enabled: boolean) => {
    const ids = selectedIds;
    if (ids.length === 0) return;
    Alert.alert(
      enabled ? 'Aktifkan Auto Sync Stok' : 'Matikan Auto Sync Stok',
      `${enabled ? 'Aktifkan' : 'Matikan'} auto sync stok untuk ${ids.length} barang?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya',
          onPress: async () => {
            setBulkBusy(true);
            let failed = 0;
            try {
              // Sama dengan web: update per barang lewat PATCH /masterbarang, dibatasi 10 permintaan paralel
              for (let i = 0; i < ids.length; i += 10) {
                const chunk = ids.slice(i, i + 10);
                const results = await Promise.all(
                  chunk.map(id =>
                    ApiService.patch('/masterbarang', { id: { key: 'id', value: id }, data: [{ sync_stock: enabled }] })
                      .then(r => (r && r.status === true ? 0 : 1))
                      .catch(() => 1)
                  )
                );
                failed += results.reduce<number>((a, b) => a + b, 0);
              }
            } finally {
              setBulkBusy(false);
            }
            if (failed > 0) {
              Alert.alert('Sebagian gagal', `${ids.length - failed} barang berhasil, ${failed} gagal diubah.`);
            } else {
              Alert.alert('Berhasil', `Auto sync stok ${enabled ? 'diaktifkan' : 'dimatikan'} untuk ${ids.length} barang.`);
            }
            afterBulkSuccess();
          },
        },
      ]
    );
  };

  const handleBulkDelete = () => {
    const chosen = Array.from(selected.values());
    if (chosen.length === 0) return;
    // Aturan web: hanya barang dengan stok 0 yang boleh dihapus
    const withStock = chosen.filter(it => it.stok !== 0);
    if (withStock.length > 0) {
      const list = withStock.slice(0, 15).map(it => `- ${it.sku} / ${it.nama} (Stok: ${it.stok})`).join('\n');
      Alert.alert(
        'Tidak bisa menghapus',
        `${withStock.length} barang stoknya tidak 0:\n\n${list}${withStock.length > 15 ? '\n…' : ''}\n\nSesuaikan stok di Stok Opname terlebih dahulu.`
      );
      return;
    }
    Alert.alert('Hapus Barang', `Hapus ${chosen.length} barang? Tindakan ini tidak bisa dibatalkan.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          setBulkBusy(true);
          try {
            const res = await ApiService.delete('/masterbarang', { data: chosen.map(it => ({ id: it.id })) });
            if (res && res.status) {
              Alert.alert('Berhasil', `${chosen.length} barang dihapus.`);
              afterBulkSuccess();
            } else {
              Alert.alert('Gagal', res?.reason || 'Gagal menghapus barang.');
            }
          } catch {
            Alert.alert('Gagal', 'Terjadi kesalahan saat menghapus barang.');
          } finally {
            setBulkBusy(false);
          }
        },
      },
    ]);
  };

  const formatCurrency = (value: number | null | undefined): string => {
    if (value == null || value === 0) return 'Rp 0';
    return `Rp ${value.toLocaleString('id-ID')}`;
  };

  const renderItem = ({ item }: { item: Item }) => {
    const isSelected = selected.has(item.id);
    return (
    <TouchableOpacity
      style={[styles.card, isSelected && styles.cardSelected]}
      onPress={() => (copyPickMode ? bukaSalin(item.id) : selectionMode ? toggleSelect(item) : navigation.navigate('BarangEdit', { id: item.id }))}
      onLongPress={() => (copyPickMode ? undefined : selectionMode ? toggleSelect(item) : startSelection(item))}
      delayLongPress={350}
    >
      {selectionMode && (
        <Ionicons
          name={isSelected ? 'checkbox' : 'square-outline'}
          size={24}
          color={isSelected ? '#f59e0b' : '#9ca3af'}
          style={{ marginRight: 10 }}
        />
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={1}>{item.nama}</Text>
        <Text style={styles.subtitle}>{item.sku} • {item.merk}</Text>
        <View style={styles.row}>
          <Text style={styles.badge}>Stok: {item.stok}</Text>
          <Text style={styles.badgeTerjual}>Terjual: {(item.terjual || 0).toLocaleString('id-ID')}</Text>
          {(item.total_warehouse_stock !== 0 || item.total_warehouse_reserved !== 0) && (
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setWarehouseModalItem(item);
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.badgeWarehouse}>WH: {item.total_warehouse_stock} ▾</Text>
            </TouchableOpacity>
          )}
          {canSeeHpp && <Text style={styles.badgeHpp}>HPP: {formatCurrency(item.hpp)}</Text>}
          {/* DPP Hidden as requested */}
          <Text style={styles.badge}>Offline: {formatCurrency(item.hargajual)}</Text>
          <Text style={styles.badge}>Online: {formatCurrency(item.hargajual2)}</Text>
        </View>
      </View>
      {!selectionMode && !copyPickMode && (
        <View style={styles.cardActions}>
          {/* Kartu Stok info button */}
          <TouchableOpacity
            style={styles.infoBtn}
            onPress={() => openKartuStokInline(item)}
          >
            <Ionicons name="information-circle" size={22} color="#3b82f6" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.kebab} onPress={() => handleActionSheet(item)}>
            <Ionicons name="ellipsis-vertical" size={18} color="#6B7280" />
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
    );
  };

  const ListFooter = () => (
    <View style={{ paddingVertical: 12 }}>
      {loading && <ActivityIndicator />}
      {!loading && hasMore && (
        <TouchableOpacity style={styles.loadMore} onPress={() => fetchItems(false)}>
          <Text style={{ color: '#2563eb' }}>Load More</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  // Render per-platform row in sync result modal
  const renderPlatformRow = (p: SyncPlatformResult, idx: number) => {
    const warn = p.skipped || p.queued;
    const color = warn ? '#d97706' : p.success ? '#059669' : '#dc2626';
    const label = p.skipped ? 'Dilewati' : p.queued ? 'Antrian' : p.success ? 'Berhasil' : 'Gagal';
    return (
      <View key={idx} style={[styles.platformRow, p.success || warn ? styles.platformRowSuccess : styles.platformRowError]}>
        <View style={styles.platformRowLeft}>
          <View style={[styles.platformBadge, { backgroundColor: getPlatformColor(p.platform) }]}>
            <Text style={styles.platformBadgeText}>{p.platform}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.shopName} numberOfLines={1}>{p.shop_name || p.shop_id || '-'}</Text>
            {!p.success && !warn && p.error && (
              <Text style={styles.errorText} numberOfLines={4}>{p.error}</Text>
            )}
            {(p.warnings || []).map((w, i) => (
              <Text key={i} style={[styles.errorText, { color: '#b45309' }]} numberOfLines={3}>⚠️ {w}</Text>
            ))}
          </View>
        </View>
        <View style={[styles.statusBadge, p.success || warn ? styles.statusSuccess : styles.statusError]}>
          <Ionicons
            name={warn ? 'alert-circle' : p.success ? 'checkmark-circle' : 'close-circle'}
            size={18}
            color={color}
          />
          <Text style={[styles.statusText, { color }]}>{label}</Text>
        </View>
      </View>
    );
  };

  const getPlatformColor = (platform: string): string => {
    const colors: Record<string, string> = {
      SHOPEE: '#ee4d2d',
      TOKOPEDIA: '#42b549',
      LAZADA: '#0f146d',
      TIKTOK: '#010101',
      BLIBLI: '#0095da',
      ERROR: '#6b7280',
    };
    return colors[platform?.toUpperCase()] || '#6b7280';
  };

  // Calculate summary counts
  const successCount = syncResultData?.filter(p => p.success).length ?? 0;
  const failCount = syncResultData?.filter(p => !p.success).length ?? 0;

  return (
    <SafeAreaView style={styles.container}>
      {/* Header with Hamburger Menu */}
      <View style={styles.header}>
        {selectionMode ? (
          <TouchableOpacity style={styles.hamburgerButton} onPress={exitSelection}>
            <Ionicons name="close" size={28} color="#f59e0b" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.hamburgerButton}
            onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
          >
            <Ionicons name="menu" size={28} color="#f59e0b" />
          </TouchableOpacity>
        )}
        <Text style={styles.headerTitle}>{selectionMode ? `${selected.size} dipilih` : 'Barang'}</Text>
        <View style={styles.headerRight}>
          {selectionMode ? (
            <TouchableOpacity style={styles.headerBtn} onPress={toggleSelectAllLoaded}>
              <Text style={styles.headerBtnText}>{allLoadedSelected ? 'Batal Semua' : 'Pilih Semua'}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.headerBtn} onPress={() => startSelection()}>
              <Ionicons name="checkbox-outline" size={18} color="#f59e0b" />
              <Text style={styles.headerBtnText}>Pilih</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.searchBar}>
        <Ionicons name="search" size={18} color="#9CA3AF" />
        <TextInput
          style={styles.input}
          placeholder={`Search by ${searchBy}`}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => fetchItems(true)}
          returnKeyType="search"
        />
        <TouchableOpacity onPress={() => setSearchBy(prev => (prev === 'nama' ? 'sku' : 'nama'))}>
          <Text style={styles.toggle}>{searchBy.toUpperCase()}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => {/* open filter sheet */}}>
          <Ionicons name="filter" size={18} color="#9CA3AF" />
        </TouchableOpacity>
      </View>

      <View style={styles.sortBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortScrollContent}>
          {[
            { key: 'default', label: 'Default' },
            { key: 'terjual_desc', label: 'Terjual Terbanyak' },
            { key: 'terjual_asc', label: 'Terjual Tersedikit' },
            { key: 'stok_desc', label: 'Stok Terbanyak' },
          ].map((opt) => {
            const active = sortOption === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.sortChip, active && styles.sortChipActive]}
                onPress={() => setSortOption(opt.key as any)}
              >
                <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>{opt.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {copyPickMode && (
        <View style={styles.copyBanner}>
          <Ionicons name="copy-outline" size={20} color="#1D4ED8" />
          <Text style={styles.copyBannerText}>Ketuk produk yang ingin disalin (cari dulu bila perlu)</Text>
          <TouchableOpacity onPress={() => setCopyPickMode(false)}>
            <Text style={styles.copyBannerCancel}>Batal</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={items}
        keyExtractor={(it) => String(it.id)}
        renderItem={renderItem}
        extraData={{ selected, selectionMode, copyPickMode }}
        contentContainerStyle={selectionMode ? { paddingBottom: 90 } : undefined}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        onEndReachedThreshold={0.5}
        ListFooterComponent={<ListFooter />}
      />

      {!selectionMode && !copyPickMode && (
        <TouchableOpacity style={styles.fab} onPress={() => (canCreate ? pilihCaraTambah() : navigation.navigate('BarangEdit') /* tetap seperti sebelumnya bila izin tak terbaca */)}>
          <Ionicons name="add" size={28} color="#fff" />
        </TouchableOpacity>
      )}

      {/* Bilah aksi massal */}
      {selectionMode && (
        <View style={styles.bulkBar}>
          {selected.size === 0 ? (
            <Text style={styles.bulkHint}>Ketuk barang untuk memilih</Text>
          ) : bulkBusy ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, gap: 8 as any }}>
              <ActivityIndicator />
              <Text style={styles.bulkHint}>Memproses…</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bulkBarContent}>
              {canCreate && selected.size === 1 && (
                <BulkAction icon="copy-outline" label="Salin Produk" color="#1D4ED8" onPress={() => bukaSalin(selectedIds[0])} />
              )}
              {canUpdate && (
                <>
                  <BulkAction icon="pricetag-outline" label="Harga Offline" onPress={() => onPricePress('hargajual')} />
                  <BulkAction
                    icon={settingsLoaded && !syncPriceEnabled ? 'lock-closed-outline' : 'cloud-outline'}
                    label="Harga Online"
                    onPress={() => onPricePress('hargajual2')}
                  />
                  <BulkAction icon="create-outline" label="Edit Massal" onPress={() => setShowBulkEdit(true)} />
                  <BulkAction icon="sync-outline" label="Auto Sync On" color="#059669" onPress={() => handleBulkSyncStock(true)} />
                  <BulkAction icon="sync-outline" label="Auto Sync Off" color="#dc2626" onPress={() => handleBulkSyncStock(false)} />
                </>
              )}
              {canRak && <BulkAction icon="file-tray-stacked-outline" label="Rak" onPress={() => setShowBulkRak(true)} />}
              {canDelete && <BulkAction icon="trash-outline" label="Hapus" color="#dc2626" onPress={handleBulkDelete} />}
              {!canUpdate && !canRak && !canDelete && <Text style={styles.bulkHint}>Akun Anda tidak punya izin mengubah barang</Text>}
            </ScrollView>
          )}
        </View>
      )}

      {/* Modal aksi massal */}
      <BulkPriceModal
        visible={bulkPriceField !== null}
        field={bulkPriceField || 'hargajual'}
        ids={selectedIds}
        canSeeHpp={canSeeHpp}
        onClose={() => setBulkPriceField(null)}
        onDone={info => {
          setBulkPriceField(null);
          if (info.skipped > 0) {
            setSkipReport({ field: info.field, operation: info.operation, updated: info.updated, skippedCount: info.skipped, items: info.skippedItems });
          } else {
            Alert.alert(
              'Berhasil',
              `${info.updated} barang diubah.${info.field === 'hargajual2' ? ' Harga dikirim ke marketplace di latar belakang.' : ''}`
            );
          }
          afterBulkSuccess();
        }}
      />
      <BulkEditModal
        visible={showBulkEdit}
        ids={selectedIds}
        onlinePriceLocked={settingsLoaded && !syncPriceEnabled}
        onClose={() => setShowBulkEdit(false)}
        onDone={info => {
          setShowBulkEdit(false);
          Alert.alert('Berhasil', `${info.updated} barang diubah${info.failed > 0 ? `, ${info.failed} gagal` : ''}.`);
          afterBulkSuccess();
        }}
      />
      <BulkRakModal
        visible={showBulkRak}
        ids={selectedIds}
        onClose={() => setShowBulkRak(false)}
        onDone={info => {
          setShowBulkRak(false);
          Alert.alert('Berhasil', `${selectedIds.length} barang dipindahkan (${info.rakName}).`);
          afterBulkSuccess();
        }}
      />
      <BulkSkipReportModal
        visible={skipReport !== null}
        field={skipReport?.field || 'hargajual'}
        operation={skipReport?.operation || 'increase'}
        updated={skipReport?.updated || 0}
        skippedCount={skipReport?.skippedCount || 0}
        items={skipReport?.items || []}
        onClose={() => setSkipReport(null)}
      />

      {/* Action Sheet Modal */}
      <Modal
        visible={showActionSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowActionSheet(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setShowActionSheet(false)}>
          <View style={styles.actionSheet}>
            <View style={styles.actionSheetHandle} />
            <View style={styles.actionSheetHeader}>
              <Text style={styles.actionSheetTitle}>{selectedItem?.nama}</Text>
              <Text style={styles.actionSheetSubtitle}>SKU: {selectedItem?.sku}</Text>
            </View>
            
            {canCreate && (
              <TouchableOpacity
                style={styles.actionItem}
                onPress={() => {
                  if (selectedItem) {
                    setShowActionSheet(false);
                    bukaSalin(selectedItem.id);
                  }
                }}
              >
                <Ionicons name="copy-outline" size={22} color="#1D4ED8" />
                <Text style={styles.actionText}>Salin Produk (buat produk baru)</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity style={styles.actionItem} onPress={handleKartuStok}>
              <Ionicons name="receipt-outline" size={22} color="#2563eb" />
              <Text style={styles.actionText}>Kartu Stok</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionItem} onPress={handleOnline}>
              <Ionicons name="cloud-upload-outline" size={22} color="#059669" />
              <Text style={styles.actionText}>Online</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionItem}
              onPress={() => {
                if (selectedItem) {
                  setShowActionSheet(false);
                  setWarehouseModalItem(selectedItem);
                }
              }}
            >
              <Ionicons name="business-outline" size={22} color="#0284c7" />
              <Text style={styles.actionText}>Rincian Stok Warehouse</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionItem} onPress={handlePreOrder}>
              <Ionicons name="time-outline" size={22} color="#7c3aed" />
              <Text style={styles.actionText}>Pre Order</Text>
            </TouchableOpacity>

            {/* Sync button — only show if at least one sync setting is enabled */}
            {settingsLoaded && syncButtonLabel && (
              <TouchableOpacity style={styles.actionItem} onPress={handleSyncStock}>
                <Ionicons name="sync-outline" size={22} color="#d97706" />
                <Text style={styles.actionText}>{syncButtonLabel}</Text>
              </TouchableOpacity>
            )}

            {/* Show skeleton/loading while settings load */}
            {!settingsLoaded && (
              <View style={[styles.actionItem, { opacity: 0.4 }]}>
                <Ionicons name="sync-outline" size={22} color="#d97706" />
                <Text style={styles.actionText}>Sync...</Text>
              </View>
            )}

            <TouchableOpacity style={[styles.actionItem, styles.cancelItem]} onPress={() => setShowActionSheet(false)}>
              <Text style={styles.cancelText}>Batal</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* Sync Result Modal */}
      <Modal
        visible={showSyncResultModal}
        transparent
        animationType="slide"
        onRequestClose={() => !syncResultLoading && setShowSyncResultModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.syncResultSheet}>
            {/* Header */}
            <View style={styles.syncResultHeader}>
              <View style={styles.syncResultHeaderIcon}>
                <Ionicons name="sync" size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.syncResultTitle}>
                  {syncStockEnabled && syncPriceEnabled
                    ? 'Sync Stok & Harga'
                    : syncStockEnabled
                    ? 'Sync Stok'
                    : 'Sync Harga'}
                </Text>
                <Text style={styles.syncResultProductName} numberOfLines={1}>
                  {syncResultProductName}
                </Text>
              </View>
              {!syncResultLoading && (
                <TouchableOpacity onPress={() => setShowSyncResultModal(false)} style={styles.closeBtn}>
                  <Ionicons name="close" size={22} color="#6b7280" />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView style={styles.syncResultBody} showsVerticalScrollIndicator={false}>
              {/* Loading State */}
              {syncResultLoading && (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color="#f59e0b" />
                  <Text style={styles.loadingText}>Sedang sinkronisasi ke marketplace...</Text>
                </View>
              )}

              {/* Disabled State */}
              {!syncResultLoading && syncResultDisabled && (
                <View style={styles.disabledContainer}>
                  <Ionicons name="warning-outline" size={32} color="#d97706" />
                  <Text style={styles.disabledTitle}>Sync Stok Dinonaktifkan</Text>
                  <Text style={styles.disabledText}>{syncResultDisabledReason}</Text>
                </View>
              )}

              {/* Stock Sync Results */}
              {!syncResultLoading && !syncResultDisabled && syncStockEnabled && syncResultData !== null && (
                <View>
                  {/* Summary bar */}
                  {syncResultData.length > 0 && (
                    <View style={styles.summaryBar}>
                      <View style={styles.summaryItem}>
                        <Ionicons name="checkmark-circle" size={16} color="#059669" />
                        <Text style={[styles.summaryCount, { color: '#059669' }]}>{successCount} Berhasil</Text>
                      </View>
                      {failCount > 0 && (
                        <View style={styles.summaryItem}>
                          <Ionicons name="close-circle" size={16} color="#dc2626" />
                          <Text style={[styles.summaryCount, { color: '#dc2626' }]}>{failCount} Gagal</Text>
                        </View>
                      )}
                    </View>
                  )}

                  <Text style={styles.sectionLabel}>
                    {syncStockEnabled ? '📦 Hasil Sync Stok' : ''}
                  </Text>

                  {syncResultData.length === 0 ? (
                    <View style={styles.emptyContainer}>
                      <Ionicons name="storefront-outline" size={28} color="#9ca3af" />
                      <Text style={styles.emptyText}>Tidak ada marketplace yang terdaftar</Text>
                    </View>
                  ) : (
                    syncResultData.map((p, idx) => renderPlatformRow(p, idx))
                  )}
                </View>
              )}

              {/* Price Sync Result */}
              {!syncResultLoading && syncPriceEnabled && syncPriceResult !== null && (
                <View style={styles.priceResultSection}>
                  <Text style={styles.sectionLabel}>💰 Hasil Sync Harga (Harga Online)</Text>
                  {syncPriceResult.disabled ? (
                    <View style={styles.disabledContainer}>
                      <Ionicons name="warning-outline" size={32} color="#d97706" />
                      <Text style={styles.disabledTitle}>Sync Harga Dinonaktifkan</Text>
                      <Text style={styles.disabledText}>{syncPriceResult.error}</Text>
                    </View>
                  ) : syncPriceResult.platforms ? (
                    syncPriceResult.platforms.length === 0 ? (
                      <View style={styles.emptyContainer}>
                        <Ionicons name="storefront-outline" size={28} color="#9ca3af" />
                        <Text style={styles.emptyText}>Tidak ada marketplace yang terhubung, harga tidak dikirim</Text>
                      </View>
                    ) : (
                      syncPriceResult.platforms.map((p, idx) => renderPlatformRow(p, idx))
                    )
                  ) : (
                  <View style={[
                    styles.priceResultRow,
                    syncPriceResult.success ? styles.platformRowSuccess : styles.platformRowError,
                  ]}>
                    <View style={styles.platformRowLeft}>
                      <Ionicons
                        name={syncPriceResult.success ? 'checkmark-circle' : 'close-circle'}
                        size={22}
                        color={syncPriceResult.success ? '#059669' : '#dc2626'}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.shopName, { color: syncPriceResult.success ? '#059669' : '#dc2626' }]}>
                          {syncPriceResult.success ? 'Harga berhasil disinkronisasi ke semua marketplace' : 'Sync harga gagal'}
                        </Text>
                        {!syncPriceResult.success && syncPriceResult.error && (
                          <Text style={styles.errorText}>{syncPriceResult.error}</Text>
                        )}
                      </View>
                    </View>
                  </View>
                  )}
                </View>
              )}

              {/* Done state spacer */}
              {!syncResultLoading && <View style={{ height: 16 }} />}
            </ScrollView>

            {/* Footer */}
            {!syncResultLoading && (
              <TouchableOpacity
                style={styles.syncDoneBtn}
                onPress={() => setShowSyncResultModal(false)}
              >
                <Text style={styles.syncDoneBtnText}>Tutup</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* Online Product Management Modal */}
      <NewOnlineModal
        visible={showOnlineModal}
        productId={selectedItem?.id || null}
        onClose={() => setShowOnlineModal(false)}
      />

      {/* Kartu Stok Inline Modal */}
      <KartuStokModal
        visible={showKartuStok}
        itemId={kartuStokItemId}
        itemNama={kartuStokItemNama}
        onClose={() => setShowKartuStok(false)}
      />

      {/* Pre Order Pending Modal */}
      <WarehouseStockModal
        visible={Boolean(warehouseModalItem)}
        itemId={warehouseModalItem?.id || null}
        itemNama={warehouseModalItem?.nama}
        itemSku={warehouseModalItem?.sku}
        mainStock={warehouseModalItem?.stok}
        onClose={() => setWarehouseModalItem(null)}
      />

      <PreOrderBarangModal
        visible={showPreOrder}
        itemId={selectedItem?.id || null}
        itemNama={selectedItem?.nama}
        onClose={() => setShowPreOrder(false)}
        onOpenPreOrder={canOpenPreOrder ? handleOpenPreOrder : undefined}
        onOpenPreOrderMenu={canOpenPreOrder ? handleOpenPreOrderMenu : undefined}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  hamburgerButton: { padding: 5 },
  headerTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  headerRight: { minWidth: 38, alignItems: 'flex-end' },
  headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 as any, paddingVertical: 6, paddingHorizontal: 8 },
  headerBtnText: { color: '#f59e0b', fontWeight: '700', fontSize: 14 },
  cardSelected: { backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#f59e0b' },
  bulkBar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'white', borderTopWidth: 1, borderTopColor: '#e5e7eb', paddingBottom: 8, elevation: 8 },
  bulkBarContent: { paddingHorizontal: 8, paddingVertical: 8 },
  bulkAction: { alignItems: 'center', justifyContent: 'center', minWidth: 78, paddingHorizontal: 8, paddingVertical: 6, gap: 2 as any },
  bulkActionText: { fontSize: 11, fontWeight: '600' },
  copyBanner: { flexDirection: 'row', alignItems: 'center', gap: 8 as any, backgroundColor: '#EFF6FF', borderBottomWidth: 1, borderBottomColor: '#BFDBFE', paddingHorizontal: 12, paddingVertical: 10 },
  copyBannerText: { flex: 1, color: '#1E3A8A', fontSize: 13, fontWeight: '600' },
  copyBannerCancel: { color: '#DC2626', fontWeight: '700' },
  bulkHint: { textAlign: 'center', color: '#6b7280', fontSize: 13, paddingVertical: 14 },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8 as any, padding: 12, backgroundColor: 'white' },
  input: { flex: 1, paddingHorizontal: 8, height: 40 },
  toggle: { marginHorizontal: 8, color: '#6B7280', fontWeight: '600' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', marginHorizontal: 12, marginVertical: 6, padding: 12, borderRadius: 10, elevation: 2 },
  cardActions: { flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 as any },
  infoBtn: { padding: 4 },
  title: { fontSize: 16, fontWeight: '600', color: '#111827' },
  subtitle: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  row: { flexDirection: 'row', gap: 8 as any, marginTop: 6, flexWrap: 'wrap' },
  badge: { backgroundColor: '#eef2ff', color: '#3730a3', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, fontSize: 12 },
  badgeDpp: { backgroundColor: '#dbeafe', color: '#1e40af', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, fontSize: 12, fontWeight: '600' },
  badgeHpp: { backgroundColor: '#fef3c7', color: '#92400e', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, fontSize: 12, fontWeight: '600' },
  badgeTerjual: { backgroundColor: '#ffedd5', color: '#c2410c', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, fontSize: 12, fontWeight: '600' },
  badgeWarehouse: { backgroundColor: '#e0f2fe', color: '#0369a1', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline' },
  sortBar: { backgroundColor: 'white', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  sortScrollContent: { paddingHorizontal: 12, gap: 8 as any },
  sortChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16, backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#e5e7eb' },
  sortChipActive: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  sortChipText: { fontSize: 12, color: '#4b5563', fontWeight: '500' },
  sortChipTextActive: { color: '#b45309', fontWeight: '700' },
  kebab: { paddingHorizontal: 8, justifyContent: 'center' },
  loadMore: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 12 },
  fab: { position: 'absolute', bottom: 20, right: 20, width: 56, height: 56, borderRadius: 28, backgroundColor: '#f59e0b', alignItems: 'center', justifyContent: 'center', elevation: 4 },

  // Modal overlay
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },

  // Action Sheet
  actionSheet: { backgroundColor: 'white', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 28 },
  actionSheetHandle: { width: 36, height: 4, backgroundColor: '#d1d5db', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  actionSheetHeader: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  actionSheetTitle: { fontSize: 16, fontWeight: '600', color: '#111827' },
  actionSheetSubtitle: { fontSize: 12, color: '#6B7280', marginTop: 4 },
  actionItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 20, gap: 12 as any },
  actionText: { fontSize: 16, color: '#111827' },
  cancelItem: { borderTopWidth: 1, borderTopColor: '#e5e7eb', marginTop: 8 },
  cancelText: { fontSize: 16, color: '#dc2626', fontWeight: '600', textAlign: 'center', flex: 1 },

  // Sync Result Modal
  syncResultSheet: {
    backgroundColor: 'white',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
    paddingBottom: 8,
  },
  syncResultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
    gap: 12 as any,
  },
  syncResultHeaderIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncResultTitle: { fontSize: 15, fontWeight: '700', color: '#111827' },
  syncResultProductName: { fontSize: 12, color: '#6b7280', marginTop: 1 },
  closeBtn: { padding: 4 },
  syncResultBody: { padding: 16, flexGrow: 1 },

  // Loading
  loadingContainer: { alignItems: 'center', paddingVertical: 32, gap: 12 as any },
  loadingText: { fontSize: 14, color: '#6b7280', textAlign: 'center' },

  // Disabled
  disabledContainer: { alignItems: 'center', paddingVertical: 28, gap: 10 as any },
  disabledTitle: { fontSize: 15, fontWeight: '600', color: '#d97706' },
  disabledText: { fontSize: 13, color: '#6b7280', textAlign: 'center' },

  // Summary bar
  summaryBar: {
    flexDirection: 'row',
    gap: 16 as any,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  summaryItem: { flexDirection: 'row', alignItems: 'center', gap: 4 as any },
  summaryCount: { fontSize: 13, fontWeight: '600' },

  // Section label
  sectionLabel: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 8, marginTop: 4 },

  // Empty state
  emptyContainer: { alignItems: 'center', paddingVertical: 24, gap: 8 as any },
  emptyText: { fontSize: 13, color: '#9ca3af', textAlign: 'center' },

  // Platform row
  platformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: 1,
  },
  platformRowSuccess: { backgroundColor: '#f0fdf4', borderColor: '#bbf7d0' },
  platformRowError: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
  platformRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 as any, flex: 1 },
  platformBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    minWidth: 64,
    alignItems: 'center',
  },
  platformBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  shopName: { fontSize: 13, fontWeight: '500', color: '#111827' },
  errorText: { fontSize: 11, color: '#dc2626', marginTop: 2 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 3 as any, paddingLeft: 8 },
  statusSuccess: {},
  statusError: {},
  statusText: { fontSize: 12, fontWeight: '600' },

  // Price result
  priceResultSection: { marginTop: 16 },
  priceResultRow: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },

  // Done button
  syncDoneBtn: {
    marginHorizontal: 16,
    marginBottom: 16,
    marginTop: 8,
    backgroundColor: '#f59e0b',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  syncDoneBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
