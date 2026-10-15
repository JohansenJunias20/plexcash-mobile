import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { DiscountInfo, FlashInfo } from '../../services/ecommerce/onlinePrice';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import VariantPriceSections from './VariantPriceSections';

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
  /** HPP barang; null bila user tidak berizin show_hpp (markup tidak ditampilkan). */
  hpp: number | null;
  /** Setting "Sync Price" (settings.sync_price). null = belum diketahui. */
  syncPriceEnabled: boolean | null;
  onClose: () => void;
  /** Dipanggil setelah harga berhasil disimpan agar layar induk memuat ulang data. */
  onSaved: () => void;
  onOpenSettings: () => void;
  onOpenDiskon: () => void;
  onOpenFlashSale: () => void;
}

type Mode = 'checking' | 'ready' | 'error';

const fmt = (v: number | null | undefined) => `Rp ${Number(v || 0).toLocaleString('id-ID')}`;

/**
 * Ubah harga produk yang sudah terhubung ke marketplace dari layar Online.
 * Satu produk/varian Shopee bisa ikut Diskon toko (harga coret) dan Flash Sale sekaligus, jadi setiap harga
 * (Diskon, Flash Sale, Normal) diatur sendiri-sendiri lewat VariantPriceSections. Status promo diperiksa lewat
 * GET /get/ecommerce/shopee/item-variants?promo_only=1 hanya bila harga di Shopee sedang lebih rendah dari harga asli.
 */
export default function PlatformPriceModal({
  visible,
  target,
  productId,
  productName,
  hargaOnline,
  hpp,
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
  const [errorMsg, setErrorMsg] = useState('');
  const [flash, setFlash] = useState<FlashInfo | null>(null);
  const [discount, setDiscount] = useState<DiscountInfo | null>(null);
  const [promoCheckFailed, setPromoCheckFailed] = useState(false);
  const [shopId, setShopId] = useState<string | undefined>(undefined);

  const isShopee = (target?.platform || '').toUpperCase() === 'SHOPEE';
  const itemId = Number(target?.isVariant ? target?.id_parent : target?.id) || 0;
  const modelId = target?.isVariant ? Number(target?.id) || 0 : 0;

  const detect = useCallback(async () => {
    if (!target) return;
    const requestId = begin();
    setMode('checking');
    setErrorMsg('');
    setFlash(null);
    setDiscount(null);
    setPromoCheckFailed(false);

    const current = Number(target.price_marketplace || 0);
    const original = Number(target.original_price_marketplace || 0);
    // Hanya Shopee yang mengembalikan harga berjalan (sudah termasuk flash sale/diskon) beda dari harga asli.
    const discounted = isShopee && current > 0 && original > 0 && current < original;
    if (!discounted || !target.id_ecommerce || !itemId) {
      setMode('ready');
      return;
    }
    try {
      const res = await ApiService.get(
        `/get/ecommerce/shopee/item-variants?id_ecommerce=${target.id_ecommerce}&item_id=${itemId}&promo_only=1`
      );
      if (!isCurrent(requestId)) return;
      if (!res?.status || !res.data) {
        setErrorMsg(typeof res?.reason === 'string' ? res.reason : 'Gagal memeriksa flash sale / diskon yang sedang berjalan');
        setMode('error');
        return;
      }
      const entry = res.data.by_model?.[String(modelId)] || res.data.by_model?.['0'] || null;
      setFlash(entry?.flash || null);
      setDiscount(entry?.discount || null);
      setPromoCheckFailed(!!res.data.promo_check_failed);
      setShopId(res.data.shop_id);
      setMode('ready');
    } catch (e: any) {
      if (!isCurrent(requestId)) return;
      setErrorMsg(e?.message || 'Gagal memeriksa flash sale / diskon yang sedang berjalan');
      setMode('error');
    }
  }, [target, isShopee, itemId, modelId, begin, isCurrent]);

  useEffect(() => {
    if (visible && target) {
      detect();
    } else {
      invalidate();
    }
  }, [visible, target, detect, invalidate]);

  const discounted =
    Number(target?.original_price_marketplace) > Number(target?.price_marketplace) && Number(target?.price_marketplace) > 0;
  // Harga turun tetapi bukan dari diskon/flash sale toko yang dikenali (mis. promo atau voucher dari marketplace)
  const unknownDrop = mode === 'ready' && isShopee && discounted && !flash && !discount && !promoCheckFailed;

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
      {discounted ? (
        <View style={styles.priceRow}>
          <Text style={styles.priceLabel}>Harga asli (sebelum promo)</Text>
          <Text style={[styles.priceValue, styles.strike]}>{fmt(target?.original_price_marketplace)}</Text>
        </View>
      ) : null}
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
          <View style={[styles.note, { backgroundColor: '#fef2f2', borderColor: '#b91c1c' }]}>
            <Ionicons name="alert-circle-outline" size={20} color="#b91c1c" style={{ marginTop: 1 }} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.noteTitle, { color: '#b91c1c' }]}>Pemeriksaan gagal</Text>
              <Text style={styles.noteBody}>{errorMsg}</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.secondaryBtn} onPress={detect}>
            <Text style={styles.secondaryBtnText}>Coba lagi</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (!target) return null;
    // Platform selain Shopee tidak punya diskon/flash sale di sini: hanya Harga Jual Online (sinkron ke semua toko).
    return (
      <View>
        {unknownDrop ? (
          <View style={[styles.note, { backgroundColor: '#f0f9ff', borderColor: '#0369a1' }]}>
            <Ionicons name="information-circle-outline" size={20} color="#0369a1" style={{ marginTop: 1 }} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.noteTitle, { color: '#0369a1' }]}>Harga lebih rendah dari harga asli</Text>
              <Text style={styles.noteBody}>
                Penurunan harga ini tidak ditemukan pada Flash Sale atau Diskon toko yang sedang berjalan (mungkin promo dari
                marketplace/voucher), jadi tidak bisa diubah dari sini.
              </Text>
            </View>
          </View>
        ) : null}
        <VariantPriceSections
          idEcommerce={target.id_ecommerce || 0}
          shopId={shopId}
          itemId={itemId}
          modelId={modelId}
          isVariant={!!target.isVariant}
          currentPrice={Number(target.price_marketplace) || null}
          originalPrice={Number(target.original_price_marketplace) || null}
          bound={{
            type: 'masterbarang',
            id: productId,
            nama: productName,
            hargajual2: hargaOnline,
            hpp,
            expected_price: target.expected_price ?? null,
          }}
          flash={flash}
          discount={discount}
          promoCheckFailed={promoCheckFailed}
          syncPriceEnabled={syncPriceEnabled}
          onOpenSettings={onOpenSettings}
          onOpenDiskon={onOpenDiskon}
          onOpenFlashSale={onOpenFlashSale}
          onSaved={onSaved}
        />
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom, maxHeight: '90%' }]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Ubah Harga Online</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color="#374151" />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {renderHeaderInfo()}
            {renderBody()}
          </ScrollView>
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
  centerText: { fontSize: 13, color: '#6b7280', textAlign: 'center', paddingVertical: 8 },
  note: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
  noteTitle: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  noteBody: { fontSize: 13, color: '#374151', lineHeight: 18 },
  secondaryBtn: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginBottom: 12 },
  secondaryBtnText: { color: '#374151', fontSize: 14, fontWeight: '600' },
});
