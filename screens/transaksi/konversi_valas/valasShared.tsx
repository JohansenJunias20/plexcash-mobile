import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppDateTimePicker from '../../../components/AppDateTimePicker';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import ApiService from '../../../services/api';
import type { DriveFile } from '../../../components/AttachmentUploader';

// ===== Tipe data (sama dengan response endpoint website /get/valas_*) =====

export interface ValasMaster {
  id: number;
  kode: string;
  nama: string;
  simbol: string;
  aktif: number;
}

export interface StokValas {
  id: number;
  id_valas: number;
  kode_valas: string;
  nama_valas: string;
  simbol_valas: string;
  stok: number;
  hpp_rata_rata: number;
  total_nilai_idr: number;
}

export interface PembelianHistory {
  id: number;
  tanggal: string;
  kode_valas: string;
  nama_valas: string;
  simbol: string;
  jumlah: number;
  kurs: number;
  total_idr: number;
  kode_baganakun: string;
  nama_baganakun: string | null;
  keterangan: string | null;
}

export interface DpHistory {
  id: number;
  id_supplier: number;
  nama_supplier: string;
  kode_valas: string;
  simbol_valas: string;
  tanggal: string;
  jumlah_valas: number;
  hpp_saat_transaksi: number;
  total_idr: number;
  terpakai?: number;
  diretur_valas?: number;
  diretur_idr?: number;
  jumlah_retur?: number;
  sisa_valas?: number;
  sisa_idr?: number;
  keterangan: string | null;
}

export interface ReturDpHistory {
  id: number;
  id_valas_dp: number;
  tanggal_dp: string;
  jumlah_valas_dp: number;
  id_supplier: number;
  nama_supplier: string;
  kode_valas: string;
  simbol_valas: string;
  tanggal: string;
  jumlah_valas: number;
  kurs_hpp: number;
  total_idr: number;
  keterangan: string | null;
}

export interface OpnameHistory {
  id: number;
  kode_valas: string;
  simbol_valas: string;
  tanggal: string;
  stok_sistem: number;
  stok_fisik: number;
  jumlah: number;
  kurs: number;
  total_idr: number;
  kode_baganakun: string;
  nama_baganakun: string | null;
  keterangan: string | null;
}

// ===== Util =====

const pad = (n: number) => String(n).padStart(2, '0');

// Format lokal "YYYY-MM-DD HH:mm:ss" (sama dengan website: tanggal.format('YYYY-MM-DD HH:mm:ss'))
export const toServerDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export const formatTanggal = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
export const formatJam = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Tanggal dari server (MySQL DATETIME, bisa ISO atau "YYYY-MM-DD HH:mm:ss") -> "DD/MM/YYYY HH:mm"
export const formatTanggalServer = (v: string | null | undefined) => {
  if (!v) return '-';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v);
  return `${formatTanggal(d)} ${formatJam(d)}`;
};

// DECIMAL MySQL bisa datang sebagai string; selalu paksa jadi number
export const num = (v: any): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
};

// Input angka desimal: hanya digit dan satu pemisah (',' atau '.')
export const sanitizeDecimal = (v: string) => {
  const cleaned = v.replace(/[^0-9.,]/g, '');
  const idx = cleaned.search(/[.,]/);
  if (idx === -1) return cleaned;
  return cleaned.slice(0, idx + 1) + cleaned.slice(idx + 1).replace(/[.,]/g, '');
};

