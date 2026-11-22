import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  Image,
  Modal,
  TouchableOpacity,
  Pressable,
  Platform,
  useWindowDimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Video, ResizeMode } from 'expo-av';

/**
 * Detail produk di marketplace (hanya baca), tampilannya mengikuti halaman Edit Produk di Seller Center:
 * foto (bisa diperbesar), video, nama, kategori + atribut, informasi penjualan, deskripsi, dan semua variasi.
 * Datanya langsung dari respons `/get/ecommerce/ALL/product` (diambil live dari marketplace), tanpa permintaan baru.
 */

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Satu elemen respons `/get/ecommerce/ALL/product` */
  data: any;
  shopName?: string;
}

const rupiah = (n: any) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;
const uniq = (arr: any[]): string[] => Array.from(new Set(arr.filter((x) => typeof x === 'string' && x)));

/** Gambar yang bisa diperbesar. iOS: cubit (pinch) bawaan ScrollView. Android: ketuk dua kali untuk memperbesar/memperkecil. */
const ZoomableImage: React.FC<{ uri: string; width: number; height: number }> = ({ uri, width, height }) => {
  const [zoomed, setZoomed] = useState(false);
  const lastTap = useRef(0);

  if (Platform.OS === 'ios') {
    return (
      <ScrollView
        style={{ width, height }}
        contentContainerStyle={{ width, height }}
        maximumZoomScale={4}
        minimumZoomScale={1}
        centerContent
        bouncesZoom
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
      >
        <Image source={{ uri }} style={{ width, height }} resizeMode="contain" />
      </ScrollView>
    );
  }

  const onPress = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) setZoomed((z) => !z);
    lastTap.current = now;
  };
  const scale = 2.5;
  return (
    <View style={{ width, height }}>
      {zoomed ? (
        <ScrollView horizontal style={{ width, height }} contentContainerStyle={{ width: width * scale }} showsHorizontalScrollIndicator={false}>
          <ScrollView style={{ height }} contentContainerStyle={{ height: height * scale }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
            <Pressable onPress={onPress}>
              <Image source={{ uri }} style={{ width: width * scale, height: height * scale }} resizeMode="contain" />
            </Pressable>
          </ScrollView>
        </ScrollView>
      ) : (
        <Pressable onPress={onPress} style={{ width, height }}>
          <Image source={{ uri }} style={{ width, height }} resizeMode="contain" />
        </Pressable>
      )}
    </View>
  );
};

