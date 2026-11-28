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
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';

import ApiService from '../../services/api';
import AppPicker from '../../components/AppPicker';
import { useRequestGuard } from '../../hooks/useRequestGuard';

// Paritas dengan web: Server/view/Components/core/Ecommerce/IklanShopee/IklanShopee.tsx
// Endpoint (sudah ada di backend, hanya dibaca): /get/shopee/ads/{balance,report,list,gms_detail}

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
  item_count: number;
  metrics: Metrics;
  diagnosis?: DiagKey[];
}

interface GmsItemRow {
  item_id: number;
  name: string;
  is_deleted?: boolean;
  status?: string;
  metrics: Metrics;
  diagnosis?: DiagKey[];
}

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

type PeriodKey = 'today' | 'yesterday' | '7d' | '30d';

const PERIOD_OPTIONS: { key: PeriodKey; days: number; startAgo: number; endAgo: number; label: string }[] = [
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

  const [shops, setShops] = useState<any[]>([]);
  const [shopId, setShopId] = useState<number>(0);
  const [periodKey, setPeriodKey] = useState<PeriodKey>('today');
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

  // Aturan 35: tiap jenis permintaan punya penjaga sendiri agar respons toko/periode lama tidak menimpa yang baru.
  const reportGuard = useRequestGuard();
  const listGuard = useRequestGuard();
  const gmsGuard = useRequestGuard();

  const period = useMemo(() => PERIOD_OPTIONS.find((p) => p.key === periodKey) || PERIOD_OPTIONS[0], [periodKey]);

  const resetData = useCallback(() => {
    reportGuard.invalidate();
    listGuard.invalidate();
    gmsGuard.invalidate();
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
  }, [reportGuard, listGuard, gmsGuard]);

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
          `/get/shopee/ads/gms_detail?id_ecommerce=${id}&days=${days}&start_date=${start}&end_date=${end}`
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
    const start = getGmt7DateStr(period.startAgo);
    const end = getGmt7DateStr(period.endAgo);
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

  // Ganti toko / periode: kosongkan data lama lalu muat ulang.
  useEffect(() => {
    resetData();
    fetchAll();
  }, [shopId, periodKey]); // eslint-disable-line react-hooks/exhaustive-deps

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
    return (gms?.items || []).filter((i) => !q || String(i.name || '').toLowerCase().includes(q));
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

  const dailyRows = period.days > 1 ? [...report.daily].sort((a, b) => String(b.date).localeCompare(String(a.date))) : [];

  return (
    <SafeAreaView style={[styles.container, { paddingTop: insets.top }]} edges={['bottom', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.dispatch(DrawerActions.toggleDrawer())} style={styles.menuBtn}>
          <Ionicons name="menu" size={26} color="#1f2937" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Iklan Shopee</Text>
        <View style={{ width: 40 }} />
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
                    {[ad.type, ad.placement, ad.modal ? `Modal ${ad.modal}` : '', `${ad.item_count || 0} produk`]
                      .filter(Boolean)
                      .join(' • ')}
                  </Text>
                  {renderDiagBadges(ad.diagnosis)}
                  {renderMetricRow(ad.metrics)}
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
              {gmsItems.map((it) => (
                <View key={it.item_id} style={styles.adCard}>
                  <View style={styles.adHead}>
                    <Text style={styles.adName} numberOfLines={2}>{it.name}</Text>
                    {it.is_deleted ? statusChip('ended', 'Dihapus') : null}
                  </View>
                  {renderDiagBadges(it.diagnosis)}
                  {renderMetricRow(it.metrics, true)}
                </View>
              ))}
            </>
          )}
        </View>
        <View style={{ height: 24 }} />
      </ScrollView>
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
});
