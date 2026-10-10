import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import {
  Chip,
  EmptyState,
  KeyValue,
  formatIDR,
  formatNumber,
  formatTanggalServer,
  getErrorMessage,
  getRequestError,
  num,
  styles as shared,
} from './valasShared';

interface KartuEntry {
  id: number;
  tanggal: string;
  tipe: 'MASUK' | 'KELUAR';
  jumlah: number;
  kurs_hpp: number;
  total_idr: number;
  keterangan: string;
  referensi: string;
}

interface Props {
  visible: boolean;
  idValas: number | null;
  kodeValas: string;
  namaValas: string;
  simbol: string;
  onClose: () => void;
}

// Kartu stok valas: GET /get/valas_kartu_stok/:id_valas (masuk = pembelian/opname +, keluar = DP/opname -), saldo berjalan
export default function KartuStokValasModal({ visible, idValas, kodeValas, namaValas, simbol, onClose }: Props) {
  const [entries, setEntries] = useState<KartuEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  useEffect(() => {
    if (!visible || !idValas) {
      invalidate();
      return;
    }
    // Kosongkan data mata uang sebelumnya agar tidak sempat tampil
    setEntries([]);
    setError(null);
    const requestId = begin();
    setLoading(true);
    (async () => {
      try {
        const res = await ApiService.get(`/get/valas_kartu_stok/${idValas}`);
        if (!isCurrent(requestId)) return;
        if (res?.status) {
          setEntries(Array.isArray(res.data) ? res.data : []);
        } else {
          setError(getErrorMessage(res?.reason, 'Gagal memuat kartu stok'));
        }
      } catch (e: any) {
        if (!isCurrent(requestId)) return;
        setError(getRequestError(e, 'Gagal memuat kartu stok'));
      } finally {
        if (isCurrent(requestId)) setLoading(false);
      }
    })();
  }, [visible, idValas, begin, isCurrent, invalidate]);

  const rows = useMemo(() => {
    let saldo = 0;
    return entries.map((e) => {
      const jumlah = num(e.jumlah);
      saldo += e.tipe === 'MASUK' ? jumlah : -jumlah;
      return { ...e, jumlah, saldo };
    });
  }, [entries]);

  const insets = useScreenInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[local.container, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={local.header}>
          <View style={{ flex: 1 }}>
            <Text style={local.title}>Kartu Stok Valas</Text>
            <Text style={local.subtitle}>
              {kodeValas} ({namaValas})
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={26} color="#374151" />
          </TouchableOpacity>
        </View>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color="#f59e0b" />
        ) : error ? (
          <Text style={local.error}>{error}</Text>
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(r, i) => `${r.referensi}-${i}`}
            contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
            ListEmptyComponent={<EmptyState text="Belum ada transaksi untuk mata uang ini." />}
            ListFooterComponent={
              rows.length > 0 ? <Text style={local.footer}>{rows.length} transaksi ditemukan</Text> : null
            }
            renderItem={({ item: r }) => {
              const masuk = r.tipe === 'MASUK';
              return (
                <View style={[shared.rowCard, { borderLeftWidth: 3, borderLeftColor: masuk ? '#16a34a' : '#dc2626' }]}>
                  <View style={shared.rowCardHeader}>
                    <Text style={local.ref}>{r.referensi}</Text>
                    <Chip label={r.tipe} color={masuk ? 'green' : 'red'} />
                  </View>
                  <Text style={shared.rowCardDate}>{formatTanggalServer(r.tanggal)}</Text>
                  <KeyValue
                    label={masuk ? `Masuk (${simbol})` : `Keluar (${simbol})`}
                    value={formatNumber(r.jumlah)}
                    color={masuk ? '#16a34a' : '#dc2626'}
                    bold
                  />
                  <KeyValue label={`Saldo (${simbol})`} value={formatNumber(r.saldo)} bold />
                  <KeyValue label="Kurs/HPP (IDR)" value={formatNumber(num(r.kurs_hpp))} />
                  <KeyValue label="Total IDR" value={formatIDR(num(r.total_idr))} />
                  {r.keterangan ? <KeyValue label="Keterangan" value={r.keterangan} /> : null}
                </View>
              );
            }}
          />
        )}
      </View>
    </Modal>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  title: { fontSize: 17, fontWeight: '700', color: '#111827' },
  subtitle: { fontSize: 13, color: '#6b7280', marginTop: 2 },
  ref: { fontSize: 13, fontWeight: '700', color: '#111827' },
  error: { color: '#dc2626', textAlign: 'center', marginTop: 40, paddingHorizontal: 24 },
  footer: { textAlign: 'center', color: '#9ca3af', fontSize: 12, marginTop: 4 },
});