const MarketplaceProductDetailModal: React.FC<Props> = ({ visible, onClose, data, shopName }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [viewer, setViewer] = useState<{ images: string[]; index: number } | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const galleryRef = useRef<FlatList<string>>(null);

  const d = data || {};
  const images = useMemo(() => uniq([...(d.parent_images || []), ...(d.images || [])]), [d.parent_images, d.images]);
  const attrs: { name: string; value: string }[] = useMemo(
    () =>
      (d.category?.attr || [])
        .map((a: any) => ({ name: a?.name, value: (a?.list || []).map((v: any) => v?.name).filter(Boolean).join(', ') }))
        .filter((a: any) => a.name && a.value),
    [d.category]
  );
  const variations = d.variations;
  const title = d.parent_name || d.nama || '-';
  const brand = d.brand_shopee?.display_brand_name || d.brand_lazada?.nama || d.brand_tiktok?.name;

  const onGalleryScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setGalleryIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };
  const jumpGallery = (i: number) => {
    setGalleryIndex(i);
    galleryRef.current?.scrollToIndex({ index: i, animated: true });
  };
  const openViewer = (list: string[], index: number) => {
    setViewerIndex(index);
    setViewer({ images: list, index });
  };

  const infoRow = (label: string, value: React.ReactNode) => (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} selectable>{value}</Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => (viewer ? setViewer(null) : onClose())}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Detail Produk Marketplace</Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {d.platform || ''}{shopName ? ` · ${shopName}` : ''}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={26} color="#111827" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
          {/* Foto produk */}
          {images.length > 0 ? (
            <View>
              <FlatList
                ref={galleryRef}
                data={images}
                keyExtractor={(u, i) => `${i}-${u}`}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={onGalleryScrollEnd}
                getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
                renderItem={({ item, index }) => (
                  <TouchableOpacity activeOpacity={0.9} onPress={() => openViewer(images, index)}>
                    <Image source={{ uri: item }} style={{ width, height: width, backgroundColor: '#f3f4f6' }} resizeMode="contain" />
                  </TouchableOpacity>
                )}
              />
              <View style={styles.counter}>
                <Ionicons name="expand-outline" size={12} color="#fff" />
                <Text style={styles.counterText}>{galleryIndex + 1}/{images.length}</Text>
              </View>
              {images.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
                  {images.map((u, i) => (
                    <TouchableOpacity key={`${i}-${u}`} onPress={() => jumpGallery(i)}>
                      <Image source={{ uri: u }} style={[styles.thumb, i === galleryIndex && styles.thumbActive]} />
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <Text style={styles.hint}>Ketuk foto untuk memperbesar</Text>
            </View>
          ) : (
            <View style={styles.noImage}>
              <Ionicons name="image-outline" size={40} color="#9ca3af" />
              <Text style={{ color: '#9ca3af', marginTop: 6 }}>Foto produk tidak tersedia</Text>
            </View>
          )}

          {/* Video */}
          {!!d.video_url && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Video Produk</Text>
              <Video
                source={{ uri: d.video_url }}
                style={{ width: width - 32, height: (width - 32) * 0.56, backgroundColor: '#000', borderRadius: 8 }}
                useNativeControls
                resizeMode={ResizeMode.CONTAIN}
              />
            </View>
          )}

          {/* Informasi dasar */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Informasi Dasar</Text>
            <Text style={styles.name} selectable>{title}</Text>
            {!!d.category?.name && infoRow('Kategori', d.category.name)}
            {!!brand && infoRow('Merek', brand)}
            {attrs.map((a, i) => (
              <React.Fragment key={`${a.name}-${i}`}>{infoRow(a.name, a.value)}</React.Fragment>
            ))}
          </View>

          {/* Informasi penjualan */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Informasi Penjualan</Text>
            {d.price_marketplace != null && infoRow(
              d.isVariant ? 'Harga (varian ini)' : 'Harga',
              d.original_price_marketplace != null && Number(d.original_price_marketplace) !== Number(d.price_marketplace)
                ? `${rupiah(d.price_marketplace)}  (normal ${rupiah(d.original_price_marketplace)})`
                : rupiah(d.price_marketplace)
            )}
            {d.stok_platform != null && infoRow(d.isVariant ? 'Stok (varian ini)' : 'Stok', Number(d.stok_platform).toLocaleString('id-ID'))}
            {!!d.sku && infoRow('SKU', d.sku)}
            {Number(d.sold) >= 0 && d.sold != null && infoRow('Terjual', Number(d.sold).toLocaleString('id-ID'))}
            {Number(d.views) >= 0 && d.views != null && infoRow('Dilihat', Number(d.views).toLocaleString('id-ID'))}
            {Number(d.weight) > 0 && infoRow('Berat', `${Number(d.weight).toLocaleString('id-ID')} g`)}
            {!!d.tiktok_status && infoRow('Status', d.tiktok_status)}
          </View>

          {/* Variasi */}
          {variations && variations.models?.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Variasi ({variations.models.length})</Text>
              {(variations.tiers || []).map((t: any, ti: number) => (
                <View key={`${t.name}-${ti}`} style={{ marginBottom: 10 }}>
                  <Text style={styles.tierName}>{t.name}</Text>
                  <View style={styles.chipWrap}>
                    {(t.options || []).map((o: any, oi: number) => (
                      <TouchableOpacity
                        key={`${o.name}-${oi}`}
                        style={styles.chip}
                        disabled={!o.image_url}
                        onPress={() => o.image_url && openViewer([o.image_url], 0)}
                      >
                        {!!o.image_url && <Image source={{ uri: o.image_url }} style={styles.chipImg} />}
                        <Text style={styles.chipText}>{o.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}

              <View style={styles.tableHead}>
                <Text style={[styles.th, { flex: 1 }]}>Variasi</Text>
                <Text style={[styles.th, { width: 92, textAlign: 'right' }]}>Harga</Text>
                <Text style={[styles.th, { width: 48, textAlign: 'right' }]}>Stok</Text>
              </View>
              {variations.models.map((m: any) => (
                <View key={m.id} style={[styles.modelRow, m.is_bound && styles.modelRowBound]}>
                  <TouchableOpacity disabled={!m.image_url} onPress={() => m.image_url && openViewer([m.image_url], 0)}>
                    {m.image_url ? (
                      <Image source={{ uri: m.image_url }} style={styles.modelImg} />
                    ) : (
                      <View style={[styles.modelImg, { alignItems: 'center', justifyContent: 'center' }]}>
                        <Ionicons name="image-outline" size={16} color="#9ca3af" />
                      </View>
                    )}
                  </TouchableOpacity>
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.modelName} selectable>{m.name || '-'}</Text>
                    {!!m.sku && <Text style={styles.modelSku} selectable>SKU: {m.sku}</Text>}
                    {m.is_bound && <Text style={styles.boundTag}>Terikat ke barang ini</Text>}
                  </View>
                  <View style={{ width: 92 }}>
                    <Text style={styles.modelPrice}>{m.price != null ? rupiah(m.price) : '-'}</Text>
                    {m.original_price != null && m.price != null && Number(m.original_price) !== Number(m.price) && (
                      <Text style={styles.modelStrike}>{rupiah(m.original_price)}</Text>
                    )}
                  </View>
                  <Text style={[styles.modelStock, { width: 48 }]}>{m.stock != null ? Number(m.stock).toLocaleString('id-ID') : '-'}</Text>
                </View>
              ))}
            </View>
          ) : d.isVariant ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Variasi</Text>
              <Text style={styles.desc} selectable>{d.nama || '-'}</Text>
              <Text style={styles.hint}>Daftar semua variasi belum tersedia untuk marketplace ini.</Text>
            </View>
          ) : null}

          {/* Deskripsi */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Deskripsi Produk</Text>
            <Text style={styles.desc} selectable>
              {d.description ? String(d.description) : '(Tidak ada deskripsi)'}
            </Text>
          </View>
        </ScrollView>

        {/* Penampil foto layar penuh (overlay di dalam Modal yang sama, bukan Modal bersarang) */}
        {viewer && (
          <View style={[StyleSheet.absoluteFill, styles.viewer]}>
            <FlatList
              data={viewer.images}
              keyExtractor={(u, i) => `${i}-${u}`}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              initialScrollIndex={viewer.index}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              onMomentumScrollEnd={(e) => setViewerIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              renderItem={({ item }) => <ZoomableImage uri={item} width={width} height={height} />}
            />
            <TouchableOpacity
              style={[styles.viewerClose, { top: insets.top + 8 }]}
              onPress={() => setViewer(null)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={28} color="#fff" />
            </TouchableOpacity>
            <View style={[styles.viewerCounter, { bottom: insets.bottom + 16 }]}>
              <Text style={{ color: '#fff', fontSize: 13 }}>
                {viewerIndex + 1}/{viewer.images.length}
                {Platform.OS === 'ios' ? '  ·  cubit untuk memperbesar' : '  ·  ketuk dua kali untuk memperbesar'}
              </Text>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#111827' },
  headerSub: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  closeBtn: { padding: 4 },
  counter: { position: 'absolute', right: 12, top: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, gap: 4 },
  counterText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  thumbRow: { paddingHorizontal: 12, paddingVertical: 10, gap: 8, backgroundColor: '#fff' },
  thumb: { width: 56, height: 56, borderRadius: 6, backgroundColor: '#f3f4f6', borderWidth: 2, borderColor: 'transparent' },
  thumbActive: { borderColor: '#f59e0b' },
  hint: { fontSize: 11, color: '#9ca3af', textAlign: 'center', paddingVertical: 6, backgroundColor: '#fff' },
  noImage: { height: 160, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f3f4f6' },
  section: { backgroundColor: '#fff', marginTop: 10, paddingHorizontal: 16, paddingVertical: 14 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 10 },
  name: { fontSize: 15, fontWeight: '600', color: '#111827', lineHeight: 21, marginBottom: 8 },
  infoRow: { flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  infoLabel: { width: 118, fontSize: 13, color: '#6b7280' },
  infoValue: { flex: 1, fontSize: 13, color: '#111827' },
  desc: { fontSize: 13, color: '#1f2937', lineHeight: 20 },
  tierName: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: '#f9fafb' },
  chipImg: { width: 24, height: 24, borderRadius: 4, marginRight: 6 },
  chipText: { fontSize: 12, color: '#374151' },
  tableHead: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#e5e7eb', marginTop: 4 },
  th: { fontSize: 11, fontWeight: '700', color: '#6b7280' },
  modelRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  modelRowBound: { backgroundColor: '#fffbeb' },
  modelImg: { width: 40, height: 40, borderRadius: 6, backgroundColor: '#f3f4f6' },
  modelName: { fontSize: 13, color: '#111827', fontWeight: '500' },
  modelSku: { fontSize: 11, color: '#6b7280', marginTop: 1 },
  boundTag: { fontSize: 10, color: '#b45309', fontWeight: '700', marginTop: 2 },
  modelPrice: { fontSize: 12, color: '#111827', textAlign: 'right', fontWeight: '600' },
  modelStrike: { fontSize: 10, color: '#9ca3af', textAlign: 'right', textDecorationLine: 'line-through' },
  modelStock: { fontSize: 12, color: '#111827', textAlign: 'right' },
  viewer: { backgroundColor: '#000' },
  viewerClose: { position: 'absolute', right: 16, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 20, padding: 6 },
  viewerCounter: { position: 'absolute', alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
});

export default MarketplaceProductDetailModal;
