import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';

export interface ItemVariantsTarget {
  id_ecommerce: number;
  /** item_id induk Shopee (id_parent dari produk yang terhubung). */
  item_id: string;
  shop_name?: string;
  /** model_id varian yang sedang dibuka dari layar Online; ditandai "Barang ini". */
  current_model_id?: string;
  product_name?: string;
}

export interface VariantPromo {
  type: 'flash' | 'discount';
  id: number;
  name?: string;
  price: number;
  start_time?: number | string;
  end_time?: number | string;
}

export interface ItemVariantRow {
  model_id: number | string;
  name: string;
  sku: string;
  current_price: number | null;
  original_price: number | null;
  stock: number | null;
  image_url: string | null;
  bound:
    | { type: 'masterbarang'; id: number; nama: string; sku: string; hargajual2: number | null; expected_price: number | null }
    | { type: 'bundling'; id: number; nama: string; sku: string }
    | null;
  promo: VariantPromo | null;
}

interface ItemVariantsResponse {
  item_id: number;
  shop_id: string;
  shop_name?: string;
  promo_check_failed: boolean;
  models: ItemVariantRow[];
}

interface Props {
  visible: boolean;
  target: ItemVariantsTarget | null;
  /** Setting "Sync Price" (settings.sync_price). null = belum diketahui. */
  syncPriceEnabled: boolean | null;
  onClose: () => void;
  /** Dipanggil setelah ada harga yang berhasil diubah agar layar induk memuat ulang. */
  onChanged: () => void;
  onOpenSettings: () => void;
}

