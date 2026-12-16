import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import moment from 'moment';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import DashboardWidgetManager from '../../../components/DashboardWidgetManager';
import {
  BUILTIN_IDS,
  CatalogItem,
  LayoutItem,
  WidgetData,
  configKey,
  fetchDashboardLayout,
  fetchWidgetData,
  saveDashboardLayout,
} from '../../../services/dashboardWidgets';

type IconName = keyof typeof Ionicons.glyphMap;

const rupiah = (n: any) => `${Number(n || 0) < 0 ? '-' : ''}Rp ${Math.abs(Math.round(Number(n || 0))).toLocaleString('id-ID')}`;

// Warna & ikon tiap widget monitoring (selaras dengan versi web)
const ACCENT: Record<string, { color: string; icon: IconName }> = {
  batal_sudah_cetak: { color: '#EF4444', icon: 'warning-outline' },
  pembatalan: { color: '#B91C1C', icon: 'close-circle-outline' },
  dibatalkan_harian: { color: '#BE123C', icon: 'close-circle-outline' },
  scanout_tidak_dikirim: { color: '#F97316', icon: 'car-outline' },
  belum_dikemas: { color: '#CA8A04', icon: 'cube-outline' },
  laba_tipis: { color: '#D97706', icon: 'cash-outline' }, // gabungan laba tipis + minus
  retur_sampai_seller: { color: '#0284C7', icon: 'return-down-back-outline' },
  retur_refund_menunggu: { color: '#7C3AED', icon: 'card-outline' },
  retur_pending: { color: '#0F766E', icon: 'file-tray-stacked-outline' },
  retur_belum_scanin: { color: '#B45309', icon: 'scan-outline' },
  cetak_berulang: { color: '#0D9488', icon: 'print-outline' },
  print_belum_scanout: { color: '#DB2777', icon: 'print-outline' },
  margin_barang: { color: '#0891B2', icon: 'pricetag-outline' },
  chat_belum_dibalas: { color: '#E11D48', icon: 'chatbubble-ellipses-outline' },
  absensi_telat_pulang: { color: '#9333EA', icon: 'time-outline' },
  pesanan_belum_dicetak: { color: '#EA580C', icon: 'document-outline' },
  produk_winning: { color: '#16A34A', icon: 'trophy-outline' },
  resi_dicetak_hari_ini: { color: '#4F46E5', icon: 'receipt-outline' },
  saldo_belum_ditarik: { color: '#0F766E', icon: 'wallet-outline' },
  top_penjualan_barang: { color: '#C2410C', icon: 'podium-outline' },
  dp_beli_belum_lunas: { color: '#B45309', icon: 'briefcase-outline' },
  dp_beli_sebagian: { color: '#A16207', icon: 'cash-outline' },
  preorder_pending_lama: { color: '#7C3AED', icon: 'cube-outline' },
  kilat_belum_match: { color: '#0E7490', icon: 'car-outline' },
  iklan_hari_ini: { color: '#EA580C', icon: 'megaphone-outline' },
};

// Widget Iklan Hari Ini: warna per status toko (peringatan = merah/oranye)
const IKLAN_WARNA: Record<string, string> = { habis: '#B91C1C', mentok: '#DC2626', hampir: '#D97706', aman: '#16A34A', tanpa_batas: '#64748B', gagal: '#94A3B8' };

