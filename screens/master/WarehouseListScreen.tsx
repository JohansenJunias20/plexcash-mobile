import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { DrawerActions, useFocusEffect, useNavigation } from '@react-navigation/native';
import ApiService from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useAccess } from '../../context/AccessContext';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import WarehouseFormModal from './warehouse/WarehouseFormModal';
import WarehouseKartuStokGlobalModal from './warehouse/WarehouseKartuStokGlobalModal';
import {
  EcommerceShop,
  WarehouseRecord,
  WarehouseType,
  filterWarehouses,
  normalizeWarehouse,
  summarizeWarehouses,
} from './warehouse/types';

const ADMIN_EMAILS = ['johansen.junias17@gmail.com'];

export default function WarehouseListScreen(): React.JSX.Element {
  const navigation = useNavigation<any>();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { access, role } = useAccess();

  const isAdminRole =
    ADMIN_EMAILS.includes(((user as any)?.email || '').toLowerCase()) || role === 'admin';
  const canCreate = isAdminRole || !access.actions || !!access.actions.create;
  const canUpdate = isAdminRole || !access.actions || !!access.actions.update;
  const canDelete = isAdminRole || !access.actions || !!access.actions.delete;

  const warehouseGuard = useRequestGuard();
  const shopsGuard = useRequestGuard();
  const hasLoadedOnceRef = useRef(false);

  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [shops, setShops] = useState<EcommerceShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | WarehouseType>('ALL');

  const [globalWarehouse, setGlobalWarehouse] = useState<WarehouseRecord | null>(null); // Kartu Stok Global
  const [formVisible, setFormVisible] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseRecord | null>(null);
  const [submittingForm, setSubmittingForm] = useState(false);

  const fetchWarehouses = useCallback(
    async (silent = false) => {
      const requestId = warehouseGuard.begin();
      if (!silent) setLoading(true);
      try {
        const res = await ApiService.get('/get/warehouse');
        if (!warehouseGuard.isCurrent(requestId)) return;
        if (res?.status && Array.isArray(res.data)) {
          setWarehouses(res.data.map(normalizeWarehouse));
        } else {
          setWarehouses([]);
          if (res?.reason) {
            Alert.alert('Gagal Memuat', res.reason);
          }
        }
      } catch (e: any) {
        if (!warehouseGuard.isCurrent(requestId)) return;
        console.error('[WarehouseList] Error fetching warehouses:', e);
        if (!silent) {
          Alert.alert('Error', 'Gagal memuat daftar gudang');
        }
      } finally {
        if (warehouseGuard.isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
          hasLoadedOnceRef.current = true;
        }
      }
    },
    [warehouseGuard]
  );

  const fetchShops = useCallback(async () => {
    const requestId = shopsGuard.begin();
    try {
      const res = await ApiService.get('/get/ecommerce');
      if (!shopsGuard.isCurrent(requestId)) return;
      if (res?.status && Array.isArray(res.data)) {
        setShops(
          res.data.map((s: any) => ({
            id: Number(s.id) || 0,
            name: String(s.name || ''),
            platform: String(s.platform || ''),
            shop_id: s.shop_id ? String(s.shop_id) : undefined,
          }))
        );
      }
    } catch (e) {
      if (!shopsGuard.isCurrent(requestId)) return;
      console.warn('[WarehouseList] Failed to fetch ecommerce shops:', e);
    }
  }, [shopsGuard]);

  useEffect(() => {
    fetchWarehouses(false);
    fetchShops();
    return () => {
      warehouseGuard.invalidate();
      shopsGuard.invalidate();
    };
  }, [fetchWarehouses, fetchShops, warehouseGuard, shopsGuard]);

  useFocusEffect(
    useCallback(() => {
      if (hasLoadedOnceRef.current) {
        fetchWarehouses(true);
      }
    }, [fetchWarehouses])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchWarehouses(true);
    fetchShops();
  };

  const filtered = useMemo(
    () => filterWarehouses(warehouses, query, typeFilter),
    [warehouses, query, typeFilter]
  );

  const summary = useMemo(() => summarizeWarehouses(warehouses), [warehouses]);

  const openCreateModal = () => {
    if (!canCreate) {
      Alert.alert('Izin Ditolak', 'Akun Anda tidak memiliki izin membuat gudang baru.');
      return;
    }
    setEditingWarehouse(null);
    setFormVisible(true);
  };

  const openEditModal = (wh: WarehouseRecord) => {
    if (!canUpdate) {
      Alert.alert('Izin Ditolak', 'Akun Anda tidak memiliki izin mengubah gudang.');
      return;
    }
    setEditingWarehouse(wh);
    setFormVisible(true);
  };

  const handleSubmitForm = async (payload: {
    name: string;
    type: WarehouseType;
    shop_id: number | null;
    is_active: boolean;
  }) => {
    try {
      setSubmittingForm(true);
      if (editingWarehouse) {
        const res = await ApiService.patch('/warehouse', {
          id: editingWarehouse.id,
          ...payload,
        });
        if (res?.status) {
          setFormVisible(false);
          setEditingWarehouse(null);
          fetchWarehouses(true);
          Alert.alert('Sukses', 'Data gudang berhasil diperbarui');
        } else {
          Alert.alert('Gagal', res?.reason || 'Gagal memperbarui gudang');
        }
      } else {
        const res = await ApiService.post('/warehouse', payload);
        if (res?.status) {
          setFormVisible(false);
          fetchWarehouses(true);
          Alert.alert('Sukses', 'Gudang baru berhasil dibuat');
        } else {
          Alert.alert('Gagal', res?.reason || 'Gagal membuat gudang baru');
        }
      }
    } catch (e: any) {
      const msg =
        e?.message === 'Forbidden'
          ? 'Akun Anda tidak memiliki izin untuk aksi ini'
          : e?.message || 'Terjadi kesalahan jaringan';
      Alert.alert('Error', msg);
    } finally {
      setSubmittingForm(false);
    }
  };

  const confirmDelete = (wh: WarehouseRecord) => {
    if (!canDelete) {
      Alert.alert('Izin Ditolak', 'Akun Anda tidak memiliki izin menghapus gudang.');
      return;
    }

    const stockWarning =
      wh.total_skus > 0 || wh.total_on_hand > 0
        ? `\n\nPeringatan: Gudang ini masih memiliki ${wh.total_skus} SKU (${wh.total_on_hand} unit). Kosongkan/pindahkan stok terlebih dahulu sebelum menghapus.`
        : '';

    Alert.alert(
      'Hapus Gudang',
      `Yakin ingin menghapus gudang "${wh.name}"?${stockWarning}`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await ApiService.delete('/warehouse', { id: wh.id });
              if (res?.status) {
                fetchWarehouses(true);
                Alert.alert('Sukses', 'Gudang berhasil dihapus');
              } else {
                Alert.alert('Gagal Menghapus', res?.reason || 'Gagal menghapus gudang');
              }
            } catch (e: any) {
              const msg =
                e?.message === 'Forbidden'
                  ? 'Akun Anda tidak memiliki izin menghapus gudang'
                  : e?.message || 'Terjadi kesalahan saat menghapus gudang';
              Alert.alert('Error', msg);
            }
          },
        },
      ]
    );
  };

  const openWarehouseItems = (wh: WarehouseRecord) => {
    navigation.navigate('WarehouseItems', {
      warehouseId: wh.id,
      warehouseName: wh.name,
      warehouseType: wh.type,
      shopName: wh.shop_name || undefined,
    });
  };

  const renderItem = ({ item }: { item: WarehouseRecord }) => {
    const isBooking = item.type === 'SHOPEE_BOOKING_PENDING';
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.82}
        onPress={() => openWarehouseItems(item)}
      >
        <View style={styles.cardTopRow}>
          <View style={[styles.iconWrap, isBooking && styles.iconWrapBooking]}>
            <Ionicons
              name={isBooking ? 'airplane' : 'business'}
              size={20}
              color={isBooking ? '#d97706' : '#2563eb'}
            />
          </View>

          <View style={{ flex: 1 }}>
            <View style={styles.nameRow}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.idText}>#{item.id}</Text>
            </View>

            <View style={styles.badgesRow}>
              <View style={[styles.typeBadge, isBooking && styles.typeBadgeBooking]}>
                <Text
                  style={[
                    styles.typeBadgeText,
                    isBooking && styles.typeBadgeTextBooking,
                  ]}
                >
                  {isBooking ? 'Shopee Booking' : 'Custom'}
                </Text>
              </View>

              <View
                style={[
                  styles.activeBadge,
                  !item.is_active && styles.inactiveBadge,
                ]}
              >
                <Text
                  style={[
                    styles.activeBadgeText,
                    !item.is_active && styles.inactiveBadgeText,
                  ]}
                >
                  {item.is_active ? 'Aktif' : 'Nonaktif'}
                </Text>
              </View>

              {!!item.shop_name && (
                <View style={styles.shopBadge}>
                  <Ionicons name="storefront-outline" size={11} color="#4b5563" />
                  <Text style={styles.shopBadgeText} numberOfLines={1}>
                    {item.shop_name}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        <View style={styles.metricsRow}>
          <View style={styles.metricCell}>
            <Text style={styles.metricLabel}>SKU Berstok</Text>
            <Text style={styles.metricValue}>
              {item.total_skus.toLocaleString('id-ID')}
            </Text>
          </View>
          <View style={styles.metricDivider} />
          <View style={styles.metricCell}>
            <Text style={styles.metricLabel}>Total Stok (On Hand)</Text>
            <Text style={[styles.metricValue, styles.metricStock]}>
              {item.total_on_hand.toLocaleString('id-ID')}
            </Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <TouchableOpacity
            style={styles.itemsBtn}
            onPress={() => openWarehouseItems(item)}
          >
            <Ionicons name="cube-outline" size={16} color="#b45309" />
            <Text style={styles.itemsBtnText}>Lihat Barang & Stok</Text>
            <Ionicons name="chevron-forward" size={15} color="#b45309" />
          </TouchableOpacity>

          <View style={styles.actionIcons}>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={() => setGlobalWarehouse(item)}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityLabel="Kartu Stok Global"
            >
              <Ionicons name="receipt-outline" size={19} color="#b45309" />
            </TouchableOpacity>
            {canUpdate && (
              <TouchableOpacity
                style={styles.iconActionBtn}
                onPress={() => openEditModal(item)}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="create-outline" size={19} color="#2563eb" />
              </TouchableOpacity>
            )}
            {canDelete && (
              <TouchableOpacity
                style={[styles.iconActionBtn, styles.iconDeleteBtn]}
                onPress={() => confirmDelete(item)}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="trash-outline" size={18} color="#dc2626" />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={26} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Gudang</Text>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => fetchWarehouses(false)}
          disabled={loading}
        >
          <Ionicons name="refresh" size={22} color="#374151" />
        </TouchableOpacity>
      </View>

      {/* Summary Strip */}
      <View style={styles.summaryStrip}>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryNum}>{summary.totalWarehouses}</Text>
          <Text style={styles.summaryLbl}>Gudang</Text>
        </View>
        <View style={styles.summarySep} />
        <View style={styles.summaryBox}>
          <Text style={styles.summaryNum}>
            {summary.totalSkus.toLocaleString('id-ID')}
          </Text>
          <Text style={styles.summaryLbl}>Total SKU</Text>
        </View>
        <View style={styles.summarySep} />
        <View style={styles.summaryBox}>
          <Text style={[styles.summaryNum, { color: '#059669' }]}>
            {summary.totalOnHand.toLocaleString('id-ID')}
          </Text>
          <Text style={styles.summaryLbl}>Total Stok</Text>
        </View>
      </View>

      {/* Search & Filter */}
      <View style={styles.filterContainer}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#9ca3af" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama gudang, toko, atau ID..."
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
          {(
            [
              { key: 'ALL', label: 'Semua' },
              { key: 'CUSTOM', label: 'Custom' },
              { key: 'SHOPEE_BOOKING_PENDING', label: 'Shopee Booking' },
            ] as const
          ).map((chip) => {
            const active = typeFilter === chip.key;
            return (
              <TouchableOpacity
                key={chip.key}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setTypeFilter(chip.key)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading && warehouses.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#f59e0b" />
          <Text style={styles.stateText}>Memuat daftar gudang...</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom + 88, 96) },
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
              <Ionicons name="business-outline" size={48} color="#d1d5db" />
              <Text style={styles.emptyTitle}>
                {query || typeFilter !== 'ALL'
                  ? 'Gudang tidak ditemukan'
                  : 'Belum ada gudang'}
              </Text>
              <Text style={styles.emptySub}>
                {query || typeFilter !== 'ALL'
                  ? 'Coba ubah kata kunci pencarian atau filter tipe gudang.'
                  : 'Ketuk tombol + di kanan bawah untuk menambahkan gudang baru.'}
              </Text>
            </View>
          }
        />
      )}

      {canCreate && (
        <TouchableOpacity
          style={[styles.fab, { bottom: Math.max(insets.bottom + 18, 22) }]}
          onPress={openCreateModal}
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={28} color="#fff" />
        </TouchableOpacity>
      )}

      <WarehouseKartuStokGlobalModal
        warehouse={globalWarehouse}
        onClose={() => setGlobalWarehouse(null)}
      />

      <WarehouseFormModal
        visible={formVisible}
        editingWarehouse={editingWarehouse}
        shops={shops}
        submitting={submittingForm}
        onClose={() => {
          setFormVisible(false);
          setEditingWarehouse(null);
        }}
        onSubmit={handleSubmitForm}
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
    paddingHorizontal: 14,
    paddingVertical: 12,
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
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    flex: 1,
    textAlign: 'center',
  },
  summaryStrip: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  summaryBox: {
    flex: 1,
    alignItems: 'center',
  },
  summarySep: {
    width: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 2,
  },
  summaryNum: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  summaryLbl: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
  },
  filterContainer: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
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
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapBooking: {
    backgroundColor: '#fffbeb',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  idText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#9ca3af',
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#eff6ff',
  },
  typeBadgeBooking: {
    backgroundColor: '#fef3c7',
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  typeBadgeTextBooking: {
    color: '#b45309',
  },
  activeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#ecfdf5',
  },
  inactiveBadge: {
    backgroundColor: '#f3f4f6',
  },
  activeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  inactiveBadgeText: {
    color: '#6b7280',
  },
  shopBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#f3f4f6',
    maxWidth: 190,
  },
  shopBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4b5563',
  },
  metricsRow: {
    flexDirection: 'row',
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#f3f4f6',
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
  },
  metricDivider: {
    width: 1,
    backgroundColor: '#e5e7eb',
  },
  metricLabel: {
    fontSize: 11,
    color: '#6b7280',
  },
  metricValue: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
    marginTop: 2,
  },
  metricStock: {
    color: '#059669',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 10,
  },
  itemsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  itemsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b45309',
  },
  actionIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDeleteBtn: {
    backgroundColor: '#fef2f2',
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
    paddingHorizontal: 28,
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
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
});
