import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Modal, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

interface Props {
  visible: boolean;
  sourceId: number;
  /** Isi jadwal (senin_masuk, ..., is_exempt) yang akan diterapkan ke karyawan terpilih. */
  payload: Record<string, any>;
  onClose: () => void;
}

/**
 * Terapkan jadwal yang sedang diisi ke beberapa karyawan sekaligus
 * (paritas dengan "Atur Jadwal Massal" di website > Karyawan > Jadwal & Gaji > Jadwal Kerja).
 */
export default function KaryawanJadwalSalinModal({ visible, sourceId, payload, onClose }: Props) {
  const { begin, isCurrent } = useRequestGuard();
  const [list, setList] = useState<{ id: number; nama: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);

  useEffect(() => {
    if (!visible) return;
    const requestId = begin();
    setSelected([]);
    setLoading(true);
    (async () => {
      try {
        const res = await ApiService.authenticatedRequest('/get/karyawan');
        if (!isCurrent(requestId)) return;
        setList(res?.status && Array.isArray(res.data) ? res.data.filter((k: any) => k.id !== sourceId) : []);
      } catch (e) {
        if (!isCurrent(requestId)) return;
        Alert.alert('Error', 'Gagal memuat daftar karyawan');
      } finally {
        if (isCurrent(requestId)) setLoading(false);
      }
    })();
  }, [visible, sourceId, begin, isCurrent]);

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allSelected = list.length > 0 && selected.length === list.length;

  const terapkan = async () => {
    if (selected.length === 0) {
      Alert.alert('Validasi', 'Pilih minimal 1 karyawan');
      return;
    }
    try {
      setSaving(true);
      const res = await ApiService.authenticatedRequest('/api/karyawan/schedule/bulk', {
        method: 'POST',
        body: JSON.stringify({ ...payload, karyawan_ids: selected }),
      });
      if (res?.status) {
        Alert.alert('Sukses', `Jadwal diterapkan ke ${selected.length} karyawan`);
        onClose();
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan jadwal');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modal}>
          <Text style={styles.title}>Terapkan Jadwal ke Karyawan Lain</Text>
          <Text style={styles.hint}>Jadwal yang sedang tampil di layar akan menimpa jadwal karyawan yang dipilih.</Text>

          {loading ? (
            <ActivityIndicator style={{ marginVertical: 24 }} color="#f59e0b" />
          ) : (
            <>
              <TouchableOpacity style={styles.row} onPress={() => setSelected(allSelected ? [] : list.map((k) => k.id))}>
                <Ionicons name={allSelected ? 'checkbox' : 'square-outline'} size={20} color={allSelected ? '#f59e0b' : '#9ca3af'} />
                <Text style={[styles.name, { fontWeight: '700' }]}>Pilih semua ({list.length})</Text>
              </TouchableOpacity>
              <FlatList
                data={list}
                keyExtractor={(k) => String(k.id)}
                style={{ maxHeight: 320 }}
                ListEmptyComponent={<Text style={styles.hint}>Tidak ada karyawan lain.</Text>}
                renderItem={({ item }) => {
                  const on = selected.includes(item.id);
                  return (
                    <TouchableOpacity style={styles.row} onPress={() => toggle(item.id)}>
                      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? '#f59e0b' : '#9ca3af'} />
                      <Text style={styles.name}>{item.nama}</Text>
                    </TouchableOpacity>
                  );
                }}
              />
            </>
          )}

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.saveBtn, (saving || loading) && { opacity: 0.6 }]} disabled={saving || loading} onPress={terapkan}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveText}>Terapkan ({selected.length})</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modal: { backgroundColor: '#fff', borderRadius: 14, padding: 18, maxHeight: '90%' },
  title: { fontSize: 16, fontWeight: '700', color: '#111827' },
  hint: { fontSize: 11, color: '#6b7280', marginTop: 4, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  name: { flex: 1, fontSize: 14, color: '#111827' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f3f4f6' },
  cancelText: { fontSize: 13, fontWeight: '600', color: '#4b5563' },
  saveBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f59e0b', minWidth: 110, alignItems: 'center' },
  saveText: { fontSize: 13, fontWeight: '700', color: '#fff' },
});