// Widget bawaan: memakai endpoint /get/dashboard/stats yang sudah ada sejak sebelumnya
const BUILTIN: Record<string, { stat: string; title: string; subtitle: string; icon: IconName; color: string; route?: string; pick: (d: any) => string; sub?: (d: any) => string | null }> = {
  pesanan_online: { stat: 'pesanan', title: 'Pesanan Online', subtitle: 'Pesanan masuk hari ini', icon: 'cart-outline', color: '#4F46E5', route: 'PesananV2', pick: (d) => Number(d.totalPenjualanHariIni || 0).toLocaleString('id-ID'),
    // Rincian Standard vs Standard by Booking; server lama belum mengirim field ini -> null (subtitle bawaan dipakai)
    sub: (d) => d.pesananStandardBooking === undefined ? null : `Standard ${Number(d.pesananStandard || 0).toLocaleString('id-ID')} · Standard by Booking ${Number(d.pesananStandardBooking || 0).toLocaleString('id-ID')}` },
  scanout_progress: { stat: 'scanout', title: 'Scanout Progress', subtitle: 'Pesanan discan vs dicetak hari ini', icon: 'scan-outline', color: '#059669', route: 'ScanOut', pick: (d) => `${d.scanoutProgress?.scanned ?? 0}/${d.scanoutProgress?.total ?? 0}` },
  belum_bind: { stat: 'bind', title: 'Belum Bind', subtitle: 'Item perlu di-bind ke master barang', icon: 'link-outline', color: '#D97706', route: 'BelumBind', pick: (d) => Number(d.belumBind || 0).toLocaleString('id-ID') },
  belum_upload: { stat: 'upload', title: 'Belum Upload', subtitle: 'Barang menunggu upload ke marketplace', icon: 'cloud-upload-outline', color: '#2563EB', route: 'UploadScreen', pick: (d) => Number(d.belumUpload || 0).toLocaleString('id-ID') },
};

// ─── Kartu widget bawaan (angka tunggal) ─────────────────────────────────────────────────────────────
function BuiltinStatCard({ widgetId, refreshKey, onPress }: { widgetId: string; refreshKey: number; onPress?: () => void }) {
  const def = BUILTIN[widgetId];
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [value, setValue] = useState<string | null>(null);
  const [subText, setSubText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = begin();
    setLoading(true);
    setError(null);
    setValue(null);
    setSubText(null);
    try {
      const today = moment().format('YYYY-MM-DD');
      const res = await ApiService.authenticatedRequest(`/get/dashboard/stats?stat=${def.stat}&start=${today}&end=${today}&tz_offset=${-new Date().getTimezoneOffset()}`);
      if (!isCurrent(id)) return;
      if (res?.status) {
        setValue(def.pick(res.data));
        setSubText(def.sub ? def.sub(res.data) : null);
      }
      else setError(res?.reason || res?.message || 'Gagal memuat');
    } catch (e: any) {
      if (!isCurrent(id)) return;
      setError(e?.message || 'Gagal memuat');
    } finally {
      if (isCurrent(id)) setLoading(false);
    }
  }, [def, begin, isCurrent]);

  useEffect(() => {
    load();
    return () => invalidate();
  }, [load, refreshKey, invalidate]);

  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onPress} disabled={!onPress} style={[styles.card, { borderLeftColor: def.color }]}>
      <View style={styles.cardHead}>
        <View style={[styles.iconWrap, { backgroundColor: def.color + '18' }]}>
          <Ionicons name={def.icon} size={20} color={def.color} />
        </View>
        <Text style={styles.cardTitle}>{def.title}</Text>
        {onPress ? <Ionicons name="chevron-forward" size={18} color="#9CA3AF" /> : null}
      </View>
      {loading ? (
        <ActivityIndicator style={{ alignSelf: 'flex-start', marginTop: 10 }} color={def.color} />
      ) : error ? (
        <Text style={styles.errText}>{error}</Text>
      ) : (
        <Text style={[styles.bigNumber, { color: def.color }]}>{value}</Text>
      )}
      <Text style={styles.subText}>{subText || def.subtitle}</Text>
    </TouchableOpacity>
  );
}

// ─── Kartu peringatan toko (token mendekati kedaluwarsa) ─────────────────────────────────────────────
function daysLeft(date?: string | null): number | null {
  if (!date) return null;
  const dayMs = 1000 * 3600 * 24;
  const s = String(date).trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) || /^(\d{4})-(\d{2})-(\d{2})T00:00:00/.exec(s);
  if (ymdMatch) {
    const end = new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]), 23, 59, 59, 999);
    return Math.ceil((end.getTime() - Date.now()) / dayMs);
  }
  const t = new Date(s).getTime();
  if (isNaN(t)) return null;
  return Math.ceil((t - Date.now()) / dayMs);
}