export const formatNumber = (n: number) =>
  num(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

export const formatIDR = (n: number) => `Rp ${Math.round(num(n)).toLocaleString('id-ID')}`;

// Akun kas valas per mata uang (sama dengan website; mata uang lain belum punya akun -> '')
export const getValasAccountCode = (kodeValas: string): string => {
  if (kodeValas === 'CNY') return '111.10.1';
  if (kodeValas === 'USD') return '111.10.2';
  return '';
};

export const getErrorMessage = (reason: any, fallback: string): string => {
  if (!reason) return fallback;
  if (typeof reason === 'string') return reason;
  if (typeof reason === 'object') {
    if (typeof reason.message === 'string') return reason.message;
    if (typeof reason.sqlMessage === 'string') return reason.sqlMessage;
  }
  return fallback;
};

// Error dari ApiService.* (mis. 'Forbidden' saat tidak punya hak akses) -> pesan ramah
export const getRequestError = (e: any, fallback: string): string => {
  if (e?.message === 'Forbidden') return 'Anda tidak memiliki izin untuk aksi ini';
  return fallback;
};

// ===== Lampiran (Google Drive tenant) =====

// Tipe lampiran per jenis transaksi valas (tabel valas_*_attachments di backend, lihat GoogleDrive.ts)
export type ValasAttachmentType = 'valas_pembelian' | 'valas_dp' | 'valas_retur_dp' | 'valas_opname';

/**
 * Tautkan lampiran yang diupload sebelum transaksi tersimpan (POST /google-drive/link-attachments).
 * true bila tidak ada lampiran atau penautan berhasil; false bila gagal (mis. server belum mengembalikan id).
 */
export async function linkValasAttachments(
  type: ValasAttachmentType,
  id: number | undefined | null,
  files: DriveFile[]
): Promise<boolean> {
  if (files.length === 0) return true;
  if (!id) return false;
  try {
    const res = await ApiService.post('/google-drive/link-attachments', {
      type,
      transaction_id: id,
      files,
    });
    return !!res?.status;
  } catch (e) {
    console.error('[KonversiValas] link attachments error:', e);
    return false;
  }
}

// ===== Hook: riwayat per periode (pembelian / DP / stok opname) =====

export interface ValasRange {
  start: string;
  end: string;
}

/**
 * Memuat riwayat `/get/<path>/:start/:end`. Permintaan lama tidak boleh menimpa hasil periode baru
 * (useRequestGuard, AGENTS.md #35).
 */
export function useValasHistory<T>(path: string) {
  const [range, setRange] = useState<ValasRange | null>(null);
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { begin, isCurrent } = useRequestGuard();

  const load = useCallback(
    async (r: ValasRange) => {
      const requestId = begin();
      setLoading(true);
      setError(null);
      try {
        const res = await ApiService.get(`/get/${path}/${r.start}/${r.end}`);
        if (!isCurrent(requestId)) return;
        if (res?.status) {
          setData(Array.isArray(res.data) ? res.data : []);
        } else {
          setData([]);
          setError(getErrorMessage(res?.reason, 'Gagal memuat riwayat'));
        }
      } catch (e: any) {
        if (!isCurrent(requestId)) return;
        setData([]);
        setError(getRequestError(e, 'Gagal memuat riwayat'));
      } finally {
        if (isCurrent(requestId)) setLoading(false);
      }
    },
    [path, begin, isCurrent]
  );

  const applyRange = useCallback(
    (r: ValasRange) => {
      setRange(r);
      setData([]);
      load(r);
    },
    [load]
  );

  const reload = useCallback(() => {
    if (range) load(range);
  }, [range, load]);

  return { range, data, loading, error, applyRange, reload };
}

// ===== Komponen form bersama =====

export const SectionCard: React.FC<{ title?: string; subtitle?: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  children,
}) => (
  <View style={styles.card}>
    {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
    {subtitle ? <Text style={styles.cardSubtitle}>{subtitle}</Text> : null}
    {children}
  </View>
);

export const FieldLabel: React.FC<{ children: React.ReactNode; first?: boolean }> = ({ children, first }) => (
  <Text style={[styles.label, !first && { marginTop: 12 }]}>{children}</Text>
);

export const HelperText: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Text style={styles.helper}>{children}</Text>
);

