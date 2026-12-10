import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Image,
  Platform,
  Alert,
  TextInput,
  Modal,
  Pressable,
  useWindowDimensions
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker from '../../../components/AppDateTimePicker';
import moment, { Moment } from 'moment';
import { WebView } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy'; // API lama (writeAsStringAsync dll.) hanya ada di /legacy sejak SDK 54 // Expo standard, usually available in expo bare/managed
import * as Sharing from 'expo-sharing';

import ApiService from '../../../services/api';
import { useAccess } from '../../../context/AccessContext';
import { useAuth } from '../../../context/AuthContext';
import { usePreOrderNavigation } from '../../../hooks/usePreOrderNavigation';
import KartuStokModal from '../../../components/KartuStokModal';
import NewOnlineModal from '../../../components/NewOnlineModal';
import PreOrderBarangModal from '../../../components/PreOrderBarangModal';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { captureReturnTarget } from '../../../hooks/useReturnToSource';
import SearchBarangModal, { BarangItem } from '../../../components/SearchBarangModal';
import SearchBundlingModal, { BundlingItem } from '../../../components/penjualan/SearchBundlingModal';
import PesananV2OrderCard from '../../../components/PesananV2OrderCard';
import { fetchOrdersByIds } from '../../../services/dashboardWidgets';
import ItemSalesChartModal from './ItemSalesChartModal';

function getDatesBetween(startDate: Moment, endDate: Moment): string[] {
  let dates: string[] = [];
  let currDate = moment(startDate).startOf('day');
  let lastDate = moment(endDate).startOf('day');
  if (currDate.isSame(lastDate, 'day')) return [currDate.format('YYYY-MM-DD')]; // 1 hari: jangan ganda
  while (currDate.add(1, 'days').diff(lastDate) < 0) {
    dates.push(currDate.clone().format('YYYY-MM-DD'));
  }
  return [startDate.format('YYYY-MM-DD'), ...dates, endDate.format('YYYY-MM-DD')];
}

function getUniqueValuesByKey(array: any[], key: string): any[] {
  return [...new Set(array.map(item => item[key]))];
}

// Sama dengan layar Pesanan V2 / WidgetDetailScreen: samakan flag cetak/scan/pack
function normalizeOrderFlags(rd: any) {
  const isScanned = (!!rd.scanned && rd.scanned !== '0' && String(rd.scanned).toLowerCase() !== 'false') || !!rd.scan_timestamp;
  const isPrinted = (!!rd.print && rd.print !== '0' && String(rd.print).toLowerCase() !== 'false') || !!rd.print_timestamp;
  const isPacked = (!!rd.packed && rd.packed !== '0' && String(rd.packed).toLowerCase() !== 'false') || !!rd.pack_timestamp;
  return { ...rd, print: isPrinted, scanned: isScanned, packed: isPacked };
}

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

interface ITopItem {
  key: string;
  id?: number;
  nama: string;
  sku: string;
  qty: number;
  omset: number;
  /** Nilai urut/tampil utama: qty atau omset menurut mode */
  value: number;
  isBundling: boolean;
}

interface SelectedBarangItem {
  nama: string;
  id_barang?: number;
  id_bundling?: number;
  sku: string;
}

// Barang yang diketuk di ringkasan: dipakai menu pilihan (Cek Pesanan / Kartu Stok / Online / Pre Order)
interface ItemMenuTarget {
  id: number | null;
  nama: string;
  sku: string;
  isBundling: boolean;
}

const MAX_BARANG_STOK = 30; // batas server per permintaan

interface StokHarianBarang {
  id_barang: number;
  sku: string;
  nama: string;
  stok_sekarang: number;
  stok: number[];
  pembelian: { tanggal: string; qty: number; jumlah: number; supplier: string[] }[];
}

interface FilterOrderItemState {
  sku: string;
  nama: string;
  isBundling: boolean;
}

const CHART_COLORS = [
  '#2563eb',
  '#f97316',
  '#10b981',
  '#e11d48',
  '#8b5cf6',
  '#0891b2',
  '#ca8a04',
  '#db2777',
  '#4b5563',
  '#65a30d',
];

// Batas garis di grafik agar tetap terbaca saat banyak barang dipilih (ringkasan & export CSV tetap lengkap)
const MAX_CHART_SERIES = 20;
const TOP_PAGE_SIZE = 10;

const rupiah = (n: number) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
// Mode Omset: tukar nilai utama tiap baris dari tot_qty ke tot_omset (field dari server) supaya seluruh perhitungan grafik/ringkasan dipakai ulang apa adanya.
// Paket bundling dihitung sebagai omset paketnya sendiri (tidak dipecah ke barang isinya): qty_required=1, children=[].
const swapToOmset = (rows: any[], isBundling: boolean) =>
  rows.map((r) => ({ ...r, tot_qty: Number(r.tot_omset) || 0, ...(isBundling ? { qty_required: 1, children: [] } : {}) }));

// URL foto marketplace: lengkapi protokol dan pakai host CDN Shopee yang bisa dimuat langsung
const cleanImageUrl = (url: string) => {
  let clean = (url || '').trim();
  if (clean.startsWith('//')) clean = 'https:' + clean;
  return clean.replace('cf.shopee.co.id', 'down-id.img.susercontent.com');
};

