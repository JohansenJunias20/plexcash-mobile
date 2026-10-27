import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import ValasHistoryView from './ValasHistoryView';
import LampiranValasModal, { LampiranTarget } from './LampiranValasModal';
import EditPembelianValasModal from './EditPembelianValasModal';
import {
  KeyValue,
  PembelianHistory,
  formatIDR,
  formatNumber,
  formatTanggalServer,
  getErrorMessage,
  getRequestError,
  num,
  styles,
  useValasHistory,
} from './valasShared';

interface Props {
  isGDriveConnected: boolean;
  // Naik setiap ada transaksi baru/terhapus di tab lain agar daftar dimuat ulang
  refreshKey: number;
  onChanged: () => void;
}

// Tab "Riwayat Pembelian": GET /get/valas_pembelian/:start/:end, ubah via PUT dan hapus via DELETE /valas/pembelian/:id
export default function RiwayatPembelianTab({ isGDriveConnected, refreshKey, onChanged }: Props) {
  const [lampiran, setLampiran] = useState<LampiranTarget | null>(null);
  const [editItem, setEditItem] = useState<PembelianHistory | null>(null);
  const { range, data, loading, error, applyRange, reload } = useValasHistory<PembelianHistory>('valas_pembelian');
  const deletingRef = useRef(false);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const doDelete = async (id: number) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const res = await ApiService.delete(`/valas/pembelian/${id}`, {});
      if (res?.status) {
        Alert.alert('Sukses', 'Pembelian valas berhasil dihapus');
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menghapus pembelian valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menghapus pembelian valas'));
    } finally {
      deletingRef.current = false;
    }
  };

  const confirmDelete = (id: number) =>
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus transaksi pembelian valas ini? Stok dan HPP rata-rata akan dihitung ulang.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => doDelete(id) },
      ]
    );

  return (
    <>
    <ValasHistoryView<PembelianHistory>
      range={range}
      data={data}
      loading={loading}
      error={error}
      onApplyRange={applyRange}
      onReload={reload}
      keyExtractor={(i) => String(i.id)}
      emptyText="Tidak ada data pembelian valas"
      footerCount={(n) => `${n} pembelian ditemukan`}
      renderItem={(item) => (
        <View style={styles.rowCard}>
          <View style={styles.rowCardHeader}>
            <Text style={styles.rowCardTitle}>
              {item.kode_valas} - {item.nama_valas}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <TouchableOpacity
                onPress={() =>
                  setLampiran({ type: 'valas_pembelian', id: item.id, title: `Lampiran Pembelian Valas #${item.id}` })
                }
                hitSlop={8}
              >
                <Ionicons name="attach" size={22} color="#3b82f6" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setEditItem(item)} hitSlop={8}>
                <Ionicons name="create-outline" size={20} color="#f59e0b" />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => confirmDelete(item.id)} hitSlop={8}>
                <Ionicons name="trash-outline" size={20} color="#ef4444" />
              </TouchableOpacity>
            </View>
          </View>
          <Text style={styles.rowCardDate}>{formatTanggalServer(item.tanggal)}</Text>
          <KeyValue label="Jumlah" value={`${item.simbol ? `${item.simbol} ` : ''}${formatNumber(num(item.jumlah))}`} />
          <KeyValue label="Kurs" value={formatNumber(num(item.kurs))} />
          <KeyValue label="Total (IDR)" value={formatIDR(num(item.total_idr))} bold />
          <KeyValue
            label="Metode Bayar"
            value={`${item.kode_baganakun}${item.nama_baganakun ? ` - ${item.nama_baganakun}` : ''}`}
          />
          {item.keterangan ? <KeyValue label="Keterangan" value={item.keterangan} /> : null}
        </View>
      )}
    />
    <LampiranValasModal target={lampiran} isGDriveConnected={isGDriveConnected} onClose={() => setLampiran(null)} />
    <EditPembelianValasModal item={editItem} onClose={() => setEditItem(null)} onSaved={onChanged} />
    </>
  );
}
