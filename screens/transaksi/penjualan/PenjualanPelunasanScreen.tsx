import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, DrawerActions } from '@react-navigation/native';
import moment from 'moment';
import DateTimePicker from '../../../components/AppDateTimePicker';

import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import SearchSupplierModal, { SupplierItem } from '../../../components/pembelian/SearchSupplierModal';
import SearchBaganAkunModal, { BaganAkunItem } from '../../../components/pembelian/SearchBaganAkunModal';
import SearchPelunasanModal, { PelunasanEksisItem } from '../../../components/pembelian/SearchPelunasanModal';
import SearchSisaItemModal, { SisaItem } from '../../../components/pelunasan/SearchSisaItemModal';

// ---------------------------------------------------------------------------
// Types & helpers
// ---------------------------------------------------------------------------
export interface PelunasanItem {
  idPenjualan?: number; // > 0 bila baris Penjualan
  idRetur?: number; // > 0 bila baris Retur Penjualan
  idDP?: number; // > 0 bila baris DP Jual
  idJurnalDiskon?: number; // > 0 bila baris jurnal otomatis (tersimpan di server, tidak ditampilkan)
  total: string; // sisa piutang (negatif untuk retur / DP)
  bayar: string; // nominal yang dibayar / dipotong
}

// Akun beban diskon / biaya untuk "Jurnal Otomatis" - sama dengan website (Pelunasan.tsx)
const JURNAL_KODE_BA = '62.4';

const toNum = (v: any): number => {
  const n = parseFloat(String(v ?? 0));
  return isNaN(n) ? 0 : n;
};

const formatRupiah = (num: number) => (num < 0 ? '-Rp ' : 'Rp ') + Math.abs(Math.round(num)).toLocaleString('id-ID');

const fetchPelunasanPenjualan = (start: string, end: string) =>
  ApiService.getPelunasanPenjualanInterval(start, end);

