import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, Modal, ScrollView,
  ActivityIndicator, Alert, Platform, KeyboardAvoidingView, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import moment from 'moment';
import DateTimePicker from '../../../components/AppDateTimePicker';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { useScreenInsets } from '../../../hooks/useScreenInsets';

/**
 * Transaksi > Hutang & Piutang per subjek (sama dengan web).
 * Hutang = ke supplier, Piutang = dari customer. Tiap catat/bayar otomatis menjadi jurnal
 * sehingga ikut Laporan Keuangan. Endpoint: /hutang_piutang/*.
 */

type Jenis = 'HUTANG' | 'PIUTANG';
type Tipe = 'CATAT' | 'BAYAR';
interface Ringkasan { id_subjek: number; nama: string; total_catat: number; total_bayar: number; sisa: number; terakhir: string; jumlah_transaksi: number }
interface Riwayat { id: number; tipe: Tipe; tanggal: string; nominal: number; saldo: number; kodeBA: string; kodeBA_lawan: string; nama_akun?: string; nama_akun_lawan?: string; keterangan?: string; created_by?: string }
interface SaldoAkun { kodeBA: string; nama_akun?: string | null; catat: number; bayar: number; sisa: number }
interface Akun { kode: string; nama: string }
interface Subjek { id: number; nama: string }

