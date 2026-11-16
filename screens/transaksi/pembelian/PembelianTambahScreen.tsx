import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Platform,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, DrawerActions } from '@react-navigation/native';
import moment from 'moment';
import { API_BASE_URL } from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { useOrientation } from '../../../hooks/useOrientation';
import { getTokenAuth } from '../../../services/token';
import SearchSupplierModal, { SupplierItem } from '../../../components/pembelian/SearchSupplierModal';
import EkspedisiPickerModal, { EkspedisiItem, fetchEkspedisiList } from '../../../components/EkspedisiPickerModal';
import SearchBaganAkunModal, { BaganAkunItem } from '../../../components/pembelian/SearchBaganAkunModal';
import SearchBarangModal, { BarangItem } from '../../../components/SearchBarangModal';
import TambahBarangModal, { NewBarangData } from '../../../components/pembelian/TambahBarangModal';

interface ItemDetail {
  id: number;
  nama: string;
  merk: string;
  kategori: string;
  satuan: string;
  qty: string;
  hargabeli: string; // Include PPN price
  dpp: string; // Exclude PPN price
  pricelist: string;
  qty_print: string;
  // Harga historis dari master barang saat barang ditambahkan (pembanding, tidak ikut disimpan)
  previous_hargabeli?: string;
  previous_hpp?: string;
}

interface Warehouse {
  id: string;
  name: string;
  type: string;
}

interface PreOrderItem {
  id_masterbarang: number;
  nama: string;
  qty: number;
  harga: number;
  merk: string;
  satuan: string;
}

interface PreOrderData {
  id?: number;
  tanggal_po: string;
  tanggal_perkiraan_sampai: string;
  id_supplier: number;
  supplier_nama?: string;
  notes: string;
  items: PreOrderItem[];
  id_pembelian?: number;
  merged_into_id?: number;
  ekspedisi_ids?: number[];
  dp_list?: Array<{
    source_type: 'dpbeli' | 'valas_dp_pembelian';
    id: number;
    sisa: number;
    nominal?: number;
    keterangan?: string;
  }>;
}

// Kunci pembanding set ekspedisi sebuah PO (urut naik)
const ekspedisiKey = (po: PreOrderData): string => [...(po.ekspedisi_ids || [])].sort((a, b) => a - b).join(',');

// Helper function to format datetime for MySQL
const formatDateTimeForMySQL = (date: Date | string): string => {
  return moment(date).format('YYYY-MM-DD HH:mm:ss');
};

