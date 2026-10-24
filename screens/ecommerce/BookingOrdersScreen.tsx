import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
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
import { DrawerActions, useNavigation } from '@react-navigation/native';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';

type TKilatMatchCategory = 'PENDING' | 'MATCHED' | 'CANCELLED';

interface IKilatStoreInfo {
  id_ecommerce: number;
  shop_id: string;
  shop_name: string;
  platform: string;
}

interface IKilatStoreSummary extends IKilatStoreInfo {
  pending_qty: number;
  pending_booking_count: number;
  pending_sku_count: number;
  matched_qty: number;
  matched_booking_count: number;
  cancelled_qty: number;
  cancelled_booking_count: number;
  total_booking_count: number;
}

interface IKilatBookingItem {
  product_key: string;
  product_id: string;
  parent_id: string | null;
  nama: string;
  varian: string;
  sku: string;
  qty: number;
  price: number;
  image_url: string | null;
  bound_type: 'masterbarang' | 'bundling' | null;
  master_id: number | null;
  master_sku: string | null;
  master_nama: string | null;
  master_stok: number | null;
}

interface IKilatBookingRow {
  booking_sn: string;
  order_sn: string | null;
  id_ecommerce: number;
  shop_id: string;
  shop_name: string;
  platform: string;
  match_category: TKilatMatchCategory;
  status_label: string;
  stage_label: string;
  raw_booking_status: string;
  raw_match_status: string | null;
  no_resi: string | null;
  shipping_carrier: string;
  tanggal_order: string;
  tanggal_kirim: string | null;
  tanggal_update: string | null;
  ship_by_date: string | null;
  id_penjualan: number | null;
  penjualan_dibuat: boolean;
  retur_status: 'none' | 'pending' | 'approved' | 'rejected';
  total_qty: number;
  items: IKilatBookingItem[];
}

interface IKilatItemSummary {
  product_key: string;
  id_ecommerce: number;
  shop_id: string;
  shop_name: string;
  platform: string;
  product_id: string;
  parent_id: string | null;
  nama: string;
  varian: string;
  sku: string;
  image_url: string | null;
  bound_type: 'masterbarang' | 'bundling' | null;
  master_id: number | null;
  master_sku: string | null;
  master_nama: string | null;
  master_stok: number | null;
  pending_qty: number;
  pending_booking_count: number;
  matched_qty: number;
  matched_booking_count: number;
  cancelled_qty: number;
  cancelled_booking_count: number;
  total_qty: number;
  total_booking_count: number;
  last_booking_at: string | null;
}

interface IKilatMonitoringResult {
  date_range: { start_date: string; end_date: string };
  summary: {
    pending_qty: number;
    pending_booking_count: number;
    pending_sku_count: number;
    matched_qty: number;
    matched_booking_count: number;
    cancelled_qty: number;
    cancelled_booking_count: number;
    total_qty: number;
    total_booking_count: number;
  };
  all_stores: IKilatStoreInfo[];
  stores_summary: IKilatStoreSummary[];
  items_summary: IKilatItemSummary[];
  bookings: IKilatBookingRow[];
  api_warnings: string[];
  synced_at: string;
}

const EMPTY_SUMMARY = {
  pending_qty: 0,
  pending_booking_count: 0,
  pending_sku_count: 0,
  matched_qty: 0,
  matched_booking_count: 0,
  cancelled_qty: 0,
  cancelled_booking_count: 0,
  total_qty: 0,
  total_booking_count: 0,
};

function formatDateYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getRangeByDays(days: number): { start: string; end: string } {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  return { start: formatDateYMD(start), end: formatDateYMD(end) };
}

