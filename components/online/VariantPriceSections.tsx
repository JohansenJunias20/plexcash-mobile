import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  BoundInfo,
  DiscountInfo,
  FlashInfo,
  SaveResult,
  fmtMarkup,
  markupPct,
  saveDiscountPrice,
  saveFlashPrice,
  saveMasterOnlinePrice,
  saveShopeeDirectPrice,
} from '../../services/ecommerce/onlinePrice';

const fmt = (v: number | null | undefined) => (v == null ? '-' : `Rp ${Number(v).toLocaleString('id-ID')}`);
const digits = (s: string) => s.replace(/[^0-9]/g, '');
const fmtTime = (v: number | string | undefined) => {
  if (v === undefined || v === null || v === '') return '-';
  const d = typeof v === 'number' ? new Date(v * 1000) : new Date(v);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Teks markup dari HPP (hijau bila untung, merah bila di bawah HPP). Tidak tampil bila HPP tidak boleh dilihat. */
function Markup({ price, hpp }: { price: number | null | undefined; hpp: number | null | undefined }) {
  const m = markupPct(price, hpp);
  if (m === null) return null;
  return (
    <Text style={[styles.markup, { color: m < 0 ? '#b91c1c' : '#15803d' }]}>
      Markup {fmtMarkup(m)} dari HPP{m < 0 ? ' (di bawah HPP)' : ''}
    </Text>
  );
}

interface EditorProps {
  title: string;
  icon: any;
  color: string;
  bg: string;
  subtitle?: string;
  /** Harga yang sedang berlaku untuk bagian ini. */
  price: number | null;
  strikePrice?: number | null;
  hpp: number | null;
  inputLabel: string;
  seed: number;
  hint?: string;
  /** Bila diisi, tombol Ubah diganti keterangan ini. */
  lockedReason?: string;
  lockedLink?: { label: string; onPress: () => void };
  onSave: (price: number) => Promise<SaveResult>;
  onSaved: () => void;
}

function PriceEditor({
  title,
  icon,
  color,
  bg,
  subtitle,
  price,
  strikePrice,
  hpp,
  inputLabel,
  seed,
  hint,
  lockedReason,
  lockedLink,
  onSave,
  onSaved,
}: EditorProps) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');

  const value = parseInt(digits(input) || '0', 10);

  const start = () => {
    setError('');
    setWarning('');
    setInput(String(Math.round(seed || 0) || ''));
    setEditing(true);
  };

  const save = () => {
    if (saving) return;
    if (!value || value <= 0) {
      setError('Masukkan harga lebih dari 0.');
      return;
    }
    // Cegah harga boncos: HPP diketahui dan harga baru di bawahnya -> minta konfirmasi dulu
    if (hpp && hpp > 0 && value < hpp) {
      Alert.alert(
        'Harga di bawah HPP',
        'Harga ' + fmt(value) + ' lebih rendah dari HPP ' + fmt(hpp) + ' (rugi). Tetap simpan?',
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Tetap Simpan', style: 'destructive', onPress: () => commit() },
        ]
      );
      return;
    }
    commit();
  };

  const commit = async () => {
    setSaving(true);
    setError('');
    setWarning('');
    try {
      const res = await onSave(value);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.warning) setWarning(res.warning);
      setEditing(false);
      onSaved();
    } catch (e: any) {
      setError(e?.message || 'Terjadi kesalahan saat menyimpan harga.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.section, { borderColor: color }]}>
      <View style={[styles.sectionHead, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={14} color={color} />
        <Text style={[styles.sectionTitle, { color }]}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSub} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      <View style={styles.sectionBody}>
        <View style={styles.priceLine}>
          <Text style={styles.priceMain}>{fmt(price)}</Text>
          {strikePrice != null && Number(strikePrice) > Number(price) ? (
            <Text style={styles.priceStrike}>{fmt(strikePrice)}</Text>
          ) : null}
        </View>
        <Markup price={price} hpp={hpp} />

        {editing ? (
          <View style={styles.editBox}>
            <Text style={styles.editLabel}>{inputLabel}</Text>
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
            <Markup price={value} hpp={hpp} />
            {hint ? <Text style={styles.hint}>{hint}</Text> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.editActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditing(false)} disabled={saving}>
                <Text style={styles.cancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.saveBtn, { backgroundColor: color }, saving && styles.btnDisabled]} onPress={save} disabled={saving}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Simpan</Text>}
              </TouchableOpacity>
            </View>
          </View>
        ) : lockedReason ? (
          <View>
            <Text style={styles.lockText}>{lockedReason}</Text>
            {lockedLink ? (
              <TouchableOpacity onPress={lockedLink.onPress}>
                <Text style={styles.link}>{lockedLink.label} ›</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          <TouchableOpacity style={[styles.editBtn, { borderColor: color }]} onPress={start}>
            <Ionicons name="create-outline" size={14} color={color} />
            <Text style={[styles.editBtnText, { color }]}>Ubah {title}</Text>
          </TouchableOpacity>
        )}
        {warning ? <Text style={styles.warning}>{warning}</Text> : null}
      </View>
    </View>
  );
}

export interface VariantPriceSectionsProps {
  idEcommerce: number;
  /** ID toko Shopee; hanya dipakai untuk mengubah harga varian yang belum terhubung. */
  shopId?: string;
  /** item_id induk Shopee (atau item_id produk tanpa varian). */
  itemId: number;
  /** model_id varian; 0 untuk produk tanpa varian. */
  modelId: number;
  isVariant: boolean;
  /** Harga yang sedang berlaku di Shopee (sudah termasuk promo). */
  currentPrice: number | null;
  /** Harga asli sebelum promo. */
  originalPrice: number | null;
  bound: BoundInfo;
  flash: FlashInfo | null;
  discount: DiscountInfo | null;
  /** Status Flash Sale / Diskon gagal diperiksa: harga normal tidak boleh diubah. */
  promoCheckFailed: boolean;
  syncPriceEnabled: boolean | null;
  onOpenSettings: () => void;
  onOpenDiskon?: () => void;
  onOpenFlashSale?: () => void;
  /** Dipanggil setelah ada harga yang tersimpan agar induk memuat ulang data. */
  onSaved: () => void;
}

/**
 * Tiga bagian harga satu varian / produk Shopee, masing-masing diatur sendiri:
 *   - Harga Diskon (harga coret) bila sedang ikut promo diskon toko,
 *   - Harga Flash Sale bila sedang ikut flash sale,
 *   - Harga Normal (selalu tampil; hanya bisa diubah bila tidak sedang ikut keduanya).
 * Satu varian dapat ikut diskon dan flash sale sekaligus. Markup dari HPP tampil bila user berizin show_hpp.
 */
export default function VariantPriceSections(p: VariantPriceSectionsProps) {
  const hpp = p.bound ? p.bound.hpp : null;
  const inPromo = !!(p.flash || p.discount);
  const normalPrice = inPromo ? p.originalPrice ?? p.currentPrice : p.currentPrice ?? p.originalPrice;

  // --- Harga normal: sumber harganya bergantung pada keterhubungan ke Master Barang ---
  let normalLock: string | undefined;
  let normalLink: { label: string; onPress: () => void } | undefined;
  if (inPromo) {
    normalLock = `Harga normal tidak bisa diubah selama varian ini ikut ${
      p.flash && p.discount ? 'Diskon dan Flash Sale' : p.flash ? 'Flash Sale' : 'Diskon'
    }. Atur harga promonya di atas.`;
  } else if (p.promoCheckFailed) {
    normalLock = 'Status Flash Sale / Diskon gagal diperiksa, jadi harga normal belum bisa diubah. Tutup lalu buka lagi.';
  } else if (p.bound?.type === 'bundling') {
    normalLock = `Varian ini bundling (${p.bound.nama}); harganya diatur dari menu Bundling.`;
  } else if (p.bound?.type === 'masterbarang' && p.syncPriceEnabled !== true) {
    normalLock =
      p.syncPriceEnabled === false
        ? 'Harga di marketplace hanya dikirim otomatis bila "Sync Price" menyala di Pengaturan.'
        : 'Pengaturan "Sync Price" belum bisa dimuat. Tarik layar untuk memuat ulang.';
    if (p.syncPriceEnabled === false) normalLink = { label: 'Buka Pengaturan', onPress: p.onOpenSettings };
  } else if (!p.bound && !p.shopId) {
    normalLock = 'ID toko tidak diketahui sehingga harga tidak bisa diubah.';
  }

  const normalSeed =
    p.bound?.type === 'masterbarang' ? Number(p.bound.hargajual2) || 0 : Number(normalPrice) || 0;
  const normalInputLabel = p.bound?.type === 'masterbarang' ? 'Harga Jual Online' : 'Harga di Shopee';
  let normalHint: string | undefined;
  if (p.bound?.type === 'masterbarang') {
    const expected = p.bound.expected_price;
    normalHint =
      `Berlaku untuk semua toko yang terhubung ke "${p.bound.nama}" dan langsung disinkronkan.` +
      (expected != null && expected !== Math.round(Number(p.bound.hargajual2) || 0)
        ? ` Harga di marketplace = Harga Jual Online + markup/biaya = ${fmt(expected)}.`
        : '');
  } else if (!p.bound) {
    normalHint = 'Varian ini belum terhubung ke Master Barang, jadi harga diubah langsung di Shopee.';
  }

  const saveNormal = async (price: number): Promise<SaveResult> => {
    if (p.bound?.type === 'masterbarang') return saveMasterOnlinePrice(p.bound.id, price);
    if (!p.bound && p.shopId) return saveShopeeDirectPrice({ shopId: p.shopId, itemId: p.itemId, modelId: p.modelId, price });
    return { error: 'Harga ini tidak bisa diubah dari sini.' };
  };

  return (
    <View style={styles.wrap}>
      {p.promoCheckFailed ? (
        <Text style={styles.warning}>
          Status Flash Sale / Diskon gagal diperiksa. Harga promo yang sedang berjalan mungkin tidak tampil di bawah ini.
        </Text>
      ) : null}

      {p.discount ? (
        <PriceEditor
          title="Harga Diskon"
          icon="pricetag"
          color="#6d28d9"
          bg="#f5f3ff"
          subtitle={`${p.discount.name ? `${p.discount.name} · ` : ''}${fmtTime(p.discount.start_time)} – ${fmtTime(p.discount.end_time)}`}
          price={p.discount.price}
          strikePrice={p.originalPrice}
          hpp={hpp}
          inputLabel="Harga Diskon (harga coret)"
          seed={p.discount.price}
          hint="Hanya mengubah harga promo diskon ini; Harga Jual Online tidak berubah."
          onSave={(price) =>
            saveDiscountPrice({ idEcommerce: p.idEcommerce, discount: p.discount!, itemId: p.itemId, modelId: p.modelId, isVariant: p.isVariant, price })
          }
          onSaved={p.onSaved}
          lockedLink={undefined}
        />
      ) : null}

      {p.flash ? (
        <PriceEditor
          title="Harga Flash Sale"
          icon="flash"
          color="#c2410c"
          bg="#fff7ed"
          subtitle={`${fmtTime(p.flash.start_time)} – ${fmtTime(p.flash.end_time)} · stok ${p.flash.stock_allocated}`}
          price={p.flash.price}
          strikePrice={p.originalPrice}
          hpp={hpp}
          inputLabel="Harga Flash Sale"
          seed={p.flash.price}
          hint="Hanya mengubah harga flash sale yang sedang berjalan; Harga Jual Online tidak berubah."
          onSave={(price) =>
            saveFlashPrice({ idEcommerce: p.idEcommerce, flash: p.flash!, itemId: p.itemId, modelId: p.modelId, isVariant: p.isVariant, price })
          }
          onSaved={p.onSaved}
        />
      ) : null}

      <PriceEditor
        title="Harga Normal"
        icon="cash-outline"
        color="#d97706"
        bg="#fffbeb"
        price={normalPrice}
        hpp={hpp}
        inputLabel={normalInputLabel}
        seed={normalSeed}
        hint={normalHint}
        lockedReason={normalLock}
        lockedLink={normalLink}
        onSave={saveNormal}
        onSaved={p.onSaved}
      />

      {(p.discount && p.onOpenDiskon) || (p.flash && p.onOpenFlashSale) ? (
        <View style={styles.linkRow}>
          {p.discount && p.onOpenDiskon ? (
            <TouchableOpacity onPress={p.onOpenDiskon}>
              <Text style={styles.link}>Kelola semua promo di menu Diskon ›</Text>
            </TouchableOpacity>
          ) : null}
          {p.flash && p.onOpenFlashSale ? (
            <TouchableOpacity onPress={p.onOpenFlashSale}>
              <Text style={styles.link}>Kelola semua sesi di menu Flash Sale ›</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  section: { borderWidth: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6 },
  sectionTitle: { fontSize: 12, fontWeight: '700' },
  sectionSub: { flex: 1, fontSize: 11, color: '#6b7280', textAlign: 'right' },
  sectionBody: { padding: 10 },
  priceLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  priceMain: { fontSize: 16, fontWeight: '700', color: '#111827' },
  priceStrike: { fontSize: 12, color: '#9ca3af', textDecorationLine: 'line-through' },
  markup: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  editBtn: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, backgroundColor: '#fff' },
  editBtnText: { fontSize: 13, fontWeight: '600' },
  lockText: { fontSize: 12, color: '#6b7280', marginTop: 8, lineHeight: 17 },
  link: { fontSize: 13, color: '#d97706', fontWeight: '600', marginTop: 4 },
  linkRow: { gap: 2 },
  editBox: { marginTop: 8 },
  editLabel: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: '#f59e0b', borderRadius: 10, paddingHorizontal: 12, backgroundColor: '#fffbeb' },
  inputPrefix: { fontSize: 16, fontWeight: '700', color: '#92400e', marginRight: 6 },
  input: { flex: 1, fontSize: 18, fontWeight: '700', color: '#111827', paddingVertical: 8 },
  hint: { fontSize: 12, color: '#6b7280', marginTop: 6, lineHeight: 17 },
  error: { color: '#b91c1c', backgroundColor: '#fee2e2', padding: 10, borderRadius: 8, marginTop: 8, fontSize: 13 },
  warning: { color: '#92400e', backgroundColor: '#fef3c7', padding: 10, borderRadius: 8, marginTop: 8, fontSize: 13 },
  editActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  cancelBtn: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, paddingVertical: 11, alignItems: 'center', backgroundColor: '#fff' },
  cancelBtnText: { color: '#374151', fontSize: 14, fontWeight: '600' },
  saveBtn: { flex: 1, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  btnDisabled: { opacity: 0.5 },
});
