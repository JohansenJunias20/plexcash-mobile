import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';

import ApiService from '../../services/api';
import AppPicker from '../../components/AppPicker';
import { useAuth } from '../../context/AuthContext';
import { useAccess } from '../../context/AccessContext';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import IklanItemVariants from '../../components/ads/IklanItemVariants';
import IklanRiwayatModal, { RiwayatTarget } from '../../components/ads/IklanRiwayatModal';
import IklanGrafikModal, { GrafikTarget } from '../../components/ads/IklanGrafikModal';
import RentangTanggalModal, { MAX_RANGE_DAYS, diffDays, formatRentang } from '../../components/ads/RentangTanggalModal';

// Paritas dengan web: Server/view/Components/core/Ecommerce/IklanShopee/IklanShopee.tsx
// Baca: /get/shopee/ads/{balance,report,list,gms_detail}
// Aksi ubah (butuh backend v1.12.157+; backend lama membalas 404 -> pesan gagal tampil di dialog):
//   POST /post/shopee/ads/manual_ad_action        (jeda/lanjutkan/hentikan/hapus/ubah modal/ubah target ROAS iklan individual)
//   POST /post/shopee/ads/gms_campaign_action     (jeda/lanjutkan Iklan Produk Otomatis)
//   POST /post/shopee/ads/edit_gms_item_product_campaign (Hapus/Tambah produk di Iklan Produk Otomatis; route lama)
// Semua aksi lewat dialog konfirmasi yang menyebut nilai lama -> baru; aksi permanen butuh centang pengaman.

// Diagnosis corong Traffic -> CTR -> CVR. Aturan & ambang dihitung di backend
// (Server/API/ShopeeAdsDiagnosis.ts, backend v1.12.156+) dan dikirim bersama data; di sini hanya ditampilkan.
// Backend lama belum mengirim field ini: semua bagian diagnosis disembunyikan dengan sendirinya.
type DiagKey = 'traffic' | 'ctr' | 'cvr' | 'sedikit' | 'sehat';

interface DiagThresholds {
  min_ctr: number;
  min_cvr: number;
  min_impression: number;
  min_clicks: number;
}

interface DiagInfo {
  period_days?: number;
  short_period?: boolean;
  diagnosis_thresholds?: DiagThresholds;
}

interface Metrics {
  impression: number;
  clicks: number;
  ctr: number;
  expense: number;
  gmv: number;
  orders: number;
  items_sold?: number;
  roas: number;
  cvr?: number;
  aov?: number;
}

interface AdRow {
  id: number;
  name: string;
  type: string;
  placement: string;
  status_key: string;
  status: string;
  modal: string;
  // Field tambahan dari backend baru (aksi ubah iklan); backend lama tidak mengirimnya.
  budget_total?: number;
  bidding_method?: string;
  roas_target?: number | null;
  item_count: number;
  // Daftar produk iklan (maks 5) dan penanda "semua produk toko"; sudah dikirim backend, dipakai untuk daftar varian & tautan.
  all_products?: boolean;
  items?: { item_id: number; name: string; image?: string }[];
  metrics: Metrics;
  diagnosis?: DiagKey[];
}

interface GmsItemRow {
  item_id: number;
  name: string;
  is_deleted?: boolean;
  status?: string;
  // Diikutkan di iklan otomatis tetapi 0 tayangan pada periode ini.
  no_impression?: boolean;
  metrics: Metrics;
  diagnosis?: DiagKey[];
}

// ===== Aksi ubah iklan (cermin web; pagar status juga dicek ulang di backend API/ShopeeAdsActions.ts) =====
type ActionKind =
  | 'pause' | 'resume' | 'stop' | 'delete' | 'change_budget' | 'change_roas_target'
  | 'gms_pause' | 'gms_resume' | 'gms_roas' | 'gms_item_remove' | 'gms_item_add';

interface ActionDlg {
  kind: ActionKind;
  targetId: number; // campaign_id (iklan) atau item_id (produk otomatis)
  name: string;
  shopId: number;
  oldText: string;
  input: string;
  unlimited: boolean;
  ack: boolean;
  submitting: boolean;
  error: string;
}

const ACTION_META: Record<ActionKind, { title: string; confirm: string; permanent: boolean; done: string }> = {
  pause: { title: 'Jeda iklan?', confirm: 'Jeda iklan', permanent: false, done: 'dijeda' },
  resume: { title: 'Lanjutkan iklan?', confirm: 'Lanjutkan iklan', permanent: false, done: 'dilanjutkan' },
  stop: { title: 'Hentikan iklan secara permanen?', confirm: 'Hentikan permanen', permanent: true, done: 'dihentikan' },
  delete: { title: 'Hapus iklan secara permanen?', confirm: 'Hapus permanen', permanent: true, done: 'dihapus' },
  change_budget: { title: 'Ubah modal iklan', confirm: 'Simpan modal', permanent: false, done: 'diubah modalnya' },
  change_roas_target: { title: 'Ubah target ROAS', confirm: 'Simpan target ROAS', permanent: false, done: 'diubah target ROAS-nya' },
  gms_pause: { title: 'Jeda Iklan Produk Otomatis?', confirm: 'Jeda kampanye', permanent: false, done: 'dijeda' },
  gms_resume: { title: 'Lanjutkan Iklan Produk Otomatis?', confirm: 'Lanjutkan kampanye', permanent: false, done: 'dilanjutkan' },
  gms_roas: { title: 'Ubah target ROAS iklan otomatis', confirm: 'Simpan target ROAS', permanent: false, done: 'diubah target ROAS-nya' },
  gms_item_remove: { title: 'Hapus produk dari iklan otomatis?', confirm: 'Hapus produk', permanent: false, done: 'dihapus dari iklan otomatis' },
  gms_item_add: { title: 'Tambah produk ke iklan otomatis?', confirm: 'Tambah produk', permanent: false, done: 'ditambahkan ke iklan otomatis' },
};

// Parse angka isian ("6,5" / "25.000" / "Rp 25000") menjadi number; NaN bila tidak valid.
const parseNumberInput = (raw: string, allowDecimal: boolean): number => {
  let s = String(raw || '').replace(/[Rp\s]/gi, '');
  if (!s) return NaN;
  if (allowDecimal) {
    s = s.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  } else {
    s = s.replace(/[.,]/g, '');
    if (!/^\d+$/.test(s)) return NaN;
  }
  return Number(s);
};

// Kartu produk iklan otomatis ditampilkan bertahap (toko bisa punya ribuan produk; pencarian tetap mencakup semuanya).
const GMS_STEP = 50;

const adCanPause = (a: { status_key: string }) => a.status_key === 'ongoing';
const adCanResume = (a: { status_key: string }) => a.status_key === 'paused';
const adIsLive = (a: { status_key: string }) => ['ongoing', 'paused', 'scheduled'].includes(a.status_key);
const adCanDelete = (a: { status_key: string }) => ['closed', 'ended'].includes(a.status_key);

const ADMIN_EMAILS = ['johansen.junias17@gmail.com'];

interface GmsAdDetail extends DiagInfo {
  has_campaign: boolean;
  campaign: null | {
    id: number;
    name: string;
    status_key: string;
    status: string;
    selected_item_count: number;
    deleted_item_count: number;
    metrics: Metrics;
  };
  items: GmsItemRow[];
  idle_complete?: boolean;
}

interface AdReport {
  views: number;
  clicks: number;
  ctr: number;
  orders: number;
  items_sold: number;
  gmv: number;
  cost: number;
  roas: number;
  daily: { date: string; expense?: number; broad_gmv?: number; impression?: number; clicks?: number }[];
}

type PeriodKey = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

const PERIOD_OPTIONS: { key: Exclude<PeriodKey, 'custom'>; days: number; startAgo: number; endAgo: number; label: string }[] = [
  { key: 'today', days: 1, startAgo: 0, endAgo: 0, label: 'Hari Ini' },
  { key: 'yesterday', days: 1, startAgo: 1, endAgo: 1, label: 'Kemarin' },
  { key: '7d', days: 7, startAgo: 6, endAgo: 0, label: '7 Hari' },
  { key: '30d', days: 30, startAgo: 29, endAgo: 0, label: '30 Hari' },
];

const STATUS_FILTERS = [
  { key: 'all', label: 'Semua' },
  { key: 'ongoing', label: 'Berjalan' },
  { key: 'scheduled', label: 'Terjadwal' },
  { key: 'paused', label: 'Dijeda' },
  { key: 'ended', label: 'Berakhir' },
];

const STATUS_COLOR: Record<string, string> = {
  ongoing: '#16a34a',
  scheduled: '#0b5d9e',
  paused: '#d97706',
  closed: '#6b7280',
  ended: '#6b7280',
};

const EMPTY_REPORT: AdReport = {
  views: 0, clicks: 0, ctr: 0, orders: 0, items_sold: 0, gmv: 0, cost: 0, roas: 0, daily: [],
};

