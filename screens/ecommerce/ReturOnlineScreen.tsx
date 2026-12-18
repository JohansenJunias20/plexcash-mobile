import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Modal,
  Alert,
  Platform,
  Linking,
  Switch,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, DrawerActions } from '@react-navigation/native';
import ApiService from '../../services/api';
import { konfirmasiResepRetur } from '../../services/ecommerce/returResepWarning';
import { LABEL_RETUR_DITUTUP, isReturDitutup, konfirmasiReturDitutup } from '../../services/ecommerce/returDitutup';
import CatatanReturModal from '../../components/CatatanReturModal';
import { kirimPembatalanDenganCatatan, useMintaCatatanRetur } from '../../services/ecommerce/returCatatan';
import moment from 'moment';
import DateTimePicker from '../../components/AppDateTimePicker';
import BaganAkunSearchModal from './components/BaganAkunSearchModal';
import ShopeeAksiRetur from './components/ShopeeAksiRetur';
import RNPrint from 'react-native-print';
import * as ImagePicker from 'expo-image-picker';
import { Video, ResizeMode } from 'expo-av';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { CatatanTeks, MediaInfo, MediaJenis, MediaStatusBaris, lampiranJenis, tangkapLaluUnggah } from '../scanin/unboxingMedia';

// Platform UI Styling Utilities
const PLATFORM_BRANDS: { [key: string]: { color: string; label: string; icon: string } } = {
  SHOPEE: { color: '#EE4D2D', label: 'Shopee', icon: 'logo-windows' },
  TOKOPEDIA: { color: '#42B549', label: 'Tokopedia', icon: 'logo-android' },
  LAZADA: { color: '#0F146D', label: 'Lazada', icon: 'logo-apple' },
  TIKTOK: { color: '#000000', label: 'TikTok', icon: 'logo-tiktok' },
  BLIBLI: { color: '#0095DA', label: 'Blibli', icon: 'storefront-outline' },
};

const getPlatformBrand = (platform: string) => {
  const plat = (platform || '').toUpperCase();
  return PLATFORM_BRANDS[plat] || { color: '#6366f1', label: platform || 'Other', icon: 'storefront-outline' };
};

// Formatting helpers
const formatRupiah = (value: number) => {
  if (value === undefined || value === null || isNaN(Number(value))) return 'Rp 0';
  return 'Rp ' + Math.round(Number(value)).toLocaleString('id-ID');
};

// Sama persis dengan formatReason di website (ReturOnline.tsx)
const formatReason = (reason: any) => {
  const raw = typeof reason === 'object' && reason !== null ? (reason.value ?? reason) : reason;
  if (!raw || typeof raw !== 'string') return '-';
  const str = raw.trim().toUpperCase();
  if (str === 'UNKNOWN') return 'Retur Pembeli';

  const dict: Record<string, string> = {
    WRONG_ITEM: 'Barang Salah/Tidak Sesuai',
    'WRONG ITEM': 'Barang Salah/Tidak Sesuai',
    DAMAGED_ITEM: 'Barang Rusak',
    'DAMAGED ITEM': 'Barang Rusak',
    DAMAGED: 'Barang Rusak',
    PRODUCT_DAMAGED: 'Barang Rusak/Cacat',
    'PRODUCT DAMAGED': 'Barang Rusak/Cacat',
    NOT_AS_DESCRIBED: 'Tidak Sesuai Deskripsi',
    'NOT AS DESCRIBED': 'Tidak Sesuai Deskripsi',
    CHANGE_MIND: 'Berubah Pikiran',
    'CHANGE MIND': 'Berubah Pikiran',
    CHANGE_OF_MIND: 'Berubah Pikiran',
    'CHANGE OF MIND': 'Berubah Pikiran',
    SUSPICIOUS_PARCEL: 'Paket Mencurigakan',
    'SUSPICIOUS PARCEL': 'Paket Mencurigakan',
    NOT_RECEIVED: 'Barang Tidak Diterima',
    'NOT RECEIVED': 'Barang Tidak Diterima',
    'NOT ARRIVE': 'Barang Tidak Diterima',
    NOT_ARRIVE: 'Barang Tidak Diterima',
    NON_RECEIPT: 'Barang Tidak Diterima',
    'NON RECEIPT': 'Barang Tidak Diterima',
    NOT_RECEIPT: 'Barang Tidak Diterima',
    'NOT RECEIPT': 'Barang Tidak Diterima',
    MISSING_ITEM: 'Barang Kurang/Hilang',
    'MISSING ITEM': 'Barang Kurang/Hilang',
    MISSING: 'Barang Kurang/Hilang',
  };

  return dict[str] || raw;
};

// Sama persis dengan formatSolution di website
const formatSolution = (solution: any) => {
  let raw = typeof solution === 'object' && solution !== null ? (solution.value ?? solution) : solution;
  if (raw === null || raw === undefined || raw === '') return '-';
  if (typeof raw === 'number') {
    if (raw === 1) return 'Pengembalian Dana (Tanpa Retur)';
    if (raw === 0) return 'Pengembalian Barang & Dana';
    raw = String(raw);
  }
  if (typeof raw !== 'string') return '-';
  const str = raw.trim().toUpperCase();

  if (str === '1' || str.includes('NO_RETURN') || str.includes('WITHOUT_RETURN') || str.includes('REFUND_ONLY')) {
    return 'Pengembalian Dana (Tanpa Retur)';
  }
  if (
    str === '0' ||
    str.includes('WITH_RETURN') ||
    str.includes('RETURN_AND_REFUND') ||
    str.includes('RETURN_REFUND') ||
    (str.includes('RETURN') && str.includes('REFUND'))
  ) {
    return 'Pengembalian Barang & Dana';
  }
  if (str.includes('REPLACE') || str.includes('EXCHANGE') || str.includes('TUKAR')) {
    return 'Tukar Barang';
  }
  if (str.includes('REFUND')) {
    return 'Pengembalian Dana';
  }
  if (str.includes('CANCEL')) {
    return 'Pembatalan Pesanan';
  }
  return raw;
};

const formatWibDate = (val: any, formatStr = 'DD MMM YYYY HH:mm') => {
  if (!val) return '-';
  let m: moment.Moment;
  if (typeof val === 'number') {
    m = val < 10000000000 ? moment.unix(val) : moment(val);
  } else {
    m = moment(val);
  }
  if (!m.isValid()) return '-';
  return m.utcOffset(7).format(formatStr);
};

const formatStatus = (val: any) => {
  if (val === null || val === undefined || val === '') return 'Pending';
  const s = String(val).toUpperCase();
  if (s === 'APPROVED' || s === '1') return 'Disetujui';
  if (s === 'REJECTED' || s === '-1') return 'Ditolak';
  if (s === 'PENDING' || s === '0') return 'Pending';
  return String(val);
};

type ShopeeLiveSeverity = 'info' | 'warning' | 'success' | 'error' | 'default';

// Sama persis dengan formatShopeeLiveStatusLabel di website
const formatShopeeLiveStatusLabel = (statusRaw?: string, row?: any): { label: string; severity: ShopeeLiveSeverity } => {
  // Kasus ditutup menang atas status paket ("Sampai di Seller" tidak berarti refund jalan)
  if (isReturDitutup(row)) return { label: LABEL_RETUR_DITUTUP, severity: 'warning' };
  if (!statusRaw) return { label: '-', severity: 'default' };
  const st = String(statusRaw || '').toUpperCase();

  // Status order biasa tidak boleh bocor ke live status retur
  if (st === 'DIRETUR' || st === 'TELAH DIRETUR' || st === 'PROSES' || st === 'SIAP KIRIM' || st === 'DALAM PENGIRIMAN') {
    return { label: '-', severity: 'default' };
  }
  if (
    st.includes('DELIVERED_TO_SELLER') ||
    st.includes('DELIVERY_DONE') ||
    st.includes('SELLER_RECEIVED') ||
    st.includes('BUYER_RETURN_DELIVERED') ||
    st === 'RETURNED' ||
    st.includes('LOGISTICS_RETURNED')
  ) {
    return { label: '📦 Sampai di Seller', severity: 'success' };
  }
  if (
    st.includes('RETURN_PENDING') ||
    st.includes('RETURN_INITIATED') ||
    st.includes('RETURN_STARTED') ||
    st.includes('SHIPPED_BACK') ||
    st.includes('PICKED_UP') ||
    st.includes('IN_TRANSIT')
  ) {
    return { label: '🚚 Dalam Perjalanan Retur', severity: 'info' };
  }
  if (st.includes('REQUEST_CREATED') || st.includes('READY_FOR_PICKUP') || st.includes('TO_SHIP')) {
    return { label: '⏳ Menunggu Kirim Balik', severity: 'warning' };
  }
  if (st === 'PENGIRIMAN GAGAL' || st === 'PENGIRIMAN_GAGAL' || st === 'CANCELLED' || st === 'DIBATALKAN') {
    return { label: '❌ Gagal Kirim', severity: 'warning' };
  }
  if (st === 'ACCEPTED' || st === 'REQUESTED' || st === 'PROCESSING') {
    return { label: '⏳ Pengajuan Retur Shopee', severity: 'info' };
  }
  if (st === 'CLOSED' || st === 'COMPLETED' || st === 'SELESAI') {
    return { label: '✅ Kasus Selesai', severity: 'success' };
  }
  return { label: '-', severity: 'default' };
};

const SHOPEE_BADGE_COLORS: Record<ShopeeLiveSeverity, { bg: string; fg: string }> = {
  success: { bg: '#DEF7EC', fg: '#03543F' },
  warning: { bg: '#FEF08A', fg: '#713F12' },
  info: { bg: '#E0F2FE', fg: '#0369A1' },
  error: { bg: '#FEE2E2', fg: '#991B1B' },
  default: { bg: '#F3F4F6', fg: '#374151' },
};

const getKurirRetur = (row: any): string =>
  row?.ekspedisi ||
  row?.shipping_carrier ||
  row?.courier ||
  row?.courier_name ||
  row?.logistics_channel_name ||
  row?.kurir ||
  row?.nama_kurir ||
  '-';

const labelProcessedBy = (raw: any): string => {
  if (!raw) return '-';
  const v = String(raw).toUpperCase();
  if (v === 'BUYER') return 'PEMBELI';
  if (v === 'SELLER') return 'PENJUAL';
  if (v === 'SYSTEM') return 'SISTEM';
  if (v === 'ADMIN') return 'ADMIN';
  return String(raw);
};

// Status approve baris retur (sama dengan ReturOnlineStatusHelper di website)
const getRowStatus = (dt: any): 'pending' | 'approved' | 'rejected' => {
  if (!dt || typeof dt !== 'object') return 'pending';
  const ap = dt.approved;
  if (ap === 1 || ap === true || ap === '1' || String(ap).toLowerCase() === 'approved') return 'approved';
  if (ap === -1 || ap === '-1' || String(ap).toLowerCase() === 'rejected') return 'rejected';
  if (ap === 0 || ap === '0') return 'pending';

  const statusStr = (dt.status ?? '').toString().trim().toLowerCase();
  if (statusStr === 'approved' || statusStr === 'disetujui') return 'approved';
  if (statusStr === 'rejected' || statusStr === 'ditolak') return 'rejected';
  if (statusStr === 'pending') return 'pending';

  const dbId = Number(dt.id_database);
  if (!Number.isNaN(dbId) && dbId !== 0) {
    return dbId > 0 ? 'approved' : 'rejected';
  }
  return 'pending';
};

const getRowQty = (row: any): number => {
  const items = row?.items;
  if (Array.isArray(items) && items.length > 0) {
    return items.reduce((sum: number, it: any) => sum + (Number(it.qty) || 1), 0);
  }
  return Number(row?.total_barang) || Number(row?.quantity) || 1;
};

const getRowTotalRetur = (row: any): number => {
  if (Array.isArray(row?.items) && row.items.length > 0) {
    return row.items.reduce((a: number, b: any) => a + Number(b.qty || 1) * Number(b.price || 0), 0);
  }
  return Number(row?.total) || 0;
};

const getRowNames = (row: any): string => {
  const items = row?.items;
  if (Array.isArray(items) && items.length > 0) {
    const names = Array.from(new Set(items.map((it: any) => it.nama || it.name || it.product_name).filter(Boolean)));
    if (names.length > 0) return names.join(', ');
  }
  return row?.nama_barang || '-';
};

const getRowSkus = (row: any): string => {
  const items = row?.items;
  if (Array.isArray(items) && items.length > 0) {
    const skus = Array.from(new Set(items.map((it: any) => it.sku || it.item_sku).filter(Boolean)));
    if (skus.length > 0) return skus.join(', ');
  }
  return row?.sku || '-';
};

const getRowNoReturn = (row: any): string => {
  const ret = row?.id_retur || row?.id_reverse || row?.no_return || row?.return_sn;
  const inv = row?.invoice || row?.id_online;
  if (!ret || ret === inv) return '-';
  return String(ret);
};

const toBool = (val: any) => {
  if (val === undefined || val === null) return false;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return s !== '0' && s !== 'false' && s !== '' && s !== 'null';
  }
  return !!val;
};

const isValidTimestamp = (val: any) => {
  if (val === undefined || val === null || val === '') return false;
  const s = String(val).trim();
  return s !== '0000-00-00 00:00:00' && s !== 'null' && s !== 'undefined' && s !== 'Invalid date';
};

const rowKey = (row: any): string => String(row?.id ?? row?.id_reverse ?? row?.id_online ?? '');

const FILTER_MARKETPLACES = [
  { value: 'SHOPEE', label: 'Shopee' },
  { value: 'TOKOPEDIA', label: 'Tokopedia' },
  { value: 'LAZADA', label: 'Lazada' },
  { value: 'TIKTOK', label: 'TikTok Shop' },
  { value: 'BLIBLI', label: 'Blibli' },
];

const FILTER_SHOPEE_STATUS = [
  { value: 'DELIVERED_TO_SELLER', label: '📦 Sampai di Seller', match: 'Sampai di Seller' },
  { value: 'RETURN_PENDING', label: '🚚 Dalam Perjalanan Retur', match: 'Perjalanan Retur' },
  { value: 'PENGIRIMAN_GAGAL', label: '❌ Gagal Kirim', match: 'Gagal Kirim' },
  { value: 'ACCEPTED', label: '⏳ Pengajuan Retur', match: 'Pengajuan Retur' },
  { value: 'CLOSED', label: '✅ Kasus Selesai', match: 'Kasus Selesai' },
  { value: 'DITUTUP', label: LABEL_RETUR_DITUTUP, match: 'Retur Ditutup' },
];

const FILTER_SOLUSI = [
  { value: 'RETURN_AND_REFUND', label: '🔄 Pengembalian Barang & Dana', match: 'Pengembalian Barang & Dana' },
  { value: 'REFUND_NO_RETURN', label: '💰 Pengembalian Dana (Tanpa Retur)', match: 'Tanpa Retur' },
  { value: 'REPLACEMENT', label: '📦 Tukar Barang', match: 'Tukar Barang' },
];

type TriFilter = 'ALL' | 'YES' | 'NO';

// Kolom Notes: input teks yang tersimpan saat selesai mengetik (sama dengan website: simpan saat blur)
function NotesField({
  row,
  onSave,
  onShowHistory,
}: {
  row: any;
  onSave: (row: any, notes: string) => void;
  onShowHistory: (row: any) => void;
}) {
  const [text, setText] = useState<string>(row.notes || '');
  useEffect(() => {
    setText(row.notes || '');
  }, [row.notes]);
  const hasHistory = Array.isArray(row.notes_history) && row.notes_history.length > 0;

  return (
    <View style={styles.notesRow}>
      <TextInput
        style={styles.notesInput}
        placeholder="Notes..."
        placeholderTextColor="#9ca3af"
        value={text}
        onChangeText={setText}
        onEndEditing={() => {
          if (text !== (row.notes || '')) onSave(row, text);
        }}
        returnKeyType="done"
      />
      {hasHistory && (
        <TouchableOpacity onPress={() => onShowHistory(row)} style={styles.notesHistoryBtn}>
          <Ionicons name="time-outline" size={18} color="#6B7280" />
        </TouchableOpacity>
      )}
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.filterSectionTitle}>{title}</Text>
      <View style={styles.chipWrap}>{children}</View>
    </View>
  );
}

