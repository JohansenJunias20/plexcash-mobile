import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, FlatList, TouchableOpacity, TextInput, Switch, ActivityIndicator, Alert, Image, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy'; // API lama (writeAsStringAsync dll.) hanya ada di /legacy sejak SDK 54
import * as Sharing from 'expo-sharing';
import ApiService from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import TopJualItemMenu, { TopJualItem } from '../TopJualItemMenu';

/**
 * "Atur qty & Export PDF" per supplier dari tombol di email Reminder PO.
 * Email -> https://<domain>/po-reminder/buka -> plexcash://po-reminder?s=&n=&i=id:qty,...&t= -> modal ini.
 * Barang & Qty PO awal persis seperti di email; stok/PO pending terkini dari server. Tidak mengubah data apa pun.
 * Tautan yang datang sebelum login disimpan dan modal muncul setelah login.
 */

export interface AturPoLink { s: string; n: string; i: string; t: string }

interface Row {
  id: number; sku: string; nama: string; gambar: string; supplier: string;
  stok: number; po_pending: number; terjual_30d: number; status: string;
  qty_po_sekarang: number; hargabeli: number; qty_email: number; perlu_po: boolean;
  avg_daily?: number; lead_time?: number;
  /** ditambahkan manual lewat "Tambah barang" (tidak ada di email) */
  added?: boolean;
}

/** decodeURIComponent melempar URIError untuk '%' yang rusak; tautan rusak tidak boleh membuat aplikasi crash. */
const safeDecode = (x: string) => { const y = x.replace(/\+/g, ' '); try { return decodeURIComponent(y); } catch { return y; } };

/** URLSearchParams di React Native tidak lengkap, jadi query diurai manual. */
export function parseAturPoUrl(url: string | null | undefined): AturPoLink | null {
  if (!url || !/^plexcash:\/\/\/?po-reminder/i.test(url)) return null;
  const qs = url.split('?')[1] || '';
  const p: Record<string, string> = {};
  for (const part of qs.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = safeDecode(eq < 0 ? part : part.slice(0, eq));
    const v = eq < 0 ? '' : safeDecode(part.slice(eq + 1));
    p[k] = v;
  }
  if (!p.i) return null;
  return { s: p.s || '0', n: p.n || '-', i: p.i, t: p.t || '' };
}

const rp = (n: number) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');

/**
 * Panel "Tambah barang": cari dari master barang (nama/SKU), lengkap dengan stok, PO pending, terjual 30 hari, dll.
 * Dibuat sebagai lapisan di dalam modal yang sama (bukan Modal bertumpuk; Modal bertumpuk di iOS rawan tersangkut).
 */