// Pilih mata uang lewat chip (jumlah mata uang sedikit; aman di iOS & Android)
export const CurrencyChips: React.FC<{
  options: ValasMaster[];
  value: number | null;
  onChange: (valas: ValasMaster) => void;
}> = ({ options, value, onChange }) => {
  if (options.length === 0) {
    return <Text style={styles.helper}>Belum ada mata uang aktif.</Text>;
  }
  return (
    <View style={styles.chipWrap}>
      {options.map((v) => {
        const active = v.id === value;
        return (
          <TouchableOpacity
            key={v.id}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(v)}
            activeOpacity={0.7}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {v.kode} - {v.nama}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// Tanggal + jam (dua tombol, sama dengan Tambah Jurnal)
export const DateTimeField: React.FC<{ value: Date; onChange: (d: Date) => void }> = ({ value, onChange }) => {
  const [mode, setMode] = useState<'date' | 'time' | null>(null);

  const handleChange = (event: any, selected?: Date) => {
    const current = mode;
    setMode(null);
    if (event?.type === 'dismissed' || !selected || !current) return;
    const next = new Date(value);
    if (current === 'date') {
      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }
    onChange(next);
  };

  return (
    <>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.selector, { flex: 1.4 }]} onPress={() => setMode('date')}>
          <Text style={styles.selectorText}>{formatTanggal(value)}</Text>
          <Ionicons name="calendar-outline" size={18} color="#9ca3af" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.selector, { flex: 1 }]} onPress={() => setMode('time')}>
          <Text style={styles.selectorText}>{formatJam(value)}</Text>
          <Ionicons name="time-outline" size={18} color="#9ca3af" />
        </TouchableOpacity>
      </View>
      {mode && <AppDateTimePicker value={value} mode={mode} is24Hour onChange={handleChange} />}
    </>
  );
};

export const SelectorField: React.FC<{
  text: string;
  placeholder: string;
  icon?: string;
  onPress: () => void;
}> = ({ text, placeholder, icon = 'search', onPress }) => (
  <TouchableOpacity style={styles.selector} onPress={onPress}>
    <Text style={text ? styles.selectorText : styles.selectorPlaceholder} numberOfLines={1}>
      {text || placeholder}
    </Text>
    <Ionicons name={icon as any} size={18} color="#9ca3af" />
  </TouchableOpacity>
);

export const ReadOnlyField: React.FC<{ value: string }> = ({ value }) => (
  <View style={[styles.selector, styles.readOnly]}>
    <Text style={styles.selectorText}>{value || '-'}</Text>
  </View>
);

export const SubmitButton: React.FC<{ label: string; loading: boolean; onPress: () => void }> = ({
  label,
  loading,
  onPress,
}) => (
  <TouchableOpacity
    style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
    onPress={onPress}
    disabled={loading}
  >
    <Ionicons name="save-outline" size={20} color="white" />
    <Text style={styles.submitBtnText}>{loading ? 'Menyimpan...' : label}</Text>
  </TouchableOpacity>
);

// Bilah periode di atas daftar riwayat
export const PeriodBar: React.FC<{
  range: ValasRange | null;
  onPressChange: () => void;
}> = ({ range, onPressChange }) => (
  <View style={styles.periodBar}>
    <View style={{ flex: 1 }}>
      <Text style={styles.periodLabel}>Periode</Text>
      <Text style={styles.periodValue}>
        {range ? `${range.start}  s/d  ${range.end}` : 'Belum dipilih'}
      </Text>
    </View>
    <TouchableOpacity style={styles.periodBtn} onPress={onPressChange}>
      <Ionicons name="calendar-outline" size={16} color="#b45309" />
      <Text style={styles.periodBtnText}>{range ? 'Ubah Tanggal' : 'Pilih Periode'}</Text>
    </TouchableOpacity>
  </View>
);

export const EmptyState: React.FC<{ text: string }> = ({ text }) => (
  <View style={styles.empty}>
    <Ionicons name="document-text-outline" size={36} color="#d1d5db" />
    <Text style={styles.emptyText}>{text}</Text>
  </View>
);

export const Chip: React.FC<{ label: string; color: 'green' | 'red' }> = ({ label, color }) => (
  <View style={[styles.badge, color === 'green' ? styles.badgeGreen : styles.badgeRed]}>
    <Text style={[styles.badgeText, color === 'green' ? { color: '#15803d' } : { color: '#b91c1c' }]}>{label}</Text>
  </View>
);

export const KeyValue: React.FC<{ label: string; value: string; bold?: boolean; color?: string }> = ({
  label,
  value,
  bold,
  color,
}) => (
  <View style={styles.kvRow}>
    <Text style={styles.kvLabel}>{label}</Text>
    <Text style={[styles.kvValue, bold && { fontWeight: '700' }, color ? { color } : null]}>{value}</Text>
  </View>
);

// Saklar dua segmen (Form | Riwayat) di dalam tab yang memuat form + daftar riwayat
export const SegmentedToggle: React.FC<{
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
}> = ({ options, value, onChange }) => (
  <View style={styles.segment}>
    {options.map((o) => (
      <TouchableOpacity
        key={o.key}
        style={[styles.segmentItem, value === o.key && styles.segmentItemActive]}
        onPress={() => onChange(o.key)}
      >
        <Text style={[styles.segmentText, value === o.key && styles.segmentTextActive]}>{o.label}</Text>
      </TouchableOpacity>
    ))}
  </View>
);

export const TabScroll: React.FC<{ children: React.ReactNode; refreshControl?: any }> = ({ children, refreshControl }) => (
  <ScrollView
    style={{ flex: 1 }}
    contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
    keyboardShouldPersistTaps="handled"
    refreshControl={refreshControl}
  >
    {children}
  </ScrollView>
);

export const styles = StyleSheet.create({
  card: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 4 },
  cardSubtitle: { fontSize: 12, color: '#6b7280', marginBottom: 10 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  helper: { fontSize: 11, color: '#6b7280', marginTop: 4 },
  input: {
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
  },
  inputMultiline: { minHeight: 64, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  selector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  readOnly: { backgroundColor: '#f3f4f6' },
  selectorText: { fontSize: 14, color: '#111827', flexShrink: 1 },
  selectorPlaceholder: { fontSize: 14, color: '#9ca3af', flexShrink: 1 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
  },
  chipActive: { backgroundColor: '#fffbeb', borderColor: '#f59e0b' },
  chipText: { fontSize: 13, color: '#4b5563', fontWeight: '500' },
  chipTextActive: { color: '#b45309', fontWeight: '700' },
  submitBtn: {
    flexDirection: 'row',
    backgroundColor: '#10b981',
    paddingVertical: 14,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitBtnDisabled: { backgroundColor: '#d1d5db' },
  submitBtnText: { color: 'white', fontSize: 16, fontWeight: '600' },
  periodBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    gap: 8,
  },
  periodLabel: { fontSize: 11, color: '#6b7280' },
  periodValue: { fontSize: 14, fontWeight: '600', color: '#111827' },
  periodBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fcd34d',
    backgroundColor: '#fffbeb',
  },
  periodBtnText: { fontSize: 13, fontWeight: '600', color: '#b45309' },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyText: { fontSize: 14, color: '#9ca3af', textAlign: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeGreen: { backgroundColor: '#dcfce7' },
  badgeRed: { backgroundColor: '#fee2e2' },
  badgeText: { fontSize: 11, fontWeight: '700' },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, gap: 12 },
  kvLabel: { fontSize: 12, color: '#6b7280' },
  kvValue: { fontSize: 13, color: '#111827', flexShrink: 1, textAlign: 'right' },
  rowCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  rowCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  rowCardTitle: { fontSize: 14, fontWeight: '700', color: '#111827' },
  rowCardDate: { fontSize: 12, color: '#6b7280' },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#e5e7eb',
    borderRadius: 10,
    padding: 3,
    marginHorizontal: 16,
    marginTop: 12,
  },
  segmentItem: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  segmentItemActive: { backgroundColor: 'white' },
  segmentText: { fontSize: 13, fontWeight: '600', color: '#6b7280' },
  segmentTextActive: { color: '#b45309' },
  infoBox: { backgroundColor: '#eff6ff', borderRadius: 8, padding: 12, marginTop: 12 },
  infoText: { fontSize: 13, color: '#1e3a8a' },
  warnBox: { borderRadius: 8, padding: 12, marginTop: 12 },
});
