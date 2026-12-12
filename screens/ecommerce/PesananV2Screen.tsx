import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, FlatList, RefreshControl, ActivityIndicator, Alert, Modal, ScrollView, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import ApiService from '../../services/api';
import { fetchResepFontPt } from '../../utils/resiResepFont';
import { buildResiSortRanks, normalizeResiSortMethod, sortLabelsByRank } from '../../utils/resiSort';
import { konfirmasiResepRetur } from '../../services/ecommerce/returResepWarning';
import CatatanReturModal from '../../components/CatatanReturModal';
import { perluCatatanRetur, useMintaCatatanRetur } from '../../services/ecommerce/returCatatan';
import moment from 'moment';
import PesananV2FilterModal from '../../components/PesananV2FilterModal';
import PesananV2OrderCard from '../../components/PesananV2OrderCard';
import PesananV2WebOrderCard from '../../components/PesananV2WebOrderCard';
import { useOrientation } from '../../hooks/useOrientation';
import ProgressModal from '../../components/ProgressModal';
import UnpaidTemplateModal from '../../components/ecommerce/UnpaidTemplateModal';
import { sendPaymentReminder } from '../../services/ecommerce/paymentReminderService';
import CancelReasonModal from '../../components/CancelReasonModal';
import InstantAcceptModal from '../../components/InstantAcceptModal';
import TolakPesananModal from '../../components/TolakPesananModal';
import {
  acceptOrders,
  acceptCancellation,
  rejectCancellation,
  cancelSellerOrders,
  TCancelRejectReason,
  isInstantOrder,
  scheduleAcceptOrders,
  fetchScheduledAcceptOrders,
  cancelScheduledAcceptOrder,
} from '../../services/ecommerce/orderService';

type Nav = NativeStackNavigationProp<any>;

// Same status tabs as web
const STATUS_TABS = [
  { label: 'Semua Pesanan', value: 'SEMUA' },
  { label: 'Belum Dibayar', value: 'BELUM DIBAYAR' },
  { label: 'Pesanan Baru', value: 'PESANAN BARU' },
  { label: 'Siap Dikirim', value: 'SIAP DIKIRIM' },
  { label: 'Dikirim', value: 'DIKIRIM' },
  { label: 'Selesai', value: 'SELESAI' },
  { label: 'Dibatalkan', value: 'DIBATALKAN' },
  { label: 'Pembatalan', value: 'PEMBATALAN' },
  { label: 'Pengembalian', value: 'PENGEMBALIAN' },
];

// Standard by Booking = booking Shopee yang sudah punya nomor pesanan (id_online beda dari kode booking). Sama dengan web.
const isStandardByBooking = (o: any): boolean =>
  !!(o?.isBookingOrder && o.booking_sn && o.id_online && String(o.id_online) !== String(o.booking_sn));
// Tipe yang daftarnya HANYA dari booking marketplace (bukan /get/pesanan-v2/orders).
const isBookingOnlyType = (t: string) => t === 'kilat' || t === 'standard_booking';

// Helper function to deduplicate orders by id_online and ecommerce_id to prevent duplicate key rendering warnings
// Samakan flag cetak/scan/packed dari berbagai format respons API V2
function normalizeOrderFlags(rd: any) {
    const rawScanned = rd.scanned !== undefined ? rd.scanned : rd.is_scanned;
    const rawPrint = rd.print !== undefined ? rd.print : (rd.is_printed !== undefined ? rd.is_printed : (rd.is_print !== undefined ? rd.is_print : (rd.cetak !== undefined ? rd.cetak : rd.is_cetak)));
    const rawPacked = rd.packed !== undefined ? rd.packed : rd.is_packed;

    const isScanned = (!!rawScanned && rawScanned !== '0' && rawScanned !== 0 && String(rawScanned).toLowerCase() !== 'false') || !!rd.scan_timestamp;
    const isPrinted = (!!rawPrint && rawPrint !== '0' && rawPrint !== 0 && String(rawPrint).toLowerCase() !== 'false') || !!rd.print_timestamp;
    const isPacked = (!!rawPacked && rawPacked !== '0' && rawPacked !== 0 && String(rawPacked).toLowerCase() !== 'false') || !!rd.pack_timestamp;

    return {
        ...rd,
        print: isPrinted,
        scanned: isScanned,
        packed: isPacked,
    };
}

// Peta SKU / id_online → "Variasi 1 / Variasi 2" dari item pesanan di daftar Pesanan V2
function buildVariasiMap(items?: any[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const it of items || []) {
    const v = [it?.nama_variasi, it?.nama_variasi2].filter(Boolean).join(' / ');
    if (!v) continue;
    if (it.sku) map[`sku:${it.sku}`] = v;
    if (it.id_online) map[`id:${it.id_online}`] = v;
  }
  return map;
}