function TambahBarangPanel({ existing, supplierNama, onAdd, onClose }: {
  existing: Set<number>; supplierNama: string; onAdd: (r: Row) => void; onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [hasil, setHasil] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const reqId = useRef(0);

  useEffect(() => {
    const id = ++reqId.current;
    const q = text.trim();
    if (q.length < 2) { setHasil([]); setLoading(false); setError(''); return; }
    setLoading(true); setError('');
    const t = setTimeout(async () => {
      try {
        const sr = await ApiService.get(`/get/po-reminder/search-barang?q=${encodeURIComponent(q)}`);
        if (id !== reqId.current) return;
        if (!sr?.status) { setError(sr?.reason || 'Gagal mencari barang'); setHasil([]); return; }
        const ids: number[] = (sr.data || []).map((x: any) => Number(x.id)).filter((x: number) => x > 0);
        if (!ids.length) { setHasil([]); return; }
        // detail (stok, PO pending, terjual 30 hari, harga beli, foto) dari endpoint yang sama dengan daftar Atur PO
        const dj = await ApiService.get(`/get/po-reminder/items?i=${encodeURIComponent(ids.map((x) => `${x}:0`).join(','))}`);
        if (id !== reqId.current) return;
        if (!dj?.status) { setError(dj?.reason || 'Gagal memuat detail barang'); setHasil([]); return; }
        setHasil(dj.data || []);
      } catch (e: any) {
        if (id === reqId.current) setError(String(e?.message || e));
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => () => { reqId.current++; }, []);

  const renderHasil = ({ item: r }: { item: Row }) => {
    const sudah = existing.has(r.id);
    const lain = !!r.supplier && r.supplier !== '-' && r.supplier !== supplierNama;
    return (
      <View style={styles.row}>
        {r.gambar ? <Image source={{ uri: r.gambar }} style={styles.img} /> : <View style={[styles.img, { backgroundColor: '#EEF0F4' }]} />}
        <View style={{ flex: 1 }}>
          <Text style={styles.nama} numberOfLines={2}>{r.nama}</Text>
          <Text style={styles.meta}>{r.sku} · Stok {r.stok} · PO pending {r.po_pending || '-'}</Text>
          <Text style={styles.meta}>Terjual 30 hr {r.terjual_30d}{r.avg_daily ? ` (±${Number(r.avg_daily).toFixed(1)}/hari)` : ''}{r.lead_time ? ` · Lead time ${r.lead_time} hr` : ''}</Text>
          <Text style={styles.meta}>Saran PO {r.qty_po_sekarang} · {r.status} · Beli {rp(r.hargabeli)}</Text>
          <Text style={[styles.meta, lain && { color: '#B45309' }]}>Supplier: {r.supplier || '-'}{lain ? ' (beda supplier)' : ''}</Text>
        </View>
        <TouchableOpacity style={[styles.addBtn, sudah && { backgroundColor: '#E5E7EB' }]} disabled={sudah} onPress={() => onAdd(r)}>
          <Text style={[styles.addBtnText, sudah && { color: '#6B7280' }]}>{sudah ? 'Sudah ada' : 'Tambah'}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={styles.overlay}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} hitSlop={8}><Ionicons name="arrow-back" size={24} color="#374151" /></TouchableOpacity>
        <TextInput style={styles.search} placeholder="Cari nama / SKU barang" placeholderTextColor="#9CA3AF" value={text} onChangeText={setText}
          autoFocus autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" />
      </View>
      {loading && <View style={{ padding: 16 }}><ActivityIndicator color="#4F46E5" /></View>}
      {!!error && <Text style={[styles.meta, { padding: 14, color: '#B91C1C' }]}>{error}</Text>}
      {!loading && !error && text.trim().length >= 2 && !hasil.length && <Text style={[styles.meta, { padding: 14 }]}>Barang tidak ditemukan.</Text>}
      {!loading && text.trim().length < 2 && <Text style={[styles.meta, { padding: 14 }]}>Ketik minimal 2 huruf nama atau SKU.</Text>}
      <FlatList data={loading ? [] : hasil} keyExtractor={(r) => String(r.id)} renderItem={renderHasil} keyboardShouldPersistTaps="handled" />
    </View>
  );
}

function AturPoModal({ link, onClose }: { link: AturPoLink; onClose: () => void }) {
  const insets = useScreenInsets();
  const [rows, setRows] = useState<Row[]>([]);
  const [missing, setMissing] = useState(0);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [withPrice, setWithPrice] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [adding, setAdding] = useState(false);
  const reqId = useRef(0);

  // Menu barang (Kelola Online, Kartu Stok, Pre Order, Laporan). Bila dari menu itu user pindah layar,
  // modal disembunyikan (isian qty tetap ada) dan muncul tombol "Kembali ke Atur PO".
  const navigation = useNavigation<any>();
  const [menuItem, setMenuItem] = useState<TopJualItem | null>(null);
  const [hidden, setHidden] = useState(false);
  const menuUsed = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = navigation.addListener('state', () => {
      if (!menuUsed.current) return;
      menuUsed.current = false;
      // jeda: modal anak (Pre Order) harus selesai tertutup dulu, kalau tidak iOS bisa tersangkut
      timer = setTimeout(() => setHidden(true), 400);
    });
    return () => { unsubscribe(); if (timer) clearTimeout(timer); };
  }, [navigation]);

  const addRow = (r: Row) => {
    if (rows.some((x) => x.id === r.id)) return;
    setRows((prev) => [...prev, { ...r, qty_email: 0, added: true }]);
    setQty((s) => ({ ...s, [r.id]: String(r.qty_po_sekarang > 0 ? r.qty_po_sekarang : 1) }));
    setChecked((c) => ({ ...c, [r.id]: true }));
    setAdding(false);
  };

  useEffect(() => {
    const id = ++reqId.current;
    setHidden(false); setMenuItem(null);
    setLoading(true); setError(''); setRows([]); setMissing(0);
    ApiService.get(`/get/po-reminder/items?i=${encodeURIComponent(link.i)}`)
      .then((j) => {
        if (id !== reqId.current) return;
        if (!j?.status) { setError(j?.reason || 'Gagal memuat barang'); return; }
        const data: Row[] = j.data || [];
        setRows(data);
        setMissing((j.missing || []).length);
        setQty(Object.fromEntries(data.map((r) => [r.id, String(r.qty_email)])));
        setChecked(Object.fromEntries(data.map((r) => [r.id, r.qty_email > 0])));
      })
      .catch((e) => { if (id === reqId.current) setError(String(e?.message || e)); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
    return () => { reqId.current++; };
  }, [link]);

  const q = (r: Row) => Math.max(0, Math.round(Number(qty[r.id]) || 0));
  const picked = rows.filter((r) => checked[r.id] && q(r) > 0);
  const allChecked = rows.length > 0 && rows.every((r) => checked[r.id]);

  /**
   * PDF dibuat server (berfoto, sama dengan PDF email) lalu dibagikan lewat lembar Bagikan (WhatsApp, Simpan ke File, dll.).
   * Dialog cetak react-native-print tidak dipakai: di iOS ia bentrok dengan Modal (crash / layar tersangkut setengah putih).
   */
  const exportPdf = async () => {
    if (!picked.length || printing) return;
    setPrinting(true);
    try {
      const res = await ApiService.post('/post/po-reminder/supplier-pdf', {
        n: link.n, t: link.t, with_price: withPrice, items: picked.map((r) => ({ id: r.id, qty: q(r) })),
      });
      if (!res?.status || !res.base64) { Alert.alert('Gagal', res?.reason || 'Gagal membuat PDF'); return; }
      const fileUri = `${(FileSystem as any).cacheDirectory || ''}${res.filename || 'PO.pdf'}`;
      await FileSystem.writeAsStringAsync(fileUri, res.base64, { encoding: (FileSystem as any).EncodingType?.Base64 || 'base64' });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: `PO ${link.n}`, UTI: 'com.adobe.pdf' });
      } else {
        Alert.alert('Tidak Didukung', 'Fitur berbagi berkas tidak tersedia di perangkat ini.');
      }
    } catch (e: any) {
      Alert.alert('Gagal', 'Gagal membuat PDF: ' + (e?.message || e));
    } finally {
      setPrinting(false);
    }
  };

  const renderItem = ({ item: r }: { item: Row }) => (
    <View style={[styles.row, !checked[r.id] && { opacity: 0.55 }]}>
      <TouchableOpacity hitSlop={8} onPress={() => setChecked((c) => ({ ...c, [r.id]: !c[r.id] }))}>
        <Ionicons name={checked[r.id] ? 'checkbox' : 'square-outline'} size={24} color="#4F46E5" />
      </TouchableOpacity>
      <TouchableOpacity style={styles.itemTap} activeOpacity={0.6}
        onPress={() => { menuUsed.current = true; setMenuItem({ id: r.id, nama: r.nama, sku: r.sku }); }}>
      {r.gambar ? <Image source={{ uri: r.gambar }} style={styles.img} /> : <View style={[styles.img, { backgroundColor: '#EEF0F4' }]} />}
      <View style={{ flex: 1 }}>
        <Text style={styles.nama} numberOfLines={2}>{r.nama}</Text>
        <Text style={styles.meta}>{r.sku} · Stok {r.stok} · PO pending {r.po_pending || '-'} · Terjual 30 hr {r.terjual_30d}</Text>
        {r.added
          ? <Text style={[styles.meta, { color: '#4F46E5' }]}>Ditambahkan manual · Saran PO {r.qty_po_sekarang}{r.supplier && r.supplier !== '-' && r.supplier !== link.n ? ` · Supplier ${r.supplier}` : ''}</Text>
          : <Text style={styles.meta}>Qty PO email {r.qty_email}{r.qty_po_sekarang !== r.qty_email ? ` (sekarang ${r.qty_po_sekarang})` : ''}</Text>}
        {!r.perlu_po && !r.added && <Text style={[styles.meta, { color: '#047857' }]}>Sudah tidak perlu di-PO saat ini ({r.status})</Text>}
      </View>
      </TouchableOpacity>
      <TextInput style={styles.qty} keyboardType="number-pad" value={qty[r.id] ?? ''} selectTextOnFocus
        onChangeText={(v) => setQty((s) => ({ ...s, [r.id]: v.replace(/[^0-9]/g, '') }))} />
    </View>
  );

  return (
    <>
    {hidden && (
      <View style={[styles.backPill, { bottom: insets.bottom + 90 }]}>
        <TouchableOpacity style={styles.rowCenter} onPress={() => setHidden(false)}>
          <Ionicons name="arrow-back" size={18} color="#FFF" />
          <Text style={styles.btnText}>Kembali ke Atur PO</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onClose} hitSlop={10}><Ionicons name="close" size={18} color="#C7D2FE" /></TouchableOpacity>
      </View>
    )}
    <Modal visible={!hidden} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.full, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8}><Ionicons name="close" size={24} color="#374151" /></TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>Atur PO · {link.n}</Text>
            {!!link.t && <Text style={styles.meta}>dari email {link.t}</Text>}
          </View>
        </View>
        {loading ? (
          <View style={{ padding: 40 }}><ActivityIndicator color="#4F46E5" /></View>
        ) : error ? (
          <Text style={[styles.meta, { padding: 16, color: '#B91C1C' }]}>{error}</Text>
        ) : (
          <>
            <View style={styles.toolbar}>
              <TouchableOpacity style={styles.rowCenter} onPress={() => setChecked(Object.fromEntries(rows.map((r) => [r.id, !allChecked])))}>
                <Ionicons name={allChecked ? 'checkbox' : 'square-outline'} size={22} color="#4F46E5" />
                <Text style={styles.toolText}>Pilih semua</Text>
              </TouchableOpacity>
              <View style={styles.rowCenter}>
                <Text style={styles.toolText}>Harga di PDF</Text>
                <Switch value={withPrice} onValueChange={setWithPrice} trackColor={{ true: '#4F46E5' }} />
              </View>
            </View>
            {missing > 0 && <Text style={[styles.meta, { paddingHorizontal: 14, color: '#B45309' }]}>{missing} barang dari email sudah tidak ada (terhapus).</Text>}
            <FlatList data={rows} keyExtractor={(r) => String(r.id)} renderItem={renderItem} keyboardShouldPersistTaps="handled"
              ListFooterComponent={
                <TouchableOpacity style={styles.addRowBtn} onPress={() => setAdding(true)}>
                  <Ionicons name="add-circle-outline" size={20} color="#4F46E5" />
                  <Text style={[styles.toolText, { color: '#4F46E5' }]}>Tambah barang</Text>
                </TouchableOpacity>
              }
              contentContainerStyle={{ paddingBottom: insets.bottom + 90 }} />
          </>
        )}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>
          <Text style={[styles.meta, { flex: 1 }]}>
            {picked.length} barang · Qty {picked.reduce((s, r) => s + q(r), 0)} · {rp(picked.reduce((s, r) => s + q(r) * r.hargabeli, 0))}
          </Text>
          <TouchableOpacity style={[styles.btn, (!picked.length || printing) && { opacity: 0.5 }]} disabled={!picked.length || printing} onPress={exportPdf}>
            <Text style={styles.btnText}>{printing ? 'Membuat…' : 'Export PDF'}</Text>
          </TouchableOpacity>
        </View>
        {adding && (
          <View style={[StyleSheet.absoluteFillObject, { paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: '#F9FAFB' }]}>
            <TambahBarangPanel existing={new Set(rows.map((r) => r.id))} supplierNama={link.n} onAdd={addRow} onClose={() => setAdding(false)} />
          </View>
        )}
        <TopJualItemMenu item={menuItem} onClose={() => setMenuItem(null)} />
      </View>
    </Modal>
    </>
  );
}