const rp = (n: number) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const label = (j: Jenis) => ({
  judul: j === 'HUTANG' ? 'Hutang' : 'Piutang',
  subjek: j === 'HUTANG' ? 'Supplier' : 'Customer',
  catat: j === 'HUTANG' ? 'Catat Hutang' : 'Catat Piutang',
  bayar: j === 'HUTANG' ? 'Bayar Hutang' : 'Terima Pembayaran',
  akun: j === 'HUTANG' ? 'Akun Hutang' : 'Akun Piutang',
});
const parseNominal = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.')) || 0;
const fmtInput = (s: string) => {
  const [a, b] = String(s).replace(/[^\d,]/g, '').split(',');
  const bulat = (a || '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return b !== undefined ? `${bulat},${b.slice(0, 2)}` : bulat;
};

interface FormState {
  open: boolean; tipe: Tipe; editId: number | null; asliTanggal: string | null;
  subjek: Subjek | null; tanggal: Date; nominal: string; kodeBA: string; kodeBA_lawan: string; keterangan: string;
}
const FORM_KOSONG: FormState = {
  open: false, tipe: 'CATAT', editId: null, asliTanggal: null, subjek: null, tanggal: new Date(),
  nominal: '', kodeBA: '', kodeBA_lawan: '', keterangan: '',
};

export default function HutangPiutangScreen() {
  const navigation = useNavigation();
  const insets = useScreenInsets();
  const [jenis, setJenis] = useState<Jenis>('HUTANG');
  const L = label(jenis);

  const [ringkasan, setRingkasan] = useState<Ringkasan[]>([]);
  const [loading, setLoading] = useState(false);
  const [cari, setCari] = useState('');
  const [belumLunas, setBelumLunas] = useState(true);

  const [subjekList, setSubjekList] = useState<{ HUTANG: Subjek[]; PIUTANG: Subjek[] }>({ HUTANG: [], PIUTANG: [] });
  const [akunList, setAkunList] = useState<Akun[]>([]);

  const [dipilih, setDipilih] = useState<Subjek | null>(null);
  const [riwayat, setRiwayat] = useState<Riwayat[]>([]);
  const [saldoPerAkun, setSaldoPerAkun] = useState<SaldoAkun[]>([]);
  const [loadingRiwayat, setLoadingRiwayat] = useState(false);

  const [form, setForm] = useState<FormState>(FORM_KOSONG);
  const [formSaldo, setFormSaldo] = useState<SaldoAkun[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [showDate, setShowDate] = useState(false);
  const [picker, setPicker] = useState<{ kind: 'subjek' | 'akun' | 'lawan' | null; q: string }>({ kind: null, q: '' });

  const gRingkasan = useRequestGuard();
  const gRiwayat = useRequestGuard();
  const gSaldo = useRequestGuard();

  // Master sekali saja
  useEffect(() => {
    let batal = false;
    Promise.all([
      ApiService.authenticatedRequest('/get/supplier'),
      ApiService.authenticatedRequest('/get/customer'),
      ApiService.authenticatedRequest('/get/baganakun'),
    ]).then(([s, c, a]) => {
      if (batal) return;
      setSubjekList({
        HUTANG: (s?.data || []).filter((x: any) => Number(x.deleted || 0) !== 1).map((x: any) => ({ id: Number(x.id), nama: x.nama })),
        PIUTANG: (c?.data || []).map((x: any) => ({ id: Number(x.id), nama: x.nama })),
      });
      setAkunList((a?.data || []).filter((x: any) => Number(x.stop) === 1).map((x: any) => ({ kode: String(x.kode), nama: x.nama })));
    }).catch(() => { /* picker kosong; server tetap memvalidasi */ });
    return () => { batal = true; };
  }, []);

  const muatRingkasan = useCallback(async (j: Jenis, hanyaBelum: boolean) => {
    const id = gRingkasan.begin();
    setLoading(true);
    try {
      const res = await ApiService.authenticatedRequest(`/hutang_piutang/ringkasan?jenis=${j}${hanyaBelum ? '&belum_lunas=1' : ''}`);
      if (!gRingkasan.isCurrent(id)) return;
      if (res?.status) setRingkasan(res.data || []);
      else { setRingkasan([]); Alert.alert('Gagal memuat', res?.reason || 'Data tidak bisa dimuat.'); }
    } catch (e: any) {
      if (gRingkasan.isCurrent(id)) Alert.alert('Gagal memuat', e?.message || 'Periksa koneksi.');
    } finally {
      if (gRingkasan.isCurrent(id)) setLoading(false);
    }
  }, [gRingkasan]);

  const muatRiwayat = useCallback(async (j: Jenis, s: Subjek) => {
    const id = gRiwayat.begin();
    setLoadingRiwayat(true);
    try {
      const res = await ApiService.authenticatedRequest(`/hutang_piutang/riwayat?jenis=${j}&id_subjek=${s.id}`);
      if (!gRiwayat.isCurrent(id)) return;
      if (res?.status) {
        setRiwayat([...(res.data || [])].reverse());
        setSaldoPerAkun(res.saldo_per_akun || []);
      } else Alert.alert('Gagal memuat riwayat', res?.reason || '');
    } catch (e: any) {
      if (gRiwayat.isCurrent(id)) Alert.alert('Gagal memuat riwayat', e?.message || 'Periksa koneksi.');
    } finally {
      if (gRiwayat.isCurrent(id)) setLoadingRiwayat(false);
    }
  }, [gRiwayat]);

  // Ganti tab / filter: kosongkan data lama agar tidak tampil data jenis sebelumnya
  useEffect(() => {
    setRingkasan([]);
    tutupDetail();
    muatRingkasan(jenis, belumLunas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jenis, belumLunas]);

  const tampil = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return q ? ringkasan.filter((r) => String(r.nama || '').toLowerCase().includes(q)) : ringkasan;
  }, [ringkasan, cari]);
  const totalSisa = useMemo(() => tampil.reduce((s, r) => s + (Number(r.sisa) || 0), 0), [tampil]);

  const bukaDetail = (r: Ringkasan) => {
    const s = { id: r.id_subjek, nama: r.nama };
    setRiwayat([]); setSaldoPerAkun([]);
    setDipilih(s);
    muatRiwayat(jenis, s);
  };
  const tutupDetail = () => { gRiwayat.invalidate(); setDipilih(null); setRiwayat([]); setSaldoPerAkun([]); setLoadingRiwayat(false); };

  // ===== Form =====
  const muatSaldoForm = useCallback(async (j: Jenis, s: Subjek, tipe: Tipe, isiAkunDefault: boolean) => {
    const id = gSaldo.begin();
    setFormSaldo(null);
    try {
      const res = await ApiService.authenticatedRequest(`/hutang_piutang/riwayat?jenis=${j}&id_subjek=${s.id}`);
      if (!gSaldo.isCurrent(id) || !res?.status) return;
      const per: SaldoAkun[] = res.saldo_per_akun || [];
      setFormSaldo(per);
      if (isiAkunDefault) {
        const terbesar = [...per].sort((a, b) => b.sisa - a.sisa)[0];
        if (terbesar && (tipe === 'BAYAR' ? terbesar.sisa > 0.005 : true)) setForm((f) => ({ ...f, kodeBA: terbesar.kodeBA }));
      }
    } catch { /* saldo tidak tampil; server tetap menolak bayar berlebih */ }
  }, [gSaldo]);

  const akunDefault = (j: Jenis) => {
    const k = j === 'HUTANG' ? '21.1' : '112';
    return akunList.some((a) => a.kode === k) ? k : '';
  };

  const bukaForm = async (tipe: Tipe, subjek: Subjek | null) => {
    const lawanTersimpan = (await AsyncStorage.getItem(`hp_lawan_${jenis}_${tipe}`)) || '';
    const akunTersimpan = (await AsyncStorage.getItem(`hp_akun_${jenis}`)) || akunDefault(jenis);
    setForm({ ...FORM_KOSONG, open: true, tipe, subjek, tanggal: new Date(), kodeBA: akunTersimpan, kodeBA_lawan: lawanTersimpan });
    if (subjek) muatSaldoForm(jenis, subjek, tipe, true); else { gSaldo.invalidate(); setFormSaldo(null); }
  };

  const bukaEdit = (r: Riwayat) => {
    if (!dipilih) return;
    setForm({
      open: true, tipe: r.tipe, editId: r.id, asliTanggal: String(r.tanggal), subjek: dipilih,
      tanggal: moment(String(r.tanggal).slice(0, 10), 'YYYY-MM-DD').toDate(),
      nominal: fmtInput(String(Number(r.nominal)).replace('.', ',')),
      kodeBA: r.kodeBA, kodeBA_lawan: r.kodeBA_lawan, keterangan: r.keterangan || '',
    });
    muatSaldoForm(jenis, dipilih, r.tipe, false);
  };

  const tutupForm = () => { gSaldo.invalidate(); setForm((f) => ({ ...f, open: false })); setPicker({ kind: null, q: '' }); };

  const sisaAkunForm = formSaldo?.find((s) => s.kodeBA === form.kodeBA)?.sisa ?? 0;

  const simpan = async () => {
    const nominal = parseNominal(form.nominal);
    if (!form.subjek) return Alert.alert('Belum lengkap', `Pilih ${L.subjek.toLowerCase()} dulu.`);
    if (!(nominal > 0)) return Alert.alert('Belum lengkap', 'Nominal harus lebih dari 0.');
    if (!form.kodeBA || !form.kodeBA_lawan) return Alert.alert('Belum lengkap', 'Pilih kedua akun.');
    if (form.tipe === 'BAYAR' && !form.editId && formSaldo && nominal > sisaAkunForm + 0.005) {
      return Alert.alert('Melebihi sisa', `Nominal melebihi sisa (${rp(sisaAkunForm)}).`);
    }
    const tgl = moment(form.tanggal).format('YYYY-MM-DD');
    let tanggal = `${tgl} ${form.editId ? '00:00:00' : moment().format('HH:mm:ss')}`;
    if (form.editId && form.asliTanggal && form.asliTanggal.slice(0, 10) === tgl) tanggal = form.asliTanggal;
    const body = {
      jenis, tipe: form.tipe, id_subjek: form.subjek.id, tanggal, nominal,
      kodeBA: form.kodeBA, kodeBA_lawan: form.kodeBA_lawan, keterangan: form.keterangan,
    };
    setSaving(true);
    try {
      const res = await ApiService.authenticatedRequest(form.editId ? `/hutang_piutang/${form.editId}` : '/hutang_piutang', {
        method: form.editId ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      if (!res?.status) { Alert.alert('Gagal menyimpan', res?.reason || res?.message || 'Gagal menyimpan'); return; }
      AsyncStorage.setItem(`hp_akun_${jenis}`, form.kodeBA).catch(() => {});
      AsyncStorage.setItem(`hp_lawan_${jenis}_${form.tipe}`, form.kodeBA_lawan).catch(() => {});
      const s = form.subjek;
      tutupForm();
      Alert.alert('Tersimpan', form.editId ? 'Perubahan disimpan.' : (form.tipe === 'CATAT' ? `${L.catat} tersimpan.` : 'Pembayaran tersimpan.'));
      muatRingkasan(jenis, belumLunas);
      setDipilih(s);
      muatRiwayat(jenis, s);
    } catch (e: any) {
      Alert.alert('Gagal menyimpan', e?.message || 'Periksa koneksi.');
    } finally {
      setSaving(false);
    }
  };

  const hapus = (r: Riwayat) => {
    Alert.alert(
      'Hapus transaksi?',
      `${r.tipe === 'CATAT' ? L.catat : L.bayar} ${rp(r.nominal)} tanggal ${String(r.tanggal).slice(0, 10)}. Jurnalnya ikut terhapus dan Laporan Keuangan berubah.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus', style: 'destructive', onPress: async () => {
            try {
              const res = await ApiService.authenticatedRequest(`/hutang_piutang/${r.id}`, { method: 'DELETE' });
              if (!res?.status) { Alert.alert('Gagal menghapus', res?.reason || res?.message || ''); return; }
              muatRingkasan(jenis, belumLunas);
              if (dipilih) muatRiwayat(jenis, dipilih);
            } catch (e: any) {
              Alert.alert('Gagal menghapus', e?.message || 'Periksa koneksi.');
            }
          },
        },
      ],
    );
  };

  // ===== Picker =====
  const opsiPicker = useMemo(() => {
    const q = picker.q.trim().toLowerCase();
    let list: { key: string; title: string; sub?: string; onPick: () => void }[] = [];
    if (picker.kind === 'subjek') {
      list = subjekList[jenis].map((s) => ({
        key: String(s.id), title: s.nama,
        onPick: () => {
          setForm((f) => ({ ...f, subjek: s }));
          if (!form.editId) muatSaldoForm(jenis, s, form.tipe, true);
        },
      }));
    } else if (picker.kind === 'akun') {
      list = akunList.filter((a) => a.kode.startsWith(jenis === 'HUTANG' ? '2' : '1'))
        .map((a) => ({ key: a.kode, title: a.nama, sub: a.kode, onPick: () => setForm((f) => ({ ...f, kodeBA: a.kode })) }));
    } else if (picker.kind === 'lawan') {
      const kasDulu = form.tipe === 'BAYAR';
      list = akunList.filter((a) => a.kode !== form.kodeBA)
        .sort((a, b) => (kasDulu ? Number(!a.kode.startsWith('111')) - Number(!b.kode.startsWith('111')) : 0) || a.kode.localeCompare(b.kode))
        .map((a) => ({ key: a.kode, title: a.nama, sub: a.kode, onPick: () => setForm((f) => ({ ...f, kodeBA_lawan: a.kode })) }));
    }
    return q ? list.filter((o) => o.title.toLowerCase().includes(q) || (o.sub || '').toLowerCase().includes(q)) : list;
  }, [picker, subjekList, akunList, jenis, form.kodeBA, form.tipe, form.editId, muatSaldoForm]);

  const namaAkun = (kode: string) => {
    const a = akunList.find((x) => x.kode === kode);
    return a ? `${a.kode} - ${a.nama}` : kode;
  };

  // ===== Render =====
  const renderRingkasan = ({ item }: { item: Ringkasan }) => (
    <TouchableOpacity style={styles.card} onPress={() => bukaDetail(item)} activeOpacity={0.7}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle} numberOfLines={1}>{item.nama}</Text>
        <Text style={styles.cardSub}>
          {item.jumlah_transaksi} transaksi · terakhir {String(item.terakhir || '').slice(0, 10)}
        </Text>
        <Text style={styles.cardSub}>Catat {rp(item.total_catat)} · Bayar {rp(item.total_bayar)}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[styles.sisa, item.sisa > 0.005 ? styles.sisaAda : styles.sisaLunas]}>
          {item.sisa > 0.005 ? rp(item.sisa) : 'Lunas'}
        </Text>
        <Ionicons name="chevron-forward" size={18} color="#9ca3af" />
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBtn} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={26} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Hutang & Piutang</Text>
        <TouchableOpacity style={styles.headerBtn} onPress={() => muatRingkasan(jenis, belumLunas)}>
          <Ionicons name="refresh" size={22} color="#f59e0b" />
        </TouchableOpacity>
      </View>

      <View style={styles.tabs}>
        {(['HUTANG', 'PIUTANG'] as Jenis[]).map((j) => (
          <TouchableOpacity key={j} style={[styles.tab, jenis === j && styles.tabActive]} onPress={() => setJenis(j)}>
            <Text style={[styles.tabText, jenis === j && styles.tabTextActive]}>
              {j === 'HUTANG' ? 'Hutang (Supplier)' : 'Piutang (Customer)'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.filterRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color="#9ca3af" />
          <TextInput style={styles.searchInput} placeholder={`Cari ${L.subjek.toLowerCase()}...`} value={cari} onChangeText={setCari} />
        </View>
        <TouchableOpacity style={[styles.chip, belumLunas && styles.chipActive]} onPress={() => setBelumLunas((v) => !v)}>
          <Text style={[styles.chipText, belumLunas && styles.chipTextActive]}>Belum lunas</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.totalBar}>
        <Text style={styles.totalLabel}>Total sisa {L.judul.toLowerCase()} ({tampil.length} {L.subjek.toLowerCase()})</Text>
        <Text style={styles.totalValue}>{rp(totalSisa)}</Text>
      </View>

      <FlatList
        data={tampil}
        keyExtractor={(r) => String(r.id_subjek)}
        renderItem={renderRingkasan}
        contentContainerStyle={{ padding: 12, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => muatRingkasan(jenis, belumLunas)} />}
        ListEmptyComponent={!loading ? (
          <Text style={styles.empty}>
            {belumLunas ? `Tidak ada ${L.judul.toLowerCase()} yang belum lunas.` : `Belum ada ${L.judul.toLowerCase()}.`}
          </Text>
        ) : null}
      />

      <TouchableOpacity style={[styles.fab, { bottom: 24 + insets.bottom }]} onPress={() => bukaForm('CATAT', null)}>
        <Ionicons name="add" size={22} color="#fff" />
        <Text style={styles.fabText}>{L.catat}</Text>
      </TouchableOpacity>

      {/* Detail subjek */}
      <Modal visible={!!dipilih && !form.open} animationType="slide" transparent onRequestClose={tutupDetail}>
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheet, { paddingBottom: 12 + insets.bottom, maxHeight: '88%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle} numberOfLines={1}>{dipilih?.nama}</Text>
              <TouchableOpacity onPress={tutupDetail}><Ionicons name="close" size={24} color="#6b7280" /></TouchableOpacity>
            </View>
            {saldoPerAkun.length > 0 && (
              <View style={styles.saldoBox}>
                {saldoPerAkun.map((s) => (
                  <View key={s.kodeBA} style={styles.saldoRow}>
                    <Text style={styles.saldoAkun} numberOfLines={1}>{s.kodeBA} {s.nama_akun || ''}</Text>
                    <Text style={[styles.saldoNilai, s.sisa > 0.005 ? styles.sisaAda : styles.sisaLunas]}>
                      {s.sisa > 0.005 ? rp(s.sisa) : 'Lunas'}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            <View style={styles.actionRow}>
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#f59e0b' }]} onPress={() => dipilih && bukaForm('CATAT', dipilih)}>
                <Text style={styles.actionText}>{L.catat}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#16a34a' }]} onPress={() => dipilih && bukaForm('BAYAR', dipilih)}>
                <Text style={styles.actionText}>{L.bayar}</Text>
              </TouchableOpacity>
            </View>
            {loadingRiwayat ? <ActivityIndicator style={{ marginVertical: 20 }} color="#f59e0b" /> : (
              <ScrollView style={{ marginTop: 8 }}>
                {riwayat.map((r) => (
                  <View key={r.id} style={styles.rwRow}>
                    <TouchableOpacity style={{ flex: 1 }} onPress={() => bukaEdit(r)}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[styles.badge, r.tipe === 'CATAT' ? styles.badgeCatat : styles.badgeBayar]}>
                          {r.tipe === 'CATAT' ? 'Catat' : 'Bayar'}
                        </Text>
                        <Text style={styles.rwTanggal}>{String(r.tanggal).slice(0, 10)}</Text>
                      </View>
                      <Text style={styles.rwNominal}>{r.tipe === 'CATAT' ? '+' : '-'}{rp(r.nominal)}</Text>
                      <Text style={styles.cardSub} numberOfLines={1}>
                        {r.kodeBA} · lawan {r.kodeBA_lawan} {r.nama_akun_lawan ? `(${r.nama_akun_lawan})` : ''}
                      </Text>
                      {!!r.keterangan && <Text style={styles.cardSub} numberOfLines={2}>{r.keterangan}</Text>}
                      <Text style={styles.cardSub}>Saldo {rp(r.saldo)}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => hapus(r)} style={{ padding: 6 }}>
                      <Ionicons name="trash-outline" size={20} color="#dc2626" />
                    </TouchableOpacity>
                  </View>
                ))}
                {!riwayat.length && <Text style={styles.empty}>Belum ada transaksi.</Text>}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Form catat / bayar / edit */}
      <Modal visible={form.open} animationType="slide" transparent onRequestClose={tutupForm}>
        <KeyboardAvoidingView style={styles.sheetBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { paddingBottom: 12 + insets.bottom, maxHeight: '92%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {form.editId ? 'Ubah transaksi' : (form.tipe === 'CATAT' ? L.catat : L.bayar)}
              </Text>
              <TouchableOpacity onPress={tutupForm}><Ionicons name="close" size={24} color="#6b7280" /></TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>{L.subjek}</Text>
              <TouchableOpacity style={styles.input} onPress={() => setPicker({ kind: 'subjek', q: '' })}>
                <Text style={form.subjek ? styles.inputText : styles.placeholder}>{form.subjek?.nama || `Pilih ${L.subjek.toLowerCase()}`}</Text>
              </TouchableOpacity>

              <Text style={styles.label}>Tanggal</Text>
              <TouchableOpacity style={styles.input} onPress={() => setShowDate(true)}>
                <Text style={styles.inputText}>{moment(form.tanggal).format('DD MMM YYYY')}</Text>
              </TouchableOpacity>
              {showDate && (
                <DateTimePicker
                  value={form.tanggal}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(_: any, d?: Date) => { setShowDate(false); if (d) setForm((f) => ({ ...f, tanggal: d })); }}
                />
              )}

              <Text style={styles.label}>{L.akun}</Text>
              <TouchableOpacity style={styles.input} onPress={() => setPicker({ kind: 'akun', q: '' })}>
                <Text style={form.kodeBA ? styles.inputText : styles.placeholder}>{form.kodeBA ? namaAkun(form.kodeBA) : 'Pilih akun'}</Text>
              </TouchableOpacity>
              {formSaldo && form.kodeBA ? (
                <Text style={styles.hint}>Sisa {L.judul.toLowerCase()} di akun ini: {rp(sisaAkunForm)}</Text>
              ) : null}

              <Text style={styles.label}>{form.tipe === 'BAYAR' ? 'Akun Kas/Bank' : 'Akun Lawan'}</Text>
              <TouchableOpacity style={styles.input} onPress={() => setPicker({ kind: 'lawan', q: '' })}>
                <Text style={form.kodeBA_lawan ? styles.inputText : styles.placeholder}>
                  {form.kodeBA_lawan ? namaAkun(form.kodeBA_lawan) : (form.tipe === 'BAYAR' ? 'Pilih kas/bank' : 'Pilih akun lawan')}
                </Text>
              </TouchableOpacity>
              {form.tipe === 'CATAT' && (
                <Text style={styles.hint}>
                  {jenis === 'HUTANG'
                    ? 'Contoh: kas/bank bila menerima uang pinjaman, atau akun biaya/persediaan.'
                    : 'Contoh: kas/bank bila meminjamkan uang, atau akun pendapatan.'}
                </Text>
              )}

              <Text style={styles.label}>Nominal</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[styles.input, styles.inputText, { flex: 1 }]}
                  keyboardType="numeric"
                  placeholder="0"
                  value={form.nominal}
                  onChangeText={(t) => setForm((f) => ({ ...f, nominal: fmtInput(t) }))}
                />
                {form.tipe === 'BAYAR' && !form.editId && sisaAkunForm > 0.005 && (
                  <TouchableOpacity style={styles.lunasBtn} onPress={() => setForm((f) => ({ ...f, nominal: fmtInput(String(sisaAkunForm).replace('.', ',')) }))}>
                    <Text style={styles.lunasText}>Lunasi</Text>
                  </TouchableOpacity>
                )}
              </View>

              <Text style={styles.label}>Keterangan</Text>
              <TextInput
                style={[styles.input, styles.inputText, { minHeight: 60, textAlignVertical: 'top' }]}
                multiline
                placeholder="Opsional"
                value={form.keterangan}
                onChangeText={(t) => setForm((f) => ({ ...f, keterangan: t }))}
              />

              <TouchableOpacity style={[styles.saveBtn, saving && { opacity: 0.6 }]} disabled={saving} onPress={simpan}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Simpan</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>

          {/* Pilihan (subjek/akun) di atas form */}
          {picker.kind && (
            <View style={styles.pickerOverlay}>
              <View style={[styles.sheet, { paddingBottom: 12 + insets.bottom, maxHeight: '80%' }]}>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>
                    {picker.kind === 'subjek' ? `Pilih ${L.subjek}` : picker.kind === 'akun' ? L.akun : (form.tipe === 'BAYAR' ? 'Akun Kas/Bank' : 'Akun Lawan')}
                  </Text>
                  <TouchableOpacity onPress={() => setPicker({ kind: null, q: '' })}><Ionicons name="close" size={24} color="#6b7280" /></TouchableOpacity>
                </View>
                <View style={styles.searchBox}>
                  <Ionicons name="search" size={16} color="#9ca3af" />
                  <TextInput style={styles.searchInput} placeholder="Cari..." value={picker.q} autoFocus onChangeText={(q) => setPicker((p) => ({ ...p, q }))} />
                </View>
                <FlatList
                  data={opsiPicker}
                  keyExtractor={(o) => o.key}
                  keyboardShouldPersistTaps="handled"
                  style={{ marginTop: 8 }}
                  renderItem={({ item }) => (
                    <TouchableOpacity style={styles.pickRow} onPress={() => { item.onPick(); setPicker({ kind: null, q: '' }); }}>
                      <Text style={styles.inputText}>{item.title}</Text>
                      {!!item.sub && <Text style={styles.cardSub}>{item.sub}</Text>}
                    </TouchableOpacity>
                  )}
                  ListEmptyComponent={<Text style={styles.empty}>Tidak ada pilihan.</Text>}
                />
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  headerBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 12, paddingTop: 8 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: '#f59e0b' },
  tabText: { color: '#6b7280', fontWeight: '600' },
  tabTextActive: { color: '#b45309' },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, backgroundColor: '#fff' },
  searchBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f9fafb',
    borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, paddingHorizontal: 10,
  },
  searchInput: { flex: 1, paddingVertical: Platform.OS === 'ios' ? 9 : 6, color: '#111827' },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: '#f3f4f6' },
  chipActive: { backgroundColor: '#fef3c7' },
  chipText: { color: '#6b7280', fontWeight: '600', fontSize: 12 },
  chipTextActive: { color: '#b45309' },
  totalBar: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10,
    backgroundColor: '#fffbeb', borderBottomWidth: 1, borderBottomColor: '#fde68a',
  },
  totalLabel: { color: '#92400e', fontSize: 12, flex: 1 },
  totalValue: { color: '#92400e', fontWeight: '700', fontSize: 15 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 8,
    borderWidth: 1, borderColor: '#e5e7eb',
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#111827' },
  cardSub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  sisa: { fontSize: 15, fontWeight: '700' },
  sisaAda: { color: '#dc2626' },
  sisaLunas: { color: '#16a34a' },
  empty: { textAlign: 'center', color: '#9ca3af', marginTop: 24 },
  fab: {
    position: 'absolute', right: 16, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f59e0b',
    paddingHorizontal: 16, paddingVertical: 12, borderRadius: 24, elevation: 4,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 },
  },
  fabText: { color: '#fff', fontWeight: '700' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: '#111827', flex: 1, marginRight: 8 },
  saldoBox: { backgroundColor: '#f9fafb', borderRadius: 8, padding: 10, gap: 4 },
  saldoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  saldoAkun: { color: '#374151', fontSize: 13, flex: 1 },
  saldoNilai: { fontWeight: '700', fontSize: 13 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  actionBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  actionText: { color: '#fff', fontWeight: '700' },
  rwRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  badgeCatat: { backgroundColor: '#fef3c7', color: '#b45309' },
  badgeBayar: { backgroundColor: '#dcfce7', color: '#15803d' },
  rwTanggal: { fontSize: 12, color: '#6b7280' },
  rwNominal: { fontSize: 15, fontWeight: '700', color: '#111827', marginTop: 2 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginTop: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff' },
  inputText: { color: '#111827', fontSize: 14 },
  placeholder: { color: '#9ca3af', fontSize: 14 },
  hint: { fontSize: 12, color: '#6b7280', marginTop: 4 },
  lunasBtn: { backgroundColor: '#dcfce7', borderRadius: 8, paddingHorizontal: 14, justifyContent: 'center' },
  lunasText: { color: '#15803d', fontWeight: '700' },
  saveBtn: { backgroundColor: '#f59e0b', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 20, marginBottom: 8 },
  saveText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  pickerOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'flex-end' },
  pickRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
});
