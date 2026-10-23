import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE_URL } from '../services/api';
import { getTokenAuth } from '../services/token';
import { useRequestGuard } from '../hooks/useRequestGuard';

interface WarehouseStockModalProps {
  visible: boolean;
  itemId: number | null;
  itemNama?: string;
  itemSku?: string;
  mainStock?: number;
  onClose: () => void;
}

interface WarehouseRow {
  warehouse_id: number;
  warehouse_name: string;
  warehouse_type: string;
  on_hand: number;
  reserved: number;
  available: number;
}

export default function WarehouseStockModal({
  visible,
  itemId,
  itemNama,
  itemSku,
  mainStock,
  onClose,
}: WarehouseStockModalProps) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<WarehouseRow[]>([]);
  const [totals, setTotals] = useState({ onHand: 0, reserved: 0, available: 0 });

  const fetchData = useCallback(async (id: number) => {
    const requestId = begin();
    setLoading(true);
    setError('');
    setRows([]);
    setTotals({ onHand: 0, reserved: 0, available: 0 });
    try {
      const token = await getTokenAuth();
      if (!isCurrent(requestId)) return;
      if (!token) return;
      const res = await fetch(`${API_BASE_URL}/get/masterbarang/warehouse-details/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!isCurrent(requestId)) return;
      if (!json?.status) {
        setError(json?.reason || 'Gagal memuat rincian stok warehouse.');
        return;
      }

      const data = json.data || {};
      const details: WarehouseRow[] = (Array.isArray(data.details) ? data.details : []).map((d: any) => ({
        warehouse_id: Number(d.warehouse_id) || 0,
        warehouse_name: String(d.warehouse_name || `Gudang #${d.warehouse_id ?? '-'}`),
        warehouse_type: String(d.warehouse_type || 'CUSTOM'),
        on_hand: Number(d.on_hand) || 0,
        reserved: Number(d.reserved) || 0,
        available: Number(d.available) || 0,
      }));

      const computed = details.reduce(
        (acc, d) => {
          acc.onHand += d.on_hand;
          acc.reserved += d.reserved;
          acc.available += d.available;
          return acc;
        },
        { onHand: 0, reserved: 0, available: 0 }
      );

      const totalsObj = data.totals;
      setRows(details);
      setTotals({
        onHand: totalsObj?.total_warehouse_stock !== undefined
          ? Number(totalsObj.total_warehouse_stock) || 0
          : data.total_warehouse_stock !== undefined
            ? Number(data.total_warehouse_stock) || 0
            : computed.onHand,
        reserved: totalsObj?.total_warehouse_reserved !== undefined
          ? Number(totalsObj.total_warehouse_reserved) || 0
          : data.total_warehouse_reserved !== undefined
            ? Number(data.total_warehouse_reserved) || 0
            : computed.reserved,
        available: totalsObj?.available_warehouse_stock !== undefined
          ? Number(totalsObj.available_warehouse_stock) || 0
          : data.available_warehouse_stock !== undefined
            ? Number(data.available_warehouse_stock) || 0
            : computed.available,
      });
    } catch (e) {
      if (!isCurrent(requestId)) return;
      console.error('Error fetching warehouse stock details:', e);
      setError('Gagal memuat rincian stok warehouse. Periksa koneksi Anda.');
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    if (visible && itemId) {
      fetchData(itemId);
    } else {
      invalidate();
      setRows([]);
      setTotals({ onHand: 0, reserved: 0, available: 0 });
      setError('');
      setLoading(false);
    }
  }, [visible, itemId, fetchData, invalidate]);

  const hasReserved = rows.some(r => r.reserved !== 0) || totals.reserved !== 0;

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={styles.box}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="business-outline" size={18} color="#2563eb" />
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle}>Rincian Warehouse Stock</Text>
                {!!itemNama && <Text style={styles.headerSub} numberOfLines={1}>{itemNama}</Text>}
                {!!itemSku && <Text style={styles.headerSku} numberOfLines={1}>SKU: {itemSku}</Text>}
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color="#6b7280" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color="#2563eb" size="small" />
              <Text style={styles.stateText}>Memuat rincian gudang...</Text>
            </View>
          ) : error ? (
            <View style={styles.center}>
              <Ionicons name="warning-outline" size={28} color="#dc2626" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : rows.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.stateText}>Belum ada stok tercatat di warehouse.</Text>
            </View>
          ) : (
            <>
              <View style={styles.tableHeader}>
                <Text style={[styles.colHeader, { flex: 1 }]}>Warehouse</Text>
                <Text style={[styles.colHeader, styles.colNum]}>Stok</Text>
                {hasReserved && <Text style={[styles.colHeader, styles.colNum]}>Reserved</Text>}
                {hasReserved && <Text style={[styles.colHeader, styles.colNum]}>Tersedia</Text>}
              </View>
              <FlatList
                data={rows}
                keyExtractor={(item, idx) => `${item.warehouse_id}-${idx}`}
                style={{ maxHeight: 240 }}
                renderItem={({ item }) => (
                  <View style={styles.row}>
                    <View style={{ flex: 1, paddingRight: 6 }}>
                      <Text style={styles.whName}>{item.warehouse_name}</Text>
                      {item.warehouse_type === 'SHOPEE_BOOKING_PENDING' && (
                        <Text style={styles.bookingTag}>Booking</Text>
                      )}
                    </View>
                    <Text style={[styles.cellNum, item.on_hand < 0 && { color: '#dc2626' }]}>
                      {item.on_hand}
                    </Text>
                    {hasReserved && (
                      <Text style={[styles.cellNum, { fontWeight: '500', color: item.reserved > 0 ? '#d97706' : '#64748b' }]}>
                        {item.reserved}
                      </Text>
                    )}
                    {hasReserved && (
                      <Text style={[styles.cellNum, { color: '#059669' }]}>
                        {item.available}
                      </Text>
                    )}
                  </View>
                )}
              />
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { flex: 1 }]}>Total Warehouse</Text>
                <Text style={[styles.totalNum, styles.colNum]}>{totals.onHand}</Text>
                {hasReserved && <Text style={[styles.totalNum, styles.colNum]}>{totals.reserved}</Text>}
                {hasReserved && <Text style={[styles.totalNum, styles.colNum, { color: '#059669' }]}>{totals.available}</Text>}
              </View>
            </>
          )}

          {mainStock !== undefined && (
            <View style={styles.mainStockFooter}>
              <Text style={styles.mainStockLabel}>Gudang Utama (Main Stock)</Text>
              <Text style={styles.mainStockValue}>{Number(mainStock) || 0}</Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  box: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 8 as any,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8 as any,
    flex: 1,
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSub: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginTop: 2,
  },
  headerSku: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 1,
  },
  closeBtn: {
    padding: 2,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    gap: 8 as any,
  },
  stateText: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
  },
  errorText: {
    fontSize: 13,
    color: '#dc2626',
    textAlign: 'center',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
    backgroundColor: '#ffffff',
  },
  colHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  colNum: {
    width: 60,
    textAlign: 'right',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  whName: {
    fontSize: 13,
    color: '#0f172a',
  },
  bookingTag: {
    alignSelf: 'flex-start',
    marginTop: 2,
    fontSize: 10,
    fontWeight: '600',
    color: '#b45309',
    backgroundColor: '#fef3c7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  cellNum: {
    width: 60,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1.5,
    borderTopColor: '#cbd5e1',
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  totalNum: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  mainStockFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#ffffff',
  },
  mainStockLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  mainStockValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
});
