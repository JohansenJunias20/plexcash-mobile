// Riwayat Scan In: cari resi yang sudah di-scan, lalu tambahkan video unboxing / foto resi
// (mis. saat scan tadi lupa mencentang "Video unboxing + foto resi").
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal, View, Text, TextInput, FlatList, TouchableOpacity, ActivityIndicator, StyleSheet, Alert, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { CatatanTeks, MediaInfo, MediaJenis, LABEL, MediaStatusBaris, idOrderDari, lampiranJenis, tangkapLaluUnggah } from './unboxingMedia';
import { RekamVideoHost } from './RekamVideoModal';

interface Props {
  visible: boolean;
  onClose: () => void;
  gdriveConnected: boolean;
}

interface Lampiran { loading: boolean; files: any[] }

const LIMIT = 20;

export default function RiwayatScanInModal({ visible, onClose, gdriveConnected }: Props) {
  const [cari, setCari] = useState('');
  const [cariAktif, setCariAktif] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [buka, setBuka] = useState<number | null>(null);
  const [lampiran, setLampiran] = useState<Record<number, Lampiran>>({});
  const [media, setMedia] = useState<Record<number, { video?: MediaInfo; foto?: MediaInfo }>>({});
  const [kameraSibuk, setKameraSibuk] = useState(false);
  const daftarGuard = useRequestGuard();
  const lampiranReq = useRef<Record<number, number>>({});

  // Kotak cari: tunggu 400 ms setelah berhenti mengetik
  useEffect(() => {
    const t = setTimeout(() => setCariAktif(cari.trim()), 400);
    return () => clearTimeout(t);
  }, [cari]);

  const muat = useCallback(async (hal: number) => {
    const reqId = daftarGuard.begin();
    setLoading(true);
    try {
      const qs = `resi=${encodeURIComponent(cariAktif)}&page=${hal}&limit=${LIMIT}`;
      const res = await ApiService.get(`/scanin/search?${qs}`);
      if (!daftarGuard.isCurrent(reqId)) return;
      if (!res?.status) throw new Error(res?.reason || 'Gagal memuat riwayat');
      const data = res.data || [];
      setRows(prev => (hal === 1 ? data : [...prev, ...data]));
      setPage(hal);
      setTotalPages(res.pagination?.total_pages || 1);
    } catch (e: any) {
      if (!daftarGuard.isCurrent(reqId)) return;
      if (hal === 1) setRows([]);
      Alert.alert('Riwayat Scan In', e?.message || 'Gagal memuat riwayat');
    } finally {
      if (daftarGuard.isCurrent(reqId)) setLoading(false);
    }
  }, [cariAktif, daftarGuard]);

  useEffect(() => {
    if (!visible) {
      daftarGuard.invalidate();
      return;
    }
    setBuka(null);
    muat(1);
  }, [visible, muat, daftarGuard]);

  const muatLampiran = useCallback(async (row: any) => {
    const idOrder = idOrderDari(row);
    if (!idOrder) return;
    const reqId = (lampiranReq.current[row.id] || 0) + 1;
    lampiranReq.current[row.id] = reqId;
    setLampiran(prev => ({ ...prev, [row.id]: { loading: true, files: prev[row.id]?.files || [] } }));
    try {
      const res = await ApiService.get(`/google-drive/attachments?type=ecommerce_pesanan&id=${encodeURIComponent(idOrder)}`);
      if (lampiranReq.current[row.id] !== reqId) return;
      setLampiran(prev => ({ ...prev, [row.id]: { loading: false, files: res?.status ? res.data || [] : [] } }));
    } catch {
      if (lampiranReq.current[row.id] !== reqId) return;
      setLampiran(prev => ({ ...prev, [row.id]: { loading: false, files: prev[row.id]?.files || [] } }));
    }
  }, []);

  const ketukBaris = (row: any) => {
    if (buka === row.id) { setBuka(null); return; }
    setBuka(row.id);
    muatLampiran(row);
  };

  const ambil = async (row: any, jenis: MediaJenis) => {
    if (!gdriveConnected) {
      Alert.alert('Google Drive belum terhubung', 'Hubungkan Google Drive di menu Setting terlebih dahulu.');
      return;
    }
    if (kameraSibuk) return;
    setKameraSibuk(true);
    try {
      await tangkapLaluUnggah(
        jenis,
        idOrderDari(row),
        row.resi,
        info => setMedia(prev => ({ ...prev, [row.id]: { ...prev[row.id], [jenis]: info } })),
        berhasil => { if (berhasil) muatLampiran(row); },
      );
    } finally {
      setKameraSibuk(false);
    }
  };

  const renderBaris = ({ item }: { item: any }) => {
    const terbuka = buka === item.id;
    const idOrder = idOrderDari(item);
    const lmp = lampiran[item.id];
    const m = media[item.id] || {};
    return (
      <View style={gaya.kartu}>
        <TouchableOpacity style={gaya.kepala} onPress={() => ketukBaris(item)} activeOpacity={0.7}>
          <View style={{ flex: 1 }}>
            <Text style={gaya.resi}>{item.resi}</Text>
            <Text style={gaya.info}>
              {item.time_scan ? new Date(item.time_scan).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'}
            </Text>
            {(item.shop_name || item.platform) && (
              <Text style={gaya.info} numberOfLines={1}>{[item.shop_name, item.platform].filter(Boolean).join(' • ')}</Text>
            )}
            {item.buyer_username ? <Text style={gaya.info} numberOfLines={1}>Pembeli: {item.buyer_username}</Text> : null}
          </View>
          <Ionicons name={terbuka ? 'chevron-up' : 'chevron-down'} size={20} color="#6B7280" />
        </TouchableOpacity>

        {terbuka && (
          <View style={gaya.isi}>
            {!idOrder ? (
              <Text style={gaya.peringatan}>Pesanan untuk resi ini tidak ditemukan, jadi tidak bisa diberi lampiran.</Text>
            ) : (
              (['video', 'foto'] as MediaJenis[]).map(jenis => {
                const ada = lampiranJenis(lmp?.files || [], jenis);
                const sibuk = m[jenis]?.status === 'merekam' || m[jenis]?.status === 'mengunggah';
                return (
                  <View key={jenis} style={gaya.bagian}>
                    <Text style={gaya.judulBagian}>{LABEL[jenis]}</Text>
                    {lmp?.loading && !lmp.files.length ? (
                      <ActivityIndicator size="small" color="#f59e0b" style={{ alignSelf: 'flex-start' }} />
                    ) : ada.length === 0 ? (
                      <Text style={gaya.kosong}>Belum ada</Text>
                    ) : (
                      ada.map((f: any) => (
                        <View key={f.file_id || f.id}>
                          <TouchableOpacity style={gaya.file} onPress={() => f.web_view_link && Linking.openURL(f.web_view_link)}>
                            <Ionicons name={jenis === 'video' ? 'play-circle-outline' : 'image-outline'} size={16} color="#2563EB" />
                            <Text style={gaya.fileTeks} numberOfLines={1}>{f.file_name}</Text>
                          </TouchableOpacity>
                          {f.catatan ? <CatatanTeks catatan={f.catatan} /> : null}
                        </View>
                      ))
                    )}
                    {m[jenis] && <MediaStatusBaris jenis={jenis} info={m[jenis]!} />}
                    <TouchableOpacity
                      style={[gaya.tombol, (!gdriveConnected || kameraSibuk || sibuk) && { opacity: 0.5 }]}
                      disabled={kameraSibuk || sibuk}
                      onPress={() => ambil(item, jenis)}
                    >
                      <Ionicons name={jenis === 'video' ? 'videocam-outline' : 'camera-outline'} size={16} color="#FFFFFF" />
                      <Text style={gaya.tombolTeks}>
                        {ada.length > 0 ? 'Tambah lagi' : jenis === 'video' ? 'Rekam video unboxing' : 'Ambil foto resi'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
            {!gdriveConnected && <Text style={gaya.peringatan}>Hubungkan Google Drive di menu Setting agar bisa menambah lampiran.</Text>}
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={gaya.layar} edges={['top', 'bottom']}>
        <View style={gaya.header}>
          <Text style={gaya.judul}>Riwayat Scan In</Text>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={26} color="#111827" />
          </TouchableOpacity>
        </View>
        <View style={gaya.cariWrap}>
          <Ionicons name="search" size={18} color="#6B7280" />
          <TextInput
            style={gaya.cari}
            value={cari}
            onChangeText={setCari}
            placeholder="Cari nomor resi"
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {cari.length > 0 && (
            <TouchableOpacity onPress={() => setCari('')}>
              <Ionicons name="close-circle" size={18} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>
        <Text style={gaya.petunjuk}>Ketuk resi untuk melihat atau menambah video unboxing dan foto resi.</Text>
        <FlatList
          data={rows}
          keyExtractor={(item, i) => `${item.id}-${item.order_id ?? i}`}
          renderItem={renderBaris}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (!loading && page < totalPages) muat(page + 1); }}
          refreshing={loading && page === 1 && rows.length > 0}
          onRefresh={() => muat(1)}
          ListEmptyComponent={
            loading ? <ActivityIndicator style={{ marginTop: 40 }} color="#f59e0b" />
              : <Text style={gaya.kosongDaftar}>Belum ada riwayat scan</Text>
          }
          ListFooterComponent={loading && rows.length > 0 && page > 0 ? <ActivityIndicator style={{ marginVertical: 12 }} color="#f59e0b" /> : null}
        />
      </SafeAreaView>
      <RekamVideoHost />
    </Modal>
  );
}

const gaya = StyleSheet.create({
  layar: { flex: 1, backgroundColor: '#F3F4F6' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  judul: { fontSize: 18, fontWeight: '700', color: '#111827' },
  cariWrap: { flexDirection: 'row', alignItems: 'center', margin: 12, marginBottom: 4, paddingHorizontal: 10, backgroundColor: '#FFFFFF', borderRadius: 8, borderWidth: 1, borderColor: '#E5E7EB' },
  cari: { flex: 1, paddingVertical: 8, paddingHorizontal: 8, fontSize: 14, color: '#111827' },
  petunjuk: { fontSize: 12, color: '#6B7280', marginHorizontal: 14 },
  kartu: { backgroundColor: '#FFFFFF', borderRadius: 10, marginBottom: 10, overflow: 'hidden' },
  kepala: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  resi: { fontSize: 15, fontWeight: '700', color: '#111827' },
  info: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  isi: { borderTopWidth: 1, borderTopColor: '#F3F4F6', padding: 12, paddingTop: 4 },
  bagian: { marginTop: 10 },
  judulBagian: { fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 4 },
  kosong: { fontSize: 12, color: '#9CA3AF' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3 },
  fileTeks: { fontSize: 12, color: '#2563EB', flexShrink: 1 },
  tombol: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, backgroundColor: '#f59e0b' },
  tombolTeks: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  peringatan: { fontSize: 12, color: '#B45309', marginTop: 8 },
  kosongDaftar: { textAlign: 'center', color: '#9CA3AF', marginTop: 40 },
});
