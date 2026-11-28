import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ApiService from '../../services/api';
import KartuStokModal from '../KartuStokModal';
import { useAccess } from '../../context/AccessContext';
import { useAuth } from '../../context/AuthContext';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import {
  AdVariantRow, LinkAccess, LinkEntry, VariantCacheEntry,
  buildLinkEntries, marketplaceItemIds, normalizeVariantResponse, resolveBind,
} from '../../services/ecommerce/adLinks';

const ADMIN_EMAILS = ['johansen.junias17@gmail.com']; // sama dengan CustomDrawerContent

const izinAktif = (v: any): boolean => {
  if (v === undefined || v === null || v === false || v === 0 || v === '0' || v === '') return false;
  if (typeof v === 'string' && v.toLowerCase() === 'false') return false;
  return !!v;
};

const rp = (n: number | null | undefined) => (n == null ? '-' : `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`);

interface Props {
  shopId: number;
  itemId: number;
  itemName: string;
  /** tampilkan nama produk di kepala panel (iklan dengan beberapa produk) */
  showName?: boolean;
}

/**
 * Panel "Varian & tautan" di kartu produk/iklan pada layar Iklan Shopee: daftar varian dimuat saat dibuka (lazy), dan tiap
 * varian (atau produk) punya menu tautan ke Master Barang, Kelola Online & Harga, Kartu Stok, Laporan Barang, Diskon, dan Flash Sale.
 * Pemetaan ke master barang memakai endpoint yang sudah memfilter id_ecommerce toko terpilih. Hanya navigasi, tidak mengubah data.
 */
