import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import KartuStokModal from './KartuStokModal';
import PreOrderBarangModal from './PreOrderBarangModal';
import { useAccess } from '../context/AccessContext';
import { useAuth } from '../context/AuthContext';
import { usePreOrderNavigation } from '../hooks/usePreOrderNavigation';
import { useRequestGuard } from '../hooks/useRequestGuard';
import ApiService from '../services/api';

const ADMIN_EMAILS = ['johansen.junias17@gmail.com']; // sama dengan CustomDrawerContent

const izinAktif = (v: any): boolean => {
  if (v === undefined || v === null || v === false || v === 0 || v === '0' || v === '') return false;
  if (typeof v === 'string' && v.toLowerCase() === 'false') return false;
  return !!v;
};

/**
 * Buka layar Kelola Online (NewOnline). Rute itu hanya terdaftar di sebagian stack: bila stack yang sedang aktif
 * punya rutenya, buka di sana (tombol kembali tetap ke layar asal); bila tidak, buka lewat stack Barang.
 * Tanpa cadangan ini navigate('NewOnline') dari stack yang tak punya rutenya diabaikan diam-diam (tombol tidak bereaksi).
 */
export function openNewOnline(navigation: any, id: number) {
  const routeNames: string[] = navigation?.getState?.()?.routeNames || [];
  if (routeNames.includes('NewOnline')) navigation.navigate('NewOnline', { id });
  else navigation.navigate('BarangList', { screen: 'NewOnline', params: { id } });
}

export interface TopJualItem {
  /** Id Master Barang. Kosong = dicari lewat SKU saat menu dibuka (mis. dari Packing List). */
  id?: number | null;
  nama: string;
  sku?: string | null;
}

export interface TopJualExtraOption {
  icon: any;
  title: string;
  sub: string;
  onPress: () => void;
}

/**
 * Menu pilihan barang pada daftar Top Penjualan Barang (dashboard): pilihan yang sama dengan menu item di
 * detail pesanan (Kelola Online & Harga, Kartu Stok, Pre Order, Laporan Barang), memakai id Master Barang
 * dari baris widget sehingga tidak perlu mencari lewat SKU. Atur Diskon / Flash Sale tidak ikut karena
 * keduanya khusus satu toko, sedangkan peringkat ini gabungan semua toko.
 */
