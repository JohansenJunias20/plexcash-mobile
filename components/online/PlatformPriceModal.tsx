import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import FlashSaleService, { IFlashSaleSession, IFlashSaleSessionItem } from '../../services/ecommerce/flashSaleService';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';

export interface PlatformPriceTarget {
  platform: string;
  shop_name?: string;
  id_ecommerce?: number;
  /** Shopee: item_id (produk tanpa varian) atau model_id (varian). */
  id?: string;
  /** Shopee: item_id induk bila ini varian. */
  id_parent?: string;
  isVariant?: boolean;
  price_marketplace?: number;
  original_price_marketplace?: number;
  expected_price?: number | null;
  product_name?: string;
}

interface Props {
  visible: boolean;
  target: PlatformPriceTarget | null;
  productId: number;
  productName: string;
  /** Harga Jual Online (masterbarang.hargajual2) saat ini. */
  hargaOnline: number;
  /** Setting "Sync Price" (settings.sync_price). null = belum diketahui. */
  syncPriceEnabled: boolean | null;
  onClose: () => void;
  /** Dipanggil setelah harga berhasil disimpan agar layar induk memuat ulang data. */
  onSaved: () => void;
  onOpenSettings: () => void;
  onOpenDiskon: () => void;
  onOpenFlashSale: () => void;
}

type Mode = 'checking' | 'flash' | 'promo' | 'normal' | 'error';

interface FlashContext {
  session: IFlashSaleSession;
  row: IFlashSaleSessionItem;
}

interface PromoContext {
  discount_id: number | string;
  discount_name?: string;
  row: any;
}

