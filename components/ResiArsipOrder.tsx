import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy'; // API lama (downloadAsync dll.) hanya ada di /legacy sejak SDK 54
import * as Sharing from 'expo-sharing';
import ApiService from '../services/api';
import { useRequestGuard } from '../hooks/useRequestGuard';

type ItemArsip = {
  id: number;
  dibuat: string; // 'YYYY-MM-DD HH:mm:ss' (WIB)
  dicetak_oleh: string;
  jumlah_resi: number;
  ukuran_byte: number;
  terkunci: boolean;
};

function formatWaktu(s: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : String(s || '');
}

function formatUkuran(b: number): string {
  if (!Number.isFinite(b) || b <= 0) return '';
  return b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

/**
 * Resi (PDF) yang sudah pernah dicetak, tersimpan di server (arsip per cetakan, masa simpan mengikuti server).
 * Tetap bisa dibuka walau pesanan sudah Perjalanan/Selesai, saat API marketplace tak lagi memberi dokumen resi.
 * Server: GET /get/print/arsip?no_order= dan GET /get/print/arsip/:id/unduh (sudah dipakai web).
 * Tidak menampilkan apa pun bila tidak ada arsip.
 */
export default function ResiArsipOrder({ noOrder, bookingSn }: { noOrder: string; bookingSn?: string }) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [items, setItems] = useState<ItemArsip[]>([]);
  const [masaSimpan, setMasaSimpan] = useState<number | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);

  const muat = useCallback(async () => {
    const requestId = begin();
    setItems([]);
    if (!noOrder) return;
    try {
      const res = await ApiService.authenticatedRequest(`/get/print/arsip?no_order=${encodeURIComponent(noOrder)}${bookingSn && bookingSn !== noOrder ? `&lainnya=${encodeURIComponent(bookingSn)}` : ''}`);
      if (!isCurrent(requestId)) return;
      if (res?.status && Array.isArray(res.data)) {
        setItems(res.data);
        setMasaSimpan(Number(res.masa_simpan_hari) || null);
      }
    } catch {
      // arsip hanya tambahan: gagal memuat tidak boleh mengganggu detail pesanan
    }
  }, [noOrder, bookingSn, begin, isCurrent]);

  useEffect(() => {
    muat();
    return () => invalidate();
  }, [muat, invalidate]);

  const buka = async (a: ItemArsip) => {
    if (openingId !== null) return;
    setOpeningId(a.id);
    let fileUri = '';
    try {
      const headers = await ApiService.getAuthHeader();
      fileUri = `${(FileSystem as any).cacheDirectory || ''}Resi_${noOrder}_${a.id}.pdf`;
      const hasil = await FileSystem.downloadAsync(`${ApiService.getApiBaseUrl()}/get/print/arsip/${a.id}/unduh`, fileUri, { headers });
      if (hasil.status !== 200) {
        await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
        Alert.alert('Resi tidak ditemukan', hasil.status === 404 ? 'Arsip resi sudah lewat masa simpan atau berkasnya tidak ada lagi.' : `Gagal mengunduh resi (kode ${hasil.status}).`);
        return;
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(hasil.uri, { mimeType: 'application/pdf', dialogTitle: `Resi ${noOrder}`, UTI: 'com.adobe.pdf' });
      } else {
        Alert.alert('Tidak Didukung', 'Fitur berbagi berkas tidak tersedia di perangkat ini.');
      }
    } catch (e: any) {
      Alert.alert('Gagal', e?.message || 'Gagal mengunduh resi');
    } finally {
      setOpeningId(null);
    }
  };

  if (items.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Ionicons name="document-text-outline" size={20} color="#6B7280" />
        <View style={{ flex: 1 }}>
          <Text style={styles.judul}>Resi Tersimpan di Server</Text>
          <Text style={styles.sub}>
            Resi yang pernah dicetak, bisa dibuka lagi walau pesanan sudah dikirim/sampai
            {masaSimpan ? ` (disimpan ${masaSimpan} hari)` : ''}.
          </Text>
        </View>
      </View>
      {items.map(a => (
        <TouchableOpacity key={a.id} style={styles.baris} activeOpacity={0.6} onPress={() => buka(a)} disabled={openingId !== null}>
          <View style={{ flex: 1 }}>
            <Text style={styles.waktu}>{formatWaktu(a.dibuat)}{a.dicetak_oleh ? ` · ${a.dicetak_oleh.split('@')[0]}` : ''}</Text>
            <Text style={styles.meta}>
              {a.jumlah_resi} resi{formatUkuran(a.ukuran_byte) ? ` · ${formatUkuran(a.ukuran_byte)}` : ''}
              {a.terkunci ? ' · PDF dikunci PIN' : ''}
            </Text>
          </View>
          {openingId === a.id ? (
            <ActivityIndicator size="small" color="#2563EB" />
          ) : (
            <Ionicons name="share-outline" size={22} color="#2563EB" />
          )}
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 6 },
  judul: { fontSize: 12, color: '#6B7280' },
  sub: { fontSize: 11, color: '#9CA3AF', marginTop: 2 },
  baris: { flexDirection: 'row', alignItems: 'center', marginLeft: 32, paddingVertical: 8, gap: 8 },
  waktu: { fontSize: 14, color: '#111827', fontWeight: '600' },
  meta: { fontSize: 12, color: '#6B7280', marginTop: 1 },
});
