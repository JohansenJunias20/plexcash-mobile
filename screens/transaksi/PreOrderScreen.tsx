import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  ScrollView,
  FlatList,
  TextInput,
  Modal,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import moment from 'moment';
import DateTimePicker, { DateTimePickerEvent } from '../../components/AppDateTimePicker';
import { API_BASE_URL } from '../../services/api';
import { getTokenAuth } from '../../services/token';
import SearchSupplierModal, { SupplierItem } from '../../components/pembelian/SearchSupplierModal';
import SearchBarangModal, { BarangItem } from '../../components/SearchBarangModal';
import AttachmentUploader, { DriveFile } from '../../components/AttachmentUploader';
import KartuStokModal from '../../components/KartuStokModal';
import EkspedisiPickerModal, { EkspedisiItem, fetchEkspedisiList } from '../../components/EkspedisiPickerModal';
import PreOrderDpPickerModal, { DPTautan, dpKey, dpLabel, formatRp } from '../../components/PreOrderDpPickerModal';
import PreOrderDpBaruModal, { DpBaru } from '../../components/PreOrderDpBaruModal';
import { useAuth } from '../../context/AuthContext';
import { useAccess } from '../../context/AccessContext';
import { widenFiltersForTargetPreOrder } from '../../utils/preorderNavigationHelper';

// Sama dengan CustomDrawerContent: akun admin selalu boleh
const ADMIN_EMAILS = ['johansen.junias17@gmail.com'];
const truthyAccess = (val: any): boolean => {
  if (val === undefined || val === null || val === false || val === 0 || val === '0' || val === '') return false;
  if (typeof val === 'string' && val.toLowerCase() === 'false') return false;
  return !!val;
};

interface PreOrderItem {
  id_masterbarang: number;
  nama: string;
  qty: number;
  harga: number;
  merk: string;
  satuan: string;
  sku?: string;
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
  status?: string;
  ekspedisi?: string; // nama ekspedisi digabung koma (dari server)
  ekspedisi_ids?: number[];
  dp_list?: DPTautan[]; // DP Beli & DP Beli Valas yang tertaut ke PO ini
  dp_total?: number;
  dp_terpakai?: number;
  dp_sisa?: number;
}

interface FilterState {
  dateFrom: string;
  dateTo: string;
  status: 'all' | 'pending' | 'converted' | 'merged';
  supplierId: number | null;
  ekspedisiId: number | null;
}

export const getPreOrderStatus = (po: PreOrderData): 'pending' | 'converted' | 'merged' => {
  if (po.id_pembelian || po.status === 'converted') {
    return 'converted';
  }
  if (po.merged_into_id || po.status === 'merged' || po.status === 'merge') {
    return 'merged';
  }
  return 'pending';
};

