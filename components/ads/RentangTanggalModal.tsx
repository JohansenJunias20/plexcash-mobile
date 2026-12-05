import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

// Paritas web: Server/view/Components/core/Ecommerce/IklanShopee/RentangTanggal.tsx
// Kalender rentang ala trip.com: ketuk tanggal pertama = mulai, ketuk tanggal kedua = selesai.
// Batas Shopee Ads: rentang performa maksimal 1 bulan per permintaan.
export const MAX_RANGE_DAYS = 30;

const pad = (n: number) => String(n).padStart(2, '0');
const toStr = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m: m - 1, d };
};
export const addDays = (s: string, n: number): string => {
  const { y, m, d } = parse(s);
  const dt = new Date(Date.UTC(y, m, d + n));
  return toStr(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
};
export const diffDays = (a: string, b: string): number => {
  const pa = parse(a);
  const pb = parse(b);
  return Math.round((Date.UTC(pb.y, pb.m, pb.d) - Date.UTC(pa.y, pa.m, pa.d)) / 86400000);
};

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export const formatTanggalPendek = (s: string): string => {
  const { y, m, d } = parse(s);
  return `${d} ${BULAN_PENDEK[m]} ${y}`;
};
export const formatRentang = (start: string, end: string): string =>
  start === end ? formatTanggalPendek(start) : `${formatTanggalPendek(start)} – ${formatTanggalPendek(end)}`;

interface Props {
  visible: boolean;
  onClose: () => void;
  start: string;
  end: string;
  maxDate: string; // hari terakhir yang boleh dipilih (hari ini GMT+7)
  onApply: (start: string, end: string) => void;
}

const ACCENT = '#4f46e5';

export default function RentangTanggalModal({ visible, onClose, start, end, maxDate, onApply }: Props) {
  const insets = useSafeAreaInsets();
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState<string | null>(end);
  const [view, setView] = useState({ y: parse(end).y, m: parse(end).m });

  // Tiap kali dibuka, mulai dari pilihan aktif.
  useEffect(() => {
    if (visible) {
      setFrom(start);
      setTo(end);
      setView({ y: parse(end).y, m: parse(end).m });
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const picking = to === null;
  const lo = to === null ? from : from <= to ? from : to;
  const hi = to === null ? from : from <= to ? to : from;

  const isDisabled = (s: string) => {
    if (s > maxDate) return true;
    if (picking) return Math.abs(diffDays(from, s)) > MAX_RANGE_DAYS - 1;
    return false;
  };

  const onPick = (s: string) => {
    if (isDisabled(s)) return;
    if (!picking) {
      setFrom(s);
      setTo(null);
      return;
    }
    if (s < from) {
      setTo(from);
      setFrom(s);
    } else {
      setTo(s);
    }
  };

  const shiftMonth = (delta: number) =>
    setView((v) => {
      const t = v.y * 12 + v.m + delta;
      return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
    });
  const maxP = parse(maxDate);
  const canNext = view.y * 12 + view.m < maxP.y * 12 + maxP.m;

  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Senin = kolom pertama
  const total = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(toStr(view.y, view.m, d));
  while (cells.length % 7 !== 0) cells.push(null);

  const presets = [
    { label: 'Hari ini', s: maxDate, e: maxDate },
    { label: 'Kemarin', s: addDays(maxDate, -1), e: addDays(maxDate, -1) },
    { label: '7 hari', s: addDays(maxDate, -6), e: maxDate },
    { label: '14 hari', s: addDays(maxDate, -13), e: maxDate },
    { label: '30 hari', s: addDays(maxDate, -29), e: maxDate },
  ];

  const days = diffDays(lo, hi) + 1;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
        <Text style={styles.title}>Pilih Rentang Tanggal</Text>

        <View style={styles.presetRow}>
          {presets.map((p) => (
            <TouchableOpacity key={p.label} style={styles.presetBtn} onPress={() => onApply(p.s, p.e)}>
              <Text style={styles.presetText}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.monthRow}>
          <TouchableOpacity onPress={() => shiftMonth(-1)} style={styles.navBtn} hitSlop={8}>
            <Ionicons name="chevron-back" size={20} color="#374151" />
          </TouchableOpacity>
          <Text style={styles.monthText}>
            {BULAN[view.m]} {view.y}
          </Text>
          <TouchableOpacity onPress={() => shiftMonth(1)} disabled={!canNext} style={[styles.navBtn, !canNext && { opacity: 0.3 }]} hitSlop={8}>
            <Ionicons name="chevron-forward" size={20} color="#374151" />
          </TouchableOpacity>
        </View>

        <View style={styles.grid}>
          {HARI.map((h) => (
            <View key={h} style={styles.cell}>
              <Text style={styles.dow}>{h}</Text>
            </View>
          ))}
          {cells.map((s, i) => {
            if (!s) return <View key={`e${i}`} style={styles.cell} />;
            const disabled = isDisabled(s);
            const isEdge = s === lo || s === hi;
            const inRange = s >= lo && s <= hi;
            const single = lo === hi;
            return (
              <TouchableOpacity
                key={s}
                activeOpacity={0.7}
                disabled={disabled}
                onPress={() => onPick(s)}
                style={[
                  styles.cell,
                  inRange && { backgroundColor: ACCENT + '22' },
                  isEdge && {
                    backgroundColor: ACCENT,
                    borderTopLeftRadius: s === lo ? 8 : 0,
                    borderBottomLeftRadius: s === lo ? 8 : 0,
                    borderTopRightRadius: s === hi ? 8 : 0,
                    borderBottomRightRadius: s === hi ? 8 : 0,
                    ...(single ? { borderRadius: 8 } : null),
                  },
                ]}
              >
                <Text style={[styles.dayText, disabled && { color: '#d1d5db' }, isEdge && { color: '#fff', fontWeight: '700' }]}>
                  {parse(s).d}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.summary}>
          {picking
            ? `Mulai ${formatTanggalPendek(from)} — ketuk tanggal akhir (maks. ${MAX_RANGE_DAYS} hari)`
            : `${formatRentang(lo, hi)} · ${days} hari`}
        </Text>
        <Text style={styles.hint}>Batas Shopee: maksimal {MAX_RANGE_DAYS} hari per tampilan. Tanggal mengikuti GMT+7.</Text>

        <View style={styles.actions}>
          <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={onClose}>
            <Text style={[styles.btnText, { color: '#374151' }]}>Batal</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: ACCENT }]}
            onPress={() => onApply(lo, hi)}
          >
            <Text style={[styles.btnText, { color: '#fff' }]}>Terapkan</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingTop: 16 },
  title: { fontSize: 16, fontWeight: 'bold', color: '#1f2937', marginBottom: 10 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  presetBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: '#d1d5db', backgroundColor: '#f9fafb' },
  presetText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  monthText: { fontSize: 15, fontWeight: '600', color: '#1f2937' },
  navBtn: { padding: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  dow: { fontSize: 11, color: '#9ca3af' },
  dayText: { fontSize: 14, color: '#1f2937' },
  summary: { marginTop: 10, fontSize: 13, color: '#374151' },
  hint: { marginTop: 2, fontSize: 11, color: '#9ca3af' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  btn: { flex: 1, paddingVertical: 11, borderRadius: 8, alignItems: 'center' },
  btnGhost: { backgroundColor: '#f3f4f6' },
  btnText: { fontSize: 14, fontWeight: '600' },
});
