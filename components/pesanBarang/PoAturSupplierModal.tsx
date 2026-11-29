import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, FlatList, TouchableOpacity, TextInput, Switch, ActivityIndicator, Alert, Image, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import RNPrint from 'react-native-print';
import ApiService from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import { SafeAreaProvider } from 'react-native-safe-area-context';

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
const escHtml = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * HTML untuk PDF. SENGAJA tanpa foto: di iOS, UIMarkupTextPrintFormatter (react-native-print) bisa crash bila HTML memuat
 * gambar dari internet.
 */
function buildPdfHtml(link: AturPoLink, rows: { sku: string; nama: string; qty: number; hargabeli: number }[], withPrice: boolean) {
  const totalQty = rows.reduce((s, r) => s + r.qty, 0);
  const totalNilai = rows.reduce((s, r) => s + r.qty * r.hargabeli, 0);
  const body = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${escHtml(r.sku)}</td><td>${escHtml(r.nama)}</td><td class="n">${r.qty}</td>${withPrice ? `<td class="n">${rp(r.hargabeli)}</td><td class="n">${rp(r.qty * r.hargabeli)}</td>` : ''}</tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Arial,sans-serif;font-size:11px;color:#1b2330;padding:16px}h1{font-size:16px;margin:0 0 4px}.m{color:#5d6878;margin-bottom:12px}
table{width:100%;border-collapse:collapse}th{background:#1d5aa8;color:#fff;text-align:left;padding:6px}td{border-bottom:1px solid #dfe3ea;padding:5px 6px;vertical-align:middle}
.n{text-align:right}tfoot td{font-weight:bold;background:#e8eef7}
</style></head><body><h1>Daftar Pesanan Barang - ${escHtml(link.n)}</h1>
<div class="m">Dibuat ${escHtml(new Date().toLocaleString('id-ID'))}${link.t ? ` · dari email Reminder PO ${escHtml(link.t)}` : ''}</div>
<table><thead><tr><th>No</th><th>SKU</th><th>Nama Barang</th><th class="n">Qty</th>${withPrice ? '<th class="n">Harga Beli</th><th class="n">Subtotal</th>' : ''}</tr></thead>
<tbody>${body}</tbody><tfoot><tr><td></td><td></td><td>Total ${rows.length} barang</td><td class="n">${totalQty}</td>${withPrice ? `<td></td><td class="n">${rp(totalNilai)}</td>` : ''}</tr></tfoot></table></body></html>`;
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
  // Modal disembunyikan sementara saat dialog cetak iOS tampil (dua layar modal sekaligus bisa bentrok); state tetap utuh.
  const [hidden, setHidden] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const id = ++reqId.current;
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

  const exportPdf = async () => {
    if (!picked.length) return;
    setPrinting(true);
    const html = buildPdfHtml(link, picked.map((r) => ({ sku: r.sku, nama: r.nama, qty: q(r), hargabeli: r.hargabeli })), withPrice);
    setHidden(true);
    try {
      await new Promise((r) => setTimeout(r, 450)); // tunggu animasi tutup Modal selesai
      await RNPrint.print({ html, jobName: `PO ${link.n}` });
    } catch (e: any) {
      Alert.alert('Gagal', 'Gagal membuat PDF: ' + (e?.message || e));
    } finally {
      setHidden(false);
      setPrinting(false);
    }
  };

  const renderItem = ({ item: r }: { item: Row }) => (
    <View style={[styles.row, !checked[r.id] && { opacity: 0.55 }]}>
      <TouchableOpacity hitSlop={8} onPress={() => setChecked((c) => ({ ...c, [r.id]: !c[r.id] }))}>
        <Ionicons name={checked[r.id] ? 'checkbox' : 'square-outline'} size={24} color="#4F46E5" />
      </TouchableOpacity>
      {r.gambar ? <Image source={{ uri: r.gambar }} style={styles.img} /> : <View style={[styles.img, { backgroundColor: '#EEF0F4' }]} />}
      <View style={{ flex: 1 }}>
        <Text style={styles.nama} numberOfLines={2}>{r.nama}</Text>
        <Text style={styles.meta}>{r.sku} · Stok {r.stok} · PO pending {r.po_pending || '-'} · Terjual 30 hr {r.terjual_30d}</Text>
        <Text style={styles.meta}>Qty PO email {r.qty_email}{r.qty_po_sekarang !== r.qty_email ? ` (sekarang ${r.qty_po_sekarang})` : ''}</Text>
        {!r.perlu_po && <Text style={[styles.meta, { color: '#047857' }]}>Sudah tidak perlu di-PO saat ini ({r.status})</Text>}
      </View>
      <TextInput style={styles.qty} keyboardType="number-pad" value={qty[r.id] ?? ''} selectTextOnFocus
        onChangeText={(v) => setQty((s) => ({ ...s, [r.id]: v.replace(/[^0-9]/g, '') }))} />
    </View>
  );

  return (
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
      </View>
    </Modal>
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
  // Handler ini dipasang di luar NavigationContainer, dan aplikasi tidak punya SafeAreaProvider di root:
  // tanpa provider sendiri, useSafeAreaInsets di modal melempar error dan aplikasi crash saat dibuka dari tautan.
  return (
    <SafeAreaProvider>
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
  img: { width: 48, height: 48, borderRadius: 6, borderWidth: 1, borderColor: '#DFE3EA' },
  nama: { fontSize: 13.5, fontWeight: '600', color: '#111827' },
  qty: { width: 64, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 8, textAlign: 'right', fontSize: 15, fontWeight: '700', backgroundColor: '#FFF', color: '#111827' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 10, backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  btn: { backgroundColor: '#4F46E5', borderRadius: 10, paddingVertical: 11, paddingHorizontal: 18 },
  btnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
});
