import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import moment from 'moment';
import { API_BASE_URL } from '../services/api';
import { getTokenAuth } from '../services/token';
import { useRequestGuard } from '../hooks/useRequestGuard';

/** DP Beli ('dpbeli') atau DP Beli Valas ('valas_dp_pembelian') yang ditautkan ke Pre Order. */
export interface DPTautan {
  source_type: 'dpbeli' | 'valas_dp_pembelian';
  id: number;
  tanggal: string;
  keterangan: string;
  nilai: number; // nominal DP dalam Rp
  terpakai: number;
  sisa: number;
  kode_valas?: string | null;
  jumlah_valas?: number | null;
  tertaut?: boolean; // hanya dari daftar "tersedia": sudah tertaut ke PO yang sedang diedit
}

export const dpKey = (d: { source_type: string; id: number }) => `${d.source_type}:${d.id}`;
export const dpLabel = (d: { source_type: string; id: number }) =>
  d.source_type === 'dpbeli' ? `DP Beli #${d.id}` : `DP Valas #${d.id}`;
export const formatRp = (n: number) => `Rp ${(Number(n) || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;

interface Props {
  visible: boolean;
  onClose: () => void;
  idSupplier: number;
  /** PO yang sedang diedit (0 untuk PO baru): DP miliknya ikut tampil walau sudah tertaut. */
  idPreorder: number;
  /** DP yang saat ini sudah dipilih di form (belum tentu tersimpan). */
  selected: DPTautan[];
  onConfirm: (list: DPTautan[]) => void;
  supplierNama?: string;
}

const PreOrderDpPickerModal: React.FC<Props> = ({
  visible,
  onClose,
  idSupplier,
  idPreorder,
  selected,
  onConfirm,
  supplierNama,
}) => {
  const insets = useSafeAreaInsets();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [items, setItems] = useState<DPTautan[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[]>([]);

  useEffect(() => {
    if (!visible) {
      invalidate(); // permintaan yang masih berjalan tidak boleh menulis state setelah ditutup
      return;
    }
    setDraft(selected.map(dpKey));
    setItems([]); // jangan tampilkan DP supplier sebelumnya
    setError(null);
    const requestId = begin();
    setLoading(true);
    (async () => {
      try {
        const token = await getTokenAuth();
        const response = await fetch(
          `${API_BASE_URL}/api/preorder-dp/tersedia?id_supplier=${idSupplier}&id_preorder=${idPreorder || 0}`,
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        );
        const data = await response.json();
        if (!isCurrent(requestId)) return;
        if (data.status) {
          setItems(data.data || []);
        } else {
          setError(typeof data.reason === 'string' ? data.reason : 'Gagal memuat daftar DP');
        }
      } catch (e) {
        if (!isCurrent(requestId)) return;
        setError('Gagal memuat daftar DP');
      } finally {
        if (isCurrent(requestId)) setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, idSupplier, idPreorder]);

  const toggle = (key: string) =>
    setDraft(draft.includes(key) ? draft.filter(k => k !== key) : [...draft, key]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>
              Tautkan DP{supplierNama ? ` - ${supplierNama}` : ''}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>
            Hanya DP Beli / DP Beli Valas milik supplier ini yang belum tertaut ke Pre Order lain. Penautan hanya
            pencatatan, tidak mengubah saldo, hutang, maupun jurnal DP.
          </Text>

          {loading ? (
            <ActivityIndicator style={{ margin: 24 }} color="#f59e0b" />
          ) : (
            <FlatList
              data={items}
              keyExtractor={item => dpKey(item)}
              ListEmptyComponent={
                <Text style={styles.empty}>
                  {error || 'Tidak ada DP yang bisa ditautkan untuk supplier ini.'}
                </Text>
              }
              renderItem={({ item }) => {
                const checked = draft.includes(dpKey(item));
                return (
                  <TouchableOpacity style={styles.row} onPress={() => toggle(dpKey(item))}>
                    <Ionicons
                      name={checked ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={checked ? '#f59e0b' : '#9CA3AF'}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>
                        {dpLabel(item)} • {moment(item.tanggal).format('DD/MM/YYYY')}
                      </Text>
                      <Text style={styles.rowSub}>
                        {formatRp(item.nilai)} (sisa {formatRp(item.sisa)})
                        {item.source_type === 'valas_dp_pembelian' && item.kode_valas
                          ? ` • ${Number(item.jumlah_valas || 0).toLocaleString('id-ID', { maximumFractionDigits: 4 })} ${item.kode_valas}`
                          : ''}
                      </Text>
                      {item.keterangan ? <Text style={styles.rowSub} numberOfLines={1}>{item.keterangan}</Text> : null}
                    </View>
                  </TouchableOpacity>
                );
              }}
            />
          )}

          <View style={styles.footer}>
            <TouchableOpacity style={[styles.button, styles.buttonGhost]} onPress={onClose}>
              <Text style={styles.buttonGhostText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.buttonPrimary, loading && { opacity: 0.6 }]}
              disabled={loading}
              onPress={() => onConfirm(items.filter(i => draft.includes(dpKey(i))))}
            >
              <Text style={styles.buttonPrimaryText}>Terapkan ({draft.length})</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  container: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  title: { fontSize: 18, fontWeight: '700', color: '#111827', flex: 1 },
  closeButton: { padding: 4 },
  hint: { fontSize: 12, color: '#6B7280', paddingHorizontal: 16, paddingVertical: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  rowTitle: { fontSize: 15, fontWeight: '600', color: '#111827' },
  rowSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  empty: { textAlign: 'center', color: '#6B7280', padding: 24 },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 12 },
  button: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  buttonGhost: { backgroundColor: '#F3F4F6' },
  buttonGhostText: { color: '#374151', fontWeight: '600' },
  buttonPrimary: { backgroundColor: '#f59e0b' },
  buttonPrimaryText: { color: 'white', fontWeight: '700' },
});

export default PreOrderDpPickerModal;
