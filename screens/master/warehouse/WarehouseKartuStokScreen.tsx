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
  ScrollView,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useAuth } from '../../../context/AuthContext';
import { useAccess } from '../../../context/AccessContext';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import { useKartuStokNavigation } from '../../../hooks/useKartuStokNavigation';
import KartuStokIdCell from '../../../components/KartuStokIdCell';
import {
  WarehouseKartuStokRow,
  formatRupiah,
  isHppSensitiveMovement,
} from './types';

const ADMIN_EMAILS = ['johansen.junias17@gmail.com'];

interface RouteParams {
  warehouseId: number;
  warehouseName: string;
  itemId: number;
  itemSku: string;
  itemNama: string;
  itemMerk?: string;
  onHand?: number;
  reserved?: number;
  available?: number;
}

type KindFilter = 'ALL' | 'MASUK' | 'KELUAR' | 'TRANSFER' | 'OPNAME' | 'BOOKING';

function formatMovementDate(raw: any): string {
  if (!raw) return '-';
  const str = String(raw);
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return str;
  return dt.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getKindColor(fromRaw: string): { bg: string; text: string } {
  const f = String(fromRaw || '').toUpperCase();
  if (f.includes('BELI') || f.includes('TRANSFER.MASUK') || f.includes('RETUR.JUAL') || f.includes('RETUR.ONLINE')) {
    return { bg: '#ecfdf5', text: '#047857' };
  }
  if (f.includes('JUAL') || f.includes('TRANSFER.KELUAR')) {
    return { bg: '#fef2f2', text: '#b91c1c' };
  }
  if (f.includes('BOOKING')) {
    return { bg: '#fffbeb', text: '#b45309' };
  }
  if (f.includes('OPNAME')) {
    return { bg: '#eff6ff', text: '#1d4ed8' };
  }
  return { bg: '#f3f4f6', text: '#374151' };
}

export default function WarehouseKartuStokScreen(): React.JSX.Element {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useScreenInsets();
  const { user } = useAuth();
  const { access, role } = useAccess();
  const { getTarget } = useKartuStokNavigation();
  const ksGuard = useRequestGuard();

  const params = (route.params || {}) as RouteParams;
  const warehouseId = Number(params.warehouseId) || 0;
  const warehouseName = String(params.warehouseName || `Gudang #${warehouseId}`);
  const itemId = Number(params.itemId) || 0;
  const itemSku = String(params.itemSku || '');
  const itemNama = String(params.itemNama || itemSku || '-');
  const itemMerk = params.itemMerk || '';
  const onHand = Number(params.onHand) || 0;
  const reserved = Number(params.reserved) || 0;
  const available = Number(params.available) || 0;

  const isAdminRole =
    ADMIN_EMAILS.includes(((user as any)?.email || '').toLowerCase()) || role === 'admin';
  const canSeeHpp = isAdminRole || !!access?.master?.show_hpp;

  const [rows, setRows] = useState<WarehouseKartuStokRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('ALL');

  const fetchKartuStok = useCallback(
    async (silent = false) => {
      if (!itemId) return;
      const requestId = ksGuard.begin();
      if (!silent) setLoading(true);
      try {
        const endpoint = warehouseId
          ? `/get/kartustok/gabungan/${itemId}?warehouse_id=${warehouseId}`
          : `/get/kartustok/gabungan/${itemId}`;
        const res = await ApiService.get(endpoint);
        if (!ksGuard.isCurrent(requestId)) return;

        if (res?.status && Array.isArray(res.data)) {
          setRows(res.data);
        } else {
          setRows([]);
          if (res?.reason) {
            Alert.alert('Gagal Memuat', res.reason);
          }
        }
      } catch (e: any) {
        if (!ksGuard.isCurrent(requestId)) return;
        console.error('[WarehouseKartuStok] Error fetching kartu stok:', e);
        if (!silent) {
          Alert.alert('Error', 'Gagal memuat riwayat kartu stok gudang');
        }
      } finally {
        if (ksGuard.isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [itemId, warehouseId, ksGuard]
  );

  // Bersihkan data lama saat barang atau gudang berganti (Rule 35)
  useEffect(() => {
    setRows([]);
  }, [itemId, warehouseId]);

  useEffect(() => {
    fetchKartuStok(false);
    return () => {
      ksGuard.invalidate();
    };
  }, [fetchKartuStok, ksGuard]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchKartuStok(true);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const fromUpper = String(r.from || '').toUpperCase();
      const masuk = Number(r.masuk) || 0;
      const keluar = Number(r.keluar) || 0;

      if (kindFilter === 'MASUK' && masuk <= 0) return false;
      if (kindFilter === 'KELUAR' && keluar <= 0) return false;
      if (kindFilter === 'TRANSFER' && !fromUpper.includes('TRANSFER')) return false;
      if (kindFilter === 'OPNAME' && !fromUpper.includes('OPNAME')) return false;
      if (kindFilter === 'BOOKING' && !fromUpper.includes('BOOKING')) return false;

      if (!q) return true;
      return (
        fromUpper.toLowerCase().includes(q) ||
        (r.nama && String(r.nama).toLowerCase().includes(q)) ||
        (r.keterangan && String(r.keterangan).toLowerCase().includes(q)) ||
        (r.shop_name && String(r.shop_name).toLowerCase().includes(q)) ||
        (r.id !== undefined && String(r.id).toLowerCase().includes(q))
      );
    });
  }, [rows, query, kindFilter]);

  const renderItem = ({ item }: { item: WarehouseKartuStokRow }) => {
    const masuk = Number(item.masuk) || 0;
    const keluar = Number(item.keluar) || 0;
    const totalQty =
      item.totalqty !== undefined && item.totalqty !== null
        ? Number(item.totalqty)
        : null;
    const kindStyle = getKindColor(item.from);
    const target = getTarget(item, 'gabungan');
    const idLabel = target?.label ?? (item.id !== undefined ? String(item.id) : '-');
    const canShowRowPrice =
      item.harga !== undefined &&
      item.harga !== null &&
      Number(item.harga) > 0 &&
      (canSeeHpp || !isHppSensitiveMovement(item.from));

    return (
      <View style={styles.rowCard}>
        <View style={styles.rowHeader}>
          <View style={styles.rowHeaderLeft}>
            <View style={[styles.kindBadge, { backgroundColor: kindStyle.bg }]}>
              <Text style={[styles.kindBadgeText, { color: kindStyle.text }]}>
                {item.from || '-'}
              </Text>
            </View>
            <KartuStokIdCell
              text={idLabel}
              target={target}
              style={styles.idCellText}
            />
          </View>
          <Text style={styles.dateText}>{formatMovementDate(item.tanggal)}</Text>
        </View>

        {/* Baris Angka Mutasi */}
        <View style={styles.numbersStrip}>
          <View style={styles.numBox}>
            <Text style={styles.numLabel}>Masuk</Text>
            <Text style={[styles.numVal, masuk > 0 && { color: '#059669' }]}>
              {masuk > 0 ? `+${masuk}` : '0'}
            </Text>
          </View>
          <View style={styles.numSep} />
          <View style={styles.numBox}>
            <Text style={styles.numLabel}>Keluar</Text>
            <Text style={[styles.numVal, keluar > 0 && { color: '#dc2626' }]}>
              {keluar > 0 ? `-${keluar}` : '0'}
            </Text>
          </View>
          <View style={styles.numSep} />
          <View style={styles.numBox}>
            <Text style={styles.numLabel}>Total Stok</Text>
            <Text
              style={[
                styles.numVal,
                totalQty !== null && totalQty < 0
                  ? { color: '#dc2626' }
                  : { color: '#047857' },
              ]}
            >
              {totalQty !== null ? totalQty : '-'}
            </Text>
          </View>
        </View>

        {/* Info Tambahan: Toko / Nama / Keterangan / Harga */}
        {(!!item.shop_name || !!item.nama || !!item.keterangan || canShowRowPrice) && (
          <View style={styles.metaArea}>
            {!!item.shop_name && (
              <Text style={styles.metaLine}>
                <Text style={styles.metaKey}>Toko: </Text>
                {item.shop_name}
              </Text>
            )}
            {!!item.nama && (
              <Text style={styles.metaLine}>
                <Text style={styles.metaKey}>Ref/Nama: </Text>
                {item.nama}
              </Text>
            )}
            {!!item.keterangan && (
              <Text style={styles.metaLine}>
                <Text style={styles.metaKey}>Ket: </Text>
                {item.keterangan}
              </Text>
            )}
            {canShowRowPrice && (
              <Text style={styles.metaLine}>
                <Text style={styles.metaKey}>Harga: </Text>
                <Text style={styles.priceStrong}>{formatRupiah(item.harga)}</Text>
              </Text>
            )}
          </View>
        )}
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
            Kartu Stok Gudang
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {warehouseName}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => fetchKartuStok(false)}
          disabled={loading}
        >
          <Ionicons name="refresh" size={21} color="#374151" />
        </TouchableOpacity>
      </View>

      {/* Kartu Info Barang */}
      <View style={styles.itemCard}>
        <Text style={styles.itemTitle} numberOfLines={2}>
          {itemNama}
        </Text>
        <View style={styles.itemSubRow}>
          <Text style={styles.itemSkuText}>SKU: {itemSku || '-'}</Text>
          {!!itemMerk && <Text style={styles.itemMerkText}>• {itemMerk}</Text>}
        </View>
        <View style={styles.itemStatsRow}>
          <Text style={styles.itemStat}>
            On Hand: <Text style={styles.itemStatStrong}>{onHand}</Text>
          </Text>
          <Text style={styles.itemStat}>
            Reserved: <Text style={styles.itemStatStrong}>{reserved}</Text>
          </Text>
          <Text style={styles.itemStat}>
            Tersedia:{' '}
            <Text style={[styles.itemStatStrong, { color: '#059669' }]}>
              {available}
            </Text>
          </Text>
        </View>
      </View>

      {/* Search & Filter */}
      <View style={styles.filterSection}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={17} color="#9ca3af" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari jenis, keterangan, toko, atau ID..."
            placeholderTextColor="#9ca3af"
            value={query}
            onChangeText={setQuery}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={17} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
        >
          {(
            [
              { key: 'ALL', label: `Semua (${rows.length})` },
              { key: 'MASUK', label: 'Masuk' },
              { key: 'KELUAR', label: 'Keluar' },
              { key: 'TRANSFER', label: 'Transfer' },
              { key: 'OPNAME', label: 'Stok Opname' },
              { key: 'BOOKING', label: 'Booking' },
            ] as const
          ).map((chip) => {
            const active = kindFilter === chip.key;
            return (
              <TouchableOpacity
                key={chip.key}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setKindFilter(chip.key)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading && rows.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#f59e0b" />
          <Text style={styles.stateText}>Memuat kartu stok...</Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(_, idx) => String(idx)}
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
              <Ionicons name="document-text-outline" size={46} color="#d1d5db" />
              <Text style={styles.emptyTitle}>
                {rows.length === 0
                  ? 'Belum ada riwayat pergerakan stok'
                  : 'Tidak ada data yang cocok'}
              </Text>
              <Text style={styles.emptySub}>
                {rows.length === 0
                  ? 'Pergerakan stok akan tercatat saat ada pembelian, penjualan, mutasi gudang, atau stok opname.'
                  : 'Coba ubah filter atau kata kunci pencarian.'}
              </Text>
            </View>
          }
        />
      )}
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
  itemCard: {
    backgroundColor: '#fff',
    marginHorizontal: 12,
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#f59e0b',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  itemSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  itemSkuText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4f46e5',
  },
  itemMerkText: {
    fontSize: 12,
    color: '#6b7280',
  },
  itemStatsRow: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  itemStat: {
    fontSize: 12,
    color: '#6b7280',
  },
  itemStatStrong: {
    fontWeight: '700',
    color: '#111827',
  },
  filterSection: {
    backgroundColor: '#fff',
    marginTop: 10,
    paddingTop: 10,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#e5e7eb',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    backgroundColor: '#f3f4f6',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 38,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    paddingVertical: 3,
  },
  chipsScroll: {
    paddingHorizontal: 12,
    gap: 8,
    marginTop: 9,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 15,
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
  rowCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 9,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  kindBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  kindBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  idCellText: {
    fontSize: 12,
    color: '#4b5563',
  },
  dateText: {
    fontSize: 11,
    color: '#6b7280',
    fontWeight: '500',
  },
  numbersStrip: {
    flexDirection: 'row',
    marginTop: 9,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#f3f4f6',
  },
  numBox: {
    flex: 1,
    alignItems: 'center',
  },
  numSep: {
    width: 1,
    backgroundColor: '#e5e7eb',
  },
  numLabel: {
    fontSize: 10,
    color: '#6b7280',
  },
  numVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    marginTop: 1,
  },
  metaArea: {
    marginTop: 8,
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    gap: 2,
  },
  metaLine: {
    fontSize: 12,
    color: '#374151',
    lineHeight: 17,
  },
  metaKey: {
    fontWeight: '600',
    color: '#6b7280',
  },
  priceStrong: {
    fontWeight: '700',
    color: '#111827',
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
    paddingVertical: 52,
    paddingHorizontal: 26,
  },
  emptyTitle: {
    fontSize: 15,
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
