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
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { BoundInfo, DiscountInfo, FlashInfo, fmtMarkup, markupPct } from '../../services/ecommerce/onlinePrice';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import VariantPriceSections from './VariantPriceSections';

export interface ItemVariantsTarget {
  id_ecommerce: number;
  /** item_id induk Shopee (id_parent dari produk yang terhubung). */
  item_id: string;
  shop_name?: string;
  /** model_id varian yang sedang dibuka dari layar Online; ditandai "Barang ini". */
  current_model_id?: string;
  product_name?: string;
}

/** Promo program/kampanye Shopee (mis. "Deep Discount"): ikut menurunkan harga tayang, tetapi bukan Diskon toko / Flash Sale toko. */
export interface CampaignInfo {
  id: number;
  tipe: string;
  price: number;
  staging: string;
  start_time?: number;
  end_time?: number;
}

/** Status promo satu varian: bisa ikut Diskon dan Flash Sale sekaligus (campaign hanya informasi, ada di versi server baru). */
export interface VariantPromos {
  flash: FlashInfo | null;
  discount: DiscountInfo | null;
  campaign?: CampaignInfo[];
}

export interface ItemVariantRow extends VariantPromos {
  model_id: number | string;
  name: string;
  sku: string;
  current_price: number | null;
  original_price: number | null;
  stock: number | null;
  image_url: string | null;
  bound: BoundInfo;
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
  onOpenDiskon: () => void;
  onOpenFlashSale: () => void;
}

const fmt = (v: number | null | undefined) => (v == null ? '-' : `Rp ${Number(v).toLocaleString('id-ID')}`);

/**
 * Semua varian dari satu produk Shopee di satu toko, supaya harga antar varian bisa dibandingkan dan diubah
 * (mis. "1 inch" ternyata lebih mahal dari "2 inch" sehingga pembeli batal).
 * Tiap varian punya tiga harga yang diatur sendiri-sendiri: Normal, Diskon (harga coret), dan Flash Sale;
 * lihat VariantPriceSections.
 */
export default function ItemVariantsModal({
  visible,
  target,
  syncPriceEnabled,
  onClose,
  onChanged,
  onOpenSettings,
  onOpenDiskon,
  onOpenFlashSale,
}: Props) {
  const insets = useScreenInsets();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<ItemVariantsResponse | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(
    async (keepExpanded = false) => {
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
          if (!keepExpanded) {
            setExpanded(target.current_model_id ? { [String(target.current_model_id)]: true } : {});
          }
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
    },
    [target, begin, isCurrent]
  );

  useEffect(() => {
    if (visible && target) {
      setData(null);
      setExpanded({});
      load();
    } else {
      invalidate();
    }
  }, [visible, target, load, invalidate]);

  const renderRow = (row: ItemVariantRow) => {
    if (!data || !target) return null;
    const id = String(row.model_id);
    const isThis = target.current_model_id !== undefined && String(target.current_model_id) === id;
    const open = !!expanded[id];
    const hpp = row.bound ? row.bound.hpp : null;
    const discounted = Number(row.original_price) > Number(row.current_price);
    const m = markupPct(row.current_price, hpp);
    return (
      <View key={id} style={[styles.row, isThis && styles.rowCurrent]}>
        <TouchableOpacity activeOpacity={0.7} onPress={() => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))}>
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
                {isThis ? (
                  <View style={[styles.badge, { backgroundColor: '#fef3c7' }]}>
                    <Text style={[styles.badgeText, { color: '#92400e' }]}>Barang ini</Text>
                  </View>
                ) : null}
                {row.discount ? (
                  <View style={[styles.badge, { backgroundColor: '#ede9fe' }]}>
                    <Ionicons name="pricetag" size={11} color="#6d28d9" />
                    <Text style={[styles.badgeText, { color: '#6d28d9' }]}>Diskon</Text>
                  </View>
                ) : null}
                {row.flash ? (
                  <View style={[styles.badge, { backgroundColor: '#ffedd5' }]}>
                    <Ionicons name="flash" size={11} color="#c2410c" />
                    <Text style={[styles.badgeText, { color: '#c2410c' }]}>Flash Sale</Text>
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
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color="#6B7280" />
          </View>

          <View style={styles.priceLine}>
            <Text style={styles.priceMain}>{fmt(row.current_price)}</Text>
            {discounted ? <Text style={styles.priceStrike}>{fmt(row.original_price)}</Text> : null}
            {m !== null ? (
              <Text style={[styles.markupSmall, { color: m < 0 ? '#b91c1c' : '#15803d' }]}>{fmtMarkup(m)}</Text>
            ) : null}
            <Text style={styles.stock}>Stok {row.stock ?? '-'}</Text>
          </View>
        </TouchableOpacity>

        {open ? (
          <View style={styles.sections}>
            <VariantPriceSections
              idEcommerce={target.id_ecommerce}
              shopId={data.shop_id}
              itemId={data.item_id}
              modelId={Number(row.model_id) || 0}
              isVariant
              currentPrice={row.current_price}
              originalPrice={row.original_price}
              bound={row.bound}
              flash={row.flash}
              discount={row.discount}
              promoCheckFailed={data.promo_check_failed}
              syncPriceEnabled={syncPriceEnabled}
              onOpenSettings={onOpenSettings}
              onOpenDiskon={onOpenDiskon}
              onOpenFlashSale={onOpenFlashSale}
              onSaved={() => {
                onChanged();
                load(true);
              }}
            />
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom, maxHeight: '92%' }]}>
          <View style={styles.sheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetTitle}>Semua Varian</Text>
              <Text style={styles.sheetSub} numberOfLines={1}>
                SHOPEE · {data?.shop_name || target?.shop_name || 'Toko'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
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
              <TouchableOpacity style={styles.retryBtn} onPress={() => load()}>
                <Text style={styles.retryBtnText}>Coba lagi</Text>
              </TouchableOpacity>
            </View>
          ) : data ? (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.countText}>{data.models.length} varian · ketuk untuk mengatur harga</Text>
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
  rowTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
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
  markupSmall: { fontSize: 12, fontWeight: '700' },
  stock: { marginLeft: 'auto', fontSize: 12, color: '#6b7280' },
  sections: { marginTop: 10 },
  error: { color: '#b91c1c', backgroundColor: '#fee2e2', padding: 10, borderRadius: 8, marginBottom: 10, fontSize: 13 },
  retryBtn: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  retryBtnText: { color: '#374151', fontSize: 14, fontWeight: '600' },
});
