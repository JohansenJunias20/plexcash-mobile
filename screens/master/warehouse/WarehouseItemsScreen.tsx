import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useAuth } from '../../../context/AuthContext';
import { useAccess } from '../../../context/AccessContext';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import WarehousePricesModal from './WarehousePricesModal';
import WarehouseSetHppModal from './WarehouseSetHppModal';
import {
  WarehouseStockItem,
  WarehouseType,
  filterWarehouseItems,
  formatRupiah,
  normalizeWarehouseItem,
  summarizeWarehouseItems,
} from './types';

const ADMIN_EMAILS = ['johansen.junias17@gmail.com'];

interface RouteParams {
  warehouseId: number;
  warehouseName: string;
  warehouseType?: WarehouseType;
  shopName?: string;
}

export default function WarehouseItemsScreen(): React.JSX.Element {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { access, role } = useAccess();

  const params = (route.params || {}) as RouteParams;
  const warehouseId = Number(params.warehouseId) || 0;
  const warehouseName = String(params.warehouseName || `Gudang #${warehouseId}`);
  const warehouseType = params.warehouseType || 'CUSTOM';
  const shopName = params.shopName;

  const userEmail = ((user as any)?.email || '').toLowerCase();
  const isDeveloper = ADMIN_EMAILS.includes(userEmail);
  const isAdminRole = isDeveloper || role === 'admin';
  const canCreate = isAdminRole || !access.actions || !!access.actions.create;
  const canSeeHpp = isAdminRole || !!access?.master?.show_hpp;

  const itemsGuard = useRequestGuard();

  const [items, setItems] = useState<WarehouseStockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyNonzero, setOnlyNonzero] = useState(true);

  const [pricesModalItem, setPricesModalItem] = useState<WarehouseStockItem | null>(null);
  const [setHppItem, setSetHppItem] = useState<WarehouseStockItem | null>(null);
  const [syncingSkuId, setSyncingSkuId] = useState<number | null>(null);

  const fetchItems = useCallback(
    async (silent = false) => {
      if (!warehouseId) return;
      const requestId = itemsGuard.begin();
      if (!silent) {
        setLoading(true);
      }
      try {
        const endpoint = `/get/warehouse/${warehouseId}/items${
          onlyNonzero ? '?nonzero=1' : ''
        }`;
        const res = await ApiService.get(endpoint);
        if (!itemsGuard.isCurrent(requestId)) return;

        if (res?.status && Array.isArray(res.data)) {
          setItems(res.data.map(normalizeWarehouseItem));
        } else {
          setItems([]);
          if (res?.reason) {
            Alert.alert('Gagal Memuat', res.reason);
          }
        }
      } catch (e: any) {
        if (!itemsGuard.isCurrent(requestId)) return;
        console.error('[WarehouseItems] Error fetching items:', e);
        if (!silent) {
          Alert.alert('Error', 'Gagal memuat daftar barang di gudang');
        }
      } finally {
        if (itemsGuard.isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [warehouseId, onlyNonzero, itemsGuard]
  );

  // Kosongkan data lama saat gudang berubah agar tidak tampil data gudang sebelumnya (Rule 35)
  useEffect(() => {
    setItems([]);
  }, [warehouseId]);

  useEffect(() => {
    fetchItems(false);
    return () => {
      itemsGuard.invalidate();
    };
  }, [fetchItems, itemsGuard]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchItems(true);
  };

  const filtered = useMemo(
    () => filterWarehouseItems(items, query),
    [items, query]
  );

  const summary = useMemo(() => summarizeWarehouseItems(filtered), [filtered]);

  const openKartuStok = (item: WarehouseStockItem) => {
    navigation.navigate('WarehouseKartuStok', {
      warehouseId,
      warehouseName,
      itemId: item.id,
      itemSku: item.sku,
      itemNama: item.nama || item.sku,
      itemMerk: item.merk,
      onHand: item.on_hand,
      reserved: item.reserved,
      available: item.available,
    });
  };

  const handleSyncKartuStok = (item: WarehouseStockItem) => {
    Alert.alert(
      'Sinkronkan Kartu Stok',
      `Sesuaikan histori Kartu Stok "${item.nama || item.sku}" agar cocok dengan On Hand (${item.on_hand})?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Sinkronkan',
          onPress: async () => {
            try {
              setSyncingSkuId(item.id);
              const res = await ApiService.post('/warehouse/stock/adjust-kartu-stok', {
                warehouse_id: warehouseId,
                sku_id: item.id,
              });
              if (res?.status) {
                const detailMsg = res.adjusted
                  ? `${res.message}\n(Kartu stok: ${res.kartu_stok_sebelum} → ${res.kartu_stok_sesudah})`
                  : res.message;
                Alert.alert('Info Sinkronisasi', detailMsg || 'Selesai');
              } else {
                Alert.alert('Gagal', res?.reason || 'Gagal sinkronisasi kartu stok');
              }
            } catch (e: any) {
              Alert.alert('Error', e?.message || 'Gagal sinkronisasi kartu stok');
            } finally {
              setSyncingSkuId(null);
            }
          },
        },
      ]
    );
  };

  const renderItem = ({ item }: { item: WarehouseStockItem }) => {
    const grosirCount = item.grosir_levels?.length || 0;
    const isSyncing = syncingSkuId === item.id;

    return (
      <View style={styles.card}>
        {/* Baris atas: SKU + Merk + Badge Grosir */}
        <View style={styles.topMetaRow}>
          <View style={styles.skuChip}>
            <Text style={styles.skuText}>{item.sku || `ID-${item.id}`}</Text>
          </View>
          {!!item.merk && (
            <Text style={styles.merkText} numberOfLines={1}>
              {item.merk}
            </Text>
          )}
          {grosirCount > 0 && (
            <View style={styles.grosirBadge}>
              <Text style={styles.grosirBadgeText}>Grosir ({grosirCount})</Text>
            </View>
          )}
        </View>

        <Text style={styles.itemName} numberOfLines={2}>
          {item.nama || '(Tanpa Nama)'}
        </Text>

        {/* Grid Stok: On Hand / Reserved / Available */}
        <View style={styles.stockGrid}>
          <View style={styles.stockBox}>
            <Text style={styles.stockLabel}>On Hand</Text>
            <Text
              style={[
                styles.stockVal,
                item.on_hand < 0 && { color: '#dc2626' },
              ]}
            >
              {item.on_hand.toLocaleString('id-ID')}
            </Text>
          </View>
          <View style={styles.stockSep} />
          <View style={styles.stockBox}>
            <Text style={styles.stockLabel}>Reserved</Text>
            <Text
              style={[
                styles.stockVal,
                item.reserved > 0 ? { color: '#d97706' } : { color: '#6b7280' },
              ]}
            >
              {item.reserved.toLocaleString('id-ID')}
            </Text>
          </View>
          <View style={styles.stockSep} />
          <View style={styles.stockBox}>
            <Text style={styles.stockLabel}>Tersedia</Text>
            <Text style={[styles.stockVal, { color: '#059669' }]}>
              {item.available.toLocaleString('id-ID')}
            </Text>
          </View>
        </View>

        {/* Baris Harga Jual & HPP */}
        <View style={styles.priceInfoRow}>
          <View style={styles.priceInfoCol}>
            <Text style={styles.priceLabel}>Harga Jual Gudang</Text>
            <Text style={styles.priceValue}>
              {item.harga_jual !== null && item.harga_jual > 0
                ? formatRupiah(item.harga_jual)
                : '-'}
            </Text>
          </View>

          {canSeeHpp && (
            <View style={styles.priceInfoCol}>
              <Text style={styles.priceLabel}>HPP Gudang</Text>
              {item.hpp !== null && item.hpp !== undefined ? (
                <View style={styles.hppValRow}>
                  <Text style={styles.hppValue}>{formatRupiah(item.hpp)}</Text>
                  {item.hpp_manual_override && (
                    <View style={styles.manualChip}>
                      <Text style={styles.manualChipText}>MANUAL</Text>
                    </View>
                  )}
                </View>
              ) : (
                <Text style={styles.masterHppFallback}>
                  {formatRupiah(item.master_hpp)} (Master)
                </Text>
              )}
            </View>
          )}
        </View>

        {/* Tombol Aksi */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.actionBtn, styles.actionBtnPrimary]}
            onPress={() => openKartuStok(item)}
          >
            <Ionicons name="reader-outline" size={15} color="#b45309" />
            <Text style={styles.actionBtnPrimaryText}>Kartu Stok</Text>
          </TouchableOpacity>

          {canCreate && (
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => setPricesModalItem(item)}
            >
              <Ionicons name="pricetag-outline" size={15} color="#374151" />
              <Text style={styles.actionBtnText}>Harga</Text>
            </TouchableOpacity>
          )}

          {canSeeHpp && canCreate && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionBtnBlue]}
              onPress={() => setSetHppItem(item)}
            >
              <Ionicons name="cash-outline" size={15} color="#1d4ed8" />
              <Text style={styles.actionBtnBlueText}>Set HPP</Text>
            </TouchableOpacity>
          )}

          {isDeveloper && (
            <TouchableOpacity
              style={styles.syncIconBtn}
              onPress={() => handleSyncKartuStok(item)}
              disabled={isSyncing}
            >
              {isSyncing ? (
                <ActivityIndicator size="small" color="#d97706" />
              ) : (
                <Ionicons name="sync-outline" size={16} color="#d97706" />
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={24} color="#111827" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {warehouseName}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {warehouseType === 'SHOPEE_BOOKING_PENDING'
              ? 'Shopee Booking'
              : 'Gudang Custom'}
            {shopName ? ` • ${shopName}` : ''}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => fetchItems(false)}
          disabled={loading}
        >
          <Ionicons name="refresh" size={21} color="#374151" />
        </TouchableOpacity>
      </View>

      {/* Summary Strip */}
      <View style={styles.summaryStrip}>
        <View style={styles.summaryCell}>
          <Text style={styles.summaryNum}>
            {summary.totalSkus.toLocaleString('id-ID')}
          </Text>
          <Text style={styles.summaryLbl}>SKU</Text>
        </View>
        <View style={styles.summarySep} />
        <View style={styles.summaryCell}>
          <Text style={styles.summaryNum}>
            {summary.totalOnHand.toLocaleString('id-ID')}
          </Text>
          <Text style={styles.summaryLbl}>On Hand</Text>
        </View>
        <View style={styles.summarySep} />
        <View style={styles.summaryCell}>
          <Text style={[styles.summaryNum, { color: '#d97706' }]}>
            {summary.totalReserved.toLocaleString('id-ID')}
          </Text>
          <Text style={styles.summaryLbl}>Reserved</Text>
        </View>
        <View style={styles.summarySep} />
        <View style={styles.summaryCell}>
          <Text style={[styles.summaryNum, { color: '#059669' }]}>
            {summary.totalAvailable.toLocaleString('id-ID')}
          </Text>
          <Text style={styles.summaryLbl}>Tersedia</Text>
        </View>
      </View>

      {/* Search & Filter */}
      <View style={styles.filterBar}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#9ca3af" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari SKU, nama barang, atau merk..."
            placeholderTextColor="#9ca3af"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.chipsRow}>
          <TouchableOpacity
            style={[styles.chip, onlyNonzero && styles.chipActive]}
            onPress={() => setOnlyNonzero(true)}
          >
            <Text style={[styles.chipText, onlyNonzero && styles.chipTextActive]}>
              Ada Stok
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.chip, !onlyNonzero && styles.chipActive]}
            onPress={() => setOnlyNonzero(false)}
          >
            <Text style={[styles.chipText, !onlyNonzero && styles.chipTextActive]}>
              Semua Barang
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#f59e0b" />
          <Text style={styles.stateText}>Memuat stok gudang...</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(it, idx) => `${it.id}-${idx}`}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom + 24, 32) },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#f59e0b']}
              tintColor="#f59e0b"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="cube-outline" size={46} color="#d1d5db" />
              <Text style={styles.emptyTitle}>
                {query ? 'Barang tidak ditemukan' : 'Tidak ada barang berstok'}
              </Text>
              <Text style={styles.emptySub}>
                {query
                  ? 'Tidak ada SKU atau nama barang yang cocok dengan pencarian.'
                  : onlyNonzero
                  ? 'Belum ada barang dengan stok aktif di gudang ini. Pilih tab "Semua Barang" untuk melihat barang bersaldo 0.'
                  : 'Belum ada data barang yang terdaftar di gudang ini.'}
              </Text>
            </View>
          }
        />
      )}

      <WarehousePricesModal
        visible={Boolean(pricesModalItem)}
        item={pricesModalItem}
        warehouseId={warehouseId}
        warehouseName={warehouseName}
        canSeeHpp={canSeeHpp}
        onClose={() => setPricesModalItem(null)}
        onSaved={() => fetchItems(true)}
      />

      <WarehouseSetHppModal
        visible={Boolean(setHppItem)}
        item={setHppItem}
        warehouseId={warehouseId}
        warehouseName={warehouseName}
        onClose={() => setSetHppItem(null)}
        onSaved={() => fetchItems(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f3f4f6',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  headerBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  headerSub: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 1,
  },
  summaryStrip: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  summaryCell: {
    flex: 1,
    alignItems: 'center',
  },
  summarySep: {
    width: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 2,
  },
  summaryNum: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  summaryLbl: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 1,
  },
  filterBar: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f3f4f6',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#111827',
    paddingVertical: 4,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  chipActive: {
    backgroundColor: '#fffbeb',
    borderColor: '#f59e0b',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4b5563',
  },
  chipTextActive: {
    color: '#b45309',
  },
  listContent: {
    padding: 12,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 13,
    marginBottom: 11,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  skuChip: {
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  skuText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730a3',
  },
  merkText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6b7280',
    maxWidth: 140,
  },
  grosirBadge: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  grosirBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    lineHeight: 20,
  },
  stockGrid: {
    flexDirection: 'row',
    marginTop: 10,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#f3f4f6',
  },
  stockBox: {
    flex: 1,
    alignItems: 'center',
  },
  stockSep: {
    width: 1,
    backgroundColor: '#e5e7eb',
  },
  stockLabel: {
    fontSize: 10,
    color: '#6b7280',
  },
  stockVal: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  priceInfoRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  priceInfoCol: {
    flex: 1,
  },
  priceLabel: {
    fontSize: 11,
    color: '#6b7280',
  },
  priceValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  hppValRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 2,
  },
  hppValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  manualChip: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  manualChipText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#b45309',
  },
  masterHppFallback: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 12,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  actionBtnPrimary: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  actionBtnPrimaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#b45309',
  },
  actionBtnBlue: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  actionBtnBlueText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  syncIconBtn: {
    width: 34,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateText: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 8,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 56,
    paddingHorizontal: 26,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#374151',
    marginTop: 12,
  },
  emptySub: {
    fontSize: 13,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
});