const rupiah = (n: number) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
const num = (n: number) => (Number(n) || 0).toLocaleString('id-ID');
const dec = (n: number) =>
  (Number(n) || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (ratio: number) => `${dec((Number(ratio) || 0) * 100)}%`;

// Urutan, warna dan penjelasan lencana diagnosis (sama dengan web).
const DIAG_ORDER: DiagKey[] = ['traffic', 'ctr', 'cvr', 'sedikit', 'sehat'];
const DIAG_META: Record<DiagKey, { label: string; color: string; bg: string; hint: string }> = {
  traffic: { label: 'Traffic rendah', color: '#1565c0', bg: '#e3f2fd', hint: 'Iklan terlalu jarang dilihat. Butuh traffic: iklan, campaign, video atau live.' },
  ctr: { label: 'CTR rendah', color: '#e65100', bg: '#fff3e0', hint: 'Sudah dilihat tetapi jarang diklik. Periksa foto cover, judul, dan harga dibanding pesaing.' },
  cvr: { label: 'CVR rendah', color: '#c62828', bg: '#ffebee', hint: 'Diklik tetapi jarang dibeli. Periksa harga, variasi/stok, rating, dan deskripsi.' },
  sedikit: { label: 'Data klik sedikit', color: '#616161', bg: '#f5f5f5', hint: 'CTR bagus tetapi klik belum cukup untuk menilai CVR.' },
  sehat: { label: 'Sehat', color: '#2e7d32', bg: '#f1f8e9', hint: 'Traffic, CTR dan CVR sesuai patokan.' },
};

const cvrOf = (m: Metrics): number =>
  typeof m.cvr === 'number' ? m.cvr : (m.clicks || 0) > 0 ? (m.orders || 0) / m.clicks : 0;
const aovOf = (m: Metrics): number =>
  typeof m.aov === 'number' ? m.aov : (m.orders || 0) > 0 ? (m.gmv || 0) / m.orders : 0;

const countDiag = (rows: { diagnosis?: DiagKey[] }[]): Record<DiagKey, number> => {
  const out: Record<DiagKey, number> = { traffic: 0, ctr: 0, cvr: 0, sedikit: 0, sehat: 0 };
  rows.forEach((r) => (r.diagnosis || []).forEach((k) => { if (k in out) out[k] += 1; }));
  return out;
};

// Legenda rumus + ambang (dari backend, jadi selalu sama dengan perhitungan).
const diagLegendText = (info?: DiagInfo | null): string => {
  const t = info?.diagnosis_thresholds;
  if (!t) return 'CTR = klik ÷ tayangan. CVR = pesanan ÷ klik.';
  return (
    `CTR = klik ÷ tayangan (patokan ≥ ${num(t.min_ctr * 100)}%). ` +
    `CVR = pesanan ÷ klik (patokan ≥ ${num(t.min_cvr * 100)}%, barang mahal wajar lebih rendah). ` +
    `Periode ${info?.period_days || 1} hari: traffic rendah bila tayangan < ${num(t.min_impression)}; ` +
    `CVR dinilai bila klik ≥ ${num(t.min_clicks)}.` +
    (info?.short_period ? ' Periode pendek: diagnosis kurang akurat, pakai 7 atau 30 hari.' : '')
  );
};

type SortKey = 'expense' | 'impression' | 'clicks' | 'ctr' | 'orders' | 'cvr' | 'gmv' | 'roas';
const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'expense', label: 'Biaya' },
  { key: 'impression', label: 'Dilihat' },
  { key: 'clicks', label: 'Klik' },
  { key: 'ctr', label: 'CTR' },
  { key: 'orders', label: 'Konversi' },
  { key: 'cvr', label: 'CVR' },
  { key: 'gmv', label: 'Penjualan' },
  { key: 'roas', label: 'ROAS' },
];
const sortValue = (m: Metrics | undefined, key: SortKey): number => {
  if (!m) return 0;
  if (key === 'cvr') return cvrOf(m);
  return Number((m as any)[key]) || 0;
};