const fmt = (v: number | null | undefined) => `Rp ${Number(v || 0).toLocaleString('id-ID')}`;
const digits = (s: string) => s.replace(/[^0-9]/g, '');
const fmtTime = (v: number | string | undefined) => {
  if (v === undefined || v === null || v === '') return '-';
  const d = typeof v === 'number' ? new Date(v * 1000) : new Date(v);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/**
 * Ubah harga produk yang sudah terhubung ke marketplace dari layar Online.
 * Harga mengikuti salah satu dari tiga sumber, dicek berurutan dengan endpoint yang sudah ada:
 *   1. Flash Sale Shopee yang sedang berjalan -> ubah harga flash.
 *   2. Diskon/Promo toko Shopee yang sedang berjalan -> ubah harga promo.
 *   3. Selain itu -> ubah Harga Jual Online (hargajual2), hanya bila "Sync Price" menyala.
 */
export default function PlatformPriceModal({
  visible,
  target,
  productId,
  productName,
  hargaOnline,
  syncPriceEnabled,
  onClose,
  onSaved,
  onOpenSettings,
  onOpenDiskon,
  onOpenFlashSale,
}: Props) {
  const insets = useScreenInsets();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [mode, setMode] = useState<Mode>('checking');
  const [flash, setFlash] = useState<FlashContext | null>(null);
  const [promo, setPromo] = useState<PromoContext | null>(null);
  const [discountUnknown, setDiscountUnknown] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveWarning, setSaveWarning] = useState('');

  const detect = useCallback(async () => {
    if (!target) return;
    const requestId = begin();
    setMode('checking');
    setFlash(null);
    setPromo(null);
    setDiscountUnknown(false);
    setErrorMsg('');
    setSaveError('');
    setSaveWarning('');
    setInput(String(Math.round(hargaOnline || 0) || ''));

    const current = Number(target.price_marketplace || 0);
    const original = Number(target.original_price_marketplace || 0);
    // Hanya Shopee yang mengembalikan harga berjalan (sudah termasuk flash sale/diskon) beda dari harga asli.
    const discounted = target.platform === 'SHOPEE' && current > 0 && original > 0 && current < original;
    if (!discounted || !target.id_ecommerce) {
      setMode('normal');
      return;
    }

    const itemId = String(target.isVariant ? target.id_parent : target.id);
    const modelId = target.isVariant ? String(target.id) : '';
    const sameItem = (it: any) =>
      String(it.item_id) === itemId && (modelId ? String(it.model_id) === modelId : !Number(it.model_id));

    try {
      // 1) Flash Sale yang sedang berjalan
      const fs = await FlashSaleService.getFlashSaleList(target.id_ecommerce, 'active', 0, 30);
      if (!isCurrent(requestId)) return;
      for (const session of fs.data || []) {
        const items = await FlashSaleService.getSessionItems(session.flash_sale_id || session.id, target.id_ecommerce);
        if (!isCurrent(requestId)) return;
        const row = (items.data || []).find(sameItem);
        if (row) {
          setFlash({ session, row });
          setInput(String(Math.round(Number(row.flash_price) || 0) || ''));
          setMode('flash');
          return;
        }
      }

      // 2) Diskon / promo toko yang sedang berjalan
      const res = await ApiService.get('/get/live_promo_shopee?status=ongoing');
      if (!isCurrent(requestId)) return;
      const list: any[] = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      const shopPromos = list.filter((p) => Number(p.id_ecommerce) === Number(target.id_ecommerce));
      for (const p of shopPromos) {
        const detail = await ApiService.get(
          `/get/promo_detail_shopee/${p.discount_id}?id_ecommerce=${target.id_ecommerce}&_t=${Date.now()}`
        );
        if (!isCurrent(requestId)) return;
        const row = (Array.isArray(detail?.data) ? detail.data : []).find(sameItem);
        if (row) {
          setPromo({ discount_id: p.discount_id, discount_name: p.discount_name, row });
          setInput(String(Math.round(Number(row.harga_promo) || 0) || ''));
          setMode('promo');
          return;
        }
      }

      // 3) Harga turun tetapi bukan dari flash sale/diskon toko yang dikenali (mis. promo platform)
      setDiscountUnknown(true);
      setMode('normal');
    } catch (e: any) {
      if (!isCurrent(requestId)) return;
      setErrorMsg(e?.message || 'Gagal memeriksa flash sale / diskon yang sedang berjalan');
      setMode('error');
    }
  }, [target, hargaOnline, begin, isCurrent]);

  useEffect(() => {
    if (visible && target) {
      detect();
    } else {
      invalidate();
    }
  }, [visible, target, detect, invalidate]);

  const price = parseInt(digits(input) || '0', 10);

  const save = async () => {
    if (!target || saving) return;
    if (!price || price <= 0) {
      setSaveError('Masukkan harga lebih dari 0.');
      return;
    }
    setSaving(true);
    setSaveError('');
    setSaveWarning('');
    try {
      if (mode === 'flash' && flash) {
        const isVariant = !!target.isVariant;
        const res = await ApiService.post(`/api/flash-sale/${flash.session.flash_sale_id || flash.session.id}/update-items`, {
          items: [
            {
              item_id: Number(target.id),
              isVariant,
              parent_id: isVariant ? Number(target.id_parent) : undefined,
              flash_price: price,
              stock_allocated: Number(flash.row.stock_allocated) || 0,
            },
          ],
        });
        const failed = Array.isArray(res?.failure_list) && res.failure_list.length > 0;
        if (!res?.status || failed) {
          const why = res?.reason || res?.failure_list?.[0]?.failed_reason || res?.failure_list?.[0]?.reason || res?.message;
          setSaveError(typeof why === 'string' && why ? why : 'Shopee menolak perubahan harga flash sale.');
          return;
        }
      } else if (mode === 'promo' && promo) {
        const res = await ApiService.post('/update/live_promo_price', {
          discount_id: promo.discount_id,
          id_ecommerce: target.id_ecommerce,
          items: [
            {
              item_id: Number(promo.row.item_id),
              model_id: promo.row.model_id ? Number(promo.row.model_id) : 0,
              harga_promo: price,
              purchase_limit: promo.row.purchase_limit ? Number(promo.row.purchase_limit) : 0,
            },
          ],
        });
        if (!(res?.success || res?.status)) {
          setSaveError(res?.message || res?.reason || 'Gagal menyimpan harga promo.');
          return;
        }
      } else {
        const res = await ApiService.patch('/masterbarang', {
          id: { key: 'id', value: productId },
          data: [{ hargajual2: price }],
        });
        if (!res?.status) {
          setSaveError(typeof res?.reason === 'string' ? res.reason : 'Gagal menyimpan Harga Jual Online.');
          return;
        }
        const sync = await ApiService.post('/ecommerce/sync/price', [{ id_barang: productId }]);
        if (!sync?.status) {
          // Harga master sudah tersimpan; hanya sinkron ke marketplace yang gagal
          setSaveWarning(
            `Harga Jual Online tersimpan, tetapi sinkron ke marketplace gagal: ${
              typeof sync?.reason === 'string' ? sync.reason : 'coba lagi nanti'
            }`
          );
          onSaved();
          return;
        }
      }
      onSaved();
      onClose();
    } catch (e: any) {
      setSaveError(e?.message || 'Terjadi kesalahan saat menyimpan harga.');
    } finally {
      setSaving(false);
    }
  };

  const renderHeaderInfo = () => (
    <View style={styles.infoBox}>
      <Text style={styles.infoName} numberOfLines={2}>
        {target?.product_name || productName}
      </Text>
      <Text style={styles.infoShop}>
        {(target?.platform || '').toUpperCase()} · {target?.shop_name || 'Toko'}
      </Text>
      <View style={styles.priceRow}>
        <Text style={styles.priceLabel}>Harga di marketplace</Text>
        <Text style={styles.priceValue}>{fmt(target?.price_marketplace)}</Text>
      </View>
      {Number(target?.original_price_marketplace) > Number(target?.price_marketplace) ? (
        <View style={styles.priceRow}>
          <Text style={styles.priceLabel}>Harga asli (sebelum promo)</Text>
          <Text style={[styles.priceValue, styles.strike]}>{fmt(target?.original_price_marketplace)}</Text>
        </View>
      ) : null}
    </View>
  );

  const renderInput = (label: string, hint?: string) => (
    <View style={styles.inputBlock}>
      <Text style={styles.inputLabel}>{label}</Text>
      <View style={styles.inputWrap}>
        <Text style={styles.inputPrefix}>Rp</Text>
        <TextInput
          style={styles.input}
          value={input ? Number(digits(input)).toLocaleString('id-ID') : ''}
          onChangeText={(t) => setInput(digits(t))}
          keyboardType="number-pad"
          placeholder="0"
          editable={!saving}
        />
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );

  const renderNote = (icon: any, color: string, bg: string, title: string, body: string) => (
    <View style={[styles.note, { backgroundColor: bg, borderColor: color }]}>
      <Ionicons name={icon} size={20} color={color} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.noteTitle, { color }]}>{title}</Text>
        <Text style={styles.noteBody}>{body}</Text>
      </View>
    </View>
  );

  const renderBody = () => {
    if (mode === 'checking') {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator color="#f59e0b" />
          <Text style={styles.centerText}>Memeriksa apakah harga mengikuti Flash Sale / Diskon…</Text>
        </View>
      );
    }
    if (mode === 'error') {
      return (
        <View>
          {renderNote('alert-circle-outline', '#b91c1c', '#fef2f2', 'Pemeriksaan gagal', errorMsg)}
          <TouchableOpacity style={styles.secondaryBtn} onPress={detect}>
            <Text style={styles.secondaryBtnText}>Coba lagi</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (mode === 'flash' && flash) {
      return (
        <View>
          {renderNote(
            'flash',
            '#c2410c',
            '#fff7ed',
            'Harga ini mengikuti Flash Sale',
            `Sesi ${fmtTime(flash.session.start_time)} – ${fmtTime(flash.session.end_time)}. Yang diubah adalah harga flash; Harga Jual Online tidak berubah.`
          )}
          {renderInput('Harga Flash Sale', `Stok flash: ${flash.row.stock_allocated ?? 0} · terjual ${flash.row.sold_count ?? 0}`)}
          <TouchableOpacity onPress={onOpenFlashSale}>
            <Text style={styles.link}>Kelola semua sesi di menu Flash Sale ›</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (mode === 'promo' && promo) {
      return (
        <View>
          {renderNote(
            'pricetag',
            '#7c3aed',
            '#f5f3ff',
            'Harga ini mengikuti Diskon toko (harga coret)',
            `Promo "${promo.discount_name || promo.discount_id}". Yang diubah adalah harga diskon; Harga Jual Online tidak berubah.`
          )}
          {renderInput('Harga Diskon')}
          <TouchableOpacity onPress={onOpenDiskon}>
            <Text style={styles.link}>Kelola semua promo di menu Diskon ›</Text>
          </TouchableOpacity>
        </View>
      );
    }

    // mode normal
    const unknownNote = discountUnknown
      ? renderNote(
          'information-circle-outline',
          '#0369a1',
          '#f0f9ff',
          'Harga lebih rendah dari harga asli',
          'Penurunan harga ini tidak ditemukan pada Flash Sale atau Diskon toko yang sedang berjalan (mungkin promo dari marketplace/voucher), jadi tidak bisa diubah dari sini.'
        )
      : null;

    if (syncPriceEnabled === false) {
      return (
        <View>
          {unknownNote}
          {renderNote(
            'lock-closed-outline',
            '#b45309',
            '#fffbeb',
            'Sinkronisasi harga belum aktif',
            'Harga di marketplace mengikuti Harga Jual Online di master barang, tetapi hanya dikirim otomatis bila "Sync Price" menyala. Buka Pengaturan, aktifkan "Sync Price", lalu simpan. Setelah itu kembali ke sini untuk mengubah harga.'
          )}
          <TouchableOpacity style={styles.primaryBtn} onPress={onOpenSettings}>
            <Ionicons name="settings-outline" size={18} color="#fff" />
            <Text style={styles.primaryBtnText}>Buka Pengaturan</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (syncPriceEnabled === null) {
      return (
        <View>
          {unknownNote}
          {renderNote(
            'alert-circle-outline',
            '#b45309',
            '#fffbeb',
            'Status sinkronisasi harga belum diketahui',
            'Pengaturan "Sync Price" gagal dimuat. Tarik layar untuk memuat ulang, lalu coba lagi.'
          )}
        </View>
      );
    }

    const expected = Number(target?.expected_price || 0);
    const expectedHint =
      expected > 0 && expected !== Math.round(hargaOnline || 0)
        ? `Harga di marketplace = Harga Jual Online + markup/biaya = ${fmt(expected)} (sesuai pengaturan harga marketplace).`
        : undefined;
    return (
      <View>
        {unknownNote}
        {renderInput(
          'Harga Jual Online',
          expectedHint || 'Berlaku untuk semua toko marketplace yang terhubung dengan barang ini dan langsung disinkronkan.'
        )}
      </View>
    );
  };

  const canSave =
    !saving && mode !== 'checking' && mode !== 'error' && (mode !== 'normal' || syncPriceEnabled === true) && price > 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={saving ? undefined : onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={saving ? undefined : onClose} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom, maxHeight: '90%' }]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Ubah Harga Online</Text>
            <TouchableOpacity onPress={onClose} disabled={saving} hitSlop={8}>
              <Ionicons name="close" size={24} color="#374151" />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {renderHeaderInfo()}
            {renderBody()}
            {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
            {saveWarning ? <Text style={styles.warning}>{saveWarning}</Text> : null}
          </ScrollView>
          {mode === 'flash' || mode === 'promo' || (mode === 'normal' && syncPriceEnabled === true) ? (
            <TouchableOpacity
              style={[styles.primaryBtn, !canSave && styles.btnDisabled]}
              onPress={save}
              disabled={!canSave}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {mode === 'flash' ? 'Simpan Harga Flash' : mode === 'promo' ? 'Simpan Harga Diskon' : 'Simpan & Sinkronkan'}
                </Text>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 16 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  infoBox: { backgroundColor: '#f9fafb', borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  infoName: { fontSize: 14, fontWeight: '600', color: '#1f2937' },
  infoShop: { fontSize: 12, color: '#6b7280', marginTop: 2, marginBottom: 8 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  priceLabel: { fontSize: 13, color: '#6b7280' },
  priceValue: { fontSize: 13, fontWeight: '700', color: '#111827' },
  strike: { textDecorationLine: 'line-through', color: '#9ca3af', fontWeight: '500' },
  centerBox: { alignItems: 'center', paddingVertical: 24, gap: 10 },
  centerText: { fontSize: 13, color: '#6b7280', textAlign: 'center' },
  note: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
  noteTitle: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  noteBody: { fontSize: 13, color: '#374151', lineHeight: 18 },
  inputBlock: { marginBottom: 12 },
  inputLabel: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: '#f59e0b', borderRadius: 10, paddingHorizontal: 12, backgroundColor: '#fffbeb' },
  inputPrefix: { fontSize: 16, fontWeight: '700', color: '#92400e', marginRight: 6 },
  input: { flex: 1, fontSize: 20, fontWeight: '700', color: '#111827', paddingVertical: 10 },
  hint: { fontSize: 12, color: '#6b7280', marginTop: 6, lineHeight: 17 },
  link: { fontSize: 13, color: '#d97706', fontWeight: '600', marginBottom: 12 },
  error: { color: '#b91c1c', backgroundColor: '#fee2e2', padding: 10, borderRadius: 8, marginBottom: 12, fontSize: 13 },
  warning: { color: '#92400e', backgroundColor: '#fef3c7', padding: 10, borderRadius: 8, marginBottom: 12, fontSize: 13 },
  primaryBtn: { flexDirection: 'row', gap: 8, backgroundColor: '#f59e0b', borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  secondaryBtn: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginBottom: 12 },
  secondaryBtnText: { color: '#374151', fontSize: 14, fontWeight: '600' },
  btnDisabled: { opacity: 0.5 },
});