export default function TopJualItemMenu({ item, onClose, extraOptions, onNavigate }: { item: TopJualItem | null; onClose: () => void; extraOptions?: TopJualExtraOption[]; onNavigate?: () => void }) {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { access, role } = useAccess();
  const { user } = useAuth();
  const { canOpenPreOrder, openPreOrder } = usePreOrderNavigation();
  const isAdmin = role === 'admin' || ADMIN_EMAILS.includes(String((user as any)?.email || ''));
  const canMasterBarang = isAdmin || izinAktif((access as any)?.master?.barang);
  const canLaporanBarang = isAdmin || izinAktif((access as any)?.laporan?.laporanbarang);

  const [kartuStok, setKartuStok] = useState<{ id: number; nama: string } | null>(null);
  const [preOrder, setPreOrder] = useState<{ id: number; nama: string } | null>(null);

  // Id Master Barang: dari item bila ada, selain itu dicari lewat SKU (barang biasa, lalu bundling untuk Laporan Barang).
  const [resolved, setResolved] = useState<{ id: number; bundling: boolean } | null>(null);
  const [resolving, setResolving] = useState(false);
  const lookupGuard = useRequestGuard();
  useEffect(() => {
    const requestId = lookupGuard.begin();
    setResolved(null);
    setResolving(false);
    if (!item) return;
    if (item.id) { setResolved({ id: Number(item.id), bundling: false }); return; }
    const sku = String(item.sku || '').trim();
    if (!sku || sku === '-') return;
    setResolving(true);
    (async () => {
      try {
        const res = await ApiService.get(`/get/masterbarang/condition/and/0/1?query=sku:equal:${encodeURIComponent(sku)}`);
        if (!lookupGuard.isCurrent(requestId)) return;
        const found = res?.status && Array.isArray(res.data) ? res.data[0] : null;
        if (found?.id) { setResolved({ id: Number(found.id), bundling: false }); return; }
        const resB = await ApiService.get(`/get/bundling/condition/and/0/1?query=sku:equal:${encodeURIComponent(sku)}`);
        if (!lookupGuard.isCurrent(requestId)) return;
        const foundB = resB?.status && Array.isArray(resB.data) ? resB.data[0] : null;
        if (foundB?.id) setResolved({ id: Number(foundB.id), bundling: true });
      } catch { /* barang tidak ditemukan: pilihan berbasis barang tidak ditampilkan */ }
      finally { if (lookupGuard.isCurrent(requestId)) setResolving(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, item?.sku, item?.nama]);
  const masterId = resolved && !resolved.bundling ? resolved.id : null;

  // iOS: tunggu animasi tutup menu selesai sebelum membuka modal lain (modal bertumpuk bisa menahan sentuhan)
  const bukaModal = (setter: (it: { id: number; nama: string }) => void) => {
    const target = item && masterId ? { id: masterId, nama: item.nama } : null;
    onClose();
    if (target) setTimeout(() => setter(target), 400);
  };
  // Pindah layar juga menunggu menu tertutup (iOS bisa mengabaikan navigasi saat Modal masih beranimasi)
  const pindah = (go: (it: { id: number; nama: string; sku?: string | null }) => void) => {
    const target = item && resolved ? { id: resolved.id, nama: item.nama, sku: item.sku } : null;
    onClose();
    if (!target) return;
    // Bila menu berada di dalam Modal layar penuh (Packing List): tutup Modal itu dulu agar layar tujuan terlihat.
    if (onNavigate) setTimeout(() => { onNavigate(); setTimeout(() => go(target), 400); }, 400);
    else setTimeout(() => go(target), 400);
  };
  const pilihExtra = (fn: () => void) => { onClose(); setTimeout(fn, 400); };

  const Option = ({ icon, title, sub, onPress }: { icon: any; title: string; sub: string; onPress: () => void }) => (
    <TouchableOpacity style={styles.option} onPress={onPress}>
      <Ionicons name={icon} size={20} color="#d97706" />
      <View style={{ flex: 1 }}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.optionSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
    </TouchableOpacity>
  );

  return (
    <>
      <Modal visible={!!item} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
        <Pressable style={styles.overlay} onPress={onClose}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <Text style={styles.title} numberOfLines={2}>{item?.nama}</Text>
            {(extraOptions || []).map((o) => (
              <Option key={o.title} icon={o.icon} title={o.title} sub={o.sub} onPress={() => pilihExtra(o.onPress)} />
            ))}
            {resolving && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }}>
                <ActivityIndicator size="small" color="#d97706" />
                <Text style={styles.optionSub}>Mencari data barang...</Text>
              </View>
            )}
            {canMasterBarang && masterId && (
              <Option
                icon="globe-outline" title="Kelola Online & Harga" sub="Ikatan produk marketplace dan harga online"
                onPress={() => pindah((target) => openNewOnline(navigation, target.id))}
              />
            )}
            {canMasterBarang && masterId && (
              <Option icon="receipt-outline" title="Kartu Stok" sub="Riwayat keluar masuk stok barang ini" onPress={() => bukaModal(setKartuStok)} />
            )}
            {canMasterBarang && masterId && (
              <Option icon="time-outline" title="Pre Order" sub="Pre Order yang masih berjalan untuk barang ini" onPress={() => bukaModal(setPreOrder)} />
            )}
            {canLaporanBarang && resolved && (
              <Option
                icon="bar-chart-outline" title="Laporan Barang" sub="Grafik dan ringkasan penjualan barang ini"
                onPress={() => pindah((target) => navigation.navigate('LaporanBarang', {
                  barang: resolved?.bundling
                    ? { id_bundling: target.id, nama: target.nama, sku: String(target.sku || '') }
                    : { id_barang: target.id, nama: target.nama, sku: String(target.sku || '') },
                  ts: Date.now(),
                }))}
              />
            )}
            {!resolving && !resolved && (item?.sku || item?.id) ? (
              <Text style={styles.optionSub}>Barang ini tidak ditemukan di Master Barang maupun Bundling (pilihan Kelola Online, Kartu Stok, Pre Order dan Laporan tidak tersedia).</Text>
            ) : null}
            {!canMasterBarang && !canLaporanBarang && (
              <Text style={styles.optionSub}>Akun ini tidak punya izin ke menu Barang atau Laporan Barang.</Text>
            )}
            <TouchableOpacity style={styles.cancel} onPress={onClose}>
              <Text style={styles.cancelText}>Batal</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <KartuStokModal visible={kartuStok !== null} itemId={kartuStok?.id ?? null} itemNama={kartuStok?.nama} onClose={() => setKartuStok(null)} />
      <PreOrderBarangModal
        visible={preOrder !== null}
        itemId={preOrder?.id ?? null}
        itemNama={preOrder?.nama}
        onClose={() => setPreOrder(null)}
        onOpenPreOrder={canOpenPreOrder ? (poId) => { setPreOrder(null); openPreOrder(poId); } : undefined}
        onOpenPreOrderMenu={canOpenPreOrder ? () => { setPreOrder(null); openPreOrder(); } : undefined}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 16 },
  title: { fontSize: 14, fontWeight: '700', color: '#111827', marginBottom: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB' },
  optionTitle: { fontSize: 15, fontWeight: '600', color: '#111827' },
  optionSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  cancel: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  cancelText: { fontSize: 15, fontWeight: '600', color: '#6B7280' },
});
