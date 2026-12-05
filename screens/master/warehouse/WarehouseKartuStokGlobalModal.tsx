import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import type { WarehouseRecord } from './types';

/**
 * Kartu Stok Global gudang: semua keluar-masuk semua barang di satu gudang pada rentang tanggal.
 * Pemilih tanggal ala trip.com: ketuk pertama = tanggal mulai, ketuk kedua = tanggal akhir.
 * Endpoint: GET /get/warehouse/:id/kartustok-global?start=YYYY-MM-DD&end=YYYY-MM-DD
 */

interface Props {
  warehouse: WarehouseRecord | null; // null = tertutup
  onClose: () => void;
}

interface GlobalRow {
  tanggal: string;
  sku: string;
  nama_barang: string;
  from: string;
  masuk: number;
  keluar: number;
  totalqty?: number;
  shop_name?: string;
  nama?: string;
  keterangan?: string;
}

interface Summary {
  total_sku: number;
  total_baris: number;
  total_masuk: number;
  total_keluar: number;
  truncated: boolean;
}

const HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const labelTanggal = (s: string | null) => {
  if (!s) return '—';
  const d = parse(s);
  return `${pad(d.getDate())} ${BULAN[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
};

/** Sel kalender sebuah bulan: null = kosong (Senin sebagai kolom pertama). */
function monthCells(year: number, month: number): Array<string | null> {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: Array<string | null> = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(fmt(new Date(year, month, d)));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export default function WarehouseKartuStokGlobalModal({ warehouse, onClose }: Props): React.JSX.Element {
  const insets = useScreenInsets();
  const guard = useRequestGuard();

  const [phase, setPhase] = useState<'pick' | 'result'>('pick');
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [cursor, setCursor] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<GlobalRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);

  const today = fmt(new Date());

  // Setiap gudang dibuka: kembali ke kalender kosong dan batalkan permintaan lama.
  useEffect(() => {
    guard.invalidate();
    setPhase('pick');
    setStart(null);
    setEnd(null);
    setRows([]);
    setSummary(null);
    setLoading(false);
    const n = new Date();
    setCursor(new Date(n.getFullYear(), n.getMonth(), 1));
  }, [warehouse?.id, guard]);

  const pick = (d: string) => {
    if (!start || (start && end)) {
      setStart(d);
      setEnd(null);
    } else if (d < start) {
      setStart(d);
    } else {
      setEnd(d);
    }
  };

  const preset = (s: Date, e: Date) => {
    setStart(fmt(s));
    setEnd(fmt(e));
    setCursor(new Date(s.getFullYear(), s.getMonth(), 1));
  };

  const load = useCallback(async () => {
    if (!warehouse || !start || !end) return;
    const requestId = guard.begin();
    setPhase('result');
    setLoading(true);
    setRows([]);
    setSummary(null);
    try {
      const res = await ApiService.get(
        `/get/warehouse/${warehouse.id}/kartustok-global?start=${start}&end=${end}`
      );
      if (!guard.isCurrent(requestId)) return;
      if (res?.status) {
        setRows(Array.isArray(res.data) ? res.data : []);
        setSummary(res.summary || null);
      } else {
        Alert.alert('Gagal Memuat', res?.reason || 'Gagal memuat kartu stok global');
        setPhase('pick');
      }
    } catch (e: any) {
      if (!guard.isCurrent(requestId)) return;
      Alert.alert('Error', e?.message || 'Gagal memuat kartu stok global');
      setPhase('pick');
    } finally {
      if (guard.isCurrent(requestId)) setLoading(false);
    }
  }, [warehouse, start, end, guard]);

  const close = () => {
    guard.invalidate();
    onClose();
  };

  const renderMonth = (base: Date) => {
    const cells = monthCells(base.getFullYear(), base.getMonth());
    // Pratinjau tidak ada di layar sentuh; sorot hanya pilihan final / tanggal mulai.
    return (
      <View style={styles.month}>
        <Text style={styles.monthTitle}>
          {BULAN[base.getMonth()]} {base.getFullYear()}
        </Text>
        <View style={styles.weekRow}>
          {HARI.map(h => (
            <Text key={h} style={styles.weekDay}>{h}</Text>
          ))}
        </View>
        <View style={styles.grid}>
          {cells.map((d, i) => {
            if (!d) return <View key={`e${i}`} style={styles.cell} />;
            const isStart = d === start;
            const isEnd = d === end;
            const inRange = !!(start && end && d > start && d < end);
            const solid = isStart || isEnd;
            const band = inRange || (!!start && !!end && start !== end && solid);
            return (
              <TouchableOpacity
                key={d}
                style={[
                  styles.cell,
                  band && styles.cellBand,
                  isStart && !!end && start !== end && styles.cellBandStart,
                  isEnd && start !== end && styles.cellBandEnd,
                ]}
                activeOpacity={0.7}
                onPress={() => pick(d)}
              >
                <View
                  style={[
                    styles.dayCircle,
                    solid && styles.dayCircleSolid,
                    !solid && d === today && styles.dayCircleToday,
                  ]}
                >
                  <Text style={[styles.dayText, solid && styles.dayTextSolid]}>
                    {Number(d.slice(8))}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  const nextMonth = useMemo(
    () => new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1),
    [cursor]
  );
  const jumlahHari = start && end ? Math.round((parse(end).getTime() - parse(start).getTime()) / 86400000) + 1 : 0;

  const renderRow = ({ item }: { item: GlobalRow }) => (
    <View style={styles.rowCard}>
      <View style={styles.rowTop}>
        <Text style={styles.rowTanggal}>{item.tanggal}</Text>
        <View style={styles.jenisBadge}>
          <Text style={styles.jenisText}>{item.from}</Text>
        </View>
      </View>
      <Text style={styles.rowNama} numberOfLines={2}>
        {item.sku} · {item.nama_barang}
      </Text>
      <View style={styles.rowQty}>
        {item.masuk ? <Text style={styles.qtyMasuk}>+{item.masuk}</Text> : null}
        {item.keluar ? <Text style={styles.qtyKeluar}>-{item.keluar}</Text> : null}
        {item.totalqty !== undefined && (
          <Text style={styles.qtySaldo}>Saldo barang: {item.totalqty}</Text>
        )}
      </View>
      {!!(item.shop_name || item.keterangan || item.nama) && (
        <Text style={styles.rowKet} numberOfLines={2}>
          {[item.shop_name, item.nama, item.keterangan].filter(Boolean).join(' · ')}
        </Text>
      )}
    </View>
  );

  return (
    <Modal visible={!!warehouse} animationType="slide" onRequestClose={close}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.headerBtn} onPress={phase === 'result' ? () => { guard.invalidate(); setLoading(false); setPhase('pick'); } : close}>
            <Ionicons name={phase === 'result' ? 'arrow-back' : 'close'} size={24} color="#f59e0b" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>Kartu Stok Global</Text>
            <Text style={styles.headerSub} numberOfLines={1}>{warehouse?.name}</Text>
          </View>
          {phase === 'result' && (
            <TouchableOpacity style={styles.headerBtn} onPress={close}>
              <Ionicons name="close" size={24} color="#6b7280" />
            </TouchableOpacity>
          )}
        </View>

        {phase === 'pick' ? (
          <View style={{ flex: 1 }}>
            <View style={styles.presetRow}>
              {[
                { l: 'Hari ini', f: () => preset(new Date(), new Date()) },
                { l: '7 hari', f: () => preset(new Date(Date.now() - 6 * 86400000), new Date()) },
                { l: '30 hari', f: () => preset(new Date(Date.now() - 29 * 86400000), new Date()) },
                {
                  l: 'Bulan ini',
                  f: () => preset(new Date(new Date().getFullYear(), new Date().getMonth(), 1), new Date()),
                },
              ].map(p => (
                <TouchableOpacity key={p.l} style={styles.presetChip} onPress={p.f}>
                  <Text style={styles.presetText}>{p.l}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.rangeBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rangeLabel}>Tanggal mulai</Text>
                <Text style={[styles.rangeValue, !!start && !end && styles.rangeActive]}>{labelTanggal(start)}</Text>
              </View>
              <Ionicons name="arrow-forward" size={16} color="#9ca3af" />
              <View style={{ flex: 1, paddingLeft: 12 }}>
                <Text style={styles.rangeLabel}>Tanggal akhir</Text>
                <Text style={[styles.rangeValue, !!start && !end && styles.rangeActive]}>{labelTanggal(end)}</Text>
              </View>
              {jumlahHari > 0 && <Text style={styles.dayCount}>{jumlahHari} hari</Text>}
            </View>

            <View style={styles.navRow}>
              <TouchableOpacity
                style={styles.navBtn}
                onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              >
                <Ionicons name="chevron-back" size={22} color="#374151" />
              </TouchableOpacity>
              <Text style={styles.hint}>
                {!start ? 'Ketuk tanggal mulai' : !end ? 'Ketuk tanggal akhir' : 'Ketuk tanggal lain untuk memilih ulang'}
              </Text>
              <TouchableOpacity
                style={styles.navBtn}
                onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              >
                <Ionicons name="chevron-forward" size={22} color="#374151" />
              </TouchableOpacity>
            </View>

            <FlatList
              data={[cursor, nextMonth]}
              keyExtractor={m => fmt(m)}
              renderItem={({ item }) => renderMonth(item)}
              contentContainerStyle={{ paddingBottom: 16 }}
            />

            <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
              <TouchableOpacity
                style={[styles.applyBtn, !(start && end) && styles.applyBtnOff]}
                disabled={!(start && end)}
                onPress={load}
              >
                <Text style={styles.applyText}>Tampilkan</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <Text style={styles.resultRange}>
              {labelTanggal(start)} s/d {labelTanggal(end)}
            </Text>
            {summary && (
              <View style={styles.sumRow}>
                <Text style={styles.sumChip}>{summary.total_sku} barang</Text>
                <Text style={styles.sumChip}>{summary.total_baris} mutasi</Text>
                <Text style={[styles.sumChip, styles.qtyMasuk]}>Masuk {summary.total_masuk}</Text>
                <Text style={[styles.sumChip, styles.qtyKeluar]}>Keluar {summary.total_keluar}</Text>
              </View>
            )}
            {summary?.truncated && (
              <Text style={styles.warn}>Hanya 1500 barang pertama (urut nama) yang dihitung.</Text>
            )}
            {loading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" color="#f59e0b" />
              </View>
            ) : rows.length === 0 ? (
              <View style={styles.center}>
                <Ionicons name="information-circle-outline" size={52} color="#9ca3af" />
                <Text style={styles.emptyText}>Tidak ada keluar-masuk barang pada rentang tanggal ini</Text>
              </View>
            ) : (
              <FlatList
                data={rows}
                keyExtractor={(_, i) => String(i)}
                renderItem={renderRow}
                contentContainerStyle={{ padding: 12, paddingBottom: Math.max(insets.bottom, 12) + 8 }}
                initialNumToRender={20}
              />
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}

const CELL = `${100 / 7}%` as const;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: '#e5e7eb', gap: 4,
  },
  headerBtn: { padding: 8 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#111827' },
  headerSub: { fontSize: 12, color: '#6b7280' },

  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  presetChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#f3f4f6' },
  presetText: { fontSize: 12, color: '#374151', fontWeight: '600' },

  rangeBox: {
    flexDirection: 'row', alignItems: 'center', margin: 12, padding: 12,
    borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12,
  },
  rangeLabel: { fontSize: 11, color: '#6b7280' },
  rangeValue: { fontSize: 15, fontWeight: '700', color: '#111827', marginTop: 2 },
  rangeActive: { color: '#b45309' },
  dayCount: { fontSize: 12, fontWeight: '700', color: '#b45309', backgroundColor: '#fef3c7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },

  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  navBtn: { padding: 8 },
  hint: { fontSize: 12, color: '#6b7280' },

  month: { paddingHorizontal: 12, paddingBottom: 14 },
  monthTitle: { textAlign: 'center', fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 6 },
  weekRow: { flexDirection: 'row' },
  weekDay: { width: CELL, textAlign: 'center', fontSize: 11, color: '#9ca3af', paddingBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: CELL, height: 42, alignItems: 'center', justifyContent: 'center' },
  cellBand: { backgroundColor: '#fef3c7' },
  cellBandStart: { borderTopLeftRadius: 21, borderBottomLeftRadius: 21 },
  cellBandEnd: { borderTopRightRadius: 21, borderBottomRightRadius: 21 },
  dayCircle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  dayCircleSolid: { backgroundColor: '#f59e0b' },
  dayCircleToday: { borderColor: '#f59e0b' },
  dayText: { fontSize: 14, color: '#111827' },
  dayTextSolid: { color: '#000', fontWeight: '700' },

  footer: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#e5e7eb', backgroundColor: '#fff' },
  applyBtn: { backgroundColor: '#f59e0b', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  applyBtnOff: { backgroundColor: '#e5e7eb' },
  applyText: { fontSize: 15, fontWeight: '700', color: '#000' },

  resultRange: { textAlign: 'center', fontSize: 13, color: '#6b7280', paddingTop: 10 },
  sumRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingTop: 8 },
  sumChip: { fontSize: 12, fontWeight: '600', color: '#374151', backgroundColor: '#f3f4f6', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' },
  warn: { fontSize: 12, color: '#b45309', paddingHorizontal: 12, paddingTop: 6 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyText: { marginTop: 10, fontSize: 14, color: '#6b7280', textAlign: 'center' },

  rowCard: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, marginBottom: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowTanggal: { fontSize: 12, color: '#6b7280' },
  jenisBadge: { backgroundColor: '#eff6ff', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  jenisText: { fontSize: 11, fontWeight: '700', color: '#2563eb' },
  rowNama: { fontSize: 14, fontWeight: '600', color: '#111827', marginTop: 6 },
  rowQty: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  qtyMasuk: { fontSize: 14, fontWeight: '700', color: '#16a34a' },
  qtyKeluar: { fontSize: 14, fontWeight: '700', color: '#dc2626' },
  qtySaldo: { fontSize: 12, color: '#6b7280', marginLeft: 'auto' },
  rowKet: { fontSize: 12, color: '#6b7280', marginTop: 4 },
});
