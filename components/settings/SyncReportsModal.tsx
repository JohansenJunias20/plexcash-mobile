import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';

interface Props {
  visible: boolean;
  onClose: () => void;
}

interface SyncReport {
  id: number;
  sync_type: string;
  started_at: string;
  status: string;
  total_items: number;
  success_count: number;
  failed_count: number;
}

interface SyncReportError {
  item_id: string;
  platform: string;
  error_message: string;
  item_name?: string;
}

const STATUS_COLOR: Record<string, string> = {
  COMPLETED: '#16a34a',
  FAILED: '#dc2626',
  TIMEOUT: '#dc2626',
  RUNNING: '#2563eb',
};

const formatDate = (value: string) => {
  const d = new Date(value);
  if (isNaN(d.getTime())) return value || '-';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Laporan sinkronisasi stok/harga ke marketplace (paritas dengan "Lihat Laporan" di Setting web). */
const SyncReportsModal = ({ visible, onClose }: Props): JSX.Element => {
  const insets = useScreenInsets();
  const [reports, setReports] = useState<SyncReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [errors, setErrors] = useState<SyncReportError[]>([]);
  const [errorsLoading, setErrorsLoading] = useState(false);
  const reportsGuard = useRequestGuard();
  const errorsGuard = useRequestGuard();

  const loadReports = useCallback(async () => {
    const requestId = reportsGuard.begin();
    setLoading(true);
    try {
      const res = await ApiService.get('/get/ecommerce/sync/reports');
      if (!reportsGuard.isCurrent(requestId)) return;
      if (res?.status && Array.isArray(res.data)) setReports(res.data);
    } catch (e) {
      console.error('Gagal memuat laporan sync', e);
    } finally {
      if (reportsGuard.isCurrent(requestId)) setLoading(false);
    }
  }, [reportsGuard]);

  useEffect(() => {
    if (visible) {
      setExpandedId(null);
      setErrors([]);
      loadReports();
    } else {
      reportsGuard.invalidate();
      errorsGuard.invalidate();
    }
  }, [visible, loadReports, reportsGuard, errorsGuard]);

  const toggleReport = async (report: SyncReport) => {
    if (expandedId === report.id) {
      errorsGuard.invalidate();
      setExpandedId(null);
      setErrors([]);
      return;
    }
    const requestId = errorsGuard.begin();
    setExpandedId(report.id);
    setErrors([]);
    if (!report.failed_count) {
      setErrorsLoading(false);
      return;
    }
    setErrorsLoading(true);
    try {
      const res = await ApiService.get(`/get/ecommerce/sync/reports/${report.id}/errors`);
      if (!errorsGuard.isCurrent(requestId)) return;
      if (res?.status && Array.isArray(res.data)) setErrors(res.data);
    } catch (e) {
      console.error('Gagal memuat error laporan sync', e);
    } finally {
      if (errorsGuard.isCurrent(requestId)) setErrorsLoading(false);
    }
  };

  const renderItem = ({ item }: { item: SyncReport }) => {
    const expanded = expandedId === item.id;
    return (
      <View style={styles.reportCard}>
        <TouchableOpacity onPress={() => toggleReport(item)} activeOpacity={0.7}>
          <View style={styles.reportHeader}>
            <Text style={styles.reportTitle}>
              #{item.id} · {item.sync_type}
            </Text>
            <Text style={[styles.reportStatus, { color: STATUS_COLOR[item.status] || '#666' }]}>{item.status}</Text>
          </View>
          <Text style={styles.reportDate}>{formatDate(item.started_at)}</Text>
          <Text style={styles.reportCounts}>
            Total {item.total_items ?? 0} ·{' '}
            <Text style={{ color: '#16a34a' }}>Sukses {item.success_count ?? 0}</Text> ·{' '}
            <Text style={{ color: '#dc2626' }}>Gagal {item.failed_count ?? 0}</Text>
          </Text>
        </TouchableOpacity>
        {expanded && (
          <View style={styles.errorBox}>
            {errorsLoading ? (
              <ActivityIndicator size="small" color="#f59e0b" />
            ) : errors.length === 0 ? (
              <Text style={styles.noError}>Tidak ada error</Text>
            ) : (
              errors.map((err, idx) => (
                <View key={`${err.item_id}-${idx}`} style={styles.errorRow}>
                  <Text style={styles.errorItem}>
                    {err.item_name && err.item_name !== 'Unknown Item' ? `${err.item_name} · ` : ''}
                    {err.item_id} ({err.platform})
                  </Text>
                  <Text style={styles.errorMessage}>{err.error_message}</Text>
                </View>
              ))
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: Math.max(16, insets.top + 8) }]}>
          <Text style={styles.headerTitle}>Laporan Sync</Text>
          <TouchableOpacity onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={26} color="#333" />
          </TouchableOpacity>
        </View>
        {loading && reports.length === 0 ? (
          <ActivityIndicator style={{ marginTop: 40 }} size="large" color="#f59e0b" />
        ) : (
          <FlatList
            data={reports}
            keyExtractor={(r) => String(r.id)}
            renderItem={renderItem}
            contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 16 }}
            refreshing={loading}
            onRefresh={loadReports}
            ListEmptyComponent={<Text style={styles.empty}>Tidak ada data laporan</Text>}
          />
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#333' },
  empty: { textAlign: 'center', color: '#999', marginTop: 40 },
  reportCard: { backgroundColor: 'white', borderRadius: 12, padding: 14, marginBottom: 10 },
  reportHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reportTitle: { fontSize: 14, fontWeight: 'bold', color: '#333' },
  reportStatus: { fontSize: 12, fontWeight: '700' },
  reportDate: { fontSize: 12, color: '#999', marginTop: 2 },
  reportCounts: { fontSize: 13, color: '#333', marginTop: 6 },
  errorBox: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f0f0f0' },
  noError: { fontSize: 12, color: '#999' },
  errorRow: { marginBottom: 8 },
  errorItem: { fontSize: 12, fontWeight: '600', color: '#333' },
  errorMessage: { fontSize: 11, color: '#dc2626', marginTop: 2 },
});

export default SyncReportsModal;
