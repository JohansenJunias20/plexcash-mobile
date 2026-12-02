import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ItemTerikatInfo, { ItemTerikatData } from './ItemTerikatInfo';

export interface ScanDetailItem {
  id?: number;
  nama: string;
  sku?: string;
  qty: number;
  image_url?: string | null;
  nama_variasi?: string | null;
  nama_variasi2?: string | null;
  // Barang/bundling yang terikat di PlexSeller (SKU marketplace bisa berbeda)
  terikat?: ItemTerikatData | null;
}

export interface ScanDetail {
  no_resi?: string;
  shop_name?: string;
  platform?: string;
  items?: ScanDetailItem[];
}

interface Props {
  detail: ScanDetail;
  title?: string;
  onClose: () => void;
}

/**
 * Panel besar berisi gambar, nama barang, varian, SKU, dan qty setelah scan Scan Out / Packing,
 * agar packer tidak salah ambil barang. Dibuat besar dan kontras dengan sengaja.
 */
export default function ScanItemDetailPanel({ detail, title = 'Scan Berhasil', onClose }: Props): React.JSX.Element {
  const items = detail.items || [];
  const totalQty = items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Ionicons name="checkmark-circle" size={26} color="#10B981" />
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text style={styles.headerTitle}>{title}</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {[detail.shop_name, detail.platform, detail.no_resi].filter(Boolean).join(' • ')}
          </Text>
        </View>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close" size={26} color="#6B7280" />
        </TouchableOpacity>
      </View>

      {items.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="alert-circle-outline" size={40} color="#9CA3AF" />
          <Text style={styles.emptyText}>Detail barang pesanan ini tidak ditemukan</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.summary}>
            {items.length} jenis barang • Total {totalQty} pcs
          </Text>
          {items.map((it, idx) => {
            const varian = [it.nama_variasi, it.nama_variasi2].filter(Boolean).join(' / ');
            const qty = Number(it.qty) || 0;
            return (
              <View key={it.id ?? idx} style={styles.itemCard}>
                {it.image_url ? (
                  <Image source={{ uri: it.image_url }} style={styles.image} resizeMode="cover" />
                ) : (
                  <View style={[styles.image, styles.imagePlaceholder]}>
                    <Ionicons name="image-outline" size={44} color="#9CA3AF" />
                  </View>
                )}
                <View style={styles.itemInfo}>
                  <Text style={styles.itemName} numberOfLines={4}>{it.nama}</Text>
                  {!!varian && (
                    <View style={styles.varianBadge}>
                      <Text style={styles.varianText} numberOfLines={2}>{varian}</Text>
                    </View>
                  )}
                  {!!it.sku && <Text style={styles.sku} numberOfLines={2}>SKU: {it.sku}</Text>}
                  <ItemTerikatInfo terikat={it.terikat} skuMarketplace={it.sku} qty={qty} large />
                  <View style={[styles.qtyBadge, qty > 1 && styles.qtyBadgeMulti]}>
                    <Text style={[styles.qtyText, qty > 1 && styles.qtyTextMulti]}>Qty: {qty}</Text>
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'white' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#ECFDF5',
  },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#065F46' },
  headerSub: { fontSize: 12, color: '#047857', marginTop: 1 },
  closeBtn: { padding: 4 },
  scrollContent: { padding: 12 },
  summary: { fontSize: 14, fontWeight: '600', color: '#4B5563', marginBottom: 10 },
  itemCard: {
    flexDirection: 'row',
    backgroundColor: '#F9FAFB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 10,
    marginBottom: 10,
  },
  image: { width: 130, height: 130, borderRadius: 10, backgroundColor: '#E5E7EB' },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  itemInfo: { flex: 1, marginLeft: 12 },
  itemName: { fontSize: 18, fontWeight: '700', color: '#111827', lineHeight: 24 },
  varianBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 6,
  },
  varianText: { fontSize: 18, fontWeight: '700', color: '#92400E' },
  sku: { fontSize: 15, fontWeight: '600', color: '#374151', marginTop: 6 },
  qtyBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: 8,
  },
  qtyBadgeMulti: { backgroundColor: '#DC2626' },
  qtyText: { fontSize: 26, fontWeight: '800', color: '#111827' },
  qtyTextMulti: { color: 'white' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyText: { marginTop: 10, fontSize: 14, color: '#6B7280', textAlign: 'center' },
});
