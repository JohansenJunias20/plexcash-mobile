import React, { useState, useEffect } from 'react';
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
import { useRoute, useNavigation, RouteProp, DrawerActions } from '@react-navigation/native';
import * as FileSystem from 'expo-file-system/legacy'; // API lama (writeAsStringAsync dll.) hanya ada di /legacy sejak SDK 54
import * as Sharing from 'expo-sharing';
import ApiService, { API_BASE_URL } from '../../../services/api';
import { getTokenAuth } from '../../../services/token';
import { useReturnToSource, ReturnTarget } from '../../../hooks/useReturnToSource';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { muatSumberDpPelunasan, DpSumber } from '../../../services/pelunasanLinks';
import SearchSupplierModal, { SupplierItem } from '../../../components/pembelian/SearchSupplierModal';
import SearchBaganAkunModal, { BaganAkunItem } from '../../../components/pembelian/SearchBaganAkunModal';
import SearchBarangModal, { BarangItem } from '../../../components/SearchBarangModal';
import TambahBarangModal, { NewBarangData } from '../../../components/pembelian/TambahBarangModal';
import EditItemModal, { ItemDetail } from '../../../components/pembelian/EditItemModal';
import EkspedisiPickerModal, { EkspedisiItem, fetchEkspedisiList } from '../../../components/EkspedisiPickerModal';
import { usePreOrderNavigation } from '../../../hooks/usePreOrderNavigation';
import TopJualItemMenu, { TopJualItem } from '../../../components/TopJualItemMenu';

type RootStackParamList = {
  PembelianRincian: { id: number; returnTo?: ReturnTarget };
};

type PembelianRincianRouteProp = RouteProp<RootStackParamList, 'PembelianRincian'>;

interface PembelianData {
  id: number;
  tanggal: string;
  tanggal_invoice: string;
  id_supplier: number;
  keterangan: string;
  biaya_tambahan: string;
  bayarKontan: string;
  kodeBA: string;
  useppn: boolean;
  ppn: number;
}

interface PaymentDetail {
  id: string;
  tanggal: string;
  keterangan: string;
  saldo: string;
  kodeBA: string;
}

interface Warehouse {
  id: number;
  name: string;
}