// Tanggal GMT+7 (sama dengan web) agar "Hari Ini" tidak bergeser mengikuti zona waktu HP.
const getGmt7DateStr = (daysAgo = 0): string => {
  const now = new Date();
  const gmt7 = new Date(now.getTime() + (7 * 60 + now.getTimezoneOffset()) * 60000);
  gmt7.setDate(gmt7.getDate() - daysAgo);
  const y = gmt7.getFullYear();
  const m = String(gmt7.getMonth() + 1).padStart(2, '0');
  const d = String(gmt7.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const isAdsAuthExpired = (msg: string) => {
  const m = String(msg || '').toLowerCase();
  return (
    m.includes('refresh_token_expired') || m.includes('refresh token not found') ||
    m.includes('shop_id not found for ads') || m.includes('refresh token or shop_id is wrong') ||
    m.includes('illegalaccesstoken') || m.includes('ads_expired')
  );
};

// ApiService.get mengembalikan JSON apa adanya (termasuk {status:false,message} dari HTTP 500) atau teks.
const unwrap = (res: any, fallback: string) => {
  if (!res || typeof res !== 'object' || !res.status) {
    throw new Error((res && typeof res === 'object' && res.message) || fallback);
  }
  return res.data;
};

export default function IklanShopeeScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { access, role } = useAccess();
  // Tombol aksi ubah hanya untuk akun berizin update (backend tetap memeriksa ulang: izin update + menu iklan_shopee).
  const isAdminRole = ADMIN_EMAILS.includes(((user as any)?.email || '').toLowerCase()) || role === 'admin';
  const canEdit = isAdminRole || !(access as any)?.actions || !!(access as any).actions.update;

  const [actionDlg, setActionDlg] = useState<ActionDlg | null>(null);
  const [notice, setNotice] = useState('');
  const [riwayat, setRiwayat] = useState<RiwayatTarget | null>(null);
  const [grafik, setGrafik] = useState<GrafikTarget | null>(null);

  const [shops, setShops] = useState<any[]>([]);
  const [shopId, setShopId] = useState<number>(0);
  const [periodKey, setPeriodKey] = useState<PeriodKey>('today');
  // Rentang bebas dari kalender (periodKey 'custom'); maks. 30 hari (batas Shopee Ads).
  const [customStart, setCustomStart] = useState(() => getGmt7DateStr(6));
  const [customEnd, setCustomEnd] = useState(() => getGmt7DateStr(0));
  const [rangeOpen, setRangeOpen] = useState(false);
  const [tab, setTab] = useState<'manual' | 'gms'>('manual');

  const [loading, setLoading] = useState(false);
  const [saldo, setSaldo] = useState(0);
  const [report, setReport] = useState<AdReport>(EMPTY_REPORT);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);

  const [adList, setAdList] = useState<AdRow[]>([]);
  const [adListLoading, setAdListLoading] = useState(false);
  const [adListError, setAdListError] = useState('');
  const [gms, setGms] = useState<GmsAdDetail | null>(null);
  const [gmsLoading, setGmsLoading] = useState(false);
  const [gmsError, setGmsError] = useState('');

  const [adInfo, setAdInfo] = useState<DiagInfo | null>(null);
  const [adDiagFilter, setAdDiagFilter] = useState<DiagKey | ''>('');
  const [gmsDiagFilter, setGmsDiagFilter] = useState<DiagKey | ''>('');
  const [sortKey, setSortKey] = useState<SortKey>('expense');

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [gmsLimit, setGmsLimit] = useState(GMS_STEP);

  // Aturan 35: tiap jenis permintaan punya penjaga sendiri agar respons toko/periode lama tidak menimpa yang baru.
  const reportGuard = useRequestGuard();
  const listGuard = useRequestGuard();
  const gmsGuard = useRequestGuard();
  const actionGuard = useRequestGuard();

  const period = useMemo(() => {
    if (periodKey === 'custom') {
      return {
        key: 'custom' as const,
        days: Math.min(MAX_RANGE_DAYS, Math.max(1, diffDays(customStart, customEnd) + 1)),
        start: customStart,
        end: customEnd,
      };
    }
    const p = PERIOD_OPTIONS.find((o) => o.key === periodKey) || PERIOD_OPTIONS[0];
    return { key: p.key, days: p.days, start: getGmt7DateStr(p.startAgo), end: getGmt7DateStr(p.endAgo) };
  }, [periodKey, customStart, customEnd]);

  const resetData = useCallback(() => {
    reportGuard.invalidate();
    listGuard.invalidate();
    gmsGuard.invalidate();
    // Aksi ubah yang masih berjalan untuk toko lama tidak boleh menyentuh state toko baru (aturan 35).
    actionGuard.invalidate();
    setActionDlg(null);
    setRiwayat(null);
    setGrafik(null);
    setNotice('');
    setSaldo(0);
    setReport(EMPTY_REPORT);
    setError('');
    setExpired(false);
    setAdList([]);
    setAdInfo(null);
    setAdDiagFilter('');
    setGmsDiagFilter('');
    setAdListError('');
    setAdListLoading(false);
    setGms(null);
    setGmsError('');
    setGmsLoading(false);
    setLoading(false);
  }, [reportGuard, listGuard, gmsGuard, actionGuard]);

  // Daftar toko Shopee
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await ApiService.get('/get/ecommerce');
        if (cancelled || !res?.status) return;
        const all: any[] = (res.data || []).filter((s: any) => !s.status || s.status === 'APPROVED');
        const shopee = all.filter(
          (s) => String(s.platform || '').toUpperCase() === 'SHOPEE' || Number(s.id_platform) === 1
        );
        const list = shopee.length > 0 ? shopee : all;
        setShops(list);
        if (list.length > 0) setShopId(Number(list[0].id));
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Gagal memuat daftar toko');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchAdList = useCallback(
    async (id: number, days: number, start: string, end: string) => {
      const requestId = listGuard.begin();
      setAdListLoading(true);
      setAdListError('');
      setAdList([]);
      setAdInfo(null);
      try {
        const res = await ApiService.get(
          `/get/shopee/ads/list?id_ecommerce=${id}&days=${days}&start_date=${start}&end_date=${end}`
        );
        if (!listGuard.isCurrent(requestId)) return;
        const data = unwrap(res, 'Gagal memuat daftar iklan');
        setAdList(Array.isArray(data?.response) ? data.response : []);
        setAdInfo(data?.diagnosis_thresholds
          ? { period_days: data.period_days, short_period: !!data.short_period, diagnosis_thresholds: data.diagnosis_thresholds }
          : null);
      } catch (e: any) {
        if (!listGuard.isCurrent(requestId)) return;
        setAdListError(String(e?.message || e));
      } finally {
        if (listGuard.isCurrent(requestId)) setAdListLoading(false);
      }
    },
    [listGuard]
  );

  const fetchGms = useCallback(
    async (id: number, days: number, start: string, end: string) => {
      const requestId = gmsGuard.begin();
      setGmsLoading(true);
      setGmsError('');
      setGms(null);
      try {
        const res = await ApiService.get(
          `/get/shopee/ads/gms_detail?id_ecommerce=${id}&days=${days}&start_date=${start}&end_date=${end}&include_idle=1`
        );
        if (!gmsGuard.isCurrent(requestId)) return;
        const data = unwrap(res, 'Gagal memuat iklan produk otomatis');
        setGms(data || { has_campaign: false, campaign: null, items: [] });
      } catch (e: any) {
        if (!gmsGuard.isCurrent(requestId)) return;
        setGmsError(String(e?.message || e));
      } finally {
        if (gmsGuard.isCurrent(requestId)) setGmsLoading(false);
      }
    },
    [gmsGuard]
  );

  const fetchAll = useCallback(async () => {
    if (!shopId) return;
    const { start, end } = period;
    const requestId = reportGuard.begin();
    setLoading(true);
    setError('');
    setExpired(false);
    try {
      // Saldo diambil lebih dulu supaya refresh token Iklan selesai sebelum permintaan paralel lain (sama dengan web).
      const balanceRes = await ApiService.get(`/get/shopee/ads/balance?id_ecommerce=${shopId}`);
      if (!reportGuard.isCurrent(requestId)) return;

      fetchAdList(shopId, period.days, start, end);
      fetchGms(shopId, period.days, start, end);

      const balance = unwrap(balanceRes, 'Gagal memuat saldo iklan');
      const resp = balance?.response;
      setSaldo(Number(resp?.total_balance ?? resp?.balance ?? 0) || 0);

      const reportRes = await ApiService.get(
        `/get/shopee/ads/report?start_date=${start}&end_date=${end}&id_ecommerce=${shopId}`
      );
      if (!reportGuard.isCurrent(requestId)) return;
      const data = unwrap(reportRes, 'Gagal memuat laporan iklan');
      if (data?.error) throw new Error(data.message || String(data.error));
      setReport({ ...EMPTY_REPORT, ...data, daily: Array.isArray(data?.daily) ? data.daily : [] });
    } catch (e: any) {
      if (!reportGuard.isCurrent(requestId)) return;
      const msg = String(e?.message || e);
      if (isAdsAuthExpired(msg)) setExpired(true);
      else setError(msg);
    } finally {
      if (reportGuard.isCurrent(requestId)) setLoading(false);
    }
  }, [shopId, period, reportGuard, fetchAdList, fetchGms]);

  // ===== Aksi ubah iklan: dialog konfirmasi -> kirim -> perbarui baris tanpa muat ulang =====
  const openAction = useCallback(
    (kind: ActionKind, targetId: number, name: string, oldText: string, input = '') => {
      if (!shopId) return;
      setNotice('');
      setActionDlg({ kind, targetId, name, shopId, oldText, input, unlimited: false, ack: false, submitting: false, error: '' });
    },
    [shopId]
  );

  const closeAction = useCallback(() => {
    setActionDlg((d) => (d && !d.submitting ? null : d));
  }, []);

  const patchAction = useCallback((patch: Partial<ActionDlg>) => {
    setActionDlg((d) => (d ? { ...d, ...patch, error: '' } : d));
  }, []);

  // Dialog Ubah Target ROAS (otomatis): tampilkan target terakhir tercatat + sebelumnya dari Riwayat (campaign_id=0).
  const roasLamaGuard = useRequestGuard();
  const muatTargetRoasLamaGms = useCallback(async (roasAktual: string) => {
    if (!shopId) return;
    const requestId = roasLamaGuard.begin();
    try {
      const res = await ApiService.get(`/get/shopee/ads/riwayat?id_ecommerce=${shopId}&campaign_id=0&limit=100`);
      if (!roasLamaGuard.isCurrent(requestId) || !res?.status) return;
      const tampil = (v: string | null | undefined) => (v == null ? '-' : v === 'Otomatis' ? 'Tanpa target (Auto Bidding)' : String(v).replace('.', ','));
      const daftar: any[] = (res.data?.rows || []).filter((r: any) => r.field === 'target_roas');
      if (!daftar.length) return;
      const [terakhir, sebelumnya] = daftar;
      const tgl = new Date(Number(terakhir.waktu_ms)).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      let teks = `Target ROAS terakhir tercatat: ${tampil(terakhir.nilai_baru)} (${tgl}${terakhir.sumber === 'shopee' ? ', terdeteksi di Shopee' : ', lewat PlexSeller'}).`;
      if (terakhir.nilai_lama != null) teks += ` Sebelumnya: ${tampil(terakhir.nilai_lama)}.`;
      else if (sebelumnya) teks += ` Sebelumnya: ${tampil(sebelumnya.nilai_baru)}.`;
      teks += ' Perubahan target yang dibuat langsung di Seller Centre tidak bisa dibaca Shopee.' + roasAktual;
      setActionDlg((d) => (d && d.kind === 'gms_roas' && d.shopId === shopId ? { ...d, oldText: teks } : d));
    } catch {
      /* biarkan teks bawaan */
    }
  }, [shopId, roasLamaGuard]);

  const submitAction = useCallback(async () => {
    const dlg = actionDlg;
    if (!dlg || dlg.submitting) return;
    const meta = ACTION_META[dlg.kind];
    const fail = (error: string) => setActionDlg({ ...dlg, error });
    if (meta.permanent && !dlg.ack) return fail('Centang pernyataan di atas terlebih dahulu.');

    let url = '/post/shopee/ads/manual_ad_action';
    const body: any = { id_ecommerce: dlg.shopId };
    if (dlg.kind === 'gms_pause' || dlg.kind === 'gms_resume') {
      url = '/post/shopee/ads/gms_campaign_action';
      body.campaign_id = dlg.targetId;
      body.edit_action = dlg.kind === 'gms_pause' ? 'pause' : 'resume';
    } else if (dlg.kind === 'gms_roas') {
      url = '/post/shopee/ads/gms_campaign_action';
      body.campaign_id = dlg.targetId;
      body.edit_action = 'change_roas_target';
      if (dlg.unlimited) {
        body.roas_target = 0; // 0 = tanpa target (Auto Bidding)
      } else {
        const n = parseNumberInput(dlg.input, true);
        if (!Number.isFinite(n) || n < 1 || n > 100) return fail('Target ROAS harus berupa angka antara 1 dan 100.');
        body.roas_target = n;
      }
    } else if (dlg.kind === 'gms_item_remove' || dlg.kind === 'gms_item_add') {
      url = '/post/shopee/ads/edit_gms_item_product_campaign';
      const cid = Number(gms?.campaign?.id) || 0;
      if (cid > 0) body.campaign_id = cid;
      body.edit_action = dlg.kind === 'gms_item_remove' ? 'remove' : 'add';
      body.item_id_list = [dlg.targetId];
      body.item_names = [dlg.name]; // hanya untuk Riwayat Pengaturan
    } else {
      body.campaign_id = dlg.targetId;
      body.edit_action = dlg.kind;
      if (dlg.kind === 'change_budget') {
        if (dlg.unlimited) {
          body.unlimited = true;
        } else {
          const n = parseNumberInput(dlg.input, false);
          if (!(n > 0)) return fail('Isi modal dengan angka rupiah lebih dari 0, atau pilih Tak Terbatas.');
          body.budget = n;
        }
      }
      if (dlg.kind === 'change_roas_target') {
        const n = parseNumberInput(dlg.input, true);
        if (!Number.isFinite(n) || n < 1 || n > 100) return fail('Target ROAS harus berupa angka antara 1 dan 100.');
        body.roas_target = n;
      }
    }

    // Aturan 35: pindah toko saat aksi berjalan -> resetData() meng-invalidate penjaga ini dan hasil lama diabaikan.
    const requestId = actionGuard.begin();
    setActionDlg({ ...dlg, submitting: true, error: '' });
    try {
      const res = await ApiService.post(url, body);
      if (!actionGuard.isCurrent(requestId)) return;
      if (!res || typeof res !== 'object' || !res.status || res.data?.error) {
        throw new Error(
          (res && typeof res === 'object' && (res.message || res.data?.message || res.data?.error)) ||
            'Gagal mengubah iklan di Shopee'
        );
      }
      const data = res.data || {};
      const verifiedNote =
        data.verified === false
          ? ' Shopee menerima perubahan, tetapi statusnya belum terbaca; tarik layar untuk memuat ulang beberapa detik lagi.'
          : '';
      setNotice(
        data.no_change
          ? `"${dlg.name}" sudah dalam kondisi tersebut (tidak ada yang diubah).`
          : `"${dlg.name}" berhasil ${meta.done}.${verifiedNote}`
      );

      if (dlg.kind === 'gms_pause' || dlg.kind === 'gms_resume') {
        const statusKey: string = data.status_key || (dlg.kind === 'gms_pause' ? 'paused' : 'ongoing');
        setGms((prev) =>
          prev && prev.campaign
            ? {
                ...prev,
                campaign: {
                  ...prev.campaign,
                  status_key: statusKey,
                  status: statusKey === 'paused' ? 'Dijeda' : statusKey === 'ongoing' ? 'Berjalan' : prev.campaign.status,
                },
              }
            : prev
        );
      } else if (dlg.kind === 'gms_item_remove' || dlg.kind === 'gms_item_add') {
        const nextDeleted = dlg.kind === 'gms_item_remove';
        setGms((prev) => {
          if (!prev || !prev.campaign) return prev;
          const existing = prev.items.find((x) => x.item_id === dlg.targetId);
          const changed = Boolean(existing?.is_deleted) !== nextDeleted;
          const m = existing?.metrics;
          const hasActivity = Boolean(m && ((m.impression || 0) > 0 || (m.clicks || 0) > 0 || (m.expense || 0) > 0));
          return {
            ...prev,
            campaign: changed
              ? {
                  ...prev.campaign,
                  deleted_item_count: Math.max(0, (prev.campaign.deleted_item_count || 0) + (nextDeleted ? 1 : -1)),
                  // Angka Shopee hanya menghitung produk yang punya aktivitas iklan.
                  selected_item_count: hasActivity
                    ? Math.max(0, (prev.campaign.selected_item_count || 0) + (nextDeleted ? -1 : 1))
                    : prev.campaign.selected_item_count,
                }
              : prev.campaign,
            items: prev.items.map((x) =>
              x.item_id === dlg.targetId
                ? {
                    ...x,
                    is_deleted: nextDeleted,
                    status: nextDeleted ? 'Terhapus' : hasActivity ? 'Aktif' : 'Belum tayang',
                    no_impression: !nextDeleted && !hasActivity,
                    diagnosis: nextDeleted ? [] : x.diagnosis,
                  }
                : x
            ),
          };
        });
      } else if (dlg.kind === 'gms_roas') {
        // Target ROAS aktif kampanye otomatis tidak terbaca dari Shopee; tidak ada baris yang perlu diperbarui (riwayat dicatat backend).
      } else if (dlg.kind === 'delete') {
        setAdList((prev) => prev.filter((a) => a.id !== dlg.targetId));
      } else {
        const ad = data.ad || {};
        setAdList((prev) =>
          prev.map((a) =>
            a.id !== dlg.targetId
              ? a
              : {
                  ...a,
                  status_key: ad.status_key || a.status_key,
                  status: ad.status || a.status,
                  modal: ad.modal ?? a.modal,
                  budget_total: ad.budget_total ?? a.budget_total,
                  roas_target: ad.roas_target !== undefined ? ad.roas_target : a.roas_target,
                }
          )
        );
      }
      setActionDlg(null);
    } catch (e: any) {
      if (!actionGuard.isCurrent(requestId)) return;
      let msg = String(e?.message || e);
      if (msg === 'Unauthorized') msg = 'Akun ini tidak punya izin mengubah iklan (butuh izin ubah/update dan menu Iklan Shopee).';
      if (isAdsAuthExpired(msg)) setExpired(true);
      setActionDlg((d) => (d ? { ...d, submitting: false, error: msg } : d));
    }
  }, [actionDlg, actionGuard, gms]);

  useEffect(() => {
    setGmsLimit(GMS_STEP);
  }, [shopId, periodKey, customStart, customEnd, search, gmsDiagFilter]);

  // Ganti toko / periode: kosongkan data lama lalu muat ulang.
  useEffect(() => {
    resetData();
    fetchAll();
  }, [shopId, periodKey, customStart, customEnd]); // eslint-disable-line react-hooks/exhaustive-deps

  // Daftar sesudah filter status + pencarian (hitungan lencana diagnosis diambil dari sini, sebelum filter diagnosis).
  const baseAds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return adList
      .filter((a) => statusFilter === 'all' || a.status_key === statusFilter)
      .filter((a) => !q || String(a.name || '').toLowerCase().includes(q));
  }, [adList, statusFilter, search]);

  const filteredAds = useMemo(
    () =>
      baseAds
        .filter((a) => !adDiagFilter || (a.diagnosis || []).includes(adDiagFilter))
        .sort((a, b) => sortValue(b.metrics, sortKey) - sortValue(a.metrics, sortKey) || (b.metrics?.expense || 0) - (a.metrics?.expense || 0)),
    [baseAds, adDiagFilter, sortKey]
  );

  const baseGmsItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (gms?.items || []).filter(
      (i) => !q || String(i.name || '').toLowerCase().includes(q) || String(i.item_id).includes(q)
    );
  }, [gms, search]);

  const gmsItems = useMemo(
    () =>
      baseGmsItems
        .filter((i) => !gmsDiagFilter || (i.diagnosis || []).includes(gmsDiagFilter))
        .sort((a, b) => sortValue(b.metrics, sortKey) - sortValue(a.metrics, sortKey) || (b.metrics?.expense || 0) - (a.metrics?.expense || 0)),
    [baseGmsItems, gmsDiagFilter, sortKey]
  );

  const adDiagCounts = useMemo(() => countDiag(baseAds), [baseAds]);
  const gmsDiagCounts = useMemo(() => countDiag(baseGmsItems), [baseGmsItems]);
  const hasAdDiagnosis = useMemo(() => adList.some((a) => Array.isArray(a.diagnosis)), [adList]);
  const hasGmsDiagnosis = useMemo(() => (gms?.items || []).some((i) => Array.isArray(i.diagnosis)), [gms]);

  // Total corong semua iklan individual (jumlah metrik per iklan yang berjalan / punya tayangan).
  const adTotals = useMemo<Metrics>(() => {
    const t: Metrics = { impression: 0, clicks: 0, ctr: 0, expense: 0, gmv: 0, orders: 0, roas: 0 };
    adList
      .filter((a) => a.status_key === 'ongoing' || (a.metrics?.impression || 0) > 0)
      .forEach((a) => {
        t.impression += a.metrics?.impression || 0;
        t.clicks += a.metrics?.clicks || 0;
        t.orders += a.metrics?.orders || 0;
        t.gmv += a.metrics?.gmv || 0;
        t.expense += a.metrics?.expense || 0;
      });
    t.ctr = t.impression > 0 ? t.clicks / t.impression : 0;
    return t;
  }, [adList]);

  const renderStat = (label: string, value: string, tone?: string) => (
    <View style={styles.statBox} key={label}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );

  const renderMetricRow = (m: Metrics, withSold = false) => (
    <View style={styles.metricGrid}>
      {[
        ['Biaya', rupiah(m.expense)],
        ['Penjualan', rupiah(m.gmv)],
        ['ROAS', dec(m.roas)],
        ['Dilihat', num(m.impression)],
        ['Klik', num(m.clicks)],
        ['CTR', pct(m.ctr)],
        ['Konversi', num(m.orders)],
        ['CVR', pct(cvrOf(m))],
        ['Nilai/Pesanan', aovOf(m) > 0 ? rupiah(aovOf(m)) : '-'],
        ...(withSold ? [['Terjual', num(m.items_sold || 0)]] : []),
      ].map(([k, v]) => (
        <View key={k} style={styles.metricCell}>
          <Text style={styles.metricKey}>{k}</Text>
          <Text style={styles.metricVal} numberOfLines={1}>{v}</Text>
        </View>
      ))}
    </View>
  );

  // Lencana diagnosis per produk/iklan.
  const renderDiagBadges = (diagnosis?: DiagKey[]) => {
    if (!diagnosis || diagnosis.length === 0) return null;
    return (
      <View style={styles.diagBadgeRow}>
        {diagnosis.map((k) => {
          const meta = DIAG_META[k];
          if (!meta) return null;
          return (
            <View key={k} style={[styles.diagBadge, { backgroundColor: meta.bg, borderColor: meta.color + '55' }]}>
              <Text style={[styles.diagBadgeText, { color: meta.color }]}>{meta.label}</Text>
            </View>
          );
        })}
      </View>
    );
  };

  // Corong Traffic -> CTR -> CVR (warna hijau/merah menurut patokan dari backend: CTR >= 3%, CVR >= 5%).
  const renderFunnel = (title: string, m: Metrics, info: DiagInfo | null) => {
    const t = info?.diagnosis_thresholds;
    const days = info?.period_days || 1;
    const ctr = m.impression > 0 ? m.clicks / m.impression : 0;
    const cvr = cvrOf(m);
    const aov = aovOf(m);
    const ok = '#2e7d32';
    const bad = '#c62828';
    const steps = [
      {
        key: 'traffic', label: '1. Traffic (Dilihat)', value: num(m.impression),
        sub: `≈ ${num(Math.round(m.impression / days))} / hari`,
        color: t ? (m.impression >= t.min_impression ? ok : bad) : '#111827',
      },
      {
        key: 'ctr', label: '2. CTR (klik ÷ tayangan)', value: pct(ctr),
        sub: `${num(m.clicks)} klik • patokan ≥ ${num((t?.min_ctr ?? 0.03) * 100)}%`,
        color: ctr >= (t?.min_ctr ?? 0.03) ? ok : bad,
      },
      {
        key: 'cvr', label: '3. CVR (pesanan ÷ klik)', value: pct(cvr),
        sub: `${num(m.orders)} pesanan • ${aov > 0 ? `${rupiah(aov)}/pesanan` : 'belum ada pesanan'}`,
        color: cvr >= (t?.min_cvr ?? 0.05) ? ok : bad,
      },
    ];
    return (
      <View style={styles.funnelBox}>
        <Text style={styles.funnelTitle}>{title}</Text>
        {steps.map((s) => (
          <View key={s.key} style={[styles.funnelStep, { borderLeftColor: s.color }]}>
            <Text style={styles.funnelLabel}>{s.label}</Text>
            <Text style={[styles.funnelValue, { color: s.color }]}>{s.value}</Text>
            <Text style={styles.funnelSub}>{s.sub}</Text>
          </View>
        ))}
      </View>
    );
  };

  // Ringkasan jumlah per lencana diagnosis (ketuk untuk memfilter) + legenda rumus/ambang.
  const renderDiagFilter = (
    counts: Record<DiagKey, number>,
    selected: DiagKey | '',
    onSelect: (k: DiagKey | '') => void,
    info: DiagInfo | null
  ) => (
    <View style={{ marginBottom: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
        <TouchableOpacity
          style={[styles.filterBtn, selected === '' && styles.filterBtnActive]}
          onPress={() => onSelect('')}
        >
          <Text style={[styles.filterText, selected === '' && styles.filterTextActive]}>Tanpa filter</Text>
        </TouchableOpacity>
        {DIAG_ORDER.map((k) => {
          const meta = DIAG_META[k];
          const isSel = selected === k;
          return (
            <TouchableOpacity
              key={k}
              style={[styles.filterBtn, { borderColor: meta.color + '88' }, isSel && { backgroundColor: meta.color, borderColor: meta.color }]}
              onPress={() => onSelect(isSel ? '' : k)}
            >
              <Text style={[styles.filterText, { color: meta.color }, isSel && styles.filterTextActive]}>
                {`${meta.label} (${counts[k]})`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <Text style={styles.legendText}>{diagLegendText(info)}</Text>
    </View>
  );

  // Pilihan urutan (mirip urut per kolom di website).
  const renderSortChips = () => (
    <View style={{ marginBottom: 8 }}>
      <Text style={styles.sortLabel}>Urutkan (terbesar dulu):</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {SORT_OPTIONS.map((o) => (
          <TouchableOpacity
            key={o.key}
            style={[styles.filterBtn, sortKey === o.key && styles.filterBtnActive]}
            onPress={() => setSortKey(o.key)}
          >
            <Text style={[styles.filterText, sortKey === o.key && styles.filterTextActive]}>{o.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  const statusChip = (key: string, label: string) => (
    <View style={[styles.chip, { backgroundColor: (STATUS_COLOR[key] || '#6b7280') + '22' }]}>
      <Text style={[styles.chipText, { color: STATUS_COLOR[key] || '#6b7280' }]}>{label}</Text>
    </View>
  );

  // Tombol aksi kecil (sama gaya dengan chip filter).
  const actBtn = (label: string, onPress: () => void, tone: 'default' | 'primary' | 'danger' = 'default') => (
    <TouchableOpacity
      key={label}
      style={[styles.actBtn, tone === 'primary' && styles.actBtnPrimary, tone === 'danger' && styles.actBtnDanger]}
      onPress={onPress}
    >
      <Text style={[styles.actBtnText, tone === 'primary' && { color: '#4f46e5' }, tone === 'danger' && { color: '#b91c1c' }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  // Aksi per iklan individual sesuai status (cermin web): Jeda/Lanjutkan, Ubah Modal, Target ROAS, Hentikan, Hapus.
  const renderAdActions = (ad: AdRow) => {
    const riwayatBtn = actBtn('Riwayat', () => setRiwayat({ shopId, campaignId: ad.id, judul: ad.name }));
    if (!canEdit) return <View style={styles.actionRow}>{riwayatBtn}</View>;
    const btns: React.ReactNode[] = [];
    if (adCanPause(ad)) btns.push(actBtn('Jeda', () => openAction('pause', ad.id, ad.name, `Status: ${ad.status}`)));
    if (adCanResume(ad)) btns.push(actBtn('Lanjutkan', () => openAction('resume', ad.id, ad.name, `Status: ${ad.status}`), 'primary'));
    if (adIsLive(ad)) {
      btns.push(
        actBtn('Ubah Modal', () =>
          openAction('change_budget', ad.id, ad.name, `Modal sekarang: ${ad.modal}`, (ad.budget_total || 0) > 0 ? String(ad.budget_total) : '')
        )
      );
      if (typeof ad.roas_target === 'number') {
        btns.push(
          actBtn('Target ROAS', () =>
            openAction('change_roas_target', ad.id, ad.name, `Target ROAS sekarang: ${dec(ad.roas_target as number)}`, String(ad.roas_target).replace('.', ','))
          )
        );
      }
      btns.push(actBtn('Hentikan', () => openAction('stop', ad.id, ad.name, `Status: ${ad.status}`), 'danger'));
    }
    if (adCanDelete(ad)) btns.push(actBtn('Hapus', () => openAction('delete', ad.id, ad.name, `Status: ${ad.status}`), 'danger'));
    btns.push(riwayatBtn);
    return <View style={styles.actionRow}>{btns}</View>;
  };

  // Teks perubahan di dialog konfirmasi (nilai lama -> baru).
  const dialogChangeText = (d: ActionDlg): string => {
    switch (d.kind) {
      case 'pause': return 'Status: Berjalan → Dijeda. Iklan berhenti tayang dan biaya berhenti terpakai sampai dilanjutkan.';
      case 'resume': return 'Status: Dijeda → Berjalan. Iklan tayang lagi dan biaya iklan mulai terpakai kembali.';
      case 'stop': return 'Status: → Dihentikan. Iklan berhenti tayang dan TIDAK bisa dilanjutkan lagi (harus membuat iklan baru).';
      case 'delete': return 'Iklan dihapus dari daftar dan TIDAK bisa dikembalikan.';
      case 'change_budget': {
        const n = parseNumberInput(d.input, false);
        return `${d.oldText} → ${d.unlimited ? 'Tak Terbatas' : n > 0 ? rupiah(n) : '(isi angka)'}. Modal berpengaruh ke jumlah biaya yang boleh terpakai.`;
      }
      case 'change_roas_target': {
        const n = parseNumberInput(d.input, true);
        return `${d.oldText} → ${Number.isFinite(n) ? dec(n) : '(isi angka)'}. Shopee akan belajar ulang untuk target baru; hindari mengubah lebih dari sekali dalam 7 hari.`;
      }
      case 'gms_roas': {
        const n = parseNumberInput(d.input, true);
        const baru = d.unlimited ? 'Tanpa target (Auto Bidding)' : Number.isFinite(n) ? dec(n) : '(isi angka)';
        return `${d.oldText} Target baru: ${baru}. Shopee akan belajar ulang untuk target baru; mengubah lebih dari 2 kali dalam seminggu, atau memasang target di atas rekomendasi Shopee, mematikan Proteksi ROAS.`;
      }
      case 'gms_pause': return 'Status: Berjalan → Dijeda. Seluruh produk di Iklan Produk Otomatis berhenti tayang dan biaya berhenti terpakai sampai dilanjutkan.';
      case 'gms_resume': return 'Status: Dijeda → Berjalan. Iklan Produk Otomatis tayang lagi dan biaya iklan mulai terpakai kembali.';
      case 'gms_item_remove': return `${d.oldText} → Terhapus. Produk dikeluarkan dari Iklan Produk Otomatis (tidak lagi diiklankan); bisa ditambahkan kembali lewat tombol Tambah.`;
      case 'gms_item_add': return `${d.oldText} → Aktif. Produk dimasukkan kembali ke Iklan Produk Otomatis dan mulai diiklankan.`;
      default: return '';
    }
  };

  const dailyRows = period.days > 1 ? [...report.daily].sort((a, b) => String(b.date).localeCompare(String(a.date))) : [];

  return (
    <SafeAreaView style={[styles.container, { paddingTop: insets.top }]} edges={['bottom', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.dispatch(DrawerActions.toggleDrawer())} style={styles.menuBtn}>
          <Ionicons name="menu" size={26} color="#1f2937" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Iklan Shopee</Text>
        <TouchableOpacity
          style={{ width: 40, alignItems: 'center' }}
          accessibilityLabel="Riwayat Pengaturan"
          disabled={!shopId}
          onPress={() => setRiwayat({ shopId, campaignId: null, judul: 'Semua iklan toko ini' })}
        >
          <Ionicons name="time-outline" size={24} color="#1f2937" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchAll} />}
      >
        <View style={styles.card}>
          <Text style={styles.label}>Toko</Text>
          <View style={styles.pickerContainer}>
            {shops.length > 0 ? (
              <AppPicker selectedValue={shopId} onValueChange={(v) => setShopId(Number(v))} style={styles.picker}>
                {shops.map((s) => (
                  <AppPicker.Item key={s.id} label={s.name || s.nama || `Toko ${s.id}`} value={Number(s.id)} />
                ))}
              </AppPicker>
            ) : (
              <Text style={styles.muted}>Memuat toko...</Text>
            )}
          </View>

          <View style={styles.periodRow}>
            {PERIOD_OPTIONS.map((p) => (
              <TouchableOpacity
                key={p.key}
                style={[styles.periodBtn, periodKey === p.key && styles.periodBtnActive]}
                onPress={() => setPeriodKey(p.key)}
              >
                <Text style={[styles.periodText, periodKey === p.key && styles.periodTextActive]}>{p.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity
            style={[styles.rangeBtn, periodKey === 'custom' && styles.periodBtnActive]}
            onPress={() => setRangeOpen(true)}
          >
            <Ionicons name="calendar-outline" size={16} color={periodKey === 'custom' ? '#fff' : '#374151'} />
            <Text style={[styles.periodText, periodKey === 'custom' && styles.periodTextActive]}>
              {periodKey === 'custom' ? formatRentang(customStart, customEnd) : 'Pilih rentang tanggal'}
            </Text>
          </TouchableOpacity>
          <Text style={styles.muted}>Periode mengikuti GMT+7 (sama dengan website).</Text>
        </View>

        {expired && (
          <View style={[styles.banner, { backgroundColor: '#fef3c7', borderColor: '#f59e0b' }]}>
            <Ionicons name="warning-outline" size={18} color="#b45309" />
            <Text style={[styles.bannerText, { color: '#92400e' }]}>
              Otorisasi Iklan Shopee untuk toko ini kedaluwarsa atau belum terhubung. Hubungkan ulang lewat menu Iklan Shopee di website.
            </Text>
          </View>
        )}
        {!!error && (
          <View style={[styles.banner, { backgroundColor: '#fee2e2', borderColor: '#ef4444' }]}>
            <Ionicons name="alert-circle-outline" size={18} color="#b91c1c" />
            <Text style={[styles.bannerText, { color: '#991b1b' }]}>{error}</Text>
          </View>
        )}
        {!!notice && (
          <View style={[styles.banner, { backgroundColor: '#dcfce7', borderColor: '#16a34a' }]}>
            <Ionicons name="checkmark-circle-outline" size={18} color="#166534" />
            <Text style={[styles.bannerText, { color: '#166534' }]}>{notice}</Text>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Ringkasan Iklan</Text>
          {loading && report === EMPTY_REPORT ? (
            <ActivityIndicator style={{ marginVertical: 24 }} color="#4f46e5" />
          ) : (
            <>
              <View style={styles.statRow}>
                {renderStat('Biaya Iklan', rupiah(report.cost), '#dc2626')}
                {renderStat('ROAS', dec(report.roas), '#16a34a')}
              </View>
              <View style={styles.statRow}>
                {renderStat('Penjualan Iklan', rupiah(report.gmv))}
                {renderStat('Saldo Iklan', rupiah(saldo))}
              </View>
              <View style={styles.statRow}>
                {renderStat('Iklan Dilihat', num(report.views))}
                {renderStat('Jumlah Klik', num(report.clicks))}
              </View>
              <View style={styles.statRow}>
                {renderStat('Persentase Klik', pct(report.ctr))}
                {renderStat('Konversi', num(report.orders))}
              </View>
              <View style={styles.statRow}>
                {renderStat('Produk Terjual', num(report.items_sold))}
                {renderStat('Biaya / Konversi', report.orders > 0 ? rupiah(report.cost / report.orders) : '-')}
              </View>
              <View style={styles.statRow}>
                {renderStat('CVR (pesanan ÷ klik)', pct(report.clicks > 0 ? report.orders / report.clicks : 0))}
                {renderStat('Nilai / Pesanan', report.orders > 0 ? rupiah(report.gmv / report.orders) : '-')}
              </View>
            </>
          )}
        </View>

        {dailyRows.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Per Hari</Text>
            <View style={styles.dailyHead}>
              <Text style={[styles.dailyCell, { flex: 1.2 }]}>Tanggal</Text>
              <Text style={[styles.dailyCell, styles.right]}>Biaya</Text>
              <Text style={[styles.dailyCell, styles.right]}>Penjualan</Text>
              <Text style={[styles.dailyCell, styles.right, { flex: 0.7 }]}>ROAS</Text>
            </View>
            {dailyRows.map((d) => {
              const exp = Number(d.expense) || 0;
              const gmv = Number(d.broad_gmv) || 0;
              const [, m, day] = String(d.date).split('-');
              return (
                <View key={d.date} style={styles.dailyRow}>
                  <Text style={[styles.dailyCell, { flex: 1.2 }]}>{`${day}/${m}`}</Text>
                  <Text style={[styles.dailyCell, styles.right]}>{rupiah(exp)}</Text>
                  <Text style={[styles.dailyCell, styles.right]}>{rupiah(gmv)}</Text>
                  <Text style={[styles.dailyCell, styles.right, { flex: 0.7 }]}>{exp > 0 ? dec(gmv / exp) : '-'}</Text>
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.tabRow}>
            {([['manual', 'Iklan Produk'], ['gms', 'Produk Otomatis (GMS)']] as const).map(([k, label]) => (
              <TouchableOpacity key={k} style={[styles.tabBtn, tab === k && styles.tabBtnActive]} onPress={() => setTab(k)}>
                <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={styles.search}
            placeholder="Cari nama iklan / produk"
            placeholderTextColor="#9ca3af"
            value={search}
            onChangeText={setSearch}
          />

          {tab === 'manual' ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {STATUS_FILTERS.map((f) => (
                  <TouchableOpacity
                    key={f.key}
                    style={[styles.filterBtn, statusFilter === f.key && styles.filterBtnActive]}
                    onPress={() => setStatusFilter(f.key)}
                  >
                    <Text style={[styles.filterText, statusFilter === f.key && styles.filterTextActive]}>{f.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              {adListLoading && <ActivityIndicator style={{ marginVertical: 16 }} color="#4f46e5" />}
              {!!adListError && <Text style={styles.errText}>{adListError}</Text>}
              {!adListLoading && !adListError && adList.length > 0 && hasAdDiagnosis && (
                <>
                  {renderFunnel('Corong Iklan Individual (Traffic → CTR → CVR)', adTotals, adInfo)}
                  {renderDiagFilter(adDiagCounts, adDiagFilter, setAdDiagFilter, adInfo)}
                </>
              )}
              {!adListLoading && !adListError && adList.length > 0 && renderSortChips()}
              {!adListLoading && !adListError && filteredAds.length === 0 && (
                <Text style={styles.muted}>
                  {adList.length > 0 && adDiagFilter ? 'Tidak ada iklan dengan diagnosis ini.' : 'Tidak ada iklan pada periode ini.'}
                </Text>
              )}
              {filteredAds.map((ad) => (
                <View key={ad.id} style={styles.adCard}>
                  <View style={styles.adHead}>
                    <Text style={styles.adName} numberOfLines={2}>{ad.name}</Text>
                    {statusChip(ad.status_key, ad.status)}
                  </View>
                  <Text style={styles.adSub}>
                    {[
                      ad.type,
                      ad.placement,
                      ad.modal ? `Modal ${ad.modal}` : '',
                      typeof ad.roas_target === 'number' ? `Target ROAS ${dec(ad.roas_target)}` : '',
                      `${ad.item_count || 0} produk`,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </Text>
                  {renderDiagBadges(ad.diagnosis)}
                  {renderMetricRow(ad.metrics)}
                  {renderAdActions(ad)}
                  {!ad.all_products && (ad.items || []).map((p) => (
                    <IklanItemVariants
                      key={`${shopId}:${ad.id}:${p.item_id}`}
                      shopId={shopId}
                      itemId={p.item_id}
                      itemName={p.name}
                      showName={(ad.items || []).length > 1}
                    />
                  ))}
                </View>
              ))}
            </>
          ) : (
            <>
              {gmsLoading && <ActivityIndicator style={{ marginVertical: 16 }} color="#4f46e5" />}
              {!!gmsError && <Text style={styles.errText}>{gmsError}</Text>}
              {!gmsLoading && !gmsError && !gms?.has_campaign && (
                <Text style={styles.muted}>Toko ini belum punya Iklan Produk Otomatis (GMS).</Text>
              )}
              {gms?.campaign && (
                <View style={[styles.adCard, { backgroundColor: '#eef2ff' }]}>
                  <View style={styles.adHead}>
                    <Text style={styles.adName} numberOfLines={2}>{gms.campaign.name || 'Iklan Produk Otomatis'}</Text>
                    {statusChip(gms.campaign.status_key, gms.campaign.status)}
                  </View>
                  <Text style={styles.adSub}>
                    {`${gms.campaign.selected_item_count || 0} produk dipilih`}
                    {gms.campaign.deleted_item_count ? ` • ${gms.campaign.deleted_item_count} dihapus` : ''}
                  </Text>
                  {renderMetricRow(gms.campaign.metrics, true)}
                  {canEdit && (gms.campaign.status_key === 'ongoing' || gms.campaign.status_key === 'paused') && (
                    <View style={styles.actionRow}>
                      {gms.campaign.status_key === 'ongoing'
                        ? actBtn('Jeda kampanye', () =>
                            openAction('gms_pause', Number(gms.campaign?.id) || 0, gms.campaign?.name || 'Iklan Produk Otomatis', `Status: ${gms.campaign?.status}`)
                          )
                        : actBtn(
                            'Lanjutkan kampanye',
                            () => openAction('gms_resume', Number(gms.campaign?.id) || 0, gms.campaign?.name || 'Iklan Produk Otomatis', `Status: ${gms.campaign?.status}`),
                            'primary'
                          )}
                    </View>
                  )}
                  {canEdit && (gms.campaign.status_key === 'ongoing' || gms.campaign.status_key === 'paused') && (
                    <View style={styles.actionRow}>
                      {actBtn('Ubah Target ROAS', () => {
                        // Patokan: ROAS hasil nyata periode terpilih (GMV Max menargetkan ±80-120% dari targetnya).
                        const namaPeriode = period.key === 'custom'
                          ? `${period.start} s/d ${period.end}`
                          : (PERIOD_OPTIONS.find((o) => o.key === period.key)?.label || '').toLowerCase();
                        const roasAktual = Number(gms.campaign?.metrics?.roas) > 0
                          ? ` ROAS aktual Shopee (${namaPeriode}): ${dec(Number(gms.campaign?.metrics?.roas))}.`
                          : '';
                        openAction(
                          'gms_roas',
                          Number(gms.campaign?.id) || 0,
                          gms.campaign?.name || 'Iklan Produk Otomatis',
                          `Target ROAS aktif tidak bisa dibaca dari Shopee; riwayat target belum ada. Perubahan lewat PlexSeller tercatat di Riwayat.${roasAktual}`
                        );
                        muatTargetRoasLamaGms(roasAktual);
                      })}
                    </View>
                  )}
                  <View style={styles.actionRow}>
                    {actBtn('Riwayat', () => setRiwayat({ shopId, campaignId: 0, judul: 'Iklan Produk Otomatis' }))}
                    {Number(gms.campaign.id) > 0 && actBtn('Grafik', () =>
                      setGrafik({ shopId, campaignId: Number(gms.campaign?.id), itemId: 0, judul: 'Iklan Produk Otomatis (semua produk)' })
                    )}
                  </View>
                </View>
              )}
              {gms?.campaign && hasGmsDiagnosis && (
                <>
                  {renderFunnel('Corong Iklan Produk Otomatis (Traffic → CTR → CVR)', gms.campaign.metrics, gms)}
                  {renderDiagFilter(gmsDiagCounts, gmsDiagFilter, setGmsDiagFilter, gms)}
                </>
              )}
              {gms?.campaign && (gms.items || []).length > 0 && renderSortChips()}
              {gms?.campaign && gmsDiagFilter && gmsItems.length === 0 && (
                <Text style={styles.muted}>Tidak ada produk dengan diagnosis ini.</Text>
              )}
              {gms?.campaign && gms.idle_complete === false && (
                <Text style={styles.muted}>
                  Daftar produk yang belum tayang tidak dapat dimuat lengkap dari Shopee. Tarik layar untuk mencoba lagi.
                </Text>
              )}
              {gmsItems.slice(0, gmsLimit).map((it) => (
                <View key={it.item_id} style={styles.adCard}>
                  <TouchableOpacity
                    style={styles.adHead}
                    activeOpacity={0.6}
                    accessibilityLabel={`Lihat grafik ${it.name}`}
                    onPress={() => setGrafik({ shopId, campaignId: Number(gms?.campaign?.id) || 0, itemId: it.item_id, judul: it.name })}
                  >
                    <Text style={styles.adName} numberOfLines={2}>{it.name}</Text>
                    <Ionicons name="stats-chart" size={16} color="#4f46e5" />
                    {it.is_deleted ? statusChip('ended', 'Dihapus') : it.no_impression ? statusChip('ended', 'Belum tayang') : null}
                  </TouchableOpacity>
                  {renderDiagBadges(it.diagnosis)}
                  {renderMetricRow(it.metrics, true)}
                  {canEdit && gms?.campaign && (
                    <View style={styles.actionRow}>
                      {it.is_deleted
                        ? actBtn('Tambah', () => openAction('gms_item_add', it.item_id, it.name, 'Status: Terhapus'), 'primary')
                        : actBtn('Hapus', () => openAction('gms_item_remove', it.item_id, it.name, `Status: ${it.no_impression ? 'Belum tayang' : 'Aktif'}`), 'danger')}
                    </View>
                  )}
                  <IklanItemVariants key={`${shopId}:${it.item_id}`} shopId={shopId} itemId={it.item_id} itemName={it.name} />
                </View>
              ))}
              {gmsItems.length > gmsLimit && (
                <View style={styles.actionRow}>
                  {actBtn(`Tampilkan lebih banyak (${gmsLimit} dari ${gmsItems.length})`, () => setGmsLimit((n) => n + GMS_STEP), 'primary')}
                </View>
              )}
            </>
          )}
        </View>
        <View style={{ height: 24 }} />
      </ScrollView>

      {/* Dialog konfirmasi aksi ubah iklan */}
      <Modal visible={!!actionDlg} transparent animationType="fade" onRequestClose={closeAction}>
        <KeyboardAvoidingView style={styles.dlgOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {actionDlg && (
            <View style={styles.dlgCard}>
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={styles.dlgTitle}>{ACTION_META[actionDlg.kind].title}</Text>
                <Text style={styles.dlgName}>{actionDlg.name}</Text>
                <Text style={styles.dlgText}>{dialogChangeText(actionDlg)}</Text>

                {actionDlg.kind === 'change_budget' && (
                  <>
                    <TextInput
                      style={[styles.dlgInput, actionDlg.unlimited && { backgroundColor: '#f3f4f6' }]}
                      placeholder="Modal baru (Rp)"
                      placeholderTextColor="#9ca3af"
                      keyboardType="number-pad"
                      editable={!actionDlg.unlimited && !actionDlg.submitting}
                      value={actionDlg.input}
                      onChangeText={(v) => patchAction({ input: v })}
                    />
                    <TouchableOpacity
                      style={styles.dlgCheckRow}
                      disabled={actionDlg.submitting}
                      onPress={() => patchAction({ unlimited: !actionDlg.unlimited })}
                    >
                      <Ionicons name={actionDlg.unlimited ? 'checkbox' : 'square-outline'} size={22} color="#4f46e5" />
                      <Text style={styles.dlgCheckText}>Tak Terbatas</Text>
                    </TouchableOpacity>
                  </>
                )}
                {actionDlg.kind === 'gms_roas' && (
                  <>
                    <TextInput
                      style={[styles.dlgInput, actionDlg.unlimited && { backgroundColor: '#f3f4f6' }]}
                      placeholder="Target ROAS baru"
                      placeholderTextColor="#9ca3af"
                      keyboardType="decimal-pad"
                      editable={!actionDlg.unlimited && !actionDlg.submitting}
                      value={actionDlg.input}
                      onChangeText={(v) => patchAction({ input: v })}
                    />
                    <TouchableOpacity
                      style={styles.dlgCheckRow}
                      disabled={actionDlg.submitting}
                      onPress={() => patchAction({ unlimited: !actionDlg.unlimited })}
                    >
                      <Ionicons name={actionDlg.unlimited ? 'checkbox' : 'square-outline'} size={22} color="#4f46e5" />
                      <Text style={styles.dlgCheckText}>Tanpa target (Auto Bidding)</Text>
                    </TouchableOpacity>
                  </>
                )}
                {actionDlg.kind === 'change_roas_target' && (
                  <TextInput
                    style={styles.dlgInput}
                    placeholder="Target ROAS baru"
                    placeholderTextColor="#9ca3af"
                    keyboardType="decimal-pad"
                    editable={!actionDlg.submitting}
                    value={actionDlg.input}
                    onChangeText={(v) => patchAction({ input: v })}
                  />
                )}
                {ACTION_META[actionDlg.kind].permanent && (
                  <TouchableOpacity
                    style={styles.dlgCheckRow}
                    disabled={actionDlg.submitting}
                    onPress={() => patchAction({ ack: !actionDlg.ack })}
                  >
                    <Ionicons name={actionDlg.ack ? 'checkbox' : 'square-outline'} size={22} color="#b91c1c" />
                    <Text style={[styles.dlgCheckText, { color: '#b91c1c' }]}>Saya mengerti aksi ini permanen dan tidak bisa dibatalkan.</Text>
                  </TouchableOpacity>
                )}
                {!!actionDlg.error && <Text style={styles.dlgErr}>{actionDlg.error}</Text>}
              </ScrollView>

              <View style={styles.dlgBtnRow}>
                <TouchableOpacity style={styles.dlgBtn} onPress={closeAction} disabled={actionDlg.submitting}>
                  <Text style={styles.dlgBtnText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.dlgBtn,
                    styles.dlgBtnPrimary,
                    ACTION_META[actionDlg.kind].permanent && { backgroundColor: '#c62828' },
                    (actionDlg.submitting || (ACTION_META[actionDlg.kind].permanent && !actionDlg.ack)) && { opacity: 0.5 },
                  ]}
                  onPress={submitAction}
                  disabled={actionDlg.submitting || (ACTION_META[actionDlg.kind].permanent && !actionDlg.ack)}
                >
                  {actionDlg.submitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={[styles.dlgBtnText, { color: '#fff' }]}>{ACTION_META[actionDlg.kind].confirm}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
      <IklanGrafikModal target={grafik} onClose={() => setGrafik(null)} />
      <IklanRiwayatModal target={riwayat} onClose={() => setRiwayat(null)} />
      <RentangTanggalModal
        visible={rangeOpen}
        onClose={() => setRangeOpen(false)}
        start={period.start}
        end={period.end}
        maxDate={getGmt7DateStr(0)}
        onApply={(st, en) => {
          setRangeOpen(false);
          setCustomStart(st);
          setCustomEnd(en);
          setPeriodKey('custom');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: {
    height: 56, backgroundColor: '#fff', flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  menuBtn: { padding: 6 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#1f2937' },
  card: {
    backgroundColor: '#fff', marginHorizontal: 12, marginTop: 12, borderRadius: 8, borderWidth: 1,
    borderColor: '#e5e7eb', padding: 12,
  },
  label: { fontSize: 12, fontWeight: '600', color: '#4b5563', marginBottom: 4 },
  pickerContainer: {
    borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, backgroundColor: '#fff', marginBottom: 10, justifyContent: 'center',
  },
  picker: { height: 48 },
  muted: { fontSize: 12, color: '#6b7280', padding: 4 },
  errText: { fontSize: 13, color: '#b91c1c', paddingVertical: 8 },
  periodRow: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  periodBtn: {
    flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 6, borderWidth: 1, borderColor: '#d1d5db', backgroundColor: '#f9fafb',
  },
  periodBtnActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  rangeBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, marginBottom: 6,
    borderRadius: 6, borderWidth: 1, borderColor: '#d1d5db', backgroundColor: '#f9fafb',
  },
  periodText: { fontSize: 13, color: '#374151', fontWeight: '600' },
  periodTextActive: { color: '#fff' },
  banner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginHorizontal: 12, marginTop: 12,
    padding: 10, borderRadius: 8, borderWidth: 1,
  },
  bannerText: { flex: 1, fontSize: 13 },
  sectionTitle: { fontSize: 15, fontWeight: 'bold', color: '#1f2937', marginBottom: 8 },
  statRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  statBox: { flex: 1, backgroundColor: '#f9fafb', borderRadius: 8, padding: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  statLabel: { fontSize: 11, color: '#6b7280', marginBottom: 2 },
  statValue: { fontSize: 17, fontWeight: 'bold', color: '#111827' },
  dailyHead: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  dailyRow: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  dailyCell: { flex: 1, fontSize: 12, color: '#374151' },
  right: { textAlign: 'right' },
  tabRow: { flexDirection: 'row', marginBottom: 10, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  tabBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabBtnActive: { borderBottomColor: '#4f46e5' },
  tabText: { fontSize: 13, color: '#6b7280', fontWeight: '600' },
  tabTextActive: { color: '#4f46e5' },
  search: {
    borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8,
    fontSize: 14, color: '#111827', marginBottom: 8,
  },
  filterBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#d1d5db', marginRight: 6 },
  filterBtnActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  filterText: { fontSize: 12, color: '#374151' },
  filterTextActive: { color: '#fff' },
  adCard: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 10, marginBottom: 8, backgroundColor: '#fff' },
  adHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  adName: { flex: 1, fontSize: 14, fontWeight: '600', color: '#111827' },
  adSub: { fontSize: 11, color: '#6b7280', marginTop: 2, marginBottom: 6 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  chipText: { fontSize: 11, fontWeight: '700' },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  metricCell: { width: '33.33%', paddingVertical: 4, paddingRight: 4 },
  metricKey: { fontSize: 10, color: '#6b7280' },
  metricVal: { fontSize: 12, fontWeight: '600', color: '#111827' },
  diagBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 6 },
  diagBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10, borderWidth: 1 },
  diagBadgeText: { fontSize: 10, fontWeight: '700' },
  funnelBox: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 10, marginBottom: 10, backgroundColor: '#fff' },
  funnelTitle: { fontSize: 13, fontWeight: 'bold', color: '#1f2937', marginBottom: 6 },
  funnelStep: { borderLeftWidth: 4, paddingLeft: 8, marginBottom: 6 },
  funnelLabel: { fontSize: 11, color: '#6b7280' },
  funnelValue: { fontSize: 17, fontWeight: 'bold' },
  funnelSub: { fontSize: 11, color: '#6b7280' },
  legendText: { fontSize: 10.5, color: '#6b7280', lineHeight: 15 },
  sortLabel: { fontSize: 11, color: '#6b7280', marginBottom: 4 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  actBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: '#d1d5db', backgroundColor: '#fff' },
  actBtnPrimary: { borderColor: '#4f46e5' },
  actBtnDanger: { borderColor: '#fca5a5' },
  actBtnText: { fontSize: 12, fontWeight: '600', color: '#374151' },
  dlgOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  dlgCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, maxHeight: '85%' },
  dlgTitle: { fontSize: 16, fontWeight: 'bold', color: '#111827', marginBottom: 6 },
  dlgName: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 8 },
  dlgText: { fontSize: 13, color: '#4b5563', lineHeight: 19, marginBottom: 10 },
  dlgInput: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, color: '#111827', marginBottom: 8 },
  dlgCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  dlgCheckText: { flex: 1, fontSize: 13, color: '#374151' },
  dlgErr: { fontSize: 13, color: '#b91c1c', marginTop: 4, marginBottom: 4 },
  dlgBtnRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 },
  dlgBtn: { minWidth: 90, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#d1d5db' },
  dlgBtnPrimary: { backgroundColor: '#4f46e5', borderColor: 'transparent' },
  dlgBtnText: { fontSize: 14, fontWeight: '600', color: '#374151' },
});
