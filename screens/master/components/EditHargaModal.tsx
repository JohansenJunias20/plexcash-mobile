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
type Dasar = 'harga_jual' | 'hpp';
type Mode = 'persen' | 'nominal';

interface Kelompok { key: string; nama: string; import_ids: number[] }
interface BarisRencana { id: number; nama: string; sku: string | null; harga: number; hpp: number | null; alasan: 'belum_bind' | 'hpp_nol' | null }
interface Rencana {
  toko: { id: number; name: string; platform: string };
  jumlah_produk: number;
  jumlah_baris: number;
  dilewati_tanpa_harga: number;
  kelompok: Kelompok[];
  tanpa_hpp: { belum_bind: number; hpp_nol: number };
  rows: BarisRencana[];
}
interface HasilBaris {
  import_id: number; nama: string; sku: string | null; harga_lama: number; harga_baru: number;
  status: 'success' | 'failed' | 'queued' | 'skipped'; reason?: string;
}
interface Permintaan { ids: number[]; produk: number; nama: string[] }

interface EditHargaModalProps {
  visible: boolean;
  selectedIds: (number | string)[];
  idEcommerce: number;
  onClose: (adaPerubahan: boolean) => void;
}

// Sama dengan hitungHargaBaru di server; server tetap yang menentukan harga final.
const hitungHargaBaru = (dasar: number, mode: Mode, nilai: number, pembulatan: Pembulatan) => {
  const mentah = mode === 'nominal' ? dasar + nilai : dasar * (1 + nilai / 100);
  return pembulatan === 'ratusan' ? Math.ceil(Math.round(mentah) / 100) * 100 : Math.round(mentah);
};

const rupiah = (n: number) => 'Rp ' + new Intl.NumberFormat('id-ID').format(n);

const bagiPermintaan = (kelompok: Kelompok[]): Permintaan[] => {
  const hasil: Permintaan[] = [];
  let cur: Permintaan = { ids: [], produk: 0, nama: [] };
  for (const k of kelompok) {
    if (cur.produk >= PRODUK_PER_PERMINTAAN || (cur.ids.length > 0 && cur.ids.length + k.import_ids.length > MAKS_BARIS_PER_PERMINTAAN)) {
      hasil.push(cur); cur = { ids: [], produk: 0, nama: [] };
    }
    cur.ids.push(...k.import_ids);
    cur.produk++;
    cur.nama.push(k.nama);
  }
  if (cur.ids.length) hasil.push(cur);
  return hasil;
};

