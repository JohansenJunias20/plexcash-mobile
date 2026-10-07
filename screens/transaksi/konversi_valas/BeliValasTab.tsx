import React, { useRef, useState } from 'react';
import { Alert, TextInput, View } from 'react-native';
import ApiService from '../../../services/api';
import SearchBaganAkunModal from '../../../components/pembelian/SearchBaganAkunModal';
import AttachmentUploader, { DriveFile } from '../../../components/AttachmentUploader';
import {
  ValasMaster,
  CurrencyChips,
  DateTimeField,
  FieldLabel,
  HelperText,
  ReadOnlyField,
  SectionCard,
  SelectorField,
  SubmitButton,
  TabScroll,
  formatIDR,
  getErrorMessage,
  getRequestError,
  getValasAccountCode,
  linkValasAttachments,
  num,
  sanitizeDecimal,
  styles,
  toServerDate,
} from './valasShared';

interface Props {
  valasMaster: ValasMaster[];
  isGDriveConnected: boolean;
  onSaved: () => void;
}

// Tab "Beli Valas": POST /valas/pembelian (debit akun valas, kredit metode pembayaran akun 111.*)
export default function BeliValasTab({ valasMaster, isGDriveConnected, onSaved }: Props) {
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [idValas, setIdValas] = useState<number | null>(null);
  const [tanggal, setTanggal] = useState<Date>(new Date());
  const [jumlah, setJumlah] = useState('');
  const [kurs, setKurs] = useState('');
  const [kodeBayar, setKodeBayar] = useState('');
  const [namaBayar, setNamaBayar] = useState('');
  const [kodeValas, setKodeValas] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [pickingAkun, setPickingAkun] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<DriveFile[]>([]);
  // Naik setiap transaksi tersimpan agar AttachmentUploader di-remount (daftar pending-nya kosong lagi)
  const [uploaderKey, setUploaderKey] = useState(0);

  const totalIDR = num(jumlah) * num(kurs);

  const reset = () => {
    setIdValas(null);
    setTanggal(new Date());
    setJumlah('');
    setKurs('');
    setKodeBayar('');
    setNamaBayar('');
    setKodeValas('');
    setKeterangan('');
    setPendingFiles([]);
    setUploaderKey((k) => k + 1);
  };

  const handleSubmit = async () => {
    if (savingRef.current) return;

    if (!idValas) return Alert.alert('Error', 'Pilih mata uang terlebih dahulu');
    if (num(jumlah) <= 0) return Alert.alert('Error', 'Jumlah harus lebih dari 0');
    if (num(kurs) <= 0) return Alert.alert('Error', 'Kurs harus lebih dari 0');
    if (!kodeBayar) return Alert.alert('Error', 'Pilih metode pembayaran terlebih dahulu');
    if (!kodeValas) return Alert.alert('Error', 'Akun valas tidak valid. Pilih mata uang yang didukung.');

    savingRef.current = true;
    setSaving(true);
    try {
      const res = await ApiService.post('/valas/pembelian', {
        id_valas: idValas,
        tanggal: toServerDate(tanggal),
        jumlah: num(jumlah),
        kurs: num(kurs),
        total_idr: totalIDR,
        kode_baganakun: kodeBayar,
        kode_ba_valas: kodeValas,
        keterangan: keterangan.trim(),
      });
      if (res?.status) {
        const linked = await linkValasAttachments('valas_pembelian', res.id, pendingFiles);
        Alert.alert(
          'Sukses',
          'Pembelian valas berhasil disimpan' +
            (linked ? '' : '\n\nNamun lampiran gagal ditautkan. Buka Riwayat Pembelian lalu upload ulang lampirannya.')
        );
        reset();
        onSaved();
      } else {
        Alert.alert('Error', getErrorMessage(res?.reason, 'Gagal menyimpan pembelian valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error menyimpan pembelian valas'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <TabScroll>
      <SectionCard title="Beli Valas" subtitle="Beli mata uang asing; stok & HPP rata-rata dihitung ulang otomatis.">
        <FieldLabel first>Mata Uang</FieldLabel>
        <CurrencyChips
          options={valasMaster}
          value={idValas}
          onChange={(v) => {
            setIdValas(v.id);
            setKodeValas(getValasAccountCode(v.kode));
          }}
        />

        <FieldLabel>Tanggal</FieldLabel>
        <DateTimeField value={tanggal} onChange={setTanggal} />

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <FieldLabel>Jumlah</FieldLabel>
            <TextInput
              style={styles.input}
              value={jumlah}
              onChangeText={(v) => setJumlah(sanitizeDecimal(v))}
              placeholder="0"
              keyboardType="decimal-pad"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FieldLabel>Kurs (IDR)</FieldLabel>
            <TextInput
              style={styles.input}
              value={kurs}
              onChangeText={(v) => setKurs(sanitizeDecimal(v))}
              placeholder="0"
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <FieldLabel>Total (IDR)</FieldLabel>
        <ReadOnlyField value={formatIDR(totalIDR)} />

        <FieldLabel>Metode Pembayaran (Credit)</FieldLabel>
        <SelectorField
          text={kodeBayar ? `${kodeBayar}${namaBayar ? ` - ${namaBayar}` : ''}` : ''}
          placeholder="Pilih akun kas / bank"
          onPress={() => setPickingAkun(true)}
        />

        <FieldLabel>Akun Valas (Debit)</FieldLabel>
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

        <AttachmentUploader
          key={uploaderKey}
          transactionType="valas_pembelian"
          transactionId={null}
          isGDriveConnected={isGDriveConnected}
          onPendingFilesChange={setPendingFiles}
        />

        <View style={{ height: 16 }} />
        <SubmitButton label="Simpan Pembelian" loading={saving} onPress={handleSubmit} />
      </SectionCard>

      {/* Sama dengan website: metode pembayaran hanya akun di bawah 111 (kas & bank) */}
      <SearchBaganAkunModal
        visible={pickingAkun}
        onClose={() => setPickingAkun(false)}
        shows={['111']}
        title="Pilih Metode Pembayaran"
        onSelect={(item) => {
          setKodeBayar(item.kode);
          setNamaBayar(item.nama);
          setPickingAkun(false);
        }}
      />
    </TabScroll>
  );
}
