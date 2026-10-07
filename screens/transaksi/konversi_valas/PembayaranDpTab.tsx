import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import SearchSupplierModal, { SupplierItem } from '../../../components/pembelian/SearchSupplierModal';
import ValasHistoryView from './ValasHistoryView';
import {
  DpHistory,
  KeyValue,
  StokValas,
  ValasMaster,
  CurrencyChips,
  DateTimeField,
  FieldLabel,
  HelperText,
  ReadOnlyField,
  SectionCard,
  SegmentedToggle,
  SelectorField,
  SubmitButton,
  TabScroll,
  formatIDR,
  formatNumber,
  formatTanggalServer,
  getErrorMessage,
  getRequestError,
  getValasAccountCode,
  num,
  sanitizeDecimal,
  styles,
  toServerDate,
  useValasHistory,
} from './valasShared';

interface Props {
  valasMaster: ValasMaster[];
  stokValas: StokValas[];
  refreshKey: number;
  onChanged: () => void;
}

// Tab "Pembayaran DP": pakai stok valas untuk bayar DP supplier (POST /valas/dp_pembelian).
// Nilai IDR = jumlah x HPP rata-rata saat ini (dihitung server).
export default function PembayaranDpTab({ valasMaster, stokValas, refreshKey, onChanged }: Props) {
  const [view, setView] = useState<'form' | 'riwayat'>('form');

  const savingRef = useRef(false);
  const deletingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [supplier, setSupplier] = useState<SupplierItem | null>(null);
  const [pickingSupplier, setPickingSupplier] = useState(false);
  const [idValas, setIdValas] = useState<number | null>(null);
  const [kodeValas, setKodeValas] = useState('');
  const [tanggal, setTanggal] = useState<Date>(new Date());
  const [jumlah, setJumlah] = useState('');
  const [idPembelian, setIdPembelian] = useState('');
  const [keterangan, setKeterangan] = useState('');

  const history = useValasHistory<DpHistory>('valas_dp_pembelian');
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    history.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const selectedStok = stokValas.find((s) => s.id_valas === idValas);
  const currentHpp = num(selectedStok?.hpp_rata_rata);
  const availableStok = num(selectedStok?.stok);
  const estimatedTotal = num(jumlah) * currentHpp;
  const simbol = selectedStok?.simbol_valas || valasMaster.find((v) => v.id === idValas)?.simbol || '';

  const reset = () => {
    setSupplier(null);
    setIdValas(null);
    setKodeValas('');
    setTanggal(new Date());
    setJumlah('');
    setIdPembelian('');
    setKeterangan('');
  };

  const handleSubmit = async () => {
    if (savingRef.current) return;

    if (!supplier) return Alert.alert('Error', 'Pilih supplier terlebih dahulu');
    if (!idValas) return Alert.alert('Error', 'Pilih mata uang terlebih dahulu');
    if (num(jumlah) <= 0) return Alert.alert('Error', 'Jumlah valas harus lebih dari 0');
    if (!kodeValas) return Alert.alert('Error', 'Akun valas tidak valid. Pilih mata uang yang didukung.');
    if (selectedStok && num(jumlah) > availableStok) {
      return Alert.alert('Error', `Stok tidak mencukupi. Stok tersedia: ${formatNumber(availableStok)}`);
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const res = await ApiService.post('/valas/dp_pembelian', {
        id_pembelian: idPembelian.trim() || null,
        id_supplier: supplier.id,
        id_valas: idValas,
        tanggal: toServerDate(tanggal),
        jumlah_valas: num(jumlah),
        kode_ba_valas: kodeValas,
        keterangan: keterangan.trim(),
      });
      if (res?.status) {
        Alert.alert('Sukses', 'Pembayaran DP dengan valas berhasil disimpan');
        reset();
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menyimpan pembayaran DP'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menyimpan pembayaran DP'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const doDelete = async (id: number) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const res = await ApiService.delete(`/valas/dp_pembelian/${id}`, {});
      if (res?.status) {
        Alert.alert('Sukses', 'Pembayaran DP berhasil dihapus dan stok dikembalikan');
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menghapus pembayaran DP'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menghapus pembayaran DP'));
    } finally {
      deletingRef.current = false;
    }
  };

  const confirmDelete = (id: number) =>
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus transaksi pembayaran DP ini? Stok valas akan dikembalikan.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => doDelete(id) },
      ]
    );

  return (
    <View style={{ flex: 1 }}>
      <SegmentedToggle
        options={[
          { key: 'form', label: 'Form DP' },
          { key: 'riwayat', label: 'Riwayat' },
        ]}
        value={view}
        onChange={(k) => setView(k as 'form' | 'riwayat')}
      />

      {view === 'form' ? (
        <TabScroll>
          <SectionCard
            title="Pembayaran DP dengan Valas"
            subtitle="Gunakan stok valas untuk membayar down payment (DP) kepada supplier"
          >
            <FieldLabel first>Supplier *</FieldLabel>
            <SelectorField
              text={supplier?.nama || ''}
              placeholder="Pilih Supplier"
              onPress={() => setPickingSupplier(true)}
            />

            <FieldLabel>Mata Uang *</FieldLabel>
            <CurrencyChips
              options={valasMaster}
              value={idValas}
              onChange={(v) => {
                setIdValas(v.id);
                setKodeValas(getValasAccountCode(v.kode));
              }}
            />

            <FieldLabel>Jumlah Valas *</FieldLabel>
            <TextInput
              style={styles.input}
              value={jumlah}
              onChangeText={(v) => setJumlah(sanitizeDecimal(v))}
              placeholder="0"
              keyboardType="decimal-pad"
            />
            {idValas ? <HelperText>Stok tersedia: {formatNumber(availableStok)}</HelperText> : null}

            <FieldLabel>Tanggal & Waktu</FieldLabel>
            <DateTimeField value={tanggal} onChange={setTanggal} />

            <FieldLabel>ID Pembelian (Opsional)</FieldLabel>
            <TextInput
              style={styles.input}
              value={idPembelian}
              onChangeText={setIdPembelian}
              placeholder="Kosongkan jika tidak terkait pembelian tertentu"
              keyboardType="number-pad"
            />

            <FieldLabel>Akun Valas (Credit)</FieldLabel>
            <ReadOnlyField value={kodeValas} />
            <HelperText>Otomatis terisi berdasarkan mata uang yang dipilih</HelperText>

            <FieldLabel>Keterangan</FieldLabel>
            <TextInput
              style={[styles.input, styles.inputMultiline]}
              value={keterangan}
              onChangeText={setKeterangan}
              placeholder="Keterangan (opsional)"
              multiline
            />

            {idValas && jumlah ? (
              <View style={styles.infoBox}>
                <Text style={styles.infoText}>
                  <Text style={{ fontWeight: '700' }}>HPP Saat Ini: </Text>
                  Rp {formatNumber(currentHpp)} per unit {simbol ? `(${simbol})` : ''}
                </Text>
                <Text style={[styles.infoText, { marginTop: 4 }]}>
                  <Text style={{ fontWeight: '700' }}>Estimasi Total (IDR): </Text>
                  {formatIDR(estimatedTotal)}
                </Text>
              </View>
            ) : null}

            <View style={{ height: 16 }} />
            <SubmitButton label="Simpan Pembayaran DP" loading={saving} onPress={handleSubmit} />
          </SectionCard>

          <SearchSupplierModal
            visible={pickingSupplier}
            onClose={() => setPickingSupplier(false)}
            onSelect={(s) => {
              setSupplier(s);
              setPickingSupplier(false);
            }}
          />
        </TabScroll>
      ) : null}

      {/* Dipertahankan terpasang (disembunyikan) agar periode & hasil tidak hilang saat pindah segmen */}
      <View style={{ flex: 1, display: view === 'riwayat' ? 'flex' : 'none' }}>
        {history.range !== null || view === 'riwayat' ? (
          <ValasHistoryView<DpHistory>
            range={history.range}
            data={history.data}
            loading={history.loading}
            error={history.error}
            onApplyRange={history.applyRange}
            onReload={history.reload}
            keyExtractor={(i) => String(i.id)}
            emptyText="Tidak ada data pembayaran DP"
            footerCount={(n) => `${n} pembayaran DP ditemukan`}
            renderItem={(item) => (
              <View style={styles.rowCard}>
                <View style={styles.rowCardHeader}>
                  <Text style={styles.rowCardTitle}>{item.nama_supplier}</Text>
                  <TouchableOpacity onPress={() => confirmDelete(item.id)} hitSlop={8}>
                    <Ionicons name="trash-outline" size={20} color="#ef4444" />
                  </TouchableOpacity>
                </View>
                <Text style={styles.rowCardDate}>{formatTanggalServer(item.tanggal)}</Text>
                <KeyValue label="Mata Uang" value={`${item.kode_valas} (${item.simbol_valas})`} />
                <KeyValue label="Jumlah Valas" value={formatNumber(num(item.jumlah_valas))} bold />
                <KeyValue label="HPP (IDR)" value={`Rp ${formatNumber(num(item.hpp_saat_transaksi))}`} />
                <KeyValue label="Total (IDR)" value={formatIDR(num(item.total_idr))} bold />
                {item.keterangan ? <KeyValue label="Keterangan" value={item.keterangan} /> : null}
              </View>
            )}
          />
        ) : null}
      </View>
    </View>
  );
}
