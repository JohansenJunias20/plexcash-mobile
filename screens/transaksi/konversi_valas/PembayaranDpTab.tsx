import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import SearchSupplierModal, { SupplierItem } from '../../../components/pembelian/SearchSupplierModal';
import AttachmentUploader, { DriveFile } from '../../../components/AttachmentUploader';
import ValasHistoryView from './ValasHistoryView';
import DpValasFilterBar from './DpValasFilterBar';
import { FilterDpValas, FILTER_DP_VALAS_KOSONG, filterDpValas } from '../../../utils/filterDpValas';
import LampiranValasModal, { LampiranTarget } from './LampiranValasModal';
import {
  DpHistory,
  ReturDpHistory,
  KeyValue,
  StokValas,
  ValasMaster,
  ValasRange,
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
  linkValasAttachments,
  num,
  sanitizeDecimal,
  styles,
  toServerDate,
  useValasHistory,
} from './valasShared';

interface Props {
  valasMaster: ValasMaster[];
  stokValas: StokValas[];
  isGDriveConnected: boolean;
  refreshKey: number;
  onChanged: () => void;
}

// Tab "Pembayaran DP": pakai stok valas untuk bayar DP supplier (POST /valas/dp_pembelian)
// + fitur Retur / Refund DP Valas penuh maupun sebagian (POST /valas/retur_dp_pembelian).
export default function PembayaranDpTab({ valasMaster, stokValas, isGDriveConnected, refreshKey, onChanged }: Props) {
  const insets = useScreenInsets();
  const [view, setView] = useState<'form' | 'riwayat' | 'retur'>('form');

  const savingRef = useRef(false);
  const deletingRef = useRef(false);
  const savingReturRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [supplier, setSupplier] = useState<SupplierItem | null>(null);
  const [pickingSupplier, setPickingSupplier] = useState(false);
  const [idValas, setIdValas] = useState<number | null>(null);
  const [kodeValas, setKodeValas] = useState('');
  const [tanggal, setTanggal] = useState<Date>(new Date());
  const [jumlah, setJumlah] = useState('');
  const [idPembelian, setIdPembelian] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [pendingFiles, setPendingFiles] = useState<DriveFile[]>([]);
  // Naik setiap transaksi tersimpan agar AttachmentUploader di-remount (daftar pending-nya kosong lagi)
  const [uploaderKey, setUploaderKey] = useState(0);
  const [lampiran, setLampiran] = useState<LampiranTarget | null>(null);

  // State modal Retur DP Valas
  const [returTarget, setReturTarget] = useState<DpHistory | null>(null);
  const [returTanggal, setReturTanggal] = useState<Date>(new Date());
  const [returJumlah, setReturJumlah] = useState('');
  const [returKeterangan, setReturKeterangan] = useState('');
  const [pendingReturFiles, setPendingReturFiles] = useState<DriveFile[]>([]);
  const [savingRetur, setSavingRetur] = useState(false);

  // State modal Ubah DP Valas (PUT /valas/dp_pembelian/:id)
  const savingEditRef = useRef(false);
  const [editTarget, setEditTarget] = useState<DpHistory | null>(null);
  const [editSupplier, setEditSupplier] = useState<SupplierItem | null>(null);
  const [editPickingSupplier, setEditPickingSupplier] = useState(false);
  const [editTanggal, setEditTanggal] = useState<Date>(new Date());
  const [editTanggalDiubah, setEditTanggalDiubah] = useState(false);
  const [editJumlah, setEditJumlah] = useState('');
  const [editKeterangan, setEditKeterangan] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const history = useValasHistory<DpHistory>('valas_dp_pembelian');
  const returHistory = useValasHistory<ReturDpHistory>('valas_retur_dp');
  // Filter Riwayat Pembayaran DP (sisi klien atas data periode yang dimuat; sama dengan website)
  const [dpFilter, setDpFilter] = useState<FilterDpValas>(FILTER_DP_VALAS_KOSONG);
  const dpTersaring = useMemo(() => filterDpValas(history.data, dpFilter), [history.data, dpFilter]);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    history.reload();
    returHistory.reload();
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
    setPendingFiles([]);
    setUploaderKey((k) => k + 1);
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
        const linked = await linkValasAttachments('valas_dp', res.id, pendingFiles);
        Alert.alert(
          'Sukses',
          'Pembayaran DP dengan valas berhasil disimpan' +
            (linked ? '' : '\n\nNamun lampiran gagal ditautkan. Buka Riwayat lalu upload ulang lampirannya.')
        );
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

  const confirmDelete = (item: DpHistory) => {
    const terpakaiIdr = num(item.terpakai);
    const direturValas = num(item.diretur_valas);
    if (direturValas > 0) {
      return Alert.alert(
        'Tidak Dapat Dihapus',
        'DP valas ini sudah memiliki transaksi Retur DP. Hapus transaksi Retur DP terlebih dahulu jika ingin menghapus DP awal.'
      );
    }
    if (terpakaiIdr > 0) {
      return Alert.alert(
        'Tidak Dapat Dihapus',
        'DP valas ini sudah digunakan untuk pelunasan hutang.'
      );
    }
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus transaksi pembayaran DP ini? Stok valas akan dikembalikan.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => doDelete(item.id) },
      ]
    );
  };

  const openEditModal = (item: DpHistory) => {
    const parsed = new Date(String(item.tanggal || '').replace(' ', 'T'));
    setEditTarget(item);
    setEditSupplier({ id: item.id_supplier, nama: item.nama_supplier });
    setEditTanggal(isNaN(parsed.getTime()) ? new Date() : parsed);
    setEditTanggalDiubah(false);
    setEditJumlah(String(num(item.jumlah_valas)));
    setEditKeterangan(item.keterangan || '');
  };

  const handleSubmitEdit = async () => {
    if (!editTarget || savingEditRef.current) return;
    if (!editSupplier) return Alert.alert('Error', 'Pilih supplier terlebih dahulu');
    const reqJumlah = num(editJumlah);
    if (reqJumlah <= 0) return Alert.alert('Error', 'Jumlah valas harus lebih dari 0');

    // Hanya kirim field yang berubah; tanggal hanya bila diubah user (hindari geser zona waktu)
    const body: Record<string, any> = { keterangan: editKeterangan.trim() };
    if (editSupplier.id !== editTarget.id_supplier) body.id_supplier = editSupplier.id;
    if (Math.abs(reqJumlah - num(editTarget.jumlah_valas)) > 0.00001) body.jumlah_valas = reqJumlah;
    if (editTanggalDiubah) body.tanggal = toServerDate(editTanggal);

    savingEditRef.current = true;
    setSavingEdit(true);
    try {
      const res = await ApiService.put(`/valas/dp_pembelian/${editTarget.id}`, body);
      if (res?.status) {
        const perubahan: string[] = Array.isArray(res.perubahan) ? res.perubahan : [];
        Alert.alert(
          'Sukses',
          (res.message || 'DP valas berhasil diubah') + (perubahan.length ? `\n\n${perubahan.join('\n')}` : '')
        );
        setEditTarget(null);
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal mengubah DP valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error mengubah DP valas'));
    } finally {
      savingEditRef.current = false;
      setSavingEdit(false);
    }
  };

  const openReturModal = (item: DpHistory) => {
    const sisaValas = item.sisa_valas !== undefined ? num(item.sisa_valas) : num(item.jumlah_valas);
    if (sisaValas <= 0) {
      return Alert.alert('Info', 'DP valas ini sudah habis terpakai atau sudah diretur sepenuhnya.');
    }
    setReturTarget(item);
    setReturTanggal(new Date());
    setReturJumlah(String(sisaValas));
    setReturKeterangan('');
    setPendingReturFiles([]);
  };

  const handleSubmitRetur = async () => {
    if (!returTarget || savingReturRef.current) return;
    const sisaValas = returTarget.sisa_valas !== undefined ? num(returTarget.sisa_valas) : num(returTarget.jumlah_valas);
    const reqValas = num(returJumlah);
    if (reqValas <= 0) {
      return Alert.alert('Error', 'Jumlah valas retur harus lebih dari 0');
    }
    if (reqValas > sisaValas + 0.0001) {
      return Alert.alert(
        'Error',
        `Jumlah retur melebihi sisa DP yang dapat diretur (${formatNumber(sisaValas)} ${returTarget.kode_valas})`
      );
    }

    savingReturRef.current = true;
    setSavingRetur(true);
    try {
      const res = await ApiService.post('/valas/retur_dp_pembelian', {
        id_valas_dp: returTarget.id,
        tanggal: toServerDate(returTanggal),
        jumlah_valas: reqValas,
        keterangan: returKeterangan.trim(),
      });
      if (res?.status) {
        const linked = await linkValasAttachments('valas_retur_dp', res.id, pendingReturFiles);
        Alert.alert(
          'Sukses',
          'Retur DP valas berhasil disimpan dan saldo valas dikembalikan' +
            (linked ? '' : '\n\nNamun lampiran gagal ditautkan. Buka Riwayat Retur lalu upload ulang lampirannya.')
        );
        setReturTarget(null);
        setPendingReturFiles([]);
        setUploaderKey((k) => k + 1);
        if (!returHistory.range && history.range) {
          const todayStr = toServerDate(new Date()).slice(0, 10);
          returHistory.applyRange({
            start: history.range.start,
            end: todayStr > history.range.end ? todayStr : history.range.end,
          });
        }
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menyimpan retur DP valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menyimpan retur DP valas'));
    } finally {
      savingReturRef.current = false;
      setSavingRetur(false);
    }
  };

  const doDeleteRetur = async (id: number) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const res = await ApiService.delete(`/valas/retur_dp_pembelian/${id}`, {});
      if (res?.status) {
        Alert.alert('Sukses', 'Retur DP valas berhasil dihapus dan sisa DP dipulihkan');
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menghapus retur DP valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menghapus retur DP valas'));
    } finally {
      deletingRef.current = false;
    }
  };

  const confirmDeleteRetur = (id: number) =>
    Alert.alert(
      'Konfirmasi Hapus Retur',
      'Apakah Anda yakin ingin menghapus transaksi Retur DP valas ini? Stok valas hasil retur akan ditarik kembali dan sisa DP dipulihkan.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => doDeleteRetur(id) },
      ]
    );

  const handleApplyDpRange = (r: ValasRange) => {
    history.applyRange(r);
    if (!returHistory.range) {
      returHistory.applyRange(r);
    }
  };

  // Estimasi nilai IDR untuk modal Retur DP
  const returSisaValas = returTarget
    ? returTarget.sisa_valas !== undefined
      ? num(returTarget.sisa_valas)
      : num(returTarget.jumlah_valas)
    : 0;
  const returSisaIdr = returTarget
    ? returTarget.sisa_idr !== undefined
      ? num(returTarget.sisa_idr)
      : num(returTarget.total_idr)
    : 0;
  const returHpp = num(returTarget?.hpp_saat_transaksi);
  const returReqValas = num(returJumlah);
  const returIsFull = returReqValas > 0 && Math.abs(returReqValas - returSisaValas) <= 0.0001;
  const returEstIdr = returIsFull
    ? returSisaIdr
    : Math.min(returSisaIdr, Math.round(returReqValas * returHpp * 100) / 100);

  return (
    <View style={{ flex: 1 }}>
      <SegmentedToggle
        options={[
          { key: 'form', label: 'Form DP' },
          { key: 'riwayat', label: 'Riwayat DP' },
          { key: 'retur', label: 'Riwayat Retur' },
        ]}
        value={view}
        onChange={(k) => setView(k as 'form' | 'riwayat' | 'retur')}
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

            <AttachmentUploader
              key={uploaderKey}
              transactionType="valas_dp"
              transactionId={null}
              isGDriveConnected={isGDriveConnected}
              onPendingFilesChange={setPendingFiles}
            />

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

      {/* Riwayat Pembayaran DP */}
      <View style={{ flex: 1, display: view === 'riwayat' ? 'flex' : 'none' }}>
        {history.range !== null || view === 'riwayat' ? (
          <ValasHistoryView<DpHistory>
            range={history.range}
            data={dpTersaring}
            loading={history.loading}
            error={history.error}
            onApplyRange={handleApplyDpRange}
            onReload={history.reload}
            keyExtractor={(i) => String(i.id)}
            emptyText={history.data.length > 0 ? 'Tidak ada DP yang cocok dengan filter' : 'Tidak ada data pembayaran DP'}
            footerCount={(n) => `${n} pembayaran DP ditemukan`}
            headerExtra={
              <DpValasFilterBar data={history.data} filter={dpFilter} onChange={setDpFilter} tampil={dpTersaring.length} />
            }
            renderItem={(item) => {
              const jumlahAwal = num(item.jumlah_valas);
              const totalAwal = num(item.total_idr);
              const terpakaiIdr = num(item.terpakai);
              const direturValas = num(item.diretur_valas);
              const direturIdr = num(item.diretur_idr);
              const sisaValas = item.sisa_valas !== undefined ? num(item.sisa_valas) : jumlahAwal;
              const sisaIdr = item.sisa_idr !== undefined ? num(item.sisa_idr) : totalAwal;
              const lockedDelete = terpakaiIdr > 0 || direturValas > 0;

              return (
                <View style={styles.rowCard}>
                  <View style={styles.rowCardHeader}>
                    <Text style={[styles.rowCardTitle, { flex: 1 }]} numberOfLines={1}>
                      #{item.id} · {item.nama_supplier}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {sisaValas > 0 ? (
                        <TouchableOpacity
                          style={localStyles.returBtn}
                          onPress={() => openReturModal(item)}
                          hitSlop={6}
                        >
                          <Ionicons name="arrow-undo-outline" size={14} color="#b45309" />
                          <Text style={localStyles.returBtnText}>Retur</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity onPress={() => openEditModal(item)} hitSlop={8}>
                        <Ionicons name="create-outline" size={21} color="#4b5563" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() =>
                          setLampiran({ type: 'valas_dp', id: item.id, title: `Lampiran Pembayaran DP Valas #${item.id}` })
                        }
                        hitSlop={8}
                      >
                        <Ionicons name="attach" size={22} color="#3b82f6" />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => confirmDelete(item)} hitSlop={8}>
                        <Ionicons
                          name="trash-outline"
                          size={20}
                          color={lockedDelete ? '#d1d5db' : '#ef4444'}
                        />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={styles.rowCardDate}>{formatTanggalServer(item.tanggal)}</Text>
                  <KeyValue label="Mata Uang" value={`${item.kode_valas} (${item.simbol_valas})`} />
                  <KeyValue label="Jumlah Awal" value={`${formatNumber(jumlahAwal)} ${item.kode_valas}`} bold />
                  <KeyValue label="HPP (IDR)" value={`Rp ${formatNumber(num(item.hpp_saat_transaksi))}`} />
                  <KeyValue label="Total Awal (IDR)" value={formatIDR(totalAwal)} />
                  {direturValas > 0 ? (
                    <KeyValue
                      label="Sudah Diretur"
                      value={`${formatNumber(direturValas)} ${item.kode_valas} (${formatIDR(direturIdr)})`}
                      color="#b45309"
                      bold
                    />
                  ) : null}
                  {terpakaiIdr > 0 ? (
                    <KeyValue label="Terpakai Pelunasan" value={formatIDR(terpakaiIdr)} color="#2563eb" />
                  ) : null}
                  <KeyValue
                    label="Sisa Tersedia"
                    value={`${formatNumber(sisaValas)} ${item.kode_valas} (${formatIDR(sisaIdr)})`}
                    color={sisaValas > 0 ? '#15803d' : '#9ca3af'}
                    bold
                  />
                  {item.keterangan ? <KeyValue label="Keterangan" value={item.keterangan} /> : null}
                </View>
              );
            }}
          />
        ) : null}
      </View>

      {/* Riwayat Retur DP Valas */}
      <View style={{ flex: 1, display: view === 'retur' ? 'flex' : 'none' }}>
        {returHistory.range !== null || view === 'retur' ? (
          <ValasHistoryView<ReturDpHistory>
            range={returHistory.range}
            data={returHistory.data}
            loading={returHistory.loading}
            error={returHistory.error}
            onApplyRange={returHistory.applyRange}
            onReload={returHistory.reload}
            keyExtractor={(i) => String(i.id)}
            emptyText="Tidak ada data retur DP valas"
            footerCount={(n) => `${n} retur DP valas ditemukan`}
            renderItem={(rItem) => (
              <View style={styles.rowCard}>
                <View style={styles.rowCardHeader}>
                  <Text style={[styles.rowCardTitle, { flex: 1 }]} numberOfLines={1}>
                    RDP-{rItem.id} (DP #{rItem.id_valas_dp}) · {rItem.nama_supplier}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <TouchableOpacity
                      onPress={() =>
                        setLampiran({
                          type: 'valas_retur_dp',
                          id: rItem.id,
                          title: `Lampiran Retur DP Valas #${rItem.id} (DP #${rItem.id_valas_dp})`,
                        })
                      }
                      hitSlop={8}
                    >
                      <Ionicons name="attach" size={22} color="#3b82f6" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => confirmDeleteRetur(rItem.id)} hitSlop={8}>
                      <Ionicons name="trash-outline" size={20} color="#ef4444" />
                    </TouchableOpacity>
                  </View>
                </View>
                <Text style={styles.rowCardDate}>{formatTanggalServer(rItem.tanggal)}</Text>
                <KeyValue label="Mata Uang" value={`${rItem.kode_valas} (${rItem.simbol_valas})`} />
                <KeyValue
                  label="Jumlah Retur"
                  value={`+${formatNumber(num(rItem.jumlah_valas))} ${rItem.kode_valas}`}
                  color="#15803d"
                  bold
                />
                <KeyValue label="Kurs HPP Asli" value={`Rp ${formatNumber(num(rItem.kurs_hpp))}`} />
                <KeyValue label="Total Retur (IDR)" value={formatIDR(num(rItem.total_idr))} bold />
                {rItem.keterangan ? <KeyValue label="Keterangan" value={rItem.keterangan} /> : null}
              </View>
            )}
          />
        ) : null}
      </View>

      {/* Modal Form Retur DP Valas */}
      <Modal
        visible={!!returTarget}
        animationType="slide"
        onRequestClose={() => {
          if (!savingRetur) setReturTarget(null);
        }}
      >
        <View
          style={[
            localStyles.modalContainer,
            {
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          <View style={localStyles.modalHeader}>
            <Text style={localStyles.modalTitle} numberOfLines={1}>
              Retur / Refund DP Valas #{returTarget?.id || ''}
            </Text>
            <TouchableOpacity
              onPress={() => {
                if (!savingRetur) setReturTarget(null);
              }}
              hitSlop={8}
            >
              <Ionicons name="close" size={26} color="#374151" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
            {returTarget ? (
              <SectionCard
                title={`${returTarget.nama_supplier} — ${returTarget.kode_valas} (${returTarget.simbol_valas})`}
                subtitle={`DP Awal: ${formatTanggalServer(returTarget.tanggal)}`}
              >
                <KeyValue
                  label="Jumlah DP Awal"
                  value={`${formatNumber(num(returTarget.jumlah_valas))} ${returTarget.kode_valas} (${formatIDR(num(returTarget.total_idr))})`}
                />
                <KeyValue label="Kurs HPP Asli DP" value={`Rp ${formatNumber(returHpp)}`} />
                <KeyValue
                  label="Sisa Dapat Diretur"
                  value={`${formatNumber(returSisaValas)} ${returTarget.kode_valas} (${formatIDR(returSisaIdr)})`}
                  color="#15803d"
                  bold
                />

                <FieldLabel>Tanggal & Waktu Refund Masuk *</FieldLabel>
                <DateTimeField value={returTanggal} onChange={setReturTanggal} />
                <HelperText>Sesuaikan dengan tanggal mutasi refund masuk di rekening valas (mis. Alipay)</HelperText>

                <FieldLabel>Jumlah Retur ({returTarget.kode_valas}) *</FieldLabel>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={returJumlah}
                    onChangeText={(v) => setReturJumlah(sanitizeDecimal(v))}
                    placeholder="0"
                    keyboardType="decimal-pad"
                  />
                  <TouchableOpacity
                    style={localStyles.fullBtn}
                    onPress={() => setReturJumlah(String(returSisaValas))}
                  >
                    <Text style={localStyles.fullBtnText}>Retur Penuh</Text>
                  </TouchableOpacity>
                </View>
                <HelperText>Default terisi penuh sesuai sisa DP; ubah jika refund sebagian</HelperText>

                {returReqValas > 0 ? (
                  <View style={styles.infoBox}>
                    <Text style={styles.infoText}>
                      <Text style={{ fontWeight: '700' }}>Nilai Retur (IDR): </Text>
                      {formatIDR(returEstIdr)}
                    </Text>
                    <Text style={[styles.infoText, { marginTop: 4, fontSize: 12 }]}>
                      Stok {returTarget.kode_valas} bertambah +{formatNumber(returReqValas)} (MASUK) & jurnal membalik Hutang Usaha → Kas Valas pada tanggal retur tanpa menghapus DP awal.
                    </Text>
                  </View>
                ) : null}

                <FieldLabel>Keterangan / Alasan Refund</FieldLabel>
                <TextInput
                  style={[styles.input, styles.inputMultiline]}
                  value={returKeterangan}
                  onChangeText={setReturKeterangan}
                  placeholder="Misal: Refund order Alipay batal / sebagian kosong..."
                  multiline
                />

                <AttachmentUploader
                  key={`retur-${returTarget.id}-${uploaderKey}`}
                  transactionType="valas_retur_dp"
                  transactionId={null}
                  isGDriveConnected={isGDriveConnected}
                  onPendingFilesChange={setPendingReturFiles}
                />

                <View style={{ height: 16 }} />
                <SubmitButton label="Simpan Retur DP" loading={savingRetur} onPress={handleSubmitRetur} />
              </SectionCard>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Ubah DP Valas */}
      <Modal
        visible={!!editTarget}
        animationType="slide"
        onRequestClose={() => {
          if (!savingEdit) setEditTarget(null);
        }}
      >
        <View
          style={[
            localStyles.modalContainer,
            {
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          <View style={localStyles.modalHeader}>
            <Text style={localStyles.modalTitle} numberOfLines={1}>
              Ubah DP Valas #{editTarget?.id || ''}
            </Text>
            <TouchableOpacity
              onPress={() => {
                if (!savingEdit) setEditTarget(null);
              }}
              hitSlop={8}
            >
              <Ionicons name="close" size={26} color="#374151" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
            {editTarget ? (
              <SectionCard
                title={`${editTarget.kode_valas} (${editTarget.simbol_valas})`}
                subtitle="Mata uang tidak bisa diganti. Bila salah mata uang, hapus DP lalu buat ulang."
              >
                <FieldLabel first>Supplier *</FieldLabel>
                {num(editTarget.terpakai) > 0 ? (
                  <>
                    <ReadOnlyField value={editSupplier?.nama || editTarget.nama_supplier} />
                    <HelperText>Supplier tidak bisa diganti karena DP ini sudah dipakai untuk pelunasan.</HelperText>
                  </>
                ) : (
                  <SelectorField
                    text={editSupplier?.nama || ''}
                    placeholder="Pilih Supplier"
                    onPress={() => setEditPickingSupplier(true)}
                  />
                )}

                <FieldLabel>Tanggal & Waktu</FieldLabel>
                <DateTimeField
                  value={editTanggal}
                  onChange={(d) => {
                    setEditTanggal(d);
                    setEditTanggalDiubah(true);
                  }}
                />

                <FieldLabel>Jumlah Valas ({editTarget.kode_valas}) *</FieldLabel>
                <TextInput
                  style={styles.input}
                  value={editJumlah}
                  onChangeText={(v) => setEditJumlah(sanitizeDecimal(v))}
                  placeholder="0"
                  keyboardType="decimal-pad"
                />
                <HelperText>
                  Nilai rupiah dan stok valas dihitung ulang otomatis. Jumlah tidak boleh lebih kecil dari bagian yang
                  sudah dipakai/diretur.
                </HelperText>

                <FieldLabel>Keterangan</FieldLabel>
                <TextInput
                  style={[styles.input, styles.inputMultiline]}
                  value={editKeterangan}
                  onChangeText={setEditKeterangan}
                  placeholder="Keterangan (opsional)"
                  multiline
                />

                <View style={{ height: 16 }} />
                <SubmitButton label="Simpan Perubahan" loading={savingEdit} onPress={handleSubmitEdit} />
              </SectionCard>
            ) : null}
          </ScrollView>

          <SearchSupplierModal
            visible={editPickingSupplier}
            onClose={() => setEditPickingSupplier(false)}
            onSelect={(s) => {
              setEditSupplier(s);
              setEditPickingSupplier(false);
            }}
          />
        </View>
      </Modal>

      <LampiranValasModal target={lampiran} isGDriveConnected={isGDriveConnected} onClose={() => setLampiran(null)} />
    </View>
  );
}

const localStyles = StyleSheet.create({
  returBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  returBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#b45309',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    gap: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  fullBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fcd34d',
    backgroundColor: '#fffbeb',
  },
  fullBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b45309',
  },
});
