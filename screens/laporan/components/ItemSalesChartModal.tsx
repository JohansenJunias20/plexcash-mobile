import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import { WebView } from 'react-native-webview';

import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { useScreenInsets } from '../../../hooks/useScreenInsets';

export interface ItemSalesChartTarget {
  id: number | null;
  nama: string;
  sku: string;
  isBundling: boolean;
}

interface Props {
  visible: boolean;
  item: ItemSalesChartTarget | null;
  startDate: Date;
  endDate: Date;
  /** 0 = semua toko + offline (sama dengan tab toko di layar Laporan Barang) */
  storeId: number;
  storeName: string;
  onClose: () => void;
}

// Rentang tanggal inklusif; aman untuk tanggal awal = tanggal akhir
function buildDays(start: Date, end: Date): string[] {
  const days: string[] = [];
  const cur = moment(start).startOf('day');
  const last = moment(end).startOf('day');
  while (cur.isSameOrBefore(last, 'day')) {
    days.push(cur.format('YYYY-MM-DD'));
    cur.add(1, 'day');
  }
  return days;
}

/**
 * Grafik penjualan KHUSUS satu barang, memakai tanggal awal/akhir & tab toko yang sedang aktif di layar Laporan Barang.
 * Hitungan qty sama dengan "Total Qty Terjual" di Ringkasan (ecer + dari bundling; barang bundling dihitung per paket).
 */