export default function GrafikPenjualanTab() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { access } = useAccess();
  const showHpp = !!access?.master?.show_hpp;
  const [startDate, setStartDate] = useState(moment().subtract(7, 'days').toDate());
  const [endDate, setEndDate] = useState(moment().toDate());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  // Periode sebelum user memilih rentang lewat tahan-geser di grafik (untuk tombol "Kembali ke periode awal")
  const [rangeOrigin, setRangeOrigin] = useState<{ start: Date; end: Date } | null>(null);
  // true selama user menahan & menggeser di grafik: ScrollView luar dikunci agar gestur tidak ikut menggulung layar
  const [chartSelecting, setChartSelecting] = useState(false);

  const [selectedBarangs, setSelectedBarangs] = useState<SelectedBarangItem[]>([]);
  const [ecommerceList, setEcommerceList] = useState<{ id: number; name: string }[]>([]);
  const [currentEcommerce, setCurrentEcommerce] = useState<number>(0);
  const [showPerStore, setShowPerStore] = useState<boolean>(false);
  const [showTopChart, setShowTopChart] = useState<boolean>(false);
  // Tombol Omset: grafik & ringkasan memakai omset (Rp), bukan qty
  const [omsetMode, setOmsetMode] = useState<boolean>(false);
  
  const [openBarang, setOpenBarang] = useState(false);
  const [openBundling, setOpenBundling] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Data states
  const [dataEcerRaw, setDataEcer] = useState<any[]>([]);
  const [dataBundlingRaw, setDataBundling] = useState<any[]>([]);
  const [dataOfflineEcerRaw, setDataOfflineEcer] = useState<any[]>([]);
  const [dataOfflineBundlingRaw, setDataOfflineBundling] = useState<any[]>([]);
  const dataEcer = useMemo(() => (omsetMode ? swapToOmset(dataEcerRaw, false) : dataEcerRaw), [dataEcerRaw, omsetMode]);
  const dataBundling = useMemo(() => (omsetMode ? swapToOmset(dataBundlingRaw, true) : dataBundlingRaw), [dataBundlingRaw, omsetMode]);
  const dataOfflineEcer = useMemo(() => (omsetMode ? swapToOmset(dataOfflineEcerRaw, false) : dataOfflineEcerRaw), [dataOfflineEcerRaw, omsetMode]);
  const dataOfflineBundling = useMemo(() => (omsetMode ? swapToOmset(dataOfflineBundlingRaw, true) : dataOfflineBundlingRaw), [dataOfflineBundlingRaw, omsetMode]);
  const fmtVal = (n: number) => (omsetMode ? rupiah(n) : (Number(n) || 0).toLocaleString('id-ID'));

  const [topImages, setTopImages] = useState<Record<string, string>>({}); // sku -> url foto

  // Sub-tab Opsi A: Ringkasan vs Daftar Penjualan (card Pesanan V2)
  const [bottomSubTab, setBottomSubTab] = useState<'summary' | 'orders'>('summary');
  const [filterOrderDate, setFilterOrderDate] = useState<string | null>(null);
  const [filterOrderItem, setFilterOrderItem] = useState<FilterOrderItemState | null>(null);
  const [filterOrderStoreId, setFilterOrderStoreId] = useState<number | null>(null);
  const [orderSearchInput, setOrderSearchInput] = useState('');
  const [debouncedOrderSearch, setDebouncedOrderSearch] = useState('');
  const [orderSort, setOrderSort] = useState<'terbaru' | 'terlama'>('terbaru');
  const [orderPage, setOrderPage] = useState(1);
  const [orderTotalPages, setOrderTotalPages] = useState(0);
  const [orderLoading, setOrderLoading] = useState(false);
  const [orderRows, setOrderRows] = useState<any[]>([]);
  const [hydratedOrders, setHydratedOrders] = useState<Record<string, any>>({});
  const [orderSummary, setOrderSummary] = useState<{
    total_records: number;
    total_online: number;
    total_offline: number;
    total_matched_qty: number;
    min_price: number | null;
    max_price: number | null;
  }>({
    total_records: 0,
    total_online: 0,
    total_offline: 0,
    total_matched_qty: 0,
    min_price: null,
    max_price: null,
  });
  const [selectedOfflineRow, setSelectedOfflineRow] = useState<any | null>(null);

  // Dibuka dari detail pesanan (menu item -> Laporan Barang): barang itu langsung terpilih. Parameter dipakai sekali lalu dibersihkan
  // agar tidak menimpa pilihan user saat layar difokuskan lagi.
  const incomingBarang = route.params?.barang;
  const incomingTs = route.params?.ts;
  useEffect(() => {
    const b = incomingBarang;
    if (!b || (!b.id_barang && !b.id_bundling)) return;
    setSelectedBarangs([
      b.id_bundling
        ? { nama: String(b.nama || b.sku || ''), sku: String(b.sku || ''), id_bundling: Number(b.id_bundling) }
        : { nama: String(b.nama || b.sku || ''), sku: String(b.sku || ''), id_barang: Number(b.id_barang) },
    ]);
    setFilterOrderItem(null);
    setBottomSubTab('summary');
    navigation.setParams({ barang: undefined, ts: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingTs]);

  // Menu pilihan saat barang diketuk (sama dengan menu titik tiga di Master Barang)
  const { user } = useAuth();
  const { role } = useAccess();
  const { canOpenPreOrder, openPreOrder } = usePreOrderNavigation();
  const canMasterBarang =
    ['johansen.junias17@gmail.com'].includes((user as any)?.email) ||
    role === 'admin' ||
    (() => {
      const v: any = access?.master?.barang;
      if (v === undefined || v === null || v === false || v === 0 || v === '0' || v === '') return false;
      if (typeof v === 'string' && v.toLowerCase() === 'false') return false;
      return !!v;
    })();
  const [itemMenu, setItemMenu] = useState<ItemMenuTarget | null>(null);
  const [kartuStokTarget, setKartuStokTarget] = useState<ItemMenuTarget | null>(null);
  const [onlineTarget, setOnlineTarget] = useState<ItemMenuTarget | null>(null);
  const [preOrderTarget, setPreOrderTarget] = useState<ItemMenuTarget | null>(null);
  const [chartTarget, setChartTarget] = useState<ItemMenuTarget | null>(null);

  // iOS: menyajikan <Modal> baru saat <Modal> lain masih menutup bisa gagal dan meninggalkan lapisan transparan
  // yang menahan sentuhan (layar tampak hang). Tutup menu dulu, buka modal tujuan setelah animasi tutup selesai.
  const openAfterMenuClosed = (open: () => void) => {
    setItemMenu(null);
    setTimeout(open, 400);
  };

  const webViewRef = useRef<WebView>(null);
  const { width: screenWidth } = useWindowDimensions();
  const chartHeight = Math.round(Math.min(380, Math.max(260, screenWidth * 0.9)));
  const fetchGuard = useRequestGuard();
  const imageGuard = useRequestGuard();
  const ecommerceGuard = useRequestGuard();
  const orderListGuard = useRequestGuard();
  const stokGuard = useRequestGuard();

  // Grafik stok berjalan + marker pembelian (GET /get/laporan/stok-harian; hanya barang biasa, bundling tak punya kartu stok)
  const [showStok, setShowStok] = useState(false);
  const [stokHarian, setStokHarian] = useState<{ tanggal: string[]; data: StokHarianBarang[] }>({ tanggal: [], data: [] });
  const [stokLoading, setStokLoading] = useState(false);
  const [stokError, setStokError] = useState('');

  useEffect(() => {
    const requestId = ecommerceGuard.begin();
    ApiService.get("/get/ecommerce").then(response => {
      if (!ecommerceGuard.isCurrent(requestId)) return;
      if (response && response.status && response.data) {
        setEcommerceList(response.data.filter((rd: any) => rd.status == "APPROVED"));
      }
    }).catch(console.error);
  }, [ecommerceGuard]);

  const fetchData = async () => {
    if (!startDate || !endDate) return;

    // Ganti tanggal/barang saat permintaan lama berjalan: hasil lama diabaikan & data lama dikosongkan
    const requestId = fetchGuard.begin();
    setIsLoading(true);
    setDataEcer([]);
    setDataBundling([]);
    setDataOfflineEcer([]);
    setDataOfflineBundling([]);
    try {
      const startStr = moment(startDate).startOf('day').format("YYYY-MM-DD HH:mm:ss");
      const endStr = moment(endDate).endOf('day').format("YYYY-MM-DD HH:mm:ss");
      const idBarang = selectedBarangs.map(b => b.id_barang).filter(Boolean).join(',') || 0;
      const idBundling = selectedBarangs.map(b => b.id_bundling).filter(Boolean).join(',') || 0;

      const url = `/get/detailpenjualanonline?id_barang=${idBarang}&id_bundling=${idBundling}&startDate=${startStr}&endDate=${endStr}`;
      const response = await ApiService.get(url);
      if (!fetchGuard.isCurrent(requestId)) return;

      if (response && response.status) {
        setDataEcer(response.data || []);
        setDataBundling(response.data2 || []);
        setDataOfflineEcer(response.data_offline || []);
        setDataOfflineBundling(response.data2_offline || []);
      }
    } catch (error) {
      if (!fetchGuard.isCurrent(requestId)) return;
      console.error(error);
    } finally {
      if (fetchGuard.isCurrent(requestId)) setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [startDate, endDate, selectedBarangs]);

  const stokBarangIds = useMemo(
    () => selectedBarangs.filter((b) => b.id_barang).map((b) => b.id_barang as number).slice(0, MAX_BARANG_STOK),
    [selectedBarangs]
  );
  const canShowStok = stokBarangIds.length > 0;
  const stokMode = showStok && canShowStok;

  // Stok harian + marker beli; permintaan lama tidak boleh menimpa pilihan barang/tanggal terbaru (aturan 35)
  useEffect(() => {
    const requestId = stokGuard.begin();
    setStokHarian({ tanggal: [], data: [] });
    setStokError('');
    if (stokBarangIds.length === 0 || !startDate || !endDate) {
      setStokLoading(false);
      return;
    }
    setStokLoading(true);
    const url =
      `/get/laporan/stok-harian?id_barang=${stokBarangIds.join(',')}` +
      `&startDate=${moment(startDate).format('YYYY-MM-DD')}&endDate=${moment(endDate).format('YYYY-MM-DD')}`;
    ApiService.get(url)
      .then((res: any) => {
        if (!stokGuard.isCurrent(requestId)) return;
        if (res?.status) setStokHarian({ tanggal: res.tanggal || [], data: res.data || [] });
        else setStokError(res?.reason || 'Gagal memuat data stok');
      })
      .catch(() => {
        if (!stokGuard.isCurrent(requestId)) return;
        setStokError('Gagal memuat data stok');
      })
      .finally(() => {
        if (stokGuard.isCurrent(requestId)) setStokLoading(false);
      });
  }, [startDate, endDate, stokBarangIds]);

  // Debounce pencarian daftar penjualan
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedOrderSearch(orderSearchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [orderSearchInput]);

  // Reset filter drill-down & data lama ketika filter utama (tanggal, barang, tab toko) berganti (Rule 35)
  useEffect(() => {
    orderListGuard.invalidate();
    setFilterOrderDate(null);
    setFilterOrderItem(null);
    setFilterOrderStoreId(null);
    setOrderPage(1);
    setOrderRows([]);
    setHydratedOrders({});
    setOrderTotalPages(0);
    setOrderSummary({
      total_records: 0,
      total_online: 0,
      total_offline: 0,
      total_matched_qty: 0,
      min_price: null,
      max_price: null,
    });
  }, [startDate, endDate, selectedBarangs, currentEcommerce]);

  // Reset halaman ke 1 saat sub-filter daftar penjualan berubah
  useEffect(() => {
    setOrderPage(1);
  }, [
    filterOrderDate,
    filterOrderItem?.sku,
    filterOrderItem?.isBundling,
    filterOrderStoreId,
    debouncedOrderSearch,
    orderSort,
  ]);

  const effectiveOrderEcommerce = filterOrderStoreId !== null ? filterOrderStoreId : currentEcommerce;

  // Fetch Daftar Penjualan (Anti Respons Usang - Rule 35)
  useEffect(() => {
    if (bottomSubTab !== 'orders' || !startDate || !endDate) {
      return;
    }

    const requestId = orderListGuard.begin();
    setOrderLoading(true);
    setOrderRows([]);
    setHydratedOrders({});

    const startStr = moment(startDate).startOf('day').format('YYYY-MM-DD HH:mm:ss');
    const endStr = moment(endDate).endOf('day').format('YYYY-MM-DD HH:mm:ss');
    const idBarang = selectedBarangs.map((b) => b.id_barang).filter(Boolean).join(',') || '0';
    const idBundling = selectedBarangs.map((b) => b.id_bundling).filter(Boolean).join(',') || '0';

    const qs = new URLSearchParams();
    qs.set('id_barang', idBarang);
    qs.set('id_bundling', idBundling);
    qs.set('startDate', startStr);
    qs.set('endDate', endStr);
    qs.set('id_ecommerce', String(effectiveOrderEcommerce));
    qs.set('page', String(orderPage));
    qs.set('per_page', '20');
    qs.set('sort', orderSort);
    if (filterOrderDate) qs.set('date', filterOrderDate);
    if (filterOrderItem?.sku) {
      qs.set('filter_sku', filterOrderItem.sku);
      qs.set('filter_is_bundling', filterOrderItem.isBundling ? '1' : '0');
    }
    if (debouncedOrderSearch) qs.set('search', debouncedOrderSearch);

    (async () => {
      try {
        const res = await ApiService.get(`/get/laporan-barang-penjualan-list?${qs.toString()}`);
        if (!orderListGuard.isCurrent(requestId)) return;

        if (!res || !res.status) {
          setOrderRows([]);
          setHydratedOrders({});
          setOrderTotalPages(0);
          setOrderSummary({
            total_records: 0,
            total_online: 0,
            total_offline: 0,
            total_matched_qty: 0,
            min_price: null,
            max_price: null,
          });
          return;
        }

        const listRows: any[] = Array.isArray(res.data) ? res.data : [];
        setOrderRows(listRows);
        setOrderTotalPages(Number(res.pagination?.total_pages ?? res.total_pages ?? 0));
        setOrderSummary(
          res.summary || {
            total_records: Number(res.pagination?.total_records ?? res.total ?? 0),
            total_online: 0,
            total_offline: 0,
            total_matched_qty: 0,
            min_price: null,
            max_price: null,
          }
        );

        const onlineIds = Array.from(
          new Set(
            listRows
              .filter((r) => r.kind === 'online' && r.id_online)
              .map((r) => String(r.id_online))
          )
        );

        if (onlineIds.length > 0) {
          try {
            const fullOrders = await fetchOrdersByIds(onlineIds);
            if (!orderListGuard.isCurrent(requestId)) return;
            const map: Record<string, any> = {};
            for (const o of fullOrders) {
              if (o?.id_online) map[String(o.id_online)] = normalizeOrderFlags(o);
            }
            setHydratedOrders(map);
          } catch {
            // Fallback tetap tampil menggunakan data baris laporan-barang-penjualan-list
          }
        }
      } catch (err) {
        if (!orderListGuard.isCurrent(requestId)) return;
        console.error('[GrafikPenjualanTab] Gagal memuat daftar penjualan:', err);
      } finally {
        if (orderListGuard.isCurrent(requestId)) {
          setOrderLoading(false);
        }
      }
    })();
  }, [
    bottomSubTab,
    startDate,
    endDate,
    selectedBarangs,
    effectiveOrderEcommerce,
    orderPage,
    orderSort,
    filterOrderDate,
    filterOrderItem?.sku,
    filterOrderItem?.isBundling,
    debouncedOrderSearch,
  ]);

  const highlightSkus = useMemo(() => {
    const skus = new Set<string>();
    if (filterOrderItem?.sku) skus.add(filterOrderItem.sku);
    selectedBarangs.forEach((b) => {
      if (b.sku) skus.add(b.sku);
    });
    return Array.from(skus);
  }, [filterOrderItem, selectedBarangs]);

  const openOnlineOrder = (item: any) => {
    // Laporan Barang adalah layar drawer biasa (tanpa stack), jadi 'OrderDetail' tidak ada di navigator ini
    // dan navigate('OrderDetail') diam saja. Buka Detail Pesanan di stack Pesanan V2 (sama dengan klik di
    // Pesanan V2 / Kartu Stok); returnTo membawa tombol kembali (juga back Android) ke Laporan Barang
    // dengan filter, tanggal, dan barang terpilih tetap.
    const go = (params: any) => {
      if (navigation.getState?.()?.routeNames?.includes('OrderDetail')) {
        navigation.navigate('OrderDetail', params);
      } else {
        const returnTo = captureReturnTarget(navigation);
        navigation.navigate('PesananV2', { screen: 'OrderDetail', params: { ...params, returnTo } });
      }
    };
    go({
      id: item.isBookingOrder ? item.order_sn || item.booking_sn || item.id_online : item.id_online,
      id_ecommerce: item.ecommerce_id || item.id_ecommerce,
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
      has_retur: item.has_retur || item.retur,
      source: 'pesanan_v2',
      payment_method: item.payment_method,
      variasi_map: buildVariasiMap(item.items),
      kilat_order_data: item.isBookingOrder
        ? {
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
          }
        : undefined,
    });
  };

  const resolveStoreLabel = (idEcom: number) => {
    if (idEcom === 0 || idEcom === -1) return 'Offline';
    return ecommerceList.find((el) => el.id == idEcom)?.name || `Toko #${idEcom}`;
  };

  const resolveSingleSeriesLabel = (seriesKey: string, forceBundling?: boolean) => {
    const isExplicitBundling = forceBundling ?? seriesKey.startsWith('bundling:');
    const rawSku = seriesKey.startsWith('bundling:') ? seriesKey.slice('bundling:'.length) : seriesKey;

    if (!isExplicitBundling) {
      const ecerMatch =
        dataEcer.find((d) => d.sku == rawSku) ||
        dataOfflineEcer.find((d) => d.sku == rawSku);
      if (ecerMatch?.nama) return ecerMatch.nama;
    }

    const bundlingMatch =
      dataBundling.find((d) => d.sku == rawSku) ||
      dataOfflineBundling.find((d) => d.sku == rawSku);
    if (bundlingMatch?.nama) {
      return (selectedBarangs.length > 1 || forceBundling) ? `[Bundling] ${bundlingMatch.nama}` : bundlingMatch.nama;
    }

    const selectedMatch = selectedBarangs.find((b) => b.sku == rawSku);
    if (selectedMatch?.nama) {
      return selectedMatch.id_bundling && selectedBarangs.length > 1
        ? `[Bundling] ${selectedMatch.nama}`
        : selectedMatch.nama;
    }

    return rawSku;
  };

  const activeDatasets = useMemo<{ label: string; data: number[] }[]>(() => {
    if (!startDate || !endDate) return [];

    const xaxis = getDatesBetween(moment(startDate), moment(endDate));
    const combinedData = [...dataEcer, ...dataOfflineEcer];
    const combinedBundling = [...dataBundling, ...dataOfflineBundling];

    const calcBundlingQty = (bd: any, expandAllChildren: boolean): number => {
      if (expandAllChildren && Array.isArray(bd.children) && bd.children.length > 0) {
        return bd.children.reduce(
          (childAcc: number, child: any) =>
            childAcc + ((Number(bd.tot_qty) || 0) * (Number(child.qty_required) || 0)),
          0
        );
      }
      return (Number(bd.tot_qty) || 0) * (Number(bd.qty_required) || 1);
    };

    const allStoreIds = Array.from(
      new Set<number>([
        0,
        ...ecommerceList.map((e) => Number(e.id)),
        ...combinedData.map((d) => Number(d.id_ecommerce)).filter((n) => !Number.isNaN(n)),
        ...combinedBundling.map((d) => Number(d.id_ecommerce)).filter((n) => !Number.isNaN(n)),
      ])
    );

    const selectedCount = selectedBarangs.length;

    // 1. Mode "Semua Barang" (selectedCount === 0)
    if (selectedCount === 0) {
      if (currentEcommerce === 0 && !showPerStore) {
        const combinedTotals = xaxis.map((tanggal) => {
          const ecerQty = combinedData
            .filter((dt) => dt.tanggal == tanggal)
            .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0);
          const bundlingQty = combinedBundling
            .filter((bd) => bd.tanggal == tanggal)
            .reduce((sum, bd) => sum + calcBundlingQty(bd, Number(bd.id_ecommerce) === 0), 0);
          return ecerQty + bundlingQty;
        });
        return combinedTotals.some((v) => v !== 0)
          ? [{ label: 'Total Semua Toko', data: combinedTotals }]
          : [];
      }

      return allStoreIds
        .filter((storeId) => currentEcommerce === 0 || storeId === currentEcommerce)
        .map((storeId) => {
          const values = xaxis.map((tanggal) => {
            const ecerQty = combinedData
              .filter((dt) => dt.tanggal == tanggal && Number(dt.id_ecommerce) === storeId)
              .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0);
            const bundlingQty = combinedBundling
              .filter((bd) => bd.tanggal == tanggal && Number(bd.id_ecommerce) === storeId)
              .reduce((sum, bd) => sum + calcBundlingQty(bd, storeId === 0), 0);
            return ecerQty + bundlingQty;
          });
          return { label: resolveStoreLabel(storeId), data: values };
        })
        .filter((ds) => ds.data.some((v) => v !== 0));
    }

    // 2. Mode 1 Barang di tab SEMUA dengan "Tampilkan per Toko" AKTIF
    if (selectedCount === 1 && currentEcommerce === 0 && showPerStore) {
      return allStoreIds
        .map((storeId) => {
          const values = xaxis.map((tanggal) => {
            const ecerQty = combinedData
              .filter((dt) => dt.tanggal == tanggal && Number(dt.id_ecommerce) === storeId)
              .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0);
            const bundlingQty = combinedBundling
              .filter((bd) => bd.tanggal == tanggal && Number(bd.id_ecommerce) === storeId)
              .reduce((sum, bd) => sum + calcBundlingQty(bd, false), 0);
            return ecerQty + bundlingQty;
          });
          return { label: resolveStoreLabel(storeId), data: values };
        })
        .filter((ds) => ds.data.some((v) => v !== 0));
    }

    const skuUniqueEcer = getUniqueValuesByKey(combinedData, 'sku').filter(Boolean);
    const skuUniqueBundling = getUniqueValuesByKey(combinedBundling, 'sku').filter(Boolean);

    // 3. Mode Multi-Barang (selectedCount >= 2) di tab SEMUA dengan "Tampilkan per Toko" AKTIF
    if (selectedCount >= 2 && currentEcommerce === 0 && showPerStore) {
      const multiStoreDatasets: { label: string; data: number[] }[] = [];

      skuUniqueEcer.forEach((sku: string) => {
        const itemLabel = resolveSingleSeriesLabel(sku, false);
        const shortItem = itemLabel.length > 26 ? `${itemLabel.substring(0, 26)}…` : itemLabel;
        allStoreIds.forEach((storeId) => {
          const values = xaxis.map((tanggal) =>
            combinedData
              .filter((dt) => dt.tanggal == tanggal && Number(dt.id_ecommerce) === storeId && dt.sku == sku)
              .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0)
          );
          if (values.some((v) => v !== 0)) {
            multiStoreDatasets.push({
              label: `${shortItem} (${resolveStoreLabel(storeId)})`,
              data: values,
            });
          }
        });
      });

      skuUniqueBundling.forEach((sku: string) => {
        const itemLabel = resolveSingleSeriesLabel(sku, true);
        const shortItem = itemLabel.length > 26 ? `${itemLabel.substring(0, 26)}…` : itemLabel;
        allStoreIds.forEach((storeId) => {
          const values = xaxis.map((tanggal) =>
            combinedBundling
              .filter((bd) => bd.tanggal == tanggal && Number(bd.id_ecommerce) === storeId && bd.sku == sku)
              .reduce((sum, bd) => sum + calcBundlingQty(bd, false), 0)
          );
          if (values.some((v) => v !== 0)) {
            multiStoreDatasets.push({
              label: `${shortItem} (${resolveStoreLabel(storeId)})`,
              data: values,
            });
          }
        });
      });

      return multiStoreDatasets;
    }

    // 4. Default: Garis digabung per SKU (tab SEMUA dengan showPerStore=false, atau tab toko tertentu)
    const matchStore = (idEcom: any) =>
      currentEcommerce === 0 || Number(idEcom) === Number(currentEcommerce);

    const finalBySku: { [sku: string]: number[] } = {};
    skuUniqueEcer.forEach((sku: string) => {
      finalBySku[sku] = xaxis.map((tanggal) =>
        combinedData
          .filter((dt) => dt.tanggal == tanggal && matchStore(dt.id_ecommerce) && dt.sku == sku)
          .reduce((acc, dt) => acc + (Number(dt.tot_qty) || 0), 0)
      );
    });

    skuUniqueBundling.forEach((sku: string) => {
      const seriesKey = Object.prototype.hasOwnProperty.call(finalBySku, sku) ? `bundling:${sku}` : sku;
      finalBySku[seriesKey] = xaxis.map((tanggal) =>
        combinedBundling
          .filter((bd) => bd.tanggal == tanggal && matchStore(bd.id_ecommerce) && bd.sku == sku)
          .reduce((acc, bd) => acc + calcBundlingQty(bd, false), 0)
      );
    });

    return Object.entries(finalBySku)
      .filter(([, values]) => values.some((v) => v !== 0))
      .map(([skuKey, values]) => ({
        label: resolveSingleSeriesLabel(skuKey).substring(0, 45),
        data: values,
      }));
  }, [currentEcommerce, showPerStore, dataEcer, dataBundling, dataOfflineEcer, dataOfflineBundling, startDate, endDate, selectedBarangs, ecommerceList]);

  // Top 10 barang terlaris (berdasarkan qty terjual). Hanya untuk mode "Semua Barang"; mengikuti
  // tab toko (SEMUA = semua marketplace + offline) dan rentang tanggal. Barang bundling dihitung terpisah
  // sebagai satu barang (jumlah paket), sama seperti Laba Rugi.
  const topItems = useMemo<ITopItem[]>(() => {
    if (selectedBarangs.length > 0) return [];
    const match = (r: any) => currentEcommerce === 0 || r.id_ecommerce == currentEcommerce;
    const agg = new Map<string, ITopItem>();
    const add = (rows: any[], isBundling: boolean) => {
      rows.filter(match).forEach((r) => {
        const qty = Number(r.tot_qty) || 0;
        const omset = Number(r.tot_omset) || 0;
        const value = omsetMode ? omset : qty;
        if (value <= 0) return;
        const key = `${isBundling ? 'b' : 'e'}:${r.sku || r.nama}`;
        const cur = agg.get(key);
        if (cur) { cur.qty += qty; cur.omset += omset; cur.value += value; }
        else agg.set(key, { key, id: r.id != null ? Number(r.id) : undefined, nama: r.nama || r.sku || '(Tanpa nama)', sku: r.sku || '', qty, omset, value, isBundling });
      });
    };
    // Data mentah (qty dan omset ada di tiap baris): nilai utama mengikuti mode, pendampingnya tetap tersedia
    add([...dataEcerRaw, ...dataOfflineEcerRaw], false);
    add([...dataBundlingRaw, ...dataOfflineBundlingRaw], true);
    return Array.from(agg.values()).sort((x, y) => y.value - x.value);
  }, [selectedBarangs, currentEcommerce, omsetMode, dataEcerRaw, dataBundlingRaw, dataOfflineEcerRaw, dataOfflineBundlingRaw]);

  // Awalnya 10 teratas; tombol "Lihat lebih banyak" menambah TOP_PAGE_SIZE barang tiap ketukan
  const [topVisible, setTopVisible] = useState(TOP_PAGE_SIZE);
  const visibleTopItems = useMemo(() => topItems.slice(0, topVisible), [topItems, topVisible]);

  // Mode "Top Barang": grafik menampilkan garis per barang terlaris (urut qty terjual) alih-alih per toko.
  // Hanya berlaku di mode "Semua Barang" (tanpa barang dipilih); mengikuti tab toko & rentang tanggal.
  const topMode = showTopChart && selectedBarangs.length === 0;
  const topChartDatasets = useMemo<{ label: string; data: number[] }[]>(() => {
    if (!topMode || !startDate || !endDate) return [];
    const xaxis = getDatesBetween(moment(startDate), moment(endDate));
    const match = (r: any) => currentEcommerce === 0 || r.id_ecommerce == currentEcommerce;
    // Qty per (barang, tanggal) dengan kunci sama seperti topItems agar urutannya konsisten dengan daftar Top
    const perDay = new Map<string, Map<string, number>>();
    const add = (rows: any[], isBundling: boolean) => {
      rows.filter(match).forEach((r) => {
        const qty = omsetMode ? Number(r.tot_omset) || 0 : Number(r.tot_qty) || 0;
        if (qty <= 0) return;
        const key = `${isBundling ? 'b' : 'e'}:${r.sku || r.nama}`;
        const days = perDay.get(key) || new Map<string, number>();
        days.set(r.tanggal, (days.get(r.tanggal) || 0) + qty);
        perDay.set(key, days);
      });
    };
    add([...dataEcerRaw, ...dataOfflineEcerRaw], false);
    add([...dataBundlingRaw, ...dataOfflineBundlingRaw], true);
    return topItems.slice(0, TOP_PAGE_SIZE).map((t, i) => {
      const days = perDay.get(t.key);
      const nama = `${i + 1}. ${t.isBundling ? '[Bundling] ' : ''}${t.nama}`;
      return {
        label: nama.length > 45 ? `${nama.substring(0, 45)}…` : nama,
        data: xaxis.map((tgl) => days?.get(tgl) || 0),
      };
    });
  }, [topMode, topItems, currentEcommerce, omsetMode, dataEcerRaw, dataBundlingRaw, dataOfflineEcerRaw, dataOfflineBundlingRaw, startDate, endDate]);

  // Grafik hanya menampilkan MAX_CHART_SERIES garis dengan total qty terbesar
  const chartDatasets = useMemo(() => {
    if (topMode) return topChartDatasets;
    if (activeDatasets.length <= MAX_CHART_SERIES) return activeDatasets;
    const sum = (ds: { data: number[] }) => ds.data.reduce((acc, v) => acc + (Number(v) || 0), 0);
    return [...activeDatasets].sort((a, b) => sum(b) - sum(a)).slice(0, MAX_CHART_SERIES);
  }, [activeDatasets, topMode, topChartDatasets]);
  const isChartTrimmed = !topMode && activeDatasets.length > chartDatasets.length;

  // Ringkasan Total Qty Terjual untuk masing-masing barang yang dipilih user (termasuk yang 0 terjual)
  const computeSelectedTotals = (dataEcer: any[], dataBundling: any[], dataOfflineEcer: any[], dataOfflineBundling: any[]) => {
    if (selectedBarangs.length === 0) {
      return { items: [] as any[], grandTotalQty: 0 };
    }
    const combinedEcer = [...dataEcer, ...dataOfflineEcer];
    const combinedBundling = [...dataBundling, ...dataOfflineBundling];
    const matchEcom = (idEcom: any) =>
      currentEcommerce === 0 || Number(idEcom) === Number(currentEcommerce);

    const items = selectedBarangs.map((item, idx) => {
      const storeQtyMap = new Map<number, number>();
      const addStoreQty = (idEcom: number, qty: number) => {
        if (qty <= 0) return;
        storeQtyMap.set(idEcom, (storeQtyMap.get(idEcom) || 0) + qty);
      };

      let ecerQty = 0;
      let bundlingQty = 0;
      const isBundlingItem = Boolean(item.id_bundling && !item.id_barang);

      if (isBundlingItem) {
        for (const bd of combinedBundling) {
          if (!matchEcom(bd.id_ecommerce)) continue;
          const matched =
            bd.id != null && item.id_bundling != null
              ? Number(bd.id) === Number(item.id_bundling)
              : bd.sku == item.sku;
          if (!matched) continue;
          const q = Number(bd.tot_qty) || 0;
          bundlingQty += q;
          addStoreQty(Number(bd.id_ecommerce) || 0, q);
        }
      } else {
        for (const dt of combinedEcer) {
          if (!matchEcom(dt.id_ecommerce)) continue;
          const matched =
            dt.id != null && item.id_barang != null
              ? Number(dt.id) === Number(item.id_barang)
              : Boolean(item.sku && dt.sku == item.sku);
          if (!matched) continue;
          const q = Number(dt.tot_qty) || 0;
          ecerQty += q;
          addStoreQty(Number(dt.id_ecommerce) || 0, q);
        }

        for (const bd of combinedBundling) {
          if (!matchEcom(bd.id_ecommerce)) continue;
          if (Array.isArray(bd.children) && bd.children.length > 0) {
            if (!item.sku) continue;
            for (const child of bd.children) {
              if (child.sku == item.sku) {
                const q = (Number(bd.tot_qty) || 0) * (Number(child.qty_required) || 1);
                bundlingQty += q;
                addStoreQty(Number(bd.id_ecommerce) || 0, q);
              }
            }
          } else if (!Array.isArray(bd.children) && selectedBarangs.length === 1) {
            const q = (Number(bd.tot_qty) || 0) * (Number(bd.qty_required) || 1);
            bundlingQty += q;
            addStoreQty(Number(bd.id_ecommerce) || 0, q);
          }
        }
      }

      const totalQty = ecerQty + bundlingQty;
      const perStore = Array.from(storeQtyMap.entries())
        .filter(([, q]) => q > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([id_ecommerce, qty]) => ({
          id_ecommerce,
          storeName: resolveStoreLabel(id_ecommerce),
          qty,
        }));

      return {
        key: `${isBundlingItem ? 'b' : 'e'}:${item.id_barang || item.id_bundling || item.sku}-${idx}`,
        id: (isBundlingItem ? item.id_bundling : item.id_barang) ?? null,
        nama: item.nama,
        sku: item.sku || '',
        isBundlingItem,
        ecerQty,
        bundlingQty,
        totalQty,
        perStore,
      };
    });

    items.sort((a, b) => b.totalQty - a.totalQty);
    const grandTotalQty = items.reduce((sum, it) => sum + it.totalQty, 0);
    return { items, grandTotalQty };
  };
  const selectedItemsTotals = useMemo(
    () => computeSelectedTotals(dataEcer, dataBundling, dataOfflineEcer, dataOfflineBundling),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedBarangs, currentEcommerce, ecommerceList, dataEcer, dataOfflineEcer, dataBundling, dataOfflineBundling]
  );
  // Qty tiap barang terpilih: angka pendamping omset saat mode Omset
  const selectedQtyByKey = useMemo(() => {
    if (!omsetMode) return {} as Record<string, number>;
    const t = computeSelectedTotals(dataEcerRaw, dataBundlingRaw, dataOfflineEcerRaw, dataOfflineBundlingRaw);
    return Object.fromEntries(t.items.map((i: any) => [i.key, i.totalQty])) as Record<string, number>;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [omsetMode, selectedBarangs, currentEcommerce, ecommerceList, dataEcerRaw, dataBundlingRaw, dataOfflineEcerRaw, dataOfflineBundlingRaw]);

  // Daftar berganti (toko/tanggal/pilihan barang): buang foto & batas tampil lama
  useEffect(() => {
    imageGuard.invalidate();
    setTopImages({});
    setTopVisible(TOP_PAGE_SIZE);
  }, [selectedBarangs.length, selectedItemsTotals.items, topItems, imageGuard]);

  // Foto produk (berdasarkan SKU) hanya untuk barang yang tampil, menyusul; abaikan bila daftar sudah berganti
  useEffect(() => {
    const requestId = imageGuard.begin();
    const sourceList = selectedBarangs.length > 0 ? selectedItemsTotals.items : visibleTopItems;
    const skus = Array.from(new Set(sourceList.map((t: any) => t.sku).filter(Boolean)));
    if (skus.length === 0) return;
    ApiService.post('/get/product/images', { skus })
      .then((imgRes: any) => {
        if (!imageGuard.isCurrent(requestId)) return;
        if (imgRes && imgRes.status && imgRes.data) setTopImages((prev) => ({ ...prev, ...imgRes.data }));
      })
      .catch(() => {
        // tanpa foto tetap tampil
      });
  }, [selectedBarangs.length, selectedItemsTotals.items, visibleTopItems, imageGuard]);

  const currentEcommerceName = currentEcommerce === 0
    ? 'Semua toko + offline'
    : (ecommerceList.find((e) => e.id === currentEcommerce)?.name || `Toko #${currentEcommerce}`);

  // Ganti tanggal manual lewat kalender = periode dasar baru, jadi "periode awal" lama tidak relevan lagi
  const onStartChange = (event: any, selectedDate?: Date) => {
    setShowStartPicker(false);
    if (selectedDate) {
      setStartDate(selectedDate);
      setRangeOrigin(null);
    }
  };

  const onEndChange = (event: any, selectedDate?: Date) => {
    setShowEndPicker(false);
    if (selectedDate) {
      setEndDate(selectedDate);
      setRangeOrigin(null);
    }
  };

  // Hasil tahan-geser di grafik: ganti periode ke rentang terpilih, simpan periode sebelumnya (hanya yang pertama)
  const handleChartRangeSelect = (startStr: string, endStr: string) => {
    const s = moment(startStr, 'YYYY-MM-DD', true);
    const e = moment(endStr, 'YYYY-MM-DD', true);
    // Tahan di satu tanggal tanpa geser => awal = akhir (hanya tanggal itu)
    if (!s.isValid() || !e.isValid() || s.isAfter(e, 'day')) return;
    if (s.isSame(moment(startDate), 'day') && e.isSame(moment(endDate), 'day')) return; // rentang sudah sama
    setRangeOrigin((prev) => prev ?? { start: startDate, end: endDate });
    setStartDate(s.toDate());
    setEndDate(e.toDate());
  };

  const handleBackToOriginRange = () => {
    if (!rangeOrigin) return;
    setStartDate(rangeOrigin.start);
    setEndDate(rangeOrigin.end);
    setRangeOrigin(null);
  };

  const handleRemoveSelectedItem = (idxToRemove: number) => {
    setSelectedBarangs((prev) => prev.filter((_, idx) => idx !== idxToRemove));
  };

  const handleExportCsv = async () => {
    try {
      setIsLoading(true);
      const xaxis = getDatesBetween(moment(startDate), moment(endDate));
      let csvContent = (omsetMode ? 'Data Omset (Rp)' : 'Data Penjualan') + '\nTanggal,';

      // Header row
      activeDatasets.forEach((ds, idx) => {
        csvContent += `"${ds.label.replace(/"/g, '""')}"${idx === activeDatasets.length - 1 ? '' : ','}`;
      });
      csvContent += '\n';

      // Data rows
      xaxis.forEach((date, i) => {
        csvContent += `${date},`;
        activeDatasets.forEach((ds, idx) => {
          const val = ds.data[i] || 0;
          csvContent += `${val}${idx === activeDatasets.length - 1 ? '' : ','}`;
        });
        csvContent += '\n';
      });

      const fileUri = `${FileSystem.documentDirectory}LaporanBarang_${moment().format('YYYYMMDD')}.csv`;
      await FileSystem.writeAsStringAsync(fileUri, csvContent, { encoding: FileSystem.EncodingType.UTF8 });
      
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/csv',
          dialogTitle: 'Export Laporan Barang',
          UTI: 'public.comma-separated-values-text',
        });
      } else {
        Alert.alert('Info', 'Fitur share tidak didukung di perangkat ini');
      }
    } catch (error) {
      console.error('Error export:', error);
      Alert.alert('Gagal', 'Terjadi kesalahan saat export CSV');
    } finally {
      setIsLoading(false);
    }
  };

  // Build Chart HTML (mendukung tap titik tanggal untuk langsung memfilter Daftar Penjualan)
  const generateChartHtml = () => {
    const xaxis = getDatesBetween(moment(startDate), moment(endDate));
    const isOmset = omsetMode && !stokMode;

    // Mode Stok: satu garis per barang (saldo akhir hari). Mode penjualan: garis qty terjual seperti semula.
    const sourceSets: { label: string; data: (number | null)[] }[] = stokMode
      ? [...stokHarian.data]
          .sort((a, b) => b.stok_sekarang - a.stok_sekarang)
          .slice(0, MAX_CHART_SERIES)
          .map((b) => {
            const perTanggal = new Map<string, number>();
            stokHarian.tanggal.forEach((t, i) => perTanggal.set(t, b.stok[i]));
            const nama = b.nama || b.sku;
            return {
              label: nama.length > 45 ? `${nama.substring(0, 45)}…` : nama,
              data: xaxis.map((t) => (perTanggal.has(t) ? (perTanggal.get(t) as number) : null)),
            };
          })
      : chartDatasets;
    const datasets = sourceSets.map((ds, idx) => {
      const color = CHART_COLORS[idx % CHART_COLORS.length];
      return {
        label: ds.label,
        data: ds.data,
        fill: false,
        borderColor: color,
        backgroundColor: color,
        tension: stokMode ? 0 : 0.1,
        spanGaps: true,
      };
    });

    // Marker pembelian (garis vertikal hijau + qty masuk) — tampil di mode penjualan maupun stok.
    const beliPerTanggal = new Map<string, { qty: number; barang: Set<number> }>();
    stokHarian.data.forEach((b) => {
      b.pembelian.forEach((p) => {
        const cur = beliPerTanggal.get(p.tanggal) || { qty: 0, barang: new Set<number>() };
        cur.qty += p.qty;
        cur.barang.add(b.id_barang);
        beliPerTanggal.set(p.tanggal, cur);
      });
    });
    const beliMarkers = Array.from(beliPerTanggal.entries())
      .map(([tanggal, v]) => ({
        idx: xaxis.indexOf(tanggal),
        label: `Beli +${v.qty.toLocaleString('id-ID')}${v.barang.size > 1 ? ` (${v.barang.size} brg)` : ''}`,
      }))
      .filter((m) => m.idx >= 0)
      .sort((a, b) => a.idx - b.idx);
    const showMarkerLabels = beliMarkers.length <= 25;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0">
        <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
        <style>
          body { margin: 0; padding: 10px; background-color: #fff; font-family: sans-serif; }
          #chartContainer { position: relative; height: 95vh; width: 100vw; }
          #myChart { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
        </style>
      </head>
      <body>
        <div id="chartContainer">
          <canvas id="myChart"></canvas>
        </div>
        <script>
          const ctx = document.getElementById('myChart').getContext('2d');
          const data = {
            labels: ${JSON.stringify(xaxis)},
            datasets: ${JSON.stringify(datasets)}
          };
          const beliMarkers = ${JSON.stringify(beliMarkers)};
          const showMarkerLabels = ${showMarkerLabels ? 'true' : 'false'};
          const isOmset = ${isOmset ? 'true' : 'false'};
          function fmtRp(v) {
            var a = Math.abs(v);
            if (a >= 1e9) return 'Rp ' + (v / 1e9).toFixed(1).replace('.', ',') + ' M';
            if (a >= 1e6) return 'Rp ' + (v / 1e6).toFixed(1).replace('.', ',') + ' jt';
            if (a >= 1e3) return 'Rp ' + Math.round(v / 1e3) + ' rb';
            return 'Rp ' + v;
          }
          // Garis vertikal hijau di tanggal pembelian + label jumlah yang masuk (label digeser bertingkat agar tak menumpuk)
          const beliPlugin = {
            id: 'beliMarker',
            afterDatasetsDraw: function(chart) {
              try {
                var c = chart.ctx, area = chart.chartArea, xs = chart.scales.x;
                beliMarkers.forEach(function(m, k) {
                  var px = xs.getPixelForValue(m.idx);
                  c.save();
                  c.strokeStyle = '#16a34a';
                  c.lineWidth = 1.5;
                  c.setLineDash([5, 4]);
                  c.beginPath();
                  c.moveTo(px, area.top);
                  c.lineTo(px, area.bottom);
                  c.stroke();
                  c.setLineDash([]);
                  if (showMarkerLabels) {
                    c.fillStyle = '#15803d';
                    c.font = 'bold 10px sans-serif';
                    var w = c.measureText(m.label).width;
                    var rightEdge = px + 3 + w > area.right;
                    c.textAlign = rightEdge ? 'right' : 'left';
                    c.fillText(m.label, rightEdge ? px - 3 : px + 3, area.top + 11 + (k % 3) * 12);
                  }
                  c.restore();
                });
              } catch (e) {}
            }
          };
          // Pilih rentang tanggal: tahan (~0,4 dtk) lalu geser di grafik, lepas untuk menerapkan
          var sel = null; // { a: indeks awal tahan, b: indeks posisi jari sekarang }
          var suppressClickUntil = 0;
          var BULAN = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
          function fmtTgl(s) {
            var p = String(s).split('-');
            return parseInt(p[2], 10) + ' ' + BULAN[parseInt(p[1], 10) - 1];
          }
          function postRN(obj) {
            if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(obj));
          }
          const rangePlugin = {
            id: 'rangeSelect',
            beforeDatasetsDraw: function(chart) {
              try {
                if (!sel) return;
                var c = chart.ctx, area = chart.chartArea, xs = chart.scales.x;
                var lo = Math.min(sel.a, sel.b), hi = Math.max(sel.a, sel.b);
                var x1 = xs.getPixelForValue(lo), x2 = xs.getPixelForValue(hi);
                c.save();
                c.fillStyle = 'rgba(59, 130, 246, 0.18)';
                c.fillRect(x1, area.top, Math.max(2, x2 - x1), area.bottom - area.top);
                c.strokeStyle = '#2563eb';
                c.lineWidth = 1.5;
                c.beginPath();
                c.moveTo(x1, area.top); c.lineTo(x1, area.bottom);
                c.moveTo(x2, area.top); c.lineTo(x2, area.bottom);
                c.stroke();
                var txt = lo === hi ? fmtTgl(data.labels[lo]) : fmtTgl(data.labels[lo]) + ' - ' + fmtTgl(data.labels[hi]) + ' (' + (hi - lo + 1) + ' hari)';
                c.font = 'bold 11px sans-serif';
                var w = c.measureText(txt).width + 12;
                var bx = Math.min(Math.max((x1 + x2) / 2 - w / 2, area.left), area.right - w);
                c.fillStyle = '#2563eb';
                c.fillRect(bx, area.bottom - 22, w, 18);
                c.fillStyle = '#fff';
                c.textAlign = 'center';
                c.fillText(txt, bx + w / 2, area.bottom - 9);
                c.restore();
              } catch (e) {}
            }
          };
          const chartInstance = new Chart(ctx, {
            type: 'line',
            data: data,
            plugins: [beliPlugin, rangePlugin],
            options: {
              responsive: true,
              maintainAspectRatio: false,
              onClick: function(evt, elements, chart) {
                try {
                  if (Date.now() < suppressClickUntil) return;
                  var pts = chart.getElementsAtEventForMode(evt, 'nearest', { intersect: false }, true);
                  if (pts && pts.length > 0) {
                    var idx = pts[0].index;
                    var clickedDate = data.labels[idx];
                    if (clickedDate && window.ReactNativeWebView) {
                      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'selectDate', date: clickedDate }));
                    }
                  }
                } catch (e) {}
              },
              plugins: {
                legend: { position: 'top', labels: { boxWidth: 12 } },
                tooltip: isOmset ? { callbacks: { label: function(c) { return c.dataset.label + ': Rp ' + Math.round(c.parsed.y).toLocaleString('id-ID'); } } } : {}
              },
              scales: {
                y: { beginAtZero: true, ticks: isOmset ? { callback: function(v) { return fmtRp(v); } } : { precision: 0 } },
                x: { ticks: { maxRotation: 45, minRotation: 45 } }
              }
            }
          });

          (function() {
            var canvas = document.getElementById('myChart');
            var holdTimer = null, active = false, sx = 0, sy = 0, lastX = 0;
            var n = data.labels.length;
            function idxAt(clientX) {
              var rect = canvas.getBoundingClientRect();
              var v = Math.round(chartInstance.scales.x.getValueForPixel(clientX - rect.left));
              if (isNaN(v)) v = 0;
              return Math.max(0, Math.min(n - 1, v));
            }
            function cancelHold() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } }
            function finish(apply) {
              cancelHold();
              if (!active) return;
              active = false;
              suppressClickUntil = Date.now() + 600;
              var s = sel;
              sel = null;
              chartInstance.draw();
              postRN({ type: 'rangeSelecting', active: false });
              if (apply && s) {
                postRN({ type: 'selectRange', start: data.labels[Math.min(s.a, s.b)], end: data.labels[Math.max(s.a, s.b)] });
              }
            }
            canvas.addEventListener('touchstart', function(e) {
              if (e.touches.length !== 1) { finish(false); return; }
              var t = e.touches[0];
              sx = t.clientX; sy = t.clientY; lastX = t.clientX;
              cancelHold();
              holdTimer = setTimeout(function() {
                holdTimer = null;
                active = true;
                var i = idxAt(sx);
                sel = { a: i, b: idxAt(lastX) };
                postRN({ type: 'rangeSelecting', active: true });
                chartInstance.draw();
              }, 400);
            }, { passive: true });
            canvas.addEventListener('touchmove', function(e) {
              var t = e.touches[0];
              if (!t) return;
              lastX = t.clientX;
              if (!active) {
                // Bergeser sebelum tahan cukup lama = bukan memilih rentang (biarkan perilaku normal)
                if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) cancelHold();
                return;
              }
              if (e.cancelable) e.preventDefault();
              sel.b = idxAt(t.clientX);
              chartInstance.draw();
            }, { passive: false });
            canvas.addEventListener('touchend', function() { finish(true); }, { passive: true });
            canvas.addEventListener('touchcancel', function() { finish(false); }, { passive: true });
            canvas.addEventListener('contextmenu', function(e) { e.preventDefault(); });
          })();
        </script>
      </body>
      </html>
    `;
    return htmlContent;
  };

  // Objek source stabil: HTML grafik hanya dibangun ulang bila datanya benar-benar berubah, bukan tiap render
  const chartSource = useMemo(
    () => ({ html: generateChartHtml() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chartDatasets, stokMode, stokHarian, startDate, endDate]
  );

  const hasActiveOrderDrillFilter =
    Boolean(filterOrderDate) || Boolean(filterOrderItem) || filterOrderStoreId !== null;

  return (
    <View style={styles.container}>
      {/* Date Filters */}
      <View style={styles.headerFilters}>
        <View style={styles.dateRow}>
          <TouchableOpacity onPress={() => setShowStartPicker(true)} style={styles.dateBtn}>
            <Ionicons name="calendar-outline" size={16} color="#4b5563" />
            <Text style={styles.dateText}>{moment(startDate).format('DD MMM YYYY')}</Text>
          </TouchableOpacity>
          <Text style={styles.dateDivider}>-</Text>
          <TouchableOpacity onPress={() => setShowEndPicker(true)} style={styles.dateBtn}>
            <Ionicons name="calendar-outline" size={16} color="#4b5563" />
            <Text style={styles.dateText}>{moment(endDate).format('DD MMM YYYY')}</Text>
          </TouchableOpacity>
        </View>

        {rangeOrigin && (
          <TouchableOpacity style={styles.backRangeBtn} activeOpacity={0.8} onPress={handleBackToOriginRange}>
            <Ionicons name="arrow-undo-outline" size={16} color="#1d4ed8" />
            <Text style={styles.backRangeText} numberOfLines={1}>
              Kembali ke periode awal ({moment(rangeOrigin.start).format('DD MMM')} - {moment(rangeOrigin.end).format('DD MMM YYYY')})
            </Text>
          </TouchableOpacity>
        )}

        {showStartPicker && (
          <DateTimePicker value={startDate} mode="date" display="default" onChange={onStartChange} />
        )}
        {showEndPicker && (
          <DateTimePicker value={endDate} mode="date" display="default" onChange={onEndChange} />
        )}

        {/* Item Selection */}
        <View style={styles.itemSearchRow}>
          <TouchableOpacity
            style={styles.selectedItemBox}
            activeOpacity={0.75}
            onPress={() => setOpenBarang(true)}
          >
            <Text style={styles.selectedItemText} numberOfLines={1}>
              {selectedBarangs.length === 0
                ? 'Semua Barang (Pilih Spesifik)'
                : selectedBarangs.length === 1
                ? selectedBarangs[0].nama
                : `${selectedBarangs.length} Barang Dipilih`}
            </Text>
            {selectedBarangs.length > 0 && (
              <TouchableOpacity onPress={() => setSelectedBarangs([])} style={{ padding: 4 }}>
                <Ionicons name="close-circle" size={18} color="#9ca3af" />
              </TouchableOpacity>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.searchBtn} onPress={() => setOpenBarang(true)}>
            <Ionicons name="search" size={20} color="white" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.searchBtn, { backgroundColor: '#8b5cf6' }]} onPress={() => setOpenBundling(true)}>
            <Ionicons name="layers" size={20} color="white" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.searchBtn, { backgroundColor: '#10b981' }]} onPress={handleExportCsv}>
            <Ionicons name="download" size={20} color="white" />
          </TouchableOpacity>
        </View>

        {selectedBarangs.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.selectedChipsScroll}
            contentContainerStyle={styles.selectedChipsContainer}
          >
            {selectedBarangs.map((item, idx) => (
              <View
                key={`${item.id_barang || item.id_bundling || item.sku}-${idx}`}
                style={[
                  styles.selectedChip,
                  item.id_bundling ? styles.selectedChipBundling : null,
                ]}
              >
                <Text
                  style={[
                    styles.selectedChipText,
                    item.id_bundling ? styles.selectedChipTextBundling : null,
                  ]}
                  numberOfLines={1}
                >
                  {item.id_bundling ? `[Bundling] ${item.nama}` : item.nama}
                </Text>
                <TouchableOpacity
                  onPress={() => handleRemoveSelectedItem(idx)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons
                    name="close-circle"
                    size={16}
                    color={item.id_bundling ? '#7c3aed' : '#2563eb'}
                  />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Ecommerce Tabs */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.ecomTabs}>
          <TouchableOpacity 
            style={[styles.ecomTab, currentEcommerce === 0 && styles.ecomTabActive]}
            onPress={() => setCurrentEcommerce(0)}
          >
            <Text style={[styles.ecomTabText, currentEcommerce === 0 && styles.ecomTabTextActive]}>SEMUA</Text>
          </TouchableOpacity>
          {ecommerceList.map(ecom => (
            <TouchableOpacity 
              key={ecom.id}
              style={[styles.ecomTab, currentEcommerce === ecom.id && styles.ecomTabActive]}
              onPress={() => setCurrentEcommerce(ecom.id)}
            >
              <Text style={[styles.ecomTabText, currentEcommerce === ecom.id && styles.ecomTabTextActive]}>
                {ecom.name.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {(currentEcommerce === 0 || canShowStok || selectedBarangs.length === 0) && (
          <View style={styles.perStoreBar}>
            <Text style={[styles.perStoreHint, { flex: 1, marginRight: 8 }]} numberOfLines={2}>
              {stokMode
                ? 'Stok akhir tiap hari (gudang utama, semua toko)'
                : topMode
                  ? `Garis per barang terlaris (${omsetMode ? 'omset' : 'qty terjual'}) · ${currentEcommerceName}`
                  : currentEcommerce === 0
                  ? ((omsetMode ? 'Omset (Rp) · ' : '') + (showPerStore ? 'Garis dipecah per toko' : 'Garis digabung semua toko'))
                  : (omsetMode ? 'Omset (Rp) · ' : '') + 'Marker hijau = pembelian'}
            </Text>
            {canShowStok && (
              <TouchableOpacity
                style={[
                  styles.perStoreToggleBtn,
                  styles.stokToggleBtn,
                  stokMode && styles.stokToggleBtnActive,
                  { marginRight: currentEcommerce === 0 && !stokMode ? 6 : 0 },
                ]}
                activeOpacity={0.75}
                onPress={() => setShowStok((prev) => !prev)}
              >
                <Ionicons
                  name={stokMode ? 'checkmark-circle' : 'cube-outline'}
                  size={15}
                  color={stokMode ? '#ffffff' : '#059669'}
                />
                <Text style={[styles.perStoreToggleText, styles.stokToggleText, stokMode && styles.perStoreToggleTextActive]}>
                  Stok
                </Text>
              </TouchableOpacity>
            )}
            {selectedBarangs.length === 0 && (
              <TouchableOpacity
                style={[
                  styles.perStoreToggleBtn,
                  styles.topToggleBtn,
                  topMode && styles.topToggleBtnActive,
                  { marginRight: currentEcommerce === 0 && !topMode ? 6 : 0 },
                ]}
                activeOpacity={0.75}
                onPress={() => setShowTopChart((prev) => !prev)}
              >
                <Ionicons
                  name={topMode ? 'checkmark-circle' : 'trophy-outline'}
                  size={15}
                  color={topMode ? '#ffffff' : '#d97706'}
                />
                <Text style={[styles.perStoreToggleText, styles.topToggleText, topMode && styles.perStoreToggleTextActive]}>
                  Top Barang
                </Text>
              </TouchableOpacity>
            )}
            {!stokMode && (
              <TouchableOpacity
                style={[
                  styles.perStoreToggleBtn,
                  styles.omsetToggleBtn,
                  omsetMode && styles.omsetToggleBtnActive,
                  { marginRight: currentEcommerce === 0 && !topMode ? 6 : 0 },
                ]}
                activeOpacity={0.75}
                onPress={() => setOmsetMode((prev) => !prev)}
              >
                <Ionicons
                  name={omsetMode ? 'checkmark-circle' : 'cash-outline'}
                  size={15}
                  color={omsetMode ? '#ffffff' : '#7c3aed'}
                />
                <Text style={[styles.perStoreToggleText, styles.omsetToggleText, omsetMode && styles.perStoreToggleTextActive]}>
                  Omset
                </Text>
              </TouchableOpacity>
            )}
            {currentEcommerce === 0 && !stokMode && !topMode && (
              <TouchableOpacity
                style={[
                  styles.perStoreToggleBtn,
                  showPerStore && styles.perStoreToggleBtnActive,
                ]}
                activeOpacity={0.75}
                onPress={() => setShowPerStore((prev) => !prev)}
              >
                <Ionicons
                  name={showPerStore ? 'checkmark-circle' : 'storefront-outline'}
                  size={15}
                  color={showPerStore ? '#ffffff' : '#2563eb'}
                />
                <Text
                  style={[
                    styles.perStoreToggleText,
                    showPerStore && styles.perStoreToggleTextActive,
                  ]}
                >
                  Per Toko
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 28 }} scrollEnabled={!chartSelecting}>
        {/* Chart View */}
        <View style={[styles.chartContainer, { height: chartHeight }]}>
          {(stokMode ? stokLoading : isLoading) && (
            <View style={styles.loaderOverlay}>
              <ActivityIndicator size="large" color="#3b82f6" />
            </View>
          )}
          <WebView
            ref={webViewRef}
            source={chartSource}
            style={styles.webview}
            javaScriptEnabled={true}
            scalesPageToFit={true}
            scrollEnabled={false}
            nestedScrollEnabled
            onLoadStart={() => setChartSelecting(false)}
            onMessage={(event) => {
              try {
                const msg = JSON.parse(event.nativeEvent.data || '{}');
                if (msg.type === 'selectDate' && msg.date) {
                  setFilterOrderDate(String(msg.date));
                  setBottomSubTab('orders');
                } else if (msg.type === 'rangeSelecting') {
                  setChartSelecting(!!msg.active);
                } else if (msg.type === 'selectRange' && msg.start && msg.end) {
                  handleChartRangeSelect(String(msg.start), String(msg.end));
                }
              } catch {
                // ignore malformed message
              }
            }}
          />
        </View>

        <Text style={styles.chartHint}>Tahan lalu geser di grafik untuk memilih rentang tanggal (tahan tanpa geser = 1 hari) · ketuk titik untuk melihat pesanan hari itu</Text>

        {stokError && canShowStok ? (
          <Text style={[styles.chartTrimNote, { color: '#b45309', backgroundColor: '#fffbeb' }]}>
            {stokMode ? 'Grafik stok tidak bisa ditampilkan' : 'Marker pembelian tidak tersedia'}: {stokError}
          </Text>
        ) : null}
        {stokMode && stokHarian.data.length > MAX_CHART_SERIES && (
          <Text style={styles.chartTrimNote}>
            Grafik stok menampilkan {MAX_CHART_SERIES} barang dengan stok terbanyak dari {stokHarian.data.length}.
          </Text>
        )}
        {!stokMode && isChartTrimmed && (
          <Text style={styles.chartTrimNote}>
            Grafik menampilkan {MAX_CHART_SERIES} teratas dari {activeDatasets.length} (berdasarkan total qty). Daftar lengkap ada di bawah.
          </Text>
        )}

        {/* Sub-Tab Switcher Opsi A: Ringkasan vs Daftar Penjualan */}
        <View style={styles.subTabWrapper}>
          <View style={styles.subTabContainer}>
            <TouchableOpacity
              style={[styles.subTabBtn, bottomSubTab === 'summary' && styles.subTabBtnActive]}
              activeOpacity={0.8}
              onPress={() => setBottomSubTab('summary')}
            >
              <Ionicons
                name="stats-chart"
                size={15}
                color={bottomSubTab === 'summary' ? '#1d4ed8' : '#6b7280'}
              />
              <Text style={[styles.subTabText, bottomSubTab === 'summary' && styles.subTabTextActive]}>
                {selectedBarangs.length > 0
                  ? `Ringkasan (${selectedItemsTotals.items.length})`
                  : 'Ringkasan Barang'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subTabBtn, bottomSubTab === 'orders' && styles.subTabBtnActive]}
              activeOpacity={0.8}
              onPress={() => setBottomSubTab('orders')}
            >
              <Ionicons
                name="receipt-outline"
                size={15}
                color={bottomSubTab === 'orders' ? '#1d4ed8' : '#6b7280'}
              />
              <Text style={[styles.subTabText, bottomSubTab === 'orders' && styles.subTabTextActive]}>
                Daftar Penjualan
              </Text>
              {orderSummary.total_records > 0 && (
                <View
                  style={[
                    styles.subTabBadge,
                    bottomSubTab === 'orders' && styles.subTabBadgeActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.subTabBadgeText,
                      bottomSubTab === 'orders' && styles.subTabBadgeTextActive,
                    ]}
                  >
                    {orderSummary.total_records.toLocaleString('id-ID')}
                  </Text>
                </View>
              )}
              {hasActiveOrderDrillFilter && <View style={styles.subTabFilterDot} />}
            </TouchableOpacity>
          </View>
          <Text style={styles.subTabHint}>
            Ketuk titik tanggal di grafik untuk cek daftar pesanan & harga jual. Ketuk baris barang untuk pilihan Cek Pesanan, Kartu Stok, Online, dan Pre Order
          </Text>
        </View>

        {/* SUB-TAB 1: RINGKASAN */}
        {bottomSubTab === 'summary' && (
          <>
            {/* Ringkasan Total Qty Terjual per Barang Terpilih */}
            {selectedBarangs.length > 0 && !isLoading && (
              <View style={styles.topCard}>
                <View style={styles.summaryHeaderRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.topTitle}>
                      {omsetMode ? 'Total Omset' : 'Total Qty Terjual'} ({selectedItemsTotals.items.length} Barang)
                    </Text>
                    <Text style={styles.topSubtitle}>
                      {currentEcommerceName} · {moment(startDate).format('DD MMM YYYY')} - {moment(endDate).format('DD MMM YYYY')}
                    </Text>
                  </View>
                  <View style={styles.grandTotalBadge}>
                    <Text style={styles.grandTotalBadgeText}>
                      Total: {omsetMode ? rupiah(selectedItemsTotals.grandTotalQty) : `${selectedItemsTotals.grandTotalQty.toLocaleString('id-ID')} pcs`}
                    </Text>
                  </View>
                </View>

                {selectedItemsTotals.items.map((item: any, i: number) => {
                  const maxQty = selectedItemsTotals.items[0]?.totalQty || 0;
                  const barPct = maxQty > 0 && item.totalQty > 0
                    ? Math.max(2, (item.totalQty / maxQty) * 100)
                    : 0;
                  return (
                    <TouchableOpacity
                      key={item.key}
                      activeOpacity={0.75}
                      style={styles.topRow}
                      onPress={() => setItemMenu({
                        id: item.id ?? null,
                        nama: item.nama,
                        sku: item.sku || '',
                        isBundling: Boolean(item.isBundlingItem),
                      })}
                    >
                      <View style={styles.topRowMain}>
                        <Text style={styles.topRank}>{i + 1}</Text>
                        <View style={styles.topThumb}>
                          {item.sku && topImages[item.sku] ? (
                            <Image source={{ uri: cleanImageUrl(topImages[item.sku]) }} style={styles.topThumbImg} resizeMode="cover" />
                          ) : null}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.topName} numberOfLines={2}>
                            {item.isBundlingItem ? `[Bundling] ${item.nama}` : item.nama}
                          </Text>
                          {item.sku ? <Text style={styles.topSku}>SKU: {item.sku}</Text> : null}
                          {!item.isBundlingItem && item.bundlingQty > 0 && (
                            <Text style={styles.bundlingSplitNote}>
                              Ecer: {fmtVal(item.ecerQty)} + Bundling: {fmtVal(item.bundlingQty)}
                            </Text>
                          )}
                          {currentEcommerce === 0 && showPerStore && item.perStore.length > 0 && (
                            <View style={styles.perStorePillsRow}>
                              {item.perStore.map((st: any) => (
                                <TouchableOpacity
                                  key={st.id_ecommerce}
                                  style={styles.perStorePill}
                                  activeOpacity={0.7}
                                  onPress={() => {
                                    if (item.sku) {
                                      setFilterOrderItem({
                                        sku: item.sku,
                                        nama: item.nama,
                                        isBundling: Boolean(item.isBundlingItem),
                                      });
                                    }
                                    setFilterOrderStoreId(st.id_ecommerce === 0 ? -1 : st.id_ecommerce);
                                    setBottomSubTab('orders');
                                  }}
                                >
                                  <Text style={styles.perStorePillText}>
                                    {st.storeName}: {fmtVal(st.qty)}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                        <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                          <Text
                            style={[
                              styles.topQty,
                              { marginLeft: 0 },
                              item.totalQty === 0 && { color: '#9ca3af' },
                            ]}
                          >
                            {omsetMode ? rupiah(item.totalQty) : `${item.totalQty.toLocaleString('id-ID')} ${item.isBundlingItem ? 'paket' : 'pcs'}`}
                          </Text>
                          {omsetMode && (
                            <Text style={styles.omsetQtyNote}>
                              {(selectedQtyByKey[item.key] || 0).toLocaleString('id-ID')} {item.isBundlingItem ? 'paket' : 'pcs'}
                            </Text>
                          )}
                          <Text style={styles.cekPesananLink}>Cek Pesanan ›</Text>
                        </View>
                      </View>
                      <View style={styles.topBarTrack}>
                        <View style={[styles.topBarFill, { width: `${barPct}%` }]} />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Top 10 barang terlaris (mengikuti tab toko & tanggal; hanya mode Semua Barang) */}
            {selectedBarangs.length === 0 && !isLoading && topItems.length > 0 && (
              <View style={styles.topCard}>
                <View style={styles.summaryHeaderRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.topTitle}>
                      {topItems.length > TOP_PAGE_SIZE && topVisible > TOP_PAGE_SIZE
                        ? `Barang Terlaris${omsetMode ? ' - Omset' : ''} (${visibleTopItems.length} dari ${topItems.length})`
                        : `Top ${Math.min(TOP_PAGE_SIZE, topItems.length)} Barang Terlaris${omsetMode ? ' - Omset' : ''}`}
                    </Text>
                    <Text style={styles.topSubtitle}>
                      {currentEcommerceName} · {moment(startDate).format('DD MMM YYYY')} - {moment(endDate).format('DD MMM YYYY')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.seeAllOrdersBtn}
                    activeOpacity={0.75}
                    onPress={() => {
                      setFilterOrderItem(null);
                      setFilterOrderStoreId(null);
                      setBottomSubTab('orders');
                    }}
                  >
                    <Text style={styles.seeAllOrdersBtnText}>Semua Pesanan ›</Text>
                  </TouchableOpacity>
                </View>

                {visibleTopItems.map((t, i) => (
                  <TouchableOpacity
                    key={t.key}
                    activeOpacity={0.75}
                    style={styles.topRow}
                    onPress={() => setItemMenu({
                      id: t.id ?? null,
                      nama: t.nama,
                      sku: t.sku || '',
                      isBundling: Boolean(t.isBundling),
                    })}
                  >
                    <View style={styles.topRowMain}>
                      <Text style={styles.topRank}>{i + 1}</Text>
                      <View style={styles.topThumb}>
                        {t.sku && topImages[t.sku] ? (
                          <Image source={{ uri: cleanImageUrl(topImages[t.sku]) }} style={styles.topThumbImg} resizeMode="cover" />
                        ) : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.topName} numberOfLines={2}>
                          {t.nama}
                          {t.isBundling ? ' (Bundling)' : ''}
                        </Text>
                        {t.sku ? <Text style={styles.topSku}>SKU: {t.sku}</Text> : null}
                      </View>
                      <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                        <Text style={[styles.topQty, { marginLeft: 0 }]}>{omsetMode ? rupiah(t.omset) : `${t.qty.toLocaleString('id-ID')} pcs`}</Text>
                        {omsetMode && <Text style={styles.omsetQtyNote}>{t.qty.toLocaleString('id-ID')} {t.isBundling ? 'paket' : 'pcs'}</Text>}
                        <Text style={styles.cekPesananLink}>Cek Pesanan ›</Text>
                      </View>
                    </View>
                    <View style={styles.topBarTrack}>
                      <View
                        style={[
                          styles.topBarFill,
                          { width: `${topItems[0].value > 0 ? Math.max(2, (t.value / topItems[0].value) * 100) : 0}%` },
                        ]}
                      />
                    </View>
                  </TouchableOpacity>
                ))}
                {topItems.length > visibleTopItems.length && (
                  <TouchableOpacity
                    style={styles.topMoreBtn}
                    activeOpacity={0.75}
                    onPress={() => setTopVisible((v) => v + 20)}
                  >
                    <Text style={styles.topMoreBtnText}>
                      Lihat lebih banyak ({topItems.length - visibleTopItems.length} barang lagi)
                    </Text>
                  </TouchableOpacity>
                )}
                {topVisible > TOP_PAGE_SIZE && (
                  <TouchableOpacity
                    style={styles.topMoreBtn}
                    activeOpacity={0.75}
                    onPress={() => setTopVisible(TOP_PAGE_SIZE)}
                  >
                    <Text style={styles.topMoreBtnText}>Ringkas ke {TOP_PAGE_SIZE} teratas</Text>
                  </TouchableOpacity>
                )}
                <Text style={styles.topHint}>
                  Diurutkan dari qty terjual terbanyak. Ketuk barang untuk pilihan Cek Pesanan, Kartu Stok, Online, dan Pre Order.
                </Text>
              </View>
            )}

            {selectedBarangs.length === 0 && !isLoading && topItems.length === 0 && (
              <View style={styles.emptySummaryCard}>
                <Ionicons name="bar-chart-outline" size={28} color="#9ca3af" />
                <Text style={styles.emptySummaryText}>
                  Tidak ada data penjualan pada rentang tanggal & toko ini.
                </Text>
              </View>
            )}
          </>
        )}

        {/* SUB-TAB 2: DAFTAR PENJUALAN (Card List seperti Pesanan V2) */}
        {bottomSubTab === 'orders' && (
          <View style={styles.ordersSection}>
            {/* Summary Strip */}
            <View style={styles.orderSummaryStrip}>
              <View style={styles.orderSummaryBox}>
                <Text style={styles.orderSummaryLabel}>Transaksi</Text>
                <Text style={styles.orderSummaryVal}>
                  {orderSummary.total_records.toLocaleString('id-ID')}
                </Text>
              </View>
              <View style={styles.orderSummaryDivider} />
              <View style={styles.orderSummaryBox}>
                <Text style={styles.orderSummaryLabel}>Qty Terjual</Text>
                <Text style={[styles.orderSummaryVal, { color: '#1d4ed8' }]}>
                  {orderSummary.total_matched_qty.toLocaleString('id-ID')} pcs
                </Text>
              </View>
              <View style={styles.orderSummaryDivider} />
              <View style={[styles.orderSummaryBox, { flex: 1.5 }]}>
                <Text style={styles.orderSummaryLabel}>Rentang Harga Jual</Text>
                <Text style={[styles.orderSummaryVal, { color: '#059669', fontSize: 12 }]} numberOfLines={1}>
                  {orderSummary.min_price == null
                    ? '-'
                    : orderSummary.min_price === orderSummary.max_price
                    ? `Rp ${Math.round(orderSummary.min_price).toLocaleString('id-ID')}`
                    : `Rp ${Math.round(orderSummary.min_price).toLocaleString('id-ID')} – Rp ${Math.round(orderSummary.max_price || 0).toLocaleString('id-ID')}`}
                </Text>
              </View>
            </View>

            {/* Active Drill-Down Filter Chips */}
            {hasActiveOrderDrillFilter && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 10 }}
                contentContainerStyle={{ gap: 6, alignItems: 'center' }}
              >
                {filterOrderDate && (
                  <View style={styles.drillChip}>
                    <Ionicons name="calendar" size={13} color="#1d4ed8" />
                    <Text style={styles.drillChipText}>
                      {moment(filterOrderDate).format('DD MMM YYYY')}
                    </Text>
                    <TouchableOpacity onPress={() => setFilterOrderDate(null)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                      <Ionicons name="close-circle" size={16} color="#1d4ed8" />
                    </TouchableOpacity>
                  </View>
                )}
                {filterOrderItem && (
                  <View style={[styles.drillChip, { backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' }]}>
                    <Ionicons name="pricetag" size={13} color="#6d28d9" />
                    <Text style={[styles.drillChipText, { color: '#6d28d9', maxWidth: 180 }]} numberOfLines={1}>
                      {filterOrderItem.isBundling ? `[Bundling] ${filterOrderItem.nama}` : filterOrderItem.nama}
                    </Text>
                    <TouchableOpacity onPress={() => setFilterOrderItem(null)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                      <Ionicons name="close-circle" size={16} color="#6d28d9" />
                    </TouchableOpacity>
                  </View>
                )}
                {filterOrderStoreId !== null && (
                  <View style={[styles.drillChip, { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}>
                    <Ionicons name="storefront" size={13} color="#059669" />
                    <Text style={[styles.drillChipText, { color: '#059669' }]}>
                      {resolveStoreLabel(filterOrderStoreId)}
                    </Text>
                    <TouchableOpacity onPress={() => setFilterOrderStoreId(null)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                      <Ionicons name="close-circle" size={16} color="#059669" />
                    </TouchableOpacity>
                  </View>
                )}
              </ScrollView>
            )}

            {/* Search & Sort Controls */}
            <View style={styles.orderSearchBarRow}>
              <View style={styles.orderSearchInputBox}>
                <Ionicons name="search-outline" size={17} color="#9ca3af" />
                <TextInput
                  value={orderSearchInput}
                  onChangeText={setOrderSearchInput}
                  placeholder="Cari no. pesanan, pembeli, resi, SKU..."
                  placeholderTextColor="#9ca3af"
                  style={styles.orderSearchInput}
                />
                {orderSearchInput.length > 0 && (
                  <TouchableOpacity onPress={() => setOrderSearchInput('')}>
                    <Ionicons name="close-circle" size={17} color="#9ca3af" />
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity
                style={styles.orderSortBtn}
                activeOpacity={0.75}
                onPress={() => setOrderSort((prev) => (prev === 'terbaru' ? 'terlama' : 'terbaru'))}
              >
                <Ionicons
                  name={orderSort === 'terbaru' ? 'arrow-down' : 'arrow-up'}
                  size={15}
                  color="#374151"
                />
                <Text style={styles.orderSortBtnText}>
                  {orderSort === 'terbaru' ? 'Terbaru' : 'Terlama'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* List / Loading / Empty */}
            {orderLoading ? (
              <View style={styles.orderLoadingBox}>
                <ActivityIndicator size="large" color="#2563eb" />
                <Text style={styles.orderLoadingText}>Memuat daftar penjualan...</Text>
              </View>
            ) : orderRows.length === 0 ? (
              <View style={styles.emptySummaryCard}>
                <Ionicons name="receipt-outline" size={30} color="#9ca3af" />
                <Text style={styles.emptySummaryText}>
                  Tidak ada pesanan yang cocok dengan filter saat ini.
                </Text>
              </View>
            ) : (
              <View>
                {orderRows.map((row) => {
                  if (row.kind === 'online') {
                    const hydrated = hydratedOrders[String(row.id_online)];
                    const rowFullItems: any[] = Array.isArray(row.items) ? row.items : [];
                    const rowHppBySku = new Map<string, number>();
                    for (const ri of rowFullItems) {
                      if (ri?.sku && ri?.hpp != null && Number(ri.hpp) > 0) {
                        rowHppBySku.set(String(ri.sku).trim(), Number(ri.hpp));
                      }
                    }
                    const fallbackMatchedItems: any[] = Array.isArray(row.matched_items) ? row.matched_items : [];
                    const fallbackTotal = Number(row.total_harga) > 0
                      ? Number(row.total_harga)
                      : fallbackMatchedItems.reduce(
                          (sum: number, m: any) =>
                            sum + Number(m.raw_qty ?? m.qty ?? 0) * Number(m.harga_jual ?? 0),
                          0
                        );
                    const mergedHydrated = hydrated
                      ? {
                          ...hydrated,
                          items: Array.isArray(hydrated.items)
                            ? hydrated.items.map((it: any) => ({
                                ...it,
                                hpp:
                                  it?.hpp != null && Number(it.hpp) > 0
                                    ? Number(it.hpp)
                                    : it?.sku && rowHppBySku.has(String(it.sku).trim())
                                    ? rowHppBySku.get(String(it.sku).trim())
                                    : it?.hpp ?? null,
                              }))
                            : hydrated.items,
                        }
                      : null;
                    const cardOrder = mergedHydrated || {
                      id: row.po_id,
                      id_online: row.id_online,
                      ecommerce_id: row.ecommerce_id,
                      ecommerce_name: row.ecommerce_name,
                      platform: row.platform,
                      shop_id: row.shop_id,
                      status: row.status,
                      buyer_username: row.buyer_username,
                      buyer_city: row.buyer_city,
                      nama_kurir: row.nama_kurir,
                      no_resi: row.no_resi,
                      tanggal_order: row.tanggal,
                      total_harga: fallbackTotal,
                      items: rowFullItems.length > 0
                        ? rowFullItems
                        : fallbackMatchedItems.map((m: any) => ({
                            sku: m.sku || '-',
                            nama: m.via_bundling && m.bundling_name ? `[Bundling] ${m.bundling_name}` : m.nama,
                            qty: m.raw_qty ?? m.qty ?? 1,
                            harga_jual: m.harga_jual ?? 0,
                            hpp: showHpp
                              ? (m.is_component_bundling ? (m.bundling_hpp ?? null) : (m.hpp ?? null))
                              : null,
                          })),
                      print: false,
                      scanned: false,
                      packed: false,
                    };
                    const bundlingMatches = fallbackMatchedItems.filter(
                      (m: any) => m.is_component_bundling
                    );

                    return (
                      <View key={`on-${row.po_id || row.id_online}`}>
                        {bundlingMatches.length > 0 && (
                          <View style={styles.bundlingMatchBanner}>
                            <Ionicons name="layers-outline" size={13} color="#6d28d9" />
                            <Text style={styles.bundlingMatchBannerText} numberOfLines={2}>
                              Terjual via Paket Bundling:{' '}
                              {bundlingMatches
                                .map(
                                  (m: any) =>
                                    `${m.nama} (${m.qty} pcs dari ${m.bundling_name || 'Bundling'} @ Rp ${Math.round(Number(m.harga_jual || 0)).toLocaleString('id-ID')})`
                                )
                                .join(', ')}
                            </Text>
                          </View>
                        )}
                        <PesananV2OrderCard
                          order={cardOrder}
                          hideCheckbox
                          hideActions
                          showItemPrice
                          highlightSkus={highlightSkus}
                          onPress={() => openOnlineOrder(cardOrder)}
                        />
                      </View>
                    );
                  }

                  // Kartu Penjualan Offline (gaya selaras dengan PesananV2OrderCard + klik untuk rincian)
                  const offItems: any[] = Array.isArray(row.items) && row.items.length > 0
                    ? row.items
                    : (row.matched_items || []);
                  return (
                    <TouchableOpacity
                      key={`off-${row.penjualan_id}`}
                      activeOpacity={0.8}
                      style={styles.offlineCard}
                      onPress={() => setSelectedOfflineRow(row)}
                    >
                      <View style={styles.offlineCardHeader}>
                        <View style={styles.offlineBadge}>
                          <Text style={styles.offlineBadgeText}>OFFLINE</Text>
                        </View>
                        <Text style={styles.offlineStatusText}>SELESAI</Text>
                      </View>
                      <View style={styles.offlineCardBody}>
                        <View style={styles.offlineMetaRow}>
                          <Ionicons name="receipt-outline" size={14} color="#6B7280" />
                          <Text style={styles.offlineIdText}> {row.no_penjualan || `OFF-${row.penjualan_id}`}</Text>
                        </View>
                        <View style={styles.offlineMetaRow}>
                          <Ionicons name="person-outline" size={14} color="#6B7280" />
                          <Text style={styles.offlineInfoText}> {row.customer_name || 'Pelanggan Offline'}</Text>
                        </View>
                        <View style={styles.offlineMetaRow}>
                          <Ionicons name="time-outline" size={14} color="#6B7280" />
                          <Text style={styles.offlineInfoText}>
                            {' '}
                            {row.tanggal ? moment(row.tanggal).format('DD/MM/YYYY HH:mm') : '-'}
                          </Text>
                        </View>

                        <View style={styles.offlineItemsBox}>
                          {offItems.slice(0, 3).map((it: any, idx: number) => {
                            const isHl = highlightSkus.some(
                              (s) => s.toLowerCase() === String(it.sku || '').toLowerCase()
                            );
                            return (
                              <View key={idx} style={styles.offlineItemRow}>
                                <Text
                                  style={[
                                    styles.offlineItemName,
                                    isHl && { color: '#1D4ED8', fontWeight: '600' },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {it.qty}x {it.sku || '-'} - {it.nama}
                                </Text>
                                <Text
                                  style={[
                                    styles.offlineItemPrice,
                                    isHl && { color: '#1D4ED8' },
                                  ]}
                                >
                                  @ Rp {Math.round(Number(it.harga_jual || 0)).toLocaleString('id-ID')}
                                </Text>
                              </View>
                            );
                          })}
                          {offItems.length > 3 && (
                            <Text style={styles.offlineMoreItems}>
                              + {offItems.length - 3} produk lainnya
                            </Text>
                          )}
                        </View>

                        <View style={styles.offlineFooter}>
                          <Text style={styles.offlineDetailHint}>Ketuk untuk rincian ›</Text>
                          <Text style={styles.offlineTotalText}>
                            Rp {Math.round(Number(row.total_harga || 0)).toLocaleString('id-ID')}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}

                {/* Pagination */}
                {orderTotalPages > 1 && (
                  <View style={styles.paginationRow}>
                    <TouchableOpacity
                      disabled={orderPage <= 1}
                      style={[styles.pageBtn, orderPage <= 1 && styles.pageBtnDisabled]}
                      onPress={() => setOrderPage((p) => Math.max(1, p - 1))}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={16}
                        color={orderPage <= 1 ? '#9ca3af' : '#1f2937'}
                      />
                      <Text style={[styles.pageBtnText, orderPage <= 1 && { color: '#9ca3af' }]}>
                        Sebelumnya
                      </Text>
                    </TouchableOpacity>

                    <Text style={styles.pageInfoText}>
                      Hal {orderPage} / {orderTotalPages}
                    </Text>

                    <TouchableOpacity
                      disabled={orderPage >= orderTotalPages}
                      style={[
                        styles.pageBtn,
                        orderPage >= orderTotalPages && styles.pageBtnDisabled,
                      ]}
                      onPress={() => setOrderPage((p) => Math.min(orderTotalPages, p + 1))}
                    >
                      <Text
                        style={[
                          styles.pageBtnText,
                          orderPage >= orderTotalPages && { color: '#9ca3af' },
                        ]}
                      >
                        Berikutnya
                      </Text>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={orderPage >= orderTotalPages ? '#9ca3af' : '#1f2937'}
                      />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Modal Rincian Penjualan Offline */}
      <Modal
        visible={Boolean(selectedOfflineRow)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedOfflineRow(null)}
      >
        <TouchableOpacity
          style={styles.offlineModalOverlay}
          activeOpacity={1}
          onPress={() => setSelectedOfflineRow(null)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.offlineModalSheet}>
            <View style={styles.offlineModalHeader}>
              <View>
                <Text style={styles.offlineModalTitle}>
                  Rincian Penjualan Offline {selectedOfflineRow?.no_penjualan || `#${selectedOfflineRow?.penjualan_id}`}
                </Text>
                <Text style={styles.offlineModalSubtitle}>
                  {selectedOfflineRow?.customer_name || 'Pelanggan Offline'} ·{' '}
                  {selectedOfflineRow?.tanggal
                    ? moment(selectedOfflineRow.tanggal).format('DD MMM YYYY HH:mm')
                    : '-'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedOfflineRow(null)}>
                <Ionicons name="close" size={24} color="#6b7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 340, paddingHorizontal: 16, paddingVertical: 12 }}>
              {(selectedOfflineRow?.items || selectedOfflineRow?.matched_items || []).map((it: any, idx: number) => {
                const qty = Number(it.qty || 0);
                const price = Number(it.harga_jual || 0);
                const sub = Number(it.subtotal ?? qty * price);
                const itemHpp = showHpp && it.hpp != null && Number(it.hpp) > 0 ? Number(it.hpp) : null;
                return (
                  <View key={idx} style={styles.offlineModalItemRow}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.offlineModalItemName}>{it.nama || '-'}</Text>
                      <Text style={styles.offlineModalItemMeta}>
                        {it.sku ? `SKU: ${it.sku} · ` : ''}
                        {qty} x Rp {Math.round(price).toLocaleString('id-ID')}
                      </Text>
                      {showHpp && (
                        <Text style={[styles.offlineModalItemMeta, { color: itemHpp ? '#047857' : '#9ca3af', fontWeight: itemHpp ? '600' : '400' }]}>
                          {itemHpp
                            ? `HPP: Rp ${Math.round(itemHpp).toLocaleString('id-ID')} (Total: Rp ${Math.round(itemHpp * qty).toLocaleString('id-ID')})`
                            : 'HPP: -'}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.offlineModalItemSub}>
                      Rp {Math.round(sub).toLocaleString('id-ID')}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.offlineModalFooter}>
              {Number(selectedOfflineRow?.diskon || 0) > 0 && (
                <View style={styles.offlineModalSumRow}>
                  <Text style={styles.offlineModalSumLabel}>Diskon Nota</Text>
                  <Text style={[styles.offlineModalSumVal, { color: '#dc2626' }]}>
                    - Rp {Math.round(Number(selectedOfflineRow?.diskon || 0)).toLocaleString('id-ID')}
                  </Text>
                </View>
              )}
              {showHpp && (() => {
                const offModalItems: any[] = selectedOfflineRow?.items || selectedOfflineRow?.matched_items || [];
                const validHppItems = offModalItems.filter((it: any) => it?.hpp != null && Number(it.hpp) > 0);
                if (validHppItems.length === 0) {
                  return (
                    <View style={styles.offlineModalSumRow}>
                      <Text style={styles.offlineModalSumLabel}>Total HPP</Text>
                      <Text style={[styles.offlineModalSumVal, { color: '#9ca3af', fontWeight: '500' }]}>Belum ada HPP</Text>
                    </View>
                  );
                }
                const totalOffHpp = validHppItems.reduce(
                  (s: number, it: any) => s + Number(it.hpp || 0) * Number(it.qty || 0),
                  0
                );
                const isPartial = validHppItems.length < offModalItems.length;
                const totalOffHarga = Number(selectedOfflineRow?.total_harga || 0);
                const labaKotor = totalOffHarga - totalOffHpp;
                const marginPct = totalOffHarga > 0 ? ((labaKotor / totalOffHarga) * 100).toFixed(1) : '0.0';
                return (
                  <>
                    <View style={styles.offlineModalSumRow}>
                      <Text style={styles.offlineModalSumLabel}>
                        Total HPP{isPartial ? ' (Parsial*)' : ''}
                      </Text>
                      <Text style={[styles.offlineModalSumVal, { color: '#374151' }]}>
                        Rp {Math.round(totalOffHpp).toLocaleString('id-ID')}
                      </Text>
                    </View>
                    <View style={styles.offlineModalSumRow}>
                      <Text style={styles.offlineModalSumLabel}>
                        Est. Laba Kotor{isPartial ? '*' : ''}
                      </Text>
                      <Text style={[styles.offlineModalSumVal, { color: labaKotor >= 0 ? '#059669' : '#dc2626' }]}>
                        {labaKotor < 0 ? '- ' : ''}Rp {Math.abs(Math.round(labaKotor)).toLocaleString('id-ID')} ({marginPct}%)
                      </Text>
                    </View>
                    {isPartial && (
                      <Text style={{ fontSize: 11, color: '#d97706', fontStyle: 'italic', marginBottom: 6 }}>
                        * Baru {validHppItems.length} dari {offModalItems.length} produk pada nota ini memiliki HPP
                      </Text>
                    )}
                  </>
                );
              })()}
              <View style={styles.offlineModalSumRow}>
                <Text style={[styles.offlineModalSumLabel, { fontWeight: '700', color: '#111827' }]}>
                  Total Penjualan
                </Text>
                <Text style={[styles.offlineModalSumVal, { fontSize: 16, color: '#1d4ed8' }]}>
                  Rp {Math.round(Number(selectedOfflineRow?.total_harga || 0)).toLocaleString('id-ID')}
                </Text>
              </View>

              {selectedOfflineRow?.penjualan_id ? (
                <TouchableOpacity
                  style={styles.openNotaBtn}
                  activeOpacity={0.8}
                  onPress={() => {
                    const targetId = Number(selectedOfflineRow.penjualan_id);
                    setSelectedOfflineRow(null);
                    (navigation as any).navigate('PenjualanSearch', {
                      screen: 'PenjualanRincian',
                      params: { id: targetId },
                    });
                  }}
                >
                  <Ionicons name="open-outline" size={16} color="#ffffff" />
                  <Text style={styles.openNotaBtnText}>Buka Nota Penjualan Lengkap</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Modals */}
      <SearchBarangModal 
        visible={openBarang}
        onClose={() => setOpenBarang(false)}
        initialSelectedItems={selectedBarangs
          .filter((b) => Boolean(b.id_barang))
          .map((b) => ({
            id: b.id_barang as number,
            nama: b.nama,
            sku: b.sku,
          }))}
        onSelect={(items) => {
          setOpenBarang(false);
          if (items.length === 0) return;
          // Terapkan pilihan SETELAH animasi tutup picker selesai: memuat data + render ulang grafik saat
          // <Modal> masih menutup membuat layar tampak hang / sentuhan tidak merespons.
          setTimeout(() => {
            setSelectedBarangs((prev) => {
              const keptBundling = prev.filter((b) => Boolean(b.id_bundling));
              const nextBarang = items.map((item) => ({
                nama: item.nama,
                id_barang: item.id,
                sku: item.sku,
              }));
              const prevBarang = prev.filter((b) => !b.id_bundling);
              const sameBarang =
                prevBarang.length === nextBarang.length &&
                prevBarang.every((b, i) => b.id_barang === nextBarang[i].id_barang);
              // Pilihan tidak berubah: pertahankan state lama agar tidak memicu ambil data ulang
              if (sameBarang) return prev;
              return [...keptBundling, ...nextBarang];
            });
          }, 350);
        }}
        multiSelect={true}
      />
      
      <SearchBundlingModal
        visible={openBundling}
        onClose={() => setOpenBundling(false)}
        exceptions={selectedBarangs
          .map((b) => b.id_bundling)
          .filter((id): id is number => Boolean(id))}
        onSelect={(items) => {
          setOpenBundling(false);
          if (items.length === 0) return;
          // Sama seperti picker barang: terapkan setelah animasi tutup selesai
          setTimeout(() => {
            setSelectedBarangs((prev) => {
              const existingBundlingIds = new Set(prev.map((b) => b.id_bundling).filter(Boolean));
              const newBundlings = items
                .filter((it) => !existingBundlingIds.has(it.id))
                .map((item) => ({
                  nama: item.nama,
                  id_bundling: item.id,
                  sku: item.sku,
                }));
              if (newBundlings.length === 0) return prev;
              return [...prev, ...newBundlings];
            });
          }, 350);
        }}
      />

      {/* Menu pilihan barang (paritas dengan Master Barang) */}
      <Modal visible={itemMenu !== null} transparent animationType="slide" onRequestClose={() => setItemMenu(null)}>
        <Pressable style={styles.menuOverlay} onPress={() => setItemMenu(null)}>
          <View style={styles.menuSheet}>
            <View style={styles.menuHandle} />
            <View style={styles.menuHeader}>
              <Text style={styles.menuTitle} numberOfLines={2}>{itemMenu?.isBundling ? `[Bundling] ${itemMenu?.nama}` : itemMenu?.nama}</Text>
              {itemMenu?.sku ? <Text style={styles.menuSubtitle}>SKU: {itemMenu.sku}</Text> : null}
            </View>

            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                const t = itemMenu;
                setItemMenu(null);
                if (!t) return;
                setFilterOrderItem(t.sku ? { sku: t.sku, nama: t.nama, isBundling: t.isBundling } : null);
                setFilterOrderStoreId(null);
                setBottomSubTab('orders');
              }}
            >
              <Ionicons name="list-outline" size={22} color="#2563eb" />
              <Text style={styles.menuText}>Cek Pesanan</Text>
            </TouchableOpacity>

            {itemMenu?.id != null && (
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => { const t = itemMenu; openAfterMenuClosed(() => setChartTarget(t)); }}
              >
                <Ionicons name="trending-up-outline" size={22} color="#2563eb" />
                <Text style={styles.menuText}>Grafik Penjualan</Text>
              </TouchableOpacity>
            )}

            {canMasterBarang && itemMenu?.id != null && !itemMenu.isBundling && (
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => { const t = itemMenu; openAfterMenuClosed(() => setKartuStokTarget(t)); }}
              >
                <Ionicons name="receipt-outline" size={22} color="#2563eb" />
                <Text style={styles.menuText}>Kartu Stok</Text>
              </TouchableOpacity>
            )}

            {canMasterBarang && itemMenu?.id != null && (
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => { const t = itemMenu; openAfterMenuClosed(() => setOnlineTarget(t)); }}
              >
                <Ionicons name="cloud-upload-outline" size={22} color="#059669" />
                <Text style={styles.menuText}>Online</Text>
              </TouchableOpacity>
            )}

            {canMasterBarang && itemMenu?.id != null && !itemMenu.isBundling && (
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => { const t = itemMenu; openAfterMenuClosed(() => setPreOrderTarget(t)); }}
              >
                <Ionicons name="time-outline" size={22} color="#7c3aed" />
                <Text style={styles.menuText}>Pre Order</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity style={[styles.menuItem, styles.menuCancel]} onPress={() => setItemMenu(null)}>
              <Text style={styles.menuCancelText}>Batal</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      <ItemSalesChartModal
        visible={chartTarget !== null}
        item={chartTarget}
        startDate={startDate}
        endDate={endDate}
        storeId={currentEcommerce}
        storeName={currentEcommerceName}
        onClose={() => setChartTarget(null)}
      />
      <KartuStokModal
        visible={kartuStokTarget !== null}
        itemId={kartuStokTarget?.id ?? null}
        itemNama={kartuStokTarget?.nama}
        onClose={() => setKartuStokTarget(null)}
      />
      <NewOnlineModal
        visible={onlineTarget !== null}
        productId={onlineTarget?.id ?? null}
        from={onlineTarget?.isBundling ? 'bundling' : 'masterbarang'}
        onClose={() => setOnlineTarget(null)}
      />
      <PreOrderBarangModal
        visible={preOrderTarget !== null}
        itemId={preOrderTarget?.id ?? null}
        itemNama={preOrderTarget?.nama}
        onClose={() => setPreOrderTarget(null)}
        onOpenPreOrder={canOpenPreOrder ? (poId) => { setPreOrderTarget(null); openPreOrder(poId); } : undefined}
        onOpenPreOrderMenu={canOpenPreOrder ? () => { setPreOrderTarget(null); openPreOrder(); } : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  headerFilters: { padding: 12, backgroundColor: 'white', borderBottomWidth: 1, borderColor: '#e5e7eb' },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  dateBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, paddingVertical: 8 },
  dateText: { marginLeft: 6, fontSize: 13, color: '#374151' },
  dateDivider: { marginHorizontal: 8, color: '#9ca3af', fontWeight: 'bold' },
  itemSearchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  selectedItemBox: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8 },
  selectedItemText: { flex: 1, fontSize: 13, color: '#374151' },
  selectedChipsScroll: { marginTop: 8 },
  selectedChipsContainer: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 4 },
  selectedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 220 },
  selectedChipBundling: { backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' },
  selectedChipText: { fontSize: 12, color: '#1d4ed8', fontWeight: '500', flexShrink: 1 },
  selectedChipTextBundling: { color: '#6d28d9' },
  searchBtn: { backgroundColor: '#3b82f6', width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  ecomTabs: { backgroundColor: 'white', borderBottomWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 8 },
  ecomTab: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 2, borderColor: 'transparent' },
  ecomTabActive: { borderColor: '#3b82f6' },
  ecomTabText: { fontSize: 12, fontWeight: 'bold', color: '#6b7280' },
  ecomTabTextActive: { color: '#3b82f6' },
  perStoreBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#ffffff', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#e5e7eb' },
  perStoreHint: { fontSize: 12, color: '#6b7280' },
  perStoreToggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: '#2563eb', backgroundColor: '#ffffff' },
  perStoreToggleBtnActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  perStoreToggleText: { fontSize: 12, fontWeight: '600', color: '#2563eb' },
  perStoreToggleTextActive: { color: '#ffffff' },
  stokToggleBtn: { borderColor: '#059669' },
  stokToggleBtnActive: { backgroundColor: '#059669', borderColor: '#059669' },
  stokToggleText: { color: '#059669' },
  topToggleBtn: { borderColor: '#d97706' },
  topToggleBtnActive: { backgroundColor: '#d97706', borderColor: '#d97706' },
  topToggleText: { color: '#d97706' },
  omsetToggleBtn: { borderColor: '#7c3aed' },
  omsetToggleBtnActive: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
  omsetToggleText: { color: '#7c3aed' },
  omsetQtyNote: { fontSize: 11, color: '#6b7280', marginTop: 1 },
  chartContainer: { height: 320, backgroundColor: 'white', position: 'relative' },
  chartHint: { fontSize: 11, color: '#6b7280', textAlign: 'center', paddingHorizontal: 12, paddingVertical: 4 },
  backRangeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 6, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 12 },
  backRangeText: { fontSize: 12, fontWeight: '600', color: '#1d4ed8', flexShrink: 1 },
  chartTrimNote: { fontSize: 11, color: '#1d4ed8', backgroundColor: '#eff6ff', paddingHorizontal: 12, paddingVertical: 6 },
  subTabWrapper: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 2 },
  subTabContainer: { flexDirection: 'row', backgroundColor: '#e5e7eb', borderRadius: 10, padding: 3 },
  subTabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 8, borderRadius: 8 },
  subTabBtnActive: { backgroundColor: '#ffffff', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  subTabText: { fontSize: 12.5, fontWeight: '600', color: '#6b7280' },
  subTabTextActive: { color: '#1d4ed8', fontWeight: '700' },
  subTabBadge: { backgroundColor: '#d1d5db', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 1 },
  subTabBadgeActive: { backgroundColor: '#dbeafe' },
  subTabBadgeText: { fontSize: 10, fontWeight: '700', color: '#374151' },
  subTabBadgeTextActive: { color: '#1d4ed8' },
  subTabFilterDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#2563eb' },
  subTabHint: { fontSize: 11, color: '#6b7280', marginTop: 6, textAlign: 'center' },
  topCard: { backgroundColor: 'white', margin: 12, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  summaryHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 },
  grandTotalBadge: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  grandTotalBadgeText: { fontSize: 12, fontWeight: '700', color: '#1d4ed8' },
  seeAllOrdersBtn: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  seeAllOrdersBtnText: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  bundlingSplitNote: { fontSize: 10, color: '#7c3aed', fontWeight: '500', marginTop: 2 },
  perStorePillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  perStorePill: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#dbeafe', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  perStorePillText: { fontSize: 10, color: '#1e40af', fontWeight: '600' },
  cekPesananLink: { fontSize: 10.5, color: '#2563eb', fontWeight: '600', marginTop: 2 },
  topTitle: { fontWeight: 'bold', fontSize: 15, color: '#1f2937' },
  topSubtitle: { fontSize: 11, color: '#6b7280', marginTop: 2, marginBottom: 6 },
  topRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  topRowMain: { flexDirection: 'row', alignItems: 'center' },
  topRank: { width: 22, fontSize: 13, color: '#9ca3af', fontWeight: '600' },
  topThumb: { width: 40, height: 40, borderRadius: 6, backgroundColor: '#f3f4f6', overflow: 'hidden', marginRight: 8 },
  topThumbImg: { width: 40, height: 40 },
  topName: { fontSize: 14, fontWeight: '600', color: '#374151' },
  topSku: { fontSize: 10, color: '#9ca3af', marginTop: 1 },
  topQty: { fontSize: 14, fontWeight: 'bold', color: '#111827', marginLeft: 8 },
  topBarTrack: { height: 6, borderRadius: 3, backgroundColor: '#e5e7eb', marginTop: 4, marginLeft: 22 + 48 },
  topBarFill: { height: 6, borderRadius: 3, backgroundColor: '#2563eb' },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  menuSheet: { backgroundColor: 'white', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 28 },
  menuHandle: { width: 36, height: 4, backgroundColor: '#d1d5db', borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  menuHeader: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  menuTitle: { fontSize: 16, fontWeight: '600', color: '#111827' },
  menuSubtitle: { fontSize: 12, color: '#6B7280', marginTop: 4 },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingHorizontal: 20, gap: 12 },
  menuText: { fontSize: 16, color: '#111827' },
  menuCancel: { borderTopWidth: 1, borderTopColor: '#e5e7eb', marginTop: 8 },
  menuCancelText: { fontSize: 16, color: '#dc2626', fontWeight: '600', textAlign: 'center', flex: 1 },
  topHint: { fontSize: 11, color: '#6b7280', marginTop: 8 },
  topMoreBtn: { marginTop: 8, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: '#bfdbfe', backgroundColor: '#eff6ff', alignItems: 'center' },
  topMoreBtnText: { fontSize: 12, fontWeight: '700', color: '#1d4ed8' },
  emptySummaryCard: { backgroundColor: '#ffffff', margin: 12, padding: 24, borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', alignItems: 'center', justifyContent: 'center', gap: 6 },
  emptySummaryText: { fontSize: 13, color: '#6b7280', textAlign: 'center' },
  ordersSection: { paddingHorizontal: 12, paddingTop: 10 },
  orderSummaryStrip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ffffff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', paddingVertical: 10, paddingHorizontal: 10, marginBottom: 10 },
  orderSummaryBox: { flex: 1, alignItems: 'center' },
  orderSummaryDivider: { width: 1, height: 26, backgroundColor: '#e5e7eb' },
  orderSummaryLabel: { fontSize: 10.5, color: '#6b7280', marginBottom: 2 },
  orderSummaryVal: { fontSize: 13.5, fontWeight: '700', color: '#111827' },
  drillChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 4 },
  drillChipText: { fontSize: 12, fontWeight: '600', color: '#1d4ed8' },
  orderSearchBarRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  orderSearchInputBox: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, height: 40, gap: 6 },
  orderSearchInput: { flex: 1, fontSize: 13, color: '#111827', paddingVertical: 0 },
  orderSortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, height: 40 },
  orderSortBtnText: { fontSize: 12, fontWeight: '600', color: '#374151' },
  orderLoadingBox: { paddingVertical: 36, alignItems: 'center', justifyContent: 'center', gap: 8 },
  orderLoadingText: { fontSize: 13, color: '#6b7280' },
  bundlingMatchBanner: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 4 },
  bundlingMatchBannerText: { flex: 1, fontSize: 11, color: '#6d28d9', fontWeight: '600' },
  offlineCard: { backgroundColor: '#ffffff', borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb', overflow: 'hidden' },
  offlineCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  offlineBadge: { backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  offlineBadgeText: { fontSize: 10, fontWeight: '700', color: '#374151' },
  offlineStatusText: { fontSize: 12, fontWeight: '700', color: '#059669' },
  offlineCardBody: { padding: 12 },
  offlineMetaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 5 },
  offlineIdText: { fontSize: 13, fontWeight: '600', color: '#1f2937' },
  offlineInfoText: { fontSize: 13, color: '#4b5563' },
  offlineItemsBox: { backgroundColor: '#f9fafb', padding: 8, borderRadius: 6, marginTop: 4, marginBottom: 8 },
  offlineItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 },
  offlineItemName: { flex: 1, fontSize: 12, color: '#374151', marginRight: 8 },
  offlineItemPrice: { fontSize: 12, fontWeight: '700', color: '#111827' },
  offlineMoreItems: { fontSize: 11, color: '#6b7280', fontStyle: 'italic', marginTop: 2 },
  offlineFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  offlineDetailHint: { fontSize: 11.5, color: '#2563eb', fontWeight: '600' },
  offlineTotalText: { fontSize: 14, fontWeight: '700', color: '#111827' },
  paginationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, marginTop: 2 },
  pageBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  pageBtnDisabled: { opacity: 0.5 },
  pageBtnText: { fontSize: 12.5, fontWeight: '600', color: '#1f2937' },
  pageInfoText: { fontSize: 12.5, fontWeight: '600', color: '#4b5563' },
  offlineModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  offlineModalSheet: { backgroundColor: '#ffffff', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: 24 },
  offlineModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  offlineModalTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  offlineModalSubtitle: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  offlineModalItemRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  offlineModalItemName: { fontSize: 13, fontWeight: '600', color: '#1f2937' },
  offlineModalItemMeta: { fontSize: 11.5, color: '#6b7280', marginTop: 2 },
  offlineModalItemSub: { fontSize: 13, fontWeight: '700', color: '#111827' },
  offlineModalFooter: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  offlineModalSumRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  offlineModalSumLabel: { fontSize: 13, color: '#4b5563' },
  offlineModalSumVal: { fontSize: 13.5, fontWeight: '700', color: '#111827' },
  openNotaBtn: { marginTop: 10, backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  openNotaBtnText: { color: '#ffffff', fontSize: 13.5, fontWeight: '700' },
  loaderOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.7)', zIndex: 10, alignItems: 'center', justifyContent: 'center' },
  webview: { flex: 1, opacity: 0.99, overflow: 'hidden' }
});