export default function PembelianTambahScreen() {
  // Form state
  const [tanggalInvoice, setTanggalInvoice] = useState('');
  const [idSupplier, setIdSupplier] = useState(0);
  const [supplierName, setSupplierName] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [kodeBaganAkun, setKodeBaganAkun] = useState('');
  const [baganAkunName, setBaganAkunName] = useState('');
  const [bayar, setBayar] = useState('');
  const [biayaTambahan, setBiayaTambahan] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState('');
  const [persentaseBiayaTambahan, setPersentaseBiayaTambahan] = useState(0);

  // PPN state
  const [isPkpActive, setIsPkpActive] = useState(false);
  const [ppnRate, setPpnRate] = useState(11);
  const [ppnMode, setPpnMode] = useState<'include' | 'exclude'>('exclude');

  // Item details
  const [itemDetails, setItemDetails] = useState<ItemDetail[]>([]);
  // Toggle "Lihat Harga Historis" (sama seperti website): harga beli & HPP sebelumnya + persentase naik/turun
  const [showHistoricalPricing, setShowHistoricalPricing] = useState(false);

  // Warehouses
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);

  // Modal states
  const [showSupplier, setShowSupplier] = useState(false);
  const [showBaganAkun, setShowBaganAkun] = useState(false);
  const [showBarang, setShowBarang] = useState(false);
  const [showTambahBarang, setShowTambahBarang] = useState(false);

  // Loading states
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Pre-order related state
  const [selectedPreOrders, setSelectedPreOrders] = useState<PreOrderData[]>([]);
  // Ekspedisi pembelian (boleh banyak); terkunci mengikuti Pre Order bila dibuat dari PO
  const [ekspedisiIds, setEkspedisiIds] = useState<number[]>([]);
  const [ekspedisiList, setEkspedisiList] = useState<EkspedisiItem[]>([]);
  const [showEkspedisiPicker, setShowEkspedisiPicker] = useState(false);
  const [preOrders, setPreOrders] = useState<PreOrderData[]>([]);
  const [showPreOrderSearch, setShowPreOrderSearch] = useState(false);
  const [loadingPreOrders, setLoadingPreOrders] = useState(false);
  const [pendingPreOrdersCount, setPendingPreOrdersCount] = useState(0);

  // DP Beli & Auto-Pelunasan Valas state
  const [pendingDPBeli, setPendingDPBeli] = useState<Array<{
    id: number;
    tanggal: string;
    keterangan: string;
    sisa: number;
    source_type: 'dpbeli' | 'valas_dp_pembelian';
  }>>([]);
  const [loadingDPBeli, setLoadingDPBeli] = useState(false);
  const [selectedDpMap, setSelectedDpMap] = useState<Record<string, string>>({});
  const pendingPoDpPresetRef = useRef<Record<string, string> | null>(null);

  const [valasMaster, setValasMaster] = useState<Array<{ id: number; kode: string; nama: string; simbol?: string }>>([]);
  const [valasStok, setValasStok] = useState<Array<{ id_valas: number; stok: number; hpp_rata_rata: number }>>([]);
  const [useStokValas, setUseStokValas] = useState(false);
  const [idValasPayment, setIdValasPayment] = useState<number>(0);
  const [jumlahValasPayment, setJumlahValasPayment] = useState('');

  // Buka DP yang dituju di menunya. Layar pembelian ini tetap hidup di belakang (isian tidak hilang); di tablet landscape
  // tab Pembelian tetap ada dan tab DP Beli terbuka otomatis. DP Valas dibuka di tab "Pembayaran DP" Konversi Valas.
  const bukaDp = (sourceType: string, id: number) => {
    if (sourceType === 'valas_dp_pembelian') {
      (navigation as any).navigate('KonversiValas', { tab: 'dp', ts: Date.now() });
    } else {
      (navigation as any).navigate('PembelianDPBeli', { id, ts: Date.now() });
    }
  };

  const dpKey = (sourceType: string, id: number): string =>
    `${sourceType === 'valas_dp_pembelian' ? 'valas_dp_pembelian' : 'dpbeli'}:${id}`;

  const navigation = useNavigation();

  // Tablet landscape: kolom Nama Barang di tabel dilebarkan mengikuti sisa lebar layar (HP tetap 140). Nama panjang bisa ditahan
  // (long press) untuk dibaca lengkap.
  const { isTablet, isLandscape, width: lebarLayar } = useOrientation();
  const tabletLandscape = isTablet && isLandscape;
  const hitungLebarNama = (): number => {
    if (!tabletLandscape) return 140;
    // kolom lain: ID 45 + Qty 55 + Harga 105 + Harga(+Biaya) 105 + Sub Total 110 + Qty Print 60 + Aksi 45 (+ 2 kolom historis 110 bila tampil)
    const kolomLain = 45 + 55 + 105 + 105 + 110 + 60 + 45 + (showHistoricalPricing ? 220 : 0);
    const sisa = lebarLayar - 56 - kolomLain; // 56 = padding kartu & halaman
    return Math.max(260, Math.min(520, Math.floor(sisa)));
  };
  // Nama panjang: tahan (long press) untuk membaca lengkap
  const tampilkanNamaLengkap = (item: { id: any; nama: string; merk?: string }) => {
    Alert.alert(item.nama, `ID ${item.id}${item.merk ? `
Merk: ${item.merk}` : ''}`);
  };
  const route = useRoute();

  const dpGuard = useRequestGuard();
  const valasGuard = useRequestGuard();
  const pendingPoGuard = useRequestGuard();

  const fetchValasData = async () => {
    const requestId = valasGuard.begin();
    try {
      const token = await getTokenAuth();
      if (!valasGuard.isCurrent(requestId) || !token) return;
      const [mRes, sRes] = await Promise.all([
        fetch(`${API_BASE_URL}/get/valas_master`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
        fetch(`${API_BASE_URL}/get/valas_stok`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
      ]);
      if (!valasGuard.isCurrent(requestId)) return;
      const mList = mRes?.status && Array.isArray(mRes.data)
        ? mRes.data.map((m: any) => ({ id: Number(m.id), kode: String(m.kode || ''), nama: String(m.nama || ''), simbol: m.simbol }))
        : [];
      const sList = sRes?.status && Array.isArray(sRes.data)
        ? sRes.data.map((st: any) => ({
            id_valas: Number(st.id_valas),
            stok: Number(st.stok) || 0,
            hpp_rata_rata: Number(st.hpp_rata_rata) || 0,
          }))
        : [];
      setValasMaster(mList);
      setValasStok(sList);
      setIdValasPayment(prev => {
        if (prev > 0) return prev;
        const withStok = mList.find((m: any) => {
          const st = sList.find((x: any) => x.id_valas === m.id);
          return st && st.stok > 0;
        });
        return withStok ? withStok.id : (mList[0]?.id || 0);
      });
    } catch (err) {
      if (!valasGuard.isCurrent(requestId)) return;
      console.error('Error fetching valas data:', err);
    }
  };

  useEffect(() => {
    loadInitialData();
    fetchValasData();
    fetchEkspedisiList().then(setEkspedisiList).catch(() => { });
  }, []);

  // Handle po_ids from navigation params (from PreOrder screen)
  useEffect(() => {
    const params = route.params as any;
    if (params?.po_ids) {
      handlePreOrderIds(params.po_ids);
      // Clear param after processing
      navigation.setParams({ po_ids: undefined } as any);
    }
  }, [route.params]);

  // Fetch pending DP Beli & DP Valas (termasuk sisa setelah retur) saat supplier berubah
  useEffect(() => {
    const preset = pendingPoDpPresetRef.current;
    pendingPoDpPresetRef.current = null;
    setSelectedDpMap(preset || {});

    const fetchPendingDPBeli = async () => {
      const requestId = dpGuard.begin();
      setPendingDPBeli([]);
      if (idSupplier === 0) {
        setLoadingDPBeli(false);
        return;
      }
      try {
        setLoadingDPBeli(true);
        const token = await getTokenAuth();
        if (!dpGuard.isCurrent(requestId)) return;
        if (!token) return;

        const dpResponse = await fetch(`${API_BASE_URL}/get/dpbeli/sisa/${idSupplier}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const dpData = await dpResponse.json();
        if (!dpGuard.isCurrent(requestId)) return;

        if (dpData.status && Array.isArray(dpData.data)) {
          const dpPending = dpData.data
            .map((d: any) => ({
              id: Number(d.id),
              tanggal: d.tanggal,
              keterangan: d.keterangan || '',
              sisa: Math.max(0, Math.round((Number(d.dp) - Number(d.terpakai)) * 100) / 100),
              source_type: (d.source_type === 'valas_dp_pembelian' ? 'valas_dp_pembelian' : 'dpbeli') as 'dpbeli' | 'valas_dp_pembelian',
            }))
            .filter((d: any) => d.sisa > 0.005);
          setPendingDPBeli(dpPending);
          setSelectedDpMap(prev => {
            const valid: Record<string, string> = {};
            for (const dp of dpPending) {
              const k = dpKey(dp.source_type, dp.id);
              if (prev[k] !== undefined) {
                const cur = parseFloat(prev[k] || '0') || 0;
                valid[k] = cur > dp.sisa ? dp.sisa.toString() : prev[k];
              }
            }
            return valid;
          });
        }
      } catch (error) {
        if (!dpGuard.isCurrent(requestId)) return;
        console.error('Error fetching pending DP Beli:', error);
      } finally {
        if (dpGuard.isCurrent(requestId)) setLoadingDPBeli(false);
      }
    };

    fetchPendingDPBeli();
  }, [idSupplier]);

  const loadInitialData = async () => {
    try {
      setLoading(true);

      // Load PKP settings
      const token = await getTokenAuth();
      if (!token) return;

      const settingsRes = await fetch(`${API_BASE_URL}/get/settings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const settingsData = await settingsRes.json();

      if (settingsData.status && settingsData.data) {
        const pkpSetting = settingsData.data.find((s: any) => s.key === 'isPkpActive');
        if (pkpSetting) {
          setIsPkpActive(pkpSetting.value === 'true' || pkpSetting.value === true);
        }
      }

      // Load warehouses
      const warehouseRes = await fetch(`${API_BASE_URL}/get/warehouse`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const warehouseData = await warehouseRes.json();

      if (warehouseData.status && warehouseData.data) {
        // Filter out SHOPEE_BOOKING_PENDING warehouses from purchase form
        const filteredWarehouses = warehouseData.data.filter((wh: Warehouse) => wh.type !== 'SHOPEE_BOOKING_PENDING');
        setWarehouses(filteredWarehouses);
      }

      // Set default date to now
      const now = new Date();
      const formattedDate = now.toISOString().slice(0, 16);
      setTanggalInvoice(formattedDate);

    } catch (error) {
      console.error('Load initial data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSupplierSelect = async (supplier: SupplierItem) => {
    const reqId = pendingPoGuard.begin();
    setPendingPreOrdersCount(0);
    setIdSupplier(supplier.id);
    setSupplierName(supplier.nama);

    // Fetch pending pre-orders for this supplier (anti-stale guard)
    try {
      const token = await getTokenAuth();
      if (!pendingPoGuard.isCurrent(reqId) || !token) return;

      const response = await fetch(`${API_BASE_URL}/api/preorder`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (!pendingPoGuard.isCurrent(reqId)) return;

      if (data.status && data.data) {
        const pending = data.data.filter(
          (po: PreOrderData) => !po.id_pembelian && !po.merged_into_id && po.id_supplier === supplier.id
        );
        setPendingPreOrdersCount(pending.length);
      }
    } catch (error) {
      if (!pendingPoGuard.isCurrent(reqId)) return;
      console.error('Error fetching pending pre-orders:', error);
    }
  };

  const handleBaganAkunSelect = (item: BaganAkunItem) => {
    setKodeBaganAkun(item.kode);
    setBaganAkunName(item.nama);
  };

  // Ambil harga beli & HPP terakhir dari master barang untuk pembanding (snapshot saat barang ditambahkan).
  // Hanya mengisi field previous_* pada barang yang cocok dan belum terisi, jadi aman dari respons usang.
  const loadPreviousPrices = async (ids: number[]) => {
    const uniqueIds = Array.from(new Set(ids.filter(id => id > 0)));
    if (uniqueIds.length === 0) return;
    try {
      const token = await getTokenAuth();
      if (!token) return;
      const res = await fetch(
        `${API_BASE_URL}/get/masterbarang/by-ids?ids=${encodeURIComponent(JSON.stringify(uniqueIds))}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const json = await res.json();
      if (!json?.status || !Array.isArray(json.data)) return;
      const prev = new Map<number, { hargabeli: string; hpp: string }>();
      for (const row of json.data) {
        prev.set(Number(row.id), {
          hargabeli: String(row.hargabeli ?? 0),
          hpp: String(row.hpp ?? 0),
        });
      }
      setItemDetails(cur => cur.map(it => {
        const p = prev.get(it.id);
        if (!p || it.previous_hargabeli !== undefined) return it;
        return { ...it, previous_hargabeli: p.hargabeli, previous_hpp: p.hpp };
      }));
    } catch (e) {
      // pembanding hanya informasi tambahan; gagal dimuat tidak boleh mengganggu input pembelian
    }
  };

  const handleBarangSelect = (items: BarangItem[]) => {
    const newItems: ItemDetail[] = items.map(item => {
      const initialPrice = (item.hpp || 0).toString();
      return {
        id: item.id,
        nama: item.nama,
        merk: item.merk || '',
        kategori: item.kategori || '',
        satuan: item.satuan || '',
        qty: '1',
        hargabeli: initialPrice,
        dpp: initialPrice,
        pricelist: initialPrice,
        qty_print: '1',
      };
    });

    const combined = [...itemDetails, ...newItems];
    const res = recalculateItemsWithBiaya(combined, biayaTambahan, isPkpActive, ppnRate, ppnMode);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
    loadPreviousPrices(newItems.map(i => i.id));
  };

  const handleTambahBarangDone = (data: NewBarangData) => {
    const newItem: ItemDetail = {
      id: data.id,
      nama: data.nama,
      merk: data.merk,
      kategori: data.kategori,
      satuan: data.satuan,
      qty: '1',
      hargabeli: '0',
      dpp: '0',
      pricelist: '0',
      qty_print: '1',
      previous_hargabeli: '0',
      previous_hpp: '0',
    };

    const combined = [...itemDetails, newItem];
    const res = recalculateItemsWithBiaya(combined, biayaTambahan, isPkpActive, ppnRate, ppnMode);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
  };

  // Pre-order handling functions
  const handlePreOrderIds = async (poIdsParam: string) => {
    try {
      setLoadingPreOrders(true);

      // Parse comma-separated IDs
      const poIds = poIdsParam.split(',')
        .map(id => parseInt(id.trim()))
        .filter(id => !isNaN(id));

      if (poIds.length === 0) {
        Alert.alert('Error', 'No valid pre-order IDs');
        return;
      }

      // Fetch pre-orders
      const token = await getTokenAuth();
      if (!token) return;

      const response = await fetch(
        `${API_BASE_URL}/get/preorder/by-ids?ids=${poIds.join(',')}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await response.json();

      if (data.status && data.data) {
        const preOrders = data.data;

        // Validate same supplier
        const firstSupplierId = preOrders[0].id_supplier;
        const allSame = preOrders.every((po: PreOrderData) => po.id_supplier === firstSupplierId);

        if (!allSame) {
          Alert.alert('Error', 'Semua pre-order harus memiliki supplier yang sama');
          return;
        }

        // Pre order yang digabung ke satu pembelian harus memakai ekspedisi yang sama
        if (!preOrders.every((po: PreOrderData) => ekspedisiKey(po) === ekspedisiKey(preOrders[0]))) {
          Alert.alert('Error', 'Semua pre-order harus memiliki ekspedisi yang sama');
          return;
        }

        // Validate not converted or merged
        const anyConvertedOrMerged = preOrders.some((po: PreOrderData) => po.id_pembelian || po.merged_into_id);
        if (anyConvertedOrMerged) {
          Alert.alert('Error', 'Beberapa pre-order sudah dikonversi atau di-merge');
          return;
        }

        // Populate form
        populateFromPreOrders(preOrders);
      }
    } catch (error) {
      console.error('Error loading pre-orders:', error);
      Alert.alert('Error', 'Failed to load pre-orders');
    } finally {
      setLoadingPreOrders(false);
    }
  };

  const populateFromPreOrders = (preOrders: PreOrderData[]) => {
    // Set supplier
    const supplierId = preOrders[0].id_supplier;
    const supplierName = preOrders[0].supplier_nama || '';
    setIdSupplier(supplierId);
    setSupplierName(supplierName);

    // Merge items from all pre-orders
    const itemMap = new Map<number, ItemDetail>();

    preOrders.forEach(po => {
      po.items.forEach(item => {
        if (itemMap.has(item.id_masterbarang)) {
          // Combine quantities
          const existing = itemMap.get(item.id_masterbarang)!;
          existing.qty = (parseInt(existing.qty) + item.qty).toString();
        } else {
          // Add new item
          itemMap.set(item.id_masterbarang, {
            id: item.id_masterbarang,
            nama: item.nama,
            merk: item.merk || '',
            kategori: '',
            satuan: item.satuan || 'pcs',
            qty: item.qty.toString(),
            hargabeli: item.harga.toString(),
            dpp: item.harga.toString(),
            pricelist: item.harga.toString(),
            qty_print: item.qty.toString(),
          });
        }
      });
    });

    // Convert map to array
    const mergedItems = Array.from(itemMap.values());
    const res = recalculateItemsWithBiaya(mergedItems, biayaTambahan, isPkpActive, ppnRate, ppnMode);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
    loadPreviousPrices(res.items.map(i => i.id));

    // Auto-preselect DP yang tertaut pada Pre Order
    const poTotal = Math.round(res.items.reduce((acc, it) => acc + ((parseInt(it.qty || '0') || 0) * (parseFloat(it.hargabeli || it.dpp || '0') || 0)), 0) * 100) / 100;
    let remPoDp = poTotal;
    const poDpPreset: Record<string, string> = {};
    for (const po of preOrders) {
      if (!Array.isArray(po.dp_list)) continue;
      for (const dp of po.dp_list) {
        const k = dpKey(dp.source_type, Number(dp.id));
        if (poDpPreset[k] !== undefined) continue;
        const sisaDp = Number(dp.sisa) || 0;
        if (sisaDp <= 0.005) continue;
        const pakai = poTotal > 0 ? Math.min(sisaDp, remPoDp) : sisaDp;
        if (pakai > 0.005) {
          poDpPreset[k] = (Math.round(pakai * 100) / 100).toString();
          remPoDp = Math.max(0, Math.round((remPoDp - pakai) * 100) / 100);
        }
      }
    }
    if (Object.keys(poDpPreset).length > 0) {
      pendingPoDpPresetRef.current = poDpPreset;
      setSelectedDpMap(poDpPreset);
    }

    // Set selected pre-orders
    setSelectedPreOrders(preOrders);
    setEkspedisiIds(preOrders[0]?.ekspedisi_ids || []);

    // Set notes
    const notes = preOrders.map(po => `PO #${po.id}: ${po.notes}`).join('\n');
    setKeterangan(notes);
  };

  const fetchAllPreOrders = async () => {
    try {
      setLoadingPreOrders(true);
      const token = await getTokenAuth();
      if (!token) return;

      const response = await fetch(`${API_BASE_URL}/api/preorder`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();

      if (data.status && data.data) {
        // Filter only pending pre-orders (not converted, not merged)
        const pending = data.data.filter((po: PreOrderData) => !po.id_pembelian && !po.merged_into_id);
        setPreOrders(pending);
      }
    } catch (error) {
      console.error('Error loading pre-orders:', error);
      Alert.alert('Error', 'Failed to load pre-orders');
    } finally {
      setLoadingPreOrders(false);
    }
  };

  const handleOpenPreOrderSearch = async () => {
    if (idSupplier === 0) {
      Alert.alert('Info', 'Silakan pilih supplier terlebih dahulu');
      return;
    }
    await fetchAllPreOrders();
    setShowPreOrderSearch(true);
  };

  const handleTogglePreOrder = (preOrder: PreOrderData) => {
    // Check if already selected
    const isSelected = selectedPreOrders.some(po => po.id === preOrder.id);

    if (isSelected) {
      // Remove from selection
      setSelectedPreOrders(selectedPreOrders.filter(po => po.id !== preOrder.id));
    } else {
      // Validate same supplier
      if (selectedPreOrders.length > 0) {
        const firstSupplierId = selectedPreOrders[0].id_supplier;
        if (preOrder.id_supplier !== firstSupplierId) {
          Alert.alert('Error', 'Semua pre-order harus memiliki supplier yang sama');
          return;
        }
        if (ekspedisiKey(preOrder) !== ekspedisiKey(selectedPreOrders[0])) {
          Alert.alert('Error', 'Semua pre-order harus memiliki ekspedisi yang sama');
          return;
        }
      }
      // Add to selection
      setSelectedPreOrders([...selectedPreOrders, preOrder]);
    }
  };

  const handleConfirmPreOrderSelection = () => {
    if (selectedPreOrders.length === 0) {
      Alert.alert('Info', 'Silakan pilih minimal 1 pre-order');
      return;
    }

    populateFromPreOrders(selectedPreOrders);
    setShowPreOrderSearch(false);
  };

  const handleRemovePreOrder = (index: number) => {
    const newSelected = [...selectedPreOrders];
    newSelected.splice(index, 1);
    setSelectedPreOrders(newSelected);

    // If no more pre-orders, clear items
    if (newSelected.length === 0) {
      setItemDetails([]);
      setKeterangan('');
    } else {
      // Re-populate with remaining pre-orders
      populateFromPreOrders(newSelected);
    }
  };

  const recalculateItemsWithBiaya = (
    items: ItemDetail[],
    biayaStr: string,
    pkpActive: boolean,
    ppn: number,
    mode: 'include' | 'exclude'
  ): { items: ItemDetail[]; persentase: number } => {
    const biayaNum = parseFloat(biayaStr || '0');
    const validBiaya = isNaN(biayaNum) || biayaNum < 0 ? 0 : biayaNum;

    // Total base value = sum(qty * pricelist)
    const totalBaseValue = items.reduce((sum, item) => {
      const qty = parseInt(item.qty || '0') || 0;
      const pl = parseFloat(item.pricelist || item.hargabeli || item.dpp || '0') || 0;
      return sum + (qty * pl);
    }, 0);

    let persentase = totalBaseValue > 0 ? validBiaya / totalBaseValue : 0;
    if (!isFinite(persentase) || isNaN(persentase)) {
      persentase = 0;
    }

    const updated = items.map(item => {
      const pl = parseFloat(item.pricelist || item.hargabeli || item.dpp || '0') || 0;
      if (pkpActive) {
        if (persentase === 0) {
          const dpp = pl;
          const incl = Number((dpp * (1 + ppn / 100)).toFixed(2));
          return {
            ...item,
            pricelist: pl.toString(),
            dpp: dpp.toString(),
            hargabeli: incl.toString(),
          };
        } else {
          const dppWithBiaya = Number((pl * (1 + persentase)).toFixed(2));
          const inclWithBiaya = Number((dppWithBiaya * (1 + ppn / 100)).toFixed(2));
          return {
            ...item,
            pricelist: pl.toString(),
            dpp: dppWithBiaya.toString(),
            hargabeli: inclWithBiaya.toString(),
          };
        }
      } else {
        if (persentase === 0) {
          return {
            ...item,
            pricelist: pl.toString(),
            hargabeli: pl.toString(),
            dpp: pl.toString(),
          };
        } else {
          const finalHb = Number((pl * (1 + persentase)).toFixed(2));
          return {
            ...item,
            pricelist: pl.toString(),
            hargabeli: finalHb.toString(),
            dpp: finalHb.toString(),
          };
        }
      }
    });

    return { items: updated, persentase };
  };

  const handleBiayaTambahanChange = (val: string) => {
    if (val === '' || val === '+' || (!isNaN(parseFloat(val)) && parseFloat(val) >= 0)) {
      setBiayaTambahan(val);
      const res = recalculateItemsWithBiaya(itemDetails, val, isPkpActive, ppnRate, ppnMode);
      setItemDetails(res.items);
      setPersentaseBiayaTambahan(res.persentase);
    }
  };

  const updateItemDetail = (index: number, field: keyof ItemDetail, value: string) => {
    const updated = [...itemDetails];
    if (field === 'qty') {
      updated[index] = { ...updated[index], qty: value };
    } else if (field === 'pricelist' || field === 'hargabeli' || field === 'dpp') {
      updated[index] = {
        ...updated[index],
        pricelist: value,
        hargabeli: value,
        dpp: value,
      };
    } else {
      updated[index] = { ...updated[index], [field]: value };
    }

    const res = recalculateItemsWithBiaya(updated, biayaTambahan, isPkpActive, ppnRate, ppnMode);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
  };

  const deleteItem = (index: number) => {
    Alert.alert(
      'Hapus Item',
      'Apakah Anda yakin ingin menghapus item ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            const updated = itemDetails.filter((_, i) => i !== index);
            const res = recalculateItemsWithBiaya(updated, biayaTambahan, isPkpActive, ppnRate, ppnMode);
            setItemDetails(res.items);
            setPersentaseBiayaTambahan(res.persentase);
          },
        },
      ]
    );
  };

  const calculateBaseTotal = (): number => {
    return itemDetails.reduce((total, item) => {
      const qty = parseInt(item.qty || '0') || 0;
      const pl = parseFloat(item.pricelist || item.dpp || item.hargabeli || '0') || 0;
      return total + (pl * qty);
    }, 0);
  };

  const calculatePpnAmount = (): number => {
    if (!isPkpActive) return 0;
    const baseTotalDpp = itemDetails.reduce((total, item) => {
      const qty = parseInt(item.qty || '0') || 0;
      const dpp = parseFloat(item.dpp || '0') || 0;
      return total + (dpp * qty);
    }, 0);
    return baseTotalDpp * (ppnRate / 100);
  };

  const calculateTotal = (): number => {
    return itemDetails.reduce((total, item) => {
      const qty = parseInt(item.qty || '0') || 0;
      let includePrice: number;

      if (!isPkpActive) {
        includePrice = parseFloat(item.hargabeli || item.dpp || '0') || 0;
      } else {
        if (ppnMode === 'include') {
          includePrice = parseFloat(item.hargabeli || '0') || 0;
        } else {
          const excludePrice = parseFloat(item.dpp || '0') || 0;
          includePrice = excludePrice * (1 + ppnRate / 100);
        }
      }

      return total + (includePrice * qty);
    }, 0);
  };

  const getTotalPakaiDp = (): number => {
    let sum = 0;
    for (const dp of pendingDPBeli) {
      const k = dpKey(dp.source_type, dp.id);
      if (selectedDpMap[k] !== undefined) {
        const raw = parseFloat(selectedDpMap[k] || '0') || 0;
        if (raw > 0) sum += Math.min(raw, dp.sisa);
      }
    }
    return Math.round(sum * 100) / 100;
  };

  const getStokValasPreview = () => {
    if (!useStokValas || !idValasPayment) {
      return { stokAvailable: 0, hpp: 0, rawValas: 0, estTotalIdr: 0, pakaiIdr: 0, excessIdr: 0, kode: '' };
    }
    const m = valasMaster.find(x => x.id === idValasPayment);
    const st = valasStok.find(x => x.id_valas === idValasPayment);
    const stokAvailable = st ? st.stok : 0;
    const hpp = st ? st.hpp_rata_rata : 0;
    const rawValas = Math.max(0, parseFloat(jumlahValasPayment || '0') || 0);
    const estTotalIdr = rawValas > 0 && hpp > 0 ? Math.round(rawValas * hpp * 100) / 100 : 0;
    const remAfterDp = Math.max(0, Math.round((calculateTotal() - getTotalPakaiDp()) * 100) / 100);
    const pakaiIdr = Math.min(estTotalIdr, remAfterDp);
    const excessIdr = Math.max(0, Math.round((estTotalIdr - pakaiIdr) * 100) / 100);
    return {
      stokAvailable,
      hpp,
      rawValas,
      estTotalIdr,
      pakaiIdr,
      excessIdr,
      kode: m ? m.kode : '',
    };
  };

  const applyAutoFillDpMobile = () => {
    const total = Math.round(calculateTotal() * 100) / 100;
    if (total <= 0) {
      Alert.alert('Info', 'Tambahkan barang dan harga beli terlebih dahulu agar nominal potong DP dapat dihitung otomatis.');
      return;
    }
    const bayarKas = parseFloat(bayar || '0') || 0;
    const pakaiValas = getStokValasPreview().pakaiIdr;
    let rem = Math.max(0, Math.round((total - bayarKas - pakaiValas) * 100) / 100);
    const next: Record<string, string> = {};
    for (const dp of pendingDPBeli) {
      if (rem <= 0.005) break;
      const pakai = Math.min(dp.sisa, rem);
      if (pakai > 0) {
        next[dpKey(dp.source_type, dp.id)] = (Math.round(pakai * 100) / 100).toString();
        rem = Math.max(0, Math.round((rem - pakai) * 100) / 100);
      }
    }
    setSelectedDpMap(next);
  };

  const handleSave = async () => {
    // Validations
    if (!tanggalInvoice) {
      Alert.alert('Error', 'Tanggal invoice harus diisi');
      return;
    }

    if (idSupplier === 0) {
      Alert.alert('Error', 'Supplier harus dipilih');
      return;
    }

    const bayarAmount = Math.round((parseFloat(bayar || '0') || 0) * 100) / 100;
    if (bayarAmount > 0 && !kodeBaganAkun) {
      Alert.alert('Error', 'Bagan akun harus dipilih jika ada pembayaran kas/bank');
      return;
    }

    if (itemDetails.length === 0) {
      Alert.alert('Error', 'Minimal harus ada 1 item barang');
      return;
    }

    // Validate prices based on PKP mode
    for (const item of itemDetails) {
      if (isPkpActive) {
        if (ppnMode === 'include' && !item.hargabeli) {
          Alert.alert('Error', `Harga beli (Include PPN) untuk ${item.nama} harus diisi`);
          return;
        }
        if (ppnMode === 'exclude' && !item.dpp) {
          Alert.alert('Error', `Harga beli (Exclude PPN) untuk ${item.nama} harus diisi`);
          return;
        }
      } else {
        if (!item.hargabeli && !item.dpp) {
          Alert.alert('Error', `Harga beli untuk ${item.nama} harus diisi`);
          return;
        }
      }
    }

    const dpItemsPayload = pendingDPBeli
      .map(dp => {
        const k = dpKey(dp.source_type, dp.id);
        if (selectedDpMap[k] === undefined) return null;
        const pakai = Math.round((parseFloat(selectedDpMap[k] || '0') || 0) * 100) / 100;
        if (!(pakai > 0)) return null;
        return { id: dp.id, source_type: dp.source_type, pakai };
      })
      .filter((x): x is { id: number; source_type: 'dpbeli' | 'valas_dp_pembelian'; pakai: number } => x !== null);

    const vpSave = getStokValasPreview();
    if (useStokValas && vpSave.rawValas > 0) {
      if (!idValasPayment) {
        Alert.alert('Error', 'Pilih mata uang Stok Valas terlebih dahulu');
        return;
      }
      if (vpSave.rawValas > vpSave.stokAvailable + 1e-6) {
        Alert.alert('Error', `Jumlah ${vpSave.kode} melebihi stok valas tersedia (${vpSave.stokAvailable})`);
        return;
      }
      if (!(vpSave.hpp > 0)) {
        Alert.alert('Error', `HPP ${vpSave.kode} belum tersedia. Pastikan sudah ada pembelian valas.`);
        return;
      }
    }
    const valasPaymentsPayload = useStokValas && idValasPayment && vpSave.rawValas > 0
      ? [{ id_valas: idValasPayment, jumlah_valas: vpSave.rawValas, keterangan: keterangan || undefined }]
      : [];

    const total = Math.round(calculateTotal() * 100) / 100;
    const totalPakaiDpNow = getTotalPakaiDp();
    const sisa = Math.round((total - totalPakaiDpNow - vpSave.pakaiIdr - bayarAmount) * 100) / 100;
    if (sisa < -0.01) {
      Alert.alert('Error', 'Total pembayaran (DP + Valas + Kas/Bank) tidak boleh melebihi total pembelian');
      return;
    }

    const hasAutoPelunasan = dpItemsPayload.length > 0 || valasPaymentsPayload.length > 0;

    try {
      setSaving(true);
      const token = await getTokenAuth();

      if (!token) {
        Alert.alert('Error', 'Session expired. Please login again.');
        return;
      }

      const detailpembelian = itemDetails.map(item => {
        const finalPrice = parseFloat(item.hargabeli || item.dpp || '0');
        const dppVal = isPkpActive ? parseFloat(item.dpp || '0') : finalPrice;
        return {
          id_barang: item.id,
          qty: parseInt(item.qty || '0'),
          harga_beli: finalPrice,
          dpp: dppVal,
          kodeBA: '51.1',
          price_list: item.pricelist ? parseFloat(item.pricelist) : finalPrice,
          qty_print: parseInt(item.qty_print || '0'),
        };
      });

      const payload = {
        data: {
          pembelian: {
            tanggal: formatDateTimeForMySQL(new Date()),
            tanggal_invoice: formatDateTimeForMySQL(tanggalInvoice),
            id_supplier: idSupplier,
            keterangan,
            bayar: bayarAmount,
            bayarkontan: bayarAmount,
            kodeBAbayar: kodeBaganAkun || null,
            hutangkontan: hasAutoPelunasan ? total : Math.max(0, Math.round((total - bayarAmount) * 100) / 100),
            kodeBAhutang: (hasAutoPelunasan || Math.abs(total - bayarAmount) >= 0.01) ? '21.1' : null,
            usePpn: isPkpActive,
            ppn: ppnRate,
            biaya_tambahan: parseFloat(biayaTambahan || '0'),
            total,
            warehouse_id: selectedWarehouse ? Number(selectedWarehouse) : null,
          },
          detailpembelian,
          // Include pre-order IDs for conversion
          preOrderIds: selectedPreOrders.map(po => po.id).filter(id => id !== undefined),
          ekspedisiIds,
          ...(hasAutoPelunasan ? {
            autoPelunasan: {
              dp_items: dpItemsPayload,
              valas_payments: valasPaymentsPayload,
            },
          } : {}),
        },
      };

      const res = await fetch(`${API_BASE_URL}/pembelian`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (data.status) {
        fetchValasData();
        Alert.alert('Sukses', hasAutoPelunasan ? 'Pembelian berhasil disimpan & dilunasi otomatis' : 'Pembelian berhasil disimpan', [
          {
            text: 'OK',
            onPress: () => {
              // Reset form
              setTanggalInvoice('');
              setIdSupplier(0);
              setSupplierName('');
              setKeterangan('');
              setKodeBaganAkun('');
              setBaganAkunName('');
              setBayar('');
              setBiayaTambahan('');
              setItemDetails([]);
              setSelectedDpMap({});
              setUseStokValas(false);
              setJumlahValasPayment('');

              // Reset pre-order state
              setSelectedPreOrders([]);
              setEkspedisiIds([]);
              setPendingPreOrdersCount(0);

              // Reset date to now
              const now = new Date();
              setTanggalInvoice(now.toISOString().slice(0, 16));
            },
          },
        ]);
      } else {
        Alert.alert('Error', data.reason || 'Gagal menyimpan pembelian');
      }
    } catch (error) {
      console.error('Save pembelian error:', error);
      Alert.alert('Error', 'Terjadi kesalahan saat menyimpan pembelian');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f59e0b" />
        <Text style={styles.loadingText}>Memuat...</Text>
      </View>
    );
  }

  const baseTotal = calculateBaseTotal();
  const ppnAmount = calculatePpnAmount();
  const grandTotal = calculateTotal();

  return (
    <SafeAreaView style={styles.container}>
      {/* Header with Hamburger Menu */}
      <View style={styles.topHeader}>
        <TouchableOpacity
          style={styles.hamburgerButton}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Tambah Pembelian</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerSubtitle}>Buat transaksi pembelian baru</Text>
        </View>

        {/* Form Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Informasi Pembelian</Text>

          {/* Tanggal Invoice */}
          <View style={styles.formGroup}>
            <Text style={styles.label}>
              Tanggal Invoice <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              style={styles.input}
              value={tanggalInvoice}
              onChangeText={setTanggalInvoice}
              placeholder="YYYY-MM-DDTHH:mm"
              editable={!saving}
            />
          </View>

          {/* Supplier */}
          <View style={styles.formGroup}>
            <Text style={styles.label}>
              Supplier <Text style={styles.required}>*</Text>
            </Text>
            <TouchableOpacity
              style={styles.selectButton}
              onPress={() => setShowSupplier(true)}
              disabled={saving}
            >
              <View style={{ flex: 1 }}>
                {idSupplier === 0 ? (
                  <Text style={styles.selectPlaceholder}>Pilih Supplier</Text>
                ) : (
                  <>
                    <Text style={styles.selectValue}>{supplierName}</Text>
                    <Text style={styles.selectSubtext}>ID: {idSupplier}</Text>
                  </>
                )}
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>
            </View>

            {/* Pending DP Beli Info */}
            {idSupplier > 0 && loadingDPBeli && (
              <View style={styles.dpInfoAlert}>
                <ActivityIndicator size="small" color="#10b981" />
                <Text style={{ fontSize: 14, color: '#065f46', marginLeft: 8 }}>
                  Memuat DP Beli...
                </Text>
              </View>
            )}
            {idSupplier > 0 && !loadingDPBeli && pendingDPBeli.length > 0 && (
              <View style={styles.dpInfoAlert}>
                <Ionicons name="cash-outline" size={20} color="#10b981" />
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#065f46', flex: 1 }}>
                      Sisa DP tersedia ({pendingDPBeli.length}) — bisa langsung potong otomatis
                    </Text>
                    <TouchableOpacity
                      onPress={applyAutoFillDpMobile}
                      style={{ backgroundColor: '#059669', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, marginLeft: 6 }}
                      disabled={saving}
                    >
                      <Text style={{ fontSize: 11, color: '#fff', fontWeight: '700' }}>Pakai DP</Text>
                    </TouchableOpacity>
                  </View>
                  {pendingDPBeli.map((dpItem) => {
                    const label = dpItem.source_type === 'valas_dp_pembelian' ? 'DP Valas' : 'DP Beli';
                    return (
                      <TouchableOpacity key={`${dpItem.source_type}-${dpItem.id}`} onPress={() => bukaDp(dpItem.source_type, dpItem.id)} activeOpacity={0.6}>
                        <Text style={{ fontSize: 12, color: '#064e3b', marginTop: 2 }}>
                          • <Text style={{ color: '#1d4ed8', textDecorationLine: 'underline', fontWeight: '700' }}>{label} #{dpItem.id}</Text> ({String(dpItem.tanggal).substring(0, 10)}): Rp {dpItem.sisa.toLocaleString('id-ID')} {dpItem.keterangan ? `(${dpItem.keterangan})` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Pending Pre-Orders Notification */}
            {idSupplier > 0 && pendingPreOrdersCount > 0 && (
            <View style={styles.infoAlert}>
              <Ionicons name="information-circle" size={20} color="#3b82f6" />
              <Text style={styles.infoText}>
                Ada {pendingPreOrdersCount} pre-order menunggu untuk supplier ini.
              </Text>
              <TouchableOpacity onPress={handleOpenPreOrderSearch}>
                <Text style={styles.infoLink}>Lihat</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Pre-Order Selection */}
          {idSupplier > 0 && (
            <View style={styles.formGroup}>
              <Text style={styles.label}>Nomor PO (Optional)</Text>
              <TouchableOpacity
                style={styles.selectButton}
                onPress={handleOpenPreOrderSearch}
                disabled={saving}
              >
                <View style={{ flex: 1 }}>
                  <Text style={selectedPreOrders.length > 0 ? styles.selectValue : styles.selectPlaceholder}>
                    {selectedPreOrders.length > 0
                      ? selectedPreOrders.map(po => `#${po.id}`).join(', ')
                      : 'Pilih Pre-Order'}
                  </Text>
                </View>
                <Ionicons name="search" size={20} color="#9CA3AF" />
              </TouchableOpacity>

              {/* Selected PO Chips */}
              {selectedPreOrders.length > 0 && (
                <View style={styles.chipContainer}>
                  {selectedPreOrders.map((po, idx) => (
                    <View key={idx} style={styles.chip}>
                      <Text style={styles.chipText}>PO #{po.id}</Text>
                      <TouchableOpacity onPress={() => handleRemovePreOrder(idx)}>
                        <Ionicons name="close-circle" size={18} color="#6B7280" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* Ekspedisi (boleh lebih dari satu; terkunci bila dibuat dari Pre Order) */}
          <View style={styles.formGroup}>
            <Text style={styles.label}>Ekspedisi (Optional)</Text>
            <TouchableOpacity
              style={[styles.selectButton, selectedPreOrders.length > 0 ? { opacity: 0.6 } : null]}
              onPress={() => setShowEkspedisiPicker(true)}
              disabled={saving || selectedPreOrders.length > 0}
            >
              <View style={{ flex: 1 }}>
                <Text style={ekspedisiIds.length > 0 ? styles.selectValue : styles.selectPlaceholder}>
                  {ekspedisiIds.length > 0
                    ? ekspedisiIds.map(id => ekspedisiList.find(e => e.id === id)?.nama || `Ekspedisi #${id}`).join(', ')
                    : 'Pilih Ekspedisi (boleh lebih dari satu)'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </TouchableOpacity>
            {selectedPreOrders.length > 0 && (
              <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>
                Terkunci mengikuti ekspedisi Pre Order
              </Text>
            )}
          </View>

          {/* Keterangan */}
          <View style={styles.formGroup}>
            <Text style={styles.label}>Keterangan</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={keterangan}
              onChangeText={setKeterangan}
              placeholder="Masukkan keterangan"
              multiline
              numberOfLines={3}
              editable={!saving}
            />
          </View>

          {/* Warehouse */}
          {warehouses.length > 0 && (
            <View style={styles.formGroup}>
              <Text style={styles.label}>Warehouse</Text>
              <View style={styles.pickerContainer}>
                <TouchableOpacity
                  style={[
                    styles.radioOption,
                    selectedWarehouse === '' && styles.radioOptionSelected,
                  ]}
                  onPress={() => setSelectedWarehouse('')}
                  disabled={saving}
                >
                  <View style={styles.radioCircle}>
                    {selectedWarehouse === '' && <View style={styles.radioCircleInner} />}
                  </View>
                  <Text style={styles.radioLabel}>Tidak Pilih (Master Barang)</Text>
                </TouchableOpacity>
                {warehouses.map((wh) => (
                  <TouchableOpacity
                    key={wh.id}
                    style={[
                      styles.radioOption,
                      selectedWarehouse === wh.id && styles.radioOptionSelected,
                    ]}
                    onPress={() => setSelectedWarehouse(wh.id)}
                    disabled={saving}
                  >
                    <View style={styles.radioCircle}>
                      {selectedWarehouse === wh.id && <View style={styles.radioCircleInner} />}
                    </View>
                    <Text style={styles.radioLabel}>{wh.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Potong DP Beli / DP Valas (Otomatis Lunas 1 Langkah) */}
          {idSupplier > 0 && pendingDPBeli.length > 0 && (
            <View style={[styles.formGroup, { backgroundColor: '#f0fdf4', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#bbf7d0' }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={[styles.label, { marginBottom: 0, color: '#065f46' }]}>
                  Potong DP Beli / DP Valas
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity
                    onPress={applyAutoFillDpMobile}
                    style={{ backgroundColor: '#059669', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 }}
                    disabled={saving}
                  >
                    <Text style={{ fontSize: 11, color: '#fff', fontWeight: '700' }}>Pakai Otomatis</Text>
                  </TouchableOpacity>
                  {Object.keys(selectedDpMap).length > 0 && (
                    <TouchableOpacity
                      onPress={() => setSelectedDpMap({})}
                      style={{ backgroundColor: '#e5e7eb', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 }}
                      disabled={saving}
                    >
                      <Text style={{ fontSize: 11, color: '#374151', fontWeight: '600' }}>Reset</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              {pendingDPBeli.map((dp) => {
                const k = dpKey(dp.source_type, dp.id);
                const checked = selectedDpMap[k] !== undefined;
                const isValas = dp.source_type === 'valas_dp_pembelian';
                return (
                  <View key={k} style={{ marginBottom: 8, padding: 8, backgroundColor: '#fff', borderRadius: 6, borderWidth: 1, borderColor: checked ? '#34d399' : '#e5e7eb' }}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center' }}
                      disabled={saving}
                      onPress={() => {
                        setSelectedDpMap(prev => {
                          const next = { ...prev };
                          if (next[k] !== undefined) {
                            delete next[k];
                          } else {
                            const otherUsed = Object.entries(next).reduce((acc, [ek, ev]) => ek === k ? acc : acc + (parseFloat(ev || '0') || 0), 0);
                            const bayarKas = parseFloat(bayar || '0') || 0;
                            const rem = grandTotal > 0
                              ? Math.max(0, Math.round((grandTotal - otherUsed - bayarKas - getStokValasPreview().pakaiIdr) * 100) / 100)
                              : dp.sisa;
                            const pakai = Math.min(dp.sisa, rem > 0 ? rem : dp.sisa);
                            next[k] = (Math.round(pakai * 100) / 100).toString();
                          }
                          return next;
                        });
                      }}
                    >
                      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={checked ? '#059669' : '#9CA3AF'} />
                      <View style={{ flex: 1, marginLeft: 8 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: '#111827' }}>
                          {isValas ? `DP Valas #${dp.id}` : `DP Beli #${dp.id}`} · Sisa Rp {dp.sisa.toLocaleString('id-ID')}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#6B7280' }}>
                          {String(dp.tanggal).substring(0, 10)}{dp.keterangan ? ` · ${dp.keterangan}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => bukaDp(dp.source_type, dp.id)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        style={{ padding: 4 }}
                      >
                        <Ionicons name="open-outline" size={20} color="#1d4ed8" />
                      </TouchableOpacity>
                    </TouchableOpacity>
                    {checked && (
                      <View style={{ marginTop: 6 }}>
                        <Text style={{ fontSize: 11, color: '#374151', marginBottom: 2 }}>Nominal Dipakai (Rp):</Text>
                        <TextInput
                          style={[styles.input, { paddingVertical: 6 }]}
                          value={selectedDpMap[k] || ''}
                          onChangeText={(val) => {
                            const num = parseFloat(val || '0') || 0;
                            const clamped = num > dp.sisa ? dp.sisa.toString() : val;
                            setSelectedDpMap(prev => ({ ...prev, [k]: clamped }));
                          }}
                          keyboardType="numeric"
                          editable={!saving}
                        />
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {/* Bayar Langsung dari Stok Valas */}
          {idSupplier > 0 && valasMaster.length > 0 && (() => {
            const vp = getStokValasPreview();
            return (
              <View style={[styles.formGroup, { backgroundColor: '#eff6ff', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#bfdbfe' }]}>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center' }}
                  onPress={() => {
                    const next = !useStokValas;
                    setUseStokValas(next);
                    if (!next) setJumlahValasPayment('');
                  }}
                  disabled={saving}
                >
                  <Ionicons name={useStokValas ? 'checkbox' : 'square-outline'} size={20} color={useStokValas ? '#2563eb' : '#9CA3AF'} />
                  <Text style={[styles.label, { marginBottom: 0, marginLeft: 8, color: '#1e40af' }]}>
                    Bayar Langsung dari Stok Valas (CNY / USD)
                  </Text>
                </TouchableOpacity>

                {useStokValas && (
                  <View style={{ marginTop: 10 }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                      {valasMaster.map((m) => {
                        const st = valasStok.find(x => x.id_valas === m.id);
                        const selected = idValasPayment === m.id;
                        return (
                          <TouchableOpacity
                            key={m.id}
                            onPress={() => setIdValasPayment(m.id)}
                            disabled={saving}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 6,
                              backgroundColor: selected ? '#2563eb' : '#fff',
                              borderWidth: 1,
                              borderColor: selected ? '#2563eb' : '#cbd5e1',
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: '700', color: selected ? '#fff' : '#1e293b' }}>
                              {m.kode} (Stok: {(st ? st.stok : 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })})
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <Text style={{ fontSize: 12, color: '#1e3a8a', fontWeight: '600' }}>
                        Jumlah {vp.kode || 'Valas'} (HPP Rp {(vp.hpp || 0).toLocaleString('id-ID')})
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          if (!(vp.hpp > 0 && vp.stokAvailable > 0)) return;
                          const remIdr = Math.max(0, Math.round((grandTotal - getTotalPakaiDp() - (parseFloat(bayar || '0') || 0)) * 100) / 100);
                          if (remIdr <= 0) return;
                          const needed = Math.min(vp.stokAvailable, Math.round((remIdr / vp.hpp) * 10000) / 10000);
                          setJumlahValasPayment(needed.toString());
                        }}
                        style={{ backgroundColor: '#dbeafe', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 }}
                        disabled={saving || !(vp.hpp > 0 && vp.stokAvailable > 0)}
                      >
                        <Text style={{ fontSize: 11, color: '#1d4ed8', fontWeight: '700' }}>= Sesuai Sisa</Text>
                      </TouchableOpacity>
                    </View>
                    <TextInput
                      style={[styles.input, { backgroundColor: '#fff' }]}
                      value={jumlahValasPayment}
                      onChangeText={setJumlahValasPayment}
                      placeholder="0"
                      keyboardType="numeric"
                      editable={!saving}
                    />
                    {vp.estTotalIdr > 0 && (
                      <Text style={{ fontSize: 12, color: '#1e40af', marginTop: 4 }}>
                        ≈ Rp {vp.estTotalIdr.toLocaleString('id-ID')} (dipakai melunasi: Rp {vp.pakaiIdr.toLocaleString('id-ID')}
                        {vp.excessIdr > 0.01 ? `, sisa DP Valas: Rp ${vp.excessIdr.toLocaleString('id-ID')}` : ''})
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })()}

          {/* Bayar Kas / Bank */}
          <View style={styles.formGroup}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={styles.label}>
                {(getTotalPakaiDp() > 0 || getStokValasPreview().pakaiIdr > 0) ? 'Bayar Kas/Bank (Tambahan)' : 'Bayar (Kontan)'}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  const remKas = Math.max(0, Math.round((grandTotal - getTotalPakaiDp() - getStokValasPreview().pakaiIdr) * 100) / 100);
                  setBayar(remKas.toString());
                }}
                style={{ backgroundColor: '#e0f2fe', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 }}
                disabled={saving}
              >
                <Text style={{ fontSize: 12, color: '#0284c7', fontWeight: '700' }}>= Bayar Sisa Lunas</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              value={bayar}
              onChangeText={setBayar}
              placeholder="0"
              keyboardType="numeric"
              editable={!saving}
            />
          </View>

          {/* Bagan Akun */}
          {parseFloat(bayar || '0') > 0 && (
            <View style={styles.formGroup}>
              <Text style={styles.label}>
                Bagan Akun <Text style={styles.required}>*</Text>
              </Text>
              <TouchableOpacity
                style={styles.selectButton}
                onPress={() => setShowBaganAkun(true)}
                disabled={saving}
              >
                <View style={{ flex: 1 }}>
                  {!kodeBaganAkun ? (
                    <Text style={styles.selectPlaceholder}>Pilih Bagan Akun</Text>
                  ) : (
                    <>
                      <Text style={styles.selectValue}>{baganAkunName}</Text>
                      <Text style={styles.selectSubtext}>Kode: {kodeBaganAkun}</Text>
                    </>
                  )}
                </View>
                <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
              </TouchableOpacity>
            </View>
          )}
          {/* Biaya Tambahan */}
          <View style={styles.formGroup}>
            <Text style={styles.label}>Biaya Tambahan</Text>
            <TextInput
              style={styles.input}
              value={biayaTambahan}
              onChangeText={handleBiayaTambahanChange}
              placeholder="0"
              keyboardType="numeric"
              editable={!saving}
            />
            {parseFloat(biayaTambahan || '0') > 0 && (
              <Text style={{ fontSize: 13, color: '#d97706', fontWeight: 'bold', marginTop: 4 }}>
                +{(persentaseBiayaTambahan * 100).toFixed(2)}% dibebankan ke harga beli
              </Text>
            )}
          </View>
        </View>

        {/* PPN Section */}
        {isPkpActive && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pengaturan PPN</Text>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Tarif PPN (%)</Text>
              <TextInput
                style={styles.input}
                value={ppnRate.toString()}
                onChangeText={(val) => setPpnRate(parseFloat(val) || 0)}
                placeholder="11"
                keyboardType="numeric"
                editable={!saving}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Mode Perhitungan</Text>
              <View style={styles.ppnModeContainer}>
                <TouchableOpacity
                  style={[
                    styles.ppnModeButton,
                    ppnMode === 'exclude' && styles.ppnModeButtonActive,
                  ]}
                  onPress={() => setPpnMode('exclude')}
                  disabled={saving}
                >
                  <Text
                    style={[
                      styles.ppnModeText,
                      ppnMode === 'exclude' && styles.ppnModeTextActive,
                    ]}
                  >
                    Exclude PPN
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.ppnModeButton,
                    ppnMode === 'include' && styles.ppnModeButtonActive,
                  ]}
                  onPress={() => setPpnMode('include')}
                  disabled={saving}
                >
                  <Text
                    style={[
                      styles.ppnModeText,
                      ppnMode === 'include' && styles.ppnModeTextActive,
                    ]}
                  >
                    Include PPN
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.helperText}>
                {ppnMode === 'exclude'
                  ? 'Harga yang diinput adalah harga TANPA PPN. PPN akan ditambahkan otomatis.'
                  : 'Harga yang diinput adalah harga SUDAH TERMASUK PPN.'}
              </Text>
            </View>
          </View>
        )}

        {/* Item Details Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Detail Barang</Text>
            <View style={styles.actionButtons}>
              <TouchableOpacity
                style={styles.addButton}
                onPress={() => setShowBarang(true)}
                disabled={saving}
              >
                <Ionicons name="search" size={16} color="white" />
                <Text style={styles.addButtonText}>Cari Barang</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.addButton, styles.addButtonSecondary]}
                onPress={() => setShowTambahBarang(true)}
                disabled={saving}
              >
                <Ionicons name="add" size={16} color="#f59e0b" />
                <Text style={styles.addButtonTextSecondary}>Barang Baru</Text>
              </TouchableOpacity>
            </View>
          </View>

          {itemDetails.length > 0 && (
            <View style={styles.historicalToggleRow}>
              <Ionicons name={showHistoricalPricing ? 'eye' : 'eye-off'} size={16} color="#6B7280" />
              <Text style={styles.historicalToggleLabel}>Lihat Harga Historis</Text>
              <Switch
                value={showHistoricalPricing}
                onValueChange={setShowHistoricalPricing}
                trackColor={{ false: '#D1D5DB', true: '#FCD34D' }}
                thumbColor={showHistoricalPricing ? '#f59e0b' : '#f4f3f4'}
              />
            </View>
          )}

          {itemDetails.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="cube-outline" size={48} color="#D1D5DB" />
              <Text style={styles.emptyText}>Belum ada barang</Text>
              <Text style={styles.emptySubtext}>Tambahkan barang untuk melanjutkan</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={true}>
              <View style={styles.table}>
                {/* Table Header */}
                <View style={styles.tableHeader}>
                  <Text style={[styles.tableHeaderCell, { width: 45 }]}>ID</Text>
                  <Text style={[styles.tableHeaderCell, { width: hitungLebarNama() }]}>Nama Barang</Text>
                  <Text style={[styles.tableHeaderCell, { width: 55 }]}>Qty</Text>
                  <Text style={[styles.tableHeaderCell, { width: 105 }]}>
                    {isPkpActive ? (ppnMode === 'exclude' ? 'Harga Exc PPN' : 'Harga Inc PPN') : 'Harga Beli'}
                  </Text>
                  <Text style={[styles.tableHeaderCell, { width: 105 }]}>Harga (+Biaya)</Text>
                  {showHistoricalPricing && (
                    <>
                      <Text style={[styles.tableHeaderCell, styles.historicalHeaderCell, { width: 110 }]}>Harga Beli Sebelumnya</Text>
                      <Text style={[styles.tableHeaderCell, styles.historicalHeaderCell, { width: 110 }]}>HPP Sebelumnya</Text>
                    </>
                  )}
                  <Text style={[styles.tableHeaderCell, { width: 110 }]}>Sub Total</Text>
                  <Text style={[styles.tableHeaderCell, { width: 60 }]}>Qty Print</Text>
                  <Text style={[styles.tableHeaderCell, { width: 45 }]}>Aksi</Text>
                </View>

                {/* Table Rows */}
                {itemDetails.map((item, index) => {
                  const qty = parseInt(item.qty || '0') || 0;
                  const finalPrice = parseFloat(item.hargabeli || item.dpp || '0') || 0;
                  const subtotal = qty * finalPrice;
                  const currentInput = parseFloat(item.pricelist || item.dpp || item.hargabeli || '0') || 0;
                  const previousPrice = parseFloat(item.previous_hargabeli || '0') || 0;
                  const percentChange = previousPrice > 0 && currentInput > 0
                    ? ((currentInput - previousPrice) / previousPrice) * 100
                    : 0;
                  const showChange = showHistoricalPricing && Math.abs(percentChange) >= 0.1;
                  const isIncrease = percentChange > 0;

                  return (
                    <View key={index} style={styles.tableRow}>
                      <Text style={[styles.tableCell, { width: 45 }]}>{item.id}</Text>
                      <TouchableOpacity
                        style={[styles.tableCell, { width: hitungLebarNama() }]}
                        activeOpacity={0.6}
                        delayLongPress={350}
                        onLongPress={() => tampilkanNamaLengkap(item)}
                      >
                        <Text style={[styles.itemName, tabletLandscape && { fontSize: 14 }]} numberOfLines={tabletLandscape ? 3 : 2}>
                          {item.nama}
                        </Text>
                        {item.merk && (
                          <Text style={styles.itemMeta}>{item.merk}</Text>
                        )}
                      </TouchableOpacity>
                      <View style={[styles.tableCell, { width: 55 }]}>
                        <TextInput
                          style={styles.tableCellInput}
                          value={item.qty}
                          onChangeText={(val) => updateItemDetail(index, 'qty', val)}
                          keyboardType="numeric"
                          editable={!saving}
                        />
                      </View>
                      <View style={[styles.tableCell, { width: 105 }]}>
                        <TextInput
                          style={styles.tableCellInput}
                          value={item.pricelist}
                          onChangeText={(val) => updateItemDetail(index, 'pricelist', val)}
                          keyboardType="numeric"
                          editable={!saving}
                          placeholder="0"
                        />
                        {showChange && (
                          <View style={[styles.changeChip, { backgroundColor: isIncrease ? 'rgba(211, 47, 47, 0.08)' : 'rgba(46, 125, 50, 0.08)' }]}>
                            <Ionicons
                              name={isIncrease ? 'trending-up' : 'trending-down'}
                              size={12}
                              color={isIncrease ? '#d32f2f' : '#2e7d32'}
                            />
                            <Text style={[styles.changeChipText, { color: isIncrease ? '#d32f2f' : '#2e7d32' }]}>
                              {isIncrease ? '+' : ''}{percentChange.toFixed(1)}%
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.tableCell, { width: 105, fontWeight: 'bold', color: '#059669' }]}>
                        {finalPrice.toLocaleString('id-ID')}
                      </Text>
                      {showHistoricalPricing && (
                        <>
                          <Text style={[styles.tableCell, styles.historicalCell, { width: 110 }]}>
                            {(parseFloat(item.previous_hargabeli || '0') || 0).toLocaleString('id-ID')}
                          </Text>
                          <Text style={[styles.tableCell, styles.historicalCell, { width: 110 }]}>
                            {(parseFloat(item.previous_hpp || '0') || 0).toLocaleString('id-ID')}
                          </Text>
                        </>
                      )}
                      <Text style={[styles.tableCell, { width: 110, fontWeight: '600' }]}>
                        {subtotal.toLocaleString('id-ID')}
                      </Text>
                      <View style={[styles.tableCell, { width: 60 }]}>
                        <TextInput
                          style={styles.tableCellInput}
                          value={item.qty_print}
                          onChangeText={(val) => updateItemDetail(index, 'qty_print', val)}
                          keyboardType="numeric"
                          editable={!saving}
                        />
                      </View>
                      <View style={[styles.tableCell, { width: 45 }]}>
                        <TouchableOpacity
                          onPress={() => deleteItem(index)}
                          disabled={saving}
                        >
                          <Ionicons name="trash-outline" size={20} color="#DC2626" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          )}
        </View>

        {/* Summary Section */}
        {itemDetails.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Ringkasan Pembelian</Text>
            
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Total Nilai Barang (Dasar):</Text>
              <Text style={styles.summaryValue}>
                Rp {baseTotal.toLocaleString('id-ID')}
              </Text>
            </View>

            {parseFloat(biayaTambahan || '0') > 0 && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>
                  Biaya Tambahan (+{(persentaseBiayaTambahan * 100).toFixed(2)}%):
                </Text>
                <Text style={[styles.summaryValue, { color: '#d97706', fontWeight: 'bold' }]}>
                  + Rp {parseFloat(biayaTambahan).toLocaleString('id-ID')}
                </Text>
              </View>
            )}

            {isPkpActive && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>PPN ({ppnRate}%):</Text>
                <Text style={styles.summaryValue}>
                  + Rp {ppnAmount.toLocaleString('id-ID')}
                </Text>
              </View>
            )}

            <View style={[styles.summaryRow, styles.summaryRowTotal]}>
              <Text style={styles.summaryLabelTotal}>Total Pembelian:</Text>
              <Text style={[styles.summaryValueTotal, { color: '#059669', fontSize: 18 }]}>
                Rp {grandTotal.toLocaleString('id-ID')}
              </Text>
            </View>

            {getTotalPakaiDp() > 0 && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Potong DP Beli / Valas:</Text>
                <Text style={[styles.summaryValue, { color: '#059669', fontWeight: '700' }]}>
                  - Rp {getTotalPakaiDp().toLocaleString('id-ID')}
                </Text>
              </View>
            )}

            {getStokValasPreview().pakaiIdr > 0 && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Bayar Stok Valas:</Text>
                <Text style={[styles.summaryValue, { color: '#2563eb', fontWeight: '700' }]}>
                  - Rp {getStokValasPreview().pakaiIdr.toLocaleString('id-ID')}
                </Text>
              </View>
            )}

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Bayar Kas/Bank:</Text>
              <Text style={styles.summaryValue}>
                Rp {(parseFloat(bayar || '0') || 0).toLocaleString('id-ID')}
              </Text>
            </View>

            {(() => {
              const sisaHutang = Math.round((grandTotal - getTotalPakaiDp() - getStokValasPreview().pakaiIdr - (parseFloat(bayar || '0') || 0)) * 100) / 100;
              return (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>{Math.abs(sisaHutang) < 0.01 ? 'Sisa (LUNAS):' : 'Sisa Hutang:'}</Text>
                  <Text
                    style={[
                      styles.summaryValue,
                      {
                        fontWeight: 'bold',
                        color: sisaHutang > 0.01 ? '#ef4444' : '#10b981',
                      },
                    ]}
                  >
                    Rp {sisaHutang.toLocaleString('id-ID')}
                  </Text>
                </View>
              );
            })()}
          </View>
        )}
      </ScrollView>

      {/* Footer */}
      <View style={styles.footer}>
        <View style={styles.footerTotal}>
          <Text style={styles.footerTotalLabel}>Total</Text>
          <Text style={styles.footerTotalValue}>
            Rp {grandTotal.toLocaleString('id-ID')}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.saveButton, saving && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color="white" />
          ) : (
            <>
              <Ionicons name="checkmark-circle" size={20} color="white" />
              <Text style={styles.saveButtonText}>Simpan Pembelian</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Modals */}
      <EkspedisiPickerModal
        visible={showEkspedisiPicker}
        title="Pilih Ekspedisi"
        selectedIds={ekspedisiIds}
        onClose={() => setShowEkspedisiPicker(false)}
        onConfirm={ids => {
          setEkspedisiIds(ids);
          setShowEkspedisiPicker(false);
        }}
      />
      <SearchSupplierModal
        visible={showSupplier}
        onClose={() => setShowSupplier(false)}
        onSelect={handleSupplierSelect}
      />
      <SearchBaganAkunModal
        visible={showBaganAkun}
        onClose={() => setShowBaganAkun(false)}
        onSelect={handleBaganAkunSelect}
        shows={['111']}
      />
      <SearchBarangModal
        visible={showBarang}
        onClose={() => setShowBarang(false)}
        onSelect={handleBarangSelect}
        multiSelect={true}
        excludeIds={itemDetails.map((item) => item.id)}
      />
      <TambahBarangModal
        visible={showTambahBarang}
        onClose={() => setShowTambahBarang(false)}
        onDone={handleTambahBarangDone}
      />

      {/* Pre-Order Search Modal */}
      {showPreOrderSearch && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pilih Pre-Order</Text>
              <TouchableOpacity onPress={() => setShowPreOrderSearch(false)}>
                <Ionicons name="close" size={24} color="#374151" />
              </TouchableOpacity>
            </View>

            {loadingPreOrders ? (
              <View style={styles.modalLoading}>
                <ActivityIndicator size="large" color="#f59e0b" />
                <Text style={styles.loadingText}>Memuat pre-orders...</Text>
              </View>
            ) : (
              <View style={styles.modalContent}>
                {preOrders
                  .filter(po => po.id_supplier === idSupplier)
                  .map((preOrder) => {
                    const isSelected = selectedPreOrders.some(po => po.id === preOrder.id);
                    return (
                      <TouchableOpacity
                        key={preOrder.id}
                        style={[styles.preOrderItem, isSelected && styles.preOrderItemSelected]}
                        onPress={() => handleTogglePreOrder(preOrder)}
                      >
                        <View style={styles.preOrderCheckbox}>
                          <Ionicons
                            name={isSelected ? 'checkbox' : 'square-outline'}
                            size={24}
                            color={isSelected ? '#f59e0b' : '#9CA3AF'}
                          />
                        </View>
                        <View style={styles.preOrderInfo}>
                          <Text style={styles.preOrderId}>PO #{preOrder.id}</Text>
                          <Text style={styles.preOrderDate}>
                            {new Date(preOrder.tanggal_po).toLocaleDateString('id-ID')}
                          </Text>
                          <Text style={styles.preOrderSupplier}>{preOrder.supplier_nama}</Text>
                          <Text style={styles.preOrderItems}>
                            {preOrder.items.length} item(s)
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                {preOrders.filter(po => po.id_supplier === idSupplier).length === 0 && (
                  <View style={styles.emptyState}>
                    <Ionicons name="document-outline" size={48} color="#9CA3AF" />
                    <Text style={styles.emptyText}>Tidak ada pre-order untuk supplier ini</Text>
                  </View>
                )}
              </View>
            )}

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalButtonCancel]}
                onPress={() => setShowPreOrderSearch(false)}
              >
                <Text style={styles.modalButtonTextCancel}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalButtonConfirm]}
                onPress={handleConfirmPreOrderSelection}
              >
                <Text style={styles.modalButtonTextConfirm}>Konfirmasi</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb'
  },
  hamburgerButton: { padding: 5 },
  topHeaderTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  headerRight: { width: 38 },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6B7280',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
  },
  header: {
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#6B7280',
  },
  section: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 12,
  },
  formGroup: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
  },
  required: {
    color: '#DC2626',
  },
  input: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
    backgroundColor: 'white',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  selectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: 'white',
  },
  selectPlaceholder: {
    fontSize: 15,
    color: '#9CA3AF',
  },
  selectValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 2,
  },
  selectSubtext: {
    fontSize: 12,
    color: '#6B7280',
  },
  pickerContainer: {
    gap: 8,
  },
  radioOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    backgroundColor: 'white',
  },
  radioOptionSelected: {
    borderColor: '#f59e0b',
    backgroundColor: '#FEF3C7',
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioCircleInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#f59e0b',
  },
  radioLabel: {
    fontSize: 15,
    color: '#111827',
  },
  ppnModeContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  ppnModeButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: 'white',
    alignItems: 'center',
  },
  ppnModeButtonActive: {
    borderColor: '#f59e0b',
    backgroundColor: '#FEF3C7',
  },
  ppnModeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  ppnModeTextActive: {
    color: '#f59e0b',
  },
  helperText: {
    fontSize: 12,
    color: '#6B7280',
    fontStyle: 'italic',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f59e0b',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    gap: 4,
  },
  addButtonSecondary: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#f59e0b',
  },
  addButtonText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '600',
  },
  addButtonTextSecondary: {
    color: '#f59e0b',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 15,
    fontWeight: '600',
    color: '#6B7280',
  },
  emptySubtext: {
    marginTop: 4,
    fontSize: 13,
    color: '#9CA3AF',
  },
  table: {
    minWidth: '100%',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginBottom: 8,
  },
  tableHeaderCell: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    paddingHorizontal: 4,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    alignItems: 'center',
  },
  tableCell: {
    paddingHorizontal: 4,
    justifyContent: 'center',
  },
  tableCellInput: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 13,
    color: '#111827',
    backgroundColor: 'white',
  },
  itemName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 2,
  },
  itemMeta: {
    fontSize: 11,
    color: '#6B7280',
  },
  historicalToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginBottom: 8,
  },
  historicalToggleLabel: {
    fontSize: 13,
    color: '#6B7280',
  },
  historicalHeaderCell: {
    backgroundColor: '#E3F2FD',
  },
  historicalCell: {
    backgroundColor: '#F5F9FF',
    fontStyle: 'italic',
    color: '#374151',
    paddingVertical: 6,
  },
  changeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  changeChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  summaryRowTotal: {
    borderBottomWidth: 0,
    borderTopWidth: 2,
    borderTopColor: '#f59e0b',
    paddingTop: 12,
    marginTop: 4,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#6B7280',
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  summaryLabelTotal: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  summaryValueTotal: {
    fontSize: 16,
    fontWeight: '700',
    color: '#f59e0b',
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
  },
  footerTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  footerTotalLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#6B7280',
  },
  footerTotalValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#f59e0b',
  },
  saveButton: {
    flexDirection: 'row',
    backgroundColor: '#f59e0b',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  saveButtonDisabled: {
    backgroundColor: '#D1D5DB',
  },
  saveButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '700',
  },
  // Pre-order styles
  dpInfoAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#ECFDF5',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#D1FAE5',
  },
  infoAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontSize: 14,
    color: '#1E40AF',
  },
  infoLink: {
    fontSize: 14,
    color: '#3b82f6',
    fontWeight: '600',
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 6,
  },
  chipText: {
    fontSize: 14,
    color: '#92400E',
    fontWeight: '500',
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    backgroundColor: 'white',
    borderRadius: 12,
    width: '90%',
    maxHeight: '80%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  modalContent: {
    maxHeight: 400,
  },
  modalLoading: {
    padding: 40,
    alignItems: 'center',
  },
  preOrderItem: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    alignItems: 'center',
  },
  preOrderItemSelected: {
    backgroundColor: '#FEF3C7',
  },
  preOrderCheckbox: {
    marginRight: 12,
  },
  preOrderInfo: {
    flex: 1,
  },
  preOrderId: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 4,
  },
  preOrderDate: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 2,
  },
  preOrderSupplier: {
    fontSize: 14,
    color: '#374151',
    marginBottom: 2,
  },
  preOrderItems: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  modalFooter: {
    flexDirection: 'row',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    gap: 12,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  modalButtonCancel: {
    backgroundColor: '#F3F4F6',
  },
  modalButtonConfirm: {
    backgroundColor: '#f59e0b',
  },
  modalButtonTextCancel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#374151',
  },
  modalButtonTextConfirm: {
    fontSize: 16,
    fontWeight: '600',
    color: 'white',
  },
});

