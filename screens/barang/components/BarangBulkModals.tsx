import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

/** Item minimal yang dibutuhkan modal massal (subset dari Item di BarangListScreen). */
export interface BulkItemRef {
  id: number;
  nama: string;
  sku: string;
}

export interface BulkSkipItem {
  id: number;
  sku: string;
  nama: string;
  current: number;
  target: number;
}

const rp = (v: number) => `Rp ${Math.round(v || 0).toLocaleString('id-ID')}`;

/** Ubah teks input angka (boleh pakai koma/titik ribuan) jadi number; kosong -> null. */
const parseNum = (s: string): number | null => {
  const t = (s || '').replace(/[^0-9.,-]/g, '').replace(/\./g, '').replace(',', '.');
  if (t === '' || t === '-') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function SheetShell({
  visible,
  title,
  subtitle,
  onClose,
  busy,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  busy?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => !busy && onClose()}>
      <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet}>
          <View style={s.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.sheetTitle}>{title}</Text>
              {!!subtitle && <Text style={s.sheetSubtitle}>{subtitle}</Text>}
            </View>
            <TouchableOpacity onPress={onClose} disabled={busy} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color="#6b7280" />
            </TouchableOpacity>
          </View>
          <ScrollView style={s.sheetBody} keyboardShouldPersistTaps="handled">
            {children}
            <View style={{ height: 8 }} />
          </ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Segment<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { key: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <View style={s.segment}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <TouchableOpacity key={o.key} style={[s.segmentBtn, active && s.segmentBtnActive]} onPress={() => onChange(o.key)}>
            <Text style={[s.segmentText, active && s.segmentTextActive]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PrimaryButton({ label, onPress, busy, color = '#f59e0b' }: { label: string; onPress: () => void; busy?: boolean; color?: string }) {
  return (
    <TouchableOpacity style={[s.primaryBtn, { backgroundColor: color }, busy && { opacity: 0.6 }]} onPress={onPress} disabled={busy}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryBtnText}>{label}</Text>}
    </TouchableOpacity>
  );
}

// ---------------------------------------------------------------------------
// Edit Harga Jual Offline / Online (persentase atau nominal) — meniru "Bulk Edit" di web
// ---------------------------------------------------------------------------
type PriceField = 'hargajual' | 'hargajual2';
type BaseField = 'hargajual' | 'hargajual2' | 'hargabeli' | 'hpp';

export function BulkPriceModal({
  visible,
  field,
  ids,
  canSeeHpp,
  onClose,
  onDone,
}: {
  visible: boolean;
  field: PriceField;
  ids: number[];
  canSeeHpp: boolean;
  onClose: () => void;
  /** dipanggil setelah server menjawab sukses; list di layar induk harus dimuat ulang */
  onDone: (info: { updated: number; skipped: number; skippedItems: BulkSkipItem[]; field: PriceField; operation: 'increase' | 'decrease' }) => void;
}) {
  const [mode, setMode] = useState<'percentage' | 'fixed'>('percentage');
  const [operation, setOperation] = useState<'increase' | 'decrease'>('increase');
  const [base, setBase] = useState<BaseField>(field);
  const [amount, setAmount] = useState('');
  const [skipBeyond, setSkipBeyond] = useState(true);
  const [busy, setBusy] = useState(false);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  useEffect(() => {
    if (visible) {
      setMode('percentage');
      setOperation('increase');
      setBase(field);
      setAmount('');
      setSkipBeyond(true);
      setBusy(false);
    } else {
      invalidate();
    }
  }, [visible, field]);

  const label = field === 'hargajual' ? 'Harga Jual Offline' : 'Harga Jual Online';
  const baseOptions: { key: BaseField; label: string }[] = [
    { key: 'hargajual', label: 'Jual Offline' },
    { key: 'hargajual2', label: 'Jual Online' },
    ...(canSeeHpp ? ([{ key: 'hargabeli', label: 'Harga Beli' }, { key: 'hpp', label: 'HPP' }] as { key: BaseField; label: string }[]) : []),
  ];
  const baseLabel = baseOptions.find((o) => o.key === base)?.label || '';

  const apply = async () => {
    const n = parseNum(amount);
    if (n === null || n <= 0) {
      Alert.alert('Periksa input', mode === 'percentage' ? 'Masukkan persentase lebih dari 0.' : 'Masukkan nominal lebih dari 0.');
      return;
    }
    const requestId = begin();
    setBusy(true);
    try {
      const common = { field, baseField: base, operation, skipAlreadyHigher: skipBeyond };
      const body =
        mode === 'percentage'
          ? { ids, percentageUpdate: { ...common, percentage: n } }
          : { ids, fixedUpdate: { ...common, amount: n } };
      const res = await ApiService.patch('/masterbarang/bulk', body);
      if (!isCurrent(requestId)) return;
      if (res && res.status) {
        onDone({
          updated: Number(res.successCount ?? 0),
          skipped: Number(res.skippedCount ?? 0),
          skippedItems: Array.isArray(res.skippedItems) ? res.skippedItems : [],
          field,
          operation,
        });
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal mengubah harga.');
      }
    } catch (e: any) {
      if (!isCurrent(requestId)) return;
      Alert.alert('Gagal', 'Terjadi kesalahan saat mengubah harga. Periksa koneksi lalu coba lagi.');
    } finally {
      if (isCurrent(requestId)) setBusy(false);
    }
  };

  return (
    <SheetShell
      visible={visible}
      title={`Ubah ${label}`}
      subtitle={`${ids.length} barang dipilih`}
      onClose={onClose}
      busy={busy}
      footer={<PrimaryButton label="Terapkan" onPress={apply} busy={busy} />}
    >
      <Text style={s.label}>Cara hitung</Text>
      <Segment value={mode} onChange={setMode} options={[{ key: 'percentage', label: 'Persentase (%)' }, { key: 'fixed', label: 'Nominal (Rp)' }]} />

      <Text style={s.label}>Harga dasar</Text>
      <Segment value={base} onChange={setBase} options={baseOptions} />
      <Text style={s.hint}>
        {mode === 'percentage'
          ? 'Barang dengan harga dasar 0 atau kosong dilewati.'
          : `Hasil = ${baseLabel} ${operation === 'increase' ? '+' : '−'} nominal. Harga dasar 0 tetap dihitung.`}
      </Text>

      <Text style={s.label}>Tindakan</Text>
      <Segment value={operation} onChange={setOperation} options={[{ key: 'increase', label: 'Tambah' }, { key: 'decrease', label: 'Kurangi' }]} />

      <Text style={s.label}>{mode === 'percentage' ? 'Persentase' : 'Nominal'}</Text>
      <View style={s.inputRow}>
        {mode === 'fixed' && <Text style={s.inputPrefix}>Rp</Text>}
        <TextInput
          style={s.inputFlex}
          keyboardType="numeric"
          value={amount}
          onChangeText={setAmount}
          placeholder={mode === 'percentage' ? 'mis. 10' : 'mis. 5000'}
        />
        {mode === 'percentage' && <Text style={s.inputPrefix}>%</Text>}
      </View>
      <Text style={s.hint}>
        {mode === 'percentage'
          ? `10 = harga ${operation === 'increase' ? 'naik' : 'turun'} 10% dari ${baseLabel}`
          : `5000 → ${label} = ${baseLabel} ${operation === 'increase' ? '+' : '−'} Rp 5.000`}
      </Text>

      <TouchableOpacity style={s.checkRow} onPress={() => setSkipBeyond((v) => !v)} activeOpacity={0.7}>
        <Ionicons name={skipBeyond ? 'checkbox' : 'square-outline'} size={22} color={skipBeyond ? '#f59e0b' : '#9ca3af'} />
        <View style={{ flex: 1 }}>
          <Text style={s.checkTitle}>
            {operation === 'increase' ? 'Jangan turunkan harga yang sudah lebih tinggi' : 'Jangan naikkan harga yang sudah lebih rendah'}
          </Text>
          <Text style={s.hint}>Barang yang dilewati akan ditampilkan di laporan.</Text>
        </View>
      </TouchableOpacity>
    </SheetShell>
  );
}

// ---------------------------------------------------------------------------
// Edit Massal (banyak field sekaligus) — meniru "Edit Massal" di web
// ---------------------------------------------------------------------------
export function BulkEditModal({
  visible,
  ids,
  onlinePriceLocked,
  onClose,
  onDone,
}: {
  visible: boolean;
  ids: number[];
  /** true bila "Sinkron Harga Otomatis" mati -> Harga Jual Online tidak boleh diubah (sama seperti web) */
  onlinePriceLocked: boolean;
  onClose: () => void;
  onDone: (info: { updated: number; failed: number }) => void;
}) {
  const empty = {
    hargajual: '', hargajual2: '', harga_grosir: '', qty_grosir: '', harga_grosir2: '', qty_grosir2: '',
    minstok: '', kategori: '', merk: '',
  };
  const [f, setF] = useState(empty);
  const [hidePos, setHidePos] = useState<'' | '1' | '0'>('');
  const [busy, setBusy] = useState(false);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  useEffect(() => {
    if (visible) {
      setF(empty);
      setHidePos('');
      setBusy(false);
    } else {
      invalidate();
    }
  }, [visible]);

  const set = (k: keyof typeof empty) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const apply = () => {
    const data: Record<string, any> = {};
    const numericKeys: (keyof typeof empty)[] = ['hargajual', 'hargajual2', 'harga_grosir', 'qty_grosir', 'harga_grosir2', 'qty_grosir2', 'minstok'];
    for (const k of numericKeys) {
      if (f[k].trim() === '') continue;
      if (k === 'hargajual2' && onlinePriceLocked) continue;
      const n = parseNum(f[k]);
      if (n === null || n < 0) {
        Alert.alert('Periksa input', 'Ada kolom angka yang tidak valid.');
        return;
      }
      data[k] = n;
    }
    if (f.kategori.trim() !== '') data.kategori = f.kategori.trim();
    if (f.merk.trim() !== '') data.merk = f.merk.trim();
    if (hidePos !== '') data.hide_pos_variant = Number(hidePos);

    if (Object.keys(data).length === 0) {
      Alert.alert('Belum ada perubahan', 'Isi setidaknya satu kolom yang ingin diubah.');
      return;
    }
    if (data.qty_grosir > 0 && data.qty_grosir2 > 0 && data.qty_grosir >= data.qty_grosir2) {
      Alert.alert('Periksa input', 'Min Qty Grosir (tier 1) harus lebih kecil dari Min Qty Grosir 2 (tier 2).');
      return;
    }

    Alert.alert('Konfirmasi Edit Massal', `Terapkan perubahan ini ke ${ids.length} barang?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Terapkan',
        onPress: async () => {
          const requestId = begin();
          setBusy(true);
          try {
            const res = await ApiService.patch('/masterbarang/bulk', { ids, data });
            if (!isCurrent(requestId)) return;
            if (res && res.status) {
              onDone({ updated: Number(res.successCount ?? 0), failed: Number(res.failedCount ?? 0) });
            } else {
              Alert.alert('Gagal', res?.reason || 'Gagal menerapkan edit massal.');
            }
          } catch (e) {
            if (!isCurrent(requestId)) return;
            Alert.alert('Gagal', 'Terjadi kesalahan saat edit massal. Periksa koneksi lalu coba lagi.');
          } finally {
            if (isCurrent(requestId)) setBusy(false);
          }
        },
      },
    ]);
  };

  const numField = (k: keyof typeof empty, label: string, opts?: { rp?: boolean; disabled?: boolean; help?: string }) => (
    <View style={{ marginBottom: 10 }}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.inputRow, opts?.disabled && { opacity: 0.5 }]}>
        {opts?.rp && <Text style={s.inputPrefix}>Rp</Text>}
        <TextInput style={s.inputFlex} keyboardType="numeric" value={f[k]} onChangeText={set(k)} editable={!opts?.disabled} placeholder="Jangan ubah" />
      </View>
      {!!opts?.help && <Text style={[s.hint, { color: '#b45309' }]}>{opts.help}</Text>}
    </View>
  );

  return (
    <SheetShell
      visible={visible}
      title="Edit Massal"
      subtitle={`${ids.length} barang dipilih — kosongkan kolom yang tidak ingin diubah`}
      onClose={onClose}
      busy={busy}
      footer={<PrimaryButton label="Terapkan Perubahan" onPress={apply} busy={busy} />}
    >
      <Text style={s.section}>Harga</Text>
      {numField('hargajual', 'Harga Jual Offline', { rp: true })}
      {numField('hargajual2', 'Harga Jual Online', {
        rp: true,
        disabled: onlinePriceLocked,
        help: onlinePriceLocked ? 'Terkunci: aktifkan "Sinkron Harga Otomatis" di Pengaturan' : undefined,
      })}
      {numField('harga_grosir', 'Harga Grosir', { rp: true })}
      {numField('qty_grosir', 'Min Qty Grosir')}
      {numField('harga_grosir2', 'Harga Grosir 2', { rp: true })}
      {numField('qty_grosir2', 'Min Qty Grosir 2')}

      <Text style={s.section}>Stok</Text>
      {numField('minstok', 'Min Stok')}

      <Text style={s.section}>Atribut Produk</Text>
      <Text style={s.label}>Kategori</Text>
      <View style={[s.inputRow, { marginBottom: 10 }]}>
        <TextInput style={s.inputFlex} value={f.kategori} onChangeText={set('kategori')} placeholder="Jangan ubah" />
      </View>
      <Text style={s.label}>Merk</Text>
      <View style={[s.inputRow, { marginBottom: 10 }]}>
        <TextInput style={s.inputFlex} value={f.merk} onChangeText={set('merk')} placeholder="Jangan ubah" />
      </View>
      <Text style={s.label}>Tampil di POS Kasir</Text>
      <Segment
        value={hidePos}
        onChange={setHidePos}
        options={[{ key: '', label: 'Jangan ubah' }, { key: '1', label: 'Sembunyikan' }, { key: '0', label: 'Tampilkan' }]}
      />
    </SheetShell>
  );
}

// ---------------------------------------------------------------------------
// Pindahkan ke Rak — meniru "Tambahkan Rak" di web
// ---------------------------------------------------------------------------
export function BulkRakModal({
  visible,
  ids,
  onClose,
  onDone,
}: {
  visible: boolean;
  ids: number[];
  onClose: () => void;
  onDone: (info: { rakName: string }) => void;
}) {
  const [raks, setRaks] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<number | null>(null); // -1 = tanpa rak
  const [busy, setBusy] = useState(false);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  useEffect(() => {
    if (!visible) {
      invalidate();
      return;
    }
    setSelected(null);
    setBusy(false);
    const requestId = begin();
    setLoading(true);
    (async () => {
      try {
        const res = await ApiService.get('/get/rak');
        if (!isCurrent(requestId)) return;
        setRaks(res?.status && Array.isArray(res.data) ? res.data : []);
      } catch {
        if (!isCurrent(requestId)) return;
        setRaks([]);
      } finally {
        if (isCurrent(requestId)) setLoading(false);
      }
    })();
  }, [visible]);

  const apply = async () => {
    if (selected === null) {
      Alert.alert('Pilih rak', 'Silakan pilih rak tujuan.');
      return;
    }
    const requestId = begin();
    setBusy(true);
    try {
      const res = await ApiService.patch('/masterbarang/bulk', { ids, data: { id_rak: selected === -1 ? null : selected } });
      if (!isCurrent(requestId)) return;
      if (res && res.status) {
        onDone({ rakName: selected === -1 ? 'tanpa rak' : raks.find((r) => r.id === selected)?.name || 'rak' });
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal memindahkan barang ke rak.');
      }
    } catch {
      if (!isCurrent(requestId)) return;
      Alert.alert('Gagal', 'Terjadi kesalahan saat memindahkan barang ke rak.');
    } finally {
      if (isCurrent(requestId)) setBusy(false);
    }
  };

  const options = [{ id: -1, name: '— Tanpa Rak (lepas dari rak) —' }, ...raks];

  return (
    <SheetShell
      visible={visible}
      title="Pindahkan ke Rak"
      subtitle={`${ids.length} barang dipilih`}
      onClose={onClose}
      busy={busy}
      footer={<PrimaryButton label="Pindahkan" onPress={apply} busy={busy} />}
    >
      {loading ? (
        <ActivityIndicator style={{ marginVertical: 24 }} />
      ) : (
        options.map((r) => {
          const active = selected === r.id;
          return (
            <TouchableOpacity key={r.id} style={[s.rakRow, active && s.rakRowActive]} onPress={() => setSelected(r.id)}>
              <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={20} color={active ? '#f59e0b' : '#9ca3af'} />
              <Text style={s.rakText}>{r.name}</Text>
            </TouchableOpacity>
          );
        })
      )}
    </SheetShell>
  );
}

// ---------------------------------------------------------------------------
// Laporan barang yang dilewati karena harganya sudah lebih tinggi / rendah
// ---------------------------------------------------------------------------
export function BulkSkipReportModal({
  visible,
  field,
  operation,
  updated,
  skippedCount,
  items,
  onClose,
}: {
  visible: boolean;
  field: PriceField;
  operation: 'increase' | 'decrease';
  updated: number;
  skippedCount: number;
  items: BulkSkipItem[];
  onClose: () => void;
}) {
  const label = field === 'hargajual' ? 'Harga Jual Offline' : 'Harga Jual Online';
  return (
    <SheetShell
      visible={visible}
      title="Sebagian barang dilewati"
      subtitle={`${updated} barang diubah, ${skippedCount} dilewati`}
      onClose={onClose}
      footer={<PrimaryButton label="Tutup" onPress={onClose} />}
    >
      <Text style={s.hint}>
        {operation === 'increase'
          ? `${label} barang berikut sudah di atas hasil hitungan, jadi tidak diubah.`
          : `${label} barang berikut sudah di bawah hasil hitungan, jadi tidak diubah.`}
      </Text>
      {items.map((it) => (
        <View key={it.id} style={s.skipRow}>
          <Text style={s.skipName} numberOfLines={2}>{it.nama}</Text>
          <Text style={s.skipSku}>{it.sku}</Text>
          <Text style={s.skipNums}>Sekarang {rp(it.current)}  •  Hasil hitungan {rp(it.target)}</Text>
        </View>
      ))}
      {skippedCount > items.length && <Text style={s.hint}>…dan {skippedCount - items.length} barang lainnya.</Text>}
    </SheetShell>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: 'white', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '88%', paddingBottom: 12 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  sheetSubtitle: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  sheetBody: { paddingHorizontal: 16, paddingTop: 8 },
  section: { fontSize: 14, fontWeight: '700', color: '#111827', marginTop: 12, marginBottom: 6 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginTop: 10, marginBottom: 6 },
  hint: { fontSize: 12, color: '#6b7280', marginTop: 4 },
  segment: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 as any },
  segmentBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#e5e7eb' },
  segmentBtnActive: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  segmentText: { fontSize: 13, color: '#4b5563', fontWeight: '500' },
  segmentTextActive: { color: '#b45309', fontWeight: '700' },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, backgroundColor: '#fff' },
  inputPrefix: { color: '#6b7280', fontSize: 14, marginHorizontal: 4 },
  inputFlex: { flex: 1, height: 42, fontSize: 15, color: '#111827' },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 as any, marginTop: 16 },
  checkTitle: { fontSize: 14, color: '#111827' },
  primaryBtn: { marginHorizontal: 16, marginTop: 8, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rakRow: { flexDirection: 'row', alignItems: 'center', gap: 10 as any, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 6 },
  rakRowActive: { backgroundColor: '#fffbeb', borderColor: '#f59e0b' },
  rakText: { fontSize: 14, color: '#111827', flex: 1 },
  skipRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  skipName: { fontSize: 13, fontWeight: '600', color: '#111827' },
  skipSku: { fontSize: 11, color: '#6b7280' },
  skipNums: { fontSize: 12, color: '#b45309', marginTop: 2 },
});
