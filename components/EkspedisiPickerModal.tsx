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
import { API_BASE_URL } from '../services/api';
import { getTokenAuth } from '../services/token';
import { useRequestGuard } from '../hooks/useRequestGuard';

export interface EkspedisiItem {
  id: number;
  nama: string;
  keterangan?: string | null;
  aktif?: number | boolean;
}

/** Ambil master ekspedisi (dipakai untuk label & filter di layar lain). */
export async function fetchEkspedisiList(): Promise<EkspedisiItem[]> {
  const token = await getTokenAuth();
  const response = await fetch(`${API_BASE_URL}/api/ekspedisi`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const data = await response.json();
  return data.status && Array.isArray(data.data) ? data.data : [];
}

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Dipanggil saat user menekan "Pilih" dengan daftar id terpilih. */
  onConfirm: (ids: number[]) => void;
  selectedIds: number[];
  /** true: boleh banyak ekspedisi (default). false: pilih satu (mis. untuk filter). */
  multiple?: boolean;
  title?: string;
}

const EkspedisiPickerModal: React.FC<Props> = ({
  visible,
  onClose,
  onConfirm,
  selectedIds,
  multiple = true,
  title = 'Pilih Ekspedisi',
}) => {
  const insets = useSafeAreaInsets();
  const { begin, isCurrent } = useRequestGuard();
  const [items, setItems] = useState<EkspedisiItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<number[]>([]);

  useEffect(() => {
    if (!visible) return;
    setDraft(selectedIds);
    const requestId = begin();
    setLoading(true);
    fetchEkspedisiList()
      .then(list => {
        if (!isCurrent(requestId)) return;
        setItems(list);
      })
      .catch(() => {
        if (!isCurrent(requestId)) return;
        setItems([]);
      })
      .finally(() => {
        if (isCurrent(requestId)) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Ekspedisi nonaktif hanya tampil bila sudah terpilih sebelumnya
  const options = items.filter(e => !!e.aktif || selectedIds.includes(e.id));

  const toggle = (id: number) => {
    if (!multiple) {
      setDraft(draft.includes(id) ? [] : [id]);
      return;
    }
    setDraft(draft.includes(id) ? draft.filter(x => x !== id) : [...draft, id]);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator style={{ margin: 24 }} color="#3B82F6" />
          ) : (
            <FlatList
              data={options}
              keyExtractor={item => String(item.id)}
              ListEmptyComponent={
                <Text style={styles.empty}>Belum ada ekspedisi. Tambahkan di menu Master Ekspedisi (website).</Text>
              }
              renderItem={({ item }) => {
                const checked = draft.includes(item.id);
                return (
                  <TouchableOpacity style={styles.row} onPress={() => toggle(item.id)}>
                    <Ionicons
                      name={
                        multiple
                          ? checked ? 'checkbox' : 'square-outline'
                          : checked ? 'radio-button-on' : 'radio-button-off'
                      }
                      size={22}
                      color={checked ? '#3B82F6' : '#9CA3AF'}
                    />
                    <Text style={styles.rowText}>{item.nama}</Text>
                  </TouchableOpacity>
                );
              }}
            />
          )}

          <View style={styles.footer}>
            <TouchableOpacity style={[styles.button, styles.buttonGhost]} onPress={() => setDraft([])}>
              <Text style={styles.buttonGhostText}>Kosongkan</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.buttonPrimary]}
              onPress={() => onConfirm(draft)}
            >
              <Text style={styles.buttonPrimaryText}>Pilih</Text>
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
    maxHeight: '75%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  title: { fontSize: 18, fontWeight: '700', color: '#111827' },
  closeButton: { padding: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  rowText: { fontSize: 15, color: '#111827', flex: 1 },
  empty: { textAlign: 'center', color: '#6B7280', padding: 24 },
  footer: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 12 },
  button: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  buttonGhost: { backgroundColor: '#F3F4F6' },
  buttonGhostText: { color: '#374151', fontWeight: '600' },
  buttonPrimary: { backgroundColor: '#3B82F6' },
  buttonPrimaryText: { color: 'white', fontWeight: '700' },
});

export default EkspedisiPickerModal;
