import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';

/** Produk (beserta semua variannya) per permintaan ke server; sama dengan versi web. */
const PRODUK_PER_PERMINTAAN = 20;
const MAKS_BARIS_PER_PERMINTAAN = 400;

type Pembulatan = 'rupiah' | 'ratusan';

interface Kelompok { key: string; nama: string; import_ids: number[] }
interface Rencana {
  toko: { id: number; name: string; platform: string };
  jumlah_produk: number;
  jumlah_baris: number;
  dilewati_tanpa_harga: number;
  kelompok: Kelompok[];
  contoh: { nama: string; sku: string | null; harga_lama: number }[];
}
interface HasilBaris {
  import_id: number; nama: string; sku: string | null; harga_lama: number; harga_baru: number;
  status: 'success' | 'failed' | 'queued' | 'skipped'; reason?: string;
}

interface EditHargaModalProps {
  visible: boolean;
  selectedIds: (number | string)[];
  idEcommerce: number;
  onClose: (adaPerubahan: boolean) => void;
}

// Sama dengan hitungHargaBaru di server; server tetap yang menentukan harga final.
const hitungHargaBaru = (lama: number, persen: number, pembulatan: Pembulatan) => {
  const mentah = lama * (1 + persen / 100);
  return pembulatan === 'ratusan' ? Math.ceil(Math.round(mentah) / 100) * 100 : Math.round(mentah);
};

const rupiah = (n: number) => 'Rp ' + new Intl.NumberFormat('id-ID').format(n);

const bagiPermintaan = (kelompok: Kelompok[]): number[][] => {
  const hasil: number[][] = [];
  let cur: number[] = [];
  let produk = 0;
  for (const k of kelompok) {
    if (produk >= PRODUK_PER_PERMINTAAN || (cur.length > 0 && cur.length + k.import_ids.length > MAKS_BARIS_PER_PERMINTAAN)) {
      hasil.push(cur); cur = []; produk = 0;
    }
    cur.push(...k.import_ids);
    produk++;
  }
  if (cur.length) hasil.push(cur);
  return hasil;
};

