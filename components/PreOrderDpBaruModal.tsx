import React, { useEffect, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ApiService from '../services/api';
import { useRequestGuard } from '../hooks/useRequestGuard';
import SearchBaganAkunModal, { BaganAkunItem } from './pembelian/SearchBaganAkunModal';
import AttachmentUploader, { DriveFile } from './AttachmentUploader';
import {
  CurrencyChips,
  DateTimeField,
  FieldLabel,
  HelperText,
  SelectorField,
  StokValas,
  SubmitButton,
  ValasMaster,
  formatIDR,
  formatNumber,
  getErrorMessage,
  getRequestError,
  getValasAccountCode,
  num,
  sanitizeDecimal,
  styles as valasStyles,
  toServerDate,
} from '../screens/transaksi/konversi_valas/valasShared';

/**
 * Buat DP Beli / DP Beli Valas baru langsung dari form Pre Order (tanpa pindah menu).
 * Memakai endpoint yang sama dengan layar DP Beli (POST /dpbeli) dan Konversi Valas
 * (POST /valas/dp_pembelian), jadi validasi, jurnal, dan stok valas tetap dari server.
 */
export interface DpBaru {
  source_type: 'dpbeli' | 'valas_dp_pembelian';
  id: number;
  /** true bila DP tersimpan tetapi lampirannya gagal ditautkan */
  lampiranGagal?: boolean;
}

interface Props {
  visible: boolean;
  mode: 'dpbeli' | 'valas';
  idSupplier: number;
  supplierNama?: string;
  isGDriveConnected: boolean;
  onClose: () => void;
  /** Dipanggil setelah DP tersimpan di server; pemanggil menautkannya ke form Pre Order. */
  onCreated: (dp: DpBaru) => void;
}

// Tautkan lampiran Google Drive yang diupload sebelum DP tersimpan (endpoint sama dengan layar DP Beli / Konversi Valas)
const linkLampiran = async (type: 'dp_beli' | 'valas_dp', id: number, files: DriveFile[]): Promise<boolean> => {
  if (files.length === 0) return true;
  try {
    const res = await ApiService.post('/google-drive/link-attachments', { type, transaction_id: id, files });
    return !!res?.status;
  } catch (e) {
    console.error('Error menautkan lampiran DP:', e);
    return false;
  }
};

const PreOrderDpBaruModal: React.FC<Props> = ({ visible, mode, idSupplier, supplierNama, isGDriveConnected, onClose, onCreated }) => {
  const insets = useSafeAreaInsets();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [tanggal, setTanggal] = useState<Date>(new Date());
  const [keterangan, setKeterangan] = useState('');
  const [pendingFiles, setPendingFiles] = useState<DriveFile[]>([]);

  // DP Beli
  const [kodeBA, setKodeBA] = useState('111.2');
  const [dp, setDp] = useState('');
  const [pickingBA, setPickingBA] = useState(false);

  // DP Valas
  const [valasMaster, setValasMaster] = useState<ValasMaster[]>([]);
  const [stokValas, setStokValas] = useState<StokValas[]>([]);
  const [loadingValas, setLoadingValas] = useState(false);
  const [idValas, setIdValas] = useState<number | null>(null);
  const [kodeValas, setKodeValas] = useState('');
  const [jumlah, setJumlah] = useState('');

  useEffect(() => {
    if (!visible) {
      invalidate(); // permintaan yang masih berjalan tidak boleh menulis state setelah ditutup
      return;
    }
    setTanggal(new Date());
    setKeterangan('');
    setPendingFiles([]);
    setError('');
    setKodeBA('111.2');
    setDp('');
    setIdValas(null);
    setKodeValas('');
    setJumlah('');
    setValasMaster([]);
    setStokValas([]);
    if (mode !== 'valas') {
      setLoadingValas(false);
      return;
    }
    const requestId = begin();
    setLoadingValas(true);
    (async () => {
      try {
        const [m, s] = await Promise.all([ApiService.get('/get/valas_master'), ApiService.get('/get/valas_stok')]);
        if (!isCurrent(requestId)) return;
        if (m?.status) setValasMaster((m.data || []).filter((v: ValasMaster) => v.aktif !== 0));
        else setError('Gagal memuat data mata uang');
        if (s?.status) setStokValas(s.data || []);
      } catch (e: any) {
        if (!isCurrent(requestId)) return;
        setError(getRequestError(e, 'Gagal memuat data mata uang'));
      } finally {
        if (isCurrent(requestId)) setLoadingValas(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mode]);

  const selectedStok = stokValas.find(s => s.id_valas === idValas);
  const hpp = num(selectedStok?.hpp_rata_rata);
  const stokTersedia = num(selectedStok?.stok);

  const finish = (dpBaru: DpBaru) => {
    if (dpBaru.lampiranGagal) {
      Alert.alert('Perhatian', 'DP tersimpan dan ditautkan ke Pre Order, namun lampiran gagal ditautkan. Upload ulang dari layar DP Beli / Konversi Valas. Simpan Pre Order untuk menyimpan tautan.');
    } else {
      Alert.alert('Sukses', 'DP tersimpan dan ditautkan ke Pre Order. Simpan Pre Order untuk menyimpan tautan.');
    }
    onCreated(dpBaru);
  };

  const handleSaveDpBeli = async () => {
    if (!idSupplier) return setError('Pilih supplier Pre Order terlebih dahulu');
    if (!kodeBA) return setError('Bagan akun harus diisi');
    if (!(num(dp) > 0)) return setError('Nominal DP harus lebih dari 0');
    setError('');
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await ApiService.post('/dpbeli', {
        tanggal: toServerDate(tanggal),
        id_supplier: idSupplier,
        keterangan,
        kodeBA,
        kodeBAhutang: '21.1',
        dp: String(num(dp)),
      });
      if (res?.status && res.id) {
        const lampiranOk = await linkLampiran('dp_beli', Number(res.id), pendingFiles);
        finish({ source_type: 'dpbeli', id: Number(res.id), lampiranGagal: !lampiranOk });
      }
      else setError(getErrorMessage(res?.reason, 'Gagal menyimpan DP Beli'));
    } catch (e: any) {
      setError(getRequestError(e, 'Gagal menghubungi server'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSaveDpValas = async () => {
    if (!idSupplier) return setError('Pilih supplier Pre Order terlebih dahulu');
    if (!idValas) return setError('Pilih mata uang terlebih dahulu');
    if (num(jumlah) <= 0) return setError('Jumlah valas harus lebih dari 0');
    if (!kodeValas) return setError('Akun valas tidak valid. Pilih mata uang yang didukung.');
    if (selectedStok && num(jumlah) > stokTersedia) {
      return setError(`Stok tidak mencukupi. Stok tersedia: ${formatNumber(stokTersedia)}`);
    }
    setError('');
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await ApiService.post('/valas/dp_pembelian', {
        id_pembelian: null,
        id_supplier: idSupplier,
        id_valas: idValas,
        tanggal: toServerDate(tanggal),
        jumlah_valas: num(jumlah),
        kode_ba_valas: kodeValas,
        keterangan: keterangan.trim(),
      });
      if (res?.status && res.id) {
        const lampiranOk = await linkLampiran('valas_dp', Number(res.id), pendingFiles);
        finish({ source_type: 'valas_dp_pembelian', id: Number(res.id), lampiranGagal: !lampiranOk });
      }
      else setError(getErrorMessage(res?.reason, 'Gagal menyimpan DP Valas'));
    } catch (e: any) {
      setError(getRequestError(e, 'Gagal menghubungi server'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (savingRef.current) return; // cegah kirim ganda
    if (mode === 'dpbeli') handleSaveDpBeli();
    else handleSaveDpValas();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={saving ? undefined : onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>
              {mode === 'dpbeli' ? 'Buat DP Beli Baru' : 'Buat DP Valas Baru'}
            </Text>
            <TouchableOpacity onPress={onClose} disabled={saving} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#111827" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.hint}>
              {mode === 'dpbeli'
                ? 'Dicatat sama seperti menu DP Beli (memotong kas/bank dan menambah saldo DP), lalu otomatis ditautkan ke Pre Order ini.'
                : 'Dibayar memakai stok valas (nilai Rp = jumlah x HPP rata-rata saat ini, dihitung server) seperti menu Konversi Valas, lalu otomatis ditautkan ke Pre Order ini.'}
            </Text>
            {!!error && <Text style={styles.error}>{error}</Text>}

            <FieldLabel first>Supplier</FieldLabel>
            <View style={[valasStyles.selector, valasStyles.readOnly]}>
              <Text style={valasStyles.selectorText}>{supplierNama || '-'}</Text>
            </View>

            {mode === 'dpbeli' ? (
              <>
                <FieldLabel>Bagan Akun (Kas/Bank) *</FieldLabel>
                <SelectorField text={kodeBA} placeholder="Pilih bagan akun" onPress={() => setPickingBA(true)} />

                <FieldLabel>Nominal DP *</FieldLabel>
                <TextInput
                  style={valasStyles.input}
                  value={dp}
                  onChangeText={v => setDp(sanitizeDecimal(v))}
                  placeholder="0"
                  keyboardType="decimal-pad"
                />
              </>
            ) : (
              <>
                <FieldLabel>Mata Uang *</FieldLabel>
                {loadingValas ? (
                  <HelperText>Memuat mata uang...</HelperText>
                ) : (
                  <CurrencyChips
                    options={valasMaster}
                    value={idValas}
                    onChange={v => {
                      setIdValas(v.id);
                      setKodeValas(getValasAccountCode(v.kode));
                    }}
                  />
                )}

                <FieldLabel>Jumlah Valas *</FieldLabel>
                <TextInput
                  style={valasStyles.input}
                  value={jumlah}
                  onChangeText={v => setJumlah(sanitizeDecimal(v))}
                  placeholder="0"
                  keyboardType="decimal-pad"
                />
                {idValas ? <HelperText>Stok tersedia: {formatNumber(stokTersedia)}</HelperText> : null}
              </>
            )}

            <FieldLabel>Tanggal & Waktu</FieldLabel>
            <DateTimeField value={tanggal} onChange={setTanggal} />

            <FieldLabel>Keterangan</FieldLabel>
            <TextInput
              style={[valasStyles.input, valasStyles.inputMultiline]}
              value={keterangan}
              onChangeText={setKeterangan}
              placeholder="Keterangan (opsional)"
              multiline
            />

            <AttachmentUploader
              transactionType={mode === 'dpbeli' ? 'dp_beli' : 'valas_dp'}
              transactionId={null}
              isGDriveConnected={isGDriveConnected}
              onPendingFilesChange={setPendingFiles}
            />

            {mode === 'valas' && idValas && num(jumlah) > 0 ? (
              <View style={valasStyles.infoBox}>
                <Text style={valasStyles.infoText}>
                  <Text style={{ fontWeight: '700' }}>HPP Saat Ini: </Text>Rp {formatNumber(hpp)} per unit
                </Text>
                <Text style={[valasStyles.infoText, { marginTop: 4 }]}>
                  <Text style={{ fontWeight: '700' }}>Estimasi Total (IDR): </Text>
                  {formatIDR(num(jumlah) * hpp)}
                </Text>
              </View>
            ) : null}

            <View style={{ height: 16 }} />
            <SubmitButton label="Simpan & Tautkan" loading={saving} onPress={handleSave} />
            <View style={{ height: 8 }} />
          </ScrollView>
        </View>

        {/* Modal anak harus nested di dalam modal induk agar tampil di iOS */}
        <SearchBaganAkunModal
          visible={pickingBA}
          onClose={() => setPickingBA(false)}
          onSelect={(item: BaganAkunItem) => {
            setKodeBA(item.kode);
            setPickingBA(false);
          }}
          shows={['111']}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  container: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  title: { fontSize: 18, fontWeight: '700', color: '#111827', flex: 1 },
  closeButton: { padding: 4 },
  body: { paddingHorizontal: 16, paddingTop: 8 },
  hint: { fontSize: 12, color: '#6B7280', marginBottom: 8 },
  error: {
    fontSize: 13,
    color: '#b91c1c',
    backgroundColor: '#fee2e2',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
});

export default PreOrderDpBaruModal;