export default function ReturOnlineScreen() {
  const navigation = useNavigation();
  const mintaCatatanRetur = useMintaCatatanRetur();
  // Alasan pembatalan persetujuan retur (tiket 20261214-002), dialog terpisah dari catatan retur status tidak wajar
  const mintaAlasanBatal = useMintaCatatanRetur();
  // Parameter opsional dari Dashboard: buka layar ini langsung terfilter ke satu pesanan (route.params.search)
  const route = useRoute<any>();
  const routeSearch: string | undefined = route.params?.search;
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const detailGuard = useRequestGuard();

  // Tab & state filters
  const [Tipe, setTipe] = useState<'komplain' | 'lainnya'>('komplain');
  const [Reason, setReason] = useState<'pengiriman_gagal' | 'dibatalkan'>('pengiriman_gagal');

  // E-Commerce Shop Filters
  const [CurrentEcommerce, setCurrentEcommerce] = useState<{ id: number; name: string; platform: string }>({
    id: 0,
    name: 'Semua',
    platform: '',
  });
  const [ecommerceList, setEcommerceList] = useState<any[]>([]);

  // Date Filters
  const [dateStart, setDateStart] = useState<moment.Moment>(moment().subtract(1, 'week').startOf('day'));
  const [dateEnd, setDateEnd] = useState<moment.Moment>(moment().endOf('day'));
  const [showDatePickerStart, setShowDatePickerStart] = useState(false);
  const [showDatePickerEnd, setShowDatePickerEnd] = useState(false);

  // Filter detail (sama dengan "FILTER DETIL" di website)
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [filterMarketplace, setFilterMarketplace] = useState<string>('ALL');
  const [filterEkspedisi, setFilterEkspedisi] = useState<string[]>([]);
  const [filterPrint, setFilterPrint] = useState<TriFilter>('ALL');
  const [filterScanout, setFilterScanout] = useState<TriFilter>('ALL');
  const [filterScanin, setFilterScanin] = useState<TriFilter>('ALL');
  const [filterPack, setFilterPack] = useState<TriFilter>('ALL');
  const [filterShopeeStatus, setFilterShopeeStatus] = useState<string>('ALL');
  const [filterSolusi, setFilterSolusi] = useState<string>('ALL');
  // Status sinkron retur ke DealPOS; BELUM = belum terkirim + gagal (sama dengan web)
  const [filterDealpos, setFilterDealpos] = useState<'ALL' | 'BELUM' | 'PENDING' | 'FAILED' | 'SYNCED' | 'NA'>('ALL');
  const [showFilterModal, setShowFilterModal] = useState(false);

  // Settings & Modes
  const [PengirimanGagalMethod, setPengirimanGagalMethod] = useState<'OTOMATIS' | 'MANUAL' | null>(null);
  const [dbLink, setDbLink] = useState(false);
  const [currentUserEmail, setCurrentUserEmail] = useState('');

  // Data List states
  const [data, setData] = useState<any[]>([]);
  const [data2, setData2] = useState<any[]>([]);
  const [fetching, setFetching] = useState(false);
  const [currentPollId, setCurrentPollId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState('Menghubungkan ke API...');

  // Bagan Akun (COA) for PlexSeller Approval
  const [baganAkunPembayaran, setBaganAkunPembayaran] = useState({ kodeBA: -1, keterangan: '' });
  const [showBaganAkunModal, setShowBaganAkunModal] = useState(false);

  // Column visibility selector states
  const [colVisibility, setColVisibility] = useState({
    print: true,
    scanout: true,
    scanin: true,
    pack: true,
  });
  const [showColVisibilityModal, setShowColVisibilityModal] = useState(false);

  // Search (ID Order / Nomor Resi / Invoice / Toko) — dipakai untuk kedua tab, juga dikirim ke server saat CARI
  const [searchText, setSearchText] = useState(routeSearch || '');

  // Bulk actions selection
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());

  // Detail Modal states
  const [showDetailModal, setShowDetailModal] = useState(false);
  // Pratinjau bukti foto/video komplain pembeli (dari marketplace)
  const [previewBukti, setPreviewBukti] = useState<{ url: string; tipe: 'foto' | 'video' } | null>(null);
  const [selectedRowForDetail, setSelectedRowForDetail] = useState<any>(null);
  const [detailItems, setDetailItems] = useState<any[]>([]);
  const [detailToko, setDetailToko] = useState('');
  const [detailPlatform, setDetailPlatform] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);

  // Processing indicators
  const [processingBulk, setProcessingBulk] = useState(false);
  const [processingRowId, setProcessingRowId] = useState<string | null>(null);

  // Modal hasil persetujuan massal (rincian pesanan yang gagal + alasannya)
  const [approveResult, setApproveResult] = useState<{
    open: boolean;
    successCount: number;
    items: { id: string; invoice: string; platform: string; reason: string; hint: string }[];
  }>({ open: false, successCount: 0, items: [] });

  // Daftar Barang (selected)
  const [daftarBarangOpen, setDaftarBarangOpen] = useState(false);
  const [daftarBarangGrouped, setDaftarBarangGrouped] = useState<any[]>([]);

  // Riwayat notes
  const [notesHistoryRow, setNotesHistoryRow] = useState<any>(null);

  // Pelunasan & riwayat penarikan
  const [pelunasanSummaryMap, setPelunasanSummaryMap] = useState<{
    [key: string]: { no_order: string; total_bayar: number; total_omset: number; percentage: number; count: number };
  }>({});
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyModalOrder, setHistoryModalOrder] = useState('');
  const [historyModalLoading, setHistoryModalLoading] = useState(false);
  const [historyModalData, setHistoryModalData] = useState<any>(null);
  const historyRequestRef = useRef(0);

  // Video Unboxing States
  const [gdriveConnected, setGdriveConnected] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [videoUploaderStatus, setVideoUploaderStatus] = useState('');
  // Bukti dari Scan In (video unboxing + foto resi) = lampiran pesanan di Google Drive
  const [lampiranScanIn, setLampiranScanIn] = useState<any[]>([]);
  const [lampiranScanInLoading, setLampiranScanInLoading] = useState(false);
  const [fotoResiInfo, setFotoResiInfo] = useState<MediaInfo | null>(null);
  const lampiranGuard = useRequestGuard();

  // INITIAL MOUNT EFFECTS
  useEffect(() => {
    let cancelled = false;
    const initSetup = async () => {
      try {
        setFetching(true);
        // Check GDrive connection
        const gdriveRes = await ApiService.get('/google-drive/status').catch(() => null);
        if (cancelled) return;
        setGdriveConnected(!!(gdriveRes?.status && gdriveRes?.connected));

        // Fetch Ecommerce Shop List
        const shopRes = await ApiService.get('/get/ecommerce');
        if (cancelled) return;
        if (shopRes?.status) {
          const approved = (shopRes.data || []).filter((shop: any) => shop.status === 'APPROVED');
          setEcommerceList(approved);
        }

        // Email user yang login (untuk label "diproses oleh" setelah approve/tolak)
        ApiService.get('/get/email')
          .then((emailRes) => {
            if (!cancelled && emailRes?.status && emailRes?.data) setCurrentUserEmail(String(emailRes.data));
          })
          .catch(() => {});

        // Fetch Payout Settings
        const settingsRes = await ApiService.get('/get/settings');
        if (cancelled) return;
        if (settingsRes?.status) {
          const list = settingsRes.data || [];
          const pgMode = list.find((s: any) => s.setting === 'pengirimangagal_mode');
          setPengirimanGagalMethod(pgMode?.value || 'OTOMATIS');
          const dbLinkSetting = list.find((s: any) => s.setting === 'db_link');
          setDbLink(!!(dbLinkSetting?.value && dbLinkSetting.value !== '0'));
        } else {
          setPengirimanGagalMethod('OTOMATIS');
        }
      } catch (error) {
        console.error('[ReturOnline] Setup error:', error);
        if (!cancelled) setPengirimanGagalMethod('OTOMATIS');
      } finally {
        if (!cancelled) setFetching(false);
      }
    };

    initSetup();
    return () => {
      cancelled = true;
    };
  }, []);

  // FETCH RETURNS DATA
  // Komplain: /get/returonline?online=1 (+id_ecommerce, +search). Lainnya: /get/pengirimangagal atau /get/dibatalkan
  // (endpoint yang sama dengan website). Semua hasil dijaga useRequestGuard agar respons lama tidak menimpa pilihan baru.
  const fetchReturnsData = async (overrideSearch?: string) => {
    if (PengirimanGagalMethod === null) return;
    const requestId = begin();
    const search = (overrideSearch !== undefined ? overrideSearch : searchText).trim();
    try {
      setFetching(true);
      setData([]);
      setData2([]);
      setSelectedRowIds(new Set());

      const startStr = dateStart.clone().startOf('day').format('YYYY-MM-DD HH:mm:ss');
      const endStr = dateEnd.clone().endOf('day').format('YYYY-MM-DD HH:mm:ss');

      if (Tipe === 'komplain') {
        setCurrentPollId(null);
        let url = `/get/returonline?online=1&start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}`;
        if (CurrentEcommerce.id > 0) url += `&id_ecommerce=${CurrentEcommerce.id}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        const res = await ApiService.get(url);
        if (!isCurrent(requestId)) return;
        if (res?.status && Array.isArray(res.data)) {
          const mapped = res.data.map((rd: any) => ({
            ...rd,
            check: false,
            id: rd.id_reverse,
            error_reason: '',
          }));
          setData(mapped);
        } else {
          Alert.alert('Error', (typeof res?.reason === 'string' && res.reason) || 'Gagal memuat data komplain');
        }
      } else {
        const pollId = 'retur_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
        setCurrentPollId(pollId);
        const endpoint = Reason === 'pengiriman_gagal' ? '/get/pengirimangagal' : '/get/dibatalkan';
        let url = `${endpoint}?start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}&progress_id=${pollId}`;
        if (search) url += `&search=${encodeURIComponent(search)}`;
        const res = await ApiService.get(url);
        if (!isCurrent(requestId)) return;
        if (res?.status && Array.isArray(res.data)) {
          setData2(
            res.data.map((rd: any) => {
              const st = getRowStatus(rd);
              return {
                ...rd,
                check: false,
                reason: Reason,
                status: st,
                approved: st === 'approved' ? 1 : st === 'rejected' ? -1 : 0,
              };
            })
          );
        } else {
          setData2([]);
          Alert.alert('Error', (typeof res?.reason === 'string' && res.reason) || 'Gagal memuat data lainnya');
        }
      }
    } catch (error) {
      if (!isCurrent(requestId)) return;
      console.error('[ReturOnline] Fetch data error:', error);
      Alert.alert('Error', 'Terjadi kesalahan jaringan saat memuat data');
    } finally {
      if (isCurrent(requestId)) {
        setFetching(false);
        setCurrentPollId(null);
      }
    }
  };

  // Pindah tab/alasan/toko: kosongkan data lama dulu lalu ambil ulang (toko hanya memicu ambil ulang di Komplain,
  // karena server Pengiriman Gagal/Dibatalkan mengembalikan semua toko dan difilter di aplikasi).
  const fetchShopKey = Tipe === 'komplain' ? CurrentEcommerce.id : 0;
  useEffect(() => {
    invalidate();
    setData([]);
    setData2([]);
    fetchReturnsData();
  }, [Tipe, Reason, PengirimanGagalMethod, fetchShopKey]);

  // Layar sudah terbuka lalu dibuka lagi dari Dashboard dengan pesanan lain: terapkan pencarian barunya
  useEffect(() => {
    if (routeSearch) {
      setSearchText(routeSearch);
      fetchReturnsData(routeSearch);
    }
  }, [routeSearch, route.params?.ts]);

  // Progress sinkronisasi toko (Pengiriman Gagal / Dibatalkan)
  useEffect(() => {
    if (!fetching) {
      setProgress(100);
      setProgressText('Selesai!');
      return;
    }
    setProgress(0);
    setProgressText('Menghubungkan ke API...');
    let subscribed = true;
    let interval: any;
    if (currentPollId) {
      interval = setInterval(() => {
        ApiService.get(`/api/progress/${currentPollId}`)
          .then((res) => {
            if (!subscribed || !res?.status || !res.data) return;
            const keys = Object.keys(res.data);
            if (keys.length === 0) return;
            let total = 0;
            let done = 0;
            const messages: string[] = [];
            keys.forEach((key) => {
              const sp = res.data[key];
              total += sp.current || 0;
              if (sp.is_done) done++;
              if (sp.message) messages.push(sp.message);
            });
            setProgress(Math.min(Math.round(total / keys.length), 99));
            const unique = Array.from(new Set(messages)).filter(Boolean);
            setProgressText(unique.length > 0 ? unique.join(' | ') : `Sinkronisasi toko... (${done}/${keys.length})`);
          })
          .catch(() => {});
      }, 800);
    } else {
      interval = setInterval(() => {
        setProgress((prev) => Math.min(prev + 15, 95));
        setProgressText('Mengambil data dari database lokal...');
      }, 200);
    }
    return () => {
      subscribed = false;
      clearInterval(interval);
    };
  }, [fetching, currentPollId]);

  // Ringkasan pelunasan per pesanan
  useEffect(() => {
    const list = Tipe === 'komplain' ? data : data2;
    if (!list || list.length === 0) return;
    const ids = Array.from(
      new Set(list.map((o: any) => o.id_online || o.invoice || o.no_order || o.nomor_resi).filter(Boolean))
    );
    if (ids.length === 0) return;
    let cancelled = false;
    ApiService.post('/api/returonline/pelunasan_summary', { id_onlines: ids })
      .then((res) => {
        if (cancelled) return;
        if (res?.status && res.data) setPelunasanSummaryMap((prev) => ({ ...prev, ...res.data }));
      })
      .catch((err) => console.error('[ReturOnline] pelunasan_summary failed:', err));
    return () => {
      cancelled = true;
    };
  }, [data, data2, Tipe]);

  const openHistoryModal = (noOrder: string) => {
    const reqId = ++historyRequestRef.current;
    setHistoryModalOrder(noOrder);
    setHistoryModalOpen(true);
    setHistoryModalLoading(true);
    setHistoryModalData(null);
    ApiService.get(`/api/returonline/pelunasan_history/${encodeURIComponent(noOrder)}`)
      .then((res) => {
        if (historyRequestRef.current !== reqId) return;
        if (res?.status && res.data) setHistoryModalData(res.data);
        setHistoryModalLoading(false);
      })
      .catch((err) => {
        if (historyRequestRef.current !== reqId) return;
        console.error('[ReturOnline] pelunasan_history failed:', err);
        setHistoryModalLoading(false);
      });
  };

  // DATE PICKERS CHANGE HANDLERS
  const onDateStartChange = (event: any, selectedDate?: Date) => {
    setShowDatePickerStart(false);
    if (selectedDate) {
      const start = moment(selectedDate).startOf('day');
      setDateStart(start);
      if (dateEnd.isBefore(start)) {
        setDateEnd(start.clone().endOf('day'));
      }
    }
  };

  const onDateEndChange = (event: any, selectedDate?: Date) => {
    setShowDatePickerEnd(false);
    if (selectedDate) {
      const end = moment(selectedDate).endOf('day');
      if (end.isBefore(dateStart)) {
        Alert.alert('Error', 'Tanggal akhir tidak boleh mendahului tanggal awal');
        return;
      }
      setDateEnd(end);
    }
  };

  // CHECKBOX SELECTION LOGIC
  const toggleSelectRow = (id: string) => {
    setSelectedRowIds((prev) => {
      const updated = new Set(prev);
      if (updated.has(id)) {
        updated.delete(id);
      } else {
        updated.add(id);
      }
      return updated;
    });
  };

  const toggleSelectAll = (filteredRows: any[]) => {
    if (filteredRows.length > 0 && selectedRowIds.size === filteredRows.length) {
      setSelectedRowIds(new Set());
    } else {
      setSelectedRowIds(new Set(filteredRows.map((r) => rowKey(r))));
    }
  };

  // REDIRECT TO SALES DETAILS PAGE
  const openSalesDetails = (salesId: number) => {
    if (!salesId || salesId <= 0) return;

    if (Platform.OS === 'web') {
      const url = `https://app.plexseller.com/penjualan/search/rincian/${salesId}`;
      window.open(url, '_blank');
    } else {
      (navigation as any).navigate('PenjualanSearch', {
        screen: 'PenjualanRincian',
        params: { id: salesId },
      });
    }
  };

  // ---------- Pembaruan baris lokal (tanpa ambil ulang, seperti website) ----------
  const patchRows = (which: 'komplain' | 'lainnya', ids: Set<string>, patchFn: (dt: any) => any) => {
    const setter = which === 'komplain' ? setData : setData2;
    setter((prev) => prev.map((dt) => (ids.has(rowKey(dt)) ? { ...dt, ...patchFn(dt) } : dt)));
  };

  const approvedPatch = (dt: any) => ({
    approved: 1,
    status: 'approved',
    id_database: Math.abs(Number(dt.id_database)) || 1,
    approve_by: currentUserEmail || 'ADMIN',
    cancel_by: getRowStatus(dt) === 'rejected' ? null : dt.cancel_by,
    approve_time: moment().format('YYYY-MM-DD HH:mm:ss'),
    error_reason: '',
  });

  const rejectedPatch = (dt: any) => ({
    approved: -1,
    status: 'rejected',
    id_database: -(Math.abs(Number(dt.id_database)) || 1),
    cancel_by: currentUserEmail || 'PENJUAL',
    approve_by: currentUserEmail || 'PENJUAL',
    approve_time: moment().format('YYYY-MM-DD HH:mm:ss'),
  });

  const pendingPatch = () => ({
    approved: 0,
    id_database: 0,
    status: 'pending',
    cancel_by: '',
    approve_by: '',
    error_reason: '',
  });

  const reasonToText = (reason: any): string =>
    typeof reason === 'string' ? reason : reason?.message || JSON.stringify(reason);

  // Kembalikan komplain yang sudah ditolak ke Pending (sama dengan website: tombol di tab Ditolak).
  // Hanya status lokal PlexSeller yang dikembalikan; keputusan yang sudah dikirim ke marketplace tidak ditarik.
  const reopenKomplainRow = (row: any) => {
    const key = rowKey(row);
    Alert.alert('Konfirmasi', 'Kembalikan retur/komplain yang sudah ditolak ini ke Pending?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Ya, Kembalikan',
        onPress: async () => {
          try {
            setProcessingRowId(key);
            const absDbId = Math.abs(Number(row.id_database));
            const response = await ApiService.post('/ecommerce/returonline/reopen', {
              id: absDbId > 0 ? absDbId : undefined,
              id_online: row.id_online || undefined,
              id_retur: row.id_reverse || row.id_retur || undefined,
            });
            if (response?.status) {
              patchRows('komplain', new Set([key]), pendingPatch);
              Alert.alert('Sukses', 'Retur dikembalikan ke Pending');
            } else {
              Alert.alert('Gagal', reasonToText(response?.reason || response?.message || 'Gagal mengembalikan ke pending'));
            }
          } catch (e: any) {
            Alert.alert('Error', e?.message || 'Gagal mengembalikan ke pending');
          } finally {
            setProcessingRowId(null);
          }
        },
      },
    ]);
  };

  // Batalkan persetujuan retur yang sudah Disetujui (paritas website: tombol di baris/detail retur disetujui).
  // Backend mengurangi lagi stok yang tadi ditambahkan, menghapus jurnal/detail retur, lalu retur kembali Pending.
  // Ditolak server bila stok retur sudah terpakai penjualan lain atau retur sudah tersinkron ke DealPOS.
  const batalSetujuRow = async (row: any, which: 'komplain' | 'lainnya') => {
    const key = rowKey(row);
    const alasan = await mintaAlasanBatal.minta(String(row.id_online || row.id_reverse || key), 'Stok yang tadi ditambahkan oleh retur ini akan dikurangi lagi dan retur kembali ke Pending (jurnal retur ikut dibatalkan).');
    if (!alasan) return;
    try {
      setProcessingRowId(key);
      const absDbId = Math.abs(Number(row.id_database));
      const response = await ApiService.post('/ecommerce/returonline/batal_setuju', {
        id: absDbId > 0 ? absDbId : undefined,
        id_online: row.id_online || undefined,
        id_retur: row.id_reverse || row.id_retur || undefined,
        alasan,
      });
      if (response?.status) {
        patchRows(which, new Set([key]), pendingPatch);
        Alert.alert('Sukses', 'Persetujuan retur dibatalkan. Retur kembali ke Pending dan stok sudah dikurangi lagi.');
      } else {
        Alert.alert('Gagal', reasonToText(response?.reason || response?.message || 'Gagal membatalkan persetujuan'));
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Gagal membatalkan persetujuan');
    } finally {
      setProcessingRowId(null);
    }
  };

  // Modal rincian hasil persetujuan massal (pesanan gagal + alasannya)
  const doesFailMatchRow = (failId: any, r: any): boolean => {
    if (failId === null || failId === undefined || failId === '' || !r) return false;
    const t = String(failId).trim();
    return [r.id, r.id_reverse, r.id_retur, r.id_online, r.invoice, r.order_id, rowKey(r)]
      .some((c) => c !== null && c !== undefined && String(c).trim() === t);
  };

  const showApproveResult = (successCount: number, failList: { id: any; reason: any }[], selectedRows: any[]) => {
    const items = failList.map((f) => {
      const row = selectedRows.find((r) => doesFailMatchRow(f.id, r));
      const text = reasonToText(f.reason);
      const hint = text.toLowerCase().includes('penjualan belum dibuat')
        ? 'Pesanan ini belum tercatat sebagai Penjualan di PlexSeller (belum diproses/dikirim lewat PlexSeller). Buat penjualannya dulu, atau Tolak jika memang tidak perlu retur.'
        : '';
      return {
        id: String(row?.id_online || f.id),
        invoice: String(row?.invoice || row?.invoice_tokped || ''),
        platform: String(row?.platform || ''),
        reason: text,
        hint,
      };
    });
    setApproveResult({ open: true, successCount, items });
  };

  const ensureBaganAkun = (): boolean => {
    if (baganAkunPembayaran.kodeBA === -1) {
      Alert.alert('Peringatan', 'Bagan akun pembayaran harus diisi terlebih dahulu');
      setShowBaganAkunModal(true);
      return false;
    }
    return true;
  };

  // ---------- Komplain: setujui / tolak ----------
  const approveKomplainRows = async (rows: any[], rowId?: string) => {
    if (rows.length === 0) return;
    if (!ensureBaganAkun()) return;
    try {
      if (rowId) setProcessingRowId(rowId);
      else setProcessingBulk(true);
      if (!(await konfirmasiReturDitutup(rows))) return;
      // Peringatan: resep pada pesanan ini belum punya "Barang Tujuan Retur" (sama dengan website)
      if (!(await konfirmasiResepRetur(rows.flatMap((r) => [r.id_online, r.invoice_tokped, r.invoice]), 'menyetujui retur'))) return;
      const res = await ApiService.post('/returonline', {
        status: 'approve',
        data: rows,
        kodeBAbayar: baganAkunPembayaran.kodeBA,
        kodeBApersediaan: '51.1',
      });

      if (res?.status) {
        Alert.alert('Sukses', 'Retur online berhasil disetujui!');
        patchRows('komplain', new Set(rows.map(rowKey)), approvedPatch);
        setSelectedRowIds(new Set());
      } else {
        const failList: { id: any; reason: any }[] = Array.isArray(res?.reason) ? res.reason : [];
        if (failList.length === 0) {
          Alert.alert('Gagal', reasonToText(res?.reason || 'Terjadi kesalahan sistem'));
        } else {
          const selectedKeys = new Set(rows.map(rowKey));
          const successCount = Math.max(0, rows.length - failList.length);
          setData((prev) =>
            prev.map((item) => {
              const fail = failList.find((f) => doesFailMatchRow(f.id, item));
              if (fail) return { ...item, error_reason: reasonToText(fail.reason) };
              if (selectedKeys.has(rowKey(item))) return { ...item, ...approvedPatch(item) };
              return item;
            })
          );
          if (successCount > 0) setSelectedRowIds(new Set());
          showApproveResult(successCount, failList, rows);
        }
      }
    } catch (e) {
      Alert.alert('Error', 'Terjadi kesalahan saat menyetujui retur online');
    } finally {
      setProcessingBulk(false);
      setProcessingRowId(null);
    }
  };

  // Tolak komplain: sama dengan website — baris yang sudah punya id database -> decline, selain itu tolak ke marketplace
  const rejectOneKomplain = async (row: any): Promise<{ ok: boolean; reason?: string }> => {
    if (row.id_database && row.id_database > 0) {
      const response = await ApiService.post('/ecommerce/returonline/decline', { id: row.id_database });
      return response?.status
        ? { ok: true }
        : { ok: false, reason: reasonToText(response?.reason || response?.message || 'Gagal') };
    }
    const resObj = await ApiService.post('/returonline/ecommerce_reject', {
      id: String(row.id_reverse || row.id_retur || row.id_online || row.id),
      id_ecommerce: row.id_ecommerce,
      solution: row.solution || 'REFUND_WITH_RETURN',
      reason: 'komplain',
      order_id: String(row.id_online || row.invoice || row.order_id || ''),
    });
    return resObj?.status
      ? { ok: true }
      : { ok: false, reason: reasonToText(resObj?.reason || resObj?.message || 'Gagal') };
  };

  const rejectKomplainRows = (rows: any[], rowId?: string) => {
    if (rows.length === 0) {
      Alert.alert('Peringatan', 'Pilih minimal 1 pesanan untuk ditolak.');
      return;
    }
    const message = rowId ? 'Tolak pesanan retur/komplain ini?' : `Tolak ${rows.length} pesanan retur?`;
    Alert.alert('Konfirmasi', message, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Ya, Tolak',
        style: 'destructive',
        onPress: async () => {
          try {
            if (rowId) setProcessingRowId(rowId);
            else setProcessingBulk(true);
            const okRows: any[] = [];
            const failReasons: string[] = [];
            for (const row of rows) {
              try {
                const r = await rejectOneKomplain(row);
                if (r.ok) okRows.push(row);
                else failReasons.push(`Resi ${row.nomor_resi || row.id}: ${r.reason}`);
              } catch (err: any) {
                failReasons.push(`Resi ${row.nomor_resi || row.id}: ${err?.message || 'Gagal'}`);
              }
            }
            if (okRows.length > 0) {
              Alert.alert(
                'Selesai',
                `Berhasil menolak ${okRows.length} pesanan retur!${failReasons.length > 0 ? '\n\nGagal:\n' + failReasons.join('\n') : ''}`
              );
              patchRows('komplain', new Set(okRows.map(rowKey)), rejectedPatch);
              setSelectedRowIds(new Set());
            } else {
              Alert.alert('Gagal', 'Gagal menolak pesanan retur:\n' + failReasons.join('\n'));
            }
          } catch (e: any) {
            Alert.alert('Error', e?.message || 'Gagal memproses penolakan');
          } finally {
            setProcessingBulk(false);
            setProcessingRowId(null);
          }
        },
      },
    ]);
  };

  // ---------- Lainnya (Pengiriman Gagal / Dibatalkan): setujui / tolak ----------
  const handleBulkApproveLainnya = (filteredRows: any[]) => {
    const rows = filteredRows.filter((r) => selectedRowIds.has(rowKey(r))).filter((r) => getRowStatus(r) !== 'approved');
    if (rows.length === 0) {
      Alert.alert('Peringatan', 'Pilih minimal 1 pesanan untuk disetujui, dan belum disetujui sebelumnya');
      return;
    }
    Alert.alert('Konfirmasi', `Setujui ${rows.length} pesanan?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Ya, Setujui',
        onPress: async () => {
          try {
            setProcessingBulk(true);
            const ids = new Set(rows.map(rowKey));
            // Peringatan: resep pada pesanan ini belum punya "Barang Tujuan Retur" (sama dengan website)
            if (!(await konfirmasiResepRetur(rows.flatMap((r) => [r.id_online, r.invoice_tokped, r.invoice]), 'menyetujui retur'))) return;

            if (Reason === 'dibatalkan') {
              const filterData = rows.map((p) => ({
                id: p.id_online,
                platform: p.platform,
                id_ecommerce: p.id_ecommerce,
                invoice: p.invoice,
                from_import: false,
                barang: [],
              }));
              const endpoint = dbLink ? '/ecommerce/retur_handoko' : '/ecommerce/pembatalan';
              // Pesanan SELESAI: server menolak kecuali ada catatan >= 20 karakter -> minta catatan lalu kirim ulang.
              const res: any = dbLink
                ? await ApiService.post(endpoint, filterData)
                : await kirimPembatalanDenganCatatan((items) => ApiService.post(endpoint, items), filterData, mintaCatatanRetur.minta);
              if (res?.status) {
                Alert.alert('Sukses', 'Sukses buat retur dibatalkan!');
                patchRows('lainnya', ids, approvedPatch);
                setSelectedRowIds(new Set());
              } else {
                const failList: { id: any; reason: any }[] = Array.isArray(res?.reason) ? res.reason : [];
                if (failList.length > 0) {
                  const successCount = Array.isArray(res?.data) ? res.data.length : 0;
                  setData2((prev) =>
                    prev.map((dt) => {
                      const failed = failList.find((f) => String(f.id) === String(dt.id_online) || String(f.id) === String(dt.id));
                      if (failed) return { ...dt, error_reason: reasonToText(failed.reason) };
                      if (Array.isArray(res?.data) && res.data.some((s: any) => s.id == dt.id_online || s.id == dt.id)) {
                        return { ...dt, ...approvedPatch(dt) };
                      }
                      return dt;
                    })
                  );
                  showApproveResult(successCount, failList, rows);
                } else {
                  Alert.alert('Gagal', reasonToText(res?.reason || 'Terjadi kesalahan'));
                }
              }
            } else {
              const res = await ApiService.post('/pengirimangagal', {
                status: 'approve',
                data: rows,
                kodeBApersediaan: '51.1',
              });
              if (res?.status) {
                Alert.alert('Sukses', 'Pengiriman gagal berhasil disetujui!');
                patchRows('lainnya', ids, approvedPatch);
                setSelectedRowIds(new Set());
              } else {
                const failList: { id: any; reason: any }[] = Array.isArray(res?.reason) ? res.reason : [];
                if (failList.length > 0) {
                  setData2((prev) =>
                    prev.map((dt) => {
                      const failed = failList.find((f) => String(f.id) === String(dt.id_online) || String(f.id) === String(dt.id));
                      if (failed) return { ...dt, error_reason: reasonToText(failed.reason) };
                      if (ids.has(rowKey(dt))) return { ...dt, ...approvedPatch(dt) };
                      return dt;
                    })
                  );
                  showApproveResult(rows.length - failList.length, failList, rows);
                } else {
                  Alert.alert('Gagal', reasonToText(res?.reason || 'Terjadi kesalahan'));
                }
              }
            }
          } catch (e) {
            Alert.alert('Error', 'Terjadi kesalahan saat menyetujui pesanan');
          } finally {
            setProcessingBulk(false);
          }
        },
      },
    ]);
  };

  const handleBulkRejectLainnya = (filteredRows: any[]) => {
    const rows = filteredRows.filter((r) => selectedRowIds.has(rowKey(r)));
    if (rows.length === 0) {
      Alert.alert('Peringatan', 'Pilih minimal 1 pesanan untuk ditolak.');
      return;
    }
    const label = Reason === 'pengiriman_gagal' ? 'pengiriman gagal' : 'dibatalkan';
    // tutupDealpos: Pengiriman Gagal + DealPOS tersambung + pengguna sudah menyetujui konfirmasi Write Off.
    const jalankanTolak = async (tutupDealpos: boolean) => {
          try {
            setProcessingBulk(true);
            const okRows: any[] = [];
            const failReasons: string[] = [];
            let writeOffOk = 0;
            let writeOffTag = '';
            const writeOffMsgs: string[] = [];
            for (const row of rows) {
              try {
                const resObj = await ApiService.post('/returonline/ecommerce_reject', {
                  id: String(row.id_retur || row.id_online || row.id),
                  id_ecommerce: row.id_ecommerce,
                  solution: Reason,
                  order_id: String(row.id_online || row.invoice || ''),
                  ...(tutupDealpos ? { tutup_dealpos: true } : {}),
                });
                if (resObj?.status) okRows.push(row);
                else failReasons.push(`Order ${row.id_online}: ${reasonToText(resObj?.reason || resObj?.message || 'Gagal')}`);
                const wo = resObj?.dealpos_writeoff;
                if (wo) {
                  if (wo.status && !wo.skipped) {
                    writeOffOk++;
                    if (wo.tag) writeOffTag = wo.tag;
                  } else writeOffMsgs.push(`Order ${row.id_online}: ${wo.message}`);
                }
              } catch (err: any) {
                failReasons.push(`Order ${row.id_online}: ${err?.message || 'Gagal'}`);
              }
            }
            if (okRows.length > 0) {
              Alert.alert(
                'Selesai',
                `Berhasil menolak ${okRows.length} pesanan ${label}!${failReasons.length > 0 ? '\n\nGagal:\n' + failReasons.join('\n') : ''}` +
                  (tutupDealpos
                    ? `\n\nInvoice DealPOS ditutup (Write Off): ${writeOffOk} invoice${writeOffTag ? ` (Tag: ${writeOffTag})` : ''}.${writeOffMsgs.length > 0 ? '\nTidak ditutup:\n' + writeOffMsgs.join('\n') : ''}`
                    : '')
              );
              patchRows('lainnya', new Set(okRows.map(rowKey)), rejectedPatch);
              setSelectedRowIds(new Set());
            } else {
              Alert.alert('Gagal', 'Gagal menolak pesanan:\n' + failReasons.join('\n'));
            }
          } catch (e: any) {
            Alert.alert('Error', e?.message || 'Gagal memproses penolakan');
          } finally {
            setProcessingBulk(false);
          }
    };
    Alert.alert('Konfirmasi', `Tolak ${rows.length} pesanan ${label}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Ya, Tolak',
        style: 'destructive',
        onPress: async () => {
          if (Reason !== 'pengiriman_gagal') {
            await jalankanTolak(false);
            return;
          }
          let aktif = false;
          try {
            const info = await ApiService.get('/returonline/dealpos_writeoff_info');
            aktif = !!info?.aktif;
          } catch {
            aktif = false;
          }
          if (!aktif) {
            await jalankanTolak(false);
            return;
          }
          Alert.alert(
            'Tutup invoice DealPOS?',
            `DealPOS Anda tersambung. Menolak ${rows.length} pesanan Pengiriman Gagal ini juga akan MENUTUP SELURUH SISA INVOICE di DealPOS sebagai KERUGIAN (Write Off). ` +
              'Nilainya adalah sisa tagihan invoice, bisa BERBEDA dari kompensasi Shopee. Write Off hanya dilakukan sekali per pesanan dan bisa dibatalkan manual di DealPOS.',
            [
              { text: 'Batal', style: 'cancel' },
              { text: 'Tolak & tutup invoice', style: 'destructive', onPress: () => { jalankanTolak(true); } },
            ]
          );
        },
      },
    ]);
  };

  // ---------- Notes ----------
  const saveNotes = async (row: any, newNotes: string) => {
    try {
      const res = await ApiService.post('/api/returonline/update_notes', {
        id_retur: row.id_reverse || row.id_retur,
        id_online: row.id_online || row.invoice || row.order_id,
        id_ecommerce: row.id_ecommerce || 0,
        notes: newNotes,
      });
      if (res?.status && res.notes_history) {
        patchRows(Tipe, new Set([rowKey(row)]), () => ({ notes: newNotes, notes_history: res.notes_history }));
      } else {
        Alert.alert('Gagal', 'Notes belum tersimpan, coba lagi');
      }
    } catch (err) {
      console.error('[ReturOnline] Failed to update notes:', err);
      Alert.alert('Gagal', 'Notes belum tersimpan, periksa koneksi lalu coba lagi');
    }
  };

  // ---------- Sinkron retur ke DealPOS (klik status Gagal / Belum terkirim) ----------
  const resendDealpos = async (row: any) => {
    try {
      const res = await ApiService.post('/api/dealpos/sync/return', {
        order_id: row.id_online,
        reason: row.problem || row.reason || undefined,
      });
      if (res?.status) {
        const newStatus = res.skipped && /belum ada di DealPOS/i.test(res.message || '') ? 'NA' : 'SYNCED';
        patchRows(Tipe, new Set([rowKey(row)]), () => ({ dealpos_status: newStatus }));
      } else {
        patchRows(Tipe, new Set([rowKey(row)]), () => ({ dealpos_status: 'FAILED' }));
        Alert.alert('Gagal', 'Gagal mengirim retur ke DealPOS: ' + (res?.message || 'Error'));
      }
    } catch (err: any) {
      Alert.alert('Gagal', 'Gagal mengirim retur ke DealPOS: ' + (err?.message || err));
    }
  };

  // ---------- Daftar Barang (pesanan terpilih) & Export PDF ----------
  const formatItemVarian = (it: any): string => {
    if (!it || typeof it !== 'object') return '';
    const parts = [it.nama_variasi, it.nama_variasi2]
      .map((v) => String(v ?? '').trim())
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' / ');
    const raw = it.varian ?? it.varian_name ?? it.model_name ?? it.sku_name ?? it.variation;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return Object.values(raw)
        .map((v) => String(v ?? '').trim())
        .filter(Boolean)
        .join(' / ');
    }
    return String(raw ?? '').trim();
  };

  const handleOpenDaftarBarang = (rows: any[]) => {
    const selected = rows.filter((r) => selectedRowIds.has(rowKey(r)));
    if (selected.length === 0) {
      Alert.alert('Peringatan', 'Silakan centang/pilih minimal 1 pesanan untuk melihat daftar barang.');
      return;
    }
    const itemMap = new Map<
      string,
      { sku: string; nama: string; varians: string[]; qty: number; orders: string[]; totalRp: number }
    >();
    selected.forEach((row: any) => {
      const noOrder = row.id_online || row.invoice || row.nomor_resi || row.id_retur || '-';
      const items =
        Array.isArray(row.items) && row.items.length > 0
          ? row.items
          : [{ nama: row.nama_barang || 'Barang', sku: row.sku || '-', varian: row.varian || '', qty: getRowQty(row), price: row.total || 0 }];
      items.forEach((it: any) => {
        const rawSku = String(it.sku || it.item_sku || '').trim();
        const hasValidSku = Boolean(rawSku && rawSku !== '-');
        const nama = String(it.nama || it.name || it.product_name || row.nama_barang || 'Barang').trim() || 'Barang';
        const itemVarian = formatItemVarian(it);
        const qty = Number(it.qty) || 1;
        const price = Number(it.price) || 0;
        const groupKey = hasValidSku
          ? `SKU::${rawSku.toUpperCase()}`
          : `NOSKU::${String(it.child_id || it.id_online || it.item_id_online || nama).trim().toUpperCase()}::${itemVarian.toUpperCase()}`;

        if (!itemMap.has(groupKey)) {
          itemMap.set(groupKey, { sku: hasValidSku ? rawSku : '-', nama, varians: [], qty: 0, orders: [], totalRp: 0 });
        }
        const existing = itemMap.get(groupKey)!;
        existing.qty += qty;
        existing.totalRp += price * qty;
        if (itemVarian && !existing.varians.includes(itemVarian)) existing.varians.push(itemVarian);
        if (!existing.orders.includes(noOrder)) existing.orders.push(noOrder);
      });
    });
    setDaftarBarangGrouped(
      Array.from(itemMap.values()).map((entry) => ({
        sku: entry.sku,
        nama: entry.nama,
        varian: entry.varians.join(', '),
        qty: entry.qty,
        orders: entry.orders,
        totalRp: entry.totalRp,
      }))
    );
    setDaftarBarangOpen(true);
  };

  const escapeHtml = (v: any) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const handleExportPdf = async (rows: any[]) => {
    const selected = rows.filter((r) => selectedRowIds.has(rowKey(r)));
    if (selected.length === 0) {
      Alert.alert('Peringatan', 'Silakan centang/pilih minimal 1 pesanan yang ingin di-export ke PDF.');
      return;
    }
    try {
      const bodyRows = selected
        .map((row: any, idx: number) => {
          const noPesanan = row.id_online || row.invoice || '-';
          const ret = row.id_retur || row.id_reverse || row.no_return || row.return_sn;
          const noReturn = ret && ret !== noPesanan ? ret : '-';
          const tglPesanan = row.tanggal ? formatWibDate(row.tanggal, 'YYYY-MM-DD HH:mm') : '-';
          const tglRetur = row.approve_time
            ? formatWibDate(row.approve_time, 'YYYY-MM-DD HH:mm')
            : row.tanggal_retur
              ? formatWibDate(row.tanggal_retur, 'YYYY-MM-DD HH:mm')
              : '-';
          const st = getRowStatus(row);
          const statusStr = st === 'approved' ? 'Disetujui' : st === 'rejected' ? 'Ditolak' : 'Pending';
          const items = Array.isArray(row.items) ? row.items : [];
          const namaBarang =
            items.length > 0
              ? items.map((it: any) => escapeHtml(it.nama || it.name || it.product_name || 'Barang')).join('<br/>')
              : escapeHtml(row.nama_barang || '-');
          const skuStr =
            items.length > 0
              ? items.map((it: any) => escapeHtml(it.sku || it.item_sku || '-')).join('<br/>')
              : escapeHtml(row.sku || '-');
          const namaToko = row.shop_name || ecommerceList.find((el) => Number(el.id) === Number(row.id_ecommerce))?.name || '-';
          return `<tr>
            <td>${idx + 1}</td>
            <td>${escapeHtml(row.nomor_resi || '-')}</td>
            <td>${escapeHtml(noPesanan)}</td>
            <td>${escapeHtml(noReturn)}</td>
            <td>${escapeHtml(tglPesanan)}</td>
            <td>${escapeHtml(tglRetur)}</td>
            <td>${statusStr}</td>
            <td>${namaBarang}</td>
            <td>${skuStr}</td>
            <td>${getRowQty(row)}</td>
            <td>${escapeHtml(getKurirRetur(row))}</td>
            <td>${escapeHtml(namaToko)}</td>
          </tr>`;
        })
        .join('');

      const title = `Laporan Retur Online (${Tipe.toUpperCase()} - ${Reason.toUpperCase()})`;
      const html = `
        <html>
          <head>
            <style>
              body { font-family: Arial, sans-serif; padding: 12px; }
              h2 { margin: 0 0 4px 0; font-size: 16px; }
              p { margin: 0 0 10px 0; font-size: 11px; color: #555; }
              table { width: 100%; border-collapse: collapse; font-size: 9px; }
              th, td { border: 1px solid #ddd; padding: 4px; text-align: left; vertical-align: top; }
              th { background-color: #1976d2; color: #fff; }
              tr:nth-child(even) td { background-color: #f5f7fa; }
            </style>
          </head>
          <body>
            <h2>${title}</h2>
            <p>Tanggal Cetak: ${moment().format('DD MMMM YYYY HH:mm')} | Total Data: ${selected.length}</p>
            <table>
              <thead>
                <tr>
                  <th>No</th><th>No. Resi</th><th>No. Pesanan</th><th>No. Return</th><th>Tgl Pesanan</th><th>Tgl Retur</th>
                  <th>Status</th><th>Nama Barang</th><th>SKU</th><th>Qty</th><th>Ekspedisi</th><th>Nama Toko</th>
                </tr>
              </thead>
              <tbody>${bodyRows}</tbody>
            </table>
          </body>
        </html>`;
      await RNPrint.print({ html });
    } catch (e) {
      Alert.alert('Error', 'Gagal membuat laporan PDF');
    }
  };

  // Nomor pesanan tempat lampiran disimpan (Tokopedia: invoice, lainnya: nomor pesanan)
  const idLampiranRetur = (row: any): string | null => {
    const id = row?.invoice_tokped || row?.id_online;
    return id ? String(id) : null;
  };

  const muatLampiranScanIn = async (row: any) => {
    const reqId = lampiranGuard.begin();
    const ids = Array.from(new Set([row?.invoice_tokped, row?.id_online].filter(Boolean).map(String)));
    setLampiranScanIn([]);
    if (!ids.length) { setLampiranScanInLoading(false); return; }
    setLampiranScanInLoading(true);
    try {
      const hasil = await Promise.all(ids.map(id =>
        ApiService.get(`/google-drive/attachments?type=ecommerce_pesanan&id=${encodeURIComponent(id)}`).catch(() => null)
      ));
      if (!lampiranGuard.isCurrent(reqId)) return;
      const semua: any[] = [];
      const sudah = new Set<string>();
      hasil.forEach(r => (r?.status ? r.data || [] : []).forEach((f: any) => {
        if (!sudah.has(f.file_id)) { sudah.add(f.file_id); semua.push(f); }
      }));
      setLampiranScanIn(semua);
    } finally {
      if (lampiranGuard.isCurrent(reqId)) setLampiranScanInLoading(false);
    }
  };

  const ambilFotoResiRetur = async () => {
    const row = selectedRowForDetail;
    if (!gdriveConnected) {
      Alert.alert('Error', 'Google Drive belum terhubung. Harap hubungkan di menu Setting terlebih dahulu.');
      return;
    }
    const idOrder = idLampiranRetur(row);
    if (!idOrder) {
      Alert.alert('Foto resi', 'Nomor pesanan tidak ditemukan, foto tidak bisa ditautkan.');
      return;
    }
    await tangkapLaluUnggah('foto', idOrder, row?.nomor_resi || idOrder, setFotoResiInfo, berhasil => {
      if (berhasil) muatLampiranScanIn(row);
    });
  };

  // DETAIL MODAL LOGIC
  const openDetailModalSheet = async (row: any) => {
    const detailRequestId = detailGuard.begin();
    setFotoResiInfo(null);
    muatLampiranScanIn(row);
    setSelectedRowForDetail(row);
    setPreviewBukti(null);
    setDetailToko('');
    setDetailPlatform('');
    setDetailItems([]);
    setShowDetailModal(true);
    setDetailLoading(true);

    try {
      // Get E-Commerce Shop Name & Platform
      const shopRes = await ApiService.get(`/get/ecommerce/condition/and/id:equal:${row.id_ecommerce}`).catch(() => null);
      if (!detailGuard.isCurrent(detailRequestId)) return;
      if (shopRes?.status && shopRes.data && shopRes.data[0]) {
        setDetailPlatform(shopRes.data[0].platform);
        setDetailToko(shopRes.data[0].name);
      }

      // Determine return database ID
      let returnId: number | null = null;
      
      const isDatabaseId = (val: any) => {
        if (val === undefined || val === null || val === '') return false;
        const num = Number(val);
        return !isNaN(num) && num > 0 && num < 10000000;
      };

      if (row.id_database && Number(row.id_database) > 0) {
        returnId = Number(row.id_database);
      } else if (row.id_retur && isDatabaseId(row.id_retur)) {
        returnId = Number(row.id_retur);
      } else if (row.id && isDatabaseId(row.id)) {
        returnId = Number(row.id);
      }

      let savedItemsLoaded = false;

      if (returnId && returnId > 0) {
        // Fetch saved returns items from table detailreturonline via generic get
        const res = await ApiService.get(`/get/returonline?id=${returnId}`).catch(() => null);
        if (!detailGuard.isCurrent(detailRequestId)) return;
        if (res?.status && Array.isArray(res.data) && res.data.length > 0) {
          const firstItem = res.data[0];
          setSelectedRowForDetail((prev: any) => ({
            ...prev,
            ...firstItem,
            id_retur: prev?.id_retur || firstItem?.id_retur || returnId,
            id_penjualan: prev?.id_penjualan || firstItem?.id_penjualan,
            id_ecommerce: prev?.id_ecommerce || firstItem?.id_ecommerce,
            invoice_tokped: prev?.invoice_tokped || firstItem?.invoice_tokped,
            nomor_resi: prev?.nomor_resi || firstItem?.nomor_resi,
            print: prev?.print !== undefined && prev?.print !== null ? prev.print : firstItem?.print,
            print_timestamp: prev?.print_timestamp !== undefined && prev?.print_timestamp !== null ? prev.print_timestamp : firstItem?.print_timestamp,
            scanout: prev?.scanout !== undefined && prev?.scanout !== null ? prev.scanout : firstItem?.scanout,
            scanout_time: prev?.scanout_time !== undefined && prev?.scanout_time !== null ? prev.scanout_time : firstItem?.scanout_time,
            scanin: prev?.scanin !== undefined && prev?.scanin !== null ? prev.scanin : firstItem?.scanin,
            scanin_time: prev?.scanin_time !== undefined && prev?.scanin_time !== null ? prev.scanin_time : firstItem?.scanin_time,
            pack: prev?.pack !== undefined && prev?.pack !== null ? prev.pack : firstItem?.pack,
            pack_time: prev?.pack_time !== undefined && prev?.pack_time !== null ? prev.pack_time : firstItem?.pack_time,
          }));
          const mapped = res.data.map((item: any) => ({
            ...item,
            name_mb: item.nama || item.name_mb || 'Produk',
            sku_mb: item.sku || item.sku_mb || '-',
            id: item.id_detailpenjualan || item.id_barang || item.id || Math.random().toString(),
            qty: item.qty || 0,
            price: item.harga_jual || item.price || 0,
          }));
          setDetailItems(mapped);
          savedItemsLoaded = true;
        }
      }


      // Fallback: If no saved returns items found, check if row.items exists (complaint returns list)
      if (!savedItemsLoaded) {
        if (row.items && row.items.length > 0) {
          const baseItems = row.items.map((dit: any) => ({
            ...dit,
            name_mb: dit.nama || '',
            sku_mb: dit.sku || '',
            id: dit.id_detailpenjualan || dit.child_id || dit.product_id || dit.id_barang || dit.id_bundling || Math.random().toString(),
            qty: dit.qty || 0,
            price: dit.price || dit.harga_jual || 0,
          }));
          setDetailItems(baseItems);

          // Fetch online_masterbarang details to populate name/sku
          const ids = row.items.map((dit: any) => dit.child_id || dit.product_id || dit.item_id_online || dit.id_parent).filter(Boolean);
          if (ids.length > 0) {
            const mbRes = await ApiService.get(`/get/online_masterbarang?list=${encodeURIComponent(JSON.stringify(ids))}`).catch(() => null);
            if (!detailGuard.isCurrent(detailRequestId)) return;
            if (mbRes?.status && Array.isArray(mbRes.data)) {
              setDetailItems((prev) =>
                prev.map((item) => {
                  const targetMpId = item.child_id || item.product_id || item.item_id_online || item.id_parent;
                  const matched = mbRes.data.find(
                    (rd: any) =>
                      rd.id_online === targetMpId ||
                      rd.id_parent === targetMpId ||
                      rd.id_online === item.child_id ||
                      rd.id_parent === item.product_id ||
                      rd.id_online === item.product_id
                  );
                  if (matched) {
                    return {
                      ...item,
                      sku_mb: matched.sku,
                      kategori_mb: matched.kategori,
                      merk_mb: matched.merk,
                      name_mb: matched.nama,
                      id_mb: matched.id,
                    };
                  }
                  return item;
                })
              );
            }
          }
        } else if (row.id_penjualan && Number(row.id_penjualan) > 0) {
          // Fallback for "Lainnya" (Shipping failure / cancel) which has a sales ID: load detailpenjualan
          const salesId = row.id_penjualan;
          console.log('[ReturOnline] Loading fallback items for salesId:', salesId);
          const [barangRes, bundlingRes, manualRes, recipeRes] = await Promise.all([
            ApiService.get(`/get/detailpenjualan/join/masterbarang/${salesId}`).catch(() => null),
            ApiService.get(`/get/detailpenjualan/join/bundling/${salesId}`).catch(() => null),
            ApiService.get(`/get/detailpenjualan_manual/${salesId}`).catch(() => null),
            ApiService.get(`/get/detailpenjualan/join/recipe/${salesId}`).catch(() => null),
          ]);

          const combinedItems: any[] = [];

          if (barangRes?.status && Array.isArray(barangRes.data)) {
            barangRes.data.forEach((item: any) => {
              combinedItems.push({
                ...item,
                id: item.id_detailpenjualan || item.id_barang || item.id || Math.random().toString(),
                name_mb: item.nama || 'Barang',
                sku_mb: item.sku || '-',
                price: item.hargajual || item.harga_jual || 0,
                qty: item.qty || 0,
              });
            });
          }

          if (bundlingRes?.status && Array.isArray(bundlingRes.data)) {
            bundlingRes.data.forEach((item: any) => {
              combinedItems.push({
                ...item,
                id: item.id_detailpenjualan || item.id_bundling || item.id || Math.random().toString(),
                name_mb: item.nama || 'Bundling',
                sku_mb: item.sku || '-',
                price: item.hargajual || item.harga_jual || 0,
                qty: item.qty || 0,
              });
            });
          }

          if (manualRes?.status && Array.isArray(manualRes.data)) {
            manualRes.data.forEach((item: any) => {
              combinedItems.push({
                ...item,
                id: item.id || Math.random().toString(),
                name_mb: item.nama || 'Manual Item',
                sku_mb: item.sku || '-',
                price: item.hargajual || item.harga_jual || 0,
                qty: item.qty || 0,
              });
            });
          }

          if (recipeRes?.status && Array.isArray(recipeRes.data)) {
            recipeRes.data.forEach((item: any) => {
              combinedItems.push({
                ...item,
                id: item.id_detailpenjualan || item.id_barang || item.id || Math.random().toString(),
                name_mb: item.nama || 'Resep Item',
                sku_mb: item.sku || '-',
                price: item.harga_jual || 0,
                qty: item.qty || 0,
              });
            });
          }

          if (!detailGuard.isCurrent(detailRequestId)) return;
          setDetailItems(combinedItems);
        }
      }
    } catch (error) {
      console.error('[ReturOnline] Fetch details error:', error);
    } finally {
      if (detailGuard.isCurrent(detailRequestId)) setDetailLoading(false);
    }
  };

  const handleDetailQtyChange = (itemId: string, increment: boolean) => {
    setDetailItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          const currentQty = item.qty || 0;
          const newQty = increment ? currentQty + 1 : Math.max(1, currentQty - 1);
          return { ...item, qty: newQty };
        }
        return item;
      })
    );
  };

  // ACTIONS INSIDE DETAIL SHEET
  const handlePlexSellerApproveFromDetail = async () => {
    if (baganAkunPembayaran.kodeBA === -1) {
      Alert.alert('Peringatan', 'Bagan akun pembayaran wajib diisi');
      return;
    }

    try {
      setDetailLoading(true);
      if (!(await konfirmasiReturDitutup([selectedRowForDetail]))) return;
      if (
        !(await konfirmasiResepRetur(
          [selectedRowForDetail?.id_online, selectedRowForDetail?.invoice_tokped, selectedRowForDetail?.invoice],
          'menyetujui retur'
        ))
      ) {
        return;
      }
      const res = await ApiService.post('/returonline', {
        status: 'approve',
        data: [{ ...selectedRowForDetail, items: detailItems }],
        kodeBAbayar: baganAkunPembayaran.kodeBA,
        kodeBApersediaan: '51.1',
      });

      if (res?.status) {
        Alert.alert('Sukses', 'Retur online disetujui internal');
        setShowDetailModal(false);
        fetchReturnsData();
      } else {
        Alert.alert('Gagal', JSON.stringify(res?.reason || 'Gagal memproses'));
      }
    } catch (e) {
      Alert.alert('Error', 'Terjadi kesalahan jaringan');
    } finally {
      setDetailLoading(false);
    }
  };

  const handlePlexSellerRejectFromDetail = async () => {
    if (baganAkunPembayaran.kodeBA === -1) {
      Alert.alert('Peringatan', 'Bagan akun pembayaran wajib diisi');
      return;
    }

    try {
      setDetailLoading(true);
      const res = await ApiService.post('/returonline', {
        status: 'reject',
        data: [{ ...selectedRowForDetail, items: detailItems }],
        kodeBAbayar: baganAkunPembayaran.kodeBA,
        kodeBApersediaan: '51.1',
      });

      if (res?.status) {
        Alert.alert('Sukses', 'Retur online ditolak internal');
        setShowDetailModal(false);
        fetchReturnsData();
      } else {
        Alert.alert('Gagal', JSON.stringify(res?.reason || 'Gagal memproses'));
      }
    } catch (e) {
      Alert.alert('Error', 'Gagal memproses penolakan');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleMarketplaceApproveFromDetail = async () => {
    try {
      setDetailLoading(true);
      const res = await ApiService.post('/accept/returonline/marketplace', {
        retur_sn: selectedRowForDetail?.id_reverse,
        id_ecommerce: selectedRowForDetail?.id_ecommerce,
        order_id: selectedRowForDetail?.order_id,
      });

      if (res?.status) {
        Alert.alert('Sukses', 'Keputusan RETUR DISETUJUI dikirim ke Marketplace');
        setShowDetailModal(false);
        fetchReturnsData();
      } else {
        Alert.alert('Gagal', JSON.stringify(res?.reason || 'Gagal'));
      }
    } catch (e) {
      Alert.alert('Error', 'Kesalahan komunikasi ke marketplace');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleMarketplaceRejectFromDetail = async () => {
    try {
      setDetailLoading(true);
      const res = await ApiService.post('/reject/returonline/marketplace', {
        retur_sn: selectedRowForDetail?.id_reverse,
        id_ecommerce: selectedRowForDetail?.id_ecommerce,
        order_id: selectedRowForDetail?.order_id,
      });

      if (res?.status) {
        Alert.alert('Sukses', 'Keputusan RETUR DITOLAK dikirim ke Marketplace');
        setShowDetailModal(false);
        fetchReturnsData();
      } else {
        Alert.alert('Gagal', JSON.stringify(res?.reason || 'Platform tidak mendukung'));
      }
    } catch (e) {
      Alert.alert('Error', 'Kesalahan komunikasi ke marketplace');
    } finally {
      setDetailLoading(false);
    }
  };

  // FILTER LOGIC FOR DATA LISTS (sama dengan website: status tab, toko, pencarian, FILTER DETIL)
  const isRowScanned = (dt: any) => toBool(dt.scanout) || isValidTimestamp(dt.scanout_time);
  const isRowScannedIn = (dt: any) => toBool(dt.scanin) || isValidTimestamp(dt.scanin_time);
  const isRowPacked = (dt: any) => toBool(dt.pack) || isValidTimestamp(dt.pack_time) || isRowScanned(dt);
  const isRowPrinted = (dt: any) => toBool(dt.print) || isValidTimestamp(dt.print_timestamp) || isRowPacked(dt);

  const availableEkspedisiList = (() => {
    const list = Tipe === 'komplain' ? data : data2;
    const set = new Set<string>();
    list.forEach((item: any) => {
      const exp = getKurirRetur(item);
      if (exp && exp !== '-') set.add(exp);
    });
    return Array.from(set).sort();
  })();

  const matchTri = (filter: TriFilter, value: boolean) =>
    filter === 'ALL' || (filter === 'YES' && value) || (filter === 'NO' && !value);

  const activeFilterCount =
    (filterStatus !== 'ALL' ? 1 : 0) +
    (filterMarketplace !== 'ALL' ? 1 : 0) +
    (filterEkspedisi.length > 0 ? 1 : 0) +
    (filterPrint !== 'ALL' ? 1 : 0) +
    (filterScanout !== 'ALL' ? 1 : 0) +
    (filterScanin !== 'ALL' ? 1 : 0) +
    (filterPack !== 'ALL' ? 1 : 0) +
    (filterShopeeStatus !== 'ALL' ? 1 : 0) +
    (Tipe === 'komplain' && filterSolusi !== 'ALL' ? 1 : 0) +
    (Tipe === 'komplain' && filterDealpos !== 'ALL' ? 1 : 0);

  // Pilihan Status DealPOS hanya muncul untuk tenant yang terhubung DealPOS (retur disetujui membawa dealpos_status)
  const adaDealpos = data.some((dt) => !!dt.dealpos_status);

  const resetFilters = () => {
    setFilterStatus('ALL');
    setFilterMarketplace('ALL');
    setFilterEkspedisi([]);
    setFilterPrint('ALL');
    setFilterScanout('ALL');
    setFilterScanin('ALL');
    setFilterPack('ALL');
    setFilterShopeeStatus('ALL');
    setFilterSolusi('ALL');
    setFilterDealpos('ALL');
    setSelectedRowIds(new Set());
  };

  const getFilteredData = () => {
    const q = searchText.trim().toLowerCase();
    const startBound = dateStart.clone().startOf('day');
    const endBound = dateEnd.clone().endOf('day');
    const source = Tipe === 'komplain' ? data : data2;

    return source.filter((dt) => {
      const st = getRowStatus(dt);

      if (Tipe === 'komplain') {
        // Yang sudah diproses hanya tampil bila tanggal prosesnya masuk rentang (kecuali sedang mencari)
        if (st !== 'pending' && !q) {
          const actionDate = dt.approve_time || dt.tanggal_created || dt.tanggal;
          if (actionDate) {
            const tgl = moment(actionDate);
            if (tgl.isValid() && (tgl.isBefore(startBound) || tgl.isAfter(endBound))) return false;
          }
        }
      } else {
        const dateVal = dt.tanggal || dt.tanggal_order || dt.approve_time;
        if (st !== 'pending' && dateVal && !q) {
          const tgl = moment(dateVal);
          if (tgl.isValid() && (tgl.isBefore(startBound) || tgl.isAfter(endBound))) return false;
        }
      }

      if (CurrentEcommerce.id > 0 && Number(dt.id_ecommerce) !== Number(CurrentEcommerce.id)) return false;

      if (q) {
        const matches =
          String(dt.id_online ?? '').toLowerCase().includes(q) ||
          String(dt.nomor_resi ?? '').toLowerCase().includes(q) ||
          String(dt.invoice ?? '').toLowerCase().includes(q) ||
          String(dt.id_retur ?? '').toLowerCase().includes(q) ||
          String(dt.shop_name ?? '').toLowerCase().includes(q) ||
          String(dt.id ?? '').toLowerCase().includes(q);
        if (!matches) return false;
      }

      if (filterStatus === 'PENDING' && st !== 'pending') return false;
      if (filterStatus === 'APPROVED' && st !== 'approved') return false;
      if (filterStatus === 'REJECTED' && st !== 'rejected') return false;

      if (filterMarketplace !== 'ALL' && String(dt.platform || '').toUpperCase() !== filterMarketplace.toUpperCase()) return false;

      if (filterEkspedisi.length > 0) {
        const exp = getKurirRetur(dt);
        if (!filterEkspedisi.includes(exp === '-' ? '' : exp)) return false;
      }

      if (!matchTri(filterPrint, isRowPrinted(dt))) return false;
      if (!matchTri(filterScanout, isRowScanned(dt))) return false;
      if (!matchTri(filterScanin, isRowScannedIn(dt))) return false;
      if (!matchTri(filterPack, isRowPacked(dt))) return false;

      if (filterShopeeStatus !== 'ALL') {
        const info = formatShopeeLiveStatusLabel(dt.shopee_status || dt.status_shopee || '', dt);
        const opt = FILTER_SHOPEE_STATUS.find((o) => o.value === filterShopeeStatus);
        if (opt && !info.label.includes(opt.match)) return false;
      }

      if (Tipe === 'komplain' && filterSolusi !== 'ALL') {
        const solText = formatSolution(dt.solution);
        const opt = FILTER_SOLUSI.find((o) => o.value === filterSolusi);
        if (opt && !solText.includes(opt.match)) return false;
      }

      if (Tipe === 'komplain' && filterDealpos !== 'ALL') {
        const dpSt = String(dt.dealpos_status || '');
        if (filterDealpos === 'BELUM' ? dpSt !== 'PENDING' && dpSt !== 'FAILED' : dpSt !== filterDealpos) return false;
      }

      return true;
    });
  };

  const filteredRows = getFilteredData();
  const selectedItemsArr = filteredRows.filter((r) => selectedRowIds.has(rowKey(r)));
  // Aksi massal komplain: TOLAK hanya untuk Pending, sedangkan SETUJU boleh untuk Pending maupun Ditolak (sama dengan website)
  const selectedPendingKomplain = Tipe === 'komplain' ? selectedItemsArr.filter((r) => getRowStatus(r) === 'pending') : [];
  const selectedApprovableKomplain = Tipe === 'komplain' ? selectedItemsArr.filter((r) => getRowStatus(r) !== 'approved') : [];
  const hasPendingKomplain = selectedPendingKomplain.length > 0;
  const hasApprovableKomplain = selectedApprovableKomplain.length > 0;
  const hasSelectionLainnya = Tipe === 'lainnya' && selectedItemsArr.length > 0;

  // RENDER CARD COMPONENT
  const renderItemCard = ({ item }: { item: any }) => {
    const key = rowKey(item);
    const matchedShop = ecommerceList.find((shop) => Number(shop.id) === Number(item.id_ecommerce));
    const resolvedPlatform = item.platform || matchedShop?.platform || '';
    const brand = getPlatformBrand(resolvedPlatform);
    const resolvedShopName = item.shop_name || matchedShop?.name || 'Toko Unknown';

    const dateFormatted = formatWibDate(item.tanggal || item.tanggal_order, 'DD-MM-YYYY HH:mm');
    const rowStatus = getRowStatus(item);
    const isPending = rowStatus === 'pending';
    const isApproved = rowStatus === 'approved';
    const isRejected = rowStatus === 'rejected';

    const displayIdRetur = getRowNoReturn(item);

    const isScanned = isRowScanned(item);
    const isScannedIn = isRowScannedIn(item);
    const isPacked = isRowPacked(item);
    const isPrinted = isRowPrinted(item);

    // Status Shopee (Live) — tidak ditampilkan di tab Dibatalkan (sama dengan website)
    const showShopeeLive = !(Tipe === 'lainnya' && Reason === 'dibatalkan');
    const rawShopeeStatus = item.shopee_status || item.status_shopee || '';
    const shopeeInfo = formatShopeeLiveStatusLabel(rawShopeeStatus, item);
    const shopeeColors = SHOPEE_BADGE_COLORS[shopeeInfo.severity];
    const upperShopee = String(rawShopeeStatus).toUpperCase();
    const isDeliveredToSeller =
      upperShopee.includes('DELIVERED_TO_SELLER') ||
      upperShopee.includes('SELLER_RECEIVED') ||
      upperShopee.includes('BUYER_RETURN_DELIVERED');
    const showShopeeWarning = isDeliveredToSeller && isPending && !isReturDitutup(item);

    const noOrder = item.id_online || item.invoice || item.nomor_resi || item.no_order;
    const pelunasan = noOrder ? pelunasanSummaryMap[noOrder] : null;
    const qty = getRowQty(item);
    const cancelBy = labelProcessedBy(
      item.cancel_by || item.cancelled_by || item.rejected_by || item.buyer || item.buyer_username || item.user
    );
    const approveBy = labelProcessedBy(item.approve_by);
    const approveTime = item.approve_time || item.tanggal_created || item.tanggal;

    const dealposMeta: Record<string, { label: string; color: string }> = {
      SYNCED: { label: 'DealPOS: Tersinkron', color: '#2e7d32' },
      FAILED: { label: 'DealPOS: Gagal — ketuk untuk kirim ulang', color: '#c62828' },
      PENDING: { label: 'DealPOS: Belum terkirim — ketuk untuk kirim', color: '#ed6c02' },
      NA: { label: 'DealPOS: Tidak dikirim PlexSeller', color: '#757575' },
    };
    const dealpos = item.dealpos_status ? dealposMeta[item.dealpos_status] || { label: `DealPOS: ${item.dealpos_status}`, color: '#757575' } : null;

    return (
      <View style={styles.card}>
        {/* Checkbox for Bulk Actions */}
        <TouchableOpacity onPress={() => toggleSelectRow(key)} style={styles.checkboxContainer}>
          <Ionicons
            name={selectedRowIds.has(key) ? 'checkbox' : 'square-outline'}
            size={22}
            color={selectedRowIds.has(key) ? '#f59e0b' : '#9ca3af'}
          />
        </TouchableOpacity>

        <View style={styles.cardContent}>
          <TouchableOpacity activeOpacity={0.7} onPress={() => openDetailModalSheet(item)}>
            {/* Platform & Shop Header */}
            <View style={styles.cardHeader}>
              <View style={styles.brandRow}>
                <View style={[styles.brandBadge, { backgroundColor: brand.color }]}>
                  <Text style={styles.brandText}>{brand.label}</Text>
                </View>
                <Text style={styles.shopName} numberOfLines={1}>
                  {resolvedShopName}
                </Text>
              </View>
              <Text style={styles.cardDate}>{dateFormatted}</Text>
            </View>

            {/* Invoice and Resi */}
            <View style={styles.cardBody}>
              <View style={styles.cardRowInline}>
                <Text style={styles.orderIdText} numberOfLines={1}>
                  Order ID: {item.invoice_tokped || item.invoice || item.id_online}
                </Text>
                <View style={styles.returIdBadge}>
                  <Text style={styles.returIdBadgeText}>ID Retur: {displayIdRetur}</Text>
                </View>
              </View>
              <Text style={styles.resiText}>Resi: {item.nomor_resi || '-'}</Text>
              <Text style={styles.resiText}>Kurir: {getKurirRetur(item)}</Text>
              <Text style={styles.resiText} numberOfLines={2}>
                Barang: {getRowNames(item)}
              </Text>
              <Text style={styles.resiText} numberOfLines={1}>
                SKU: {getRowSkus(item)} • Qty: {qty}
              </Text>

              {/* Status Shopee (Live) */}
              {showShopeeLive && shopeeInfo.label !== '-' && (
                <View style={styles.shopeeLiveRow}>
                  <View style={[styles.shopeeLiveBadge, { backgroundColor: shopeeColors.bg }]}>
                    <Text style={[styles.shopeeLiveText, { color: shopeeColors.fg }]}>{shopeeInfo.label}</Text>
                  </View>
                  {showShopeeWarning && <Text style={styles.shopeeWarningText}>⚠️ Sudah tiba di seller, belum di-approve</Text>}
                  {!!item.shopee_tracking_time && (
                    <Text style={styles.shopeeTimeText}>🕒 {formatWibDate(item.shopee_tracking_time, 'DD/MM/YY HH:mm')}</Text>
                  )}
                </View>
              )}
              {showShopeeLive && !!item.shopee_tracking_desc && shopeeInfo.label !== '-' && (
                <Text style={styles.shopeeDescText}>{item.shopee_tracking_desc}</Text>
              )}

              {/* Alasan & Solusi */}
              {(Tipe === 'komplain' || (Tipe === 'lainnya' && Reason !== 'dibatalkan')) && formatReason(item.reason) !== '-' && (
                <View style={styles.badgeRow}>
                  <Text style={styles.reasonBadge}>{formatReason(item.reason)}</Text>
                  {Tipe === 'komplain' && formatSolution(item.solution) !== '-' && (
                    <Text style={styles.solutionBadge}>{formatSolution(item.solution)}</Text>
                  )}
                </View>
              )}

              {/* Print, Scan, Pack indicators */}
              <View style={styles.metaRow}>
                {colVisibility.print && (
                  <TouchableOpacity
                    style={styles.metaBadge}
                    onPress={() => {
                      if (isPrinted) {
                        Alert.alert(
                          'Print Info',
                          item.print_timestamp
                            ? `Waktu Print:\n${formatWibDate(item.print_timestamp, 'YYYY-MM-DD HH:mm:ss')}`
                            : 'Sudah di Print'
                        );
                      } else {
                        Alert.alert('Print Info', 'Belum di Print');
                      }
                    }}
                  >
                    <Text style={styles.metaLabel}>Print: </Text>
                    <Text style={isPrinted ? styles.metaValSuccess : styles.metaValFail}>{isPrinted ? '✅' : '❌'}</Text>
                  </TouchableOpacity>
                )}

                {colVisibility.scanout && (
                  <TouchableOpacity
                    style={styles.metaBadge}
                    onPress={() => {
                      if (isScanned) {
                        Alert.alert(
                          'Scan Out Info',
                          item.scanout_time
                            ? `Waktu Scan Out:\n${formatWibDate(item.scanout_time, 'YYYY-MM-DD HH:mm:ss')}`
                            : 'Sudah Scan Out'
                        );
                      } else {
                        Alert.alert('Scan Out Info', 'Belum di Scan Out');
                      }
                    }}
                  >
                    <Text style={styles.metaLabel}>Scan Out: </Text>
                    <Text style={isScanned ? styles.metaValSuccess : styles.metaValFail}>{isScanned ? '✅' : '❌'}</Text>
                  </TouchableOpacity>
                )}

                {colVisibility.scanin && (
                  <TouchableOpacity
                    style={styles.metaBadge}
                    onPress={() => {
                      if (isScannedIn) {
                        Alert.alert(
                          'Scan In Info',
                          item.scanin_time
                            ? `Waktu Scan In:\n${formatWibDate(item.scanin_time, 'YYYY-MM-DD HH:mm:ss')}`
                            : 'Sudah Scan In'
                        );
                      } else {
                        Alert.alert('Scan In Info', 'Belum di Scan In');
                      }
                    }}
                  >
                    <Text style={styles.metaLabel}>Scan In: </Text>
                    <Text style={isScannedIn ? styles.metaValSuccess : styles.metaValFail}>{isScannedIn ? '✅' : '❌'}</Text>
                  </TouchableOpacity>
                )}

                {colVisibility.pack && (
                  <TouchableOpacity
                    style={styles.metaBadge}
                    onPress={() => {
                      if (isPacked) {
                        Alert.alert(
                          'Pack Info',
                          item.pack_time
                            ? `Waktu Pack:\n${formatWibDate(item.pack_time, 'YYYY-MM-DD HH:mm:ss')}`
                            : 'Sudah di Pack'
                        );
                      } else {
                        Alert.alert('Pack Info', 'Belum di Pack');
                      }
                    }}
                  >
                    <Text style={styles.metaLabel}>Pack: </Text>
                    <Text style={isPacked ? styles.metaValSuccess : styles.metaValFail}>{isPacked ? '✅' : '❌'}</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Dibatalkan / Diproses oleh + waktu */}
              <Text style={styles.processedByText}>
                Dibatalkan oleh: {cancelBy !== '-' ? cancelBy : isRejected ? 'PENJUAL' : '-'}
                {approveBy !== '-' ? `  •  Diproses oleh: ${approveBy}` : ''}
              </Text>
              {!isPending && !!approveTime && (
                <Text style={styles.processedByText}>
                  Tgl {isApproved ? 'Disetujui' : 'Ditolak'}: {formatWibDate(approveTime, 'DD MMM YYYY HH:mm')}
                </Text>
              )}
              {!!item.error_reason && <Text style={styles.errorReasonText}>⚠️ {reasonToText(item.error_reason)}</Text>}

              {/* Video unboxing + foto resi dari Scan In (diisi server: item.bukti_scanin) */}
              {Array.isArray(item.bukti_scanin) && item.bukti_scanin.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                  {item.bukti_scanin.map((f: any) => (
                    <TouchableOpacity
                      key={f.file_id}
                      style={{ marginRight: 10, marginBottom: 6, width: 72 }}
                      onPress={() => Linking.openURL(f.web_view_link || `https://drive.google.com/file/d/${f.file_id}/view`)}
                    >
                      <View style={{ width: 72, height: 72, borderRadius: 6, overflow: 'hidden', backgroundColor: '#374151', alignItems: 'center', justifyContent: 'center' }}>
                        <Image source={{ uri: `https://drive.google.com/thumbnail?id=${f.file_id}&sz=w240` }} style={{ position: 'absolute', width: 72, height: 72 }} />
                        {f.jenis === 'video' && <Ionicons name="play-circle" size={30} color="#fff" />}
                      </View>
                      <Text style={{ fontSize: 10, color: '#374151', marginTop: 2 }}>{f.jenis === 'video' ? 'Video unboxing' : 'Foto resi'}</Text>
                      {!!f.catatan && <Text numberOfLines={2} style={{ fontSize: 10, color: '#9a3412' }}>{f.catatan}</Text>}
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* Footer of Card */}
            <View style={styles.cardFooter}>
              <View style={styles.salesIdSection}>
                <Text style={styles.salesIdLabel}>Penjualan: </Text>
                {item.id_penjualan && Number(item.id_penjualan) > 0 ? (
                  <TouchableOpacity onPress={() => openSalesDetails(Number(item.id_penjualan))}>
                    <Text style={styles.salesIdLink}>#{item.id_penjualan}</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={{ color: '#ef4444', fontWeight: 'bold' }}>❌</Text>
                )}
              </View>

              <View style={styles.payoutBadgeSection}>
                <View
                  style={[
                    styles.statusBadge,
                    isApproved && styles.statusBadgeApproved,
                    isRejected && styles.statusBadgeRejected,
                    isPending && styles.statusBadgePending,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      isApproved && styles.statusTextApproved,
                      isRejected && styles.statusTextRejected,
                      isPending && styles.statusTextPending,
                    ]}
                  >
                    {isApproved ? '✅ ' : isRejected ? '❌ ' : '⏳ '}
                    {formatStatus(rowStatus.toUpperCase())}
                  </Text>
                </View>
              </View>
            </View>

            {/* Display Total Retur */}
            <View style={styles.amountContainer}>
              <Text style={styles.amountLabel}>Total Retur:</Text>
              <Text style={styles.amountValue}>{formatRupiah(getRowTotalRetur(item))}</Text>
            </View>
          </TouchableOpacity>

          {/* Pelunasan / riwayat penarikan */}
          {!!pelunasan && pelunasan.total_bayar > 0 && (
            <TouchableOpacity onPress={() => openHistoryModal(noOrder)} style={styles.inlineLinkRow}>
              <Text style={styles.inlineLinkLabel}>Pelunasan: </Text>
              <Text style={styles.inlineLinkValue}>
                {formatRupiah(pelunasan.total_bayar)} ({Number(pelunasan.percentage || 0).toFixed(2)}%)
              </Text>
              <Ionicons name="chevron-forward" size={14} color="#1976d2" />
            </TouchableOpacity>
          )}

          {/* Status sinkron DealPOS */}
          {!!dealpos && (
            <TouchableOpacity
              disabled={item.dealpos_status !== 'FAILED' && item.dealpos_status !== 'PENDING'}
              onPress={() => resendDealpos(item)}
              style={styles.inlineLinkRow}
            >
              <Text style={[styles.dealposText, { color: dealpos.color }]}>
                {item.dealpos_status === 'SYNCED' && item.dealpos_mode === 'VOID' ? 'DealPOS: Void • Tersinkron' : dealpos.label}
              </Text>
            </TouchableOpacity>
          )}

          {/* Notes */}
          <NotesField row={item} onSave={saveNotes} onShowHistory={setNotesHistoryRow} />

          {/* Aksi per baris: Komplain ditolak -> bisa kembalikan ke Pending atau langsung Setujui */}
          {Tipe === 'komplain' && isRejected && (
            <View style={styles.rowActions}>
              <TouchableOpacity
                disabled={processingRowId === key}
                onPress={() => reopenKomplainRow(item)}
                style={[styles.rowActionBtn, { backgroundColor: '#d97706' }]}
              >
                {processingRowId === key ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="arrow-undo-outline" size={16} color="#fff" />
                    <Text style={styles.rowActionText}>KEMBALIKAN KE PENDING</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                disabled={processingRowId === key}
                onPress={() => approveKomplainRows([item], key)}
                style={[styles.rowActionBtn, { backgroundColor: '#16a34a' }]}
              >
                {processingRowId === key ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                    <Text style={styles.rowActionText}>SETUJU</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Aksi per baris: retur sudah Disetujui -> bisa dibatalkan persetujuannya (kembali ke Pending) */}
          {isApproved && (
            <View style={styles.rowActions}>
              <TouchableOpacity
                disabled={processingRowId === key}
                onPress={() => batalSetujuRow(item, Tipe === 'komplain' ? 'komplain' : 'lainnya')}
                style={[styles.rowActionBtn, { backgroundColor: '#dc2626' }]}
              >
                {processingRowId === key ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="arrow-undo-outline" size={16} color="#fff" />
                    <Text style={styles.rowActionText}>BATALKAN PERSETUJUAN</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Aksi per baris: Komplain pending (setujui / tolak) */}
          {Tipe === 'komplain' && isPending && (
            <View style={styles.rowActions}>
              <TouchableOpacity
                disabled={processingRowId === key}
                onPress={() => rejectKomplainRows([item], key)}
                style={[styles.rowActionBtn, { backgroundColor: '#ef4444' }]}
              >
                <Ionicons name="close-circle-outline" size={16} color="#fff" />
                <Text style={styles.rowActionText}>TOLAK</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={processingRowId === key}
                onPress={() => approveKomplainRows([item], key)}
                style={[styles.rowActionBtn, { backgroundColor: '#16a34a' }]}
              >
                {processingRowId === key ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                    <Text style={styles.rowActionText}>SETUJU</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    );
  };

  const isScanned = selectedRowForDetail ? (toBool(selectedRowForDetail.scanout) || isValidTimestamp(selectedRowForDetail.scanout_time)) : false;
  const isScannedIn = selectedRowForDetail ? isRowScannedIn(selectedRowForDetail) : false;
  const isPacked = selectedRowForDetail ? (toBool(selectedRowForDetail.pack) || isValidTimestamp(selectedRowForDetail.pack_time) || isScanned) : false;
  const isPrinted = selectedRowForDetail ? (toBool(selectedRowForDetail.print) || isValidTimestamp(selectedRowForDetail.print_timestamp) || isPacked) : false;

  const matchedShopDetail = selectedRowForDetail ? ecommerceList.find(shop => Number(shop.id) === Number(selectedRowForDetail.id_ecommerce)) : null;
  const resolvedPlatformDetail = selectedRowForDetail?.platform || matchedShopDetail?.platform || detailPlatform || '';
  const resolvedShopNameDetail = selectedRowForDetail?.shop_name || matchedShopDetail?.name || detailToko || 'Toko Unknown';

  const detailStatus = selectedRowForDetail ? getRowStatus(selectedRowForDetail) : 'pending';
  const detailIsPending = detailStatus === 'pending';
  const detailCanApprove = detailStatus !== 'approved';
  const detailShopeeInfo = formatShopeeLiveStatusLabel(selectedRowForDetail?.shopee_status || selectedRowForDetail?.status_shopee || '', selectedRowForDetail);

  const displayIdReturDetail = selectedRowForDetail?.id_retur &&
                               selectedRowForDetail.id_retur !== selectedRowForDetail.id_online && 
                               selectedRowForDetail.id_retur !== selectedRowForDetail.id && 
                               selectedRowForDetail.id_retur !== selectedRowForDetail.invoice_tokped
                               ? selectedRowForDetail.id_retur : '';

  const handleRecordVideo = async () => {
    if (!gdriveConnected) {
      Alert.alert('Error', 'Google Drive belum terhubung. Harap hubungkan di menu Setting terlebih dahulu.');
      return;
    }
    
    try {
      // Request permissions
      const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
      if (!permissionResult.granted) {
        Alert.alert('Izin Ditolak', 'Anda harus memberikan izin akses kamera untuk merekam video.');
        return;
      }

      // Record video
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
        quality: 0.7,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const videoAsset = result.assets[0];
        
        setIsRecording(true);
        setVideoUploaderStatus('Mengunggah video ke Google Drive...');
        
        // Prepare FormData
        const formData = new FormData();
        const filename = videoAsset.fileName || `video_${Date.now()}.mp4`;
        
        // React Native FormData requires { uri, name, type } for files
        formData.append('file', {
          uri: videoAsset.uri,
          name: filename,
          type: videoAsset.mimeType || 'video/mp4',
        } as any);

        // Upload to Google Drive
        const uploadResult = await ApiService.uploadFile('/google-drive/upload', formData);
        
        if (uploadResult && uploadResult.status && uploadResult.file_id) {
          setVideoUploaderStatus('Menautkan video ke transaksi...');
          
          // Link video to retur
          const linkResult = await ApiService.post('/returonline/video', {
            id_retur: selectedRowForDetail?.id,
            id_penjualan: selectedRowForDetail?.id_penjualan,
            id_online: selectedRowForDetail?.id_online,
            video_file_id: uploadResult.file_id,
            video_web_view_link: uploadResult.web_view_link,
          });

          if (linkResult && linkResult.status !== false) { // Assuming status is true or undefined on success
            Alert.alert('Sukses', 'Video berhasil diunggah dan ditautkan.');
            fetchReturnsData(); // refresh list
            setSelectedRowForDetail({
               ...selectedRowForDetail, 
               video_web_view_link: uploadResult.web_view_link 
            });
          } else {
            Alert.alert('Peringatan', 'Video berhasil diunggah, tapi gagal ditautkan ke transaksi: ' + (linkResult?.reason || 'Unknown error'));
          }
        } else {
           throw new Error(uploadResult?.reason || uploadResult?.message || 'Gagal mengunggah ke Google Drive');
        }
      }
    } catch (error: any) {
      console.error('Error recording/uploading video:', error);
      Alert.alert('Error', error.message || 'Terjadi kesalahan saat merekam atau mengunggah video');
    } finally {
      setIsRecording(false);
      setVideoUploaderStatus('');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* 1. Header Navigation area */}
      <LinearGradient colors={['#312e81', '#1e1b4b']} style={styles.header}>
        <View style={styles.headerTop}>
          <TouchableOpacity
            onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
            style={styles.hamburgerIcon}
            accessibilityLabel="Buka menu samping"
          >
            <Ionicons name="menu" size={28} color="#fff" />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { flex: 1 }]}>Retur Online</Text>
          <TouchableOpacity onPress={() => setShowColVisibilityModal(true)} style={styles.gearIcon}>
            <Ionicons name="settings-outline" size={24} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* Top Segment Control */}
        <View style={styles.segmentContainer}>
          <TouchableOpacity
            style={[styles.segmentBtn, Tipe === 'komplain' && styles.segmentBtnActive]}
            onPress={() => {
              setTipe('komplain');
            }}
          >
            <Text style={[styles.segmentText, Tipe === 'komplain' && styles.segmentTextActive]}>Komplain</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segmentBtn, Tipe === 'lainnya' && styles.segmentBtnActive]}
            onPress={() => {
              setTipe('lainnya');
              setReason('pengiriman_gagal');
            }}
          >
            <Text style={[styles.segmentText, Tipe === 'lainnya' && styles.segmentTextActive]}>Lainnya</Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {/* 2. Sub tabs */}
      {Tipe === 'lainnya' && (
      <View style={styles.subTabBar}>
        {(
          <View style={styles.reasonTabContainer}>
            <TouchableOpacity
              style={[styles.reasonTab, Reason === 'pengiriman_gagal' && styles.reasonTabActive]}
              onPress={() => setReason('pengiriman_gagal')}
            >
              <Text style={[styles.reasonTabText, Reason === 'pengiriman_gagal' && styles.reasonTabTextActive]}>
                Pengiriman Gagal
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.reasonTab, Reason === 'dibatalkan' && styles.reasonTabActive]}
              onPress={() => setReason('dibatalkan')}
            >
              <Text style={[styles.reasonTabText, Reason === 'dibatalkan' && styles.reasonTabTextActive]}>
                Dibatalkan
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      )}

      {/* 3. Horizontal Scrollable Ecommerce Shop Filters */}
      <View style={styles.shopFilterBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shopScroll}>
          <TouchableOpacity
            style={[styles.shopChip, CurrentEcommerce.id === 0 && styles.shopChipActive]}
            onPress={() => setCurrentEcommerce({ id: 0, name: 'Semua', platform: '' })}
          >
            <Text style={[styles.shopChipText, CurrentEcommerce.id === 0 && styles.shopChipTextActive]}>Semua</Text>
          </TouchableOpacity>

          {ecommerceList.map((shop) => (
            <TouchableOpacity
              key={shop.id}
              style={[styles.shopChip, CurrentEcommerce.id === shop.id && styles.shopChipActive]}
              onPress={() => setCurrentEcommerce(shop)}
            >
              <Text style={[styles.shopChipText, CurrentEcommerce.id === shop.id && styles.shopChipTextActive]}>
                {shop.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* 4. Date range filters, search and filter detail */}
      <View style={styles.filterSection}>
        <View style={styles.dateSelectorContainer}>
          <TouchableOpacity onPress={() => setShowDatePickerStart(true)} style={styles.dateSelectorBtn}>
            <Ionicons name="calendar-outline" size={16} color="#4f46e5" style={{ marginRight: 6 }} />
            <Text style={styles.dateSelectorText}>{dateStart.format('DD-MM-YYYY')}</Text>
          </TouchableOpacity>
          <Text style={styles.dateRangeDivider}>s/d</Text>
          <TouchableOpacity onPress={() => setShowDatePickerEnd(true)} style={styles.dateSelectorBtn}>
            <Ionicons name="calendar-outline" size={16} color="#4f46e5" style={{ marginRight: 6 }} />
            <Text style={styles.dateSelectorText}>{dateEnd.format('DD-MM-YYYY')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.searchSubmitBtn} onPress={() => fetchReturnsData()}>
            <Ionicons name="search" size={16} color="#fff" />
            <Text style={styles.searchSubmitText}>CARI</Text>
          </TouchableOpacity>
        </View>

        {showDatePickerStart && (
          <DateTimePicker value={dateStart.toDate()} mode="date" onChange={onDateStartChange} />
        )}
        {showDatePickerEnd && (
          <DateTimePicker value={dateEnd.toDate()} mode="date" onChange={onDateEndChange} />
        )}

        {/* Pencarian: ID Order / Nomor Resi / Invoice / Toko (ketuk CARI atau Enter untuk mencari juga ke server) */}
        <View style={styles.queryInputContainer}>
          <Ionicons name="search" size={18} color="#9ca3af" style={styles.querySearchIcon} />
          <TextInput
            style={styles.querySearchInput}
            placeholder="Cari ID Order / Nomor Resi / Invoice / Toko..."
            placeholderTextColor="#9ca3af"
            value={searchText}
            onChangeText={setSearchText}
            returnKeyType="search"
            onSubmitEditing={() => fetchReturnsData()}
          />
          {searchText.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setSearchText('');
                fetchReturnsData('');
              }}
              style={styles.queryClearIcon}
            >
              <Ionicons name="close-circle" size={18} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 4 }}>
          <TouchableOpacity onPress={() => setShowFilterModal(true)} style={[styles.filterButton, activeFilterCount > 0 && styles.filterButtonActive]}>
            <Ionicons name="options-outline" size={16} color={activeFilterCount > 0 ? '#4f46e5' : '#4b5563'} />
            <Text style={[styles.filterButtonText, activeFilterCount > 0 && { color: '#4f46e5' }]}>
              Filter Detil{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => toggleSelectAll(filteredRows)} style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
            <Ionicons name="checkbox-outline" size={18} color="#4f46e5" />
            <Text style={{ marginLeft: 4, fontSize: 14, color: '#4f46e5', fontWeight: 'bold' }}>Pilih Semua</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Banner progres memuat data */}
      {fetching && (
        <View style={styles.progressBanner}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={[styles.progressBannerText, { flex: 1, marginRight: 8 }]} numberOfLines={2}>
              ⏳ {progressText || 'Sedang memuat data retur online...'}
            </Text>
            <Text style={styles.progressBannerText}>{progress}%</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.max(0, Math.min(100, progress))}%` }]} />
          </View>
        </View>
      )}

      {/* 5. Bulk actions header bar */}
      {selectedItemsArr.length > 0 && (
        <View style={[styles.bulkActionBar, { flexWrap: 'wrap', gap: 8 }]}>
          <Text style={styles.bulkCountText}>{selectedItemsArr.length} terpilih</Text>

          <View style={[styles.bulkActionLayout, { flexWrap: 'wrap' }]}>
            {hasApprovableKomplain && (
              <>
                <TouchableOpacity onPress={() => setShowBaganAkunModal(true)} style={styles.coaSelectButton}>
                  <Ionicons name="card-outline" size={16} color="#fff" style={{ marginRight: 6 }} />
                  <Text style={styles.coaSelectButtonText} numberOfLines={1}>
                    {baganAkunPembayaran.kodeBA !== -1
                      ? `${baganAkunPembayaran.kodeBA} - ${baganAkunPembayaran.keterangan}`
                      : 'Pilih Akun Bank'}
                  </Text>
                </TouchableOpacity>

                {hasPendingKomplain && (
                  <TouchableOpacity
                    disabled={processingBulk}
                    onPress={() => rejectKomplainRows(selectedPendingKomplain)}
                    style={[styles.bulkApproveBtn, { backgroundColor: '#ef4444', marginLeft: 8 }]}
                  >
                    <Ionicons name="close-circle" size={18} color="#fff" />
                    <Text style={styles.bulkApproveText}>TOLAK</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  disabled={processingBulk}
                  onPress={() => approveKomplainRows(selectedApprovableKomplain)}
                  style={[styles.bulkApproveBtn, { marginLeft: 8 }]}
                >
                  {processingBulk ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={18} color="#fff" />
                      <Text style={styles.bulkApproveText}>SETUJU</Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}

            {hasSelectionLainnya && (
              <>
                <TouchableOpacity
                  disabled={processingBulk}
                  onPress={() => handleBulkRejectLainnya(filteredRows)}
                  style={[styles.bulkApproveBtn, { backgroundColor: '#ef4444' }]}
                >
                  <Ionicons name="close-circle" size={18} color="#fff" />
                  <Text style={styles.bulkApproveText}>TOLAK</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  disabled={processingBulk}
                  onPress={() => handleBulkApproveLainnya(filteredRows)}
                  style={[styles.bulkApproveBtn, { marginLeft: 8 }]}
                >
                  {processingBulk ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={18} color="#fff" />
                      <Text style={styles.bulkApproveText}>SETUJU</Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              disabled={processingBulk}
              onPress={() => handleOpenDaftarBarang(filteredRows)}
              style={[styles.bulkApproveBtn, { backgroundColor: '#0ea5e9', marginLeft: 8 }]}
            >
              <Ionicons name="list-outline" size={18} color="#fff" />
              <Text style={styles.bulkApproveText}>DAFTAR BARANG</Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={processingBulk}
              onPress={() => handleExportPdf(filteredRows)}
              style={[styles.bulkApproveBtn, { backgroundColor: '#3b82f6', marginLeft: 8 }]}
            >
              <Ionicons name="print-outline" size={18} color="#fff" />
              <Text style={styles.bulkApproveText}>EXPORT PDF</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 6. List card transactions */}
      {fetching ? (
        <View style={styles.loaderContainer}>
          <ActivityIndicator size="large" color="#4f46e5" />
          <Text style={styles.loaderText}>Memuat Data Retur...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredRows}
          keyExtractor={(item, index) => rowKey(item) || String(index)}
          renderItem={renderItemCard}
          contentContainerStyle={styles.listContainer}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={fetching} onRefresh={() => fetchReturnsData()} />}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="file-tray-outline" size={60} color="#9ca3af" />
              <Text style={styles.emptyText}>Tidak ada data transaksi retur ditemukan</Text>
            </View>
          }
        />
      )}

      {/* 7. Column Visibility bottom sheet modal */}
      <Modal visible={showColVisibilityModal} transparent animationType="slide" onRequestClose={() => setShowColVisibilityModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.bottomSheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Kolom Tampilan</Text>
              <TouchableOpacity onPress={() => setShowColVisibilityModal(false)}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>

            <View style={styles.sheetBody}>
              <View style={styles.toggleRow}>
                <View style={styles.toggleLabelCol}>
                  <Text style={styles.toggleTitle}>Print Status</Text>
                  <Text style={styles.toggleDesc}>Tampilkan status & timestamp print</Text>
                </View>
                <Switch
                  value={colVisibility.print}
                  onValueChange={(val) => setColVisibility((prev) => ({ ...prev, print: val }))}
                  trackColor={{ false: '#d1d5db', true: '#818cf8' }}
                  thumbColor={colVisibility.print ? '#4f46e5' : '#f3f4f6'}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleLabelCol}>
                  <Text style={styles.toggleTitle}>Scan Out Status</Text>
                  <Text style={styles.toggleDesc}>Tampilkan status scanout paket</Text>
                </View>
                <Switch
                  value={colVisibility.scanout}
                  onValueChange={(val) => setColVisibility((prev) => ({ ...prev, scanout: val }))}
                  trackColor={{ false: '#d1d5db', true: '#818cf8' }}
                  thumbColor={colVisibility.scanout ? '#4f46e5' : '#f3f4f6'}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleLabelCol}>
                  <Text style={styles.toggleTitle}>Scan In Status</Text>
                  <Text style={styles.toggleDesc}>Tampilkan status scan in paket retur</Text>
                </View>
                <Switch
                  value={colVisibility.scanin}
                  onValueChange={(val) => setColVisibility((prev) => ({ ...prev, scanin: val }))}
                  trackColor={{ false: '#d1d5db', true: '#818cf8' }}
                  thumbColor={colVisibility.scanin ? '#4f46e5' : '#f3f4f6'}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleLabelCol}>
                  <Text style={styles.toggleTitle}>Pack Status</Text>
                  <Text style={styles.toggleDesc}>Tampilkan status packed</Text>
                </View>
                <Switch
                  value={colVisibility.pack}
                  onValueChange={(val) => setColVisibility((prev) => ({ ...prev, pack: val }))}
                  trackColor={{ false: '#d1d5db', true: '#818cf8' }}
                  thumbColor={colVisibility.pack ? '#4f46e5' : '#f3f4f6'}
                />
              </View>
            </View>

            <TouchableOpacity style={styles.sheetCloseBtn} onPress={() => setShowColVisibilityModal(false)}>
              <Text style={styles.sheetCloseBtnText}>Simpan Filter</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Bagan Akun (di luar modal detail, agar bisa dibuka dari bar aksi massal / tombol setuju di kartu) */}
      <BaganAkunSearchModal
        open={showBaganAkunModal && !showDetailModal}
        onClose={() => setShowBaganAkunModal(false)}
        onSelect={(acc) => setBaganAkunPembayaran({ kodeBA: Number(acc.kodeba), keterangan: acc.nama })}
        parent="11"
        title="Pilih Bagan Akun Pembayaran"
      />

      {/* Filter Detil bottom sheet */}
      <Modal visible={showFilterModal} transparent animationType="slide" onRequestClose={() => setShowFilterModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.bottomSheet, { maxHeight: '85%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter Detil</Text>
              <TouchableOpacity onPress={() => setShowFilterModal(false)}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
              <FilterSection title="Status">
                <FilterChip label="Semua Status" active={filterStatus === 'ALL'} onPress={() => setFilterStatus('ALL')} />
                <FilterChip label="Pending (⏳)" active={filterStatus === 'PENDING'} onPress={() => setFilterStatus('PENDING')} />
                <FilterChip label="Disetujui (✅)" active={filterStatus === 'APPROVED'} onPress={() => setFilterStatus('APPROVED')} />
                <FilterChip label="Ditolak (❌)" active={filterStatus === 'REJECTED'} onPress={() => setFilterStatus('REJECTED')} />
              </FilterSection>

              <FilterSection title="Marketplace">
                <FilterChip label="Semua" active={filterMarketplace === 'ALL'} onPress={() => setFilterMarketplace('ALL')} />
                {FILTER_MARKETPLACES.map((m) => (
                  <FilterChip key={m.value} label={m.label} active={filterMarketplace === m.value} onPress={() => setFilterMarketplace(m.value)} />
                ))}
              </FilterSection>

              <FilterSection title="Status Shopee (Live)">
                <FilterChip label="Semua" active={filterShopeeStatus === 'ALL'} onPress={() => setFilterShopeeStatus('ALL')} />
                {FILTER_SHOPEE_STATUS.map((s) => (
                  <FilterChip key={s.value} label={s.label} active={filterShopeeStatus === s.value} onPress={() => setFilterShopeeStatus(s.value)} />
                ))}
              </FilterSection>

              {Tipe === 'komplain' && (
                <FilterSection title="Solusi">
                  <FilterChip label="Semua Solusi" active={filterSolusi === 'ALL'} onPress={() => setFilterSolusi('ALL')} />
                  {FILTER_SOLUSI.map((s) => (
                    <FilterChip key={s.value} label={s.label} active={filterSolusi === s.value} onPress={() => setFilterSolusi(s.value)} />
                  ))}
                </FilterSection>
              )}

              {Tipe === 'komplain' && (adaDealpos || filterDealpos !== 'ALL') && (
                <FilterSection title="Status DealPOS">
                  {([
                    ['ALL', 'Semua'],
                    ['BELUM', 'Belum sinkron'],
                    ['PENDING', 'Belum terkirim'],
                    ['FAILED', 'Gagal'],
                    ['SYNCED', 'Tersinkron'],
                    ['NA', 'Tidak dikirim PlexSeller'],
                  ] as const).map(([value, label]) => (
                    <FilterChip key={value} label={label} active={filterDealpos === value} onPress={() => setFilterDealpos(value)} />
                  ))}
                </FilterSection>
              )}

              <FilterSection title="Ekspedisi (bisa pilih lebih dari satu)">
                {availableEkspedisiList.length === 0 ? (
                  <Text style={styles.toggleDesc}>Belum ada data ekspedisi</Text>
                ) : (
                  availableEkspedisiList.map((exp) => (
                    <FilterChip
                      key={exp}
                      label={exp}
                      active={filterEkspedisi.includes(exp)}
                      onPress={() =>
                        setFilterEkspedisi((prev) => (prev.includes(exp) ? prev.filter((e) => e !== exp) : [...prev, exp]))
                      }
                    />
                  ))
                )}
              </FilterSection>

              <FilterSection title="Status Print">
                <FilterChip label="Semua" active={filterPrint === 'ALL'} onPress={() => setFilterPrint('ALL')} />
                <FilterChip label="Sudah Print (🖨️)" active={filterPrint === 'YES'} onPress={() => setFilterPrint('YES')} />
                <FilterChip label="Belum Print" active={filterPrint === 'NO'} onPress={() => setFilterPrint('NO')} />
              </FilterSection>

              <FilterSection title="Status Scanout">
                <FilterChip label="Semua" active={filterScanout === 'ALL'} onPress={() => setFilterScanout('ALL')} />
                <FilterChip label="Sudah Scanout (📷)" active={filterScanout === 'YES'} onPress={() => setFilterScanout('YES')} />
                <FilterChip label="Belum Scanout" active={filterScanout === 'NO'} onPress={() => setFilterScanout('NO')} />
              </FilterSection>

              <FilterSection title="Status Scan In">
                <FilterChip label="Semua" active={filterScanin === 'ALL'} onPress={() => setFilterScanin('ALL')} />
                <FilterChip label="Sudah Scan In (✅)" active={filterScanin === 'YES'} onPress={() => setFilterScanin('YES')} />
                <FilterChip label="Belum Scan In" active={filterScanin === 'NO'} onPress={() => setFilterScanin('NO')} />
              </FilterSection>

              <FilterSection title="Status Pack">
                <FilterChip label="Semua" active={filterPack === 'ALL'} onPress={() => setFilterPack('ALL')} />
                <FilterChip label="Sudah Pack" active={filterPack === 'YES'} onPress={() => setFilterPack('YES')} />
                <FilterChip label="Belum Pack" active={filterPack === 'NO'} onPress={() => setFilterPack('NO')} />
              </FilterSection>
            </ScrollView>

            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <TouchableOpacity style={[styles.sheetCloseBtn, { flex: 1, backgroundColor: '#e5e7eb', marginRight: 8 }]} onPress={resetFilters}>
                <Text style={[styles.sheetCloseBtnText, { color: '#374151' }]}>Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetCloseBtn, { flex: 2 }]}
                onPress={() => {
                  setSelectedRowIds(new Set());
                  setShowFilterModal(false);
                }}
              >
                <Text style={styles.sheetCloseBtnText}>Terapkan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Daftar Barang (pesanan terpilih) */}
      <Modal visible={daftarBarangOpen} transparent animationType="slide" onRequestClose={() => setDaftarBarangOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.bottomSheet, { maxHeight: '85%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>📦 Daftar Barang Retur</Text>
              <TouchableOpacity onPress={() => setDaftarBarangOpen(false)}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>
            <Text style={styles.toggleDesc}>Akumulasi produk dari {selectedItemsArr.length} pesanan yang dipilih:</Text>
            <ScrollView style={{ marginTop: 10 }}>
              {daftarBarangGrouped.length === 0 ? (
                <Text style={styles.emptyText}>Tidak ada barang ditemukan.</Text>
              ) : (
                daftarBarangGrouped.map((it, idx) => (
                  <View key={idx} style={styles.itemDetailCard}>
                    <View style={styles.itemDetailHeader}>
                      <Text style={styles.itemDetailName}>
                        {idx + 1}. {it.nama}
                      </Text>
                      <Text style={styles.itemDetailSKU}>SKU: {it.sku}</Text>
                      <Text style={styles.itemDetailSKU}>Varian: {it.varian || '-'}</Text>
                    </View>
                    <View style={styles.itemDetailRow}>
                      <View>
                        <Text style={styles.itemDetailLabel}>Total Qty Retur</Text>
                        <Text style={[styles.itemDetailValBold, { color: '#4f46e5', fontSize: 16 }]}>{it.qty} pcs</Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: 16 }}>
                        <Text style={styles.itemDetailLabel}>Pesanan Terkait ({it.orders.length})</Text>
                        <Text style={styles.itemDetailVal} numberOfLines={3}>
                          {it.orders.length > 3
                            ? `${it.orders.slice(0, 3).join(', ')} (+${it.orders.length - 3} pesanan lagi)`
                            : it.orders.join(', ')}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
            <Text style={[styles.detailSectionTitle, { marginTop: 10 }]}>
              Total Varian/SKU: {daftarBarangGrouped.length} | Total Qty: {daftarBarangGrouped.reduce((a, b) => a + b.qty, 0)} pcs
            </Text>
            <TouchableOpacity style={styles.sheetCloseBtn} onPress={() => setDaftarBarangOpen(false)}>
              <Text style={styles.sheetCloseBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Hasil persetujuan massal */}
      <Modal
        visible={approveResult.open}
        transparent
        animationType="slide"
        onRequestClose={() => setApproveResult((prev) => ({ ...prev, open: false }))}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.bottomSheet, { maxHeight: '85%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Hasil Persetujuan</Text>
              <TouchableOpacity onPress={() => setApproveResult((prev) => ({ ...prev, open: false }))}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', marginBottom: 12 }}>
              <View style={{ flex: 1, padding: 10, backgroundColor: '#e8f5e9', borderRadius: 8, marginRight: 8 }}>
                <Text style={styles.toggleDesc}>Berhasil</Text>
                <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#2e7d32' }}>{approveResult.successCount} pesanan</Text>
              </View>
              <View style={{ flex: 1, padding: 10, backgroundColor: '#ffebee', borderRadius: 8 }}>
                <Text style={styles.toggleDesc}>Gagal</Text>
                <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#c62828' }}>{approveResult.items.length} pesanan</Text>
              </View>
            </View>
            <ScrollView>
              {approveResult.items.map((it, idx) => (
                <View key={idx} style={styles.itemDetailCard}>
                  <Text style={styles.itemDetailName}>
                    {idx + 1}. {it.id}
                  </Text>
                  {!!it.invoice && it.invoice !== it.id && <Text style={styles.itemDetailSKU}>{it.invoice}</Text>}
                  <Text style={styles.itemDetailSKU}>{it.platform || '-'}</Text>
                  <Text style={{ color: '#c62828', fontWeight: '600', marginTop: 4 }}>{it.reason}</Text>
                  {!!it.hint && <Text style={{ fontSize: 12, color: '#555', marginTop: 2 }}>{it.hint}</Text>}
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.sheetCloseBtn} onPress={() => setApproveResult((prev) => ({ ...prev, open: false }))}>
              <Text style={styles.sheetCloseBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Riwayat perubahan Notes */}
      <Modal visible={!!notesHistoryRow} transparent animationType="slide" onRequestClose={() => setNotesHistoryRow(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.bottomSheet, { maxHeight: '75%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Riwayat Perubahan Notes</Text>
              <TouchableOpacity onPress={() => setNotesHistoryRow(null)}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {(notesHistoryRow?.notes_history || []).map((h: any, i: number) => (
                <View key={i} style={styles.itemDetailCard}>
                  <Text style={styles.itemDetailSKU}>
                    {h.created_by} • {formatWibDate(h.created_at, 'DD/MM/YYYY HH:mm:ss')}
                  </Text>
                  {h.notes ? (
                    <Text style={styles.itemDetailName}>"{h.notes}"</Text>
                  ) : (
                    <Text style={{ fontStyle: 'italic', color: '#ef4444' }}>[Notes Dihapus]</Text>
                  )}
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.sheetCloseBtn} onPress={() => setNotesHistoryRow(null)}>
              <Text style={styles.sheetCloseBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Riwayat Penarikan / Pelunasan */}
      <Modal visible={historyModalOpen} transparent animationType="slide" onRequestClose={() => setHistoryModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.bottomSheet, { maxHeight: '85%' }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Riwayat Penarikan / Pelunasan</Text>
              <TouchableOpacity onPress={() => setHistoryModalOpen(false)}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>
            <Text style={styles.toggleDesc}>ID Pesanan: {historyModalOrder}</Text>
            {historyModalLoading ? (
              <View style={styles.detailLoader}>
                <ActivityIndicator size="large" color="#4f46e5" />
              </View>
            ) : historyModalData ? (
              <ScrollView style={{ marginTop: 10 }}>
                <View style={styles.detailMetaCard}>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Total Omset Pesanan</Text>
                    <Text style={styles.detailMetaVal}>{formatRupiah(historyModalData.total_omset)}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Total Pencairan (Cair)</Text>
                    <Text style={[styles.detailMetaVal, { color: '#4f46e5', fontWeight: 'bold' }]}>
                      {formatRupiah(historyModalData.total_bayar)}
                    </Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Persentase Pencairan</Text>
                    <Text style={styles.detailMetaVal}>{Number(historyModalData.percentage || 0).toFixed(2)}%</Text>
                  </View>
                </View>
                <Text style={styles.detailSectionTitle}>Daftar Transaksi Penarikan ({(historyModalData.history || []).length})</Text>
                {(historyModalData.history || []).length === 0 ? (
                  <Text style={styles.emptyText}>Belum ada riwayat penarikan untuk pesanan ini.</Text>
                ) : (
                  (historyModalData.history || []).map((h: any, idx: number) => (
                    <View key={idx} style={styles.itemDetailCard}>
                      <Text style={styles.itemDetailSKU}>
                        {idx + 1}. {h.tanggal ? moment(h.tanggal).format('YYYY-MM-DD HH:mm') : '-'}
                      </Text>
                      <Text style={[styles.itemDetailValBold, { color: '#16a34a' }]}>{formatRupiah(h.bayar)}</Text>
                      <Text style={styles.itemDetailVal}>Bagan Akun: {h.kodeBApembayaran || '-'}</Text>
                      <Text style={styles.itemDetailVal}>{h.keterangan || '-'}</Text>
                    </View>
                  ))
                )}
              </ScrollView>
            ) : (
              <Text style={[styles.emptyText, { color: '#ef4444' }]}>Gagal memuat data riwayat penarikan.</Text>
            )}
            <TouchableOpacity style={styles.sheetCloseBtn} onPress={() => setHistoryModalOpen(false)}>
              <Text style={styles.sheetCloseBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Catatan alasan retur untuk pesanan SELESAI (min. 20 karakter) */}
      <CatatanReturModal
        visible={!!mintaCatatanRetur.state}
        pesan={mintaCatatanRetur.state?.pesan}
        onCancel={mintaCatatanRetur.batal}
        onSubmit={mintaCatatanRetur.kirim}
      />

      {/* Alasan pembatalan persetujuan retur (min. 10 karakter) */}
      <CatatanReturModal
        visible={!!mintaAlasanBatal.state}
        pesan={mintaAlasanBatal.state?.pesan}
        judul="Batalkan persetujuan retur?"
        minKarakter={10}
        labelTombol="Batalkan Persetujuan"
        placeholder="Contoh: salah setuju, barang belum kembali"
        tanpaPenjelasanBawaan
        onCancel={mintaAlasanBatal.batal}
        onSubmit={mintaAlasanBatal.kirim}
      />

      {/* 8. Transaction Details modal sheet */}
      <Modal visible={showDetailModal} transparent animationType="fade" onRequestClose={() => setShowDetailModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.detailSheet}>
            <View style={styles.detailSheetHeader}>
              <Text style={styles.detailSheetTitle}>Detail Retur Online</Text>
              <TouchableOpacity onPress={() => setShowDetailModal(false)} style={styles.detailSheetCloseBtnHeader}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>

            {detailLoading ? (
              <View style={styles.detailLoader}>
                <ActivityIndicator size="large" color="#4f46e5" />
                <Text style={styles.detailLoaderText}>Memuat Detail Barang...</Text>
              </View>
            ) : (
              <ScrollView contentContainerStyle={styles.detailScrollContent}>
                {/* Meta summary card */}
                <View style={styles.detailMetaCard}>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>ID Retur (Database ID)</Text>
                    <Text style={styles.detailMetaVal}>{displayIdReturDetail || '-'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Order ID / ID Online</Text>
                    <Text style={styles.detailMetaVal}>{selectedRowForDetail?.id_online || selectedRowForDetail?.invoice_tokped || selectedRowForDetail?.id || '-'}</Text>
                  </View>
                  {((resolvedPlatformDetail).toUpperCase() === 'TOKOPEDIA') && (
                    <View style={styles.detailMetaRow}>
                      <Text style={styles.detailMetaLabel}>Invoice Tokopedia</Text>
                      <Text style={styles.detailMetaVal}>{selectedRowForDetail?.invoice_tokped || '-'}</Text>
                    </View>
                  )}
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Nomor Resi</Text>
                    <Text style={styles.detailMetaVal}>{selectedRowForDetail?.nomor_resi || '-'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Kurir</Text>
                    <Text style={styles.detailMetaVal}>{getKurirRetur(selectedRowForDetail)}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>ID Penjualan (Sales ID)</Text>
                    {selectedRowForDetail?.id_penjualan && Number(selectedRowForDetail.id_penjualan) > 0 ? (
                      <TouchableOpacity onPress={() => openSalesDetails(Number(selectedRowForDetail.id_penjualan))}>
                        <Text style={styles.detailSalesIdLink}>#{selectedRowForDetail.id_penjualan}</Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={styles.detailMetaVal}>-</Text>
                    )}
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Alasan / Kendala (Reason)</Text>
                    <Text style={styles.detailMetaVal}>{formatReason(selectedRowForDetail?.reason)}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Catatan Pembeli</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.catatan_pembeli || selectedRowForDetail?.catatan || selectedRowForDetail?.buyer_note || selectedRowForDetail?.note || '-'}
                    </Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Pesan Komplain</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.pesan_pembeli || selectedRowForDetail?.pesan || selectedRowForDetail?.message || selectedRowForDetail?.buyer_comment || selectedRowForDetail?.keterangan || '-'}
                    </Text>
                  </View>
                  {(() => {
                    const fotoBukti: string[] = Array.isArray(selectedRowForDetail?.images) ? selectedRowForDetail.images.filter(Boolean) : [];
                    const videoBukti: string[] = Array.isArray(selectedRowForDetail?.videos) ? selectedRowForDetail.videos.filter(Boolean) : [];
                    if (Tipe !== 'komplain') return null;
                    return (
                      <View style={{ paddingVertical: 7 }}>
                        <Text style={styles.detailMetaLabel}>Bukti Foto & Video dari Pembeli</Text>
                        {fotoBukti.length + videoBukti.length === 0 ? (
                          <Text style={[styles.detailMetaVal, { textAlign: 'left', marginTop: 6 }]}>Tidak ada bukti foto/video dari pembeli</Text>
                        ) : (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                            {fotoBukti.map((url, i) => (
                              <TouchableOpacity key={`f${i}`} style={styles.buktiThumb} onPress={() => setPreviewBukti({ url, tipe: 'foto' })}>
                                <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                              </TouchableOpacity>
                            ))}
                            {videoBukti.map((url, i) => (
                              <TouchableOpacity key={`v${i}`} style={[styles.buktiThumb, { backgroundColor: '#111827' }]} onPress={() => setPreviewBukti({ url, tipe: 'video' })}>
                                <Ionicons name="play-circle" size={38} color="#fff" />
                                <Text style={{ color: '#fff', fontSize: 10, marginTop: 2 }}>Video {i + 1}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                      </View>
                    );
                  })()}
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Tanggal</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.tanggal ? moment(selectedRowForDetail.tanggal).format('DD-MM-YYYY HH:mm:ss') : '-'}
                    </Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Status Persetujuan</Text>
                    <Text style={styles.detailMetaVal}>
                      {detailStatus === 'approved' ? 'Approved (Disetujui)' : detailStatus === 'rejected' ? 'Rejected (Ditolak)' : 'Pending (Menunggu)'}
                    </Text>
                  </View>
                  {detailStatus !== 'pending' && (
                    <>
                      <View style={styles.detailMetaRow}>
                        <Text style={styles.detailMetaLabel}>Diproses Oleh</Text>
                        <Text style={styles.detailMetaVal}>
                          {labelProcessedBy(selectedRowForDetail?.approve_by || selectedRowForDetail?.cancel_by)}
                        </Text>
                      </View>
                      <View style={styles.detailMetaRow}>
                        <Text style={styles.detailMetaLabel}>Tgl Disetujui/Ditolak</Text>
                        <Text style={styles.detailMetaVal}>
                          {formatWibDate(selectedRowForDetail?.approve_time || selectedRowForDetail?.tanggal_created || selectedRowForDetail?.tanggal)}
                        </Text>
                      </View>
                    </>
                  )}
                  {detailShopeeInfo.label !== '-' && (
                    <View style={styles.detailMetaRow}>
                      <Text style={styles.detailMetaLabel}>Status Shopee (Live)</Text>
                      <Text style={styles.detailMetaVal}>{detailShopeeInfo.label}</Text>
                    </View>
                  )}
                  {!!selectedRowForDetail?.notes && (
                    <View style={styles.detailMetaRow}>
                      <Text style={styles.detailMetaLabel}>Notes</Text>
                      <Text style={styles.detailMetaVal}>{selectedRowForDetail.notes}</Text>
                    </View>
                  )}
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Platform / Marketplace</Text>
                    <Text style={styles.detailMetaVal}>{resolvedPlatformDetail || '-'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Nama Toko (Shop Name)</Text>
                    <Text style={styles.detailMetaVal}>{resolvedShopNameDetail || '-'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>ID Ecommerce</Text>
                    <Text style={styles.detailMetaVal}>{selectedRowForDetail?.id_ecommerce || '-'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Total Retur</Text>
                    <Text style={[styles.detailMetaVal, { fontWeight: 'bold' }]}>
                      {formatRupiah(getRowTotalRetur(selectedRowForDetail))}
                    </Text>
                  </View>

                  {/* Print, Scan, Pack details */}
                  <View style={styles.detailDivider} />
                  
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Status Print</Text>
                    <Text style={styles.detailMetaVal}>{isPrinted ? '✅ Sudah Print' : '❌ Belum Print'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Waktu Print</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.print_timestamp && isValidTimestamp(selectedRowForDetail.print_timestamp) 
                        ? moment(selectedRowForDetail.print_timestamp).format('DD-MM-YYYY HH:mm:ss') 
                        : '-'}
                    </Text>
                  </View>

                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Status Scan Out</Text>
                    <Text style={styles.detailMetaVal}>{isScanned ? '✅ Sudah Scan Out' : '❌ Belum Scan Out'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Waktu Scan Out</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.scanout_time && isValidTimestamp(selectedRowForDetail.scanout_time) 
                        ? moment(selectedRowForDetail.scanout_time).format('DD-MM-YYYY HH:mm:ss') 
                        : '-'}
                    </Text>
                  </View>

                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Status Scan In</Text>
                    <Text style={styles.detailMetaVal}>{isScannedIn ? '✅ Sudah Scan In' : '❌ Belum Scan In'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Waktu Scan In</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.scanin_time && isValidTimestamp(selectedRowForDetail.scanin_time)
                        ? moment(selectedRowForDetail.scanin_time).format('DD-MM-YYYY HH:mm:ss')
                        : '-'}
                    </Text>
                  </View>

                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Status Pack</Text>
                    <Text style={styles.detailMetaVal}>{isPacked ? '✅ Sudah Pack' : '❌ Belum Pack'}</Text>
                  </View>
                  <View style={styles.detailMetaRow}>
                    <Text style={styles.detailMetaLabel}>Waktu Pack</Text>
                    <Text style={styles.detailMetaVal}>
                      {selectedRowForDetail?.pack_time && isValidTimestamp(selectedRowForDetail.pack_time) 
                        ? moment(selectedRowForDetail.pack_time).format('DD-MM-YYYY HH:mm:ss') 
                        : '-'}
                    </Text>
                  </View>

                  {formatSolution(selectedRowForDetail?.solution) !== '-' && (
                    <View style={styles.detailMetaRow}>
                      <Text style={styles.detailMetaLabel}>Solusi yang Diajukan</Text>
                      <Text style={[styles.detailMetaVal, { color: '#059669', fontWeight: 'bold' }]}>
                        {formatSolution(selectedRowForDetail?.solution)}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Items Table List */}
                <Text style={styles.detailSectionTitle}>Rincian Produk Retur</Text>
                {detailItems.length === 0 ? (
                  <View style={styles.detailItemsEmpty}>
                    <Text style={styles.detailItemsEmptyText}>Tidak ada data produk ditemukan</Text>
                  </View>
                ) : (
                  detailItems.map((item) => (
                    <View key={item.id} style={styles.itemDetailCard}>
                      <View style={styles.itemDetailHeader}>
                        <Text style={styles.itemDetailName}>{item.name_mb || item.nama || 'Produk'}</Text>
                        <Text style={styles.itemDetailSKU}>SKU: {item.sku_mb || item.sku || '-'}</Text>
                        <Text style={styles.itemDetailSKU}>Varian: {formatItemVarian(item) || '-'}</Text>
                      </View>

                      <View style={styles.itemDetailRow}>
                        <View>
                          <Text style={styles.itemDetailLabel}>Harga</Text>
                          <Text style={styles.itemDetailVal}>{formatRupiah(item.price || item.hargajual || item.harga_jual || 0)}</Text>
                        </View>

                        {/* Quantity Modifier */}
                        <View>
                          <Text style={styles.itemDetailLabel}>Quantity Retur</Text>
                          {Tipe === 'komplain' && detailCanApprove ? (
                            <View style={styles.qtyControl}>
                              <TouchableOpacity onPress={() => handleDetailQtyChange(item.id, false)} style={styles.qtyBtn}>
                                <Ionicons name="remove" size={16} color="#4f46e5" />
                              </TouchableOpacity>
                              <Text style={styles.qtyText}>{item.qty || 0}</Text>
                              <TouchableOpacity onPress={() => handleDetailQtyChange(item.id, true)} style={styles.qtyBtn}>
                                <Ionicons name="add" size={16} color="#4f46e5" />
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <Text style={styles.itemDetailValBold}>{item.qty || 0}</Text>
                          )}
                        </View>
                      </View>
                    </View>
                  ))
                )}

                {/* Video Unboxing Section */}
                <View style={[styles.detailActionBox, { borderColor: '#d1d5db' }]}>
                  <Text style={[styles.detailActionBoxTitle, { color: '#374151' }]}>VIDEO UNBOXING & FOTO RESI</Text>

                  {/* Dari Scan In (lampiran pesanan) */}
                  {lampiranScanInLoading ? (
                    <ActivityIndicator size="small" color="#4f46e5" style={{ alignSelf: 'flex-start', marginBottom: 8 }} />
                  ) : (
                    (['video', 'foto'] as MediaJenis[]).map(jenis => {
                      const files = lampiranJenis(lampiranScanIn, jenis);
                      if (!files.length) return null;
                      return (
                        <View key={jenis} style={{ marginBottom: 8 }}>
                          <Text style={[styles.detailActionBoxDesc, { fontWeight: '700', marginBottom: 4 }]}>
                            {jenis === 'video' ? 'Video unboxing dari Scan In' : 'Foto resi'}
                          </Text>
                          {files.map((f: any, i: number) => (
                            <View key={f.file_id || i} style={{ marginBottom: 6 }}>
                              <TouchableOpacity
                                style={[styles.actionBtnDetail, { backgroundColor: jenis === 'video' ? '#2563eb' : '#0891b2' }]}
                                onPress={() => f.web_view_link && Linking.openURL(f.web_view_link)}
                              >
                                <Ionicons name={jenis === 'video' ? 'play' : 'image'} size={18} color="#fff" style={{ marginRight: 6 }} />
                                <Text style={styles.actionBtnTextDetail}>
                                  {jenis === 'video' ? 'PUTAR VIDEO' : 'LIHAT FOTO RESI'}{files.length > 1 ? ` ${i + 1}` : ''}
                                </Text>
                              </TouchableOpacity>
                              {f.catatan ? <CatatanTeks catatan={f.catatan} /> : null}
                            </View>
                          ))}
                        </View>
                      );
                    })
                  )}

                  {selectedRowForDetail?.video_web_view_link ? (
                    <View>
                      <Text style={styles.detailActionBoxDesc}>Video unboxing sudah tersedia di Google Drive.</Text>
                      <TouchableOpacity 
                        style={[styles.actionBtnDetail, { backgroundColor: '#2563eb' }]}
                        onPress={() => Linking.openURL(selectedRowForDetail.video_web_view_link)}
                      >
                        <Ionicons name="play" size={18} color="#fff" style={{ marginRight: 6 }} />
                        <Text style={styles.actionBtnTextDetail}>PUTAR VIDEO</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View>
                      <Text style={styles.detailActionBoxDesc}>
                        {!gdriveConnected 
                          ? 'Google Drive belum terhubung. Harap hubungkan di menu Settings.' 
                          : lampiranJenis(lampiranScanIn, 'video').length > 0
                            ? 'Rekam video tambahan bila perlu.'
                            : 'Belum ada video unboxing. Rekam sekarang.'}
                      </Text>
                      
                      {videoUploaderStatus ? (
                        <View style={{ alignItems: 'center', padding: 10 }}>
                          <ActivityIndicator size="small" color="#4f46e5" />
                          <Text style={{ marginTop: 8, fontSize: 12, color: '#4b5563' }}>{videoUploaderStatus}</Text>
                        </View>
                      ) : (
                        <TouchableOpacity 
                          style={[styles.actionBtnDetail, { backgroundColor: gdriveConnected ? '#4f46e5' : '#9ca3af' }]}
                          onPress={handleRecordVideo}
                          disabled={!gdriveConnected || isRecording}
                        >
                          <Ionicons name="videocam" size={18} color="#fff" style={{ marginRight: 6 }} />
                          <Text style={styles.actionBtnTextDetail}>REKAM VIDEO UNBOXING</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  {fotoResiInfo && <MediaStatusBaris jenis="foto" info={fotoResiInfo} />}
                  {!lampiranScanInLoading && lampiranJenis(lampiranScanIn, 'foto').length === 0 && (
                    <TouchableOpacity
                      style={[styles.actionBtnDetail, { backgroundColor: gdriveConnected ? '#0891b2' : '#9ca3af', marginTop: 8 }]}
                      onPress={ambilFotoResiRetur}
                      disabled={!gdriveConnected || fotoResiInfo?.status === 'merekam' || fotoResiInfo?.status === 'mengunggah'}
                    >
                      <Ionicons name="camera" size={18} color="#fff" style={{ marginRight: 6 }} />
                      <Text style={styles.actionBtnTextDetail}>AMBIL FOTO RESI</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Aksi penjual di Shopee: tolak dana saja (minta retur barang + dana) / sanggahan */}
                {Tipe === 'komplain' && resolvedPlatformDetail.toUpperCase() === 'SHOPEE' && !!selectedRowForDetail?.id_reverse && !!selectedRowForDetail?.id_ecommerce && (
                  <ShopeeAksiRetur
                    returnSn={String(selectedRowForDetail.id_reverse)}
                    idEcommerce={Number(selectedRowForDetail.id_ecommerce)}
                    onDone={() => { setShowDetailModal(false); fetchReturnsData(); }}
                  />
                )}

                {/* Internal PlexSeller Approval Form */}
                {Tipe === 'komplain' && detailCanApprove && (
                  <View style={styles.detailActionBox}>
                    <Text style={styles.detailActionBoxTitle}>PLEXSELLER INTERNAL DECISION</Text>
                    <Text style={styles.detailActionBoxDesc}>Proses penyesuaian stok dan pencatatan kas/jurnal di PlexSeller</Text>

                    <Text style={styles.actionCoaLabel}>Bagan Akun Pembayaran (Kas/Bank) *</Text>
                    <TouchableOpacity onPress={() => setShowBaganAkunModal(true)} style={styles.coaSelectButtonDetail}>
                      <Ionicons name="card-outline" size={18} color="#4f46e5" style={{ marginRight: 8 }} />
                      <Text style={styles.coaSelectButtonDetailText}>
                        {baganAkunPembayaran.kodeBA !== -1
                          ? `${baganAkunPembayaran.kodeBA} - ${baganAkunPembayaran.keterangan}`
                          : 'Pilih Chart of Account (COA)'}
                      </Text>
                      <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                    </TouchableOpacity>

                    <View style={styles.dualButtonRow}>
                      {detailIsPending && (
                        <TouchableOpacity onPress={handlePlexSellerRejectFromDetail} style={[styles.actionBtnDetail, styles.actionBtnReject]}>
                          <Ionicons name="close-circle-outline" size={18} color="#fff" style={{ marginRight: 6 }} />
                          <Text style={styles.actionBtnTextDetail}>TOLAK INTERNAL</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity onPress={handlePlexSellerApproveFromDetail} style={[styles.actionBtnDetail, styles.actionBtnApprove]}>
                        <Ionicons name="checkmark-circle-outline" size={18} color="#fff" style={{ marginRight: 6 }} />
                        <Text style={styles.actionBtnTextDetail}>SETUJU INTERNAL</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* Marketplace Approval Form */}
                {Tipe === 'komplain' && detailIsPending && (
                  <View style={[styles.detailActionBox, { borderColor: '#bfdbfe', backgroundColor: '#eff6ff' }]}>
                    <Text style={[styles.detailActionBoxTitle, { color: '#1e40af' }]}>MARKETPLACE INTEGRATED DECISION</Text>
                    <Text style={styles.detailActionBoxDesc}>Kirim keputusan persetujuan retur langsung ke sistem marketplace API</Text>

                    <View style={styles.dualButtonRow}>
                      {resolvedPlatformDetail.toUpperCase() !== 'SHOPEE' && (
                        <TouchableOpacity onPress={handleMarketplaceRejectFromDetail} style={[styles.actionBtnDetail, styles.actionBtnRejectMarket]}>
                          <Ionicons name="close" size={18} color="#fff" style={{ marginRight: 6 }} />
                          <Text style={styles.actionBtnTextDetail}>TOLAK TIKET</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity onPress={handleMarketplaceApproveFromDetail} style={[styles.actionBtnDetail, styles.actionBtnApproveMarket]}>
                        <Ionicons name="checkmark" size={18} color="#fff" style={{ marginRight: 6 }} />
                        <Text style={styles.actionBtnTextDetail}>SETUJU SOLUSI</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </ScrollView>
            )}

            <View style={styles.detailSheetFooter}>
              <TouchableOpacity style={styles.detailSheetCloseBtn} onPress={() => setShowDetailModal(false)}>
                <Text style={styles.detailSheetCloseBtnText}>Tutup Detail</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Bagan Akun search modal: nested di modal detail agar tampil di iOS */}
          <BaganAkunSearchModal
            open={showBaganAkunModal}
            onClose={() => setShowBaganAkunModal(false)}
            onSelect={(acc) => setBaganAkunPembayaran({ kodeBA: Number(acc.kodeba), keterangan: acc.nama })}
            parent="11"
            title="Pilih Bagan Akun Pembayaran"
          />

          {/* Pratinjau bukti pembeli: nested di modal detail agar tampil di iOS */}
          <Modal visible={!!previewBukti} transparent animationType="fade" onRequestClose={() => setPreviewBukti(null)}>
            <View style={styles.buktiPreviewOverlay}>
              <TouchableOpacity style={styles.buktiPreviewClose} onPress={() => setPreviewBukti(null)} accessibilityLabel="Tutup pratinjau">
                <Ionicons name="close" size={32} color="#fff" />
              </TouchableOpacity>
              {previewBukti?.tipe === 'foto' && (
                <Image source={{ uri: previewBukti.url }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />
              )}
              {previewBukti?.tipe === 'video' && (
                <Video
                  source={{ uri: previewBukti.url }}
                  style={{ width: '100%', height: '70%' }}
                  useNativeControls
                  shouldPlay
                  resizeMode={ResizeMode.CONTAIN}
                />
              )}
            </View>
          </Modal>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f3f4f6',
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#fff',
    letterSpacing: 0.5,
  },
  gearIcon: {
    padding: 6,
  },
  hamburgerIcon: {
    padding: 6,
    marginRight: 10,
  },
  buktiThumb: {
    width: 86,
    height: 86,
    borderRadius: 8,
    marginRight: 8,
    marginBottom: 8,
    backgroundColor: '#e5e7eb',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buktiPreviewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  buktiPreviewClose: {
    position: 'absolute',
    top: 54,
    right: 20,
    padding: 8,
    zIndex: 10,
  },
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: 8,
    padding: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 6,
  },
  segmentBtnActive: {
    backgroundColor: '#fff',
  },
  segmentText: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.7)',
    fontWeight: '600',
  },
  segmentTextActive: {
    color: '#1e1b4b',
  },
  subTabBar: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  subTabScroll: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  subTabItem: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
    backgroundColor: '#f3f4f6',
  },
  subTabItemActive: {
    backgroundColor: '#e0e7ff',
    borderWidth: 1,
    borderColor: '#4f46e5',
  },
  subTabText: {
    fontSize: 13,
    color: '#4b5563',
    fontWeight: '500',
  },
  subTabTextActive: {
    color: '#4f46e5',
    fontWeight: 'bold',
  },
  reasonTabContainer: {
    flexDirection: 'row',
    padding: 10,
    justifyContent: 'space-around',
  },
  reasonTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  reasonTabActive: {
    borderBottomColor: '#4f46e5',
  },
  reasonTabText: {
    fontSize: 14,
    color: '#6b7280',
    fontWeight: '500',
  },
  reasonTabTextActive: {
    color: '#4f46e5',
    fontWeight: 'bold',
  },
  shopFilterBar: {
    backgroundColor: '#fff',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  shopScroll: {
    paddingHorizontal: 12,
  },
  shopChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#f3f4f6',
    marginRight: 8,
  },
  shopChipActive: {
    backgroundColor: '#f59e0b',
  },
  shopChipText: {
    fontSize: 12,
    color: '#4b5563',
    fontWeight: '600',
  },
  shopChipTextActive: {
    color: '#fff',
  },
  filterSection: {
    backgroundColor: '#fff',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  dateSelectorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 6,
    backgroundColor: '#f9fafb',
    flex: 1.5,
    justifyContent: 'center',
  },
  dateSelectorText: {
    fontSize: 12,
    color: '#374151',
    fontWeight: '500',
  },
  dateRangeDivider: {
    marginHorizontal: 8,
    color: '#6b7280',
    fontSize: 12,
  },
  searchSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4f46e5',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    marginLeft: 10,
    flex: 1,
    justifyContent: 'center',
  },
  searchSubmitText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 12,
    marginLeft: 4,
  },
  queryInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    borderRadius: 8,
    paddingHorizontal: 10,
    marginTop: 10,
    height: 38,
  },
  querySearchIcon: {
    marginRight: 6,
  },
  querySearchInput: {
    flex: 1,
    fontSize: 13,
    color: '#1f2937',
  },
  queryClearIcon: {
    padding: 4,
  },
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
  },
  loaderText: {
    marginTop: 10,
    color: '#6b7280',
    fontSize: 14,
  },
  listContainer: {
    padding: 12,
    paddingBottom: 40,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    marginTop: 12,
    color: '#6b7280',
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 10,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
    overflow: 'hidden',
  },
  checkboxContainer: {
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: '#f3f4f6',
  },
  cardContent: {
    flex: 1,
    padding: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  brandBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    marginRight: 6,
  },
  brandText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
  },
  shopName: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#374151',
  },
  cardDate: {
    fontSize: 11,
    color: '#9ca3af',
  },
  cardBody: {
    marginBottom: 8,
  },
  cardRowInline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderIdText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
    flex: 1,
    marginRight: 10,
  },
  returIdText: {
    fontSize: 12,
    color: '#4b5563',
    fontWeight: '700',
  },
  returIdBadge: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  returIdBadgeText: {
    fontSize: 11,
    color: '#1e40af',
    fontWeight: 'bold',
  },

  resiText: {
    fontSize: 13,
    color: '#4b5563',
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    marginTop: 6,
    flexWrap: 'wrap',
  },
  reasonBadge: {
    fontSize: 10,
    backgroundColor: '#fee2e2',
    color: '#ef4444',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    fontWeight: 'bold',
    marginRight: 6,
    marginBottom: 4,
  },
  solutionBadge: {
    fontSize: 10,
    backgroundColor: '#d1fae5',
    color: '#10b981',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: 'row',
    marginTop: 6,
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginRight: 8,
  },
  metaLabel: {
    fontSize: 10,
    color: '#6b7280',
  },
  metaValSuccess: {
    fontSize: 10,
  },
  metaValFail: {
    fontSize: 10,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    paddingTop: 8,
    marginTop: 4,
  },
  salesIdSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  salesIdLabel: {
    fontSize: 12,
    color: '#6b7280',
  },
  salesIdLink: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2563eb',
    textDecorationLine: 'underline',
  },
  payoutBadgeSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusBadgeApproved: {
    backgroundColor: '#d1fae5',
  },
  statusBadgeRejected: {
    backgroundColor: '#fee2e2',
  },
  statusBadgePending: {
    backgroundColor: '#fef3c7',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  statusTextApproved: {
    color: '#065f46',
  },
  statusTextRejected: {
    color: '#991b1b',
  },
  statusTextPending: {
    color: '#d97706',
  },
  amountContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 6,
  },
  amountLabel: {
    fontSize: 12,
    color: '#6b7280',
    marginRight: 4,
  },
  amountValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#111827',
  },
  pickerWrapper: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 6,
    height: 32,
    justifyContent: 'center',
    marginRight: 6,
    backgroundColor: '#f9fafb',
    width: 90,
  },
  pickerCompact: {
    height: 32,
    color: '#374151',
  },
  bulkActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1e1b4b',
    padding: 10,
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 8,
  },
  bulkCountText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 13,
  },
  bulkActionLayout: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    justifyContent: 'flex-end',
  },
  coaSelectButton: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginRight: 10,
    maxWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
  },
  coaSelectButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  bulkApproveBtn: {
    flexDirection: 'row',
    backgroundColor: '#059669',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
  },
  bulkApproveText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 12,
    marginLeft: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  bottomSheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingBottom: 28,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 16,
    paddingHorizontal: 24,
    paddingTop: 20,
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0f172a',
  },

  sheetBody: {
    marginBottom: 20,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  toggleLabelCol: {
    flex: 1,
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  toggleDesc: {
    fontSize: 12,
    color: '#9ca3af',
    marginTop: 2,
  },
  sheetCloseBtn: {
    backgroundColor: '#4f46e5',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  sheetCloseBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  detailSheet: {
    backgroundColor: '#f8fafc',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    height: '92%',
  },

  detailScrollContent: {
    padding: 12,
  },
  detailLoader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  detailLoaderText: {
    marginTop: 10,
    color: '#6b7280',
  },
  detailMetaCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 16,
    marginBottom: 12,
  },
  detailMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    alignItems: 'center',
  },
  detailMetaLabel: {
    fontSize: 13,
    color: '#4b5563',
    fontWeight: '500',
  },
  detailMetaVal: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1f2937',
    textAlign: 'right',
    flex: 1.5,
    marginLeft: 12,
  },
  detailSalesIdLink: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563eb',
    textDecorationLine: 'underline',
    textAlign: 'right',
  },
  detailDivider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 10,
  },
  detailSectionTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#4b5563',
    marginBottom: 8,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  itemDetailCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  itemDetailHeader: {
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
    paddingBottom: 8,
    marginBottom: 8,
  },
  itemDetailName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#1f2937',
  },
  itemDetailSKU: {
    fontSize: 11,
    color: '#9ca3af',
    marginTop: 2,
  },
  itemDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemDetailLabel: {
    fontSize: 11,
    color: '#6b7280',
  },
  itemDetailVal: {
    fontSize: 13,
    fontWeight: '500',
    color: '#111827',
  },
  itemDetailValBold: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#111827',
    textAlign: 'center',
  },
  detailItemsEmpty: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 20,
    alignItems: 'center',
    marginBottom: 12,
  },
  detailItemsEmptyText: {
    color: '#6b7280',
    fontSize: 13,
  },
  qtyControl: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  qtyBtn: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    padding: 4,
    backgroundColor: '#f8fafc',
  },
  qtyText: {
    marginHorizontal: 12,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  detailActionBox: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 10,
    padding: 14,
    marginBottom: 12,
  },
  detailActionBoxTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#b45309',
    letterSpacing: 0.5,
  },
  detailActionBoxDesc: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
    marginBottom: 12,
  },
  actionCoaLabel: {
    fontSize: 12,
    color: '#374151',
    fontWeight: '600',
    marginBottom: 6,
  },
  coaSelectButtonDetail: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 6,
    padding: 10,
    backgroundColor: '#f9fafb',
    marginBottom: 14,
  },
  coaSelectButtonDetailText: {
    flex: 1,
    fontSize: 13,
    color: '#374151',
    fontWeight: '500',
  },
  dualButtonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  actionBtnDetail: {
    flex: 1,
    flexDirection: 'row',
    paddingVertical: 10,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionBtnReject: {
    backgroundColor: '#dc2626',
    marginRight: 8,
  },
  actionBtnApprove: {
    backgroundColor: '#059669',
    marginLeft: 8,
  },
  actionBtnRejectMarket: {
    backgroundColor: '#ef4444',
    marginRight: 8,
  },
  actionBtnApproveMarket: {
    backgroundColor: '#2563eb',
    marginLeft: 8,
  },
  actionBtnTextDetail: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 11,
  },
  detailSheetFooter: {
    backgroundColor: '#fff',
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  detailSheetCloseBtn: {
    backgroundColor: '#4b5563',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  detailSheetCloseBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  detailSheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 18,
    paddingHorizontal: 24,
    backgroundColor: '#fff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  detailSheetTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1e1b4b',
  },
  detailSheetCloseBtnHeader: {
    padding: 8,
  },

  // --- Paritas dengan website: Notes, Status Shopee (Live), Pelunasan, DealPOS, Filter Detil ---
  notesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  notesInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: '#1f2937',
    backgroundColor: '#fff',
  },
  notesHistoryBtn: {
    marginLeft: 6,
    padding: 4,
  },
  shopeeLiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  shopeeLiveBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    marginRight: 8,
  },
  shopeeLiveText: {
    fontSize: 12,
    fontWeight: '600',
  },
  shopeeWarningText: {
    fontSize: 11,
    color: '#b45309',
    marginRight: 8,
  },
  shopeeTimeText: {
    fontSize: 11,
    color: '#6b7280',
    fontWeight: '500',
  },
  shopeeDescText: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
  },
  processedByText: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 4,
  },
  errorReasonText: {
    fontSize: 12,
    color: '#c62828',
    fontWeight: '600',
    marginTop: 4,
  },
  inlineLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  inlineLinkLabel: {
    fontSize: 13,
    color: '#4b5563',
  },
  inlineLinkValue: {
    fontSize: 13,
    color: '#1976d2',
    fontWeight: 'bold',
    textDecorationLine: 'underline',
  },
  dealposText: {
    fontSize: 12,
    fontWeight: '600',
  },
  rowActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 10,
  },
  rowActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    marginLeft: 8,
    minWidth: 92,
  },
  rowActionText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 12,
    marginLeft: 4,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  filterButtonActive: {
    backgroundColor: '#e0e7ff',
    borderColor: '#4f46e5',
  },
  filterButtonText: {
    marginLeft: 6,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#4b5563',
  },
  progressBanner: {
    backgroundColor: '#e3f2fd',
    borderColor: '#90caf9',
    borderWidth: 1,
    borderRadius: 8,
    marginHorizontal: 12,
    marginTop: 8,
    padding: 10,
  },
  progressBannerText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#1565c0',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#bbdefb',
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    backgroundColor: '#1976d2',
  },
  filterSectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#374151',
    marginBottom: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
    marginRight: 8,
    marginBottom: 8,
  },
  chipActive: {
    backgroundColor: '#e0e7ff',
    borderColor: '#4f46e5',
  },
  chipText: {
    fontSize: 12,
    color: '#4b5563',
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#4f46e5',
  },
});