export default function IklanItemVariants({ shopId, itemId, itemName, showName }: Props) {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { access, role } = useAccess();
  const { user } = useAuth();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const isAdmin = role === 'admin' || ADMIN_EMAILS.includes(String((user as any)?.email || '').toLowerCase());
  const linkAccess: LinkAccess = {
    masterBarang: isAdmin || izinAktif((access as any)?.master?.barang),
    laporanBarang: isAdmin || izinAktif((access as any)?.laporan?.laporanbarang),
    diskon: isAdmin || izinAktif((access as any)?.ecommerce?.diskon),
    flashSale: isAdmin || ((access as any)?.ecommerce?.flash_sale ?? true) !== false,
  };

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [entry, setEntry] = useState<VariantCacheEntry | null>(null);
  const [sheet, setSheet] = useState<{ model: AdVariantRow | null } | null>(null);
  const [kartuStok, setKartuStok] = useState<{ id: number; nama: string } | null>(null);

  // Pindah toko/produk (kunci komponen berubah) atau komponen dilepas: permintaan yang masih berjalan tidak boleh menulis state.
  useEffect(() => () => invalidate(), [invalidate]);

  const load = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    const get = (promoOnly: boolean) =>
      ApiService.get(`/get/ecommerce/shopee/item-variants?id_ecommerce=${shopId}&item_id=${encodeURIComponent(String(itemId))}${promoOnly ? '&promo_only=1' : ''}`);
    try {
      const res = await get(false);
      if (!isCurrent(requestId)) return;
      let po: any;
      if (!res || !res.status || !((res.data || {}).models || []).length) {
        // Produk tanpa varian (atau daftar varian gagal): ikatan dari jalur promo_only
        try { po = await get(true); } catch { po = undefined; }
        if (!isCurrent(requestId)) return;
      }
      setEntry(normalizeVariantResponse(itemId, res, po));
    } catch (e: any) {
      if (!isCurrent(requestId)) return;
      setEntry({ status: 'error', models: [], error: e?.message || 'Gagal memuat varian' });
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [shopId, itemId, begin, isCurrent]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !entry && !loading) load();
  };

  const openSheet = (model: AdVariantRow | null) => {
    setSheet({ model });
    if (!entry && !loading) load();
  };

  const entries: LinkEntry[] = sheet ? buildLinkEntries(sheet.model ? sheet.model.model_id : null, entry, linkAccess) : [];
  const bindOfSheet = sheet ? resolveBind(entry, sheet.model ? sheet.model.model_id : null) : null;

  const go = (key: LinkEntry['key']) => {
    const model = sheet?.model || null;
    const master = bindOfSheet?.master;
    const ts = Date.now();
    const modelId = model ? model.model_id : null;
    setSheet(null);
    // iOS: tunggu animasi tutup menu selesai sebelum navigasi/membuka modal lain
    setTimeout(() => {
      if (key === 'flash') {
        navigation.navigate('FlashSale', { screen: 'FlashSaleMain', params: { id_ecommerce: shopId, item_ids: marketplaceItemIds(itemId, modelId), item_name: itemName, ts } });
        return;
      }
      if (key === 'diskon') {
        navigation.navigate('DiskonScreen', { id_ecommerce: shopId, item_ids: marketplaceItemIds(itemId, modelId), item_name: itemName, ts });
        return;
      }
      if (!master) return;
      if (key === 'master') navigation.navigate('BarangList', { screen: 'BarangEdit', params: { id: master.id } });
      else if (key === 'online') navigation.navigate('BarangList', { screen: 'NewOnline', params: { id: master.id } });
      else if (key === 'laporan') navigation.navigate('LaporanBarang', { barang: { id_barang: master.id, nama: master.nama, sku: String(master.sku || '') }, ts });
      else if (key === 'kartustok') setKartuStok({ id: master.id, nama: master.nama });
    }, 400);
  };

  const bindChip = (m: AdVariantRow) => {
    if (!m.bound) return <Text style={[styles.chip, styles.chipNone]}>Belum terikat</Text>;
    if (m.bound.type === 'masterbarang') return <Text style={[styles.chip, styles.chipOk]} numberOfLines={1}>{`${m.bound.sku || '-'} · ${m.bound.nama}`}</Text>;
    return <Text style={[styles.chip, styles.chipBundling]} numberOfLines={1}>{`Bundling ${m.bound.sku || ''} · ${m.bound.nama}`}</Text>;
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.headRow}>
        <TouchableOpacity style={styles.toggle} onPress={toggle} accessibilityRole="button">
          <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={16} color="#4f46e5" />
          <Text style={styles.toggleText}>{open ? 'Tutup varian' : 'Varian & tautan'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.openIn} onPress={() => openSheet(null)} accessibilityRole="button">
          <Ionicons name="open-outline" size={14} color="#4b5563" />
          <Text style={styles.openInText}>Buka di…</Text>
        </TouchableOpacity>
      </View>
      {showName ? <Text style={styles.prodName} numberOfLines={2}>{itemName}</Text> : null}

      {open && (
        <View style={styles.list}>
          {loading && <ActivityIndicator style={{ marginVertical: 10 }} color="#4f46e5" />}
          {!loading && entry?.status === 'error' && (
            <View>
              <Text style={styles.err}>{`Varian tidak dapat dimuat: ${entry.error || 'gagal'}`}</Text>
              <TouchableOpacity onPress={load}><Text style={styles.retry}>Coba lagi</Text></TouchableOpacity>
            </View>
          )}
          {!loading && entry?.status === 'ok' && (
            <>
              {entry.promoFailed && <Text style={styles.warn}>Status Flash Sale/Diskon tidak bisa diperiksa sekarang.</Text>}
              {entry.models.map((m) => (
                <TouchableOpacity key={m.model_id} style={styles.variant} onPress={() => openSheet(m)} onLongPress={() => openSheet(m)} activeOpacity={0.7}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.vName} numberOfLines={2}>{m.name || '-'}</Text>
                    {!!m.sku && <Text style={styles.vSub}>{`SKU: ${m.sku}`}</Text>}
                    <View style={styles.vMeta}>
                      {m.current_price != null && <Text style={styles.vPrice}>{rp(m.current_price)}</Text>}
                      {m.original_price != null && m.current_price != null && m.original_price > m.current_price && (
                        <Text style={styles.vStrike}>{rp(m.original_price)}</Text>
                      )}
                      {m.flash && <Text style={styles.tagFlash}>{`Flash ${rp(m.flash.price)}`}</Text>}
                      {m.discount && <Text style={styles.tagDisc}>{`Diskon ${rp(m.discount.price)}`}</Text>}
                      <Text style={styles.vSub}>{`Stok ${m.stock == null ? '-' : m.stock}`}</Text>
                    </View>
                    {bindChip(m)}
                  </View>
                  <Ionicons name="ellipsis-vertical" size={18} color="#6b7280" />
                </TouchableOpacity>
              ))}
              <Text style={styles.hint}>Ketuk varian untuk membuka menu tautan.</Text>
            </>
          )}
        </View>
      )}

      <Modal visible={!!sheet} transparent animationType="fade" onRequestClose={() => setSheet(null)} statusBarTranslucent>
        <Pressable style={styles.overlay} onPress={() => setSheet(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <Text style={styles.sheetTitle} numberOfLines={2}>
              {sheet?.model ? `${itemName} — ${sheet.model.name}` : itemName}
            </Text>
            {loading && !entry && <ActivityIndicator style={{ marginVertical: 8 }} color="#4f46e5" />}
            {entries.map((e) => (
              <TouchableOpacity
                key={e.key}
                style={[styles.option, !e.enabled && styles.optionOff]}
                disabled={!e.enabled}
                onPress={() => go(e.key)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optTitle, !e.enabled && styles.optTitleOff]}>
                    {e.label}
                    {e.hint ? <Text style={styles.optHint}>{`  ${e.hint}`}</Text> : null}
                  </Text>
                  <Text style={styles.optSub}>{e.enabled ? e.sub : (e.reason || e.sub)}</Text>
                </View>
                {e.enabled && <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />}
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.cancel} onPress={() => setSheet(null)}>
              <Text style={styles.cancelText}>Batal</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <KartuStokModal visible={kartuStok !== null} itemId={kartuStok?.id ?? null} itemNama={kartuStok?.nama} onClose={() => setKartuStok(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  toggleText: { fontSize: 13, fontWeight: '600', color: '#4f46e5' },
  openIn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 8 },
  openInText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  prodName: { fontSize: 12, color: '#374151', marginBottom: 2 },
  list: { backgroundColor: '#F9FAFB', borderRadius: 8, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: '#E5E7EB' },
  variant: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB' },
  vName: { fontSize: 13, fontWeight: '600', color: '#111827' },
  vSub: { fontSize: 11, color: '#6B7280' },
  vMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  vPrice: { fontSize: 12, fontWeight: '700', color: '#111827' },
  vStrike: { fontSize: 11, color: '#9CA3AF', textDecorationLine: 'line-through' },
  tagFlash: { fontSize: 10, color: '#E65100', backgroundColor: '#FFF3E0', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' },
  tagDisc: { fontSize: 10, color: '#0B5D9E', backgroundColor: '#E3F2FD', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' },
  chip: { alignSelf: 'flex-start', fontSize: 10, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: 'hidden', marginTop: 4, maxWidth: '100%' },
  chipOk: { backgroundColor: '#F1F8E9', color: '#2E7D32' },
  chipBundling: { backgroundColor: '#E3F2FD', color: '#0B5D9E' },
  chipNone: { backgroundColor: '#FFF5F5', color: '#C62828' },
  err: { fontSize: 12, color: '#C62828' },
  retry: { fontSize: 12, fontWeight: '600', color: '#4f46e5', marginTop: 4 },
  warn: { fontSize: 11, color: '#8A5A00', marginBottom: 4 },
  hint: { fontSize: 10, color: '#9CA3AF', marginTop: 6 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 16 },
  sheetTitle: { fontSize: 14, fontWeight: '700', color: '#111827', marginBottom: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB' },
  optionOff: { opacity: 0.55 },
  optTitle: { fontSize: 15, fontWeight: '600', color: '#111827' },
  optTitleOff: { color: '#6B7280' },
  optHint: { fontSize: 11, fontWeight: '500', color: '#E65100' },
  optSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  cancel: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  cancelText: { fontSize: 15, fontWeight: '600', color: '#6B7280' },
});
