import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import SearchBaganAkunModal from '../../../components/pembelian/SearchBaganAkunModal';
import AttachmentUploader, { DriveFile } from '../../../components/AttachmentUploader';
import ValasHistoryView from './ValasHistoryView';
import LampiranValasModal, { LampiranTarget } from './LampiranValasModal';
import {
  Chip,
  CurrencyChips,
  DateTimeField,
  FieldLabel,
  HelperText,
  KeyValue,
  OpnameHistory,
  ReadOnlyField,
  SectionCard,
  SegmentedToggle,
  SelectorField,
  StokValas,
  SubmitButton,
  TabScroll,
  ValasMaster,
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

// Tab "Stok Opname": penyesuaian stok fisik valas (POST /valas/stok_opname).
// Selisih (fisik - sistem) dijurnal ke akun penyesuaian agar Neraca tetap seimbang.
export default function StokOpnameValasTab({ valasMaster, stokValas, isGDriveConnected, refreshKey, onChanged }: Props) {
  const [view, setView] = useState<'form' | 'riwayat'>('form');

  const savingRef = useRef(false);
  const deletingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [idValas, setIdValas] = useState<number | null>(null);
  const [kodeValas, setKodeValas] = useState('');
  const [tanggal, setTanggal] = useState<Date>(new Date());
  const [stokFisik, setStokFisik] = useState('');
  // replace = isi stok fisik (selisih dihitung); adjust = isi selisih langsung (+ / -). Sama dengan website.
  const [mode, setMode] = useState<'replace' | 'adjust'>('replace');
  const [jumlahAdjust, setJumlahAdjust] = useState('');
  const [kurs, setKurs] = useState('');
  // true selama kurs masih terisi otomatis dari HPP (ikut tanggal/mata uang); berubah false saat diketik manual
  const [kursAuto, setKursAuto] = useState(true);
  // Stok sistem pada tanggal-waktu opname (null = belum/gagal dimuat -> pakai stok saat ini)
  const [stokTgl, setStokTgl] = useState<number | null>(null);
  const [stokLoading, setStokLoading] = useState(false);
  const stokGuard = useRequestGuard();
  const [kodeAkun, setKodeAkun] = useState('');
  const [namaAkun, setNamaAkun] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [pickingAkun, setPickingAkun] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<DriveFile[]>([]);
  // Naik setiap transaksi tersimpan agar AttachmentUploader di-remount (daftar pending-nya kosong lagi)
  const [uploaderKey, setUploaderKey] = useState(0);
  const [lampiran, setLampiran] = useState<LampiranTarget | null>(null);

  const history = useValasHistory<OpnameHistory>('valas_stok_opname');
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
  const stokSistem = stokTgl !== null ? stokTgl : num(selectedStok?.stok);
  const isAdjust = mode === 'adjust';
  const adjustValid = jumlahAdjust !== '' && jumlahAdjust !== '-' && !isNaN(num(jumlahAdjust));
  const hasInputFisik = isAdjust ? adjustValid : stokFisik !== '';
  const selisih = !hasInputFisik ? 0 : isAdjust ? num(jumlahAdjust) : num(stokFisik) - stokSistem;

  const kursAutoRef = useRef(kursAuto);
  kursAutoRef.current = kursAuto;
  // Stok sistem & HPP mengikuti mata uang + tanggal-waktu opname (anti respons usang, aturan 35)
  useEffect(() => {
    if (!idValas) {
      stokGuard.invalidate();
      setStokTgl(null);
      setStokLoading(false);
      return;
    }
    const requestId = stokGuard.begin();
    setStokLoading(true);
    (async () => {
      try {
        const res = await ApiService.get(`/get/valas_stok_at/${idValas}?tanggal=${encodeURIComponent(toServerDate(tanggal))}`);
        if (!stokGuard.isCurrent(requestId)) return;
        if (res?.status && res.data) {
          setStokTgl(num(res.data.stok));
          const hpp = num(res.data.hpp);
          if (hpp > 0) setKurs((prev) => (kursAutoRef.current ? String(Math.round(hpp * 10000) / 10000) : prev));
        } else {
          setStokTgl(null); // server lama tanpa endpoint: pakai stok saat ini
        }
      } catch {
        if (stokGuard.isCurrent(requestId)) setStokTgl(null);
      } finally {
        if (stokGuard.isCurrent(requestId)) setStokLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idValas, tanggal]);
  const totalIdrAbs = Math.abs(selisih) * num(kurs);

  const reset = () => {
    setIdValas(null);
    setKodeValas('');
    setTanggal(new Date());
    setStokFisik('');
    setJumlahAdjust('');
    setKurs('');
    setKursAuto(true);
    setStokTgl(null);
    setKodeAkun('');
    setNamaAkun('');
    setKeterangan('');
    setPendingFiles([]);
    setUploaderKey((k) => k + 1);
  };

  const handlePickValas = (v: ValasMaster) => {
    setIdValas(v.id);
    setKodeValas(getValasAccountCode(v.kode));
    // Sama dengan website: kurs terisi HPP rata-rata bila belum diisi
    if (num(kurs) <= 0) {
      const st = stokValas.find((s) => s.id_valas === v.id);
      if (st) setKurs(String(num(st.hpp_rata_rata)));
    }
  };

  const handleSubmit = async () => {
    if (savingRef.current) return;

    if (!idValas) return Alert.alert('Error', 'Pilih mata uang terlebih dahulu');
    if (stokLoading) return Alert.alert('Tunggu', 'Stok sistem pada tanggal tersebut masih dimuat.');
    if (!hasInputFisik || (!isAdjust && isNaN(parseFloat(stokFisik.replace(',', '.'))))) {
      return Alert.alert('Error', isAdjust ? 'Masukkan jumlah penyesuaian yang valid (+ atau -)' : 'Masukkan jumlah stok fisik yang valid');
    }
    if (Math.abs(selisih) < 0.00005) {
      return Alert.alert('Error', isAdjust ? 'Jumlah penyesuaian tidak boleh 0' : 'Stok fisik dan stok sistem sama, tidak ada selisih stok');
    }
    if (stokSistem + selisih < -0.0001) return Alert.alert('Error', 'Penyesuaian membuat stok valas minus pada tanggal tersebut');
    if (num(kurs) <= 0) return Alert.alert('Error', 'Kurs / HPP harus lebih dari 0');
    if (!kodeAkun) {
      return Alert.alert('Error', 'Pilih akun jurnal penyesuaian (kerugian/modal/pendapatan) terlebih dahulu');
    }
    if (!kodeValas) return Alert.alert('Error', 'Akun valas tidak valid. Pilih mata uang yang didukung.');

    savingRef.current = true;
    setSaving(true);
    try {
      const res = await ApiService.post('/valas/stok_opname', {
        id_valas: idValas,
        tanggal: toServerDate(tanggal),
        mode,
        // server menghitung ulang stok sistem pada tanggal opname; nilai ini hanya informasi
        stok_sistem: stokSistem,
        ...(isAdjust ? { jumlah: num(jumlahAdjust) } : { stok_fisik: num(stokFisik) }),
        kurs: num(kurs),
        kode_baganakun: kodeAkun,
        kode_ba_valas: kodeValas,
        keterangan: keterangan.trim(),
      });
      if (res?.status) {
        const linked = await linkValasAttachments('valas_opname', res.id, pendingFiles);
        Alert.alert(
          'Sukses',
          'Stok opname valas berhasil disimpan' +
            (linked ? '' : '\n\nNamun lampiran gagal ditautkan. Buka Riwayat lalu upload ulang lampirannya.')
        );
        reset();
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menyimpan stok opname valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menyimpan stok opname valas'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const doDelete = async (id: number) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      const res = await ApiService.delete(`/valas/stok_opname/${id}`, {});
      if (res?.status) {
        Alert.alert('Sukses', 'Stok opname valas berhasil dihapus');
        onChanged();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menghapus stok opname valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menghapus stok opname valas'));
    } finally {
      deletingRef.current = false;
    }
  };

  const confirmDelete = (id: number) =>
    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus transaksi stok opname valas ini? Stok valas akan dihitung ulang.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => doDelete(id) },
      ]
    );

  const akunHelper =
    selisih < 0
      ? 'Selisih minus: pilih Akun Beban/Biaya Kerugian'
      : selisih > 0
      ? 'Selisih plus: pilih Akun Pendapatan/Keuntungan'
      : 'Pilih akun dari daftar bagan akun';

  return (
    <View style={{ flex: 1 }}>
      <SegmentedToggle
        options={[
          { key: 'form', label: 'Form Opname' },
          { key: 'riwayat', label: 'Riwayat' },
        ]}
        value={view}
        onChange={(k) => setView(k as 'form' | 'riwayat')}
      />

      {view === 'form' ? (
        <TabScroll>
          <SectionCard
            title="Stok Opname Valas"
            subtitle="Penyesuaian stok fisik mata uang asing. Selisih akan dijurnal ke akun kerugian, pengurangan modal, atau pendapatan agar Neraca & Neraca Saldo tetap seimbang."
          >
            <FieldLabel first>Mode</FieldLabel>
            <SegmentedToggle
              options={[
                { key: 'replace', label: 'Replace (stok fisik)' },
                { key: 'adjust', label: 'Adjust (+ / −)' },
              ]}
              value={mode}
              onChange={(k) => setMode(k as 'replace' | 'adjust')}
            />
            <HelperText>
              {isAdjust
                ? 'Isi jumlah penyesuaian langsung: positif menambah stok, negatif mengurangi stok.'
                : 'Isi stok fisik hasil hitung; selisih terhadap stok sistem pada tanggal yang dipilih dicatat otomatis.'}
            </HelperText>

            <FieldLabel>Mata Uang *</FieldLabel>
            <CurrencyChips options={valasMaster} value={idValas} onChange={handlePickValas} />

            <FieldLabel>Tanggal & Waktu *</FieldLabel>
            <DateTimeField value={tanggal} onChange={setTanggal} />

            <FieldLabel>Stok Sistem</FieldLabel>
            <ReadOnlyField value={stokLoading ? 'memuat…' : formatNumber(stokSistem)} />
            <HelperText>{stokTgl !== null ? 'Stok pada tanggal & waktu yang dipilih' : 'Stok tercatat saat ini di sistem'}</HelperText>

            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                {isAdjust ? (
                  <>
                    <FieldLabel>Jumlah Penyesuaian *</FieldLabel>
                    <TextInput
                      style={styles.input}
                      value={jumlahAdjust}
                      onChangeText={(v) => {
                        // boleh negatif: tanda minus hanya di depan
                        const neg = v.trim().startsWith('-');
                        setJumlahAdjust((neg ? '-' : '') + sanitizeDecimal(v));
                      }}
                      placeholder="25 atau -10"
                      keyboardType="numbers-and-punctuation"
                    />
                  </>
                ) : (
                  <>
                    <FieldLabel>Stok Fisik Real *</FieldLabel>
                    <TextInput
                      style={styles.input}
                      value={stokFisik}
                      onChangeText={(v) => setStokFisik(sanitizeDecimal(v))}
                      placeholder="0"
                      keyboardType="decimal-pad"
                    />
                  </>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <FieldLabel>Kurs / HPP (IDR) *</FieldLabel>
                <TextInput
                  style={styles.input}
                  value={kurs}
                  onChangeText={(v) => { setKursAuto(false); setKurs(sanitizeDecimal(v)); }}
                  placeholder="0"
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
            <HelperText>
              {isAdjust
                ? `Stok setelah penyesuaian: ${hasInputFisik ? formatNumber(stokSistem + selisih) : '-'}. Kurs/HPP: penilaian selisih valas.`
                : 'Stok fisik: hasil perhitungan fisik. Kurs/HPP: penilaian selisih valas.'}
            </HelperText>

            {hasInputFisik && selisih !== 0 ? (
              <View
                style={[
                  styles.warnBox,
                  { backgroundColor: selisih < 0 ? '#fffbeb' : '#f0fdf4', borderWidth: 1, borderColor: selisih < 0 ? '#fcd34d' : '#86efac' },
                ]}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#111827' }}>
                  {selisih < 0
                    ? `Pengurangan Stok Valas: ${formatNumber(selisih)} (Total Nilai: ${formatIDR(totalIdrAbs)})`
                    : `Penambahan Stok Valas: +${formatNumber(selisih)} (Total Nilai: ${formatIDR(totalIdrAbs)})`}
                </Text>
                <Text style={{ fontSize: 11, color: '#4b5563', marginTop: 4 }}>
                  {selisih < 0
                    ? `Jurnal: Debit Akun ${kodeAkun || '[Akun Penyesuaian]'} (Kerugian/Modal) ${formatIDR(totalIdrAbs)}, Credit Akun Valas ${kodeValas || '[Valas]'} ${formatIDR(totalIdrAbs)}.`
                    : `Jurnal: Debit Akun Valas ${kodeValas || '[Valas]'} ${formatIDR(totalIdrAbs)}, Credit Akun ${kodeAkun || '[Akun Penyesuaian]'} ${formatIDR(totalIdrAbs)}.`}
                </Text>
              </View>
            ) : null}

            <FieldLabel>Akun Jurnal Penyesuaian (Kerugian / Modal / Pendapatan) *</FieldLabel>
            <SelectorField
              text={kodeAkun ? `${kodeAkun}${namaAkun ? ` - ${namaAkun}` : ''}` : ''}
              placeholder="Pilih akun penyesuaian"
              onPress={() => setPickingAkun(true)}
            />
            <HelperText>{akunHelper}</HelperText>

            <FieldLabel>Akun Valas (Asset)</FieldLabel>
            <ReadOnlyField value={kodeValas} />
            <HelperText>Otomatis berdasarkan mata uang</HelperText>

            <FieldLabel>Keterangan</FieldLabel>
            <TextInput
              style={[styles.input, styles.inputMultiline]}
              value={keterangan}
              onChangeText={setKeterangan}
              placeholder="Catatan stok opname valas..."
              multiline
            />

            <AttachmentUploader
              key={uploaderKey}
              transactionType="valas_opname"
              transactionId={null}
              isGDriveConnected={isGDriveConnected}
              onPendingFilesChange={setPendingFiles}
            />

            <View style={{ height: 16 }} />
            <SubmitButton label="Simpan Stok Opname" loading={saving} onPress={handleSubmit} />
          </SectionCard>

          <SearchBaganAkunModal
            visible={pickingAkun}
            onClose={() => setPickingAkun(false)}
            title="Pilih Akun Penyesuaian"
            onSelect={(item) => {
              setKodeAkun(item.kode);
              setNamaAkun(item.nama);
              setPickingAkun(false);
            }}
          />
        </TabScroll>
      ) : null}

      <View style={{ flex: 1, display: view === 'riwayat' ? 'flex' : 'none' }}>
        {history.range !== null || view === 'riwayat' ? (
          <ValasHistoryView<OpnameHistory>
            range={history.range}
            data={history.data}
            loading={history.loading}
            error={history.error}
            onApplyRange={history.applyRange}
            onReload={history.reload}
            keyExtractor={(i) => String(i.id)}
            emptyText="Tidak ada data stok opname valas"
            footerCount={(n) => `${n} stok opname ditemukan`}
            renderItem={(item) => {
              const sel = num(item.jumlah);
              const negatif = sel < 0;
              return (
                <View style={styles.rowCard}>
                  <View style={styles.rowCardHeader}>
                    <Text style={styles.rowCardTitle}>
                      {item.kode_valas} ({item.simbol_valas})
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <Chip
                        label={negatif ? formatNumber(sel) : `+${formatNumber(sel)}`}
                        color={negatif ? 'red' : 'green'}
                      />
                      <TouchableOpacity
                        onPress={() =>
                          setLampiran({ type: 'valas_opname', id: item.id, title: `Lampiran Stok Opname Valas #${item.id}` })
                        }
                        hitSlop={8}
                      >
                        <Ionicons name="attach" size={22} color="#3b82f6" />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => confirmDelete(item.id)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={20} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={styles.rowCardDate}>{formatTanggalServer(item.tanggal)}</Text>
                  <KeyValue label="Stok Sistem" value={formatNumber(num(item.stok_sistem))} />
                  <KeyValue label="Stok Fisik" value={formatNumber(num(item.stok_fisik))} />
                  <KeyValue label="Kurs/HPP (IDR)" value={`Rp ${formatNumber(num(item.kurs))}`} />
                  <KeyValue label="Total IDR" value={`Rp ${formatNumber(Math.abs(num(item.total_idr)))}`} bold />
                  <KeyValue
                    label="Akun Lawan Jurnal"
                    value={`${item.kode_baganakun}${item.nama_baganakun ? ` - ${item.nama_baganakun}` : ''}`}
                  />
                  {item.keterangan ? <KeyValue label="Keterangan" value={item.keterangan} /> : null}
                </View>
              );
            }}
          />
        ) : null}
      </View>

      <LampiranValasModal target={lampiran} isGDriveConnected={isGDriveConnected} onClose={() => setLampiran(null)} />
    </View>
  );
}