const fmt = (v: number | null | undefined) => (v == null ? '-' : `Rp ${Number(v).toLocaleString('id-ID')}`);
const digits = (s: string) => s.replace(/[^0-9]/g, '');
const fmtTime = (v: number | string | undefined) => {
  if (v === undefined || v === null || v === '') return '-';
  const d = typeof v === 'number' ? new Date(v * 1000) : new Date(v);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/**
 * Semua varian dari satu produk Shopee di satu toko, supaya harga antar varian bisa dibandingkan dan diubah
 * (mis. "1 inch" ternyata lebih mahal dari "2 inch" sehingga pembeli batal).
 * Varian yang sedang mengikuti Flash Sale / Diskon toko ditandai dan TIDAK bisa diubah dari sini.
 *
 * Sumber harga yang diubah:
 *   - varian terhubung ke Master Barang -> Harga Jual Online (hargajual2) + sync harga, hanya bila Sync Price menyala;
 *   - varian belum terhubung            -> harga langsung di Shopee;
 *   - varian bundling                   -> tidak bisa diubah dari sini (harga diatur di menu Bundling).
 */
export default function ItemVariantsModal({ visible, target, syncPriceEnabled, onClose, onChanged, onOpenSettings }: Props) {
  const insets = useScreenInsets();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<ItemVariantsResponse | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!target) return;
    const requestId = begin();
    setLoading(true);
    setError('');
    try {
      const res = await ApiService.get(
        `/get/ecommerce/shopee/item-variants?id_ecommerce=${target.id_ecommerce}&item_id=${encodeURIComponent(target.item_id)}`
      );
      if (!isCurrent(requestId)) return;
      if (res?.status && res.data) {
        setData(res.data);
      } else {
        setData(null);
        setError(typeof res?.reason === 'string' ? res.reason : 'Gagal memuat varian');
      }
    } catch (e: any) {
      if (!isCurrent(requestId)) return;
      setData(null);
      setError(e?.message || 'Gagal memuat varian');
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [target, begin, isCurrent]);

  useEffect(() => {
    if (visible && target) {
      setData(null);
      setEditingId(null);
      setSaveError('');
      setNotice('');
      load();
    } else {
      invalidate();
    }
  }, [visible, target, load, invalidate]);

  const startEdit = (row: ItemVariantRow) => {
    setSaveError('');
    setNotice('');
    setEditingId(String(row.model_id));
    const seed =
      row.bound?.type === 'masterbarang' ? row.bound.hargajual2 : row.original_price ?? row.current_price;
    setInput(String(Math.round(Number(seed) || 0) || ''));
  };

  const save = async (row: ItemVariantRow) => {
    if (!data || !target || saving) return;
    const price = parseInt(digits(input) || '0', 10);
    if (!price || price <= 0) {
      setSaveError('Masukkan harga lebih dari 0.');
      return;
    }
    setSaving(true);
    setSaveError('');
    setNotice('');
    try {
      if (row.bound?.type === 'masterbarang') {
        const res = await ApiService.patch('/masterbarang', {
          id: { key: 'id', value: row.bound.id },
          data: [{ hargajual2: price }],
        });
        if (!res?.status) {
          setSaveError(typeof res?.reason === 'string' ? res.reason : 'Gagal menyimpan Harga Jual Online.');
          return;
        }
        const sync = await ApiService.post('/ecommerce/sync/price', [{ id_barang: row.bound.id }]);
        if (!sync?.status) {
          setNotice(
            `Harga Jual Online tersimpan, tetapi sinkron ke marketplace gagal: ${
              typeof sync?.reason === 'string' ? sync.reason : 'coba lagi nanti'
            }`
          );
        }
      } else if (!row.bound) {
        const res = await ApiService.post('/update/shopee/mass_price', {
          shop_id: data.shop_id,
          items: [{ item_id: Number(data.item_id), model_id: Number(row.model_id), new_price: price }],
        });
        if (!res?.success || (Array.isArray(res.errors) && res.errors.length > 0)) {
          setSaveError(res?.errors?.[0] || res?.message || 'Shopee menolak perubahan harga.');
          return;
        }
      } else {
        setSaveError('Harga bundling diatur dari menu Bundling.');
        return;
      }
      setEditingId(null);
      onChanged();
      await load();
    } catch (e: any) {
      setSaveError(e?.message || 'Terjadi kesalahan saat menyimpan harga.');
    } finally {
      setSaving(false);
    }
  };

  const renderLock = (row: ItemVariantRow) => {
    if (row.promo) {
      return (
        <Text style={styles.lockText}>
          Sedang {row.promo.type === 'flash' ? 'Flash Sale' : 'Diskon'}, harga tidak bisa diubah dari sini.
          {row.promo.type === 'flash' ? ' Atur di menu Flash Sale.' : ' Atur di menu Diskon.'}
        </Text>
      );
    }
    if (data?.promo_check_failed) {
      return <Text style={styles.lockText}>Status Flash Sale / Diskon gagal diperiksa, harga tidak bisa diubah. Tarik ulang dengan membuka kembali daftar ini.</Text>;
    }
    if (row.bound?.type === 'bundling') {
      return <Text style={styles.lockText}>Varian ini bundling ({row.bound.nama}); harganya diatur dari menu Bundling.</Text>;
    }
    if (row.bound?.type === 'masterbarang' && syncPriceEnabled !== true) {
      return (
        <View>
          <Text style={styles.lockText}>
            {syncPriceEnabled === false
              ? 'Harga di marketplace hanya dikirim otomatis bila "Sync Price" menyala.'
              : 'Pengaturan "Sync Price" belum bisa dimuat.'}
          </Text>
          {syncPriceEnabled === false ? (
            <TouchableOpacity onPress={onOpenSettings}>
              <Text style={styles.link}>Buka Pengaturan ›</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      );
    }
    return null;
  };

  const canEdit = (row: ItemVariantRow) =>
    !row.promo &&
    !data?.promo_check_failed &&
    row.bound?.type !== 'bundling' &&
    (row.bound?.type !== 'masterbarang' || syncPriceEnabled === true);

  const renderRow = (row: ItemVariantRow) => {
    const id = String(row.model_id);
    const isCurrent_ = target?.current_model_id !== undefined && String(target.current_model_id) === id;
    const discounted = Number(row.original_price) > Number(row.current_price);
    const editing = editingId === id;
    const expected = row.bound?.type === 'masterbarang' ? row.bound.expected_price : null;
    return (
      <View key={id} style={[styles.row, isCurrent_ && styles.rowCurrent]}>
        <View style={styles.rowTop}>
          {row.image_url ? (
            <Image source={{ uri: row.image_url }} style={styles.thumb} resizeMode="cover" />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              <Ionicons name="image-outline" size={18} color="#9CA3AF" />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.rowName} numberOfLines={2}>{row.name || `Varian ${id}`}</Text>
            {row.sku ? <Text style={styles.rowSku}>SKU: {row.sku}</Text> : null}
            <View style={styles.badgeRow}>
              {isCurrent_ ? (
                <View style={[styles.badge, { backgroundColor: '#fef3c7' }]}>
                  <Text style={[styles.badgeText, { color: '#92400e' }]}>Barang ini</Text>
                </View>
              ) : null}
              {row.promo?.type === 'flash' ? (
                <View style={[styles.badge, { backgroundColor: '#ffedd5' }]}>
                  <Ionicons name="flash" size={11} color="#c2410c" />
                  <Text style={[styles.badgeText, { color: '#c2410c' }]}>Flash Sale</Text>
                </View>
              ) : null}
              {row.promo?.type === 'discount' ? (
                <View style={[styles.badge, { backgroundColor: '#ede9fe' }]}>
                  <Ionicons name="pricetag" size={11} color="#6d28d9" />
                  <Text style={[styles.badgeText, { color: '#6d28d9' }]}>Diskon</Text>
                </View>
              ) : null}
              {row.bound?.type === 'masterbarang' ? (
                <View style={[styles.badge, { backgroundColor: '#dcfce7' }]}>
                  <Text style={[styles.badgeText, { color: '#166534' }]}>Terhubung</Text>
                </View>
              ) : row.bound?.type === 'bundling' ? (
                <View style={[styles.badge, { backgroundColor: '#e0e7ff' }]}>
                  <Text style={[styles.badgeText, { color: '#3730a3' }]}>Bundling</Text>
                </View>
              ) : (
                <View style={[styles.badge, { backgroundColor: '#f3f4f6' }]}>
                  <Text style={[styles.badgeText, { color: '#4b5563' }]}>Belum terhubung</Text>
                </View>
              )}
            </View>
          </View>
        </View>

        <View style={styles.priceLine}>
          <Text style={styles.priceMain}>{fmt(row.current_price)}</Text>
          {discounted ? <Text style={styles.priceStrike}>{fmt(row.original_price)}</Text> : null}
          <Text style={styles.stock}>Stok {row.stock ?? '-'}</Text>
        </View>
        {row.promo ? (
          <Text style={styles.promoInfo}>
            {row.promo.type === 'discount' && row.promo.name ? `${row.promo.name} · ` : ''}
            {fmtTime(row.promo.start_time)} – {fmtTime(row.promo.end_time)}
          </Text>
        ) : null}

        {editing ? (
          <View style={styles.editBox}>
            <Text style={styles.editLabel}>
              {row.bound?.type === 'masterbarang' ? 'Harga Jual Online' : 'Harga di Shopee'}
            </Text>
            <View style={styles.inputWrap}>
              <Text style={styles.inputPrefix}>Rp</Text>
              <TextInput
                style={styles.input}
                value={input ? Number(digits(input)).toLocaleString('id-ID') : ''}
                onChangeText={(t) => setInput(digits(t))}
                keyboardType="number-pad"
                placeholder="0"
                editable={!saving}
                autoFocus
              />
            </View>
            {row.bound?.type === 'masterbarang' ? (
              <Text style={styles.hint}>
                Berlaku untuk semua toko yang terhubung ke "{row.bound.nama}" dan langsung disinkronkan.
                {expected != null && expected !== Math.round(Number(row.bound.hargajual2) || 0)
                  ? ` Harga di marketplace = Harga Jual Online + markup/biaya = ${fmt(expected)}.`
                  : ''}
              </Text>
            ) : (
              <Text style={styles.hint}>Varian ini belum terhubung ke Master Barang, jadi harga diubah langsung di Shopee.</Text>
            )}
            {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
            <View style={styles.editActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditingId(null)} disabled={saving}>
                <Text style={styles.cancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveBtn, saving && styles.btnDisabled]} onPress={() => save(row)} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Simpan</Text>}
              </TouchableOpacity>
            </View>
          </View>
        ) : canEdit(row) ? (
          <TouchableOpacity style={styles.editBtn} onPress={() => startEdit(row)}>
            <Ionicons name="pricetag-outline" size={14} color="#d97706" />
            <Text style={styles.editBtnText}>Ubah Harga</Text>
          </TouchableOpacity>
        ) : (
          renderLock(row)
        )}
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={saving ? undefined : onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={saving ? undefined : onClose} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom, maxHeight: '92%' }]}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>Semua Varian</Text>
              <Text style={styles.sheetSub} numberOfLines={1}>
                SHOPEE · {data?.shop_name || target?.shop_name || 'Toko'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={saving} hitSlop={8}>
              <Ionicons name="close" size={24} color="#374151" />
            </TouchableOpacity>
          </View>
          {loading && !data ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#f59e0b" />
              <Text style={styles.centerText}>Memuat varian & memeriksa Flash Sale / Diskon…</Text>
            </View>
          ) : error ? (
            <View>
              <Text style={styles.error}>{error}</Text>
              <TouchableOpacity style={styles.cancelBtn} onPress={load}>
                <Text style={styles.cancelBtnText}>Coba lagi</Text>
              </TouchableOpacity>
            </View>
          ) : data ? (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {notice ? <Text style={styles.warning}>{notice}</Text> : null}
              {data.promo_check_failed ? (
                <Text style={styles.warning}>
                  Status Flash Sale / Diskon gagal diperiksa, jadi harga belum bisa diubah. Tutup lalu buka lagi daftar ini.
                </Text>
              ) : null}
              <Text style={styles.countText}>{data.models.length} varian</Text>
              {data.models.map(renderRow)}
            </ScrollView>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 16 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  sheetSub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  centerBox: { alignItems: 'center', paddingVertical: 28, gap: 10 },
  centerText: { fontSize: 13, color: '#6b7280', textAlign: 'center' },
  countText: { fontSize: 12, color: '#6b7280', marginBottom: 8 },
  row: { backgroundColor: '#f9fafb', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  rowCurrent: { borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
  rowTop: { flexDirection: 'row', gap: 10 },
  thumb: { width: 44, height: 44, borderRadius: 6, backgroundColor: '#f3f4f6' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  rowName: { fontSize: 14, fontWeight: '600', color: '#1f2937' },
  rowSku: { fontSize: 12, color: '#6b7280', marginTop: 1 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  priceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 10 },
  priceMain: { fontSize: 16, fontWeight: '700', color: '#111827' },
  priceStrike: { fontSize: 12, color: '#9ca3af', textDecorationLine: 'line-through' },
  stock: { marginLeft: 'auto', fontSize: 12, color: '#6b7280' },
  promoInfo: { fontSize: 12, color: '#6b7280', marginTop: 4 },
  editBtn: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#f59e0b', backgroundColor: '#fffbeb' },
  editBtnText: { fontSize: 13, fontWeight: '600', color: '#d97706' },
  lockText: { fontSize: 12, color: '#6b7280', marginTop: 10, lineHeight: 17 },
  link: { fontSize: 13, color: '#d97706', fontWeight: '600', marginTop: 4 },
  editBox: { marginTop: 10 },
  editLabel: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: '#f59e0b', borderRadius: 10, paddingHorizontal: 12, backgroundColor: '#fffbeb' },
  inputPrefix: { fontSize: 16, fontWeight: '700', color: '#92400e', marginRight: 6 },
  input: { flex: 1, fontSize: 18, fontWeight: '700', color: '#111827', paddingVertical: 8 },
  hint: { fontSize: 12, color: '#6b7280', marginTop: 6, lineHeight: 17 },
  error: { color: '#b91c1c', backgroundColor: '#fee2e2', padding: 10, borderRadius: 8, marginTop: 8, fontSize: 13 },
  warning: { color: '#92400e', backgroundColor: '#fef3c7', padding: 10, borderRadius: 8, marginBottom: 10, fontSize: 13 },
  editActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  cancelBtn: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, paddingVertical: 11, alignItems: 'center', backgroundColor: '#fff' },
  cancelBtnText: { color: '#374151', fontSize: 14, fontWeight: '600' },
  saveBtn: { flex: 1, backgroundColor: '#f59e0b', borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  btnDisabled: { opacity: 0.5 },
});