const buatBatchId = () => `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const EditHargaModal: React.FC<EditHargaModalProps> = ({ visible, selectedIds, idEcommerce, onClose }) => {
  const [rencana, setRencana] = useState<Rencana | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [errorRencana, setErrorRencana] = useState<string | null>(null);
  const [persenInput, setPersenInput] = useState('4');
  const [pembulatan, setPembulatan] = useState<Pembulatan>('rupiah');
  const [berjalan, setBerjalan] = useState(false);
  const [mulai, setMulai] = useState(false);
  const [selesaiProduk, setSelesaiProduk] = useState(0);
  const [hasil, setHasil] = useState<HasilBaris[]>([]);
  const [berhenti, setBerhenti] = useState<string | null>(null);
  const batchRef = useRef('');
  const permintaanRef = useRef<number[][]>([]);
  const berikutnyaRef = useRef(0);
  const pelaksanaanRef = useRef(0);
  const aktifRef = useRef(true);
  const adaPerubahanRef = useRef(false);

  const persen = Number(persenInput.replace(',', '.'));
  const persenValid = persen > 0 && persen <= 100;

  useEffect(() => { aktifRef.current = true; return () => { aktifRef.current = false; }; }, []);

  // Muat rencana tiap modal dibuka. Anti respons usang (AGENTS #35).
  useEffect(() => {
    if (!visible) return;
    let batal = false;
    setRencana(null); setErrorRencana(null); setHasil([]); setBerhenti(null); setMulai(false);
    setSelesaiProduk(0); setBerjalan(false); adaPerubahanRef.current = false;
    setMemuat(true);
    ApiService.post('/import/harga-massal/rencana', { id_ecommerce: idEcommerce, ids: selectedIds })
      .then((resp: any) => {
        if (batal) return;
        if (resp?.status) setRencana(resp.data as Rencana);
        else setErrorRencana(resp?.reason || 'Gagal membaca pilihan produk');
      })
      .catch(() => { if (!batal) setErrorRencana('Gagal menghubungi server'); })
      .finally(() => { if (!batal) setMemuat(false); });
    return () => { batal = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const jalankan = async (dari: number) => {
    const id = ++pelaksanaanRef.current;
    const masihBerlaku = () => aktifRef.current && pelaksanaanRef.current === id;
    setBerjalan(true); setBerhenti(null);
    const daftar = permintaanRef.current;
    for (let i = dari; i < daftar.length; i++) {
      berikutnyaRef.current = i;
      let resp: any = null;
      // Satu kali coba ulang dengan batch_id yang sama: server tidak menaikkan baris yang sudah sukses dua kali.
      for (let coba = 0; coba < 2 && !resp?.status; coba++) {
        try {
          resp = await ApiService.post('/import/harga-massal/terapkan', {
            id_ecommerce: idEcommerce, import_ids: daftar[i], persen, pembulatan, batch_id: batchRef.current,
          });
        } catch { resp = null; }
        if (!masihBerlaku()) return;
      }
      if (!resp?.status) {
        setBerhenti(resp?.reason || 'Koneksi terputus. Proses dihentikan; produk yang sudah diproses tidak akan dinaikkan dua kali bila dilanjutkan.');
        setBerjalan(false);
        return;
      }
      const baris: HasilBaris[] = resp.data?.hasil || [];
      if (baris.some(b => b.status === 'success' || b.status === 'queued')) adaPerubahanRef.current = true;
      setHasil(prev => [...prev, ...baris]);
      berikutnyaRef.current = i + 1;
      setSelesaiProduk(Math.min((i + 1) * PRODUK_PER_PERMINTAAN, rencana?.jumlah_produk || 0));
    }
    if (!masihBerlaku()) return;
    berikutnyaRef.current = daftar.length;
    setSelesaiProduk(rencana?.jumlah_produk || 0);
    setBerjalan(false);
  };

  const simpan = () => {
    if (!rencana || !persenValid) return;
    batchRef.current = buatBatchId();
    permintaanRef.current = bagiPermintaan(rencana.kelompok);
    berikutnyaRef.current = 0;
    setHasil([]); setSelesaiProduk(0); setMulai(true);
    void jalankan(0);
  };

  const tutup = () => { if (!berjalan) onClose(adaPerubahanRef.current); };

  const berhasil = hasil.filter(h => h.status === 'success' || h.status === 'queued').length;
  const gagal = hasil.filter(h => h.status === 'failed');
  const selesai = mulai && !berjalan && !berhenti;
  const persenBar = rencana && rencana.jumlah_produk ? Math.min(100, (selesaiProduk / rencana.jumlah_produk) * 100) : 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={tutup}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Edit Harga Massal</Text>
            <TouchableOpacity onPress={tutup} disabled={berjalan}>
              <Ionicons name="close" size={24} color={berjalan ? '#d1d5db' : '#374151'} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {memuat && <ActivityIndicator size="small" color="#fbbf24" />}
            {errorRencana && <Text style={styles.error}>{errorRencana}</Text>}

            {rencana && !mulai && (
              <>
                <Text style={styles.info}>
                  {rencana.jumlah_produk} produk ({rencana.jumlah_baris} baris termasuk varian) di toko {rencana.toko.name} ({rencana.toko.platform}).
                  Hanya harga yang diubah dan langsung dikirim ke marketplace saat Simpan. Harga lama dicatat. Dikirim bertahap, {PRODUK_PER_PERMINTAAN} produk per putaran.
                </Text>
                {rencana.dilewati_tanpa_harga > 0 && (
                  <Text style={styles.warn}>{rencana.dilewati_tanpa_harga} baris dilewati karena harganya kosong.</Text>
                )}

                <Text style={styles.label}>Naikkan harga (%)</Text>
                <TextInput
                  style={[styles.input, !persenValid && styles.inputError]}
                  value={persenInput}
                  onChangeText={setPersenInput}
                  keyboardType="decimal-pad"
                />
                {!persenValid && <Text style={styles.error}>Isi angka lebih dari 0, maksimal 100</Text>}

                <Text style={styles.label}>Pembulatan</Text>
                <View style={styles.row}>
                  {([['rupiah', 'Rupiah terdekat'], ['ratusan', 'Ke atas, kelipatan 100']] as [Pembulatan, string][]).map(([v, t]) => (
                    <TouchableOpacity key={v} style={[styles.chip, pembulatan === v && styles.chipActive]} onPress={() => setPembulatan(v)}>
                      <Text style={[styles.chipText, pembulatan === v && styles.chipTextActive]}>{t}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {persenValid && rencana.contoh.length > 0 && (
                  <View style={styles.box}>
                    <Text style={styles.caption}>Contoh hasil</Text>
                    {rencana.contoh.map((c, i) => (
                      <View key={i} style={styles.exampleRow}>
                        <Text style={styles.exampleName} numberOfLines={1}>{c.sku || c.nama}</Text>
                        <Text style={styles.exampleVal}>{rupiah(c.harga_lama)} → {rupiah(hitungHargaBaru(c.harga_lama, persen, pembulatan))}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {rencana.toko.platform === 'LAZADA' && (
                  <Text style={styles.warn}>Lazada memproses harga lewat antrean (±10 detik) dan tidak mengirim konfirmasi; periksa hasilnya di Seller Center.</Text>
                )}
                <Text style={styles.warn}>
                  Produk yang sudah terikat ke Master Barang bisa dikembalikan ke harga lama bila Sinkron Harga Otomatis aktif.
                </Text>
              </>
            )}

            {mulai && rencana && (
              <>
                <Text style={styles.info}>
                  {berjalan ? 'Mengirim ke marketplace…' : berhenti ? 'Dihentikan' : 'Selesai'} · {selesaiProduk} dari {rencana.jumlah_produk} produk
                </Text>
                <View style={styles.barBg}><View style={[styles.barFill, { width: `${persenBar}%` }]} /></View>
                <Text style={styles.info}>Berhasil {berhasil} · Gagal {gagal.length}</Text>
                {berhenti && <Text style={styles.error}>{berhenti}</Text>}
                {gagal.map(g => (
                  <View key={g.import_id} style={styles.failRow}>
                    <Text style={styles.failName} numberOfLines={1}>{g.sku || g.nama}</Text>
                    <Text style={styles.error}>{g.reason || 'Gagal'}</Text>
                  </View>
                ))}
                {selesai && (
                  <Text style={gagal.length ? styles.warn : styles.ok}>
                    {gagal.length ? 'Sebagian harga gagal dikirim; harga di sistem tidak berubah untuk baris yang gagal.' : 'Semua harga berhasil dikirim.'}
                  </Text>
                )}
              </>
            )}
          </ScrollView>

          <View style={styles.footer}>
            {berhenti && !berjalan && (
              <TouchableOpacity style={[styles.btn, styles.btnOutline]} onPress={() => void jalankan(berikutnyaRef.current)}>
                <Text style={styles.btnOutlineText}>Lanjutkan</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={[styles.btn, styles.btnOutline]} onPress={tutup} disabled={berjalan}>
              <Text style={styles.btnOutlineText}>{mulai ? 'Tutup' : 'Batal'}</Text>
            </TouchableOpacity>
            {!mulai && (
              <TouchableOpacity
                style={[styles.btn, styles.btnPrimary, (!rencana || !persenValid || rencana.jumlah_baris === 0 || memuat) && styles.btnDisabled]}
                onPress={simpan}
                disabled={!rencana || !persenValid || rencana.jumlah_baris === 0 || memuat}
              >
                <Text style={styles.btnPrimaryText}>Simpan & Kirim</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '88%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  title: { fontSize: 17, fontWeight: '700', color: '#111827' },
  body: { padding: 16, gap: 10 },
  info: { fontSize: 13, color: '#374151' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginTop: 4 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  inputError: { borderColor: '#ef4444' },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  chipText: { fontSize: 13, color: '#374151' },
  chipTextActive: { color: '#92400e', fontWeight: '600' },
  box: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 10, gap: 4 },
  caption: { fontSize: 11, color: '#6b7280' },
  exampleRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  exampleName: { flex: 1, fontSize: 12, color: '#374151' },
  exampleVal: { fontSize: 12, color: '#111827', fontWeight: '600' },
  warn: { fontSize: 12, color: '#92400e', backgroundColor: '#fffbeb', borderRadius: 8, padding: 8 },
  ok: { fontSize: 13, color: '#166534', backgroundColor: '#f0fdf4', borderRadius: 8, padding: 8 },
  error: { fontSize: 12, color: '#b91c1c' },
  barBg: { height: 8, backgroundColor: '#e5e7eb', borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: '#10b981' },
  failRow: { borderBottomWidth: 1, borderBottomColor: '#f3f4f6', paddingVertical: 4 },
  failName: { fontSize: 13, fontWeight: '600', color: '#111827' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, padding: 16, borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  btn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8 },
  btnOutline: { borderWidth: 1, borderColor: '#d1d5db' },
  btnOutlineText: { color: '#374151', fontWeight: '600' },
  btnPrimary: { backgroundColor: '#f59e0b' },
  btnPrimaryText: { color: '#fff', fontWeight: '700' },
  btnDisabled: { opacity: 0.4 },
});

export default EditHargaModal;
