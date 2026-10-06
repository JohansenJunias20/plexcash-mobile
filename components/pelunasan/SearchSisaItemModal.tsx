import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TextInput,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import { useRequestGuard } from '../../hooks/useRequestGuard';

/**
 * Modal generik "pilih nota yang masih punya sisa" untuk Pelunasan Penjualan
 * (Penjualan / Retur Penjualan / DP Jual). Pemanggil menyediakan `load` yang
 * mengembalikan daftar yang sudah dinormalisasi; modal hanya menyaring yang sudah
 * dipilih (existingIds) dan menampilkan hasilnya.
 */
export interface SisaItem {
  id: number;
  tanggal: string;
  keterangan: string;
  total: number;
  bayar: number;
  sisa: number; // selalu positif (besaran sisa); tanda negatif ditentukan pemanggil
  raw?: any;
}

interface Props {
  visible: boolean;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent: string; // warna utama (header icon, tombol pilih, loading)
  accentBg: string; // warna latar kartu
  accentBorder: string;
  codePrefix: string; // PENJ / RETUR / DP
  sisaLabel: string;
  emptyText: string;
  searchPlaceholder: string;
  negative?: boolean; // tampilkan sisa dengan tanda minus (retur / DP)
  reloadKey: number; // mis. id customer; berubah -> data lama dibuang
  existingIds: number[];
  load: () => Promise<SisaItem[]>;
  onClose: () => void;
  onSelect: (item: SisaItem) => void;
}

const formatRupiah = (num: number) => 'Rp ' + Math.round(num).toLocaleString('id-ID');

export default function SearchSisaItemModal({
  visible,
  title,
  icon,
  accent,
  accentBg,
  accentBorder,
  codePrefix,
  sisaLabel,
  emptyText,
  searchPlaceholder,
  negative = false,
  reloadKey,
  existingIds,
  load,
  onClose,
  onSelect,
}: Props) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SisaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  const fetchItems = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    try {
      const list = await load();
      if (!isCurrent(requestId)) return;
      setItems(list);
    } catch (error) {
      if (!isCurrent(requestId)) return;
      console.error('Error loading pelunasan search items:', error);
      Alert.alert('Error', 'Gagal memuat data');
      setItems([]);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [begin, isCurrent, load]);

  useEffect(() => {
    if (visible && reloadKey > 0) {
      setQuery('');
      setItems([]); // jangan tampilkan data customer sebelumnya selagi memuat
      fetchItems();
    } else {
      invalidate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reloadKey]);

  const filteredItems = items.filter((item) => {
    if (existingIds.includes(item.id)) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.id.toString().includes(q) ||
      (item.keterangan && item.keterangan.toLowerCase().includes(q)) ||
      (item.tanggal && item.tanggal.toLowerCase().includes(q))
    );
  });

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name={icon} size={22} color={accent} />
              <Text style={styles.title}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={18} color="#9CA3AF" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={searchPlaceholder}
              placeholderTextColor="#9CA3AF"
              value={query}
              onChangeText={setQuery}
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => setQuery('')}>
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={accent} />
              <Text style={styles.loadingText}>Memuat data...</Text>
            </View>
          ) : filteredItems.length === 0 ? (
            <View style={styles.centerBox}>
              <Ionicons name="document-text-outline" size={48} color="#D1D5DB" />
              <Text style={styles.emptyText}>{emptyText}</Text>
            </View>
          ) : (
            <FlatList
              data={filteredItems}
              keyExtractor={(item) => item.id.toString()}
              contentContainerStyle={{ paddingBottom: 16 }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[styles.itemCard, { backgroundColor: accentBg, borderColor: accentBorder }]}
                  onPress={() => onSelect(item)}
                >
                  <View style={styles.itemHeader}>
                    <Text style={[styles.codeText, { color: accent }]}>
                      {codePrefix}/{item.id}
                    </Text>
                    <Text style={styles.itemDate}>
                      {item.tanggal ? moment(item.tanggal).format('DD MMM YYYY') : '-'}
                    </Text>
                  </View>

                  {item.keterangan ? (
                    <Text style={styles.itemKeterangan} numberOfLines={2}>
                      {item.keterangan}
                    </Text>
                  ) : null}

                  <View style={[styles.itemFooter, { borderTopColor: accentBorder }]}>
                    <View>
                      <Text style={styles.labelSmall}>{sisaLabel}</Text>
                      <Text style={[styles.sisaText, { color: accent }]}>
                        {negative ? '-' : ''}
                        {formatRupiah(item.sisa)}
                      </Text>
                    </View>
                    <View style={[styles.selectBtn, { backgroundColor: accent }]}>
                      <Text style={styles.selectBtnText}>Pilih</Text>
                      <Ionicons name="chevron-forward" size={16} color="#FFF" />
                    </View>
                  </View>
                </TouchableOpacity>
              )}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '85%',
    minHeight: '50%',
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '700', color: '#111827' },
  closeButton: { padding: 4 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginVertical: 12,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#111827', padding: 0 },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 },
  loadingText: { marginTop: 8, color: '#6B7280', fontSize: 14 },
  emptyText: { marginTop: 8, color: '#9CA3AF', fontSize: 14, textAlign: 'center' },
  itemCard: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  codeText: { fontSize: 13, fontWeight: '700' },
  itemDate: { fontSize: 12, color: '#6B7280' },
  itemKeterangan: { fontSize: 13, color: '#4B5563', marginBottom: 8 },
  itemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
  },
  labelSmall: { fontSize: 11, color: '#6B7280' },
  sisaText: { fontSize: 15, fontWeight: '700' },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  selectBtnText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
});