export default function BookingOrdersScreen(): React.JSX.Element {
  const navigation = useNavigation<any>();
  const { begin, isCurrent, invalidate } = useRequestGuard();

  const [selectedStoreId, setSelectedStoreId] = useState<string>('ALL');
  const [presetDays, setPresetDays] = useState<number>(30);
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  const [activeTab, setActiveTab] = useState<'items' | 'bookings'>('items');
  const [onlyPendingItems, setOnlyPendingItems] = useState<boolean>(true);
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'ALL' | TKilatMatchCategory>('ALL');
  const [drilldownItem, setDrilldownItem] = useState<IKilatItemSummary | null>(null);
  const [showStoreModal, setShowStoreModal] = useState<boolean>(false);

  const [data, setData] = useState<IKilatMonitoringResult | null>(null);
  const [storeSnapshots, setStoreSnapshots] = useState<Record<number, IKilatStoreSummary>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchMonitoring = useCallback(
    async (opts?: { forceRefresh?: boolean }) => {
      const requestId = begin();
      const isManual = !!opts?.forceRefresh;

      if (isManual) {
        setRefreshing(true);
      } else {
        setLoading(true);
        // Bersihkan data pilihan sebelumnya agar tidak tampil sesaat (Aturan 35)
        setData(prev =>
          prev
            ? {
                ...prev,
                summary: EMPTY_SUMMARY,
                stores_summary: [],
                items_summary: [],
                bookings: [],
                api_warnings: [],
              }
            : null
        );
      }

      try {
        const range = getRangeByDays(presetDays);
        const params: string[] = [
          `start_date=${encodeURIComponent(range.start)}`,
          `end_date=${encodeURIComponent(range.end)}`,
        ];
        if (selectedStoreId !== 'ALL') {
          params.push(`id_ecommerce=${encodeURIComponent(selectedStoreId)}`);
        }
        if (debouncedSearch) {
          params.push(`search=${encodeURIComponent(debouncedSearch)}`);
        }
        if (isManual) {
          params.push('refresh=1');
        }

        const res = await ApiService.get(`/api/booking-orders/kilat?${params.join('&')}`);
        if (!isCurrent(requestId)) return;

        if (res && res.status && res.data) {
          const payload: IKilatMonitoringResult = res.data;
          setData(payload);

          if (selectedStoreId === 'ALL') {
            const snap: Record<number, IKilatStoreSummary> = {};
            for (const st of payload.stores_summary || []) {
              snap[st.id_ecommerce] = st;
            }
            setStoreSnapshots(snap);
          } else if (payload.stores_summary?.length) {
            setStoreSnapshots(prev => {
              const next = { ...prev };
              for (const st of payload.stores_summary) {
                next[st.id_ecommerce] = st;
              }
              return next;
            });
          }
        } else {
          Alert.alert('Gagal Memuat', res?.message || 'Tidak dapat memuat data Pengiriman Kilat.');
        }
      } catch (err: any) {
        if (!isCurrent(requestId)) return;
        console.error('[BookingOrdersScreen] Error:', err);
        Alert.alert('Kendala Koneksi', 'Gagal terhubung ke server saat memuat Pengiriman Kilat.');
      } finally {
        if (isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [begin, isCurrent, presetDays, selectedStoreId, debouncedSearch]
  );

  useEffect(() => {
    fetchMonitoring();
  }, [fetchMonitoring]);

  useEffect(() => {
    setStoreSnapshots({});
    setDrilldownItem(null);
  }, [presetDays, debouncedSearch]);

  const handleSelectStore = (storeId: string) => {
    setShowStoreModal(false);
    if (storeId === selectedStoreId) return;
    invalidate();
    setDrilldownItem(null);
    setSelectedStoreId(storeId);
  };

  const handleSelectDays = (days: number) => {
    if (days === presetDays) return;
    invalidate();
    setPresetDays(days);
  };

  const allStores = data?.all_stores || [];
  const summary = data?.summary || EMPTY_SUMMARY;

  const selectedStoreLabel = useMemo(() => {
    if (selectedStoreId === 'ALL') return `Semua Toko (${allStores.length})`;
    const found = allStores.find(s => String(s.id_ecommerce) === selectedStoreId);
    return found ? found.shop_name : 'Pilih Toko';
  }, [selectedStoreId, allStores]);

  const pendingItemsCount = useMemo(
    () => (data?.items_summary || []).filter(i => i.pending_qty > 0).length,
    [data?.items_summary]
  );

  const visibleItems = useMemo(() => {
    const list = data?.items_summary || [];
    return onlyPendingItems ? list.filter(i => i.pending_qty > 0) : list;
  }, [data?.items_summary, onlyPendingItems]);

  const bookingsScoped = useMemo(() => {
    const list = data?.bookings || [];
    if (!drilldownItem) return list;
    return list.filter(b => b.items.some(it => it.product_key === drilldownItem.product_key));
  }, [data?.bookings, drilldownItem]);

  const bookingCounts = useMemo(() => {
    let pending = 0;
    let matched = 0;
    let cancelled = 0;
    for (const b of bookingsScoped) {
      if (b.match_category === 'PENDING') pending++;
      else if (b.match_category === 'MATCHED') matched++;
      else if (b.match_category === 'CANCELLED') cancelled++;
    }
    return { all: bookingsScoped.length, pending, matched, cancelled };
  }, [bookingsScoped]);

  const visibleBookings = useMemo(() => {
    if (bookingStatusFilter === 'ALL') return bookingsScoped;
    return bookingsScoped.filter(b => b.match_category === bookingStatusFilter);
  }, [bookingsScoped, bookingStatusFilter]);

  const getStatusStyle = (cat: TKilatMatchCategory) => {
    if (cat === 'PENDING') {
      return { bg: '#FEF3C7', border: '#FCD34D', fg: '#92400E', icon: 'hourglass-outline' as const };
    }
    if (cat === 'MATCHED') {
      return { bg: '#D1FAE5', border: '#6EE7B7', fg: '#065F46', icon: 'checkmark-circle-outline' as const };
    }
    return { bg: '#FFE4E6', border: '#FDA4AF', fg: '#9F1239', icon: 'close-circle-outline' as const };
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={24} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Booking Orders
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Stok & Status Pengiriman Kilat
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.syncBtn, (loading || refreshing) && { opacity: 0.65 }]}
          disabled={loading || refreshing}
          onPress={() => fetchMonitoring({ forceRefresh: true })}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="sync" size={16} color="#FFFFFF" />
          )}
          <Text style={styles.syncBtnText}>Sinkron</Text>
        </TouchableOpacity>
      </View>

      {/* Filter Bar */}
      <View style={styles.filterSection}>
        <View style={styles.filterTopRow}>
          <TouchableOpacity style={styles.storeSelector} onPress={() => setShowStoreModal(true)}>
            <Ionicons name="storefront-outline" size={16} color="#EA580C" />
            <Text style={styles.storeSelectorText} numberOfLines={1}>
              {selectedStoreLabel}
            </Text>
            <Ionicons name="chevron-down" size={15} color="#64748B" />
          </TouchableOpacity>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.daysRow}>
            {[7, 30, 60, 90].map(d => {
              const active = presetDays === d;
              return (
                <TouchableOpacity
                  key={d}
                  style={[styles.dayChip, active && styles.dayChipActive]}
                  onPress={() => handleSelectDays(d)}
                >
                  <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>{d}H</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari barang, SKU, variasi, Booking SN, Order SN..."
            placeholderTextColor="#94A3B8"
            value={searchInput}
            onChangeText={setSearchInput}
          />
          {searchInput.length > 0 && (
            <TouchableOpacity onPress={() => setSearchInput('')}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchMonitoring({ forceRefresh: true })}
            colors={['#EA580C']}
          />
        }
      >
        {/* Peringatan API */}
        {data?.api_warnings && data.api_warnings.length > 0 && (
          <View style={styles.warningBox}>
            <Ionicons name="warning-outline" size={18} color="#B45309" />
            <View style={{ flex: 1 }}>
              <Text style={styles.warningTitle}>
                Sebagian koneksi live Shopee terkendala (menampilkan data tersimpan):
              </Text>
              {data.api_warnings.map((w, idx) => (
                <Text key={idx} style={styles.warningItem}>
                  • {w}
                </Text>
              ))}
            </View>
          </View>
        )}

        {/* Strip Stok Pending per Toko */}
        {allStores.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.storePillsContainer}
          >
            <TouchableOpacity
              style={[styles.storePill, selectedStoreId === 'ALL' && styles.storePillActive]}
              onPress={() => handleSelectStore('ALL')}
            >
              <Text style={styles.storePillName}>Semua Toko ({allStores.length})</Text>
              <Text style={styles.storePillValue}>
                {selectedStoreId === 'ALL' ? `${summary.pending_qty} pcs pending` : 'Gabungan'}
              </Text>
            </TouchableOpacity>

            {allStores.map(st => {
              const isSel = selectedStoreId === String(st.id_ecommerce);
              const snap = storeSnapshots[st.id_ecommerce];
              return (
                <TouchableOpacity
                  key={st.id_ecommerce}
                  style={[styles.storePill, isSel && styles.storePillActive]}
                  onPress={() => handleSelectStore(String(st.id_ecommerce))}
                >
                  <Text style={styles.storePillName} numberOfLines={1}>
                    {st.shop_name}
                  </Text>
                  <Text
                    style={[
                      styles.storePillValue,
                      snap && snap.pending_qty === 0 ? { color: '#64748B' } : null,
                    ]}
                  >
                    {snap ? `${snap.pending_qty} pcs (${snap.pending_booking_count})` : 'Cek toko'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* 3 Kartu KPI */}
        <View style={styles.kpiRow}>
          <TouchableOpacity
            style={[styles.kpiCard, { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' }]}
            onPress={() => {
              setActiveTab('items');
              setOnlyPendingItems(true);
            }}
          >
            <Text style={[styles.kpiLabel, { color: '#92400E' }]}>Belum Match</Text>
            <Text style={[styles.kpiNumber, { color: '#B45309' }]}>
              {loading ? '...' : `${summary.pending_qty}`}
            </Text>
            <Text style={[styles.kpiSub, { color: '#78350F' }]}>
              pcs • {summary.pending_booking_count} booking
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.kpiCard, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}
            onPress={() => {
              setDrilldownItem(null);
              setBookingStatusFilter('MATCHED');
              setActiveTab('bookings');
            }}
          >
            <Text style={[styles.kpiLabel, { color: '#065F46' }]}>Sudah Match</Text>
            <Text style={[styles.kpiNumber, { color: '#047857' }]}>
              {loading ? '...' : `${summary.matched_qty}`}
            </Text>
            <Text style={[styles.kpiSub, { color: '#064E3B' }]}>
              pcs • {summary.matched_booking_count} booking
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.kpiCard, { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' }]}
            onPress={() => {
              setDrilldownItem(null);
              setBookingStatusFilter('CANCELLED');
              setActiveTab('bookings');
            }}
          >
            <Text style={[styles.kpiLabel, { color: '#9F1239' }]}>Batal</Text>
            <Text style={[styles.kpiNumber, { color: '#BE123C' }]}>
              {loading ? '...' : `${summary.cancelled_qty}`}
            </Text>
            <Text style={[styles.kpiSub, { color: '#881337' }]}>
              pcs • {summary.cancelled_booking_count} booking
            </Text>
          </TouchableOpacity>
        </View>

        {/* Tab Switcher (Opsi A) */}
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'items' && styles.tabBtnActiveOrange]}
            onPress={() => setActiveTab('items')}
          >
            <Text style={[styles.tabBtnText, activeTab === 'items' && styles.tabBtnTextActive]}>
              Stok Pending ({pendingItemsCount})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'bookings' && styles.tabBtnActiveDark]}
            onPress={() => setActiveTab('bookings')}
          >
            <Text style={[styles.tabBtnText, activeTab === 'bookings' && styles.tabBtnTextActive]}>
              Daftar Booking ({summary.total_booking_count})
            </Text>
          </TouchableOpacity>
        </View>

        {/* ==================== TAB 1: STOK BARANG PENDING ==================== */}
        {activeTab === 'items' && (
          <View>
            <View style={styles.subChipRow}>
              <TouchableOpacity
                style={[styles.filterChip, onlyPendingItems && styles.filterChipAmber]}
                onPress={() => setOnlyPendingItems(true)}
              >
                <Text
                  style={[styles.filterChipText, onlyPendingItems && { color: '#92400E', fontWeight: '700' }]}
                >
                  Masih Ada Sisa Pending ({pendingItemsCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.filterChip, !onlyPendingItems && styles.filterChipBlue]}
                onPress={() => setOnlyPendingItems(false)}
              >
                <Text
                  style={[styles.filterChipText, !onlyPendingItems && { color: '#075985', fontWeight: '700' }]}
                >
                  Semua Barang ({data?.items_summary?.length || 0})
                </Text>
              </TouchableOpacity>
            </View>

            {loading ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator size="large" color="#EA580C" />
                <Text style={styles.emptySub}>Memuat stok Pengiriman Kilat...</Text>
              </View>
            ) : visibleItems.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="cube-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>
                  {onlyPendingItems
                    ? 'Tidak ada barang yang masih tertahan di Pengiriman Kilat'
                    : 'Belum ada data barang Pengiriman Kilat'}
                </Text>
                <Text style={styles.emptySub}>
                  Tarik layar ke bawah atau tekan tombol Sinkron untuk mengambil status terbaru dari Shopee.
                </Text>
              </View>
            ) : (
              visibleItems.map(item => (
                <View key={item.product_key} style={styles.itemCard}>
                  <View style={styles.itemTopRow}>
                    {item.image_url ? (
                      <Image source={{ uri: item.image_url }} style={styles.itemThumb} />
                    ) : (
                      <View style={[styles.itemThumb, styles.itemThumbPlaceholder]}>
                        <Ionicons name="cube-outline" size={22} color="#94A3B8" />
                      </View>
                    )}

                    <View style={{ flex: 1 }}>
                      <View style={styles.storeTagRow}>
                        <Text style={styles.storeTag}>{item.shop_name}</Text>
                        {item.sku ? <Text style={styles.skuTag}>SKU: {item.sku}</Text> : null}
                      </View>
                      <Text style={styles.itemName} numberOfLines={2}>
                        {item.nama}
                      </Text>
                      {item.varian ? (
                        <Text style={styles.itemVarian}>Variasi: {item.varian}</Text>
                      ) : null}
                    </View>
                  </View>

                  {/* Info Binding Gudang */}
                  <View style={styles.bindingBox}>
                    {item.bound_type ? (
                      <View style={styles.bindingRow}>
                        <Ionicons name="link-outline" size={14} color="#166534" />
                        <Text style={styles.bindingTextBound} numberOfLines={1}>
                          {item.bound_type === 'bundling' ? 'Bundling' : 'Gudang'}:{' '}
                          {item.master_sku ? `[${item.master_sku}] ` : ''}
                          {item.master_nama}
                          {item.master_stok !== null ? ` • Stok: ${item.master_stok}` : ''}
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.bindingRow}>
                        <Ionicons name="unlink-outline" size={14} color="#64748B" />
                        <Text style={styles.bindingTextUnbound}>Belum ter-bind ke Master Barang</Text>
                      </View>
                    )}
                  </View>

                  {/* Breakdown Kuantitas */}
                  <View style={styles.qtyGrid}>
                    <View style={[styles.qtyBox, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                      <Text style={[styles.qtyBoxLabel, { color: '#92400E' }]}>Sisa Kilat</Text>
                      <Text style={[styles.qtyBoxVal, { color: '#B45309' }]}>{item.pending_qty} pcs</Text>
                      <Text style={styles.qtyBoxSub}>{item.pending_booking_count} booking</Text>
                    </View>

                    <View style={styles.qtyBox}>
                      <Text style={[styles.qtyBoxLabel, { color: '#065F46' }]}>Sudah Match</Text>
                      <Text style={[styles.qtyBoxVal, { color: '#047857' }]}>{item.matched_qty} pcs</Text>
                      <Text style={styles.qtyBoxSub}>{item.matched_booking_count} booking</Text>
                    </View>

                    <View style={styles.qtyBox}>
                      <Text style={[styles.qtyBoxLabel, { color: '#9F1239' }]}>Batal</Text>
                      <Text style={[styles.qtyBoxVal, { color: '#BE123C' }]}>{item.cancelled_qty} pcs</Text>
                      <Text style={styles.qtyBoxSub}>{item.cancelled_booking_count} booking</Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.drillBtn}
                    onPress={() => {
                      setDrilldownItem(item);
                      setBookingStatusFilter(item.pending_qty > 0 ? 'PENDING' : 'ALL');
                      setActiveTab('bookings');
                    }}
                  >
                    <Text style={styles.drillBtnText}>Lihat Daftar Booking Barang Ini</Text>
                    <Ionicons name="arrow-forward" size={14} color="#EA580C" />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}

        {/* ==================== TAB 2: DAFTAR BOOKING ORDER ==================== */}
        {activeTab === 'bookings' && (
          <View>
            {drilldownItem && (
              <View style={styles.drillBanner}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.drillBannerLabel}>Filter Barang Aktif:</Text>
                  <Text style={styles.drillBannerValue} numberOfLines={2}>
                    {drilldownItem.nama}
                    {drilldownItem.varian ? ` (${drilldownItem.varian})` : ''} • {drilldownItem.shop_name}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setDrilldownItem(null)} style={styles.drillClearBtn}>
                  <Text style={styles.drillClearText}>Reset</Text>
                </TouchableOpacity>
              </View>
            )}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.subChipRow}
            >
              {(
                [
                  { key: 'ALL', label: `Semua (${bookingCounts.all})` },
                  { key: 'PENDING', label: `Belum Match (${bookingCounts.pending})` },
                  { key: 'MATCHED', label: `Sudah Match (${bookingCounts.matched})` },
                  { key: 'CANCELLED', label: `Batal (${bookingCounts.cancelled})` },
                ] as const
              ).map(st => {
                const active = bookingStatusFilter === st.key;
                return (
                  <TouchableOpacity
                    key={st.key}
                    style={[styles.filterChip, active && styles.filterChipDark]}
                    onPress={() => setBookingStatusFilter(st.key)}
                  >
                    <Text style={[styles.filterChipText, active && { color: '#FFFFFF', fontWeight: '700' }]}>
                      {st.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {loading ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator size="large" color="#0F172A" />
                <Text style={styles.emptySub}>Memuat daftar Booking Order...</Text>
              </View>
            ) : visibleBookings.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="airplane-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Tidak ada Booking Order untuk filter ini</Text>
                <Text style={styles.emptySub}>Coba pilih tab status lain atau ubah periode hari.</Text>
              </View>
            ) : (
              visibleBookings.map(b => {
                const stStyle = getStatusStyle(b.match_category);
                return (
                  <View key={`${b.id_ecommerce}-${b.booking_sn}`} style={styles.bookingCard}>
                    <View style={styles.bookingHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bookingShop}>{b.shop_name}</Text>
                        <Text style={styles.bookingSn}>Booking: {b.booking_sn}</Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: stStyle.bg, borderColor: stStyle.border },
                        ]}
                      >
                        <Ionicons name={stStyle.icon} size={13} color={stStyle.fg} />
                        <Text style={[styles.statusBadgeText, { color: stStyle.fg }]}>{b.status_label}</Text>
                      </View>
                    </View>

                    <Text style={styles.stageText}>{b.stage_label}</Text>

                    <View style={styles.bookingMetaWrap}>
                      {b.order_sn ? (
                        <Text style={styles.orderSnMatch}>Order Match: {b.order_sn}</Text>
                      ) : null}
                      {b.no_resi ? <Text style={styles.metaLine}>Resi: {b.no_resi}</Text> : null}
                      <Text style={styles.metaLine}>
                        Kurir: {b.shipping_carrier} • {b.tanggal_order.slice(0, 16)}
                      </Text>
                    </View>

                    <View style={styles.bookingItemsList}>
                      {b.items.map((it, idx) => (
                        <View key={`${b.booking_sn}-${idx}`} style={styles.bookingItemRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.bookingItemName} numberOfLines={2}>
                              {it.nama}
                            </Text>
                            <Text style={styles.bookingItemSub}>
                              {[it.varian ? `Var: ${it.varian}` : '', it.sku ? `SKU: ${it.sku}` : '']
                                .filter(Boolean)
                                .join(' • ') || '-'}
                            </Text>
                          </View>
                          <View style={styles.bookingQtyPill}>
                            <Text style={styles.bookingQtyText}>x{it.qty}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* Modal Pemilih Toko */}
      <Modal visible={showStoreModal} transparent animationType="fade" onRequestClose={() => setShowStoreModal(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setShowStoreModal(false)}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Pilih Toko Shopee</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              <TouchableOpacity
                style={[styles.modalItem, selectedStoreId === 'ALL' && styles.modalItemActive]}
                onPress={() => handleSelectStore('ALL')}
              >
                <Text style={styles.modalItemTitle}>Semua Toko Shopee ({allStores.length})</Text>
                {selectedStoreId === 'ALL' && <Ionicons name="checkmark" size={18} color="#EA580C" />}
              </TouchableOpacity>
              {allStores.map(st => {
                const active = selectedStoreId === String(st.id_ecommerce);
                const snap = storeSnapshots[st.id_ecommerce];
                return (
                  <TouchableOpacity
                    key={st.id_ecommerce}
                    style={[styles.modalItem, active && styles.modalItemActive]}
                    onPress={() => handleSelectStore(String(st.id_ecommerce))}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modalItemTitle}>{st.shop_name}</Text>
                      {snap ? (
                        <Text style={styles.modalItemSub}>
                          Sisa kilat: {snap.pending_qty} pcs ({snap.pending_booking_count} booking)
                        </Text>
                      ) : null}
                    </View>
                    {active && <Ionicons name="checkmark" size={18} color="#EA580C" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  iconBtn: {
    padding: 4,
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  headerSub: {
    fontSize: 11,
    color: '#64748B',
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EA580C',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  syncBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  filterSection: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  filterTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  storeSelector: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#F8FAFC',
  },
  storeSelectorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
  },
  daysRow: {
    flexDirection: 'row',
    gap: 5,
  },
  dayChip: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  dayChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  dayChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  dayChipTextActive: {
    color: '#FFFFFF',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#F8FAFC',
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    paddingVertical: 2,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 32,
  },
  warningBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  warningTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  warningItem: {
    fontSize: 11,
    color: '#B45309',
    marginTop: 2,
  },
  storePillsContainer: {
    gap: 8,
    paddingBottom: 12,
  },
  storePill: {
    minWidth: 140,
    maxWidth: 190,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  storePillActive: {
    borderColor: '#EA580C',
    borderWidth: 1.5,
    backgroundColor: '#FFF7ED',
  },
  storePillName: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  storePillValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#C2410C',
    marginTop: 2,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  kpiCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  kpiNumber: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 3,
  },
  kpiSub: {
    fontSize: 10,
    marginTop: 2,
  },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
  },
  tabBtnActiveOrange: {
    backgroundColor: '#EA580C',
    borderColor: '#EA580C',
  },
  tabBtnActiveDark: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  tabBtnTextActive: {
    color: '#FFFFFF',
  },
  subChipRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#E2E8F0',
  },
  filterChipAmber: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  filterChipBlue: {
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#38BDF8',
  },
  filterChipDark: {
    backgroundColor: '#0F172A',
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    textAlign: 'center',
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 6,
  },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 10,
  },
  itemTopRow: {
    flexDirection: 'row',
    gap: 10,
  },
  itemThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  itemThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  storeTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 2,
  },
  storeTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#EA580C',
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  skuTag: {
    fontSize: 10,
    fontWeight: '600',
    color: '#475569',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  itemName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  itemVarian: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1D4ED8',
    marginTop: 2,
  },
  bindingBox: {
    marginTop: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
  },
  bindingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  bindingTextBound: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#166534',
  },
  bindingTextUnbound: {
    fontSize: 11,
    color: '#64748B',
  },
  qtyGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  qtyBox: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  qtyBoxLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  qtyBoxVal: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  qtyBoxSub: {
    fontSize: 10,
    color: '#64748B',
  },
  drillBtn: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  drillBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
  },
  drillBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  drillBannerLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  drillBannerValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1E3A8A',
  },
  drillClearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#DBEAFE',
  },
  drillClearText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E40AF',
  },
  bookingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 10,
  },
  bookingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  bookingShop: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA580C',
  },
  bookingSn: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 1,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stageText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 4,
  },
  bookingMetaWrap: {
    marginTop: 6,
    gap: 2,
  },
  orderSnMatch: {
    fontSize: 12,
    fontWeight: '700',
    color: '#047857',
  },
  metaLine: {
    fontSize: 11,
    color: '#475569',
  },
  bookingItemsList: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 6,
  },
  bookingItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bookingItemName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
  },
  bookingItemSub: {
    fontSize: 10,
    color: '#64748B',
  },
  bookingQtyPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  bookingQtyText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 10,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalItemActive: {
    backgroundColor: '#FFF7ED',
  },
  modalItemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  modalItemSub: {
    fontSize: 11,
    color: '#C2410C',
    marginTop: 2,
  },
});