/** Dipasang sekali di App: menangkap plexcash://po-reminder (saat aplikasi dibuka maupun sedang berjalan). */
/** Error di modal ini tidak boleh membuat seluruh aplikasi crash (modal dipasang di root App). */
class AturPoErrorBoundary extends React.Component<{ onClose: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: any) { console.error('[AturPo] modal error:', e); }
  componentDidUpdate(_: any, prev: { failed: boolean }) {
    if (this.state.failed && !prev.failed) {
      Alert.alert('Gagal membuka Atur PO', 'Silakan buka menu Pesan Barang secara manual.', [{ text: 'OK', onPress: this.props.onClose }]);
    }
  }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function PoAturLinkHandler() {
  const { isAuthenticated } = useAuth();
  const [link, setLink] = useState<AturPoLink | null>(null);

  useEffect(() => {
    const take = (u: string | null) => { try { const l = parseAturPoUrl(u); if (l) setLink(l); } catch (e) { console.error('[AturPo] tautan tidak valid:', e); } };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => take(url));
    return () => sub.remove();
  }, []);

  if (!link || !isAuthenticated) return null;
  // Handler ini dipasang di dalam NavigationContainer (menu barang butuh navigasi), dan aplikasi tidak punya SafeAreaProvider di root:
  // tanpa provider sendiri, useSafeAreaInsets di modal melempar error dan aplikasi crash saat dibuka dari tautan.
  return (
    <SafeAreaProvider style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <AturPoErrorBoundary key={link.i} onClose={() => setLink(null)}>
        <AturPoModal link={link} onClose={() => setLink(null)} />
      </AturPoErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  title: { fontSize: 16, fontWeight: '700', color: '#111827' },
  meta: { fontSize: 12, color: '#6B7280' },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toolText: { fontSize: 13, color: '#374151', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  itemTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  backPill: { position: 'absolute', right: 14, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#4F46E5', borderRadius: 24, paddingVertical: 11, paddingHorizontal: 16, elevation: 6 },
  img: { width: 48, height: 48, borderRadius: 6, borderWidth: 1, borderColor: '#DFE3EA' },
  nama: { fontSize: 13.5, fontWeight: '600', color: '#111827' },
  qty: { width: 64, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 8, textAlign: 'right', fontSize: 15, fontWeight: '700', backgroundColor: '#FFF', color: '#111827' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 10, backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  btn: { backgroundColor: '#4F46E5', borderRadius: 10, paddingVertical: 11, paddingHorizontal: 18 },
  btnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  overlay: { flex: 1, backgroundColor: '#F9FAFB' },
  search: { flex: 1, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, fontSize: 14, color: '#111827', backgroundColor: '#FFF' },
  addBtn: { backgroundColor: '#4F46E5', borderRadius: 8, paddingVertical: 7, paddingHorizontal: 12 },
  addBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12.5 },
  addRowBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, margin: 14, paddingVertical: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#A5B4FC', borderRadius: 10, backgroundColor: '#FFF' },
});