function deduplicateOrders(list: any[]) {
  const seen = new Set<string>();
  return list.filter(item => {
    if (!item) return false;
    const key = `${item.id_online || ''}-${item.ecommerce_id || ''}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export default function PesananV2Screen() {
  const navigation = useNavigation<Nav>();
  const mintaCatatanRetur = useMintaCatatanRetur();
  const insets = useSafeAreaInsets();
  const orientation = useOrientation();
  const isTabletLandscape = orientation.isTablet && orientation.isLandscape;

  // Core state
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Pagination
  const [pagination, setPagination] = useState({ page: 1, per_page: 50, total_records: 0, total_pages: 0 });
  // Ref agar fetchOrders tidak berubah identitas tiap halaman bertambah (kalau berubah, useFocusEffect
  // & syncLiveOrders ikut jalan ulang -> list di-reset ke halaman 1 = flicker saat scroll load more).
  const paginationRef = useRef(pagination);
  paginationRef.current = pagination;
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);

  // Filters
  const [currentTab, setCurrentTab] = useState('SEMUA');
  const [tabCounts, setTabCounts] = useState<Record<string, number>>({});
  const [filterCounts, setFilterCounts] = useState<any>({ penjualan: { sudah: 0, belum: 0 }, kurir: {}, toko: {}, cetak: { sudah: 0, belum: 0 }, scan: { sudah: 0, belum: 0 } });
  
  const [searchType, setSearchType] = useState<'order_id' | 'no_resi' | 'buyer_username' | 'sku'>('order_id');
  const [searchTags, setSearchTags] = useState<string[]>([]);
  const [searchTagInput, setSearchTagInput] = useState('');
  
  const [sortMethod, setSortMethod] = useState<'terbaru' | 'terlama' | 'deadline'>('terbaru');
  const [dateType, setDateType] = useState<'tanggal_order' | 'waktu_proses' | 'tanggal_cetak' | 'tanggal_batal'>('tanggal_order');
  const [filterCetak, setFilterCetak] = useState<'semua' | 'sudah' | 'belum'>('semua');
  const [filterScan, setFilterScan] = useState<'semua' | 'sudah' | 'belum'>('semua');
  // Sub-filter tab Dikirim: Perjalanan / Sampai Tujuan (backend hanya memakainya di tab DIKIRIM)
  const [filterPengiriman, setFilterPengiriman] = useState<'semua' | 'perjalanan' | 'sampai'>('semua');

  const [dateStart, setDateStart] = useState(moment().subtract(3, 'months').startOf('day').format('YYYY-MM-DDTHH:mm'));
  const [dateEnd, setDateEnd] = useState(moment().endOf('day').format('YYYY-MM-DDTHH:mm'));
  const [orderTypeFilter, setOrderTypeFilter] = useState<'semua' | 'standard' | 'standard_booking' | 'kilat'>('semua');
  const [hasPenjualan, setHasPenjualan] = useState<'semua' | 'sudah' | 'belum'>('semua');
  const [kurirFilters, setKurirFilters] = useState<string[]>([]);
  const [filterResep, setFilterResep] = useState(false);
  // Filter SKU (multi-pilih, cocok persis, logika OR — sama seperti web). Disimpan juga di ref agar fetchOrders
  // tidak berubah identitas tiap SKU dipilih (lihat catatan paginationRef); nilainya baru berlaku saat "Terapkan Filter".
  const [skuFilter, setSkuFilterState] = useState<string[]>([]);
  const skuFilterRef = useRef<string[]>([]);
  const setSkuFilter = useCallback((list: string[]) => { skuFilterRef.current = list; setSkuFilterState(list); }, []);
  
  const [ecommerceList, setEcommerceList] = useState<any[]>([]);
  const [selectedEcommerces, setSelectedEcommerces] = useState<number[]>([]);
  const [platformFilter, setPlatformFilter] = useState('');

  // Modals
  const [filterOpen, setFilterOpen] = useState(false);
  const [templateModalVisible, setTemplateModalVisible] = useState(false);
  const [remindedOrderIds, setRemindedOrderIds] = useState<Set<string>>(new Set());
  const [bulkReminderProgress, setBulkReminderProgress] = useState<{ done: number; total: number } | null>(null);
  const bulkReminderCancelRef = useRef(false);
  
  // Progress/Sync State
  const [isSyncing, setIsSyncing] = useState(false);
  const syncIdRef = useRef(0);

  // Selection
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set());
  const [selectAllMode, setSelectAllMode] = useState<'none' | 'page' | 'all'>('none');
  // Seluruh pesanan hasil filter (semua halaman) setelah "Pilih semua N"; dipakai aksi massal
  const [allOrdersPool, setAllOrdersPool] = useState<any[]>([]);
  const [selectingAllOrders, setSelectingAllOrders] = useState(false);

  // Permissions
  const [userInfo, setUserInfo] = useState({ canUpdate: true, email: '' });

  // Progress Modals
  const [buatProgress, setBuatProgress] = useState({ open: false, processed: 0, total: 0, status: '', title: '' });
  const [acceptProgress, setAcceptProgress] = useState({ open: false, processed: 0, total: 0, status: '', title: '' });
  const [acceptingOrderId, setAcceptingOrderId] = useState<string | null>(null);
  const [isAcceptingBulk, setIsAcceptingBulk] = useState(false);
  const [cetakLoading, setCetakLoading] = useState(false);

  // Pembatalan (Cancellation) tab: Terima/Tolak Pembatalan
  const [cancelReasonModalVisible, setCancelReasonModalVisible] = useState(false);
  const [isCancelActionLoading, setIsCancelActionLoading] = useState(false);

  // Tolak Pesanan (Seller Order Cancellation)
  const [tolakPesananModalVisible, setTolakPesananModalVisible] = useState(false);
  // Diisi bila Tolak dipicu dari tombol di kartu (satu pesanan); null = pesanan yang dicentang
  const [tolakSingleOrder, setTolakSingleOrder] = useState<any | null>(null);
  const [isTolakPesananLoading, setIsTolakPesananLoading] = useState(false);

  // Instant Order Delayed Acceptance
  const [instantAcceptModalVisible, setInstantAcceptModalVisible] = useState(false);
  const [instantAcceptTarget, setInstantAcceptTarget] = useState<any[]>([]);
  const [isSchedulingInstant, setIsSchedulingInstant] = useState(false);
  const [scheduledOrdersMap, setScheduledOrdersMap] = useState<Record<string, any>>({});

  const fetchIdRef = useRef(0);
  const kilatAllOrdersRef = useRef<any[]>([]);

  // Fetch ecommerces and permissions on mount
  useEffect(() => {
    const init = async () => {
      try {
        const res = await ApiService.authenticatedRequest('/get/ecommerce');
        if (res?.status) {
          setEcommerceList((res.data || []).filter((e: any) => e.status === 'APPROVED'));
        }
        const accRes = await ApiService.authenticatedRequest('/get/akses');
        if (accRes?.status) {
          setUserInfo({
            canUpdate: accRes?.data?.actions?.update ?? true,
            email: '',
          });
        }
      } catch (e) {}
    };
    init();
  }, []);

  const fetchOrders = useCallback(async (params?: any) => {
    fetchIdRef.current++;
    const thisFetchId = fetchIdRef.current;
    
    // Only show loading if it's not a background pagination or refresh
    if (!params?.isLoadMore && !params?.isRefresh) {
      setLoading(true);
    }
    if (params?.isLoadMore) {
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else if (loadingMoreRef.current) {
      // Fetch non-load-more menggantikan load more yang masih berjalan (hasilnya akan dibuang)
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }

    const effectiveTags = params?.search_values ?? searchTags;
    const effectiveType = params?.search_type ?? searchType;
    const effectiveHasPenjualan = params?.has_penjualan ?? hasPenjualan;
    const effectiveKurirs = params?.kurir_list ?? kurirFilters;
    const effectiveEcommerces = params?.ecommerce_ids ?? selectedEcommerces;
    const effectivePlatform = params?.platform ?? platformFilter;
    const effectiveFilterResep = params?.filter_resep !== undefined ? params.filter_resep : filterResep;
    const effectiveStatus = params?.status ?? currentTab;
    const effectiveOrderType = params?.order_type ?? orderTypeFilter;
    const effectivePage = params?.page ?? paginationRef.current.page;
    const effectivePerPage = params?.per_page ?? paginationRef.current.per_page;

    const queryParams = new URLSearchParams({
        status: effectiveStatus,
        page: String(effectivePage),
        per_page: String(effectivePerPage),
        search_type: effectiveType,
        search_values: effectiveTags.join(','),
        sort: params?.sort ?? sortMethod,
        date_type: params?.date_type ?? dateType,
        date_start: (params?.date_start ?? dateStart).replace('T', ' '),
        date_end: (params?.date_end ?? dateEnd).replace('T', ' '),
        kurir: effectiveKurirs.join(','),
        ecommerce_ids: effectiveEcommerces.join(','),
        has_penjualan: effectiveHasPenjualan,
        platform: effectivePlatform,
        filter_cetak: params?.filter_cetak ?? filterCetak,
        filter_scan: params?.filter_scan ?? filterScan,
        filter_pengiriman: params?.filter_pengiriman ?? filterPengiriman,
        sku_filter: (params?.sku_filter ?? skuFilterRef.current).join(','),
        filter_resep: String(effectiveFilterResep),
    });
    // Standard by Booking: server menyaring pesanan DB yang berasal dari booking (status asli, mis. Dikirim);
    // booking marketplace yang belum masuk DB digabung di sisi klien di bawah.
    if (effectiveOrderType === 'standard_booking') queryParams.set('order_type', 'standard_booking');

        const queryString = queryParams.toString();
        console.log('[PesananV2] Fetching:', `/get/pesanan-v2/orders?${queryString}`);

        try {
            let dbRes: any = null;
            dbRes = await ApiService.authenticatedRequest(`/get/pesanan-v2/orders?${queryString}&t=${Date.now()}`);
            console.log('[PesananV2] Res status:', dbRes?.status, 'Data length:', dbRes?.data?.length);
            if (dbRes?.data?.length === 1) {
                console.log('[PesananV2] Single Order Data:', JSON.stringify(dbRes.data[0]));
                console.log('[PesananV2] Pagination Info:', JSON.stringify(dbRes.pagination));
            }

        if (thisFetchId !== fetchIdRef.current) return;

        let dbOrders: any[] = [];
        let newPagination = { page: effectivePage, per_page: effectivePerPage, total_records: 0, total_pages: 1 };
        
        let dbResFilterCounts = { penjualan: { sudah: 0, belum: 0 }, kurir: {}, toko: {}, cetak: { sudah: 0, belum: 0 }, scan: { sudah: 0, belum: 0 } };

        if (dbRes && dbRes.status) {
            let rawDbOrders = dbRes.data || [];
            
            // Standardize print and scanned flags flexibly to handle any V2 API format variations
            rawDbOrders = rawDbOrders.map(normalizeOrderFlags);
            

            dbOrders = rawDbOrders;
            
            newPagination.total_records = dbRes.pagination?.total_records || 0;
            newPagination.total_pages = Math.max(1, dbRes.pagination?.total_pages || 1);
            if (dbRes.tab_counts) setTabCounts(dbRes.tab_counts);
            if (dbRes.filter_counts) dbResFilterCounts = { ...dbRes.filter_counts };
        } else if (dbRes && !dbRes.status) {
            Alert.alert('Error', dbRes.reason || 'Gagal memuat pesanan');
        }

        // Merge with Kilat Orders if orderType !== standard
        const cachedKilat = kilatAllOrdersRef.current || [];
        if (cachedKilat.length > 0 && effectiveOrderType !== 'standard') {
            // Map raw booking fields to display fields (mirrors web Pesanan V2 mapping)
            const mapStatus = (s?: string) => {
                switch ((s || '').toUpperCase()) {
                    case 'READY_TO_SHIP': case 'RETRY_SHIP': case 'PROCESSED':
                    case 'MATCHED': case 'ARRANGED': return 'DIPROSES';
                    case 'SHIPPED': return 'PERJALANAN';
                    case 'COMPLETED': return 'SELESAI';
                    case 'CANCELLED': return 'DIBATALKAN';
                    case 'IN_CANCEL': return 'PEMBATALAN';
                    default: return s || 'UNKNOWN';
                }
            };

            const filterTab = (o: any) => {
                if (effectiveStatus === 'SEMUA') return true;
                // Booking yang sudah punya pesanan di DB memakai status pesanan asli (bukan status booking MATCHED → DIPROSES).
                const s = o.order_status || mapStatus(o.booking_status || o.status);
                // Kilat mengikuti mapping status yang sama seperti pesanan standar: DIPROSES
                // hanya tampil di tab SIAP DIKIRIM, bukan didobel-tampilkan di PESANAN BARU.
                if (effectiveStatus === 'PESANAN BARU' && s === 'PESANAN BARU') return true;
                if (effectiveStatus === 'SIAP DIKIRIM' && s === 'DIPROSES') return true;
                if (effectiveStatus === 'DIKIRIM' && (s === 'PERJALANAN' || s === 'SAMPAI TUJUAN')) {
                    const fp = params?.filter_pengiriman ?? filterPengiriman;
                    return fp === 'sampai' ? s === 'SAMPAI TUJUAN' : fp === 'perjalanan' ? s === 'PERJALANAN' : true;
                }
                if (effectiveStatus === 'SELESAI' && s === 'SELESAI') return true;
                if (effectiveStatus === 'DIBATALKAN' && s === 'DIBATALKAN') return true;
                if (effectiveStatus === 'PEMBATALAN' && s === 'PEMBATALAN') return true;
                return false;
            };
            const filterSearch = (o: any) => {
                if (!effectiveTags.length) return true;
                return effectiveTags.some((tag: string) => {
                    const t = tag.toLowerCase();
                    return (o.id_online || o.booking_sn || '').toLowerCase().includes(t) ||
                           (o.buyer_username || '').toLowerCase().includes(t) ||
                           (o.no_resi || '').toLowerCase().includes(t);
                });
            };

            const filterKurir = (o: any) => {
                if (effectiveKurirs.length === 0) return true;
                const courierName = (o.shipping_carrier || o.nama_kurir || '').toLowerCase();
                return effectiveKurirs.some((k: string) => k.toLowerCase() === courierName);
            };

            // Baris kilat datang dari API marketplace, bukan /get/pesanan-v2/orders, jadi filter server-side tidak berlaku;
            // terapkan Penjualan, SKU (cocok persis, OR) dan Platform di sini dengan semantik yang sama seperti server.
            const filterPenjualanSkuPlatform = (o: any) => {
                if (effectiveHasPenjualan === 'sudah' && !o.has_penjualan) return false;
                if (effectiveHasPenjualan === 'belum' && o.has_penjualan) return false;
                const skuList: string[] = params?.sku_filter ?? skuFilterRef.current;
                if (skuList.length > 0) {
                    const wanted = new Set(skuList);
                    if (!(o.items || []).some((it: any) => it.sku && wanted.has(String(it.sku).trim()))) return false;
                }
                const platform = (effectivePlatform || '').trim().toLowerCase();
                if (platform && !String(o.platform || '').toLowerCase().includes(platform)) return false;
                return true;
            };

            const filterScanLocal = (o: any) => {
                const effectiveFilterScan = params?.filter_scan ?? filterScan;
                const effectiveFilterCetak = params?.filter_cetak ?? filterCetak;
                
                let pass = true;
                
                if (effectiveFilterScan !== 'semua') {
                    const isScanned = o.scanned || !!o.scan_timestamp;
                    if (effectiveFilterScan === 'sudah' && !isScanned) pass = false;
                    if (effectiveFilterScan === 'belum' && isScanned) pass = false;
                }
                
                if (effectiveFilterCetak !== 'semua') {
                    const isPrinted = o.print || !!o.print_timestamp;
                    if (effectiveFilterCetak === 'sudah' && !isPrinted) pass = false;
                    if (effectiveFilterCetak === 'belum' && isPrinted) pass = false;
                }
                
                return pass;
            };

            let preFilteredKilat = cachedKilat
                .map(o => ({
                    ...o,
                    isBookingOrder: true,
                    // Use order_sn if available (for OrderDetail lookup), fallback to booking_sn
                    id_online: o.order_sn || o.booking_sn,
                    booking_sn: o.booking_sn,
                    order_sn: o.order_sn || o.booking_sn,
                    ecommerce_id: o.id_ecommerce || o.ecommerce_id,
                    ecommerce_name: ecommerceList.find((e: any) => e.id === (o.id_ecommerce || o.ecommerce_id))?.name || `Shop ID: ${o.id_ecommerce || o.ecommerce_id}`,
                    platform: o.platform || 'SHOPEE',
                    // Map display fields from raw booking response
                    status: o.order_status || mapStatus(o.booking_status || o.status),
                    buyer_username: o.recipient_address?.name || o.buyer_username || '-',
                    buyer_city: o.recipient_address?.city || o.buyer_city || '-',
                    nama_kurir: o.shipping_carrier || o.nama_kurir || '-',
                    no_resi: o.tracking_number || o.no_resi || o.booking_sn || '-',
                    tanggal_order: o.create_time || o.created_at || o.tanggal_order || null,
                    total_harga: o.total_amount || o.total_price || o.total_harga || 0,
                    items: (o.items || []).map((item: any) => ({
                        sku: item.sku || '-',
                        nama: item.name || item.nama || '-',
                        qty: item.qty || 1,
                        harga_jual: item.price || item.harga_jual || 0,
                        varian: item.varian || '',
                        image: item.image_url || item.image || null,
                    })),
                    orderType: 'PENGIRIMAN KILAT',
                }))
                .filter(o => filterTab(o) && filterSearch(o) && filterKurir(o) && filterPenjualanSkuPlatform(o)
                    && (effectiveOrderType !== 'standard_booking' || isStandardByBooking(o))
                    // Booking yang sudah punya pesanan di DB (order_status terisi) sudah ada di daftar server dengan data lengkap
                    // dan urutan benar; baris booking-nya (Rp 0, Belum Pack) tidak boleh menggantikannya.
                    && (effectiveOrderType === 'kilat' || !o.order_status));
                
            // Ensure standard booleans for kilat as well using flexible checks
            preFilteredKilat.forEach((o: any) => {
                const rawScanned = o.scanned !== undefined ? o.scanned : o.is_scanned;
                const rawPrint = o.print !== undefined ? o.print : (o.is_printed !== undefined ? o.is_printed : (o.is_print !== undefined ? o.is_print : (o.cetak !== undefined ? o.cetak : o.is_cetak)));
                const rawPacked = o.packed !== undefined ? o.packed : o.is_packed;
                
                o.scanned = (!!rawScanned && rawScanned !== '0' && rawScanned !== 0 && String(rawScanned).toLowerCase() !== 'false') || !!o.scan_timestamp;
                o.print = (!!rawPrint && rawPrint !== '0' && rawPrint !== 0 && String(rawPrint).toLowerCase() !== 'false') || !!o.print_timestamp;
                o.packed = (!!rawPacked && rawPacked !== '0' && rawPacked !== 0 && String(rawPacked).toLowerCase() !== 'false') || !!o.pack_timestamp;
            });
            
            const filteredKilat = preFilteredKilat.filter(o => filterScanLocal(o));
                
            const startIdx = (effectivePage - 1) * effectivePerPage;
            const paginatedKilat = filteredKilat.slice(startIdx, startIdx + effectivePerPage);

            if (effectiveOrderType === 'kilat') {
                dbOrders = paginatedKilat;
                newPagination.total_records = filteredKilat.length;
                newPagination.total_pages = Math.ceil(filteredKilat.length / effectivePerPage) || 1;
            } else if (filteredKilat.length > 0) {
                // If orderType is 'semua', combine them and filter duplicates
                // Pesanan DB hasil booking yang sudah punya nomor pesanan (Standard by Booking) tetap dipertahankan;
                // hanya stub booking murni (id_online = kode booking) dan duplikat baris kilat yang dibuang.
                const standardOrders = dbOrders.filter((o: any) => !(o.isBookingOrder && (!o.id_online || String(o.id_online) === String(o.booking_sn))) && !paginatedKilat.some(k => k.id_online === o.id_online || k.booking_sn === o.booking_sn || k.order_sn === o.id_online));
                dbOrders = [...paginatedKilat, ...standardOrders];
            }
        }

        if (effectivePage === 1) {
            setOrders(deduplicateOrders(dbOrders));
        } else {
            setOrders(prev => deduplicateOrders([...prev, ...dbOrders]));
        }
        setPagination(newPagination);
        
        setFilterCounts(dbResFilterCounts);
        
        // We handle selection clear slightly differently in mobile to preserve UX if wanted,
        // but to match web we clear on filter change.
        if (!params?.isLoadMore) {
            setSelectedOrders(new Set());
            setSelectAllMode('none');
            setAllOrdersPool([]);
        }

    } catch (err) {
        if (thisFetchId === fetchIdRef.current) {
            Alert.alert('Error', 'Koneksi ke server gagal');
        }
    } finally {
        if (thisFetchId === fetchIdRef.current) {
            setLoading(false);
            setRefreshing(false);
            if (params?.isLoadMore) {
                loadingMoreRef.current = false;
                setLoadingMore(false);
            }
        }
    }
  }, [currentTab, searchTags, searchType, sortMethod, dateType, dateStart, dateEnd, filterCetak, filterScan, filterPengiriman, selectedEcommerces, hasPenjualan, kurirFilters, platformFilter, filterResep, orderTypeFilter, ecommerceList]);

  // Live Sync (matches Web's behavior for syncing Instant/Kilat orders from Marketplace)
  const syncLiveOrders = useCallback(async () => {
    // Saat user sedang mencari nomor pesanan (searchTags terisi), booking/kilat order tetap
    // harus ikut di-sync meski tab SEMUA + orderType semua, supaya pencarian nomor booking
    // order tidak menghasilkan "tidak ditemukan" padahal ordernya ada.
    const isSearching = searchTags.length > 0;
    if (orderTypeFilter === 'standard' || ecommerceList.length === 0 || (currentTab === 'SEMUA' && orderTypeFilter === 'semua' && !isSearching)) {
      return;
    }

    syncIdRef.current++;
    const currentSyncId = syncIdRef.current;
    
    const dEnd = moment(dateEnd).unix();
    const bStart = moment(dateEnd).subtract(10, 'days').unix();
    const dStart = Math.max(moment(dateStart).unix(), bStart);
    
    const targetEcommerces = selectedEcommerces.length > 0 
      ? ecommerceList.filter(e => selectedEcommerces.includes(e.id))
      : ecommerceList;

    if (targetEcommerces.length === 0) return;

    setIsSyncing(true);
    
    try {
      const storeIds = targetEcommerces.map((store: any) => store.id).join(",");
      const res = await ApiService.authenticatedRequest(
        `/get/ecommerce/order/date/${dStart}/${dEnd}?id_ecommerce=${storeIds}&mode=cepat&booking_only=1&t=${Date.now()}`
      );
      
      let allKilatOrders: any[] = [];
      if (res?.status && Array.isArray(res.bookings)) {
        allKilatOrders = res.bookings;
      }

      // Booking dari marketplace tidak punya status penjualan/retur/lunas; ambil dari server (sama dengan web).
      // Gagal → dianggap belum (perilaku lama). Dijaga syncId agar hasil sync lama tidak menimpa yang baru.
      if (allKilatOrders.length > 0) {
        try {
          const statusRes = await ApiService.authenticatedRequest('/get/pesanan-v2/kilat-status', {
            method: 'POST',
            body: JSON.stringify({
              items: allKilatOrders
                .filter((b: any) => b.booking_sn || b.order_sn)
                .map((b: any) => ({ booking_sn: b.booking_sn || '', order_sn: b.order_sn || '' })),
            }),
          });
          if (currentSyncId !== syncIdRef.current) return;
          if (statusRes?.status && statusRes.data) {
            allKilatOrders = allKilatOrders.map((b: any) => {
              const st = statusRes.data[b.booking_sn || b.order_sn];
              return st ? { ...b, has_penjualan: !!st.has_penjualan, isReturned: !!st.has_retur, retur_status: st.retur_status ?? null, lunas: !!st.has_lunas, id_penjualan: st.id_penjualan ?? null, order_status: st.order_status ?? null } : b;
            });
          }
        } catch (statusErr) {
          console.warn('[PesananV2] kilat-status gagal:', statusErr);
        }
      }
      if (currentSyncId !== syncIdRef.current) return;
      kilatAllOrdersRef.current = allKilatOrders;

      // After syncing, if we are still on the same sync run, refresh the local database view 
      if (currentSyncId === syncIdRef.current && !loadingMoreRef.current) {
        fetchOrders({ isRefresh: true });
      }
    } catch (err) {
      console.warn('[PesananV2] Sync failed:', err);
    } finally {
      if (currentSyncId === syncIdRef.current) {
        setIsSyncing(false);
      }
    }
  }, [currentTab, dateStart, dateEnd, selectedEcommerces, ecommerceList, orderTypeFilter, searchTags, fetchOrders]);

  useEffect(() => {
    syncLiveOrders();
  }, [syncLiveOrders]);

  const loadScheduledOrders = useCallback(async () => {
    if (currentTab !== 'PESANAN BARU') {
      setScheduledOrdersMap({});
      return;
    }
    try {
      const list = await fetchScheduledAcceptOrders();
      const map: Record<string, any> = {};
      for (const item of list) {
        if (item.order_id) {
          map[item.order_id] = item;
        }
      }
      setScheduledOrdersMap(map);
    } catch (e) {
      console.error('[PesananV2Screen] loadScheduledOrders error:', e);
    }
  }, [currentTab]);

  useEffect(() => {
    loadScheduledOrders();
  }, [currentTab, loadScheduledOrders]);

  useFocusEffect(
    useCallback(() => {
      fetchOrders({ page: 1, isRefresh: true });
      syncLiveOrders();
      loadScheduledOrders();
    }, [fetchOrders, syncLiveOrders, loadScheduledOrders])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrders({ page: 1, isRefresh: true });
    syncLiveOrders();
    loadScheduledOrders();
  };

  const loadMore = () => {
    if (loading || refreshing || loadingMoreRef.current || pagination.page >= pagination.total_pages) return;
    fetchOrders({ page: pagination.page + 1, isLoadMore: true });
  };

  const handleTabChange = (newTab: string) => {
    setCurrentTab(newTab);
    setPagination(prev => ({ ...prev, page: 1 }));
    fetchOrders({ status: newTab, page: 1 });
  };

  const handleSearchSubmit = () => {
      const trimmed = searchTagInput.trim();
      if (!trimmed) return;
      const newTags = [...searchTags, trimmed];
      setSearchTags(newTags);
      setSearchTagInput('');
      fetchOrders({ search_values: newTags, page: 1 });
  };

  const removeSearchTag = (tag: string) => {
      const newTags = searchTags.filter(t => t !== tag);
      setSearchTags(newTags);
      fetchOrders({ search_values: newTags, page: 1 });
  };

  // Selection
  const toggleSelection = (id_online: string) => {
      setSelectedOrders(prev => {
          const next = new Set(prev);
          if (next.has(id_online)) next.delete(id_online);
          else next.add(id_online);
          return next;
      });
  };

  const isAllSelected = selectedOrders.size === orders.length && orders.length > 0;

  // Daftar objek pesanan yang dipakai aksi massal: pesanan termuat + seluruh hasil filter (bila "Pilih semua N").
  // Data termuat menimpa data pool karena lebih segar.
  const selectionPool = useMemo(() => {
    if (allOrdersPool.length === 0) return orders;
    const byId = new Map<string, any>();
    allOrdersPool.forEach(o => byId.set(o.id_online, o));
    orders.forEach(o => byId.set(o.id_online, o));
    return Array.from(byId.values());
  }, [orders, allOrdersPool]);

  // Ambil SEMUA pesanan yang cocok dengan filter aktif (semua halaman), seperti "Pilih semua N pesanan" di website
  const handleSelectAllOrders = async () => {
    if (selectingAllOrders) return;
    const PER_PAGE = 500;
    const MAX_PAGES = 20; // batas pengaman: 10.000 pesanan
    const totalPages = Math.min(MAX_PAGES, Math.max(1, Math.ceil((pagination.total_records || 0) / PER_PAGE)));
    setSelectingAllOrders(true);
    try {
      let fetched: any[] = [];
      for (let p = 1; p <= totalPages; p++) {
        const qp = new URLSearchParams({
          status: currentTab,
          page: String(p),
          per_page: String(PER_PAGE),
          search_type: searchType,
          search_values: searchTags.join(','),
          sort: sortMethod,
          date_type: dateType,
          date_start: dateStart.replace('T', ' '),
          date_end: dateEnd.replace('T', ' '),
          kurir: kurirFilters.join(','),
          ecommerce_ids: selectedEcommerces.join(','),
          has_penjualan: hasPenjualan,
          platform: platformFilter,
          filter_cetak: filterCetak,
          filter_scan: filterScan,
          filter_pengiriman: filterPengiriman,
          sku_filter: skuFilterRef.current.join(','),
          filter_resep: String(filterResep),
          skip_counts: 'true',
        });
        const res: any = await ApiService.authenticatedRequest(`/get/pesanan-v2/orders?${qp.toString()}&t=${Date.now()}`);
        if (!res || !res.status) {
          throw new Error(res?.reason || 'Gagal mengambil data pesanan');
        }
        fetched = fetched.concat((res.data || []).map(normalizeOrderFlags));
      }
      // Pesanan termuat (termasuk Kilat dari cache lokal) digabung agar tidak ada yang hilang
      const merged = new Map<string, any>();
      fetched.forEach(o => merged.set(o.id_online, o));
      orders.forEach(o => merged.set(o.id_online, o));
      const mergedList = Array.from(merged.values());
      setAllOrdersPool(mergedList);
      setSelectedOrders(new Set(mergedList.map(o => o.id_online)));
      setSelectAllMode('all');
      if ((pagination.total_records || 0) > MAX_PAGES * PER_PAGE) {
        Alert.alert('Info', `Hanya ${MAX_PAGES * PER_PAGE} pesanan pertama yang dipilih (batas maksimal).`);
      }
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal memilih semua pesanan. Coba lagi.');
    } finally {
      setSelectingAllOrders(false);
    }
  };
  
  const handleSelectAllToggle = () => {
      if (isAllSelected) {
          setSelectedOrders(new Set());
          setSelectAllMode('none');
      } else {
          setSelectedOrders(new Set(orders.map(o => o.id_online)));
          setSelectAllMode('page');
      }
  };

  // Terima Pesanan actions
  const handleAcceptSingleOrder = (order: any) => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');

    const isInstant = currentTab === 'PESANAN BARU' && isInstantOrder(order);
    if (isInstant) {
      setInstantAcceptTarget([order]);
      setInstantAcceptModalVisible(true);
      return;
    }

    const orderId = order.id_online || order.booking_sn || order.id;
    Alert.alert(
      'Terima Pesanan',
      `Pilih metode pengiriman untuk pesanan ${orderId}:`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Dropoff (Antar ke Gerai)', onPress: () => executeAcceptOrders([order], 'dropoff') },
        { text: 'Pickup (Kurir Jemput)', onPress: () => executeAcceptOrders([order], 'pickup') },
      ]
    );
  };

  // Pengingat pembayaran massal (tab Belum Dibayar): satu per satu dengan jeda supaya aman dari pembatasan chat marketplace.
  const BULK_REMINDER_MAX = 50;
  const BULK_REMINDER_DELAY_MS = 2000;
  const bulkKirimPengingat = () => {
    if (bulkReminderProgress) return;
    const picked = orders.filter(o => selectedOrders.has(o.id_online));
    const eligible = picked.filter(o => {
      const sn = o.id_online || o.order_sn || o.booking_sn;
      return (o.platform || '').toUpperCase() !== 'TIKTOK' && sn && !remindedOrderIds.has(sn);
    });
    const targets = eligible.slice(0, BULK_REMINDER_MAX);
    if (targets.length === 0) {
      Alert.alert('Pengingat', 'Tidak ada pesanan yang perlu diingatkan (semua sudah terkirim atau platform belum didukung).');
      return;
    }
    const skipped = picked.length - eligible.length;
    const sisa = eligible.length - targets.length;
    const catatan = `${skipped > 0 ? `
${skipped} pesanan dilewati (sudah diingatkan / TikTok).` : ''}${sisa > 0 ? `
Maksimal ${BULK_REMINDER_MAX} per proses; ${sisa} sisanya bisa dikirim lagi setelahnya.` : ''}`;
    Alert.alert(
      'Kirim Pengingat Pembayaran',
      `Kirim pengingat ke ${targets.length} pembeli lewat chat marketplace, satu per satu dengan jeda ${BULK_REMINDER_DELAY_MS / 1000} detik?${catatan}

Jangan tutup aplikasi sampai selesai.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Kirim',
          onPress: async () => {
            bulkReminderCancelRef.current = false;
            let ok = 0, failed = 0, done = 0, lastError = '';
            setBulkReminderProgress({ done: 0, total: targets.length });
            for (let i = 0; i < targets.length; i++) {
              if (bulkReminderCancelRef.current) break;
              const o = targets[i];
              const sn = o.id_online || o.order_sn || o.booking_sn;
              try {
                const res = await sendPaymentReminder({
                  order_id: o.id ?? o.order_id ?? 0,
                  order_sn: sn,
                  buyer_id: o.buyer_id ?? '',
                  buyer_username: o.buyer_username || '',
                  id_ecommerce: Number(o.ecommerce_id || o.id_ecommerce || 0),
                  shop_id: String(o.shop_id || o.id_toko || ''),
                  platform: (o.platform || '').toUpperCase(),
                  custom_message: '',
                });
                if (res.status || res.success) {
                  ok++;
                  setRemindedOrderIds(prev => new Set(prev).add(sn));
                } else { failed++; lastError = res.reason || 'Gagal mengirim'; }
              } catch (e: any) { failed++; lastError = e?.message || 'Gagal mengirim'; }
              done++;
              setBulkReminderProgress({ done, total: targets.length });
              if (i < targets.length - 1 && !bulkReminderCancelRef.current) {
                await new Promise(r => setTimeout(r, BULK_REMINDER_DELAY_MS));
              }
            }
            const cancelled = bulkReminderCancelRef.current;
            setBulkReminderProgress(null);
            Alert.alert(
              cancelled ? 'Pengingat Dihentikan' : 'Pengingat Selesai',
              `Terkirim: ${ok}
Gagal: ${failed}${failed > 0 && lastError ? `
(${lastError})` : ''}${cancelled ? `
Belum diproses: ${targets.length - done}` : ''}`
            );
          },
        },
      ]
    );
  };

  const bulkTerimaPesanan = () => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');

    const selectedArr = Array.from(selectedOrders);
    if (selectedArr.length === 0) return;

    const ordersToProcess = selectionPool.filter(o => selectedOrders.has(o.id_online));
    if (ordersToProcess.length === 0) return;

    // Cek apakah tab Pesanan Baru DAN SEMUA pesanan yang dipilih adalah kurir instan
    const isAllInstant = currentTab === 'PESANAN BARU' && ordersToProcess.every(isInstantOrder);
    if (isAllInstant) {
      setInstantAcceptTarget(ordersToProcess);
      setInstantAcceptModalVisible(true);
      return;
    }

    Alert.alert(
      'Terima Pesanan Massal',
      `Pilih metode pengiriman untuk ${ordersToProcess.length} pesanan yang dipilih:`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Dropoff (Antar ke Gerai)', onPress: () => executeAcceptOrders(ordersToProcess, 'dropoff') },
        { text: 'Pickup (Kurir Jemput)', onPress: () => executeAcceptOrders(ordersToProcess, 'pickup') },
      ]
    );
  };

  // Kurir Instan/Sameday (SPX Instant, Gosend, Grab, dll) hanya didukung Shopee lewat metode
  // Pickup (kurir jemput) — Dropoff selalu ditolak marketplace dengan error
  // "logistics.ship_order_unsupport_dropoff". Jangan tawarkan pilihan Dropoff untuk order instan.
  const handleInstantModalNow = () => {
    const target = instantAcceptTarget;
    setInstantAcceptModalVisible(false);
    if (!target || target.length === 0) return;

    executeAcceptOrders(target, 'pickup');
  };

  const handleInstantModalDelay = (delayMinutes: number) => {
    const target = instantAcceptTarget;
    setInstantAcceptModalVisible(false);
    if (!target || target.length === 0) return;

    executeScheduleAccept(target, delayMinutes, 'pickup');
  };

  const executeScheduleAccept = async (
    ordersToProcess: any[],
    delayMinutes: number,
    method_ship: 'pickup' | 'dropoff'
  ) => {
    if (!ordersToProcess || ordersToProcess.length === 0) return;
    setIsSchedulingInstant(true);
    try {
      const res = await scheduleAcceptOrders(ordersToProcess, delayMinutes, method_ship);
      if (res && res.status) {
        Alert.alert('Berhasil Dijadwalkan', res.message || `Pesanan akan diterima otomatis dalam ${delayMinutes} menit.`);
        setSelectedOrders(new Set());
        setSelectAllMode('none');
        await loadScheduledOrders();
      } else {
        Alert.alert('Gagal Menjadwalkan', res?.reason || 'Terjadi kesalahan saat menjadwalkan penerimaan pesanan.');
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Gagal menghubungi server.');
    } finally {
      setIsSchedulingInstant(false);
      setInstantAcceptTarget([]);
    }
  };

  const handleCancelSchedule = (order: any) => {
    const orderId = order.id_online || order.id;
    Alert.alert(
      'Batalkan Jadwal',
      `Batalkan jadwal penerimaan otomatis untuk pesanan ${orderId}? Pesanan akan tetap di Pesanan Baru dan tidak diterima otomatis.`,
      [
        { text: 'Kembali', style: 'cancel' },
        {
          text: 'Ya, Batalkan Jadwal',
          style: 'destructive',
          onPress: async () => {
            const res = await cancelScheduledAcceptOrder(orderId);
            if (res && res.status) {
              Alert.alert('Sukses', 'Jadwal penerimaan berhasil dibatalkan.');
              await loadScheduledOrders();
            } else {
              Alert.alert('Gagal', res?.message || 'Gagal membatalkan jadwal.');
            }
          },
        },
      ]
    );
  };

  const executeAcceptOrders = async (ordersToProcess: any[], method_ship: 'pickup' | 'dropoff') => {
    if (!ordersToProcess || ordersToProcess.length === 0) return;

    const isSingle = ordersToProcess.length === 1;
    if (isSingle) {
      setAcceptingOrderId(ordersToProcess[0].id_online);
    } else {
      setIsAcceptingBulk(true);
      setAcceptProgress({
        open: true,
        processed: 0,
        total: ordersToProcess.length,
        status: 'Mempersiapkan penerimaan pesanan...',
        title: 'Menerima Pesanan...'
      });
    }

    const CHUNK_SIZE = 10;
    const accumulatedResults: any[] = [];

    try {
      for (let i = 0; i < ordersToProcess.length; i += CHUNK_SIZE) {
        const chunk = ordersToProcess.slice(i, i + CHUNK_SIZE);
        if (!isSingle) {
          setAcceptProgress(prev => ({
            ...prev,
            status: `Memproses ${i + 1} - ${Math.min(i + CHUNK_SIZE, ordersToProcess.length)} dari ${ordersToProcess.length}`
          }));
        }

        const res = await acceptOrders(chunk, method_ship);
        accumulatedResults.push(...res.results);

        if (!isSingle) {
          setAcceptProgress(prev => ({ ...prev, processed: Math.min(i + chunk.length, ordersToProcess.length) }));
        }
      }
    } catch (e: any) {
      console.error('[PesananV2] Error in executeAcceptOrders:', e);
    } finally {
      if (isSingle) {
        setAcceptingOrderId(null);
      } else {
        setAcceptProgress({ open: false, processed: 0, total: 0, status: '', title: '' });
        setIsAcceptingBulk(false);
      }
    }

    const successCount = accumulatedResults.filter(r => r.success).length;
    const rejectedItems = accumulatedResults.filter(r => !r.success);
    const failCount = rejectedItems.length;
    const hasLogisticsError = rejectedItems.some(r => r.hasLogisticsError);

    if (failCount === 0) {
      Alert.alert('Sukses', `Berhasil menerima ${successCount} pesanan.`);
      setSelectedOrders(new Set());
      fetchOrders({ isRefresh: true });
      syncLiveOrders();
    } else {
      // If courier pickup error occurred, offer option to switch to Dropoff (matches web Plexseller)
      if (method_ship === 'pickup' && hasLogisticsError) {
        Alert.alert(
          'Gagal Booking Pickup',
          `Berhasil: ${successCount}\nGagal: ${failCount}\n\nBeberapa pesanan gagal diproses dengan penjemputan kurir (Pickup).\n\nApakah Anda ingin mencoba memproses pesanan yang gagal menggunakan metode Dropoff (Antar ke Gerai)?`,
          [
            {
              text: 'Tutup',
              style: 'cancel',
              onPress: () => {
                setSelectedOrders(new Set());
                fetchOrders({ isRefresh: true });
                syncLiveOrders();
              }
            },
            {
              text: 'Ganti ke Dropoff',
              onPress: () => {
                const failedOrders = rejectedItems.map(r => r.originalOrder);
                executeAcceptOrders(failedOrders, 'dropoff');
              }
            }
          ]
        );
      } else {
        const reasons = rejectedItems.map(r => `${r.order_id}: ${r.reason || 'Gagal diproses'}`);
        const errorText = reasons.slice(0, 10).join('\n- ');
        const moreText = reasons.length > 10 ? `\n...dan ${reasons.length - 10} pesanan lainnya` : '';
        Alert.alert(
          'Hasil Terima Pesanan',
          `Berhasil: ${successCount}\nGagal: ${failCount}\n\nDetail Gagal:\n- ${errorText}${moreText}`,
          [
            {
              text: 'OK',
              onPress: () => {
                setSelectedOrders(new Set());
                fetchOrders({ isRefresh: true });
                syncLiveOrders();
              }
            }
          ]
        );
      }
    }
  };

  // Bulk actions
  const bulkBuatPenjualan = async () => {
      if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');
      
      const selectedArr = Array.from(selectedOrders);
      if (selectedArr.length === 0) return;

      Alert.alert(
          'Konfirmasi',
          `Buat penjualan untuk ${selectedArr.length} pesanan?`,
          [
              { text: 'Batal', style: 'cancel' },
              { text: 'Ya, Buat', onPress: () => executeBulkBuatPenjualan(selectedArr) }
          ]
      );
  };

  const executeBulkBuatPenjualan = async (selectedArr: string[]) => {
      setBuatProgress({ open: true, processed: 0, total: selectedArr.length, status: 'Mempersiapkan...', title: 'Membuat Penjualan...' });
      
      const ordersToProcess = selectionPool.filter(o => selectedOrders.has(o.id_online));
      
      const CHUNK_SIZE = 5;
      let successCount = 0;
      let failCount = 0;
      let errorReasons: string[] = [];

      for (let i = 0; i < ordersToProcess.length; i += CHUNK_SIZE) {
          const chunk = ordersToProcess.slice(i, i + CHUNK_SIZE);
          setBuatProgress(prev => ({ ...prev, status: `Memproses ${i+1} - ${Math.min(i+CHUNK_SIZE, ordersToProcess.length)} dari ${ordersToProcess.length}` }));

          try {
              const payloads = await Promise.all(chunk.map(async (o) => {
                  try {
                      // Fetch detail for latest items
                      const detailRes = await ApiService.authenticatedRequest(`/get/ecommerce/order?id=${o.id_online}&id_ecommerce=${o.ecommerce_id}`);
                      if (!detailRes?.status) {
                          return { _error: true, message: detailRes?.reason || detailRes?.message || `Gagal mengambil detail pesanan ${o.id_online}` };
                      }
                      const d = detailRes.data;
                      return {
                          platform: d.from || o.platform,
                          id: d.id || o.id_online,
                          barang: (d.items || []).map((it: any) => ({
                              price: it.price_after_discount ?? it.price ?? 0,
                              name: it.name,
                              sku: it.sku,
                              qty: it.qty,
                              id_online: it.id_online,
                              id_parent: it.id_parent,
                          })),
                          id_ecommerce: d.id_ecommerce || o.ecommerce_id,
                          date: typeof d.date === 'string' ? d.date : new Date().toISOString(),
                          invoice: d.invoice,
                          from_import: false,
                          booking_sn: d.booking_sn,
                          orderType: d.orderType,
                          isBookingOrder: !!d.booking_sn,
                          update_stok: true // Optional config
                      };
                  } catch (e: any) {
                      return { _error: true, message: e?.message || `Error mengambil detail pesanan ${o.id_online}` };
                  }
              }));

              const validPayloads = payloads.filter(p => !p._error);
              const errorPayloads = payloads.filter(p => p._error);

              failCount += errorPayloads.length;
              errorPayloads.forEach(p => errorReasons.push(p.message));

              if (validPayloads.length > 0) {
                  const res = await ApiService.authenticatedRequest('/ecommerce/pesanan', {
                      method: 'POST',
                      body: JSON.stringify(validPayloads)
                  });
                  if (res?.status) {
                      successCount += validPayloads.length;
                  } else {
                      failCount += validPayloads.length;
                      const err = res?.reason || res?.message || res?.error || res?.data;
                      if (typeof err === 'string') {
                          if (err.includes('<html') || err.includes('<!DOCTYPE')) {
                              errorReasons.push('Terjadi kesalahan 500 Internal Server Error di backend.');
                          } else {
                              errorReasons.push(err);
                          }
                      } else if (err) {
                          errorReasons.push(JSON.stringify(err));
                      } else if (typeof res === 'string' && (res.includes('<html') || res.includes('<!DOCTYPE'))) {
                          errorReasons.push('Terjadi kesalahan 500 Internal Server Error di backend.');
                      } else {
                          errorReasons.push(`Gagal membuat penjualan.`);
                      }
                  }
              }
          } catch (e: any) {
              failCount += chunk.length;
              if (e?.message) errorReasons.push(e.message);
          }

          setBuatProgress(prev => ({ ...prev, processed: i + chunk.length }));
      }

      setBuatProgress({ open: false, processed: 0, total: 0, status: '', title: '' });
      const uniqueErrors = Array.from(new Set(errorReasons)).filter(Boolean);
      const errorText = uniqueErrors.length > 0 ? `\n\nAlasan:\n- ${uniqueErrors.join('\n- ')}` : '';
      Alert.alert('Hasil Buat Penjualan', `Berhasil: ${successCount}\nGagal: ${failCount}${errorText}`);
      setSelectedOrders(new Set());
      fetchOrders({ page: 1 });
  };

  const bulkBuatRetur = async () => {
      if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');
      
      const picked = selectionPool.filter(o => selectedOrders.has(o.id_online));
      if (picked.length === 0) return;

      // Pesanan yang sudah diretur dilewati (server juga idempoten, tapi tidak perlu diproses ulang)
      const alreadyReturned = picked.filter(o => o.has_retur || o.retur || o.isReturned);
      const target = picked.filter(o => !(o.has_retur || o.retur || o.isReturned));
      if (target.length === 0) {
          Alert.alert('Buat Retur', 'Semua pesanan yang dipilih sudah diretur.');
          return;
      }
      const selectedArr = target.map(o => o.id_online);
      const skipText = alreadyReturned.length > 0 ? `\n(${alreadyReturned.length} pesanan yang sudah diretur dilewati.)` : '';

      // Pesanan yang masih berjalan di marketplace (belum dibatalkan): retur tetap boleh, tapi stok ikut kembali.
      const aktif = target.filter(o => {
          const s = String(o.status || '').toUpperCase();
          return s !== 'DIBATALKAN';
      });
      const lanjut = async () => {
          // Peringatan: resep pada pesanan ini belum punya "Barang Tujuan Retur" (sama dengan website)
          if (!(await konfirmasiResepRetur(selectedArr, 'membuat retur'))) return;

          // Status tidak wajar (mis. Selesai, Pesanan Baru, Siap Dikirim): server menolak retur tanpa catatan alasan >= 20
          // karakter. Catatan diminta SEKALI di sini (sebelum ProgressModal terbuka; dua Modal tidak bisa tampil bersamaan
          // di iOS) dan berlaku untuk semua pesanan tersebut.
          const perluCatatan = target.filter(o => perluCatatanRetur(o.status));
          let catatanRetur: string | undefined;
          if (perluCatatan.length > 0) {
              const c = await mintaCatatanRetur.minta(
                  perluCatatan[0].id_online,
                  `${perluCatatan.length} pesanan berstatus tidak wajar untuk diretur (mis. Selesai atau belum dikirim). Retur akan menambah stok di gudang retur. Catatan ini berlaku untuk semua pesanan tersebut.`
              );
              if (!c) return;
              catatanRetur = c;
          }
          executeBulkBuatRetur(selectedArr, catatanRetur);
      };

      if (aktif.length === 0) {
          Alert.alert(
              'Konfirmasi',
              `Buat retur untuk ${selectedArr.length} pesanan?${skipText}`,
              [
                  { text: 'Batal', style: 'cancel' },
                  { text: 'Ya, Buat', onPress: lanjut }
              ]
          );
          return;
      }

      const label = (s: string) => {
          switch ((s || '').toUpperCase()) {
              case 'PESANAN BARU': return 'Pesanan Baru';
              case 'DIPROSES': return 'Siap Dikirim';
              case 'PERJALANAN': return 'Perjalanan';
              case 'SELESAI': return 'Selesai';
              case 'PEMBATALAN': return 'Menunggu Pembatalan';
              case 'BELUM DIBAYAR': return 'Belum Dibayar';
              default: return s || 'Status lain';
          }
      };
      const perStatus = new Map<string, number>();
      aktif.forEach(o => perStatus.set(label(o.status), (perStatus.get(label(o.status)) || 0) + 1));
      const rincian = Array.from(perStatus.entries()).map(([k, v]) => `• ${k}: ${v} pesanan`).join('\n');
      const tanpaPenjualan = aktif.filter(o => !o.has_penjualan).length;
      const catatanPenjualan = tanpaPenjualan > 0
          ? `\n\n${tanpaPenjualan} pesanan belum dibuat penjualannya — retur untuk pesanan itu akan ditolak sistem (stok memang belum berkurang).`
          : '';

      Alert.alert(
          '⚠️ Pesanan belum dibatalkan',
          `${aktif.length} dari ${selectedArr.length} pesanan masih berstatus aktif di marketplace:\n${rincian}\n\n` +
          'Jika diretur, stok barang akan DIKEMBALIKAN ke gudang dan pesanan ditandai diretur, padahal pesanan ini mungkin masih akan dikirim atau sudah diterima pembeli. ' +
          `Stok bisa jadi lebih besar dari stok fisik.${catatanPenjualan}${skipText}\n\nTetap buat retur?`,
          [
              { text: 'Batal', style: 'cancel' },
              { text: 'Tetap Retur', style: 'destructive', onPress: lanjut }
          ]
      );
  };

  const executeBulkBuatRetur = async (selectedArr: string[], catatanRetur?: string) => {
      setBuatProgress({ open: true, processed: 0, total: selectedArr.length, status: 'Mempersiapkan...', title: 'Membuat Retur...' });

      const idSet = new Set(selectedArr);
      const ordersToProcess = selectionPool.filter(o => idSet.has(o.id_online));

      const CHUNK_SIZE = 5;
      let successCount = 0;
      let failCount = 0;
      let errorReasons: string[] = [];
      let successIds: string[] = [];

      for (let i = 0; i < ordersToProcess.length; i += CHUNK_SIZE) {
          const chunk = ordersToProcess.slice(i, i + CHUNK_SIZE);
          setBuatProgress(prev => ({ ...prev, status: `Memproses ${i+1} - ${Math.min(i+CHUNK_SIZE, ordersToProcess.length)} dari ${ordersToProcess.length}` }));

          try {
              const payloads = await Promise.all(chunk.map(async (o) => {
                  try {
                      // Fetch detail for latest items
                      const detailRes = await ApiService.authenticatedRequest(`/get/ecommerce/order?id=${o.id_online}&id_ecommerce=${o.ecommerce_id}`);
                      if (!detailRes?.status) {
                          return { _error: true, message: detailRes?.reason || detailRes?.message || `Gagal mengambil detail pesanan ${o.id_online}` };
                      }
                      const d = detailRes.data;
                      return {
                          platform: d.from || o.platform,
                          id: d.id || o.id_online,
                          barang: (d.items || []).map((it: any) => ({
                              price: it.price_after_discount ?? it.price ?? 0,
                              name: it.name,
                              sku: it.sku,
                              qty: it.qty,
                              id_online: it.id_online,
                              id_parent: it.id_parent,
                          })),
                          id_ecommerce: d.id_ecommerce || o.ecommerce_id,
                          date: typeof d.date === 'string' ? d.date : new Date().toISOString(),
                          invoice: d.invoice,
                          from_import: false,
                          booking_sn: d.booking_sn,
                          orderType: d.orderType,
                          isBookingOrder: !!d.booking_sn,
                          update_stok: true,
                          catatan: catatanRetur && perluCatatanRetur(o.status) ? catatanRetur : undefined,
                      };
                  } catch (e: any) {
                      return { _error: true, message: e?.message || `Error mengambil detail pesanan ${o.id_online}` };
                  }
              }));

              const validPayloads = payloads.filter(p => !p._error);
              const errorPayloads = payloads.filter(p => p._error);

              failCount += errorPayloads.length;
              errorPayloads.forEach(p => errorReasons.push(p.message));

              if (validPayloads.length > 0) {
                  const res = await ApiService.authenticatedRequest('/ecommerce/pembatalan', {
                      method: 'POST',
                      body: JSON.stringify(validPayloads)
                  });
                  if (res?.status) {
                      successCount += validPayloads.length;
                      validPayloads.forEach(p => successIds.push(p.id));
                  } else {
                      failCount += validPayloads.length;
                      const err = res?.reason || res?.message || res?.error || res?.data;
                      if (typeof err === 'string') {
                          if (err.includes('<html') || err.includes('<!DOCTYPE')) {
                              errorReasons.push('Terjadi kesalahan 500 Internal Server Error di backend.');
                          } else {
                              errorReasons.push(err);
                          }
                      } else if (Array.isArray(err) && err.length > 0) {
                          // reason dari server = [{ id, reason }]; tampilkan teksnya (mis. penolakan pesanan SELESAI tanpa catatan)
                          err.forEach((r: any) => errorReasons.push(typeof r === 'string' ? r : (r?.reason ?? JSON.stringify(r))));
                      } else if (err) {
                          errorReasons.push(JSON.stringify(err));
                      } else if (typeof res === 'string' && (res.includes('<html') || res.includes('<!DOCTYPE'))) {
                          errorReasons.push('Terjadi kesalahan 500 Internal Server Error di backend.');
                      } else {
                          errorReasons.push(`Gagal membuat retur.`);
                      }
                  }
              }
          } catch (e: any) {
              failCount += chunk.length;
              if (e?.message) errorReasons.push(e.message);
          }

          setBuatProgress(prev => ({ ...prev, processed: i + chunk.length }));
      }

      setBuatProgress({ open: false, processed: 0, total: 0, status: '', title: '' });
      const uniqueErrors = Array.from(new Set(errorReasons)).filter(Boolean);
      const errorText = uniqueErrors.length > 0 ? `\n\nAlasan Gagal:\n- ${uniqueErrors.join('\n- ')}` : '';
      const successText = successIds.length > 0 ? `\n\nPesanan berikut berhasil diretur:\n- ${successIds.join('\n- ')}` : '';
      Alert.alert('Hasil Buat Retur', `Berhasil: ${successCount}\nGagal: ${failCount}${successText}${errorText}`);
      setSelectedOrders(new Set());
      fetchOrders({ page: 1 });
  };

  // Terima Pembatalan / Tolak Pembatalan (tab PEMBATALAN) — matches web Plexseller (Pesanan.tsx)
  const bulkTerimaPembatalan = () => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');

    const selectedArr = Array.from(selectedOrders);
    if (selectedArr.length === 0) return;

    Alert.alert(
      'Terima Pembatalan',
      `Terima pembatalan untuk ${selectedArr.length} pesanan yang dipilih?`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Ya, Terima', onPress: () => executeAcceptCancellation(selectedArr) },
      ]
    );
  };

  const executeAcceptCancellation = async (selectedArr: string[]) => {
    const ordersToProcess = selectionPool.filter(o => selectedOrders.has(o.id_online));
    if (ordersToProcess.length === 0) return;

    setIsCancelActionLoading(true);
    try {
      const res = await acceptCancellation(ordersToProcess);
      const failedReasons = res.results.filter(r => !r.success).map(r => `${r.id}: ${r.reason || 'Gagal diproses'}`);
      const errorText = failedReasons.length > 0 ? `\n\nDetail Gagal:\n- ${failedReasons.slice(0, 10).join('\n- ')}` : '';
      Alert.alert('Hasil Terima Pembatalan', `Berhasil: ${res.successCount}\nGagal: ${res.failCount}${errorText}`);
    } finally {
      setIsCancelActionLoading(false);
      setSelectedOrders(new Set());
      fetchOrders({ isRefresh: true });
    }
  };

  const bulkTolakPembatalan = () => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');
    if (selectedOrders.size === 0) return;
    setCancelReasonModalVisible(true);
  };

  const executeRejectCancellation = async (reason: TCancelRejectReason) => {
    const selectedArr = Array.from(selectedOrders);
    const ordersToProcess = selectionPool.filter(o => selectedOrders.has(o.id_online));
    if (ordersToProcess.length === 0) {
      setCancelReasonModalVisible(false);
      return;
    }

    setIsCancelActionLoading(true);
    try {
      const res = await rejectCancellation(ordersToProcess, reason);
      const failedReasons = res.results.filter(r => !r.success).map(r => `${r.id}: ${r.reason || 'Gagal diproses'}`);
      const errorText = failedReasons.length > 0 ? `\n\nDetail Gagal:\n- ${failedReasons.slice(0, 10).join('\n- ')}` : '';
      Alert.alert('Hasil Tolak Pembatalan', `Berhasil: ${res.successCount}\nGagal: ${res.failCount}${errorText}`);
    } finally {
      setIsCancelActionLoading(false);
      setCancelReasonModalVisible(false);
      setSelectedOrders(new Set());
      fetchOrders({ isRefresh: true });
    }
  };

  // Tolak Pesanan (Seller Order Cancellation)
  const bulkTolakPesanan = () => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');
    if (selectedOrders.size === 0) return;
    setTolakSingleOrder(null);
    setTolakPesananModalVisible(true);
  };

  const rejectSingleOrder = (order: any) => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');
    setTolakSingleOrder(order);
    setTolakPesananModalVisible(true);
  };

  const closeTolakPesananModal = () => {
    setTolakPesananModalVisible(false);
    setTolakSingleOrder(null);
  };

  const executeTolakPesanan = async (reasonsByPlatform: Record<string, string>) => {
    const ordersToProcess = tolakSingleOrder
      ? [tolakSingleOrder]
      : selectionPool.filter(o => selectedOrders.has(o.id_online));
    if (ordersToProcess.length === 0) {
      closeTolakPesananModal();
      return;
    }

    setIsTolakPesananLoading(true);
    try {
      const res = await cancelSellerOrders(ordersToProcess, reasonsByPlatform);

      const successfulIds = new Set(res.results.filter(r => r.success).map(r => r.order_id));
      const failedItems = res.results.filter(r => !r.success);

      if (res.successCount > 0) {
        // Filter pesanan yang berhasil dibatalkan jika di tab PESANAN BARU / SIAP DIKIRIM
        if (currentTab === 'PESANAN BARU' || currentTab === 'SIAP DIKIRIM') {
          setOrders(prev => prev.filter(o => !successfulIds.has(o.id_online)));
        } else {
          setOrders(prev => prev.map(o => successfulIds.has(o.id_online) ? { ...o, status: 'DIBATALKAN' } : o));
        }

        setSelectedOrders(prev => {
          const next = new Set(prev);
          successfulIds.forEach(id => next.delete(id));
          return next;
        });
      }

      closeTolakPesananModal();

      if (failedItems.length > 0) {
        const failedDetails = failedItems.slice(0, 5).map(f => `• ${f.order_id}: ${f.reason}`).join('\n');
        const moreCount = failedItems.length > 5 ? `\n...dan ${failedItems.length - 5} pesanan lainnya.` : '';
        Alert.alert(
          'Hasil Tolak Pesanan',
          `Berhasil: ${res.successCount}\nGagal: ${res.failCount}\n\nDetail Gagal:\n${failedDetails}${moreCount}`,
          [{ text: 'OK', onPress: () => { fetchOrders({ isRefresh: true }); syncLiveOrders(); } }]
        );
      } else {
        Alert.alert('Sukses', `Berhasil membatalkan ${res.successCount} pesanan.`, [
          { text: 'OK', onPress: () => { fetchOrders({ isRefresh: true }); syncLiveOrders(); } }
        ]);
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Gagal membatalkan pesanan.');
    } finally {
      setIsTolakPesananLoading(false);
    }
  };

  const handlePrintLabels = async () => {
    if (!userInfo.canUpdate) return Alert.alert('Permission Error', 'Anda tidak memiliki akses.');
    
    const selectedArr = Array.from(selectedOrders);
    if (selectedArr.length === 0) return;

    const ordersToProcess = selectionPool.filter(o => selectedOrders.has(o.id_online));
    setCetakLoading(true);

    try {
        // Setting "Urutan Label" (sama dengan Pesanan V2 web): peringkat per pesanan dihitung dari item pesanan,
        // lalu hasil label diurutkan sesudah diambil (server mengembalikan per toko, jadi urutan payload tidak dijamin terjaga).
        let resiRanks = new Map<string, number>();
        try {
            const settingsRes = await ApiService.get('/get/settings');
            const sortMethod = normalizeResiSortMethod(
                (Array.isArray(settingsRes?.data) ? settingsRes.data : []).find((s: any) => s.setting === 'shipping_label_sort_method')?.value
            );
            resiRanks = buildResiSortRanks(
                ordersToProcess.map((o: any) => ({ id: String(o.id_online), items: o.items || [] })),
                sortMethod
            );
        } catch (sortErr) {
            console.warn('Gagal membaca pengaturan urutan label, memakai urutan pilihan:', sortErr);
        }

        const payload = ordersToProcess.map(o => ({
            id_ecommerce: o.ecommerce_id,
            order_id: o.id_online,
            booking_sn: o.booking_sn || null,
            A6: true,
        }));

        const res = await ApiService.authenticatedRequest('/ecommerce/ship_label', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        const rawList = Array.isArray(res.data) ? res.data : [res];
        const list = sortLabelsByRank(rawList, resiRanks);

        // Fetch recipe details if Shopee orders are present (pencocokan berbasis ID di printHelper)
        const shopeeOrders = list.filter((it: any) => !it.error && it.data && it.platform === 'SHOPEE' && it.type === 'data');
        let recipeRows: any[] = [];
        if (shopeeOrders.length > 0) {
          try {
            const orderIds = shopeeOrders.map((it: any) => it.order_id);
            const recipeRes = await ApiService.authenticatedRequest('/resi_recipe_details', {
              method: 'POST',
              body: JSON.stringify({ order_ids: orderIds }),
            });
            if (recipeRes?.status && Array.isArray(recipeRes.data)) {
              recipeRows = recipeRes.data;
            }
          } catch (recipeErr) {
            console.warn('Failed to fetch recipe details for labels:', recipeErr);
          }
        }

        const { processShippingLabels } = require('../../utils/printHelper');
        const processed = processShippingLabels(list, recipeRows, await fetchResepFontPt());

        if (processed.error) {
            throw new Error(processed.error);
        }

        navigation.navigate('LabelPreview', { 
            html: processed.html, 
            pdfUrl: processed.pdfUrl, 
            title: `Label Pengiriman (${ordersToProcess.length})`
        });
        if (processed.failedInfo) {
            Alert.alert('Sebagian resi gagal', processed.failedInfo);
        }

    } catch (e: any) {
        Alert.alert('Gagal', e.message);
    } finally {
        setCetakLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#D97706" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Pesanan V2</Text>
        <View style={styles.headerRight}>
            {isSyncing && (
              <ActivityIndicator size="small" color="#D97706" style={{ marginRight: 8 }} />
            )}
            {currentTab === 'BELUM DIBAYAR' && (
              <TouchableOpacity
                onPress={() => setTemplateModalVisible(true)}
                style={styles.iconButton}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="settings-outline" size={22} color="#D97706" />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onRefresh} style={styles.iconButton}>
                <Ionicons name="refresh" size={22} color="#4B5563" />
            </TouchableOpacity>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {STATUS_TABS.map((tab) => {
                  const isActive = currentTab === tab.value;
                  const count = tabCounts[tab.value] || 0;
                  return (
                      <TouchableOpacity
                          key={tab.value}
                          style={[styles.tabButton, isActive && styles.tabButtonActive]}
                          onPress={() => handleTabChange(tab.value)}
                      >
                          <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{tab.label}</Text>
                          {count > 0 && (
                              <View style={[styles.badge, isActive && styles.badgeActive]}>
                                  <Text style={[styles.badgeText, isActive && styles.badgeTextActive]}>{count > 99 ? '99+' : count}</Text>
                              </View>
                          )}
                      </TouchableOpacity>
                  );
              })}
          </ScrollView>
      </View>

      {/* Filter & Search Bar */}
      <View style={[styles.filterBar, isTabletLandscape && styles.filterBarLandscape]}>
          {isTabletLandscape && (
              <View style={styles.searchTypePillsContainer}>
                  {(["order_id", "no_resi", "buyer_username", "sku"]).map((t) => (
                      <TouchableOpacity
                          key={t}
                          style={[styles.searchTypePill, searchType === t && styles.searchTypePillActive]}
                          onPress={() => setSearchType(t as any)}
                      >
                          <Text style={[styles.searchTypePillText, searchType === t && styles.searchTypePillTextActive]}>
                              {t === "order_id" ? "Order ID" : t === "no_resi" ? "No Resi" : t === "buyer_username" ? "Username" : "SKU"}
                          </Text>
                      </TouchableOpacity>
                  ))}
              </View>
          )}
          <View style={styles.searchContainer}>
              <Ionicons name="search" size={18} color="#9CA3AF" style={{ marginLeft: 8 }} />
              <TextInput
                  style={styles.searchInput}
                  placeholder={`Cari ${searchType === 'order_id' ? 'Order ID' : searchType === 'no_resi' ? 'No Resi' : searchType === 'buyer_username' ? 'Username' : 'SKU'}... (Enter)`}
                  value={searchTagInput}
                  onChangeText={setSearchTagInput}
                  onSubmitEditing={handleSearchSubmit}
              />
          </View>
          <TouchableOpacity style={isTabletLandscape ? styles.filterButtonTablet : styles.filterButton} onPress={() => setFilterOpen(true)}>
              {isTabletLandscape && <Text style={styles.filterButtonTextTablet}>Filter & Toko</Text>}
              <Ionicons name="filter" size={18} color="#4B5563" />
              {skuFilter.length > 0 && (
                  <View style={styles.filterBadge}><Text style={styles.filterBadgeText}>{skuFilter.length}</Text></View>
              )}
          </TouchableOpacity>
      </View>
      {/* Search Tags */}
      {searchTags.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.searchTagsScroll} contentContainerStyle={styles.searchTagsContainer}>
              {searchTags.map(tag => (
                  <View key={tag} style={styles.searchTag}>
                      <Text style={styles.searchTagText}>{tag}</Text>
                      <TouchableOpacity onPress={() => removeSearchTag(tag)}>
                          <Ionicons name="close-circle" size={16} color="#D97706" />
                      </TouchableOpacity>
                  </View>
              ))}
          </ScrollView>
      )}

      {/* Active Selection Bar */}
      {selectedOrders.size > 0 && (
          <View style={styles.selectionBar}>
              <Text style={styles.selectionText}>{selectedOrders.size} Dipilih</Text>
              {!isBookingOnlyType(orderTypeFilter) && selectedOrders.size < (pagination.total_records || 0) && (
                  <TouchableOpacity onPress={handleSelectAllOrders} disabled={selectingAllOrders} style={styles.selectAllOrdersBtn}>
                      {selectingAllOrders ? (
                          <ActivityIndicator size="small" color="#D97706" />
                      ) : (
                          <Text style={styles.selectAllOrdersText}>Pilih semua {(pagination.total_records || 0).toLocaleString('id-ID')}</Text>
                      )}
                  </TouchableOpacity>
              )}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.selectionActions}>
                  {currentTab === 'PESANAN BARU' && (
                      <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
                          onPress={bulkTerimaPesanan}
                          disabled={isAcceptingBulk}
                      >
                          <Text style={styles.actionBtnText}>Terima Pesanan</Text>
                      </TouchableOpacity>
                  )}
                  {(currentTab === 'PESANAN BARU' || currentTab === 'SIAP DIKIRIM' || currentTab === 'SEMUA') && (
                      <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                          onPress={bulkTolakPesanan}
                          disabled={isTolakPesananLoading}
                      >
                          <Text style={styles.actionBtnText}>Tolak Pesanan</Text>
                      </TouchableOpacity>
                  )}
                  {currentTab === 'BELUM DIBAYAR' && (
                      bulkReminderProgress ? (
                          <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: '#FDE68A' }]}
                              onPress={() => { bulkReminderCancelRef.current = true; }}
                          >
                              <Text style={[styles.actionBtnText, { color: '#92400E' }]}>{`Mengirim ${bulkReminderProgress.done}/${bulkReminderProgress.total} (hentikan)`}</Text>
                          </TouchableOpacity>
                      ) : (
                          <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: '#F59E0B' }]}
                              onPress={bulkKirimPengingat}
                          >
                              <Text style={styles.actionBtnText}>Kirim Pengingat</Text>
                          </TouchableOpacity>
                      )
                  )}
                  {currentTab === 'PEMBATALAN' && (
                      <>
                          <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
                              onPress={bulkTerimaPembatalan}
                              disabled={isCancelActionLoading}
                          >
                              <Text style={styles.actionBtnText}>Terima Pembatalan</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                              onPress={bulkTolakPembatalan}
                              disabled={isCancelActionLoading}
                          >
                              <Text style={styles.actionBtnText}>Tolak Pembatalan</Text>
                          </TouchableOpacity>
                      </>
                  )}
                  {currentTab !== 'PEMBATALAN' && (
                      <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#EF4444' }]} onPress={bulkBuatRetur}>
                          <Text style={styles.actionBtnText}>Buat Retur</Text>
                      </TouchableOpacity>
                  )}
                  {currentTab !== 'PEMBATALAN' && currentTab !== 'DIBATALKAN' && (
                      <TouchableOpacity style={styles.actionBtn} onPress={bulkBuatPenjualan}>
                          <Text style={styles.actionBtnText}>Buat Penjualan</Text>
                      </TouchableOpacity>
                  )}
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: '#F3F4F6' }]} onPress={handlePrintLabels}>
                      <Text style={[styles.actionBtnText, { color: '#374151' }]}>Cetak</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.clearBtn} onPress={() => setSelectedOrders(new Set())}>
                      <Ionicons name="close" size={20} color="#EF4444" />
                  </TouchableOpacity>
              </ScrollView>
          </View>
      )}

      {/* List */}
      {loading && orders.length === 0 ? (
          <View style={styles.center}><ActivityIndicator size="large" color="#D97706" /></View>
      ) : (
          <FlatList
              data={orders}
              keyExtractor={(it) => `${it.id_online}-${it.ecommerce_id}`}
              contentContainerStyle={[styles.listContent, isTabletLandscape && styles.listContentLandscape]}
              renderItem={({ item }) => {
                  const cardProps = {
                      order: item,
                      isSelected: selectedOrders.has(item.id_online),
                      onToggleSelect: () => toggleSelection(item.id_online),
                      isUnpaidTab: currentTab === 'BELUM DIBAYAR',
                      isPesananBaruTab: currentTab === 'PESANAN BARU',
                      isReminded: remindedOrderIds.has(item.id_online || item.order_sn || item.booking_sn),
                      onOpenTemplateSetting: () => setTemplateModalVisible(true),
                      onReminderSuccess: (sn: string) => {
                        setRemindedOrderIds((prev) => new Set(prev).add(sn));
                      },
                      onAcceptOrder: handleAcceptSingleOrder,
                      isAccepting: acceptingOrderId === item.id_online,
                      scheduledInfo: scheduledOrdersMap[item.id_online],
                      onCancelSchedule: handleCancelSchedule,
                      onRejectOrder: rejectSingleOrder,
                      onPress: () => {
                           navigation.navigate('OrderDetail', {
                              // For kilat orders: pass booking_sn so detail screen can use it
                              id: item.isBookingOrder
                                ? (item.order_sn || item.booking_sn || item.id_online)
                                : item.id_online,
                              id_ecommerce: item.ecommerce_id,
                              scan_timestamp: item.scan_timestamp,
                              print: item.print,
                              print_timestamp: item.print_timestamp,
                              scanned: item.scanned,
                              packed: item.packed,
                              pack_timestamp: item.pack_timestamp,
                              booking_sn: item.isBookingOrder ? item.booking_sn : undefined,
                              buyer_username: item.buyer_username,
                              buyer_id: item.buyer_id,
                              platform: item.platform,
                              ecommerce_name: item.ecommerce_name,
                              shop_id: item.shop_id || item.id_toko,
                              order_status: item.status,
                              has_penjualan: item.has_penjualan,
                              has_retur: item.has_retur || item.retur || item.isReturned,
                              retur_status: item.retur_status ?? null,
                              source: 'pesanan_v2',
                              payment_method: item.payment_method,
                              // Nama varian per SKU/id_online dari daftar (endpoint detail tidak mengirim varian)
                              variasi_map: buildVariasiMap(item.items),
                              // Pass cached kilat data so detail screen shows items & shipping without extra API call
                              kilat_order_data: item.isBookingOrder ? {
                                buyer_username: item.buyer_username,
                                buyer_city: item.buyer_city,
                                nama_kurir: item.nama_kurir,
                                no_resi: item.no_resi,
                                tanggal_order: item.tanggal_order,
                                total_harga: item.total_harga,
                                ecommerce_name: item.ecommerce_name,
                                platform: item.platform,
                                status: item.status,
                                items: (item.items || []).map((it: any) => ({
                                  sku: it.sku || '-',
                                  nama: it.nama || it.name || '-',
                                  qty: it.qty || 1,
                                  harga_jual: it.harga_jual || it.price || 0,
                                })),
                              } : undefined,
                           });
                      },
                  };
                  return isTabletLandscape ? (
                      <PesananV2WebOrderCard {...cardProps} />
                  ) : (
                      <PesananV2OrderCard {...cardProps} />
                  );
              }}
              onEndReached={loadMore}
              onEndReachedThreshold={0.5}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#D97706']} />}
              ListFooterComponent={<View style={{ padding: 20 }}>{(loading || refreshing || loadingMore) && orders.length > 0 && <ActivityIndicator color="#D97706" />}</View>}
          />
      )}

      {/* Filter Modal */}
      <PesananV2FilterModal
          visible={filterOpen}
          onClose={() => setFilterOpen(false)}
          state={{ searchType, sortMethod, dateType, dateStart, dateEnd, orderTypeFilter, hasPenjualan, kurirFilters, platformFilter, filterCetak, filterScan, filterPengiriman, currentTab, filterResep, selectedEcommerces, skuFilter }}
          setters={{ setSearchType, setSortMethod, setDateType, setDateStart, setDateEnd, setOrderTypeFilter, setHasPenjualan, setKurirFilters, setPlatformFilter, setFilterCetak, setFilterScan, setFilterPengiriman, setFilterResep, setSelectedEcommerces, setSkuFilter }}
          onApply={() => { setFilterOpen(false); fetchOrders({ page: 1 }); }}
          filterCounts={filterCounts}
          ecommerceList={ecommerceList}
      />

      {/* Progress Modal */}
      <ProgressModal
          visible={buatProgress.open}
          title={buatProgress.title || "Membuat Penjualan..."}
          status={buatProgress.status}
          progress={buatProgress.total > 0 ? (buatProgress.processed / buatProgress.total) : 0}
          processed={buatProgress.processed}
          total={buatProgress.total}
      />

      {/* Catatan alasan retur untuk pesanan SELESAI (min. 20 karakter) */}
      <CatatanReturModal
          visible={!!mintaCatatanRetur.state}
          pesan={mintaCatatanRetur.state?.pesan}
          onCancel={mintaCatatanRetur.batal}
          onSubmit={mintaCatatanRetur.kirim}
      />

      {/* Accept Progress Modal */}
      <ProgressModal
          visible={acceptProgress.open}
          title={acceptProgress.title || "Menerima Pesanan..."}
          status={acceptProgress.status}
          progress={acceptProgress.total > 0 ? (acceptProgress.processed / acceptProgress.total) : 0}
          processed={acceptProgress.processed}
          total={acceptProgress.total}
      />

      {/* Unpaid Payment Reminder Template Settings Modal */}
      <UnpaidTemplateModal
        visible={templateModalVisible}
        onClose={() => setTemplateModalVisible(false)}
      />

      {/* Tolak Pembatalan — Reason Modal */}
      <CancelReasonModal
        visible={cancelReasonModalVisible}
        orderCount={selectedOrders.size}
        loading={isCancelActionLoading}
        onClose={() => !isCancelActionLoading && setCancelReasonModalVisible(false)}
        onConfirm={executeRejectCancellation}
      />

      {/* Tolak Pesanan — Seller Cancellation Reason Modal */}
      <TolakPesananModal
        visible={tolakPesananModalVisible}
        orders={tolakSingleOrder ? [tolakSingleOrder] : selectionPool.filter(o => selectedOrders.has(o.id_online))}
        loading={isTolakPesananLoading}
        onClose={() => !isTolakPesananLoading && closeTolakPesananModal()}
        onConfirm={executeTolakPesanan}
      />

      {/* Instant Accept Modal */}
      <InstantAcceptModal
        visible={instantAcceptModalVisible}
        orderCount={instantAcceptTarget.length}
        loading={isSchedulingInstant}
        onClose={() => !isSchedulingInstant && setInstantAcceptModalVisible(false)}
        onSelectNow={handleInstantModalNow}
        onSelectDelay={handleInstantModalDelay}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  hamburgerButton: { marginRight: 16 },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: '#1F2937' },
  headerRight: { flexDirection: 'row' },
  iconButton: { padding: 6, marginLeft: 8 },
  tabsContainer: { backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  tabButton: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: 'transparent', flexDirection: 'row', alignItems: 'center' },
  tabButtonActive: { borderBottomColor: '#D97706' },
  tabText: { fontSize: 14, fontWeight: '500', color: '#6B7280' },
  tabTextActive: { color: '#D97706', fontWeight: '600' },
  badge: { backgroundColor: '#F3F4F6', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2, marginLeft: 6 },
  badgeActive: { backgroundColor: '#FEF3C7' },
  badgeText: { fontSize: 10, fontWeight: '700', color: '#4B5563' },
  badgeTextActive: { color: '#D97706' },
  filterBar: { flexDirection: 'row', padding: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6', alignItems: 'center' },
  searchContainer: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', borderRadius: 8, height: 40, marginRight: 12 },
  searchInput: { flex: 1, paddingHorizontal: 8, fontSize: 14, color: '#1F2937' },
  filterButton: { width: 40, height: 40, borderRadius: 8, backgroundColor: '#F3F4F6', justifyContent: 'center', alignItems: 'center' },
  filterBadge: { position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: '#D97706', justifyContent: 'center', alignItems: 'center' },
  filterBadgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  searchTagsScroll: { maxHeight: 40, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  searchTagsContainer: { paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  searchTag: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginRight: 8, borderWidth: 1, borderColor: '#FDE68A' },
  searchTagText: { fontSize: 12, color: '#B45309', marginRight: 4 },
  selectionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FEF3C7', borderBottomWidth: 1, borderBottomColor: '#FDE68A' },
  selectionText: { fontWeight: '600', color: '#B45309', fontSize: 14 },
  selectionActions: { flexDirection: 'row', alignItems: 'center' },
  selectAllOrdersBtn: { marginLeft: 8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#D97706', minWidth: 32, alignItems: 'center' },
  selectAllOrdersText: { color: '#B45309', fontSize: 12, fontWeight: '700' },
  actionBtn: { backgroundColor: '#10B981', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, marginLeft: 8 },
  actionBtnText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
  clearBtn: { marginLeft: 12 },
  listContent: { padding: 12, paddingBottom: 100 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContentLandscape: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 100,
  },
  filterBarLandscape: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  searchTypePillsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 12,
  },
  searchTypePill: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  searchTypePillActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  searchTypePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  searchTypePillTextActive: {
    color: '#B45309',
  },
  filterButtonTablet: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#F3F4F6',
    gap: 8,
  },
  filterButtonTextTablet: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
});