function StoreAlertCard({ refreshKey }: { refreshKey: number }) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [rows, setRows] = useState<{ name: string; platform: string; level: 'error' | 'warning'; text: string }[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const id = begin();
    setLoading(true);
    setError(null);
    setRows(null);
    try {
      const res = await ApiService.authenticatedRequest('/get/dashboard/stats?stat=expired');
      if (!isCurrent(id)) return;
      if (!res?.status) {
        setError(res?.reason || res?.message || 'Gagal memuat');
        return;
      }
      const list: any[] = res.data?.tokoExpired || [];
      const out: { name: string; platform: string; level: 'error' | 'warning'; text: string }[] = [];
      for (const t of list) {
        const main = daysLeft(t.expired_date);
        const chat = t.has_chat ? daysLeft(t.chat_expired_date) : null;
        const ads = t.has_ads ? daysLeft(t.ads_expired_date) : null;
        if (t.status === 'EXPIRED' || t.status === 'REMOVED') {
          out.push({ name: t.name, platform: t.platform, level: 'error', text: t.status === 'REMOVED' ? 'Terputus (Removed)' : 'Terputus (Expired)' });
        } else if (!t.authenticate_time) {
          out.push({ name: t.name, platform: t.platform, level: 'error', text: 'Belum terkoneksi' });
        } else if (main !== null && main <= 0) {
          out.push({ name: t.name, platform: t.platform, level: 'error', text: 'Expired' });
        } else if (t.status === 'CHAT_EXPIRED' || (chat !== null && chat <= 0)) {
          out.push({ name: t.name, platform: t.platform, level: 'error', text: 'Chat: Expired' });
        } else if (t.status === 'ADS_EXPIRED' || (ads !== null && ads <= 0)) {
          out.push({ name: t.name, platform: t.platform, level: 'error', text: 'Ads: Expired' });
        } else if (main !== null && main <= 30) {
          out.push({ name: t.name, platform: t.platform, level: 'warning', text: `Segera kadaluarsa (sisa ${main} hari)` });
        } else if (chat !== null && chat <= 30) {
          out.push({ name: t.name, platform: t.platform, level: 'warning', text: `Chat: sisa ${chat} hari` });
        } else if (ads !== null && ads <= 30) {
          out.push({ name: t.name, platform: t.platform, level: 'warning', text: `Ads: sisa ${ads} hari` });
        }
      }
      out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
      setRows(out);
      setTotal(list.length);
    } catch (e: any) {
      if (!isCurrent(id)) return;
      setError(e?.message || 'Gagal memuat');
    } finally {
      if (isCurrent(id)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
    return () => invalidate();
  }, [load, refreshKey, invalidate]);

  const hasError = !!rows?.some((r) => r.level === 'error');
  const color = rows && rows.length > 0 ? (hasError ? '#DC2626' : '#D97706') : '#059669';

  return (
    <View style={[styles.card, { borderLeftColor: color }]}>
      <View style={styles.cardHead}>
        <View style={[styles.iconWrap, { backgroundColor: color + '18' }]}>
          <Ionicons name="storefront-outline" size={20} color={color} />
        </View>
        <Text style={styles.cardTitle}>Peringatan Toko</Text>
      </View>
      {loading ? (
        <ActivityIndicator style={{ alignSelf: 'flex-start', marginTop: 10 }} color={color} />
      ) : error ? (
        <Text style={styles.errText}>{error}</Text>
      ) : rows && rows.length === 0 ? (
        <Text style={styles.subText}>Semua {total} toko aman.</Text>
      ) : (
        <View style={{ marginTop: 8 }}>
          {(rows || []).map((r, i) => (
            <View key={`${r.name}-${i}`} style={styles.alertRow}>
              <View style={[styles.dot, { backgroundColor: r.level === 'error' ? '#EF4444' : '#F59E0B' }]} />
              <Text style={styles.alertText} numberOfLines={2}>
                <Text style={{ fontWeight: '700' }}>{r.name}</Text> ({r.platform}) · {r.text}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// ─── Kartu widget monitoring ─────────────────────────────────────────────────────────────────────────
function MonitoringCard({ def, config, refreshKey, onOpen }: { def: CatalogItem; config: Record<string, any>; refreshKey: number; onOpen: (bucket: string, label: string, pembatal?: string) => void }) {
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [data, setData] = useState<WidgetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const cfgKey = configKey(config);
  const accent = ACCENT[def.id] || { color: '#4F46E5', icon: 'alert-circle-outline' as IconName };

  // silent = polling hasil yang masih dihitung server (angka lama tetap tampil); force = minta hitung ulang (widget ber-cache)
  const load = useCallback(async (opts?: { force?: boolean; silent?: boolean }) => {
    const id = begin(); // permintaan terbaru; respons lama diabaikan
    if (!opts?.silent) {
      setLoading(true);
      setError(null);
      setData(null); // jangan tampilkan angka konfigurasi sebelumnya
    }
    try {
      const d = await fetchWidgetData(def.id, JSON.parse(cfgKey), !!opts?.force);
      if (!isCurrent(id)) return;
      setData(d);
    } catch (e: any) {
      if (!isCurrent(id)) return;
      if (!opts?.silent) setError(e?.message || 'Gagal memuat');
    } finally {
      if (isCurrent(id)) setLoading(false);
    }
  }, [def.id, cfgKey, begin, isCurrent]);

  useEffect(() => {
    load();
    return () => invalidate();
  }, [load, refreshKey, invalidate]);

  // Hasil yang dihitung di background server (mis. Saldo Belum Ditarik): ambil ulang sampai selesai
  const computing = !!data?.meta?.computing;
  useEffect(() => {
    if (!computing || loading) return;
    const t = setTimeout(() => load({ silent: true }), 5000);
    return () => clearTimeout(t);
  }, [computing, loading, data, load]);

  const total = data?.total ?? 0;
  const isSaldo = def.kind === 'saldo';
  const isDpSebagian = def.id === 'dp_beli_sebagian'; // DP terpakai sebagian: angka besar = jumlah DP, sisa (rupiah) di bawahnya
  const isPo = def.kind === 'po'; // Pre Order pending lama: angka besar = jumlah PO
  const isKilat = def.kind === 'kilat'; // Kilat belum match: angka besar = jumlah booking
  const isIklan = def.kind === 'iklan'; // Iklan Hari Ini: angka besar = total biaya iklan hari ini (rupiah)
  const bucketColor = (key: string) => (isIklan && IKLAN_WARNA[key]) || accent.color;
  const isDp = def.kind === 'dp' && !isDpSebagian; // DP Beli Belum Lunas: angka besar = total sisa DP (rupiah), jumlah DP di bawahnya
  const notes: string[] = [];
  if (data?.info) notes.push(data.info);
  if ((data?.meta?.gagal || 0) > 0) notes.push(`${data!.meta!.gagal} toko gagal dihitung (lihat rincian)`);
  if ((data?.meta?.tanpa_penjualan || 0) > 0) notes.push(`${data!.meta!.tanpa_penjualan} transaksi (${rupiah(data!.meta!.nominal_tanpa_penjualan)}) belum punya penjualan di PlexSeller, belum bisa dicatat dan tidak ikut angka`);
  if ((data?.meta?.tanpa_hpp || 0) > 0) notes.push(`${data!.meta!.tanpa_hpp} barang belum punya HPP (tidak ikut dihitung)`);
  if ((data?.meta?.estimasi || 0) > 0) notes.push(`${data!.meta!.estimasi} pesanan dihitung dengan estimasi potongan`);
  if ((data?.meta?.tanpa_estimasi || 0) > 0) notes.push(`${data!.meta!.tanpa_estimasi} pesanan dilewati (belum ada dasar potongan)`);

  return (
    <View style={[styles.card, { borderLeftColor: accent.color }]}>
      <View style={styles.cardHead}>
        <View style={[styles.iconWrap, { backgroundColor: accent.color + '18' }]}>
          <Ionicons name={accent.icon} size={20} color={accent.color} />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>{def.title}</Text>
        <TouchableOpacity onPress={() => load({ force: true })} disabled={loading} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="refresh" size={18} color={loading ? '#D1D5DB' : '#6B7280'} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator style={{ alignSelf: 'flex-start', marginTop: 10 }} color={accent.color} />
      ) : error ? (
        <Text style={styles.errText}>{error}</Text>
      ) : (
        data?.preview ? (
          <View style={{ marginTop: 6 }}>
            {data.preview.map((g) => (
              <View key={g.key} style={{ marginBottom: 6 }}>
                <TouchableOpacity disabled={g.items.length === 0} onPress={() => onOpen(g.key, g.label)}>
                  <Text style={[styles.rankHead, { color: accent.color }]} numberOfLines={1}>{g.label}{g.items.length > 0 ? ' ›' : ''}</Text>
                </TouchableOpacity>
                {g.items.length === 0 ? (
                  <Text style={styles.rankEmpty}>Belum ada data yang cukup</Text>
                ) : g.items.map((it, i) => (
                  <View key={i} style={styles.rankRow}>
                    <Text style={[styles.rankTitle, i === 0 && { fontWeight: '800' }]} numberOfLines={1}>{i + 1}. {it.title}</Text>
                    <Text style={[styles.rankValue, { color: accent.color }]}>{it.value}</Text>
                  </View>
                ))}
              </View>
            ))}
            {notes.length > 0 && <Text style={styles.noteText}>{notes.join(' · ')}</Text>}
          </View>
        ) : (
        <>
          <TouchableOpacity disabled={total === 0} onPress={() => onOpen('all', '')} style={isSaldo ? { flexDirection: 'row', alignItems: 'center', gap: 8 } : undefined}>
            <Text
              style={[styles.bigNumber, (isDp || isIklan) && { fontSize: 22 }, { color: (isSaldo ? Number(data?.meta?.jumlah || 0) > 0 : (isDp || isIklan) ? Number(data?.meta?.nominal || 0) > 0 : total > 0) ? accent.color : '#9CA3AF' }]}
              numberOfLines={(isDp || isIklan) ? 1 : undefined}
              adjustsFontSizeToFit={isDp || isIklan}
            >
              {(isDp || isIklan) ? rupiah(data?.meta?.nominal) : isSaldo ? Number(data?.meta?.jumlah || 0).toLocaleString('id-ID') : total.toLocaleString('id-ID')}
            </Text>
            {isSaldo ? <Text style={styles.noteText}>belum ditarik</Text> : null}
            {isSaldo && computing ? <ActivityIndicator size="small" color={accent.color} style={{ marginTop: 6 }} /> : null}
          </TouchableOpacity>
          {isSaldo ? <Text style={[styles.noteText, { fontWeight: '800', color: '#475569' }]}>{rupiah(data?.meta?.nominal)}</Text> : null}
          {isDp ? <Text style={[styles.noteText, { fontWeight: '800', color: '#475569' }]}>{total.toLocaleString('id-ID')} DP belum lunas</Text> : null}
          {isDpSebagian ? <Text style={[styles.noteText, { fontWeight: '800', color: '#475569' }]}>DP terpakai sebagian · sisa {rupiah(data?.meta?.nominal)}</Text> : null}
          {isPo ? <Text style={[styles.noteText, { fontWeight: '800', color: '#475569' }]}>Pre Order pending &gt; {Number(data?.meta?.hari || 0).toLocaleString('id-ID')} hari · {rupiah(data?.meta?.total)}</Text> : null}
          {isKilat ? <Text style={[styles.noteText, { fontWeight: '800', color: '#475569' }]}>Kilat belum match {Number(data?.meta?.hari || 0) > 0 ? `≥ ${Number(data?.meta?.hari).toLocaleString('id-ID')} hari` : '(semua umur)'} · {rupiah(data?.meta?.total)}</Text> : null}
          {isIklan ? <Text style={[styles.noteText, { fontWeight: '800', color: '#475569' }]}>biaya iklan hari ini · isi saldo {rupiah(data?.meta?.total_isi)}</Text> : null}
          {isIklan && (Number(data?.meta?.habis || 0) + Number(data?.meta?.mentok || 0)) > 0 ? (
            <Text style={[styles.noteText, { fontWeight: '800', color: IKLAN_WARNA.mentok }]}>
              ⚠ {Number(data?.meta?.habis || 0) > 0 ? `${data!.meta!.habis} toko saldo habis` : ''}{Number(data?.meta?.habis || 0) > 0 && Number(data?.meta?.mentok || 0) > 0 ? ', ' : ''}{Number(data?.meta?.mentok || 0) > 0 ? `${data!.meta!.mentok} toko mentok batas isi saldo` : ''}
            </Text>
          ) : null}
          <View style={styles.bucketList}>
            {(data?.buckets || []).map((b) => {
              const active = !b.pending && (b.count || 0) > 0;
              // "Hari ini (9 Okt)" -> "Hari ini" supaya muat di kartu setengah lebar
              const short = b.label.replace(/s*(.*)s*$/, '');
              return (
                <TouchableOpacity
                  key={b.key}
                  disabled={!active}
                  onPress={() => onOpen(b.key, b.label)}
                  style={[styles.bucketRow, { backgroundColor: active ? bucketColor(b.key) + '14' : '#F3F4F6' }]}
                >
                  <Text style={[styles.bucketLabel, { color: active ? '#374151' : '#9CA3AF' }]} numberOfLines={1}>{short}</Text>
                  <Text style={[styles.bucketCount, { color: active ? bucketColor(b.key) : '#9CA3AF' }]} numberOfLines={1}>
                    {b.pending ? b.note || 'menunggu' : (isSaldo || isIklan) ? `${(b.count || 0).toLocaleString('id-ID')} toko` : (b.count || 0).toLocaleString('id-ID')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {data?.meta?.pembatal ? (
            <View style={styles.pembatalRow}>
              {([['pembeli', 'Pembeli', '#0284C7'], ['seller', 'Seller', '#7C3AED'], ['sistem', 'Sistem', '#64748B'], ['tidak_diketahui', 'Tak diketahui', '#94A3B8']] as const)
                .filter(([k]) => k !== 'tidak_diketahui' || (data.meta!.pembatal![k] || 0) > 0)
                .map(([k, label, color]) => {
                  const n = data.meta!.pembatal![k] || 0;
                  return (
                    <TouchableOpacity key={k} disabled={n === 0} onPress={() => onOpen('all', '', k)} style={[styles.pembatalChip, { borderColor: color }]}>
                      <Text style={[styles.pembatalText, { color }]}>{label}: {n.toLocaleString('id-ID')}</Text>
                    </TouchableOpacity>
                  );
                })}
            </View>
          ) : null}
          {notes.length > 0 && <Text style={styles.noteText}>{notes.join(' · ')}</Text>}
        </>
        )
      )}
    </View>
  );
}

// ─── Layar Dashboard ─────────────────────────────────────────────────────────────────────────────────
export default function DashboardScreen() {
  const navigation = useNavigation<any>();
  const [layout, setLayout] = useState<LayoutItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [persisted, setPersisted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const { begin, isCurrent } = useRequestGuard();

  const loadLayout = useCallback(async () => {
    const id = begin();
    try {
      const r = await fetchDashboardLayout();
      if (!isCurrent(id)) return;
      setLayout(r.layout);
      setCatalog(r.catalog);
      setPersisted(r.persisted);
      setError(null);
    } catch (e: any) {
      if (!isCurrent(id)) return;
      // Gagal memuat: pakai susunan bawaan supaya layar tetap berfungsi
      setLayout((prev) => (prev.length > 0 ? prev : BUILTIN_IDS.map((wid) => ({ id: wid, config: {} }))));
      setError(e?.message || 'Gagal memuat susunan widget');
    } finally {
      if (isCurrent(id)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    loadLayout();
  }, [loadLayout]);

  const onRefresh = () => {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    loadLayout();
  };

  const visible = useMemo(
    () =>
      layout.filter((l) => {
        const def = catalog.find((c) => c.id === l.id);
        return def ? def.platforms.includes('mobile') : BUILTIN_IDS.includes(l.id);
      }),
    [layout, catalog]
  );

  const onSave = async (items: LayoutItem[]) => {
    const r = await saveDashboardLayout(items);
    if (r.ok && r.layout) {
      setLayout(r.layout);
      setManagerOpen(false);
    }
    return { ok: r.ok, reason: r.reason };
  };

  const openDetail = (def: CatalogItem, config: Record<string, any>, bucket: string, bucketLabel: string, pembatal?: string) => {
    navigation.navigate('WidgetDetail', { widgetId: def.id, title: def.title, kind: def.kind, bucket, bucketLabel, config, pembatal });
  };

  // Grid 2 kolom: kartu biasa setengah lebar (kartu terakhir yang sendirian melebar), daftar toko selebar layar
  const renderWidget = (item: LayoutItem) => {
    if (BUILTIN[item.id]) {
      const route = BUILTIN[item.id].route;
      return (
        <View key={item.id} style={styles.half}>
          <BuiltinStatCard widgetId={item.id} refreshKey={refreshKey} onPress={route ? () => navigation.navigate(route) : undefined} />
        </View>
      );
    }
    if (item.id === 'peringatan_toko') return <View key={item.id} style={styles.full}><StoreAlertCard refreshKey={refreshKey} /></View>;
    const def = catalog.find((c) => c.id === item.id);
    if (!def || def.kind === 'kartu') return null;
    return (
      <View key={item.id} style={styles.half}>
        <MonitoringCard def={def} config={item.config} refreshKey={refreshKey} onOpen={(b, l, p) => openDetail(def, item.config, b, l, p)} />
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.hamburger} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#D97706" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Dashboard</Text>
        <TouchableOpacity onPress={() => setManagerOpen(true)} disabled={catalog.length === 0} style={styles.headerBtn}>
          <Ionicons name="options-outline" size={22} color={catalog.length === 0 ? '#D1D5DB' : '#D97706'} />
          <Text style={[styles.headerBtnText, catalog.length === 0 && { color: '#D1D5DB' }]}>Atur</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#D97706" /></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#D97706']} />}
        >
          {error && (
            <View style={styles.warn}>
              <Text style={styles.warnText}>Susunan widget tidak bisa dimuat ({error}). Menampilkan susunan bawaan.</Text>
              <TouchableOpacity onPress={() => { setLoading(true); loadLayout(); }}><Text style={styles.warnLink}>Coba lagi</Text></TouchableOpacity>
            </View>
          )}
          {visible.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Belum ada widget terpasang</Text>
              <Text style={styles.emptySub}>Pasang widget yang kamu butuhkan.</Text>
              <TouchableOpacity style={styles.emptyBtn} onPress={() => setManagerOpen(true)}><Text style={styles.emptyBtnText}>Atur Widget</Text></TouchableOpacity>
            </View>
          ) : (
            <View style={styles.grid}>{visible.map(renderWidget)}</View>
          )}
        </ScrollView>
      )}

      <DashboardWidgetManager
        visible={managerOpen}
        catalog={catalog}
        layout={layout}
        persisted={persisted}
        onClose={() => setManagerOpen(false)}
        onSave={onSave}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  hamburger: { marginRight: 12 },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: '#1F2937' },
  headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerBtnText: { color: '#D97706', fontWeight: '700', fontSize: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 12, paddingBottom: 40, gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  half: { flexGrow: 1, flexBasis: '45%' },
  full: { flexBasis: '100%' },
  card: { flex: 1, backgroundColor: '#FFF', borderRadius: 14, padding: 10, borderLeftWidth: 4, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconWrap: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { flex: 1, fontSize: 12, fontWeight: '800', color: '#111827' },
  bigNumber: { fontSize: 26, fontWeight: '900', marginTop: 6 },
  bucketList: { marginTop: 6, gap: 4 },
  pembatalRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  pembatalChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2 },
  pembatalText: { fontSize: 10, fontWeight: '700' },
  rankHead: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
  rankEmpty: { fontSize: 11, color: '#9CA3AF', marginTop: 2 },
  rankRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6, marginTop: 2 },
  rankTitle: { flex: 1, fontSize: 11, color: '#374151' },
  rankValue: { fontSize: 11, fontWeight: '800' },
  bucketRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, gap: 6 },
  bucketLabel: { flexShrink: 1, fontSize: 11, fontWeight: '600' },
  bucketCount: { fontSize: 12, fontWeight: '800' },
  subText: { fontSize: 11, color: '#6B7280', marginTop: 2 },
  errText: { color: '#DC2626', fontSize: 13, marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontSize: 12, fontWeight: '700' },
  noteText: { fontSize: 10, color: '#9CA3AF', marginTop: 6 },
  alertRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  alertText: { flex: 1, fontSize: 12, color: '#374151' },
  warn: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A', borderWidth: 1, borderRadius: 10, padding: 12 },
  warnText: { color: '#92400E', fontSize: 12 },
  warnLink: { color: '#B45309', fontWeight: '700', marginTop: 6 },
  emptyBox: { alignItems: 'center', padding: 32, backgroundColor: '#FFF', borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#D1D5DB' },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#374151' },
  emptySub: { fontSize: 13, color: '#6B7280', marginTop: 4 },
  emptyBtn: { marginTop: 14, backgroundColor: '#D97706', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  emptyBtnText: { color: '#FFF', fontWeight: '700' },
});
