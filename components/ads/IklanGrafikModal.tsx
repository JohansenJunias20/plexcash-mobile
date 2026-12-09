import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import { useRequestGuard } from '../../hooks/useRequestGuard';

// Grafik harian Iklan Produk Otomatis (GET /get/shopee/ads/gms_trend), cermin dialog di website.
// Diagram batang dari View biasa supaya bisa dikirim lewat OTA (tanpa modul native baru).

interface Titik { date: string; impression: number | null; clicks: number | null; orders: number | null; }
interface Data { points: Titik[]; dimuat: number; total: number; computing: boolean; error: string | null; }

export interface GrafikTarget {
  shopId: number;
  campaignId: number;
  /** 0 = seluruh Iklan Produk Otomatis */
  itemId: number;
  judul: string;
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (iso: string) => `${Number(iso.slice(8, 10))} ${BULAN[Number(iso.slice(5, 7)) - 1]}`;
const angka = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const persen = (n: number) => `${(Math.round(n * 100) / 100).toString().replace('.', ',')}%`;
const bagi = (a: number | null, b: number | null) => (a === null || b === null ? null : b > 0 ? (a / b) * 100 : 0);

function Batang({ judul, ringkas, warna, points, nilai, format }: {
  judul: string; ringkas: string; warna: string; points: Titik[];
  nilai: (number | null)[]; format: (n: number) => string;
}) {
  const [pilih, setPilih] = useState<number | null>(null);
  const maks = Math.max(0, ...nilai.map((v) => v || 0));
  const i = pilih !== null && pilih < points.length ? pilih : points.length - 1;
  const v = nilai[i];
  return (
    <View style={styles.kartu}>
      <View style={styles.atas}>
        <Text style={[styles.judul, { color: warna }]}>{judul}</Text>
        <Text style={styles.meta}>{ringkas}</Text>
      </View>
      <Text style={styles.terpilih}>
        {points[i] ? `${tgl(points[i].date)}: ${v === null || v === undefined ? 'belum dimuat' : format(v)}` : ''}
      </Text>
      <View style={styles.area}>
        {nilai.map((n, x) => (
          <TouchableOpacity key={points[x].date} style={styles.kolom} activeOpacity={0.7} onPress={() => setPilih(x)}>
            <View
              style={{
                height: n === null || !maks ? 2 : Math.max(2, (n / maks) * 90),
                backgroundColor: n === null ? '#E5E7EB' : warna,
                opacity: x === i ? 1 : 0.55,
                borderTopLeftRadius: 2,
                borderTopRightRadius: 2,
              }}
            />
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.atas}>
        <Text style={styles.sumbu}>{points[0] ? tgl(points[0].date) : ''}</Text>
        <Text style={styles.sumbu}>tertinggi {format(maks)}</Text>
        <Text style={styles.sumbu}>{points.length ? tgl(points[points.length - 1].date) : ''}</Text>
      </View>
    </View>
  );
}

export default function IklanGrafikModal({ target, onClose }: { target: GrafikTarget | null; onClose: () => void }) {
  const insets = useScreenInsets();
  const [days, setDays] = useState(14);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const guard = useRequestGuard();

  useEffect(() => {
    setData(null);
    setError('');
    if (!target) return;
    const requestId = guard.begin();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const muat = async () => {
      try {
        const q = `id_ecommerce=${target.shopId}&days=${days}`
          + (target.itemId ? `&item_id=${target.itemId}` : `&campaign_id=${target.campaignId}`);
        const res = await ApiService.get(`/get/shopee/ads/gms_trend?${q}`);
        if (!guard.isCurrent(requestId)) return;
        if (!res?.status) throw new Error(res?.message || res?.reason || 'Gagal memuat grafik');
        setData(res.data);
        if (res.data.computing) timer = setTimeout(muat, 2500);
      } catch (e: any) {
        if (guard.isCurrent(requestId)) setError(String(e?.message || e));
      }
    };
    muat();
    return () => {
      guard.invalidate();
      if (timer) clearTimeout(timer);
    };
  }, [target, days, guard]);

  const points = data?.points || [];
  const total = points.reduce(
    (a, p) => ({ impression: a.impression + (p.impression || 0), clicks: a.clicks + (p.clicks || 0), orders: a.orders + (p.orders || 0) }),
    { impression: 0, clicks: 0, orders: 0 }
  );

  return (
    <Modal visible={!!target} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.full, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8}><Ionicons name="close" size={24} color="#374151" /></TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Grafik Iklan</Text>
            <Text style={styles.meta} numberOfLines={1}>{target?.judul}</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 16, gap: 10 }}>
          <View style={styles.periode}>
            {[7, 14, 30].map((n) => (
              <TouchableOpacity key={n} style={[styles.chip, days === n && styles.chipAktif]} onPress={() => setDays(n)}>
                <Text style={[styles.chipText, days === n && { color: '#FFF' }]}>{n} hari</Text>
              </TouchableOpacity>
            ))}
          </View>
          {!!error && <Text style={[styles.meta, { color: '#B91C1C' }]}>{error}</Text>}
          {!error && (!data || data.computing) && (
            <View style={styles.memuat}>
              <ActivityIndicator color="#4f46e5" />
              <Text style={styles.meta}>
                {data ? `Mengambil dari Shopee: ${data.dimuat} dari ${data.total} hari…` : 'Mengambil dari Shopee…'}
              </Text>
            </View>
          )}
          {!!data?.error && !data.computing && (
            <Text style={[styles.meta, { color: '#E65100' }]}>
              Sebagian hari gagal dimuat ({data.error}). Buka lagi grafik ini sekitar 1 menit lagi.
            </Text>
          )}
          {!!data && data.dimuat > 0 && (
            <>
              <Batang judul="Dilihat" ringkas={`${angka(total.impression)} kali`} warna="#1565C0" points={points}
                nilai={points.map((p) => p.impression)} format={angka} />
              <Batang judul="Klik" ringkas={`${angka(total.clicks)} klik · CTR ${persen(bagi(total.clicks, total.impression) || 0)}`}
                warna="#EE4D2D" points={points} nilai={points.map((p) => p.clicks)} format={angka} />
              <Batang judul="CVR (pesanan / klik)" ringkas={`${persen(bagi(total.orders, total.clicks) || 0)} · ${angka(total.orders)} pesanan`}
                warna="#2E7D32" points={points} nilai={points.map((p) => bagi(p.orders, p.clicks))} format={persen} />
              <Text style={styles.meta}>Ketuk batang untuk melihat angka per hari. Angka hari ini belum penuh.</Text>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  meta: { fontSize: 12, color: '#6B7280' },
  periode: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, backgroundColor: '#E5E7EB' },
  chipAktif: { backgroundColor: '#4f46e5' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#374151' },
  memuat: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kartu: { backgroundColor: '#FFF', borderRadius: 10, padding: 12, gap: 4 },
  atas: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  judul: { fontSize: 14, fontWeight: '700' },
  terpilih: { fontSize: 13, fontWeight: '700', color: '#111827' },
  area: { flexDirection: 'row', alignItems: 'flex-end', height: 92, gap: 2, borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  kolom: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  sumbu: { fontSize: 10.5, color: '#9CA3AF' },
});
