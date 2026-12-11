import React, { useCallback, useEffect, useState } from 'react';
import { Modal, View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

// Daftar template WhatsApp (Meta) HANYA-LIHAT di HP: status, kategori, alasan ditolak.
// Mengajukan template, mengirim template, dan broadcast sengaja hanya di website (butuh layar lebar, unggah gambar/CSV, dan konfirmasi berlapis).
// API: GET /api/whatsapp/template, POST /api/whatsapp/template/segarkan

interface Template {
  id: number;
  nama: string;
  bahasa: string;
  kategori: string;
  status: string;
  kualitas: string | null;
  alasan_ditolak: string | null;
  teks_body: string;
  tidak_didukung: string | null;
}

const LABEL: Record<string, string> = {
  APPROVED: 'Disetujui', PENDING: 'Menunggu review', REJECTED: 'Ditolak', PAUSED: 'Dijeda Meta', DISABLED: 'Dinonaktifkan', IN_APPEAL: 'Banding', FLAGGED: 'Ditandai', PENDING_DELETION: 'Akan dihapus',
};
const WARNA: Record<string, string> = {
  APPROVED: '#059669', PENDING: '#d97706', IN_APPEAL: '#d97706', PAUSED: '#d97706', FLAGGED: '#d97706', REJECTED: '#dc2626', DISABLED: '#dc2626', PENDING_DELETION: '#6b7280',
};

export default function WhatsAppTemplateModal({ visible, onClose, phoneNumberId }: { visible: boolean; onClose: () => void; phoneNumberId?: string }) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [daftar, setDaftar] = useState<Template[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [menyegarkan, setMenyegarkan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const qs = phoneNumberId ? `&phone_number_id=${encodeURIComponent(phoneNumberId)}` : '';

  const muat = useCallback(async () => {
    const requestId = begin();
    setMemuat(true);
    try {
      const res = await ApiService.get(`/api/whatsapp/template?status=${encodeURIComponent(filter)}${qs}`);
      if (!isCurrent(requestId)) return;
      if (res?.status) {
        setDaftar(res.templates || []);
        setGalat(null);
      } else {
        setDaftar([]);
        setGalat(res?.reason || 'Gagal memuat template');
      }
    } catch {
      if (isCurrent(requestId)) setGalat('Tidak bisa terhubung ke server');
    } finally {
      if (isCurrent(requestId)) setMemuat(false);
    }
  }, [begin, isCurrent, filter, qs]);

  useEffect(() => {
    if (!visible) {
      invalidate();
      return;
    }
    muat();
  }, [visible, muat, invalidate]);

  const segarkan = async () => {
    setMenyegarkan(true);
    try {
      const res = await ApiService.post(`/api/whatsapp/template/segarkan${phoneNumberId ? `?phone_number_id=${encodeURIComponent(phoneNumberId)}` : ''}`, {});
      if (!res?.status) setGalat(res?.reason || 'Gagal menyegarkan dari Meta');
      else await muat();
    } catch {
      setGalat('Tidak bisa terhubung ke server');
    } finally {
      setMenyegarkan(false);
    }
  };

  const FILTER = ['', 'APPROVED', 'PENDING', 'REJECTED', 'PAUSED'];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.iconBtn}><Ionicons name="close" size={24} color="#fff" /></TouchableOpacity>
          <Text style={styles.title}>Template WhatsApp</Text>
          <TouchableOpacity onPress={segarkan} disabled={menyegarkan} style={styles.iconBtn}>
            {menyegarkan ? <ActivityIndicator color="#fff" /> : <Ionicons name="refresh" size={22} color="#fff" />}
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.chips}>
          {FILTER.map((f) => (
            <TouchableOpacity key={f || 'semua'} style={[styles.chip, filter === f && styles.chipAktif]} onPress={() => setFilter(f)}>
              <Text style={[styles.chipText, filter === f && { color: '#fff' }]}>{f ? LABEL[f] : 'Semua'}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={styles.catatan}>Hanya melihat status. Untuk mengajukan, mengirim template, atau broadcast, gunakan versi website.</Text>
        {memuat && daftar.length === 0 ? (
          <ActivityIndicator size="large" color="#25D366" style={{ marginTop: 40 }} />
        ) : galat ? (
          <Text style={[styles.info, { color: '#b45309' }]}>{galat}</Text>
        ) : (
          <FlatList
            data={daftar}
            keyExtractor={(i) => String(i.id)}
            ListEmptyComponent={<Text style={styles.info}>Belum ada template. Segarkan dari Meta (ikon di kanan atas) atau ajukan lewat website.</Text>}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <View style={styles.rowTop}>
                  <Text style={styles.nama} numberOfLines={1}>{item.nama}</Text>
                  <View style={[styles.badge, { backgroundColor: WARNA[item.status] || '#6b7280' }]}><Text style={styles.badgeText}>{LABEL[item.status] || item.status}</Text></View>
                </View>
                <Text style={styles.meta}>{item.kategori} | {item.bahasa}{item.kualitas ? ` | kualitas ${item.kualitas}` : ''}</Text>
                <Text style={styles.body} numberOfLines={3}>{item.teks_body}</Text>
                {item.status === 'REJECTED' && !!item.alasan_ditolak && <Text style={styles.tolak}>Ditolak: {item.alasan_ditolak}</Text>}
                {!!item.tidak_didukung && <Text style={styles.meta}>{item.tidak_didukung}</Text>}
              </View>
            )}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#075e54', paddingHorizontal: 8, paddingVertical: 10 },
  iconBtn: { padding: 6, minWidth: 36, alignItems: 'center' },
  title: { flex: 1, color: '#fff', fontSize: 18, fontWeight: '700', marginLeft: 6 },
  chips: { paddingHorizontal: 10, paddingVertical: 8, gap: 8 },
  chip: { borderWidth: 1, borderColor: '#25D366', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 5 },
  chipAktif: { backgroundColor: '#25D366' },
  chipText: { color: '#075e54', fontSize: 13 },
  catatan: { fontSize: 12, color: '#6b7280', paddingHorizontal: 12, paddingBottom: 6 },
  info: { textAlign: 'center', color: '#6b7280', marginTop: 40, paddingHorizontal: 24, fontSize: 14 },
  row: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e5e7eb' },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nama: { flex: 1, fontSize: 15, fontWeight: '700', color: '#111827', marginRight: 8 },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  meta: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  body: { fontSize: 13, color: '#374151', marginTop: 4 },
  tolak: { fontSize: 12, color: '#dc2626', marginTop: 4 },
});