export default function PembelianRincianScreen() {
  const route = useRoute<PembelianRincianRouteProp>();
  const navigation = useNavigation();
  const pembelianId = route.params?.id;
  // Dibuka dari Kartu Stok: tombol kembali membawa user kembali ke Kartu Stok (tumpukan layar)
  const { hasReturn, goBackToSource } = useReturnToSource(navigation, route.params?.returnTo, 'PembelianSearchMain');

  // Data state
  const [data, setData] = useState<PembelianData>({
    id: 0,
    tanggal: '',
    tanggal_invoice: '',
    id_supplier: 0,
    keterangan: '',
    biaya_tambahan: '0',
    bayarKontan: '0',
    kodeBA: '',
    useppn: false,
    ppn: 0,
  });
  const [itemDetails, setItemDetails] = useState<ItemDetail[]>([]);
  // Ketuk kartu barang -> menu yang sama dengan barang di Detail Pesanan (Kelola Online & Harga, Kartu Stok, Pre Order, Laporan Barang)
  const [itemMenu, setItemMenu] = useState<TopJualItem | null>(null);
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetail[]>([]);
  // DP yang dipakai tiap pelunasan (kunci = id pelunasan), untuk tautan ke DP Beli
  const [dpSumber, setDpSumber] = useState<Record<number, DpSumber[]>>({});
  const dpGuard = useRequestGuard();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouse, setSelectedWarehouse] = useState<number>(0);
  const [persentaseBiayaTambahan, setPersentaseBiayaTambahan] = useState(0);

  // Modal state
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  // Ekspedisi pembelian; terkunci (terbind) bila pembelian tertaut Pre Order. Hanya dikirim bila sudah termuat.
  const [ekspedisiIds, setEkspedisiIds] = useState<number[]>([]);
  const [ekspedisiLocked, setEkspedisiLocked] = useState(false);
  const [ekspedisiLoaded, setEkspedisiLoaded] = useState(false);
  const [ekspedisiList, setEkspedisiList] = useState<EkspedisiItem[]>([]);
  const [showEkspedisiPicker, setShowEkspedisiPicker] = useState(false);
  // Pre Order yang tertaut ke pembelian ini (hanya tampil; ketuk untuk membuka detail PO-nya)
  const { canOpenPreOrder, openPreOrder } = usePreOrderNavigation();
  const [linkedPOs, setLinkedPOs] = useState<Array<{ id: number; tanggal_po: string }>>([]);
  const [showBaganAkunModal, setShowBaganAkunModal] = useState(false);
  const [showBarangModal, setShowBarangModal] = useState(false);
  const [showTambahBarangModal, setShowTambahBarangModal] = useState(false);
  const [showEditItemModal, setShowEditItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemDetail | null>(null);
  const [editingItemIndex, setEditingItemIndex] = useState<number>(-1);

  // UI state
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);
  const [itemDetailsExpanded, setItemDetailsExpanded] = useState(true);
  const [paymentDetailsExpanded, setPaymentDetailsExpanded] = useState(true);

  useEffect(() => {
    if (pembelianId) {
      loadData();
    }
  }, [pembelianId]);

  const recalculatePrices = (
    currentItems: ItemDetail[],
    biayaStr: string,
    usePpn: boolean,
    ppnRate: number
  ): { items: ItemDetail[]; persentase: number } => {
    const biayaValue = parseFloat(biayaStr ? biayaStr.toString() : '0');
    const validBiaya = isNaN(biayaValue) || biayaValue < 0 ? 0 : biayaValue;

    const totalOriginalValue = currentItems.reduce((sum, item) => {
      const qty = parseFloat(item.qty as any || '0') || 0;
      const pl = parseFloat(item.price_list || '0') || 0;
      return sum + (qty * pl);
    }, 0);

    let persentase = totalOriginalValue > 0 ? (validBiaya / totalOriginalValue) : 0;
    if (!isFinite(persentase) || isNaN(persentase)) {
      persentase = 0;
    }

    const updatedItems = currentItems.map((item) => {
      const pl = parseFloat(item.price_list || '0') || 0;
      if (usePpn) {
        const rate = ppnRate || 11;
        if (persentase === 0) {
          item.hargabeli_exppn = pl.toString();
          item.hargabeli = Number((pl * (1 + rate / 100)).toFixed(2)).toString();
        } else {
          const exppnWithBiaya = pl * (1 + persentase);
          item.hargabeli_exppn = Number(exppnWithBiaya.toFixed(2)).toString();
          item.hargabeli = Number((exppnWithBiaya * (1 + rate / 100)).toFixed(2)).toString();
        }
      } else {
        if (persentase === 0) {
          item.hargabeli = pl.toString();
          item.hargabeli_exppn = pl.toString();
        } else {
          const finalHargaBeli = pl * (1 + persentase);
          item.hargabeli = Number(finalHargaBeli.toFixed(2)).toString();
          item.hargabeli_exppn = Number(finalHargaBeli.toFixed(2)).toString();
        }
      }
      return item;
    });

    return { items: updatedItems, persentase };
  };

  const loadData = async () => {
    try {
      setLoading(true);
      const token = await getTokenAuth();
      if (!token) {
        Alert.alert('Error', 'Session expired. Please login again.');
        return;
      }

      // Fetch pembelian data
      const pembelianRes = await fetch(
        `${API_BASE_URL}/get/pembelian/condition/and/id:equal:${pembelianId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const pembelianData = await pembelianRes.json();

      // Fetch item details
      const itemRes = await fetch(
        `${API_BASE_URL}/get/detailpembelian/join/masterbarang/${pembelianId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const itemData = await itemRes.json();

      // Fetch payment details
      const paymentRes = await fetch(
        `${API_BASE_URL}/get/detailpelunasanhutang/join/pelunasanhutang/${pembelianId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const paymentData = await paymentRes.json();

      // Fetch warehouses
      const warehouseRes = await fetch(`${API_BASE_URL}/get/warehouses`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const warehouseData = await warehouseRes.json();

      // Ekspedisi pembelian + master (gagal dimuat tidak boleh menggagalkan layar; ekspedisi tidak dikirim saat simpan)
      try {
        const [eRes, listRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/pembelian-ekspedisi/${pembelianId}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
          fetchEkspedisiList(),
        ]);
        setEkspedisiList(listRes);
        if (eRes.status) {
          setEkspedisiIds(eRes.data.ids || []);
          setEkspedisiLocked(!!eRes.data.locked);
          setEkspedisiLoaded(true);
        }
      } catch (e) {
        console.error('Error loading ekspedisi:', e);
      }

      // Pre Order tertaut (gagal dimuat tidak boleh menggagalkan layar)
      try {
        const poRes = await fetch(
          `${API_BASE_URL}/get/preorder/condition/and/id_pembelian:equal:${pembelianId}`,
          { headers: { Authorization: `Bearer ${token}` } }
        ).then(r => r.json());
        setLinkedPOs(
          poRes.status && Array.isArray(poRes.data)
            ? poRes.data.map((po: any) => ({ id: po.id, tanggal_po: po.tanggal_po }))
            : []
        );
      } catch (e) {
        console.error('Error loading pre order tertaut:', e);
      }

      if (pembelianData.status && itemData.status) {
        const pembelian = pembelianData.data[0];
        
        setData({
          id: pembelian.id,
          tanggal: pembelian.tanggal,
          tanggal_invoice: pembelian.tanggal_invoice?.replace(' ', 'T') || '',
          id_supplier: pembelian.id_supplier,
          keterangan: pembelian.keterangan,
          biaya_tambahan: pembelian.biaya_tambahan !== null && pembelian.biaya_tambahan !== undefined ? String(pembelian.biaya_tambahan) : '0',
          bayarKontan: pembelian.bayarkontan !== null && pembelian.bayarkontan !== undefined ? String(pembelian.bayarkontan) : '0',
          kodeBA: pembelian.kodeBAbayar || '',
          useppn: !!pembelian.useppn,
          ppn: pembelian.ppn || 0,
        });

        const biayaTambahanNum = parseFloat(pembelian.biaya_tambahan || '0') || 0;
        let items: ItemDetail[] = itemData.data.map((item: any) => ({
          id: String(item.id_barang),
          nama: item.nama || '(Barang Dihapus)',
          merk: item.merk || '-',
          kategori: item.kategori || '-',
          qty: item.qty,
          qty_print: String(item.qty),
          hargabeli: String(item.harga_beli || '0'),
          hargabeli_exppn: String(item.harga_beli_exppn || '0'),
          price_list: String(item.price_list || '0'),
          warehouse_id: item.warehouse_id,
        }));

        // Infer price_list if price_list was 0 (legacy data)
        const totalHb = items.reduce((sum: number, it: any) => sum + (parseFloat(it.hargabeli || '0') * (parseFloat(it.qty as any) || 0)), 0);
        if (biayaTambahanNum > 0 && totalHb > biayaTambahanNum) {
          const totalOriginalEstimated = totalHb - biayaTambahanNum;
          const ratio = totalOriginalEstimated / totalHb;
          items = items.map((it: any) => {
            if (parseFloat(it.price_list || '0') <= 0) {
              const hb = parseFloat(it.hargabeli || '0') || 0;
              it.price_list = Number((hb * ratio).toFixed(2)).toString();
            }
            return it;
          });
        } else {
          items = items.map((it: any) => {
            if (parseFloat(it.price_list || '0') <= 0) {
              it.price_list = it.hargabeli;
            }
            return it;
          });
        }

        const res = recalculatePrices(items, pembelian.biaya_tambahan || '0', !!pembelian.useppn, pembelian.ppn || 0);
        setItemDetails(res.items);
        setPersentaseBiayaTambahan(res.persentase);

        if (items.length > 0 && items[0].warehouse_id) {
          setSelectedWarehouse(items[0].warehouse_id);
        }

        if (paymentData.status) {
          const payments = paymentData.data.map((item: any) => ({
            id: `PELUNASAN/${item.id_pelunasan}`,
            tanggal: item.tanggal.substring(0, item.tanggal.length - 5),
            keterangan: item.keterangan,
            saldo: item.saldo,
            kodeBA: item.kodeBAbayar,
          }));
          setPaymentDetails(payments);
          // Muat DP yang dipakai tiap pelunasan; hasil pembelian lain yang terlambat tidak boleh menimpa (aturan 35)
          const dpRequestId = dpGuard.begin();
          setDpSumber({});
          muatSumberDpPelunasan(paymentData.data.map((item: any) => Number(item.id_pelunasan)).filter((n: number) => n > 0))
            .then((hasil) => { if (dpGuard.isCurrent(dpRequestId)) setDpSumber(hasil); })
            .catch(() => { /* tautan tambahan saja */ });
        }

        if (warehouseData.status) {
          setWarehouses(warehouseData.data);
        }
      } else {
        Alert.alert('Error', 'Failed to load data');
      }
    } catch (error) {
      console.error('Load data error:', error);
      Alert.alert('Error', 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const handleSupplierSelect = (supplier: SupplierItem) => {
    setData({ ...data, id_supplier: supplier.id });
    setShowSupplierModal(false);
  };

  const handleBaganAkunSelect = (item: BaganAkunItem) => {
    setData({ ...data, kodeBA: item.kode });
    setShowBaganAkunModal(false);
  };

  const handleBarangSelect = (items: BarangItem[]) => {
    const newItems: ItemDetail[] = items.map((item) => {
      const rawHb = (item.hpp || 0).toString();
      return {
        id: String(item.id),
        nama: item.nama,
        merk: item.merk || '',
        kategori: item.kategori || '',
        qty: 1,
        qty_print: '1',
        hargabeli: rawHb,
        hargabeli_exppn: rawHb,
        price_list: rawHb,
      };
    });
    const combined = [...itemDetails, ...newItems];
    const res = recalculatePrices(combined, data.biaya_tambahan, data.useppn, data.ppn);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
    setShowBarangModal(false);
  };

  const handleTambahBarangDone = (newBarang: NewBarangData) => {
    const newItem: ItemDetail = {
      id: String(newBarang.id),
      nama: newBarang.nama,
      merk: newBarang.merk,
      kategori: newBarang.kategori,
      qty: 1,
      qty_print: '1',
      hargabeli: '0',
      hargabeli_exppn: '0',
      price_list: '0',
    };
    const combined = [...itemDetails, newItem];
    const res = recalculatePrices(combined, data.biaya_tambahan, data.useppn, data.ppn);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
    setShowTambahBarangModal(false);
  };

  const handleEditItem = (index: number) => {
    setEditingItem(itemDetails[index]);
    setEditingItemIndex(index);
    setShowEditItemModal(true);
  };

  const handleSaveEditItem = (item: ItemDetail) => {
    const newItems = [...itemDetails];
    newItems[editingItemIndex] = item;
    const res = recalculatePrices(newItems, data.biaya_tambahan, data.useppn, data.ppn);
    setItemDetails(res.items);
    setPersentaseBiayaTambahan(res.persentase);
    setShowEditItemModal(false);
  };

  const handleDeleteItem = (index: number) => {
    Alert.alert(
      'Hapus Item',
      'Apakah Anda yakin ingin menghapus item ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            const newItems = [...itemDetails];
            newItems.splice(index, 1);
            const res = recalculatePrices(newItems, data.biaya_tambahan, data.useppn, data.ppn);
            setItemDetails(res.items);
            setPersentaseBiayaTambahan(res.persentase);
          },
        },
      ]
    );
  };

  const handleSyncStock = async () => {
    try {
      const token = await getTokenAuth();
      if (!token) {
        Alert.alert('Error', 'Session expired. Please login again.');
        return;
      }

      const payload = itemDetails.map((item) => ({ id_barang: parseInt(item.id) }));

      const res = await fetch(`${API_BASE_URL}/ecommerce/sync/stock`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (data.status) {
        Alert.alert('Sukses', 'Stock berhasil disinkronkan ke marketplace');
      } else {
        Alert.alert('Error', 'Failed to sync stock');
      }
    } catch (error) {
      console.error('Sync stock error:', error);
      Alert.alert('Error', 'Failed to sync stock');
    }
  };

  // Print Invoice Pembelian A4 (PDF dibuat server) lalu dibagikan/dicetak lewat share sheet
  const handlePrintInvoicePdf = async () => {
    if (printingPdf || !pembelianId) return;
    setPrintingPdf(true);
    try {
      const res = await ApiService.get(`/get/pembelian-invoice-pdf/${pembelianId}`);
      if (!res || !res.status || !res.base64) {
        Alert.alert('Gagal', res?.reason || 'Gagal membuat PDF invoice');
        return;
      }
      const fileUri = `${(FileSystem as any).cacheDirectory || ''}${res.filename || `invoice-pembelian-PBL-${pembelianId}.pdf`}`;
      await FileSystem.writeAsStringAsync(fileUri, res.base64, {
        encoding: (FileSystem as any).EncodingType?.Base64 || 'base64',
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: 'Invoice Pembelian', UTI: 'com.adobe.pdf' });
      } else {
        Alert.alert('Tidak Didukung', 'Fitur berbagi berkas tidak tersedia di perangkat ini.');
      }
    } catch (e: any) {
      Alert.alert('Gagal', e?.message || 'Gagal membuat PDF invoice');
    } finally {
      setPrintingPdf(false);
    }
  };

  const handlePrintBarcode = async () => {
    try {
      // Import react-native-print
      const Print = require('react-native-print');

      // Generate HTML for barcode printing
      let html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { margin: 0; padding: 10mm; font-family: Arial, sans-serif; }
            .label {
              width: 37mm;
              height: 20mm;
              border: 1px solid #000;
              display: inline-block;
              margin: 2mm;
              padding: 2mm;
              text-align: center;
              vertical-align: top;
              page-break-inside: avoid;
            }
            .barcode { font-size: 24px; font-weight: bold; margin: 2mm 0; }
            .product-name { font-size: 8px; font-weight: bold; }
          </style>
        </head>
        <body>
      `;

      itemDetails.forEach((item) => {
        const qtyPrint = parseInt(item.qty_print) || 0;
        const productName = `${item.merk} ${item.kategori} ${item.nama}`.trim().substring(0, 70);

        for (let i = 0; i < qtyPrint; i++) {
          html += `
            <div class="label">
              <div class="barcode">${item.id}</div>
              <div class="product-name">${productName}</div>
            </div>
          `;
        }
      });

      html += `
        </body>
        </html>
      `;

      await Print.print({ html });
    } catch (error) {
      console.error('Print error:', error);
      Alert.alert('Error', 'Failed to print barcodes');
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const token = await getTokenAuth();
      if (!token) {
        Alert.alert('Error', 'Session expired. Please login again.');
        return;
      }

      const barang = itemDetails.map((item) => ({
        id: item.id,
        nama: item.nama,
        qty: item.qty,
        harga_beli: data.useppn
          ? parseFloat(item.hargabeli_exppn) * (1 + data.ppn / 100)
          : parseFloat(item.hargabeli),
        kodeBA: '51.1',
        harga_beli_exppn: item.hargabeli_exppn,
        price_list: item.price_list,
      }));

      const payload = {
        ID: data.id,
        tanggal: data.tanggal.replace('T', ' '),
        id_supplier: data.id_supplier,
        keterangan: data.keterangan,
        barang,
        warehouse_id: selectedWarehouse || null,
        useppn: data.useppn,
        ppn: data.ppn,
        biaya_tambahan: parseFloat(data.biaya_tambahan) || 0,
        tanggal_invoice: data.tanggal_invoice?.replace('T', ' '),
        bayarKontan: parseFloat(data.bayarKontan),
        kodeBAbayar: parseFloat(data.bayarKontan) === 0 ? null : data.kodeBA,
        // Kirim hanya bila sudah termuat & tidak terkunci agar tidak menimpa ekspedisi yang ada
        ...(ekspedisiLoaded && !ekspedisiLocked ? { ekspedisiIds } : {}),
      };

      const res = await fetch(`${API_BASE_URL}/rincianpembelian`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const result = await res.json();

      if (result.status) {
        Alert.alert('Sukses', 'Data berhasil disimpan', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      } else {
        Alert.alert('Error', result.reason || 'Failed to save');
      }
    } catch (error) {
      console.error('Save error:', error);
      Alert.alert('Error', 'Failed to save data');
    } finally {
      setSaving(false);
    }
  };

  const formatCurrency = (value: string | number): string => {
    const num = typeof value === 'string' ? parseFloat(value) : value;
    return num.toLocaleString('id-ID');
  };

  const formatDate = (dateString: string): string => {
    if (!dateString) return '-';
    const date = new Date(dateString);
    const options: Intl.DateTimeFormatOptions = {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    };
    return date.toLocaleDateString('id-ID', options);
  };

  const calculatePriceListTotal = (): number => {
    return itemDetails.reduce((total, item) => {
      const pl = parseFloat(item.price_list || item.hargabeli || '0');
      return total + pl * item.qty;
    }, 0);
  };

  const calculateItemTotal = (): number => {
    return itemDetails.reduce((total, item) => {
      const price = parseFloat(item.hargabeli || '0');
      return total + price * item.qty;
    }, 0);
  };

  const calculatePaymentTotal = (): number => {
    return paymentDetails.reduce((total, item) => {
      return total + parseFloat(item.saldo || '0');
    }, 0);
  };

  const isSaveDisabled = (): boolean => {
    const itemTotal = calculateItemTotal();
    const paymentTotal = calculatePaymentTotal();
    return saving || itemTotal < paymentTotal || itemDetails.length === 0;
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f59e0b" />
        <Text style={styles.loadingText}>Memuat data...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safeContainer}>
      {/* Header with Hamburger Menu */}
      <View style={styles.topHeader}>
        {hasReturn ? (
          <TouchableOpacity style={styles.hamburgerButton} onPress={() => goBackToSource()}>
            <Ionicons name="arrow-back" size={28} color="#f59e0b" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.hamburgerButton}
            onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
          >
            <Ionicons name="menu" size={28} color="#f59e0b" />
          </TouchableOpacity>
        )}
        <Text style={styles.topHeaderTitle}>Rincian Pembelian</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView style={styles.container}>
      {/* Header Info Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Informasi Pembelian</Text>

        {/* ID */}
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>ID Pembelian:</Text>
          <Text style={styles.infoValue}>#{data.id}</Text>
        </View>

        {/* Tanggal */}
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Tanggal:</Text>
          <Text style={styles.infoValue}>{formatDate(data.tanggal)}</Text>
        </View>

        {/* Tanggal Invoice - Editable */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>Tanggal Invoice</Text>
          <TextInput
            style={styles.input}
            value={data.tanggal_invoice}
            onChangeText={(val) => setData({ ...data, tanggal_invoice: val })}
            placeholder="YYYY-MM-DDTHH:mm"
          />
        </View>

        {/* ID Supplier - Editable with Modal */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>ID Supplier</Text>
          <View style={styles.inputWithButton}>
            <TextInput
              style={[styles.input, styles.inputFlex]}
              value={String(data.id_supplier)}
              editable={false}
            />
            <TouchableOpacity
              style={styles.searchButton}
              onPress={() => setShowSupplierModal(true)}
            >
              <Ionicons name="search" size={18} color="white" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Nomor PO tertaut - ketuk untuk membuka detail di menu Pre Order */}
        {linkedPOs.length > 0 && (
          <View style={styles.formGroup}>
            <Text style={styles.formLabel}>Nomor PO</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {linkedPOs.map(po => (
                <TouchableOpacity
                  key={po.id}
                  disabled={!canOpenPreOrder}
                  onPress={() => openPreOrder(po.id)}
                  activeOpacity={0.6}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#E3F2FD', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 }}
                >
                  <Text style={{ color: '#1565C0', fontWeight: '600', fontSize: 13, textDecorationLine: canOpenPreOrder ? 'underline' : 'none' }}>
                    PO #{po.id}{po.tanggal_po ? ` - ${String(po.tanggal_po).slice(0, 10).split('-').reverse().join('/')}` : ''}
                  </Text>
                  {canOpenPreOrder && <Ionicons name="open-outline" size={14} color="#1565C0" />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Ekspedisi - boleh lebih dari satu, terkunci bila tertaut Pre Order */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>Ekspedisi</Text>
          <TouchableOpacity
            style={[styles.input, ekspedisiLocked || !ekspedisiLoaded ? { opacity: 0.6 } : null]}
            disabled={ekspedisiLocked || !ekspedisiLoaded}
            onPress={() => setShowEkspedisiPicker(true)}
          >
            <Text style={{ color: ekspedisiIds.length > 0 ? '#111827' : '#9CA3AF' }}>
              {ekspedisiIds.length > 0
                ? ekspedisiIds.map(id => ekspedisiList.find(e => e.id === id)?.nama || `Ekspedisi #${id}`).join(', ')
                : 'Pilih Ekspedisi (boleh lebih dari satu)'}
            </Text>
          </TouchableOpacity>
          {ekspedisiLocked && (
            <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>
              Terkunci mengikuti ekspedisi Pre Order yang ditautkan
            </Text>
          )}
        </View>

        {/* Keterangan - Editable */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>Keterangan</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            value={data.keterangan}
            onChangeText={(val) => setData({ ...data, keterangan: val })}
            placeholder="Keterangan"
            multiline
            numberOfLines={2}
          />
        </View>

        {/* Biaya Tambahan - Editable */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>Biaya Tambahan</Text>
          <TextInput
            style={styles.input}
            value={data.biaya_tambahan}
            onChangeText={(val) => {
              if (/^\d*\.?\d*$/.test(val)) {
                setData((prev) => ({ ...prev, biaya_tambahan: val }));
                const res = recalculatePrices(itemDetails, val, data.useppn, data.ppn);
                setItemDetails(res.items);
                setPersentaseBiayaTambahan(res.persentase);
              }
            }}
            keyboardType="numeric"
            placeholder="0"
          />
          {parseFloat(data.biaya_tambahan || '0') > 0 && (
            <Text style={{ fontSize: 13, color: '#d97706', fontWeight: 'bold', marginTop: 4 }}>
              +{(persentaseBiayaTambahan * 100).toFixed(2)}% ke harga beli
            </Text>
          )}
        </View>

        {/* Bayar Kontan - Editable */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>Bayar Kontan</Text>
          <TextInput
            style={styles.input}
            value={data.bayarKontan}
            onChangeText={(val) => {
              if (/^\d*\.?\d*$/.test(val)) {
                setData({ ...data, bayarKontan: val });
              }
            }}
            keyboardType="numeric"
            placeholder="0"
          />
        </View>

        {/* Kode BA - Editable with Modal */}
        <View style={styles.formGroup}>
          <Text style={styles.formLabel}>Kode BA</Text>
          <View style={styles.inputWithButton}>
            <TextInput
              style={[styles.input, styles.inputFlex]}
              value={data.kodeBA}
              editable={false}
            />
            <TouchableOpacity
              style={styles.searchButton}
              onPress={() => setShowBaganAkunModal(true)}
            >
              <Ionicons name="search" size={18} color="white" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Warehouse */}
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Warehouse:</Text>
          <Text style={styles.infoValue}>
            {warehouses.find((w) => w.id === selectedWarehouse)?.name || 'Main Stock'}
          </Text>
        </View>

        {/* PPN */}
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>PPN:</Text>
          <Text style={styles.infoValue}>
            {data.useppn ? `${data.ppn}%` : 'Tidak menggunakan PPN'}
          </Text>
        </View>
      </View>

      {/* Item Details Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <TouchableOpacity
            style={styles.cardHeaderLeft}
            onPress={() => setItemDetailsExpanded(!itemDetailsExpanded)}
          >
            <Text style={styles.cardTitle}>Rincian Barang ({itemDetails.length})</Text>
            <Ionicons
              name={itemDetailsExpanded ? 'chevron-up' : 'chevron-down'}
              size={24}
              color="#6b7280"
              style={{ marginLeft: 8 }}
            />
          </TouchableOpacity>
          <TouchableOpacity style={styles.syncButton} onPress={handleSyncStock}>
            <Ionicons name="sync" size={20} color="#3b82f6" />
          </TouchableOpacity>
        </View>

        {itemDetailsExpanded && (
          <>
            {itemDetails.map((item, index) => (
              <TouchableOpacity
                key={index}
                style={styles.itemCard}
                activeOpacity={0.7}
                onPress={() => {
                  const id = Number(item.id);
                  if (id > 0) setItemMenu({ id, nama: item.nama });
                }}
              >
                <View style={styles.itemHeader}>
                  <View style={styles.itemHeaderLeft}>
                    <Text style={styles.itemName}>{item.nama}</Text>
                    <Text style={styles.itemId}>#{item.id}</Text>
                  </View>
                  <View style={styles.itemActions}>
                    <TouchableOpacity
                      style={styles.itemActionButton}
                      onPress={() => handleEditItem(index)}
                    >
                      <Ionicons name="create-outline" size={20} color="#3b82f6" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.itemActionButton}
                      onPress={() => handleDeleteItem(index)}
                    >
                      <Ionicons name="trash-outline" size={20} color="#ef4444" />
                    </TouchableOpacity>
                  </View>
                </View>

                {item.merk && (
                  <Text style={styles.itemMerk}>{item.merk}</Text>
                )}
                {item.kategori && (
                  <Text style={styles.itemKategori}>{item.kategori}</Text>
                )}

                <View style={styles.itemDetails}>
                  <View style={styles.itemDetailRow}>
                    <Text style={styles.itemDetailLabel}>Qty:</Text>
                    <Text style={styles.itemDetailValue}>{item.qty}</Text>
                  </View>
                  <View style={styles.itemDetailRow}>
                    <Text style={styles.itemDetailLabel}>Qty Print:</Text>
                    <Text style={styles.itemDetailValue}>{item.qty_print}</Text>
                  </View>
                  <View style={styles.itemDetailRow}>
                    <Text style={styles.itemDetailLabel}>Harga Beli (Dasar):</Text>
                    <Text style={styles.itemDetailValue}>
                      Rp {formatCurrency(item.price_list)}
                    </Text>
                  </View>
                  <View style={styles.itemDetailRow}>
                    <Text style={styles.itemDetailLabel}>Harga Beli (+Biaya):</Text>
                    <Text style={[styles.itemDetailValue, styles.itemSubtotal, { color: '#059669', fontWeight: 'bold' }]}>
                      Rp {formatCurrency(item.hargabeli)}
                    </Text>
                  </View>
                  <View style={styles.itemDetailRow}>
                    <Text style={styles.itemDetailLabel}>Subtotal:</Text>
                    <Text style={[styles.itemDetailValue, { fontWeight: '600' }]}>
                      Rp {formatCurrency(item.qty * (parseFloat(item.hargabeli || '0')))}
                    </Text>
                  </View>
                </View>
                <View style={styles.itemMenuHint}>
                  <Ionicons name="ellipsis-horizontal-circle-outline" size={14} color="#d97706" />
                  <Text style={styles.itemMenuHintText}>Ketuk untuk Online, Kartu Stok, Pre Order, Laporan</Text>
                </View>
              </TouchableOpacity>
            ))}

            {/* Add Item Buttons */}
            <View style={styles.addItemButtons}>
              <TouchableOpacity
                style={[styles.addButton, styles.addButtonPrimary]}
                onPress={() => setShowBarangModal(true)}
              >
                <Ionicons name="add-circle-outline" size={20} color="#fff" />
                <Text style={styles.addButtonTextPrimary}>Master Barang</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.addButton, styles.addButtonSecondary]}
                onPress={() => setShowTambahBarangModal(true)}
              >
                <Ionicons name="add-circle-outline" size={20} color="#fff" />
                <Text style={styles.addButtonTextSecondary}>Barang Baru</Text>
              </TouchableOpacity>
            </View>

            {/* Totals */}
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Nilai Dasar:</Text>
              <Text style={styles.totalValue}>Rp {formatCurrency(calculatePriceListTotal())}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Harga Beli (+Biaya):</Text>
              <Text style={[styles.totalValue, { color: '#059669', fontWeight: 'bold' }]}>
                Rp {formatCurrency(calculateItemTotal())}
              </Text>
            </View>
          </>
        )}
      </View>

      {/* Pelunasan Card: selalu tampil (juga saat belum ada) supaya pelunasan terlihat & bisa dibuka / dibuat dari sini */}
      <View style={styles.card}>
        <TouchableOpacity
          style={styles.cardHeader}
          onPress={() => setPaymentDetailsExpanded(!paymentDetailsExpanded)}
        >
          <Text style={styles.cardTitle}>
            Pelunasan ({paymentDetails.length})
          </Text>
          <Ionicons
            name={paymentDetailsExpanded ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#6b7280"
          />
        </TouchableOpacity>

        {paymentDetailsExpanded && (
          <>
            {paymentDetails.length === 0 && (
              <Text style={styles.pelunasanKosong}>
                Belum ada pelunasan untuk pembelian ini.
              </Text>
            )}
            {paymentDetails.map((payment, index) => {
              const idPelunasan = /^PELUNASAN\/\d+$/.test(String(payment.id)) ? String(payment.id).split('/')[1] : null;
              const sumberDp = idPelunasan ? dpSumber[Number(idPelunasan)] || [] : [];
              return (
                <View key={index} style={styles.paymentCard}>
                  <View style={styles.paymentHeader}>
                    {idPelunasan ? (
                      <TouchableOpacity
                        style={styles.pelunasanLink}
                        onPress={() => (navigation as any).navigate('PembelianPelunasan', { id: idPelunasan })}
                      >
                        <Ionicons name="open-outline" size={15} color="#2563eb" />
                        <Text style={styles.pelunasanLinkText}>Pelunasan #{idPelunasan}</Text>
                        <Ionicons name="chevron-forward" size={15} color="#2563eb" />
                      </TouchableOpacity>
                    ) : (
                      <Text style={styles.paymentId}>{payment.id}</Text>
                    )}
                    <Text style={styles.paymentDate}>{formatDate(payment.tanggal)}</Text>
                  </View>
                  {payment.keterangan && (
                    <Text style={styles.paymentKeterangan}>{payment.keterangan}</Text>
                  )}
                  <View style={styles.paymentDetailRow}>
                    <Text style={styles.paymentDetailLabel}>Bayar:</Text>
                    <Text style={styles.paymentDetailValue}>
                      Rp {formatCurrency(payment.saldo)}
                    </Text>
                  </View>
                  <View style={styles.paymentDetailRow}>
                    <Text style={styles.paymentDetailLabel}>Kode BA:</Text>
                    <Text style={styles.paymentDetailValue}>{payment.kodeBA}</Text>
                  </View>
                  {sumberDp.length > 0 && (
                    <View style={styles.dpSumberBox}>
                      <Text style={styles.dpSumberTitle}>Dipotong dari DP:</Text>
                      {sumberDp.map((s, i) => (
                        <TouchableOpacity
                          key={`${s.source_type}-${s.id_dp}-${i}`}
                          style={styles.pelunasanLink}
                          onPress={() => {
                            if (s.source_type === 'valas_dp_pembelian') (navigation as any).navigate('KonversiValas', { tab: 'dp', ts: Date.now() });
                            else (navigation as any).navigate('PembelianDPBeli', { id: s.id_dp, ts: Date.now() });
                          }}
                        >
                          <Ionicons name="open-outline" size={15} color="#7c3aed" />
                          <Text style={[styles.pelunasanLinkText, { color: '#7c3aed' }]}>
                            {s.source_type === 'valas_dp_pembelian' ? 'DP Valas' : 'DP Beli'} #{s.id_dp} · Rp {formatCurrency(s.nominal)}
                          </Text>
                          <Ionicons name="chevron-forward" size={15} color="#7c3aed" />
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}

            {paymentDetails.length > 0 && (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Total Bayar:</Text>
                <Text style={styles.totalValue}>Rp {formatCurrency(calculatePaymentTotal())}</Text>
              </View>
            )}

            {/* Buat pelunasan untuk pembelian ini (nota dan supplier terisi otomatis di layar Pelunasan) */}
            {data.id > 0 && data.id_supplier > 0 && (
              <TouchableOpacity
                style={styles.buatPelunasanBtn}
                onPress={() => (navigation as any).navigate('PembelianPelunasan', { id_pembelian: data.id, id_supplier: data.id_supplier })}
              >
                <Ionicons name="add-circle-outline" size={18} color="#fff" />
                <Text style={styles.buatPelunasanText}>Buat Pelunasan untuk Pembelian Ini</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </View>

      {/* Summary Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Ringkasan Pembelian</Text>

        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Total Nilai Dasar:</Text>
          <Text style={styles.summaryValue}>Rp {formatCurrency(calculatePriceListTotal())}</Text>
        </View>

        {parseFloat(data.biaya_tambahan || '0') > 0 && (
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>
              Biaya Tambahan (+{(persentaseBiayaTambahan * 100).toFixed(2)}%):
            </Text>
            <Text style={[styles.summaryValue, { color: '#d97706', fontWeight: 'bold' }]}>
              + Rp {formatCurrency(data.biaya_tambahan)}
            </Text>
          </View>
        )}

        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Total Pembelian:</Text>
          <Text style={[styles.summaryValue, { color: '#059669', fontWeight: 'bold' }]}>
            Rp {formatCurrency(calculateItemTotal())}
          </Text>
        </View>

        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Total Bayar:</Text>
          <Text style={styles.summaryValue}>Rp {formatCurrency(calculatePaymentTotal())}</Text>
        </View>

        <View style={styles.summaryRow}>
          <Text style={styles.summaryLabel}>Sisa Hutang:</Text>
          <Text
            style={[
              styles.summaryValue,
              {
                fontWeight: 'bold',
                color:
                  calculateItemTotal() - calculatePaymentTotal() > 0
                    ? '#ef4444'
                    : '#10b981',
              },
            ]}
          >
            Rp {formatCurrency(calculateItemTotal() - calculatePaymentTotal())}
          </Text>
        </View>
      </View>

      {/* Print Invoice A4 (PDF) */}
      <View style={styles.actionButtonsContainer}>
        <TouchableOpacity
          style={[styles.actionButton, styles.invoicePdfButton]}
          onPress={handlePrintInvoicePdf}
          disabled={printingPdf}
        >
          {printingPdf ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="document-text-outline" size={20} color="#fff" />
              <Text style={styles.actionButtonText}>Print Invoice PDF A4</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionButtonsContainer}>
        <TouchableOpacity
          style={[styles.actionButton, styles.printButton]}
          onPress={handlePrintBarcode}
        >
          <Ionicons name="print-outline" size={20} color="#fff" />
          <Text style={styles.actionButtonText}>Print Barcode</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.actionButton,
            styles.saveButton,
            isSaveDisabled() && styles.saveButtonDisabled,
          ]}
          onPress={handleSave}
          disabled={isSaveDisabled()}
        >
          <Ionicons name="save-outline" size={20} color="#fff" />
          <Text style={styles.actionButtonText}>
            {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={styles.bottomSpacer} />
    </ScrollView>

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
    <TopJualItemMenu item={itemMenu} onClose={() => setItemMenu(null)} />
    <SearchSupplierModal
      visible={showSupplierModal}
      onClose={() => setShowSupplierModal(false)}
      onSelect={handleSupplierSelect}
    />
    <SearchBaganAkunModal
      visible={showBaganAkunModal}
      onClose={() => setShowBaganAkunModal(false)}
      onSelect={handleBaganAkunSelect}
      shows={['111']}
    />
    <SearchBarangModal
      visible={showBarangModal}
      onClose={() => setShowBarangModal(false)}
      onSelect={handleBarangSelect}
      multiSelect={true}
      excludeIds={itemDetails.map((item) => parseInt(item.id))}
    />
    <TambahBarangModal
      visible={showTambahBarangModal}
      onClose={() => setShowTambahBarangModal(false)}
      onDone={handleTambahBarangDone}
    />
    <EditItemModal
      visible={showEditItemModal}
      onClose={() => setShowEditItemModal(false)}
      onSave={handleSaveEditItem}
      item={editingItem}
      usePPN={data.useppn}
      ppnRate={data.ppn}
      persentaseBiayaTambahan={persentaseBiayaTambahan}
    />
  </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeContainer: {
    flex: 1,
    backgroundColor: '#f3f4f6',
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
  container: {
    flex: 1,
    backgroundColor: '#f3f4f6',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#6b7280',
  },
  // Card styles (matching PenjualanRincianScreen)
  card: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1f2937',
  },
  syncButton: {
    padding: 8,
    backgroundColor: '#eff6ff',
    borderRadius: 8,
  },
  // Info row styles (read-only display)
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  infoLabel: {
    fontSize: 14,
    color: '#6b7280',
    flex: 1,
  },
  infoValue: {
    fontSize: 14,
    color: '#1f2937',
    fontWeight: '600',
    flex: 1,
    textAlign: 'right',
  },
  // Form group styles (editable fields)
  formGroup: {
    marginBottom: 12,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
    backgroundColor: '#fff',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  inputWithButton: {
    flexDirection: 'row',
    gap: 8,
  },
  inputFlex: {
    flex: 1,
  },
  searchButton: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Item card styles (matching PenjualanRincianScreen)
  itemMenuHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
  },
  itemMenuHintText: {
    fontSize: 12,
    color: '#d97706',
  },
  itemCard: {
    backgroundColor: '#f9fafb',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  itemHeaderLeft: {
    flex: 1,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 2,
  },
  itemId: {
    fontSize: 12,
    color: '#9ca3af',
  },
  itemMerk: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 2,
  },
  itemKategori: {
    fontSize: 12,
    color: '#9ca3af',
    marginBottom: 8,
  },
  itemActions: {
    flexDirection: 'row',
    gap: 8,
  },
  itemActionButton: {
    padding: 4,
  },
  itemDetails: {
    marginTop: 8,
  },
  itemDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  itemDetailLabel: {
    fontSize: 14,
    color: '#6b7280',
  },
  itemDetailValue: {
    fontSize: 14,
    color: '#1f2937',
    fontWeight: '500',
  },
  itemSubtotal: {
    fontWeight: '700',
    color: '#3b82f6',
  },
  // Add item buttons
  addItemButtons: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  addButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
  },
  addButtonPrimary: {
    backgroundColor: '#dc2626',
  },
  addButtonTextPrimary: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
  },
  addButtonSecondary: {
    backgroundColor: '#3b82f6',
  },
  addButtonTextSecondary: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
  },
  // Total row
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 12,
    marginTop: 12,
    borderTopWidth: 2,
    borderTopColor: '#e5e7eb',
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1f2937',
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#3b82f6',
  },
  // Payment card styles (matching PenjualanRincianScreen)
  pelunasanKosong: { fontSize: 13, color: '#6b7280', marginTop: 8, marginBottom: 4 },
  pelunasanLink: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  pelunasanLinkText: { fontSize: 14, fontWeight: '700', color: '#2563eb', textDecorationLine: 'underline' },
  dpSumberBox: { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  dpSumberTitle: { fontSize: 12, color: '#6b7280', marginBottom: 2 },
  buatPelunasanBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 10, marginTop: 12 },
  buatPelunasanText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  paymentCard: {
    backgroundColor: '#f9fafb',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  paymentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  paymentId: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3b82f6',
  },
  paymentDate: {
    fontSize: 12,
    color: '#6b7280',
  },
  paymentKeterangan: {
    fontSize: 13,
    color: '#6b7280',
    marginBottom: 8,
  },
  paymentDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  paymentDetailLabel: {
    fontSize: 14,
    color: '#6b7280',
  },
  paymentDetailValue: {
    fontSize: 14,
    color: '#1f2937',
    fontWeight: '500',
  },
  // Summary styles (matching PenjualanRincianScreen)
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#6b7280',
  },
  summaryValue: {
    fontSize: 14,
    color: '#1f2937',
    fontWeight: '500',
  },
  summaryLabelBold: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1f2937',
  },
  summaryValueBold: {
    fontSize: 16,
    fontWeight: '700',
  },
  sisaPositive: {
    color: '#ef4444',
  },
  sisaZero: {
    color: '#10b981',
  },
  divider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 8,
  },
  // Action buttons container
  actionButtonsContainer: {
    flexDirection: 'row',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 16,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    gap: 8,
  },
  printButton: {
    backgroundColor: '#3b82f6',
  },
  invoicePdfButton: {
    backgroundColor: '#dc2626',
  },
  saveButton: {
    backgroundColor: '#10b981',
  },
  saveButtonDisabled: {
    backgroundColor: '#9ca3af',
  },
  actionButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  bottomSpacer: {
    height: 24,
  },
});