export default function PenjualanPelunasanScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const loadGuard = useRequestGuard();

  // --- Form state ---
  const [id, setId] = useState<string>('BARU');
  const [tanggal, setTanggal] = useState<string>(moment().format('YYYY-MM-DDTHH:mm:ss'));
  const [customer, setCustomer] = useState<{ id: number; nama: string }>({ id: 0, nama: '' });
  const [kodeBaganAkun, setKodeBaganAkun] = useState<string>('');
  const [namaBaganAkun, setNamaBaganAkun] = useState<string>('');
  const [keterangan, setKeterangan] = useState<string>('');
  const [items, setItems] = useState<PelunasanItem[]>([]);
  const [jurnalDiskon, setJurnalDiskon] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // --- Modals ---
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [showBaganAkunSearch, setShowBaganAkunSearch] = useState(false);
  const [showPenjualanSearch, setShowPenjualanSearch] = useState(false);
  const [showReturSearch, setShowReturSearch] = useState(false);
  const [showDPSearch, setShowDPSearch] = useState(false);
  const [showPelunasanSearch, setShowPelunasanSearch] = useState(false);

  // --- Date/time picker ---
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [datePickerMode, setDatePickerMode] = useState<'date' | 'time'>('date');
  const [pickerDate, setPickerDate] = useState<Date>(new Date());

  // ---------------------------------------------------------------------------
  // Loaders
  // ---------------------------------------------------------------------------
  useEffect(() => {
    handleInitialParams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params]);

  const handleInitialParams = async () => {
    const params = route.params || {};

    // A. Buka pelunasan yang sudah ada: { id }
    if (params.id && params.id !== 'BARU') {
      await loadPelunasanById(params.id.toString());
      return;
    }

    // B. Dari Piutang ("Bayar" satu nota / "Lunasi Terpilih"): { ids: '101,102' }
    if (params.ids) {
      await loadFromPenjualanIds(params.ids.toString());
    }
  };

  /**
   * Hitung ulang `total` (sisa sebelum pelunasan ini) tiap baris pelunasan lama.
   * penjualan.bayar sudah memuat bayarkontan, jadi sisa sebelum pelunasan ini
   * = total + biaya_service - (bayar - saldo baris ini).
   */
  const loadPelunasanItems = async (rows: any[]): Promise<PelunasanItem[]> => {
    return Promise.all(
      rows.map(async (row: any) => {
        let totalVal = 0;
        if (row.id_penjualan) {
          const res = await ApiService.getPenjualanById(row.id_penjualan);
          if (res.status && res.data && res.data.length > 0) {
            const p = res.data[0];
            totalVal = toNum(p.total) + toNum(p.biaya_service) - toNum(p.diskon) - (toNum(p.bayar) - toNum(row.saldo));
          }
        } else if (row.id_retur) {
          const res = await ApiService.getReturPenjualanById(row.id_retur);
          if (res.status && res.data && res.data.length > 0) {
            const r = res.data[0];
            totalVal = -(toNum(r.total) - (toNum(r.bayar) - Math.abs(toNum(row.saldo))));
          }
        } else if (row.id_dp) {
          // DP jual: saat dipakai di pelunasan selalu terpakai penuh, jadi total = saldo baris
          totalVal = toNum(row.saldo);
        }
        return {
          idPenjualan: row.id_penjualan || 0,
          idRetur: row.id_retur || 0,
          idDP: row.id_dp || 0,
          idJurnalDiskon: row.id_jurnaldiskon || 0,
          total: String(totalVal),
          bayar: row.saldo ? String(row.saldo) : '0',
        };
      })
    );
  };

  const loadPelunasanById = async (pelunasanId: string) => {
    const requestId = loadGuard.begin();
    try {
      setLoading(true);
      const pelRes = await ApiService.getPelunasanPiutangById(pelunasanId);
      if (!loadGuard.isCurrent(requestId)) return;
      if (!pelRes.status || !pelRes.data || pelRes.data.length === 0) {
        Alert.alert('Error', `Data pelunasan #${pelunasanId} tidak ditemukan.`);
        return;
      }
      const pel = pelRes.data[0];

      let customerNama = '';
      if (pel.id_customer) {
        const custRes = await ApiService.getCustomerById(pel.id_customer);
        if (!loadGuard.isCurrent(requestId)) return;
        if (custRes.status && custRes.data && custRes.data.length > 0) {
          customerNama = custRes.data[0].nama || '';
        }
      }

      const detailRes = await ApiService.getDetailPelunasanPiutangById(pelunasanId);
      if (!loadGuard.isCurrent(requestId)) return;
      if (!detailRes.status || !Array.isArray(detailRes.data)) {
        Alert.alert('Error', 'Gagal memuat rincian pelunasan.');
        return;
      }
      const loadedItems = await loadPelunasanItems(detailRes.data);
      if (!loadGuard.isCurrent(requestId)) return;

      setId(pel.id.toString());
      setTanggal(pel.tanggal ? String(pel.tanggal).replace(' ', 'T') : moment().format('YYYY-MM-DDTHH:mm:ss'));
      setCustomer({ id: pel.id_customer || 0, nama: customerNama });
      setKodeBaganAkun(pel.kodeBA || '');
      setNamaBaganAkun('');
      setKeterangan(pel.keterangan || '');
      setItems(loadedItems);
      setJurnalDiskon(detailRes.data.some((d: any) => d.id_jurnaldiskon));
    } catch (error) {
      if (!loadGuard.isCurrent(requestId)) return;
      console.error('Error loading pelunasan by id:', error);
      Alert.alert('Error', 'Gagal memuat data pelunasan.');
    } finally {
      if (loadGuard.isCurrent(requestId)) setLoading(false);
    }
  };

  const loadFromPenjualanIds = async (idsStr: string) => {
    const requestId = loadGuard.begin();
    try {
      setLoading(true);
      const penRes = await ApiService.getPenjualanByIds(idsStr);
      if (!loadGuard.isCurrent(requestId)) return;
      if (!penRes.status || !Array.isArray(penRes.data) || penRes.data.length === 0) {
        Alert.alert('Error', 'Data penjualan tidak ditemukan.');
        return;
      }

      const newItems: PelunasanItem[] = [];
      for (const p of penRes.data) {
        const sisa = toNum(p.total) + toNum(p.biaya_service) - toNum(p.diskon) - toNum(p.bayar);
        if (sisa <= 0) continue; // sudah lunas
        newItems.push({
          idPenjualan: parseInt(String(p.id)),
          idRetur: 0,
          total: String(sisa),
          bayar: String(sisa),
        });
      }
      if (newItems.length === 0) {
        Alert.alert('Info', 'Nota yang dipilih sudah lunas.');
        return;
      }

      const customerId = parseInt(String(penRes.data[0].id_customer)) || 0;
      let customerNama = '';
      if (customerId > 0) {
        const custRes = await ApiService.getCustomerById(customerId);
        if (!loadGuard.isCurrent(requestId)) return;
        if (custRes.status && custRes.data && custRes.data.length > 0) {
          customerNama = custRes.data[0].nama || '';
        }
      }

      setId('BARU');
      setTanggal(moment().format('YYYY-MM-DDTHH:mm:ss'));
      setCustomer({ id: customerId, nama: customerNama });
      setKeterangan('');
      setJurnalDiskon(false);
      setItems(newItems);
    } catch (error) {
      if (!loadGuard.isCurrent(requestId)) return;
      console.error('Error loading penjualan for pelunasan:', error);
      Alert.alert('Error', 'Gagal memuat data nota penjualan.');
    } finally {
      if (loadGuard.isCurrent(requestId)) setLoading(false);
    }
  };

  // Loader untuk modal pemilih nota (dipanggil modal tiap kali dibuka / customer berganti)
  const loadPenjualanSisa = useCallback(async (): Promise<SisaItem[]> => {
    const res = await ApiService.getPenjualanByCustomer(customer.id);
    if (!res.status || !Array.isArray(res.data)) return [];
    return res.data
      .map((p: any) => {
        const total = toNum(p.total) + toNum(p.biaya_service) - toNum(p.diskon);
        const bayar = toNum(p.bayar);
        return {
          id: parseInt(String(p.id)),
          tanggal: p.tanggal || '',
          keterangan: p.keterangan || '',
          total,
          bayar,
          sisa: total - bayar,
        };
      })
      // sisa < 0 = kelebihan bayar: tampil sebagai baris minus (pemotong) seperti DP, sama dengan website
      .filter((i: SisaItem) => Math.abs(i.sisa) > 0.005)
      .sort((a: SisaItem, b: SisaItem) => b.id - a.id);
  }, [customer.id]);

  const loadReturSisa = useCallback(async (): Promise<SisaItem[]> => {
    const res = await ApiService.getReturPenjualanByCustomer(customer.id);
    if (!res.status || !Array.isArray(res.data)) return [];
    return res.data
      .map((r: any) => {
        const total = toNum(r.total);
        const bayar = toNum(r.bayar);
        return {
          id: parseInt(String(r.id)),
          tanggal: r.tanggal || '',
          keterangan: r.keterangan || '',
          total,
          bayar,
          sisa: total - bayar,
        };
      })
      .filter((i: SisaItem) => i.sisa > 0)
      .sort((a: SisaItem, b: SisaItem) => b.id - a.id);
  }, [customer.id]);

  const loadDPSisa = useCallback(async (): Promise<SisaItem[]> => {
    const res = await ApiService.getDPJualSisaByCustomer(customer.id);
    if (!res.status || !Array.isArray(res.data)) return [];
    return res.data
      .map((d: any) => {
        const dp = toNum(d.dp);
        const terpakai = toNum(d.terpakai);
        return {
          id: parseInt(String(d.id)),
          tanggal: d.tanggal || '',
          keterangan: d.keterangan || '',
          total: dp,
          bayar: terpakai,
          sisa: dp - terpakai,
        };
      })
      .filter((i: SisaItem) => i.sisa > 0)
      .sort((a: SisaItem, b: SisaItem) => b.id - a.id);
  }, [customer.id]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  const handleResetForm = () => {
    loadGuard.invalidate(); // batalkan load yang masih berjalan agar tidak menimpa form kosong
    setLoading(false);
    setId('BARU');
    setTanggal(moment().format('YYYY-MM-DDTHH:mm:ss'));
    setCustomer({ id: 0, nama: '' });
    setKodeBaganAkun('');
    setNamaBaganAkun('');
    setKeterangan('');
    setItems([]);
    setJurnalDiskon(false);
  };

  const handleCustomerSelect = (item: SupplierItem) => {
    loadGuard.invalidate();
    setCustomer({ id: item.id, nama: item.nama });
    setItems([]); // WAJIB reset: nota milik customer sebelumnya tidak boleh terbawa
    setJurnalDiskon(false);
    setShowCustomerSearch(false);
  };

  const handleBaganAkunSelect = (item: BaganAkunItem) => {
    setKodeBaganAkun(item.kode);
    setNamaBaganAkun(item.nama);
    setShowBaganAkunSearch(false);
  };

  const handleAddPenjualan = (selected: SisaItem) => {
    const sisa = String(selected.sisa);
    setItems((prev) => [...prev, { idPenjualan: selected.id, idRetur: 0, total: sisa, bayar: sisa }]);
    setShowPenjualanSearch(false);
  };

  const handleAddRetur = (selected: SisaItem) => {
    const sisaNeg = String(-Math.abs(selected.sisa));
    setItems((prev) => [...prev, { idPenjualan: 0, idRetur: selected.id, total: sisaNeg, bayar: sisaNeg }]);
    setShowReturSearch(false);
  };

  const handleAddDP = (selected: SisaItem) => {
    const sisaNeg = String(-Math.abs(selected.sisa));
    setItems((prev) => [...prev, { idPenjualan: 0, idRetur: 0, idDP: selected.id, total: sisaNeg, bayar: sisaNeg }]);
    setShowDPSearch(false);
  };

  const handleSelectPelunasanEksis = async (selected: PelunasanEksisItem) => {
    setShowPelunasanSearch(false);
    await loadPelunasanById(selected.id.toString());
  };

  const handleBayarChange = (index: number, rawText: string) => {
    const text = rawText.replace(',', '.');
    if (text !== '' && text !== '-' && !/^-?\d*\.?\d*$/.test(text)) return; // tolak karakter non-angka

    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        if (text === '' || text === '-') return { ...item, bayar: text };

        const val = parseFloat(text);
        if (isNaN(val)) return item;
        const totalNum = toNum(item.total);

        if ((item.idDP || 0) > 0 || (item.idRetur || 0) > 0 || totalNum < 0) {
          // Retur / DP / nota kelebihan bayar bernilai negatif: user cukup ketik angka, dipaksa negatif & dibatasi total
          const cap = Math.abs(totalNum);
          if (Math.abs(val) > cap) return { ...item, bayar: String(-cap) };
          return { ...item, bayar: '-' + text.replace('-', '') };
        }
        // Penjualan: tidak boleh melebihi sisa piutang
        if (val > totalNum) return { ...item, bayar: String(totalNum) };
        return { ...item, bayar: text };
      })
    );
  };

  const handleRemoveItem = (index: number) => {
    Alert.alert('Hapus Baris', 'Apakah Anda yakin ingin menghapus baris pelunasan ini?', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => setItems((prev) => prev.filter((_, i) => i !== index)) },
    ]);
  };

  // ---------------------------------------------------------------------------
  // Calculations
  // ---------------------------------------------------------------------------
  const visibleItems = items.filter((i) => !i.idJurnalDiskon);
  const jurnalItem = items.find((i) => i.idJurnalDiskon);
  const sumTotal = visibleItems.reduce((a, b) => a + toNum(b.total), 0);
  const sumBayar = visibleItems.reduce((a, b) => a + toNum(b.bayar), 0);
  const selisih = sumTotal - sumBayar;
  // Jumlah yang dijurnal: pelunasan lama memakai angka tersimpan, pelunasan baru memakai selisih
  const jumlahJurnal = jurnalItem ? Math.abs(toNum(jurnalItem.bayar)) : Math.abs(selisih);
  const showJurnalToggle = jurnalDiskon || selisih !== 0;
  // Pelunasan lama yang sudah punya jurnal: nominal dikunci (mengikuti perilaku website)
  const bayarLocked = !!jurnalItem;

  const itemLabel = (item: PelunasanItem) =>
    (item.idPenjualan || 0) > 0
      ? `PENJ/${item.idPenjualan}`
      : (item.idRetur || 0) > 0
      ? `RETUR/${item.idRetur}`
      : `DP/${item.idDP}`;

  const getItemBadgeInfo = (item: PelunasanItem) => {
    if ((item.idPenjualan || 0) > 0 && toNum(item.total) < 0) {
      return { label: 'KELEBIHAN BAYAR', code: itemLabel(item), bg: '#FEF3C7', text: '#92400E', border: '#FDE68A' };
    }
    if ((item.idPenjualan || 0) > 0) {
      return { label: 'PENJUALAN', code: itemLabel(item), bg: '#DBEAFE', text: '#1E40AF', border: '#BFDBFE' };
    }
    if ((item.idRetur || 0) > 0) {
      return { label: 'RETUR', code: itemLabel(item), bg: '#FEE2E2', text: '#991B1B', border: '#FECACA' };
    }
    return { label: 'DP JUAL', code: itemLabel(item), bg: '#E0E7FF', text: '#3730A3', border: '#C7D2FE' };
  };

  // ---------------------------------------------------------------------------
  // Save / Delete
  // ---------------------------------------------------------------------------
  const handleSave = async () => {
    if (customer.id <= 0) {
      Alert.alert('Peringatan', 'Pilih customer terlebih dahulu!');
      return;
    }
    if (!kodeBaganAkun || kodeBaganAkun.trim() === '') {
      Alert.alert('Peringatan', 'bagan akun harus diisi!');
      return;
    }
    if (visibleItems.length === 0) {
      Alert.alert('Peringatan', 'Daftar item pelunasan tidak boleh kosong!');
      return;
    }

    const isNew = id === 'BARU';
    for (const item of visibleItems) {
      const bayarNum = parseFloat(item.bayar);
      if (isNaN(bayarNum)) {
        Alert.alert('Peringatan', `bayar tidak valid pada no nota : ${itemLabel(item)}`);
        return;
      }
      if (Math.abs(bayarNum) > Math.abs(toNum(item.total))) {
        Alert.alert('Peringatan', `bayar melebihi sisa piutang pada no nota : ${itemLabel(item)}`);
        return;
      }
      if (isNew && bayarNum === 0) {
        Alert.alert('Peringatan', 'bayar tidak boleh 0 !');
        return;
      }
    }

    // Jurnal otomatis tanpa selisih (dan belum ada jurnal tersimpan) tidak berarti apa-apa -> abaikan
    const useJurnal = jurnalDiskon && (jumlahJurnal !== 0 || !!jurnalItem);
    const jurnalPayload = useJurnal
      ? {
          jumlah: jurnalItem && jurnalItem.bayar ? jurnalItem.bayar : selisih,
          kodeBA: JURNAL_KODE_BA,
        }
      : undefined;

    // Item dikirim persis seperti website: idDP hanya bila > 0, idPenjualan/idRetur 0 bila tidak ada.
    // Pada jurnal otomatis (pelunasan baru) tiap nota dilunasi penuh, selisih masuk ke jurnal.
    const buildItems = (list: PelunasanItem[]) =>
      list.map((item) => ({
        idPenjualan: item.idPenjualan || 0,
        idRetur: item.idRetur || 0,
        ...((item.idDP || 0) > 0 ? { idDP: item.idDP } : {}),
        ...((item.idJurnalDiskon || 0) > 0 ? { idJurnalDiskon: item.idJurnalDiskon } : {}),
        total: item.total,
        bayar: isNew && useJurnal ? item.total : item.bayar,
      }));

    try {
      setIsSaving(true);
      const base = {
        tanggal: tanggal.replace('T', ' '),
        id_customer: customer.id,
        keterangan,
        kodeBA: kodeBaganAkun,
        jurnal: jurnalPayload,
      };

      if (isNew) {
        const res = await ApiService.createPelunasanPiutang({ ...base, items: buildItems(visibleItems) });
        if (res.status) {
          Alert.alert('Sukses', 'sukses menyimpan');
          // Muat ulang dari server agar form sama persis dengan yang tersimpan (penting untuk jurnal otomatis)
          if (res.id) await loadPelunasanById(res.id.toString());
        } else {
          Alert.alert('Gagal', typeof res.reason === 'string' ? res.reason : 'Gagal menyimpan pelunasan');
        }
      } else {
        const res = await ApiService.updatePelunasanPiutang({ ...base, id, items: buildItems(items) });
        if (res.status) {
          Alert.alert('Sukses', 'sukses menyimpan');
          await loadPelunasanById(id);
        } else {
          Alert.alert('Gagal', typeof res.reason === 'string' ? res.reason : 'Gagal memperbarui pelunasan');
        }
      }
    } catch (error) {
      console.error('Error saving pelunasan piutang:', error);
      Alert.alert('Error', 'Terjadi kesalahan saat menyimpan pelunasan.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = () => {
    if (id === 'BARU') return;
    Alert.alert('Hapus Transaksi', `Apakah Anda yakin ingin menghapus Pelunasan #${id}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            setIsSaving(true);
            const res = await ApiService.deletePelunasanPiutang(id);
            if (res.status) {
              handleResetForm();
              Alert.alert('Sukses', 'sukses menghapus');
            } else {
              Alert.alert('Gagal', typeof res.reason === 'string' ? res.reason : 'Gagal menghapus pelunasan');
            }
          } catch (error) {
            console.error('Error deleting pelunasan piutang:', error);
            Alert.alert('Error', 'Terjadi kesalahan saat menghapus pelunasan.');
          } finally {
            setIsSaving(false);
          }
        },
      },
    ]);
  };

  // ---------------------------------------------------------------------------
  // Date & time picker
  // ---------------------------------------------------------------------------
  const openDatePicker = () => {
    setPickerDate(moment(tanggal, 'YYYY-MM-DDTHH:mm:ss').toDate());
    setDatePickerMode('date');
    setShowDatePicker(true);
  };

  const onDateChange = (_event: any, selectedDate?: Date) => {
    setShowDatePicker(false);
    if (!selectedDate) return;

    const current = moment(tanggal, 'YYYY-MM-DDTHH:mm:ss');
    if (datePickerMode === 'date') {
      const next = moment(selectedDate).hour(current.hour()).minute(current.minute()).second(current.second());
      setTanggal(next.format('YYYY-MM-DDTHH:mm:ss'));
      setTimeout(() => {
        setDatePickerMode('time');
        setShowDatePicker(true);
      }, 100);
    } else {
      const next = current.hour(selectedDate.getHours()).minute(selectedDate.getMinutes());
      setTanggal(next.format('YYYY-MM-DDTHH:mm:ss'));
    }
  };

  const requireCustomer = (open: () => void) => {
    if (customer.id <= 0) {
      Alert.alert('Peringatan', 'Pilih customer terlebih dahulu!');
      return;
    }
    open();
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.drawerBtn} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={24} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Pelunasan Penjualan</Text>
        <View style={styles.headerRightBtns}>
          <TouchableOpacity style={styles.headerIconBtn} onPress={() => setShowPelunasanSearch(true)}>
            <Ionicons name="search" size={22} color="#FFF" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerIconBtn} onPress={handleResetForm}>
            <Ionicons name="refresh" size={22} color="#FFF" />
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingCenter}>
          <ActivityIndicator size="large" color="#f59e0b" />
          <Text style={styles.loadingText}>Memuat data pelunasan...</Text>
        </View>
      ) : (
        <ScrollView style={styles.scrollContainer} contentContainerStyle={{ paddingBottom: 190 }}>
          {/* Status & tanggal */}
          <View style={styles.statusCard}>
            <View style={styles.statusHeaderRow}>
              <Text style={styles.sectionTitle}>Status Pelunasan</Text>
              <View style={[styles.idBadge, id === 'BARU' ? styles.idBadgeGreen : styles.idBadgeBlue]}>
                <Text style={[styles.idBadgeText, id === 'BARU' ? styles.idBadgeTextGreen : styles.idBadgeTextBlue]}>
                  {id === 'BARU' ? 'BARU' : `#${id}`}
                </Text>
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Tanggal & Waktu Transaksi</Text>
              <TouchableOpacity style={styles.datePickerBtn} onPress={openDatePicker}>
                <Ionicons name="calendar-outline" size={18} color="#4B5563" />
                <Text style={styles.datePickerText}>
                  {moment(tanggal, 'YYYY-MM-DDTHH:mm:ss').format('DD MMMM YYYY, HH:mm')}
                </Text>
                <Ionicons name="pencil" size={16} color="#6B7280" style={{ marginLeft: 'auto' }} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Customer, bagan akun, keterangan */}
          <View style={styles.formCard}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>
                Customer <Text style={styles.req}>*</Text>
              </Text>
              <TouchableOpacity style={styles.selectorBtn} onPress={() => setShowCustomerSearch(true)}>
                <Ionicons name="person-outline" size={18} color="#3B82F6" />
                <Text style={[styles.selectorText, customer.id > 0 ? styles.selectorTextSelected : null]}>
                  {customer.id > 0 ? `${customer.nama} (#${customer.id})` : 'Pilih Customer...'}
                </Text>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>
                Bagan Akun (Kas / Bank) <Text style={styles.req}>*</Text>
              </Text>
              <TouchableOpacity style={styles.selectorBtn} onPress={() => setShowBaganAkunSearch(true)}>
                <Ionicons name="wallet-outline" size={18} color="#10B981" />
                <Text style={[styles.selectorText, kodeBaganAkun ? styles.selectorTextSelected : null]}>
                  {kodeBaganAkun
                    ? `${kodeBaganAkun} ${namaBaganAkun ? '- ' + namaBaganAkun : ''}`
                    : 'Pilih Bagan Akun...'}
                </Text>
                <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Keterangan / Catatan</Text>
              <TextInput
                style={styles.textArea}
                placeholder="Tambah catatan pelunasan..."
                placeholderTextColor="#9CA3AF"
                multiline={true}
                numberOfLines={3}
                value={keterangan}
                onChangeText={setKeterangan}
              />
            </View>
          </View>

          {/* Tambah item */}
          <View style={styles.itemsHeaderRow}>
            <Text style={styles.sectionTitle}>Rincian Alokasi Pelunasan ({visibleItems.length})</Text>
          </View>

          <View style={styles.addChipsRow}>
            <TouchableOpacity
              style={[styles.chipAddBtn, styles.chipDP]}
              onPress={() => requireCustomer(() => setShowDPSearch(true))}
            >
              <Ionicons name="add-circle" size={18} color="#FFF" />
              <Text style={styles.chipAddText}>+ DP Jual</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chipAddBtn, styles.chipPenjualan]}
              onPress={() => requireCustomer(() => setShowPenjualanSearch(true))}
            >
              <Ionicons name="add-circle" size={18} color="#FFF" />
              <Text style={styles.chipAddText}>+ Penjualan</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chipAddBtn, styles.chipRetur]}
              onPress={() => requireCustomer(() => setShowReturSearch(true))}
            >
              <Ionicons name="add-circle" size={18} color="#FFF" />
              <Text style={styles.chipAddText}>+ Retur</Text>
            </TouchableOpacity>
          </View>

          {/* Daftar item */}
          {visibleItems.length === 0 ? (
            <View style={styles.emptyItemsBox}>
              <Ionicons name="list-outline" size={48} color="#D1D5DB" />
              <Text style={styles.emptyItemsText}>Belum ada nota/retur/DP yang dipilih</Text>
              <Text style={styles.emptyItemsSubtext}>
                Pilih customer, lalu gunakan tombol + Penjualan, + Retur, atau + DP Jual untuk menambahkan item.
              </Text>
            </View>
          ) : (
            items.map((item, idx) => {
              if (item.idJurnalDiskon) return null;
              const badge = getItemBadgeInfo(item);
              const totalVal = toNum(item.total);

              return (
                <View key={`${itemLabel(item)}-${idx}`} style={[styles.itemRowCard, { borderColor: badge.border }]}>
                  <View style={styles.itemRowHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.badgeText, { color: badge.text }]}>{badge.label}</Text>
                      </View>
                      <Text style={styles.itemCodeText}>{badge.code}</Text>
                    </View>
                    {!bayarLocked && (
                      <TouchableOpacity onPress={() => handleRemoveItem(idx)} style={styles.trashBtn}>
                        <Ionicons name="trash-outline" size={20} color="#EF4444" />
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.itemRowBody}>
                    <View style={styles.itemCol}>
                      <Text style={styles.itemColLabel}>Sisa / Nominal Nota</Text>
                      <Text style={[styles.itemColValue, totalVal < 0 ? styles.textRed : styles.textBlue]}>
                        {formatRupiah(totalVal)}
                      </Text>
                    </View>

                    <View style={[styles.itemCol, { flex: 1.2, marginLeft: 12 }]}>
                      <Text style={styles.itemColLabel}>Nominal Dibayar / Dipotong</Text>
                      <TextInput
                        style={[styles.bayarInput, bayarLocked && styles.bayarInputLocked]}
                        keyboardType="numeric"
                        editable={!bayarLocked}
                        value={item.bayar}
                        onChangeText={(txt) => handleBayarChange(idx, txt)}
                      />
                    </View>
                  </View>
                </View>
              );
            })
          )}

          {/* Jurnal otomatis */}
          {showJurnalToggle && (
            <View style={styles.jurnalCard}>
              <TouchableOpacity
                style={styles.jurnalToggleRow}
                disabled={bayarLocked}
                onPress={() => setJurnalDiskon((v) => !v)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={jurnalDiskon ? 'checkbox' : 'square-outline'}
                  size={24}
                  color={bayarLocked ? '#9CA3AF' : '#059669'}
                />
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.jurnalTitle}>Jurnal Otomatis</Text>
                  <Text style={styles.jurnalSub}>
                    Selisih antara sisa piutang dan yang dibayar dicatat otomatis ke akun {JURNAL_KODE_BA} (diskon /
                    biaya), dan semua nota dianggap lunas.
                  </Text>
                </View>
              </TouchableOpacity>
              {jurnalDiskon && (
                <Text style={styles.jurnalAmount}>Dijurnal: {formatRupiah(jumlahJurnal)}</Text>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* Footer */}
      <View style={styles.footerBar}>
        <View style={styles.footerSummaryRow}>
          <Text style={styles.totalBayarLabel}>Total Piutang:</Text>
          <Text style={[styles.totalValueSmall, sumTotal < 0 ? styles.textRed : styles.textBlue]}>
            {formatRupiah(sumTotal)}
          </Text>
        </View>
        <View style={styles.footerSummaryRow}>
          <Text style={styles.totalBayarLabel}>Total Bayar (Kas/Bank):</Text>
          <Text style={[styles.totalBayarValue, sumBayar < 0 ? styles.textRed : styles.textGreen]}>
            {formatRupiah(sumBayar)}
          </Text>
        </View>

        <View style={styles.footerBtnsRow}>
          <TouchableOpacity style={styles.btnSecondary} onPress={handleResetForm} disabled={isSaving}>
            <Ionicons name="document-outline" size={18} color="#4B5563" />
            <Text style={styles.btnSecondaryText}>Baru</Text>
          </TouchableOpacity>

          {id !== 'BARU' && (
            <TouchableOpacity style={styles.btnDanger} onPress={handleDelete} disabled={isSaving}>
              <Ionicons name="trash" size={18} color="#FFF" />
              <Text style={styles.btnDangerText}>Hapus</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.btnPrimary, (isSaving || loading) && styles.btnDisabled]}
            onPress={handleSave}
            disabled={isSaving || loading}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <>
                <Ionicons name="save-outline" size={18} color="#FFF" />
                <Text style={styles.btnPrimaryText}>Simpan</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {showDatePicker && (
        <DateTimePicker value={pickerDate} mode={datePickerMode} is24Hour={true} display="default" onChange={onDateChange} />
      )}

      {/* Modal pemilih */}
      <SearchSupplierModal
        visible={showCustomerSearch}
        title="Cari Customer"
        endpoint="/get/customer"
        entityLabel="customer"
        onClose={() => setShowCustomerSearch(false)}
        onSelect={handleCustomerSelect}
      />

      <SearchBaganAkunModal
        visible={showBaganAkunSearch}
        shows={['111']}
        onClose={() => setShowBaganAkunSearch(false)}
        onSelect={handleBaganAkunSelect}
      />

      <SearchSisaItemModal
        visible={showPenjualanSearch}
        title="Tambah Item Penjualan"
        icon="cart-outline"
        accent="#2563EB"
        accentBg="#EFF6FF"
        accentBorder="#BFDBFE"
        codePrefix="PENJ"
        sisaLabel="Sisa Piutang"
        emptyText="Tidak ada penjualan yang masih punya piutang"
        searchPlaceholder="Cari No Nota, Keterangan..."
        reloadKey={customer.id}
        existingIds={items.map((i) => i.idPenjualan || 0).filter((v) => v > 0)}
        load={loadPenjualanSisa}
        onClose={() => setShowPenjualanSearch(false)}
        onSelect={handleAddPenjualan}
      />

      <SearchSisaItemModal
        visible={showReturSearch}
        title="Tambah Item Retur Penjualan"
        icon="refresh-circle-outline"
        accent="#DC2626"
        accentBg="#FEF2F2"
        accentBorder="#FECACA"
        codePrefix="RETUR"
        sisaLabel="Sisa Retur (Pemotong)"
        emptyText="Tidak ada retur penjualan yang tersedia"
        searchPlaceholder="Cari ID Retur, Keterangan..."
        negative
        reloadKey={customer.id}
        existingIds={items.map((i) => i.idRetur || 0).filter((v) => v > 0)}
        load={loadReturSisa}
        onClose={() => setShowReturSearch(false)}
        onSelect={handleAddRetur}
      />

      <SearchSisaItemModal
        visible={showDPSearch}
        title="Tambah Item DP Jual"
        icon="card-outline"
        accent="#4F46E5"
        accentBg="#EEF2FF"
        accentBorder="#C7D2FE"
        codePrefix="DP"
        sisaLabel="Sisa DP (Pemotong)"
        emptyText="Tidak ada DP jual yang tersedia"
        searchPlaceholder="Cari ID DP, Keterangan..."
        negative
        reloadKey={customer.id}
        existingIds={items.map((i) => i.idDP || 0).filter((v) => v > 0)}
        load={loadDPSisa}
        onClose={() => setShowDPSearch(false)}
        onSelect={handleAddDP}
      />

      <SearchPelunasanModal
        visible={showPelunasanSearch}
        title="Cari Pelunasan Penjualan"
        entityLabel="Customer"
        fetchInterval={fetchPelunasanPenjualan}
        onClose={() => setShowPelunasanSearch(false)}
        onSelect={handleSelectPelunasanEksis}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F3F4F6' },
  header: {
    height: 56,
    backgroundColor: '#f59e0b',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  drawerBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFF' },
  headerRightBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerIconBtn: { padding: 4 },
  loadingCenter: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 10, fontSize: 14, color: '#6B7280' },
  scrollContainer: { flex: 1, padding: 12 },
  statusCard: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  statusHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#1F2937' },
  idBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  idBadgeGreen: { backgroundColor: '#D1FAE5' },
  idBadgeBlue: { backgroundColor: '#DBEAFE' },
  idBadgeText: { fontSize: 12, fontWeight: '700' },
  idBadgeTextGreen: { color: '#065F46' },
  idBadgeTextBlue: { color: '#1E40AF' },
  inputGroup: { marginTop: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  req: { color: '#EF4444' },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  datePickerText: { fontSize: 14, color: '#111827', fontWeight: '500' },
  formCard: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 10,
  },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  selectorText: { flex: 1, fontSize: 14, color: '#9CA3AF' },
  selectorTextSelected: { color: '#111827', fontWeight: '600' },
  textArea: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#111827',
    textAlignVertical: 'top',
    minHeight: 60,
  },
  itemsHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 4 },
  addChipsRow: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  chipAddBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    gap: 4,
    elevation: 1,
  },
  chipDP: { backgroundColor: '#6366F1' },
  chipPenjualan: { backgroundColor: '#2563EB' },
  chipRetur: { backgroundColor: '#DC2626' },
  chipAddText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  emptyItemsBox: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginTop: 4,
  },
  emptyItemsText: { marginTop: 8, fontSize: 14, fontWeight: '600', color: '#4B5563' },
  emptyItemsSubtext: { marginTop: 4, fontSize: 12, color: '#9CA3AF', textAlign: 'center' },
  itemRowCard: {
    backgroundColor: '#FFF',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1.5,
  },
  itemRowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  itemCodeText: { fontSize: 13, fontWeight: '700', color: '#111827' },
  trashBtn: { padding: 4 },
  itemRowBody: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemCol: { flex: 1 },
  itemColLabel: { fontSize: 11, color: '#6B7280', marginBottom: 2 },
  itemColValue: { fontSize: 14, fontWeight: '700' },
  bayarInput: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  bayarInputLocked: { backgroundColor: '#F3F4F6', color: '#6B7280' },
  jurnalCard: {
    backgroundColor: '#ECFDF5',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 12,
    marginTop: 4,
  },
  jurnalToggleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  jurnalTitle: { fontSize: 14, fontWeight: '700', color: '#065F46' },
  jurnalSub: { fontSize: 12, color: '#047857', marginTop: 2 },
  jurnalAmount: { marginTop: 8, fontSize: 14, fontWeight: '700', color: '#065F46' },
  textRed: { color: '#DC2626' },
  textBlue: { color: '#2563EB' },
  textGreen: { color: '#059669' },
  footerBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#FFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingHorizontal: 14,
    paddingVertical: 10,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  footerSummaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  totalBayarLabel: { fontSize: 13, fontWeight: '600', color: '#4B5563' },
  totalValueSmall: { fontSize: 14, fontWeight: '700' },
  totalBayarValue: { fontSize: 17, fontWeight: '800' },
  footerBtnsRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  btnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingVertical: 10,
    gap: 6,
  },
  btnSecondaryText: { fontSize: 14, fontWeight: '600', color: '#4B5563' },
  btnDanger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EF4444',
    borderRadius: 8,
    paddingVertical: 10,
    gap: 6,
  },
  btnDangerText: { fontSize: 14, fontWeight: '600', color: '#FFF' },
  btnPrimary: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f59e0b',
    borderRadius: 8,
    paddingVertical: 10,
    gap: 6,
  },
  btnPrimaryText: { fontSize: 14, fontWeight: '700', color: '#FFF' },
  btnDisabled: { opacity: 0.6 },
});