const buatBatchId = () => `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const EditHargaModal: React.FC<EditHargaModalProps> = ({ visible, selectedIds, idEcommerce, onClose }) => {
  const [rencana, setRencana] = useState<Rencana | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [errorRencana, setErrorRencana] = useState<string | null>(null);
  const [dasar, setDasar] = useState<Dasar>('harga_jual');
  const [mode, setMode] = useState<Mode>('persen');
  const [nilaiInput, setNilaiInput] = useState('4');
  const [pembulatan, setPembulatan] = useState<Pembulatan>('rupiah');
  const [berjalan, setBerjalan] = useState(false);
  const [mulai, setMulai] = useState(false);
  const [selesaiProduk, setSelesaiProduk] = useState(0);
  const [totalProduk, setTotalProduk] = useState(0);
  const [sedangDiproses, setSedangDiproses] = useState<Permintaan | null>(null);
  const [hasil, setHasil] = useState<HasilBaris[]>([]);
  const [berhenti, setBerhenti] = useState<string | null>(null);
  const batchRef = useRef('');
  const permintaanRef = useRef<Permintaan[]>([]);
  const berikutnyaRef = useRef(0);
  const pelaksanaanRef = useRef(0);
  const aktifRef = useRef(true);
  const adaPerubahanRef = useRef(false);
  const paramRef = useRef<{ dasar: Dasar; mode: Mode; nilai: number; pembulatan: Pembulatan }>({ dasar: 'harga_jual', mode: 'persen', nilai: 4, pembulatan: 'rupiah' });

  const nilai = Number(nilaiInput.replace(/\./g, '').replace(',', '.'));
  const nilaiValid = mode === 'persen' ? nilai > 0 && nilai <= 100 : nilai > 0 && nilai <= 10000000;

  useEffect(() => { aktifRef.current = true; return () => { aktifRef.current = false; }; }, []);

  // Muat rencana tiap modal dibuka. Anti respons usang (AGENTS #35).
  useEffect(() => {
    if (!visible) return;
    let batal = false;
    setRencana(null); setErrorRencana(null); setHasil([]); setBerhenti(null); setMulai(false);
    setSelesaiProduk(0); setBerjalan(false); setSedangDiproses(null); adaPerubahanRef.current = false;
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

  // Baris yang benar-benar akan diubah: dasar HPP membuang baris tanpa HPP (belum di-bind / HPP 0).
  const layak = (rencana?.rows || []).filter(r => dasar === 'harga_jual' || r.hpp != null);
  const produkLayak = rencana ? rencana.kelompok.filter(k => k.import_ids.some(id => layak.some(r => r.id === id))) : [];
  const barisTurun = nilaiValid ? layak.filter(r => hitungHargaBaru(dasar === 'hpp' ? (r.hpp as number) : r.harga, mode, nilai, pembulatan) < r.harga).length : 0;
  const contoh = layak.slice(0, 5);

  const jalankan = async (dari: number) => {
    const id = ++pelaksanaanRef.current;
    const masihBerlaku = () => aktifRef.current && pelaksanaanRef.current === id;
    setBerjalan(true); setBerhenti(null);
    const daftar = permintaanRef.current;
    const p = paramRef.current;
    for (let i = dari; i < daftar.length; i++) {
      berikutnyaRef.current = i;
      setSedangDiproses(daftar[i]);
      let resp: any = null;
      // Satu kali coba ulang dengan batch_id yang sama: server tidak menaikkan baris yang sudah sukses dua kali.
      for (let coba = 0; coba < 2 && !resp?.status; coba++) {
        try {
          resp = await ApiService.post('/import/harga-massal/terapkan', {
            id_ecommerce: idEcommerce, import_ids: daftar[i].ids, dasar: p.dasar, mode: p.mode, nilai: p.nilai, pembulatan: p.pembulatan, batch_id: batchRef.current,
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
      setSelesaiProduk(daftar.slice(0, i + 1).reduce((a, d) => a + d.produk, 0));
    }
    if (!masihBerlaku()) return;
    berikutnyaRef.current = daftar.length;
    setSedangDiproses(null);
    setBerjalan(false);
  };

  const apply = () => {
    if (!rencana || !nilaiValid || produkLayak.length === 0) return;
    paramRef.current = { dasar, mode, nilai, pembulatan };
    batchRef.current = buatBatchId();
    const layakIds = new Set(layak.map(r => r.id));
    permintaanRef.current = bagiPermintaan(produkLayak.map(k => ({ ...k, import_ids: k.import_ids.filter(id => layakIds.has(id)) })));
    berikutnyaRef.current = 0;
    setTotalProduk(produkLayak.length);
    setHasil([]); setSelesaiProduk(0); setMulai(true);
    void jalankan(0);
  };

  const tutup = () => { if (!berjalan) onClose(adaPerubahanRef.current); };

  const berhasil = hasil.filter(h => h.status === 'success' || h.status === 'queued').length;
  const gagal = hasil.filter(h => h.status === 'failed');
  const dilewati = hasil.filter(h => h.status === 'skipped');
  const selesai = mulai && !berjalan && !berhenti;
  const persenBar = totalProduk ? Math.min(100, Math.round((selesaiProduk / totalProduk) * 100)) : 0;
  const tanpaHpp = rencana ? rencana.tanpa_hpp.belum_bind + rencana.tanpa_hpp.hpp_nol : 0;
  const tidakBisaApply = !rencana || !nilaiValid || produkLayak.length === 0 || memuat;

  const Pilihan = <T extends string>({ nilaiAktif, opsi, onPilih }: { nilaiAktif: T; opsi: [T, string][]; onPilih: (v: T) => void }) => (
    <View style={styles.row}>
      {opsi.map(([v, t]) => (
        <TouchableOpacity key={v} style={[styles.chip, nilaiAktif === v && styles.chipActive]} onPress={() => onPilih(v)}>
          <Text style={[styles.chipText, nilaiAktif === v && styles.chipTextActive]}>{t}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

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
                  Hanya harga yang diubah dan langsung dikirim ke marketplace saat Apply. Harga lama dicatat. Dikirim bertahap, {PRODUK_PER_PERMINTAAN} produk per putaran.
                </Text>
                {rencana.dilewati_tanpa_harga > 0 && (
                  <Text style={styles.warn}>{rencana.dilewati_tanpa_harga} baris dilewati karena harga jualnya kosong.</Text>
                )}

                <Text style={styles.label}>Naikkan dari</Text>
                <Pilihan nilaiAktif={dasar} opsi={[['harga_jual', 'Harga jual sekarang'], ['hpp', 'HPP']]} onPilih={setDasar} />

                <Text style={styles.label}>Dinaikkan sebesar</Text>
                <Pilihan nilaiAktif={mode} opsi={[['persen', 'Persen (%)'], ['nominal', 'Nominal (Rp)']]}
                  onPilih={(v) => { setMode(v); setNilaiInput(v === 'persen' ? '4' : '5000'); }} />

                <Text style={styles.label}>{mode === 'persen' ? 'Persen (%)' : 'Rupiah'}</Text>
                <TextInput
                  style={[styles.input, !nilaiValid && styles.inputError]}
                  value={nilaiInput}
                  onChangeText={setNilaiInput}
                  keyboardType="decimal-pad"
                />
                {!nilaiValid && <Text style={styles.error}>{mode === 'persen' ? 'Isi angka lebih dari 0, maksimal 100' : 'Isi rupiah lebih dari 0, maksimal 10.000.000'}</Text>}

                <Text style={styles.label}>Pembulatan</Text>
                <Pilihan nilaiAktif={pembulatan} opsi={[['rupiah', 'Rupiah terdekat'], ['ratusan', 'Ke atas, kelipatan 100']]} onPilih={setPembulatan} />

                {dasar === 'hpp' && tanpaHpp > 0 && (
                  <Text style={styles.warn}>
                    Tidak bisa dihitung dari HPP, dilewati (harga tidak diubah):
                    {rencana.tanpa_hpp.belum_bind > 0 ? ` ${rencana.tanpa_hpp.belum_bind} baris belum di-bind ke Master Barang.` : ''}
                    {rencana.tanpa_hpp.hpp_nol > 0 ? ` ${rencana.tanpa_hpp.hpp_nol} baris HPP-nya 0.` : ''}
                    {produkLayak.length === 0 ? ' Tidak ada produk yang bisa dihitung; pakai "Harga jual sekarang" atau bind dulu.' : ''}
                  </Text>
                )}
                {dasar === 'hpp' && (
                  <Text style={styles.info}>Harga baru dihitung dari HPP Master Barang, bukan harga jual sekarang, jadi bisa naik atau turun dari harga yang tampil.</Text>
                )}
                {barisTurun > 0 && (
                  <Text style={styles.warn}>{barisTurun} baris harganya akan TURUN dari harga sekarang. Periksa kembali dasar dan nilai yang dipilih.</Text>
                )}

                {nilaiValid && contoh.length > 0 && (
                  <View style={styles.box}>
                    <Text style={styles.caption}>Contoh hasil ({produkLayak.length} produk / {layak.length} baris akan diubah)</Text>
                    {contoh.map(c => (
                      <View key={c.id} style={styles.exampleRow}>
                        <Text style={styles.exampleName} numberOfLines={1}>{c.sku || c.nama}</Text>
                        <Text style={styles.exampleVal}>
                          {dasar === 'hpp' ? `HPP ${rupiah(c.hpp as number)} · ` : ''}{rupiah(c.harga)} → {rupiah(hitungHargaBaru(dasar === 'hpp' ? (c.hpp as number) : c.harga, mode, nilai, pembulatan))}
                        </Text>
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
                <View style={styles.progressHead}>
                  <Text style={styles.progressTitle}>{berjalan ? 'Mengirim harga ke marketplace…' : berhenti ? 'Dihentikan' : 'Selesai'}</Text>
                  <Text style={styles.progressPct}>{persenBar}%</Text>
                </View>
                <View style={styles.barBg}><View style={[styles.barFill, { width: `${persenBar}%` }]} /></View>
                <Text style={styles.caption}>
                  {selesaiProduk} dari {totalProduk} produk selesai
                  {berjalan && sedangDiproses ? ` · sedang memproses ${sedangDiproses.produk} produk: ${sedangDiproses.nama.slice(0, 2).join(', ')}${sedangDiproses.nama.length > 2 ? ', …' : ''}` : ''}
                </Text>
                <Text style={styles.info}>Berhasil {berhasil} · Gagal {gagal.length}{dilewati.length > 0 ? ` · Dilewati ${dilewati.length}` : ''}</Text>
                {berhenti && <Text style={styles.error}>{berhenti}</Text>}
                {gagal.map(g => (
                  <View key={g.import_id} style={styles.failRow}>
                    <Text style={styles.failName} numberOfLines={1}>{g.sku || g.nama}</Text>
                    <Text style={styles.error}>{g.reason || 'Gagal'}</Text>
                  </View>
                ))}
                {dilewati.map(g => (
                  <View key={g.import_id} style={styles.failRow}>
                    <Text style={styles.failName} numberOfLines={1}>{g.sku || g.nama}</Text>
                    <Text style={styles.caption}>Dilewati: {g.reason || '-'}</Text>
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
            {(!mulai || berjalan) && (
              <TouchableOpacity
                style={[styles.btn, styles.btnPrimary, (tidakBisaApply || berjalan) && styles.btnDisabled]}
                onPress={apply}
                disabled={tidakBisaApply || berjalan}
              >
                {berjalan ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.btnPrimaryText}>Apply</Text>}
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
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '90%' },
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
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  progressTitle: { fontSize: 14, fontWeight: '600', color: '#111827' },
  progressPct: { fontSize: 20, fontWeight: '700', color: '#111827' },
  barBg: { height: 10, backgroundColor: '#e5e7eb', borderRadius: 5, overflow: 'hidden' },
  barFill: { height: 10, backgroundColor: '#10b981' },
  failRow: { borderBottomWidth: 1, borderBottomColor: '#f3f4f6', paddingVertical: 4 },
  failName: { fontSize: 13, fontWeight: '600', color: '#111827' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, padding: 16, borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  btn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, minWidth: 80, alignItems: 'center' },
  btnOutline: { borderWidth: 1, borderColor: '#d1d5db' },
  btnOutlineText: { color: '#374151', fontWeight: '600' },
  btnPrimary: { backgroundColor: '#f59e0b' },
  btnPrimaryText: { color: '#fff', fontWeight: '700' },
  btnDisabled: { opacity: 0.5 },
});

export default EditHargaModal;