export default function ItemSalesChartModal({ visible, item, startDate, endDate, storeId, storeName, onClose }: Props) {
  const insets = useScreenInsets();
  const { width } = useWindowDimensions();
  const chartHeight = Math.round(Math.min(380, Math.max(260, width * 0.9)));
  const guard = useRequestGuard();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<{ ecer: any[]; bundling: any[] }>({ ecer: [], bundling: [] });

  const itemId = item?.id ?? null;
  const isBundling = Boolean(item?.isBundling);
  const startKey = moment(startDate).format('YYYY-MM-DD');
  const endKey = moment(endDate).format('YYYY-MM-DD');

  // Ambil data setiap kali modal dibuka / barang / tanggal berganti; hasil permintaan lama diabaikan (aturan 35)
  useEffect(() => {
    const requestId = guard.begin();
    setRows({ ecer: [], bundling: [] });
    setError('');
    if (!visible || itemId == null) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const startStr = moment(startKey).startOf('day').format('YYYY-MM-DD HH:mm:ss');
    const endStr = moment(endKey).endOf('day').format('YYYY-MM-DD HH:mm:ss');
    const url =
      `/get/detailpenjualanonline?id_barang=${isBundling ? 0 : itemId}&id_bundling=${isBundling ? itemId : 0}` +
      `&startDate=${startStr}&endDate=${endStr}`;
    ApiService.get(url)
      .then((res: any) => {
        if (!guard.isCurrent(requestId)) return;
        if (res && res.status) {
          setRows({
            ecer: [...(res.data || []), ...(res.data_offline || [])],
            bundling: [...(res.data2 || []), ...(res.data2_offline || [])],
          });
        } else {
          setError(res?.reason || 'Gagal memuat data penjualan');
        }
      })
      .catch(() => {
        if (!guard.isCurrent(requestId)) return;
        setError('Gagal memuat data penjualan');
      })
      .finally(() => {
        if (guard.isCurrent(requestId)) setLoading(false);
      });
    return () => guard.invalidate();
  }, [visible, itemId, isBundling, startKey, endKey, guard]);

  const series = useMemo(() => {
    const days = buildDays(startDate, endDate);
    const idx = new Map<string, number>();
    days.forEach((d, i) => idx.set(d, i));
    const total = days.map(() => 0);
    let ecerQty = 0;
    let bundlingQty = 0;
    const matchStore = (idEcom: any) => storeId === 0 || Number(idEcom) === Number(storeId);
    const add = (tanggal: any, qty: number) => {
      const i = idx.get(String(tanggal).slice(0, 10));
      if (i === undefined) return;
      total[i] += qty;
    };

    if (item) {
      if (item.isBundling) {
        for (const bd of rows.bundling) {
          if (!matchStore(bd.id_ecommerce)) continue;
          const matched = bd.id != null && item.id != null ? Number(bd.id) === Number(item.id) : bd.sku == item.sku;
          if (!matched) continue;
          const q = Number(bd.tot_qty) || 0;
          bundlingQty += q;
          add(bd.tanggal, q);
        }
      } else {
        for (const dt of rows.ecer) {
          if (!matchStore(dt.id_ecommerce)) continue;
          const matched = dt.id != null && item.id != null ? Number(dt.id) === Number(item.id) : Boolean(item.sku && dt.sku == item.sku);
          if (!matched) continue;
          const q = Number(dt.tot_qty) || 0;
          ecerQty += q;
          add(dt.tanggal, q);
        }
        for (const bd of rows.bundling) {
          if (!matchStore(bd.id_ecommerce)) continue;
          if (Array.isArray(bd.children) && bd.children.length > 0) {
            if (!item.sku) continue;
            for (const child of bd.children) {
              if (child.sku == item.sku) {
                const q = (Number(bd.tot_qty) || 0) * (Number(child.qty_required) || 1);
                bundlingQty += q;
                add(bd.tanggal, q);
              }
            }
          } else if (!Array.isArray(bd.children)) {
            const q = (Number(bd.tot_qty) || 0) * (Number(bd.qty_required) || 1);
            bundlingQty += q;
            add(bd.tanggal, q);
          }
        }
      }
    }

    const sum = total.reduce((a, b) => a + b, 0);
    let peakIdx = -1;
    total.forEach((v, i) => {
      if (v > 0 && (peakIdx < 0 || v > total[peakIdx])) peakIdx = i;
    });
    return { days, total, sum, ecerQty, bundlingQty, peakIdx };
  }, [rows, item, storeId, startDate, endDate]);

  const unit = isBundling ? 'paket' : 'pcs';
  const label = item ? (isBundling ? `[Bundling] ${item.nama}` : item.nama) : '';

  const html = useMemo(() => {
    const labelJs = JSON.stringify(label.length > 45 ? `${label.substring(0, 45)}…` : label);
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0">
        <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
        <style>
          body { margin: 0; padding: 10px; background-color: #fff; font-family: sans-serif; }
          #chartContainer { position: relative; height: 95vh; width: 100vw; }
        </style>
      </head>
      <body>
        <div id="chartContainer"><canvas id="myChart"></canvas></div>
        <script>
          new Chart(document.getElementById('myChart').getContext('2d'), {
            type: 'line',
            data: {
              labels: ${JSON.stringify(series.days)},
              datasets: [{
                label: ${labelJs},
                data: ${JSON.stringify(series.total)},
                fill: false,
                borderColor: '#2563eb',
                backgroundColor: '#2563eb',
                tension: 0.1
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { position: 'top', labels: { boxWidth: 12 } } },
              scales: {
                y: { beginAtZero: true, ticks: { precision: 0 } },
                x: { ticks: { maxRotation: 45, minRotation: 45 } }
              }
            }
          });
        </script>
      </body>
      </html>
    `;
  }, [series, label]);
  const source = useMemo(() => ({ html }), [html]);

  const avg = series.days.length > 0 ? series.sum / series.days.length : 0;

  return (
    // Pola sama dengan KartuStokModal (transparent + overlay + sheet). Modal layar penuh biasa di iOS pernah
    // meninggalkan tinggi layar induk lebih pendek (bagian bawah kosong) setelah ditutup.
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.overlay, { paddingTop: insets.top }]}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.title} numberOfLines={2}>{label}</Text>
            <Text style={styles.subtitle} numberOfLines={2}>
              {item?.sku ? `SKU: ${item.sku} · ` : ''}
              {storeName} · {moment(startDate).format('DD MMM YYYY')} - {moment(endDate).format('DD MMM YYYY')}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={24} color="#374151" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
          <View style={[styles.chartBox, { height: chartHeight }]}>
            {loading && (
              <View style={styles.loaderOverlay}>
                <ActivityIndicator size="large" color="#3b82f6" />
              </View>
            )}
            {visible && !loading && !error && (
              <WebView
                source={source}
                style={styles.webview}
                javaScriptEnabled
                scalesPageToFit
                scrollEnabled={false}
              />
            )}
            {!loading && !!error && (
              <View style={styles.loaderOverlay}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
          </View>

          {!loading && !error && (
            <View style={styles.statsCard}>
              <View style={styles.statRow}>
                <Text style={styles.statLabel}>Total terjual</Text>
                <Text style={styles.statValue}>{series.sum.toLocaleString('id-ID')} {unit}</Text>
              </View>
              {!isBundling && series.bundlingQty > 0 && (
                <View style={styles.statRow}>
                  <Text style={styles.statLabel}>Ecer + Bundling</Text>
                  <Text style={[styles.statValue, { color: '#7c3aed' }]}>
                    {series.ecerQty.toLocaleString('id-ID')} + {series.bundlingQty.toLocaleString('id-ID')}
                  </Text>
                </View>
              )}
              <View style={styles.statRow}>
                <Text style={styles.statLabel}>Rata-rata per hari</Text>
                <Text style={styles.statValue}>
                  {avg.toLocaleString('id-ID', { maximumFractionDigits: 1 })} {unit}
                </Text>
              </View>
              <View style={styles.statRow}>
                <Text style={styles.statLabel}>Hari tertinggi</Text>
                <Text style={styles.statValue}>
                  {series.peakIdx >= 0
                    ? `${moment(series.days[series.peakIdx]).format('DD MMM')} (${series.total[series.peakIdx].toLocaleString('id-ID')} ${unit})`
                    : '-'}
                </Text>
              </View>
              {series.sum === 0 && (
                <Text style={styles.emptyNote}>Tidak ada penjualan barang ini pada rentang tanggal & toko tersebut.</Text>
              )}
            </View>
          )}
        </ScrollView>
      </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  container: { flex: 1, backgroundColor: '#f9fafb', borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'flex-start', padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  title: { fontSize: 16, fontWeight: '700', color: '#111827' },
  subtitle: { fontSize: 12, color: '#6b7280', marginTop: 3 },
  closeBtn: { padding: 4 },
  chartBox: { backgroundColor: '#fff', marginHorizontal: 12, marginTop: 12, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', overflow: 'hidden' },
  webview: { flex: 1, backgroundColor: 'transparent' },
  loaderOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.8)', padding: 16 },
  errorText: { fontSize: 13, color: '#b91c1c', textAlign: 'center' },
  statsCard: { backgroundColor: '#fff', margin: 12, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
  statLabel: { fontSize: 13, color: '#6b7280' },
  statValue: { fontSize: 14, fontWeight: '700', color: '#111827' },
  emptyNote: { fontSize: 12, color: '#9ca3af', marginTop: 6 },
});
