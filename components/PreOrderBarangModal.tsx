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
import { extractPendingPreOrderRows, PendingPreOrderRow } from '../utils/preorderNavigationHelper';

interface PreOrderBarangModalProps {
  visible: boolean;
  itemId: number | null;
  itemNama?: string;
  onClose: () => void;
  /** Bila diisi, kartu PO bisa diketuk untuk membuka Pre Order tsb di menu Pre Order. */
  onOpenPreOrder?: (poId: number) => void;
  /** Bila diisi, tampilkan tombol langsung ke halaman daftar menu Pre Order. */
  onOpenPreOrderMenu?: () => void;
}

const formatCurrency = (value: any): string => {
  const num = Number(value);
  if (!num) return 'Rp 0';
  return `Rp ${num.toLocaleString('id-ID')}`;
};

const formatDate = (value: any): string => {
  if (!value) return '-';
  try {
    return new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return String(value);
  }
};

export default function PreOrderBarangModal({
  visible,
  itemId,
  itemNama,
  onClose,
  onOpenPreOrder,
  onOpenPreOrderMenu,
}: PreOrderBarangModalProps) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<PendingPreOrderRow[]>([]);

  const fetchData = useCallback(async (id: number) => {
    const requestId = begin();
    setLoading(true);
    setError('');
    setRows([]);
    try {
      const token = await getTokenAuth();
      if (!isCurrent(requestId)) return;
      if (!token) return;
      const res = await fetch(`${API_BASE_URL}/get/preorder/by-barang/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!isCurrent(requestId)) return;
      if (!json?.status) {
        setError('Gagal memuat data Pre Order.');
        return;
      }
      setRows(extractPendingPreOrderRows(json.data));
    } catch (e) {
      if (!isCurrent(requestId)) return;
      console.error('Error fetching pre order barang:', e);
      setError('Gagal memuat data Pre Order. Periksa koneksi Anda.');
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
      setError('');
      setLoading(false);
    }
  }, [visible, itemId, fetchData, invalidate]);

  const totalQty = rows.reduce((sum, r) => sum + r.qty, 0);

  const renderItem = ({ item }: { item: PendingPreOrderRow }) => (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={onOpenPreOrder ? 0.6 : 1}
      disabled={!onOpenPreOrder}
      onPress={() => onOpenPreOrder?.(item.id)}
    >
      <View style={styles.cardTop}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={[styles.poId, !!onOpenPreOrder && { color: '#2563eb', textDecorationLine: 'underline' }]}>PO #{item.id}</Text>
          {!!onOpenPreOrder && <Ionicons name="open-outline" size={14} color="#2563eb" />}
        </View>
        <Text style={styles.qty}>{item.qty}{item.satuan ? ` ${item.satuan}` : ''}</Text>
      </View>
      <Text style={styles.supplier} numberOfLines={1}>{item.supplier_nama || '-'}</Text>
      <View style={styles.metaRow}>
        <Text style={styles.meta}>Tgl PO: {formatDate(item.tanggal_po)}</Text>
        <Text style={styles.meta}>Estimasi: {formatDate(item.tanggal_perkiraan_sampai)}</Text>
      </View>
      <Text style={styles.meta}>Harga: {formatCurrency(item.harga)}</Text>
      {!!item.notes && <Text style={styles.notes} numberOfLines={3}>{item.notes}</Text>}
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Ionicons name="time-outline" size={20} color="#f59e0b" />
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle}>Pre Order Pending</Text>
                {!!itemNama && <Text style={styles.headerSub} numberOfLines={1}>{itemNama}</Text>}
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={22} color="#6b7280" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color="#f59e0b" size="large" />
              <Text style={styles.stateText}>Memuat data...</Text>
            </View>
          ) : error ? (
            <View style={styles.center}>
              <Ionicons name="warning-outline" size={40} color="#dc2626" />
              <Text style={styles.stateText}>{error}</Text>
            </View>
          ) : rows.length === 0 ? (
            <View style={styles.center}>
              <Ionicons name="document-outline" size={48} color="#d1d5db" />
              <Text style={styles.stateText}>Tidak ada Pre Order pending untuk barang ini</Text>
            </View>
          ) : (
            <>
              <View style={styles.summary}>
                <Text style={styles.summaryText}>{rows.length} PO pending</Text>
                <Text style={styles.summaryTotal}>Total: {totalQty}</Text>
              </View>
              <FlatList
                data={rows}
                keyExtractor={(it, i) => `${it.id}-${i}`}
                renderItem={renderItem}
                contentContainerStyle={{ padding: 12, paddingBottom: 24 }}
              />
            </>
          )}

          {!!onOpenPreOrderMenu && (
            <View style={styles.footer}>
              <TouchableOpacity
                style={styles.openMenuBtn}
                activeOpacity={0.7}
                onPress={onOpenPreOrderMenu}
              >
                <Ionicons name="open-outline" size={16} color="#2563eb" />
                <Text style={styles.openMenuBtnText}>Buka Menu Pre Order</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: 'white',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: '75%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 as any, flex: 1 },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  headerSub: { fontSize: 12, color: '#6b7280', marginTop: 1 },
  closeBtn: { padding: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 as any, padding: 24 },
  stateText: { fontSize: 14, color: '#6b7280', textAlign: 'center' },
  summary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#fffbeb',
    borderBottomWidth: 1,
    borderBottomColor: '#fde68a',
  },
  summaryText: { fontSize: 13, color: '#92400e', fontWeight: '600' },
  summaryTotal: { fontSize: 13, color: '#92400e', fontWeight: '700' },
  card: {
    backgroundColor: '#f9fafb',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    padding: 12,
    marginBottom: 10,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  poId: { fontSize: 14, fontWeight: '700', color: '#111827' },
  qty: { fontSize: 14, fontWeight: '700', color: '#2563eb' },
  supplier: { fontSize: 13, color: '#374151', marginTop: 2 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  meta: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  notes: { fontSize: 12, color: '#6b7280', fontStyle: 'italic', marginTop: 6 },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    backgroundColor: '#ffffff',
  },
  openMenuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6 as any,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#93c5fd',
    backgroundColor: '#eff6ff',
  },
  openMenuBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563eb',
  },
});