export default function PreOrderScreen() {
  const navigation = useNavigation();
  const route = useRoute();

  const [preOrders, setPreOrders] = useState<PreOrderData[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showDialog, setShowDialog] = useState(false);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [showBarangModal, setShowBarangModal] = useState(false);
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [selectedPreOrders, setSelectedPreOrders] = useState<number[]>([]);
  const [showTanggalPOPicker, setShowTanggalPOPicker] = useState(false);
  const [showPerkiraanSampaiPicker, setShowPerkiraanSampaiPicker] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [isGDriveConnected, setIsGDriveConnected] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<DriveFile[]>([]);

  // Ketuk nama barang di item PO: buka Kartu Stok barang itu (tanpa pindah layar, isian PO tidak hilang)
  const [kartuStokItem, setKartuStokItem] = useState<{ id: number; nama: string } | null>(null);
  const [currentPreOrder, setCurrentPreOrder] = useState<PreOrderData>({
    tanggal_po: moment().format('YYYY-MM-DDTHH:mm:ss'),
    tanggal_perkiraan_sampai: moment().add(7, 'days').format('YYYY-MM-DD'),
    id_supplier: 0,
    notes: '',
    items: [],
  });

  const [filters, setFilters] = useState<FilterState>({
    dateFrom: moment().subtract(2, 'months').format('YYYY-MM-DD'),
    dateTo: moment().add(2, 'months').format('YYYY-MM-DD'),
    status: 'all',
    supplierId: null,
    ekspedisiId: null,
  });

  const [tempFilters, setTempFilters] = useState<FilterState>({
    dateFrom: '',
    dateTo: '',
    status: 'all',
    supplierId: null,
    ekspedisiId: null,
  });

  // Master ekspedisi + pemilih (untuk form PO dan filter)
  const [ekspedisiList, setEkspedisiList] = useState<EkspedisiItem[]>([]);
  const [ekspedisiPicker, setEkspedisiPicker] = useState<'form' | 'filter' | 'bulk' | null>(null);

  // Pemilih DP Beli / DP Beli Valas yang ditautkan ke PO
  const [showDpPicker, setShowDpPicker] = useState(false);

  // Buat DP baru langsung dari form PO (menu DP Beli / Konversi Valas + aksi buat)
  const { user } = useAuth();
  const { access, role } = useAccess();
  const accessAny = access as any;
  const isAdminRole = ADMIN_EMAILS.includes((user as any)?.email) || role === 'admin';
  const canAccess = (val: any) => isAdminRole || truthyAccess(val);
  const canCreateAction = isAdminRole || truthyAccess(accessAny?.actions?.create);
  const canBuatDpBeli = canCreateAction && canAccess(accessAny?.transaksi?.pembelian?.dp_beli);
  const canBuatDpValas = canCreateAction && canAccess(accessAny?.transaksi?.konversi_valas);
  const [dpBaruMode, setDpBaruMode] = useState<'dpbeli' | 'valas' | null>(null);

  // Edit massal: hanya field yang dicentang yang dikirim ke server
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkSupplierModal, setBulkSupplierModal] = useState(false);
  const [bulkPicker, setBulkPicker] = useState<'po' | 'sampai' | null>(null);
  const [bulkForm, setBulkForm] = useState({
    useSupplier: false,
    supplierId: 0,
    supplierNama: '',
    useEkspedisi: false,
    ekspedisiIds: [] as number[],
    useTanggalPo: false,
    tanggalPo: moment().format('YYYY-MM-DDTHH:mm:ss'),
    useTanggalSampai: false,
    tanggalSampai: moment().add(7, 'days').format('YYYY-MM-DD'),
  });

  const [showFilterDateFromPicker, setShowFilterDateFromPicker] = useState(false);
  const [showFilterDateToPicker, setShowFilterDateToPicker] = useState(false);
  const [showFilterSupplierModal, setShowFilterSupplierModal] = useState(false);

  const handleOpenFilter = () => {
    setTempFilters(filters);
    setShowFilterModal(true);
  };

  const handleApplyFilter = () => {
    setFilters(tempFilters);
    setShowFilterModal(false);
  };

  const handleResetFilter = () => {
    setTempFilters({
      dateFrom: '',
      dateTo: '',
      status: 'all',
      supplierId: null,
      ekspedisiId: null,
    });
  };

  const handleSelectFilterSupplier = (supplier: SupplierItem) => {
    setTempFilters({
      ...tempFilters,
      supplierId: supplier.id,
    });
    setShowFilterSupplierModal(false);
  };

  const handleFilterDateFromChange = (_: DateTimePickerEvent, selectedDate?: Date) => {
    setShowFilterDateFromPicker(false);
    if (selectedDate) {
      setTempFilters({
        ...tempFilters,
        dateFrom: moment(selectedDate).format('YYYY-MM-DD'),
      });
    }
  };

  const handleFilterDateToChange = (_: DateTimePickerEvent, selectedDate?: Date) => {
    setShowFilterDateToPicker(false);
    if (selectedDate) {
      setTempFilters({
        ...tempFilters,
        dateTo: moment(selectedDate).format('YYYY-MM-DD'),
      });
    }
  };

  useEffect(() => {
    fetchPreOrders();
    fetchSuppliers();
    fetchEkspedisiList().then(setEkspedisiList).catch(() => { });
  }, []);

  useEffect(() => {
    const checkGDriveStatus = async () => {
      try {
        const token = await getTokenAuth();
        const res = await fetch(`${API_BASE_URL}/google-drive/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        setIsGDriveConnected(!!data.connected);
      } catch (e) {
        console.error('Failed to check Google Drive status:', e);
      }
    };
    checkGDriveStatus();
  }, []);

  // Handle new item from BarangEdit screen
  useEffect(() => {
    const params = route.params as any;
    if (params?.newBarang) {
      const item = params.newBarang;
      const newPreOrderItem: PreOrderItem = {
        id_masterbarang: item.id || 0,
        nama: item.nama || '',
        qty: 1,
        harga: item.hargabeli || item.hargajual || 0,
        merk: item.merk || '',
        satuan: item.satuan || 'pcs',
        sku: item.sku || '',
      };
      
      setCurrentPreOrder(prev => ({
        ...prev,
        items: [...prev.items, newPreOrderItem]
      }));
      
      setShowDialog(true);
      
      // Clear param
      navigation.setParams({ newBarang: undefined } as any);
    }
  }, [route.params]);

  // Handle transfer data from PesanBarang screen
  useEffect(() => {
    const params = route.params as any;
    if (params?.transferData) {
      const { items, supplierId, supplierName } = params.transferData;

      // Convert transfer items to PreOrderItems
      const preOrderItems: PreOrderItem[] = items.map((item: any) => ({
        id_masterbarang: item.id,
        nama: item.nama,
        qty: item.qty_to_order || 1,
        harga: 0, // Will be filled by user
        merk: item.merk || '',
        satuan: 'pcs',
        sku: item.sku || '',
      }));

      // Set current pre-order with transferred data
      setCurrentPreOrder({
        tanggal_po: moment().format('YYYY-MM-DDTHH:mm:ss'),
        tanggal_perkiraan_sampai: moment().add(7, 'days').format('YYYY-MM-DD'),
        id_supplier: supplierId,
        supplier_nama: supplierName,
        notes: 'Transferred from Pesan Barang',
        items: preOrderItems,
      });

      // Open the dialog
      setShowDialog(true);

      // Clear the transfer data from params
      navigation.setParams({ transferData: undefined } as any);
    }
  }, [route.params]);

  const fetchPreOrders = async (): Promise<PreOrderData[] | null> => {
    try {
      setLoading(true);
      const token = await getTokenAuth();

      const response = await fetch(`${API_BASE_URL}/api/preorder`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
        },
      });

      const data = await response.json();

      if (data.status) {
        const list: PreOrderData[] = data.data || [];
        setPreOrders(list);
        return list;
      } else {
        Alert.alert('Error', data.reason || 'Failed to load pre-orders');
      }
    } catch (error) {
      console.error('Error fetching pre-orders:', error);
      Alert.alert('Error', 'Failed to load pre-orders');
    } finally {
      setLoading(false);
    }
    return null;
  };

  // Dibuka dari layar lain (mis. daftar Pre Order pending di Master Barang): langsung tampilkan PO tsb
  const openPoReqRef = useRef(0);
  useEffect(() => {
    const poId = Number((route.params as any)?.openPoId);
    if (!poId) return;
    navigation.setParams({ openPoId: undefined } as any);
    const requestId = ++openPoReqRef.current;
    (async () => {
      const list = await fetchPreOrders();
      if (requestId !== openPoReqRef.current) return; // ada permintaan buka PO yang lebih baru
      const found = (list || []).find(po => po.id === poId);
      if (found) {
        setFilters(prev => widenFiltersForTargetPreOrder(prev, found));
        setCurrentPreOrder(found);
        setPendingAttachments([]);
        setShowDialog(true);
      } else if (list) {
        Alert.alert('Info', `Pre Order #${poId} tidak ditemukan`);
      }
    })();
  }, [route.params]);

  const fetchSuppliers = async () => {
    try {
      const token = await getTokenAuth();
      
      const response = await fetch(`${API_BASE_URL}/get/supplier`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
        },
      });

      const data = await response.json();
      
      if (data.status && Array.isArray(data.data)) {
        setSuppliers(data.data);
      }
    } catch (error) {
      console.error('Error fetching suppliers:', error);
    }
  };

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchPreOrders();
    setRefreshing(false);
  }, []);

  const getFilteredPreOrders = () => {
    return preOrders.filter(po => {
      // Filter by date range
      if (filters.dateFrom) {
        const poDate = moment(po.tanggal_po);
        const filterDate = moment(filters.dateFrom);
        if (poDate.isBefore(filterDate)) return false;
      }
      if (filters.dateTo) {
        const poDate = moment(po.tanggal_po);
        const filterDate = moment(filters.dateTo);
        if (poDate.isAfter(filterDate)) return false;
      }

      // Filter by status
      if (filters.status !== 'all') {
        const poStatus = getPreOrderStatus(po);
        if (poStatus !== filters.status) return false;
      }

      // Filter by supplier
      if (filters.supplierId !== null) {
        if (po.id_supplier !== filters.supplierId) return false;
      }

      // Filter by ekspedisi (PO yang memakai ekspedisi tsb, salah satu dari banyak)
      if (filters.ekspedisiId !== null) {
        if (!(po.ekspedisi_ids || []).includes(filters.ekspedisiId)) return false;
      }

      return true;
    });
  };

  const handleAddItem = () => {
    setShowBarangModal(true);
  };

  const handleRemoveItem = (index: number) => {
    setCurrentPreOrder({
      ...currentPreOrder,
      items: currentPreOrder.items.filter((_, i) => i !== index),
    });
  };

  const handleUpdateItemQty = (index: number, qty: number) => {
    setCurrentPreOrder({
      ...currentPreOrder,
      items: currentPreOrder.items.map((item, i) =>
        i === index ? { ...item, qty } : item
      ),
    });
  };

  const handleUpdateItemPrice = (index: number, harga: number) => {
    setCurrentPreOrder({
      ...currentPreOrder,
      items: currentPreOrder.items.map((item, i) =>
        i === index ? { ...item, harga } : item
      ),
    });
  };

  const handleSelectSupplier = (supplier: SupplierItem) => {
    // DP tertaut harus satu supplier dengan PO: ganti supplier = lepas semua tautan DP
    const gantiSupplier =
      currentPreOrder.id_supplier !== supplier.id && (currentPreOrder.dp_list || []).length > 0;
    setCurrentPreOrder({
      ...currentPreOrder,
      id_supplier: supplier.id,
      supplier_nama: supplier.nama,
      ...(currentPreOrder.id_supplier !== supplier.id ? { dp_list: [] } : {}),
    });
    setShowSupplierModal(false);
    if (gantiSupplier) {
      Alert.alert('Info', 'Supplier diganti, tautan DP dilepas (DP harus milik supplier yang sama)');
    }
  };

  const handleOpenDpPicker = () => {
    if (!currentPreOrder.id_supplier) {
      Alert.alert('Validasi', 'Pilih supplier terlebih dahulu');
      return;
    }
    setShowDpPicker(true);
  };

  const handleRemoveDp = (d: DPTautan) => {
    setCurrentPreOrder({
      ...currentPreOrder,
      dp_list: (currentPreOrder.dp_list || []).filter(x => dpKey(x) !== dpKey(d)),
    });
  };

  const handleSelectBarang = (items: BarangItem[]) => {
    const newItems: PreOrderItem[] = items.map(item => ({
      id_masterbarang: item.id,
      nama: item.nama,
      qty: 1,
      harga: (item as any).hargabeli || 0,
      merk: item.merk || '',
      satuan: item.satuan || 'pcs',
      sku: item.sku || '',
    }));

    setCurrentPreOrder({
      ...currentPreOrder,
      items: [...currentPreOrder.items, ...newItems],
    });
    setShowBarangModal(false);
  };

  const handleSavePreOrder = async () => {
    if (!currentPreOrder.id_supplier) {
      Alert.alert('Validasi', 'Silakan pilih supplier');
      return;
    }
    if (currentPreOrder.items.length === 0) {
      Alert.alert('Validasi', 'Silakan tambahkan minimal 1 item');
      return;
    }

    try {
      setLoading(true);
      const token = await getTokenAuth();
      const method = currentPreOrder.id ? 'PATCH' : 'POST';
      const url = currentPreOrder.id
        ? `${API_BASE_URL}/api/preorder/${currentPreOrder.id}`
        : `${API_BASE_URL}/api/preorder`;

      const response = await fetch(url, {
        method,
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...currentPreOrder,
          dp_links: (currentPreOrder.dp_list || []).map(d => ({ source_type: d.source_type, id: d.id })),
        }),
      });

      const data = await response.json();

      if (data.status) {
        const preorderId = currentPreOrder.id || data.id;

        // Link pending Google Drive attachments (matches web PreOrder.tsx)
        if (pendingAttachments.length > 0 && preorderId) {
          try {
            await fetch(`${API_BASE_URL}/google-drive/link-attachments`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                type: 'preorder',
                transaction_id: preorderId,
                files: pendingAttachments,
              }),
            });
            setPendingAttachments([]);
          } catch (e) {
            console.error('Failed to link attachments:', e);
          }
        }

        Alert.alert('Sukses', 'Pre-order berhasil disimpan');
        setShowDialog(false);
        resetCurrentPreOrder();
        fetchPreOrders();
      } else {
        Alert.alert('Error', data.reason || 'Gagal menyimpan pre-order');
      }
    } catch (error) {
      console.error('Error saving pre-order:', error);
      Alert.alert('Error', 'Gagal menyimpan pre-order');
    } finally {
      setLoading(false);
    }
  };

  const handleDeletePreOrder = async (preOrder: PreOrderData) => {
    if (!preOrder.id) {
      Alert.alert('Error', 'Cannot delete pre-order without ID');
      return;
    }

    const poStatus = getPreOrderStatus(preOrder);
    if (poStatus === 'converted') {
      Alert.alert('Error', 'Tidak dapat menghapus pre-order yang sudah dikonversi ke pembelian');
      return;
    }
    if (poStatus === 'merged') {
      Alert.alert(
        'Error',
        preOrder.merged_into_id
          ? `Tidak dapat menghapus pre-order yang sudah di-merge ke PO #${preOrder.merged_into_id}`
          : 'Tidak dapat menghapus pre-order yang sudah di-merge'
      );
      return;
    }

    if ((preOrder.dp_list || []).length > 0) {
      Alert.alert('Error', 'Pre-order masih tertaut DP. Buka Edit lalu lepas tautan DP terlebih dahulu.');
      return;
    }

    Alert.alert(
      'Konfirmasi',
      'Apakah Anda yakin ingin menghapus pre-order ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true);
              const token = await getTokenAuth();

              const response = await fetch(`${API_BASE_URL}/api/preorder/${preOrder.id}`, {
                method: 'DELETE',
                headers: {
                  'Authorization': `Bearer ${token}`,
                  'Accept': 'application/json',
                },
              });

              const data = await response.json();

              if (data.status) {
                Alert.alert('Sukses', 'Pre-order berhasil dihapus');
                fetchPreOrders();
              } else {
                Alert.alert('Error', data.reason || 'Gagal menghapus pre-order');
              }
            } catch (error) {
              console.error('Error deleting pre-order:', error);
              Alert.alert('Error', 'Gagal menghapus pre-order');
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  const resetCurrentPreOrder = () => {
    setCurrentPreOrder({
      tanggal_po: moment().format('YYYY-MM-DDTHH:mm:ss'),
      tanggal_perkiraan_sampai: moment().add(7, 'days').format('YYYY-MM-DD'),
      id_supplier: 0,
      notes: '',
      items: [],
    });
    setPendingAttachments([]);
  };

  const handleTanggalPOChange = (_: DateTimePickerEvent, selectedDate?: Date) => {
    setShowTanggalPOPicker(false);
    if (selectedDate) {
      setCurrentPreOrder({
        ...currentPreOrder,
        tanggal_po: moment(selectedDate).format('YYYY-MM-DDTHH:mm:ss'),
      });
    }
  };

  const handlePerkiraanSampaiChange = (_: DateTimePickerEvent, selectedDate?: Date) => {
    setShowPerkiraanSampaiPicker(false);
    if (selectedDate) {
      setCurrentPreOrder({
        ...currentPreOrder,
        tanggal_perkiraan_sampai: moment(selectedDate).format('YYYY-MM-DD'),
      });
    }
  };

  const handleShortcutDays = (days: number) => {
    const poDate = moment();
    const arrivalDate = moment().add(days, 'days');
    setCurrentPreOrder({
      ...currentPreOrder,
      tanggal_po: poDate.format('YYYY-MM-DDTHH:mm:ss'),
      tanggal_perkiraan_sampai: arrivalDate.format('YYYY-MM-DD'),
    });
  };

  const getSelectedShortcutDays = () => {
    const poDate = moment(currentPreOrder.tanggal_po).startOf('day');
    const arrivalDate = moment(currentPreOrder.tanggal_perkiraan_sampai).startOf('day');
    return arrivalDate.diff(poDate, 'days');
  };

  const handleNewPreOrder = () => {
    resetCurrentPreOrder();
    setShowDialog(true);
  };

  const handleEditPreOrder = (preOrder: PreOrderData) => {
    setCurrentPreOrder(preOrder);
    setPendingAttachments([]);
    setShowDialog(true);
  };

  // Buat Pre Order baru memakai PO ini sebagai template: supplier, ekspedisi, catatan, dan barang disalin.
  // Tanggal dimulai dari hari ini (dengan jeda estimasi yang sama). DP & lampiran TIDAK disalin
  // (1 DP hanya boleh tertaut ke 1 PO); status konversi/merge juga tidak ikut.
  const handleDuplicatePreOrder = (po: PreOrderData) => {
    const lamaHari = moment(po.tanggal_perkiraan_sampai).startOf('day').diff(moment(po.tanggal_po).startOf('day'), 'days');
    setCurrentPreOrder({
      tanggal_po: moment().format('YYYY-MM-DDTHH:mm:ss'),
      tanggal_perkiraan_sampai: moment().add(lamaHari > 0 ? lamaHari : 7, 'days').format('YYYY-MM-DD'),
      id_supplier: po.id_supplier,
      supplier_nama: po.supplier_nama,
      notes: po.notes || '',
      ekspedisi_ids: [...(po.ekspedisi_ids || [])],
      dp_list: [],
      items: (po.items || []).map((it: any) => {
        const { id, id_preorder, ...rest } = it;
        return { ...rest };
      }),
    });
    setPendingAttachments([]);
    setShowDialog(true);
    Alert.alert('Template PO', `Pre Order baru dibuat dari template PO #${po.id}. Periksa tanggal & barang lalu Simpan.`);
  };

  // DP baru sudah tersimpan di server: ambil datanya lalu tautkan ke form PO (tersimpan saat PO disimpan)
  const handleDpBaruCreated = async (dp: DpBaru) => {
    setDpBaruMode(null);
    const po = currentPreOrder;
    try {
      const token = await getTokenAuth();
      const response = await fetch(
        `${API_BASE_URL}/api/preorder-dp/tersedia?id_supplier=${po.id_supplier}&id_preorder=${po.id || 0}`,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );
      const data = await response.json();
      const found: DPTautan | undefined = (data.data || []).find(
        (d: DPTautan) => d.source_type === dp.source_type && d.id === dp.id
      );
      if (data.status && found) {
        // functional update + cek supplier agar tidak menimpa form yang sudah berubah
        setCurrentPreOrder(prev =>
          prev.id_supplier !== po.id_supplier
            ? prev
            : { ...prev, dp_list: [...(prev.dp_list || []).filter(x => dpKey(x) !== dpKey(found)), found] }
        );
      } else {
        Alert.alert('Perhatian', 'DP tersimpan, tetapi gagal menautkan otomatis. Gunakan tombol Tautkan DP.');
      }
    } catch (e) {
      console.error('Error menautkan DP baru:', e);
      Alert.alert('Perhatian', 'DP tersimpan, tetapi gagal menautkan otomatis. Gunakan tombol Tautkan DP.');
    }
  };

  const toggleSelectPreOrder = (index: number) => {
    if (selectedPreOrders.includes(index)) {
      setSelectedPreOrders(selectedPreOrders.filter(i => i !== index));
    } else {
      setSelectedPreOrders([...selectedPreOrders, index]);
    }
  };

  const handleConvertToPembelian = () => {
    if (selectedPreOrders.length === 0) {
      Alert.alert('Info', 'Silakan pilih minimal 1 pre-order');
      return;
    }

    const filteredPreOrders = getFilteredPreOrders();
    const selectedPOs = selectedPreOrders
      .map(idx => filteredPreOrders[idx])
      .filter(po => po !== undefined);

    if (selectedPOs.length === 0) {
      Alert.alert('Error', 'Selected pre-orders not found');
      return;
    }

    // Check if all selected pre-orders have the same supplier
    const firstSupplierId = selectedPOs[0].id_supplier;
    const allSameSupplierId = selectedPOs.every(po => po.id_supplier === firstSupplierId);

    if (!allSameSupplierId) {
      Alert.alert('Error', 'Semua pre-order harus memiliki supplier yang sama');
      return;
    }

    // Pre order yang digabung ke satu pembelian harus memakai ekspedisi yang sama (terbind)
    const ekspKey = (po: PreOrderData) => [...(po.ekspedisi_ids || [])].sort((a, b) => a - b).join(',');
    if (!selectedPOs.every(po => ekspKey(po) === ekspKey(selectedPOs[0]))) {
      Alert.alert('Error', 'Semua pre-order harus memiliki ekspedisi yang sama');
      return;
    }

    // Validate that none of the selected pre-orders are already converted or merged
    const hasConverted = selectedPOs.some(po => getPreOrderStatus(po) === 'converted');
    if (hasConverted) {
      Alert.alert('Error', 'Beberapa pre-order yang dipilih sudah dikonversi ke pembelian');
      return;
    }

    const hasMerged = selectedPOs.some(po => getPreOrderStatus(po) === 'merged');
    if (hasMerged) {
      Alert.alert('Error', 'Beberapa pre-order yang dipilih sudah di-merge ke PO lain');
      return;
    }

    // Navigate to PembelianTambah with pre-order IDs
    const poIds = selectedPOs.map(po => po.id).join(',');
    (navigation as any).navigate('PembelianTambah', { po_ids: poIds });
  };

  const handleOpenBulkEdit = () => {
    if (selectedPreOrders.length === 0) {
      Alert.alert('Info', 'Silakan pilih minimal 1 pre-order');
      return;
    }
    setBulkForm({
      useSupplier: false,
      supplierId: 0,
      supplierNama: '',
      useEkspedisi: false,
      ekspedisiIds: [],
      useTanggalPo: false,
      tanggalPo: moment().format('YYYY-MM-DDTHH:mm:ss'),
      useTanggalSampai: false,
      tanggalSampai: moment().add(7, 'days').format('YYYY-MM-DD'),
    });
    setBulkPicker(null);
    setShowBulkEdit(true);
  };

  const handleSaveBulkEdit = async () => {
    const filteredPreOrders = getFilteredPreOrders();
    const selectedPOs = selectedPreOrders
      .map(idx => filteredPreOrders[idx])
      .filter(po => po !== undefined && !!po.id);
    if (selectedPOs.length === 0) {
      Alert.alert('Error', 'Pre-order terpilih tidak ditemukan');
      return;
    }

    const body: any = { ids: selectedPOs.map(po => po.id) };
    if (bulkForm.useSupplier) {
      if (!bulkForm.supplierId) {
        Alert.alert('Validasi', 'Silakan pilih supplier');
        return;
      }
      body.id_supplier = bulkForm.supplierId;
    }
    if (bulkForm.useEkspedisi) body.ekspedisi_ids = bulkForm.ekspedisiIds;
    if (bulkForm.useTanggalPo) body.tanggal_po = bulkForm.tanggalPo;
    if (bulkForm.useTanggalSampai) body.tanggal_perkiraan_sampai = bulkForm.tanggalSampai;
    if (Object.keys(body).length === 1) {
      Alert.alert('Validasi', 'Centang minimal satu field yang akan diubah');
      return;
    }

    Alert.alert(
      'Edit Massal',
      `Ubah ${selectedPOs.length} pre-order sekaligus?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ubah',
          onPress: async () => {
            try {
              setBulkSaving(true);
              const token = await getTokenAuth();
              const response = await fetch(`${API_BASE_URL}/api/preorder/bulk-update`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${token}`,
                  'Accept': 'application/json',
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
              });
              const data = await response.json();
              if (data.status) {
                Alert.alert('Sukses', `${selectedPOs.length} pre-order berhasil diubah`);
                setShowBulkEdit(false);
                setSelectedPreOrders([]);
                fetchPreOrders();
              } else {
                Alert.alert('Error', typeof data.reason === 'string' ? data.reason : 'Gagal edit massal pre-order');
              }
            } catch (error) {
              console.error('Error bulk editing pre-orders:', error);
              Alert.alert('Error', 'Gagal edit massal pre-order');
            } finally {
              setBulkSaving(false);
            }
          },
        },
      ]
    );
  };

  const renderBulkCheck = (checked: boolean, label: string, onToggle: () => void) => (
    <TouchableOpacity style={styles.bulkCheckRow} onPress={onToggle} activeOpacity={0.7}>
      <View style={[styles.checkbox, checked && styles.checkboxSelected]}>
        {checked && <Ionicons name="checkmark" size={16} color="white" />}
      </View>
      <Text style={styles.formLabel}>{label}</Text>
    </TouchableOpacity>
  );

  const renderPreOrderItem = ({ item, index }: { item: PreOrderData; index: number }) => {
    const isSelected = selectedPreOrders.includes(index);
    const poStatus = getPreOrderStatus(item);
    const isConverted = poStatus === 'converted';
    const isMerged = poStatus === 'merged';
    const isLocked = isConverted || isMerged;

    let statusText = 'Pending';
    let statusColor = '#f59e0b'; // Amber

    if (isConverted) {
      statusText = 'Converted';
      statusColor = '#10b981'; // Green
    } else if (isMerged) {
      statusText = 'Merged';
      statusColor = '#8b5cf6'; // Purple
    }

    return (
      <TouchableOpacity
        style={[styles.preOrderCard, isSelected && styles.preOrderCardSelected]}
        onPress={() => toggleSelectPreOrder(index)}
        onLongPress={() => handleEditPreOrder(item)}
      >
        <View style={styles.preOrderHeader}>
          <View style={styles.preOrderHeaderLeft}>
            <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
              {isSelected && <Ionicons name="checkmark" size={16} color="white" />}
            </View>
            <View>
              <Text style={styles.preOrderId}>PO #{item.id}</Text>
              <Text style={styles.preOrderDate}>
                {moment(item.tanggal_po).format('DD/MM/YYYY HH:mm')}
              </Text>
            </View>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
            <Text style={styles.statusText}>{statusText}</Text>
          </View>
        </View>

        <View style={styles.preOrderBody}>
          <View style={styles.infoRow}>
            <Ionicons name="business-outline" size={16} color="#6B7280" />
            <Text style={styles.infoText}>{item.supplier_nama || 'Unknown Supplier'}</Text>
          </View>
          {item.ekspedisi ? (
            <View style={styles.infoRow}>
              <Ionicons name="bus-outline" size={16} color="#6B7280" />
              <Text style={styles.infoText}>{item.ekspedisi}</Text>
            </View>
          ) : null}
          <View style={styles.infoRow}>
            <Ionicons name="calendar-outline" size={16} color="#6B7280" />
            <Text style={styles.infoText}>
              Est. Arrival: {moment(item.tanggal_perkiraan_sampai).format('DD/MM/YYYY')}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="cube-outline" size={16} color="#6B7280" />
            <Text style={styles.infoText}>{item.items.length} item(s)</Text>
          </View>
          {(item.dp_list || []).length > 0 ? (
            <View style={styles.infoRow}>
              <Ionicons name="cash-outline" size={16} color="#6B7280" />
              <Text style={styles.infoText}>
                DP: {formatRp(item.dp_total || 0)} ({(item.dp_list || []).length} DP)
              </Text>
            </View>
          ) : null}
          {item.merged_into_id ? (
            <View style={styles.infoRow}>
              <Ionicons name="git-merge-outline" size={16} color="#8b5cf6" />
              <Text style={[styles.infoText, { color: '#8b5cf6', fontWeight: '500' }]}>
                Merged ke PO #{item.merged_into_id}
              </Text>
            </View>
          ) : null}
          {item.notes ? (
            <View style={styles.infoRow}>
              <Ionicons name="document-text-outline" size={16} color="#6B7280" />
              <Text style={styles.infoText} numberOfLines={1}>{item.notes}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.preOrderActions}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => handleEditPreOrder(item)}
          >
            <Ionicons name="create-outline" size={20} color="#3b82f6" />
            <Text style={styles.actionButtonText}>Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => handleDuplicatePreOrder(item)}
          >
            <Ionicons name="copy-outline" size={20} color="#0ea5e9" />
            <Text style={styles.actionButtonText}>Template</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionButton, isLocked && styles.actionButtonDisabled]}
            onPress={() => handleDeletePreOrder(item)}
            disabled={isLocked}
          >
            <Ionicons
              name="trash-outline"
              size={20}
              color={isLocked ? '#9CA3AF' : '#ef4444'}
            />
            <Text style={[
              styles.actionButtonText,
              isLocked && styles.actionButtonTextDisabled
            ]}>
              Hapus
            </Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  const filteredPreOrders = getFilteredPreOrders();
  const activeFilterCount =
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.status !== 'all' ? 1 : 0) +
    (filters.supplierId !== null ? 1 : 0) +
    (filters.ekspedisiId !== null ? 1 : 0);

  if (loading && preOrders.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f59e0b" />
        <Text style={styles.loadingText}>Memuat data...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.menuButton}
          onPress={() => (navigation as any).openDrawer()}
        >
          <Ionicons name="menu" size={24} color="#111827" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Pre Order</Text>
        <TouchableOpacity
          style={styles.filterButton}
          onPress={handleOpenFilter}
        >
          <Ionicons name="filter" size={24} color="#111827" />
          {activeFilterCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionBar}>
        <TouchableOpacity
          style={styles.primaryButton}
          onPress={handleNewPreOrder}
        >
          <Ionicons name="add-circle-outline" size={20} color="white" />
          <Text style={styles.primaryButtonText}>Buat Pre Order</Text>
        </TouchableOpacity>
        {selectedPreOrders.length > 0 && (
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handleOpenBulkEdit}
          >
            <Ionicons name="create-outline" size={20} color="#f59e0b" />
            <Text style={styles.secondaryButtonText}>
              Edit ({selectedPreOrders.length})
            </Text>
          </TouchableOpacity>
        )}
        {selectedPreOrders.length > 0 && (
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handleConvertToPembelian}
          >
            <Ionicons name="arrow-forward-outline" size={20} color="#f59e0b" />
            <Text style={styles.secondaryButtonText}>
              Convert ({selectedPreOrders.length})
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Pre-orders List */}
      <FlatList
        data={filteredPreOrders}
        keyExtractor={(item, index) => `${item.id || index}`}
        renderItem={renderPreOrderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#f59e0b']}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="document-text-outline" size={64} color="#D1D5DB" />
            <Text style={styles.emptyText}>Tidak ada pre-order</Text>
            <Text style={styles.emptySubtext}>
              Buat pre-order baru dengan menekan tombol di atas
            </Text>
          </View>
        }
      />

      {/* Create/Edit Pre Order Dialog */}
      <Modal
        visible={showDialog}
        animationType="slide"
        transparent
        onRequestClose={() => setShowDialog(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {currentPreOrder.id ? 'Edit Pre Order' : 'Buat Pre Order'}
              </Text>
              <TouchableOpacity onPress={() => setShowDialog(false)}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalContent}>
              {/* Supplier Selection */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Supplier *</Text>
                <TouchableOpacity
                  style={styles.selectButton}
                  onPress={() => setShowSupplierModal(true)}
                >
                  <Text style={[
                    styles.selectButtonText,
                    !currentPreOrder.supplier_nama && styles.selectButtonPlaceholder
                  ]}>
                    {currentPreOrder.supplier_nama || 'Pilih Supplier'}
                  </Text>
                  <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
                </TouchableOpacity>
              </View>

              {/* Ekspedisi (boleh lebih dari satu; terkunci bila PO sudah dikonversi ke pembelian) */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Ekspedisi</Text>
                <TouchableOpacity
                  style={[styles.selectButton, currentPreOrder.id_pembelian ? { opacity: 0.6 } : null]}
                  disabled={!!currentPreOrder.id_pembelian}
                  onPress={() => setEkspedisiPicker('form')}
                >
                  <Text style={[
                    styles.selectButtonText,
                    !(currentPreOrder.ekspedisi_ids || []).length && styles.selectButtonPlaceholder
                  ]}>
                    {(currentPreOrder.ekspedisi_ids || []).length
                      ? (currentPreOrder.ekspedisi_ids || [])
                        .map(id => ekspedisiList.find(e => e.id === id)?.nama || `Ekspedisi #${id}`)
                        .join(', ')
                      : 'Pilih Ekspedisi (boleh lebih dari satu)'}
                  </Text>
                  <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
                </TouchableOpacity>
                {currentPreOrder.id_pembelian ? (
                  <Text style={{ fontSize: 12, color: '#6B7280', marginTop: 4 }}>
                    Terkunci: PO sudah dikonversi ke Pembelian #{currentPreOrder.id_pembelian}
                  </Text>
                ) : null}
              </View>

              {/* PO Date */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Tanggal PO</Text>
                <TouchableOpacity
                  style={styles.datePickerButton}
                  onPress={() => setShowTanggalPOPicker(true)}
                >
                  <Ionicons name="calendar-outline" size={18} color="#6B7280" />
                  <Text style={styles.datePickerText}>
                    {moment(currentPreOrder.tanggal_po).format('DD/MM/YYYY HH:mm')}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                </TouchableOpacity>
                {showTanggalPOPicker && (
                  <DateTimePicker
                    value={new Date(currentPreOrder.tanggal_po)}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={handleTanggalPOChange}
                  />
                )}
              </View>

              {/* Est. Arrival Date */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Perkiraan Sampai</Text>
                <TouchableOpacity
                  style={styles.datePickerButton}
                  onPress={() => setShowPerkiraanSampaiPicker(true)}
                >
                  <Ionicons name="calendar-outline" size={18} color="#6B7280" />
                  <Text style={styles.datePickerText}>
                    {moment(currentPreOrder.tanggal_perkiraan_sampai).format('DD/MM/YYYY')}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                </TouchableOpacity>
                {showPerkiraanSampaiPicker && (
                  <DateTimePicker
                    value={new Date(currentPreOrder.tanggal_perkiraan_sampai)}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={handlePerkiraanSampaiChange}
                  />
                )}
              </View>

              {/* Shortcut Perkiraan Sampai */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Shortcut Perkiraan Sampai</Text>
                <View style={styles.shortcutChipRow}>
                  {[3, 7, 10, 14, 30, 40, 45, 60].map((days) => {
                    const isSelected = getSelectedShortcutDays() === days;
                    return (
                      <TouchableOpacity
                        key={days}
                        style={[
                          styles.shortcutChip,
                          isSelected && styles.shortcutChipSelected,
                        ]}
                        onPress={() => handleShortcutDays(days)}
                      >
                        <Text
                          style={[
                            styles.shortcutChipText,
                            isSelected && styles.shortcutChipTextSelected,
                          ]}
                        >
                          {days} Hari
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Notes */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Catatan</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={currentPreOrder.notes}
                  onChangeText={(text) => setCurrentPreOrder({ ...currentPreOrder, notes: text })}
                  placeholder="Tambahkan catatan..."
                  multiline
                  numberOfLines={3}
                />
              </View>

              {/* DP Beli / DP Beli Valas tertaut (hanya pencatatan, tidak mengubah saldo DP) */}
              <View style={styles.formGroup}>
                <View style={styles.itemsHeader}>
                  <Text style={styles.formLabel}>
                    DP Tertaut ({(currentPreOrder.dp_list || []).length})
                  </Text>
                  <TouchableOpacity style={styles.addItemButton} onPress={handleOpenDpPicker}>
                    <Ionicons name="add-circle" size={20} color="#f59e0b" />
                    <Text style={styles.addItemButtonText}>Tautkan DP</Text>
                  </TouchableOpacity>
                </View>
                {(canBuatDpBeli || canBuatDpValas) && (
                  <View style={{ flexDirection: 'row', gap: 16, marginBottom: 8 }}>
                    {canBuatDpBeli && (
                      <TouchableOpacity
                        style={styles.addItemButton}
                        onPress={() => {
                          if (!currentPreOrder.id_supplier) {
                            Alert.alert('Validasi', 'Pilih supplier terlebih dahulu');
                            return;
                          }
                          setDpBaruMode('dpbeli');
                        }}
                      >
                        <Ionicons name="add-circle-outline" size={20} color="#10b981" />
                        <Text style={[styles.addItemButtonText, { color: '#10b981' }]}>Buat DP Beli</Text>
                      </TouchableOpacity>
                    )}
                    {canBuatDpValas && (
                      <TouchableOpacity
                        style={styles.addItemButton}
                        onPress={() => {
                          if (!currentPreOrder.id_supplier) {
                            Alert.alert('Validasi', 'Pilih supplier terlebih dahulu');
                            return;
                          }
                          setDpBaruMode('valas');
                        }}
                      >
                        <Ionicons name="add-circle-outline" size={20} color="#10b981" />
                        <Text style={[styles.addItemButtonText, { color: '#10b981' }]}>Buat DP Valas</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {(currentPreOrder.dp_list || []).length === 0 ? (
                  <Text style={{ fontSize: 12, color: '#6B7280' }}>
                    Belum ada DP Beli / DP Beli Valas yang ditautkan ke Pre Order ini.
                  </Text>
                ) : (
                  <>
                    {(currentPreOrder.dp_list || []).map(d => (
                      <View key={dpKey(d)} style={styles.itemCard}>
                        <View style={styles.itemCardHeader}>
                          <Text style={styles.itemName} numberOfLines={1}>
                            {dpLabel(d)} • {moment(d.tanggal).format('DD/MM/YYYY')}
                          </Text>
                          <TouchableOpacity onPress={() => handleRemoveDp(d)} style={styles.itemDeleteButton}>
                            <Ionicons name="close-circle-outline" size={20} color="#ef4444" />
                          </TouchableOpacity>
                        </View>
                        <Text style={styles.itemSkuMerk}>
                          {formatRp(d.nilai)} • terpakai {formatRp(d.terpakai)} • sisa {formatRp(d.sisa)}
                          {d.source_type === 'valas_dp_pembelian' && d.kode_valas
                            ? ` • ${Number(d.jumlah_valas || 0).toLocaleString('id-ID', { maximumFractionDigits: 4 })} ${d.kode_valas}`
                            : ''}
                        </Text>
                        {d.keterangan ? <Text style={styles.itemSkuMerk} numberOfLines={1}>{d.keterangan}</Text> : null}
                      </View>
                    ))}
                    <Text style={{ fontSize: 13, fontWeight: '600', color: '#111827', marginTop: 4 }}>
                      Total DP: {formatRp((currentPreOrder.dp_list || []).reduce((s, d) => s + d.nilai, 0))}
                    </Text>
                  </>
                )}
              </View>

              {/* Items Section */}
              <View style={styles.formGroup}>
                <View style={styles.itemsHeader}>
                  <Text style={styles.formLabel}>
                    Items ({currentPreOrder.items.length})
                  </Text>
                  <TouchableOpacity
                    style={styles.addItemButton}
                    onPress={handleAddItem}
                  >
                    <Ionicons name="add-circle" size={20} color="#f59e0b" />
                    <Text style={styles.addItemButtonText}>Tambah</Text>
                  </TouchableOpacity>
                </View>

                {currentPreOrder.items.map((item, index) => (
                  <View key={index} style={styles.itemCard}>
                    <View style={styles.itemCardHeader}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.itemNameScroll}
                        contentContainerStyle={styles.itemNameScrollContent}
                      >
                        <TouchableOpacity onPress={() => setKartuStokItem({ id: item.id_masterbarang, nama: item.nama })} hitSlop={6}>
                          <Text style={[styles.itemName, { color: '#2563EB' }]}>
                            {item.nama}
                          </Text>
                        </TouchableOpacity>
                      </ScrollView>
                      <TouchableOpacity onPress={() => handleRemoveItem(index)} style={styles.itemDeleteButton}>
                        <Ionicons name="trash-outline" size={20} color="#ef4444" />
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.itemSkuMerk}>
                      {item.sku || '-'} • {item.merk || 'No Brand'}
                    </Text>
                    <View style={styles.itemCardBody}>
                      <View style={styles.itemInputGroup}>
                        <Text style={styles.itemInputLabel}>Qty</Text>
                        <TextInput
                          style={styles.itemInput}
                          value={String(item.qty)}
                          onChangeText={(text) => handleUpdateItemQty(index, parseInt(text) || 0)}
                          keyboardType="numeric"
                        />
                      </View>
                      <View style={styles.itemInputGroup}>
                        <Text style={styles.itemInputLabel}>Harga</Text>
                        <TextInput
                          style={styles.itemInput}
                          value={String(item.harga)}
                          onChangeText={(text) => handleUpdateItemPrice(index, parseFloat(text) || 0)}
                          keyboardType="numeric"
                        />
                      </View>
                    </View>
                  </View>
                ))}
              </View>

              {/* Attachment Uploader */}
              <AttachmentUploader
                transactionType="preorder"
                transactionId={currentPreOrder.id || null}
                isGDriveConnected={isGDriveConnected}
                onPendingFilesChange={setPendingAttachments}
              />
            </ScrollView>

            {!!currentPreOrder.id && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 }}
                onPress={() => handleDuplicatePreOrder(currentPreOrder)}
              >
                <Ionicons name="copy-outline" size={18} color="#0ea5e9" />
                <Text style={{ color: '#0ea5e9', fontWeight: '600' }}>Buat PO Baru dari Ini</Text>
              </TouchableOpacity>
            )}
            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setShowDialog(false)}
              >
                <Text style={styles.cancelButtonText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleSavePreOrder}
              >
                <Text style={styles.saveButtonText}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Modal anak harus nested di dalam modal induk agar tampil di iOS */}
          <SearchSupplierModal
            visible={showSupplierModal}
            onClose={() => setShowSupplierModal(false)}
            onSelect={handleSelectSupplier}
          />
          <EkspedisiPickerModal
            visible={ekspedisiPicker === 'form'}
            title="Pilih Ekspedisi"
            selectedIds={currentPreOrder.ekspedisi_ids || []}
            onClose={() => setEkspedisiPicker(null)}
            onConfirm={ids => {
              setCurrentPreOrder({ ...currentPreOrder, ekspedisi_ids: ids });
              setEkspedisiPicker(null);
            }}
          />
          <PreOrderDpPickerModal
            visible={showDpPicker}
            onClose={() => setShowDpPicker(false)}
            idSupplier={currentPreOrder.id_supplier}
            idPreorder={currentPreOrder.id || 0}
            supplierNama={currentPreOrder.supplier_nama}
            selected={currentPreOrder.dp_list || []}
            onConfirm={list => {
              setCurrentPreOrder({ ...currentPreOrder, dp_list: list });
              setShowDpPicker(false);
            }}
          />
          <PreOrderDpBaruModal
            visible={dpBaruMode !== null}
            mode={dpBaruMode || 'dpbeli'}
            idSupplier={currentPreOrder.id_supplier}
            supplierNama={currentPreOrder.supplier_nama}
            isGDriveConnected={isGDriveConnected}
            onClose={() => setDpBaruMode(null)}
            onCreated={handleDpBaruCreated}
          />
          <KartuStokModal
            visible={kartuStokItem !== null}
            itemId={kartuStokItem?.id ?? null}
            itemNama={kartuStokItem?.nama || ''}
            onClose={() => setKartuStokItem(null)}
          />
          <SearchBarangModal
            visible={showBarangModal}
            onClose={() => setShowBarangModal(false)}
            onSelect={handleSelectBarang}
            multiSelect={true}
            excludeIds={currentPreOrder.items.map(item => item.id_masterbarang)}
            onAddNewItem={() => {
              setShowBarangModal(false);
              (navigation as any).navigate('BarangEdit', { returnTo: 'PreOrderMain' });
            }}
          />
        </View>
      </Modal>

      {/* Edit Massal Pre Order Modal */}
      <Modal
        visible={showBulkEdit}
        animationType="slide"
        transparent
        onRequestClose={() => !bulkSaving && setShowBulkEdit(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit Massal ({selectedPreOrders.length} PO)</Text>
              <TouchableOpacity onPress={() => !bulkSaving && setShowBulkEdit(false)}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalContent}>
              <Text style={styles.bulkHint}>
                Centang field yang ingin diubah. Field yang tidak dicentang tidak akan disentuh.
              </Text>

              {/* Supplier */}
              <View style={styles.formGroup}>
                {renderBulkCheck(bulkForm.useSupplier, 'Supplier', () =>
                  setBulkForm(f => ({ ...f, useSupplier: !f.useSupplier })))}
                <TouchableOpacity
                  style={[styles.selectButton, !bulkForm.useSupplier && { opacity: 0.5 }]}
                  disabled={!bulkForm.useSupplier}
                  onPress={() => setBulkSupplierModal(true)}
                >
                  <Text style={[styles.selectButtonText, !bulkForm.supplierNama && styles.selectButtonPlaceholder]}>
                    {bulkForm.supplierNama || 'Pilih Supplier'}
                  </Text>
                  <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
                </TouchableOpacity>
              </View>

              {/* Ekspedisi */}
              <View style={styles.formGroup}>
                {renderBulkCheck(bulkForm.useEkspedisi, 'Ekspedisi (menggantikan yang lama)', () =>
                  setBulkForm(f => ({ ...f, useEkspedisi: !f.useEkspedisi })))}
                <TouchableOpacity
                  style={[styles.selectButton, !bulkForm.useEkspedisi && { opacity: 0.5 }]}
                  disabled={!bulkForm.useEkspedisi}
                  onPress={() => setEkspedisiPicker('bulk')}
                >
                  <Text style={[styles.selectButtonText, !bulkForm.ekspedisiIds.length && styles.selectButtonPlaceholder]}>
                    {bulkForm.ekspedisiIds.length
                      ? bulkForm.ekspedisiIds
                        .map(id => ekspedisiList.find(e => e.id === id)?.nama || `Ekspedisi #${id}`)
                        .join(', ')
                      : 'Kosong (hapus ekspedisi) - ketuk untuk memilih'}
                  </Text>
                  <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
                </TouchableOpacity>
              </View>

              {/* Tanggal PO */}
              <View style={styles.formGroup}>
                {renderBulkCheck(bulkForm.useTanggalPo, 'Tanggal PO', () =>
                  setBulkForm(f => ({ ...f, useTanggalPo: !f.useTanggalPo })))}
                <TouchableOpacity
                  style={[styles.datePickerButton, !bulkForm.useTanggalPo && { opacity: 0.5 }]}
                  disabled={!bulkForm.useTanggalPo}
                  onPress={() => setBulkPicker('po')}
                >
                  <Ionicons name="calendar-outline" size={18} color="#6B7280" />
                  <Text style={styles.datePickerText}>
                    {moment(bulkForm.tanggalPo).format('DD/MM/YYYY HH:mm')}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                </TouchableOpacity>
                {bulkPicker === 'po' && (
                  <DateTimePicker
                    value={new Date(bulkForm.tanggalPo)}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(_: DateTimePickerEvent, selectedDate?: Date) => {
                      setBulkPicker(null);
                      if (selectedDate) {
                        setBulkForm(f => ({ ...f, tanggalPo: moment(selectedDate).format('YYYY-MM-DDTHH:mm:ss') }));
                      }
                    }}
                  />
                )}
              </View>

              {/* Tanggal Sampai */}
              <View style={styles.formGroup}>
                {renderBulkCheck(bulkForm.useTanggalSampai, 'Tanggal Sampai', () =>
                  setBulkForm(f => ({ ...f, useTanggalSampai: !f.useTanggalSampai })))}
                <TouchableOpacity
                  style={[styles.datePickerButton, !bulkForm.useTanggalSampai && { opacity: 0.5 }]}
                  disabled={!bulkForm.useTanggalSampai}
                  onPress={() => setBulkPicker('sampai')}
                >
                  <Ionicons name="calendar-outline" size={18} color="#6B7280" />
                  <Text style={styles.datePickerText}>
                    {moment(bulkForm.tanggalSampai).format('DD/MM/YYYY')}
                  </Text>
                  <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                </TouchableOpacity>
                {bulkPicker === 'sampai' && (
                  <DateTimePicker
                    value={new Date(bulkForm.tanggalSampai)}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(_: DateTimePickerEvent, selectedDate?: Date) => {
                      setBulkPicker(null);
                      if (selectedDate) {
                        setBulkForm(f => ({ ...f, tanggalSampai: moment(selectedDate).format('YYYY-MM-DD') }));
                      }
                    }}
                  />
                )}
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelButton}
                disabled={bulkSaving}
                onPress={() => setShowBulkEdit(false)}
              >
                <Text style={styles.cancelButtonText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveButton, bulkSaving && { opacity: 0.6 }]}
                disabled={bulkSaving}
                onPress={handleSaveBulkEdit}
              >
                <Text style={styles.saveButtonText}>{bulkSaving ? 'Menyimpan...' : 'Simpan'}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Modal anak harus nested di dalam modal induk agar tampil di iOS */}
          <SearchSupplierModal
            visible={bulkSupplierModal}
            onClose={() => setBulkSupplierModal(false)}
            onSelect={(supplier: SupplierItem) => {
              setBulkForm(f => ({ ...f, supplierId: supplier.id, supplierNama: supplier.nama }));
              setBulkSupplierModal(false);
            }}
          />
          <EkspedisiPickerModal
            visible={ekspedisiPicker === 'bulk'}
            title="Pilih Ekspedisi"
            selectedIds={bulkForm.ekspedisiIds}
            onClose={() => setEkspedisiPicker(null)}
            onConfirm={ids => {
              setBulkForm(f => ({ ...f, ekspedisiIds: ids }));
              setEkspedisiPicker(null);
            }}
          />
        </View>
      </Modal>

      {/* Filter Pre Order Modal */}
      <Modal
        visible={showFilterModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowFilterModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Filter Pre Order</Text>
              <TouchableOpacity onPress={() => setShowFilterModal(false)}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalContent}>
              {/* Status Filter */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Status</Text>
                <View style={styles.filterChipRow}>
                  <TouchableOpacity
                    style={[
                      styles.filterChip,
                      tempFilters.status === 'all' && styles.filterChipSelected,
                    ]}
                    onPress={() => setTempFilters({ ...tempFilters, status: 'all' })}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        tempFilters.status === 'all' && styles.filterChipTextSelected,
                      ]}
                    >
                      Semua
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.filterChip,
                      tempFilters.status === 'pending' && styles.filterChipSelected,
                    ]}
                    onPress={() => setTempFilters({ ...tempFilters, status: 'pending' })}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        tempFilters.status === 'pending' && styles.filterChipTextSelected,
                      ]}
                    >
                      Pending
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.filterChip,
                      tempFilters.status === 'converted' && styles.filterChipSelected,
                    ]}
                    onPress={() => setTempFilters({ ...tempFilters, status: 'converted' })}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        tempFilters.status === 'converted' && styles.filterChipTextSelected,
                      ]}
                    >
                      Converted
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.filterChip,
                      tempFilters.status === 'merged' && styles.filterChipSelected,
                    ]}
                    onPress={() => setTempFilters({ ...tempFilters, status: 'merged' })}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        tempFilters.status === 'merged' && styles.filterChipTextSelected,
                      ]}
                    >
                      Merged
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Supplier Filter */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Supplier</Text>
                <View style={styles.selectButtonContainer}>
                  <TouchableOpacity
                    style={[styles.selectButton, { flex: 1 }]}
                    onPress={() => setShowFilterSupplierModal(true)}
                  >
                    <Text
                      style={[
                        styles.selectButtonText,
                        !tempFilters.supplierId && styles.selectButtonPlaceholder,
                      ]}
                    >
                      {tempFilters.supplierId
                        ? suppliers.find(s => s.id === tempFilters.supplierId)?.nama || 'Supplier terpilih'
                        : 'Pilih Supplier'}
                    </Text>
                    <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
                  </TouchableOpacity>
                  {tempFilters.supplierId !== null && (
                    <TouchableOpacity
                      onPress={() => setTempFilters({ ...tempFilters, supplierId: null })}
                      style={styles.clearFilterButton}
                    >
                      <Ionicons name="close-circle" size={24} color="#EF4444" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Ekspedisi Filter */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Ekspedisi</Text>
                <View style={styles.selectButtonContainer}>
                  <TouchableOpacity
                    style={[styles.selectButton, { flex: 1 }]}
                    onPress={() => setEkspedisiPicker('filter')}
                  >
                    <Text
                      style={[
                        styles.selectButtonText,
                        !tempFilters.ekspedisiId && styles.selectButtonPlaceholder,
                      ]}
                    >
                      {tempFilters.ekspedisiId
                        ? ekspedisiList.find(e => e.id === tempFilters.ekspedisiId)?.nama || 'Ekspedisi terpilih'
                        : 'Semua Ekspedisi'}
                    </Text>
                    <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
                  </TouchableOpacity>
                  {tempFilters.ekspedisiId !== null && (
                    <TouchableOpacity
                      onPress={() => setTempFilters({ ...tempFilters, ekspedisiId: null })}
                      style={styles.clearFilterButton}
                    >
                      <Ionicons name="close-circle" size={24} color="#EF4444" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Date From Filter */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Tanggal Awal</Text>
                <View style={styles.selectButtonContainer}>
                  <TouchableOpacity
                    style={[styles.datePickerButton, { flex: 1 }]}
                    onPress={() => setShowFilterDateFromPicker(true)}
                  >
                    <Ionicons name="calendar-outline" size={18} color="#6B7280" />
                    <Text style={styles.datePickerText}>
                      {tempFilters.dateFrom
                        ? moment(tempFilters.dateFrom).format('DD/MM/YYYY')
                        : 'Pilih Tanggal Awal'}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                  </TouchableOpacity>
                  {tempFilters.dateFrom !== '' && (
                    <TouchableOpacity
                      onPress={() => setTempFilters({ ...tempFilters, dateFrom: '' })}
                      style={styles.clearFilterButton}
                    >
                      <Ionicons name="close-circle" size={24} color="#EF4444" />
                    </TouchableOpacity>
                  )}
                </View>
                {showFilterDateFromPicker && (
                  <DateTimePicker
                    value={tempFilters.dateFrom ? new Date(tempFilters.dateFrom) : new Date()}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={handleFilterDateFromChange}
                  />
                )}
              </View>

              {/* Date To Filter */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>Tanggal Akhir</Text>
                <View style={styles.selectButtonContainer}>
                  <TouchableOpacity
                    style={[styles.datePickerButton, { flex: 1 }]}
                    onPress={() => setShowFilterDateToPicker(true)}
                  >
                    <Ionicons name="calendar-outline" size={18} color="#6B7280" />
                    <Text style={styles.datePickerText}>
                      {tempFilters.dateTo
                        ? moment(tempFilters.dateTo).format('DD/MM/YYYY')
                        : 'Pilih Tanggal Akhir'}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9CA3AF" />
                  </TouchableOpacity>
                  {tempFilters.dateTo !== '' && (
                    <TouchableOpacity
                      onPress={() => setTempFilters({ ...tempFilters, dateTo: '' })}
                      style={styles.clearFilterButton}
                    >
                      <Ionicons name="close-circle" size={24} color="#EF4444" />
                    </TouchableOpacity>
                  )}
                </View>
                {showFilterDateToPicker && (
                  <DateTimePicker
                    value={tempFilters.dateTo ? new Date(tempFilters.dateTo) : new Date()}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={handleFilterDateToChange}
                  />
                )}
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={handleResetFilter}
              >
                <Text style={styles.cancelButtonText}>Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleApplyFilter}
              >
                <Text style={styles.saveButtonText}>Terapkan Filter</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Modal anak harus nested di dalam modal induk agar tampil di iOS */}
          <SearchSupplierModal
            visible={showFilterSupplierModal}
            onClose={() => setShowFilterSupplierModal(false)}
            onSelect={handleSelectFilterSupplier}
            title="Pilih Supplier untuk Filter"
          />
          <EkspedisiPickerModal
            visible={ekspedisiPicker === 'filter'}
            multiple={false}
            title="Filter Ekspedisi"
            selectedIds={tempFilters.ekspedisiId ? [tempFilters.ekspedisiId] : []}
            onClose={() => setEkspedisiPicker(null)}
            onConfirm={ids => {
              setTempFilters({ ...tempFilters, ekspedisiId: ids.length > 0 ? ids[0] : null });
              setEkspedisiPicker(null);
            }}
          />
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  menuButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  filterButton: {
    padding: 8,
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: '#ef4444',
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterBadgeText: {
    color: 'white',
    fontSize: 10,
    fontWeight: '700',
  },
  actionBar: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  primaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f59e0b',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    gap: 8,
  },
  primaryButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#f59e0b',
    gap: 8,
  },
  secondaryButtonText: {
    color: '#f59e0b',
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    padding: 12,
  },
  preOrderCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  preOrderCardSelected: {
    borderColor: '#f59e0b',
    borderWidth: 2,
  },
  preOrderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  preOrderHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxSelected: {
    backgroundColor: '#f59e0b',
    borderColor: '#f59e0b',
  },
  preOrderId: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  preOrderDate: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    color: 'white',
    fontSize: 12,
    fontWeight: '600',
  },
  preOrderBody: {
    gap: 8,
    marginBottom: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    fontSize: 14,
    color: '#374151',
    flex: 1,
  },
  preOrderActions: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 4,
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  actionButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  actionButtonTextDisabled: {
    color: '#9CA3AF',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#6B7280',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9CA3AF',
    marginTop: 8,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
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
    padding: 16,
  },
  formGroup: {
    marginBottom: 16,
  },
  formLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },
  selectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  selectButtonText: {
    fontSize: 14,
    color: '#111827',
  },
  selectButtonPlaceholder: {
    color: '#9CA3AF',
  },
  input: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    fontSize: 14,
    color: '#111827',
  },
  datePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 8,
  },
  datePickerText: {
    flex: 1,
    fontSize: 14,
    color: '#111827',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  itemsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  addItemButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addItemButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#f59e0b',
  },
  itemCard: {
    backgroundColor: '#F9FAFB',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  itemCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  itemNameScroll: {
    flex: 1,
    marginRight: 8,
  },
  itemNameScrollContent: {
    alignItems: 'center',
  },
  itemName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  itemSkuMerk: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 8,
  },
  itemDeleteButton: {
    paddingLeft: 4,
    flexShrink: 0,
  },
  itemCardBody: {
    flexDirection: 'row',
    gap: 12,
  },
  itemInputGroup: {
    flex: 1,
  },
  itemInputLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 4,
  },
  itemInput: {
    backgroundColor: 'white',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    fontSize: 14,
    color: '#111827',
  },
  bulkCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  bulkHint: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 16,
  },
  modalFooter: {
    flexDirection: 'row',
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  saveButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
  },
  saveButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: 'white',
  },
  filterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  filterChipSelected: {
    backgroundColor: '#FEF3C7',
    borderColor: '#f59e0b',
  },
  filterChipText: {
    fontSize: 14,
    color: '#4B5563',
    fontWeight: '500',
  },
  filterChipTextSelected: {
    color: '#b45309',
    fontWeight: '700',
  },
  selectButtonContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearFilterButton: {
    padding: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  shortcutChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  shortcutChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  shortcutChipSelected: {
    backgroundColor: '#FEF3C7',
    borderColor: '#f59e0b',
  },
  shortcutChipText: {
    fontSize: 13,
    color: '#4B5563',
    fontWeight: '500',
  },
  shortcutChipTextSelected: {
    color: '#b45309',
    fontWeight: '600',
  },
});

