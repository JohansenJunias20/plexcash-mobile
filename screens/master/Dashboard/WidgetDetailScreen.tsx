import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ActivityIndicator, TextInput, Share, Modal, Linking, Alert, Image } from 'react-native';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import moment from 'moment';
import PesananV2OrderCard from '../../../components/PesananV2OrderCard';
import TopJualItemMenu, { TopJualItem } from '../../../components/TopJualItemMenu';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { fetchKilatCardsByIds, fetchOrdersByIds, fetchWidgetDetail } from '../../../services/dashboardWidgets';
import ApiService, { API_BASE_URL } from '../../../services/api';

const rupiah = (n: any) => `${Number(n || 0) < 0 ? '-' : ''}Rp ${Math.abs(Math.round(Number(n || 0))).toLocaleString('id-ID')}`;
const fmt = (s: any) => (s ? moment(String(s).replace(' ', 'T')).format('DD MMM HH:mm') : '-');

// Sama dengan layar Pesanan V2: samakan flag cetak/scan dari berbagai format respons
function normalizeOrderFlags(rd: any) {
  const isScanned = (!!rd.scanned && rd.scanned !== '0' && String(rd.scanned).toLowerCase() !== 'false') || !!rd.scan_timestamp;
  const isPrinted = (!!rd.print && rd.print !== '0' && String(rd.print).toLowerCase() !== 'false') || !!rd.print_timestamp;
  const isPacked = (!!rd.packed && rd.packed !== '0' && String(rd.packed).toLowerCase() !== 'false') || !!rd.pack_timestamp;
  return { ...rd, print: isPrinted, scanned: isScanned, packed: isPacked };
}

function buildVariasiMap(items?: any[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const it of items || []) {
    const v = [it?.nama_variasi, it?.nama_variasi2].filter(Boolean).join(' / ');
    if (!v) continue;
    if (it.sku) map[`sku:${it.sku}`] = v;
    if (it.id_online) map[`id:${it.id_online}`] = v;
  }
  return map;
}

const PEMBATAL_WARNA: Record<string, string> = { pembeli: '#0284C7', seller: '#7C3AED', sistem: '#64748B', tidak_diketahui: '#94A3B8' };
const PEMBATAL_OPSI = [
  { v: 'semua', l: 'Semua' }, { v: 'pembeli', l: 'Pembeli' }, { v: 'seller', l: 'Seller' }, { v: 'sistem', l: 'Sistem' }, { v: 'tidak_diketahui', l: 'Tak diketahui' },
];

/** Ringkasan khusus widget (laba, jumlah cetak, waktu scan, dll) yang ditampilkan di atas kartu pesanan. */
function ExtraStrip({ widgetId, row }: { widgetId: string; row: any }) {
  let color = '#6B7280';
  let text = '';
  if (widgetId === 'laba_tipis') {
    color = row.laba < 0 ? '#DC2626' : '#D97706';
    text = `Laba ${rupiah(row.laba)}${row.estimasi ? ' (est.)' : ''} · Dana ${rupiah(row.bayar)} · HPP ${rupiah(row.hpp)}${row.hpp_lengkap ? '' : ' *'}`;
  } else if (widgetId === 'batal_sudah_cetak' || widgetId === 'cetak_berulang' || widgetId === 'resi_dicetak_hari_ini') {
    color = widgetId === 'batal_sudah_cetak' ? '#DC2626' : widgetId === 'cetak_berulang' ? '#0D9488' : '#4F46E5';
    text = `Dicetak ${row.print_count}x · terakhir ${fmt(row.last_print)}`;
  } else if (widgetId === 'print_belum_scanout') {
    color = '#DB2777';
    text = `Dicetak ${row.print_count}x · terakhir ${fmt(row.last_print)} · belum discanout${row.status && row.status !== 'DIPROSES' ? ` · status ${row.status}` : ''}${row.kilat ? ' · Kilat' : ''}`;
  } else if (widgetId === 'pembatalan') {
    color = '#B91C1C';
    text = `Menunggu keputusan pembatalan${row.printed ? ` · sudah dicetak (${row.print_count}x)` : ''}${row.kilat ? ' · Kilat' : ''}`;
  } else if (widgetId === 'dibatalkan_harian') {
    color = PEMBATAL_WARNA[row.pembatal] || '#BE123C';
    const waktu = row.tanggal_batal_perkiraan ? `order ${fmt(row.tanggal_order)} (waktu batal tidak diberikan marketplace)` : fmt(row.tanggal_batal);
    text = `Dibatalkan oleh ${row.pembatal_label} · ${waktu}${row.cancel_reason ? ` · ${row.cancel_reason}` : ''}${row.printed ? ` · sudah dicetak (${row.print_count}x)` : ''}`;
  } else if (widgetId === 'scanout_tidak_dikirim') {
    color = '#EA580C';
    text = `Scanout ${fmt(row.scan_time)} · status masih ${row.status}`;
  } else if (widgetId === 'belum_dikemas') {
    color = '#A16207';
    text = `Harus dikemas ${moment(row.due_date).format('DD MMM')} · ${row.printed ? `sudah dicetak (${row.print_count}x)` : 'belum dicetak'}${row.kilat ? ' · Kilat' : ''}`;
  }
  if (!text) return null;
  return (
    <View style={[styles.strip, { backgroundColor: color + '14', borderColor: color + '55' }]}>
      <Text style={[styles.stripText, { color }]}>{text}</Text>
      {row.estimasi ? <Text style={styles.stripNote}>Estimasi potongan marketplace {row.fee_pct}% (dana belum cair)</Text> : null}
    </View>
  );
}

function ReturCard({ row, onPress }: { row: any; onPress?: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress} style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={styles.returId}>{row.id_online}</Text>
        {row.platform ? <Text style={styles.returPlat}>{row.platform}</Text> : null}
      </View>
      {/* Grup status (widget Retur Online Pending); respons widget retur lain tidak punya field ini */}
      {row.grup ? <Text style={[styles.returLine, { fontWeight: '700', color: '#0F766E' }]}>{row.grup}</Text> : null}
      <Text style={styles.returLine}>{row.shop_name || '-'}</Text>
      <Text style={styles.returLine}>No. Retur: {row.id_retur || '-'}</Text>
      <Text style={styles.returLine}>{row.solution}</Text>
      <Text style={styles.returLine}>Status marketplace: {row.status || '-'}</Text>
      {/* Widget Retur Sampai tapi Belum Scan In: tanggal sampai, lama belum di-scan in (respons widget retur lain tidak punya field ini) */}
      {row.tanggal_sampai ? <Text style={styles.returLine}>Sampai di seller: {fmt(row.tanggal_sampai)}</Text> : <Text style={styles.returLine}>Update retur: {fmt(row.update_time)}</Text>}
      {row.umur_hari !== undefined && row.umur_hari !== null ? (
        <Text style={[styles.returLine, { fontWeight: '700', color: Number(row.umur_hari) > 3 ? '#DC2626' : '#B45309' }]}>
          Belum di-scan in: {Number(row.umur_hari) === 0 ? 'hari ini' : `${row.umur_hari} hari`}
        </Text>
      ) : null}
      {row.alasan ? <Text style={styles.returLine}>Alasan retur: {row.alasan}</Text> : null}
      {row.keterangan ? <Text style={[styles.returLine, { fontStyle: 'italic' }]}>Keterangan: {row.keterangan}</Text> : null}
      {row.no_resi ? <Text style={styles.returLine}>Resi: {row.no_resi}{row.nama_kurir ? ` (${row.nama_kurir})` : ''}</Text> : null}
      <Text style={styles.linkHint}>Ketuk untuk buka di Retur Online ›</Text>
    </TouchableOpacity>
  );
}

function TopJualCard({ row, gambar, onPress }: { row: any; gambar?: string; onPress?: () => void }) {
  const hari: { tanggal: string; qty: number }[] = Array.isArray(row.hari) ? row.hari : [];
  // Rincian per toko (dari server; respons lama tanpa field ini tidak menampilkannya)
  const toko: { nama: string; platform: string; qty: number }[] = Array.isArray(row.toko) ? row.toko : [];
  return (
    <TouchableOpacity style={styles.returCard} activeOpacity={onPress ? 0.7 : 1} onPress={onPress} disabled={!onPress}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {gambar ? (
          <Image source={{ uri: gambar }} style={styles.packImg} resizeMode="cover" />
        ) : (
          <View style={[styles.packImg, styles.packImgKosong]}>
            <Ionicons name="image-outline" size={22} color="#9CA3AF" />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={styles.returHead}>
            <Text style={[styles.returId, { flex: 1 }]} numberOfLines={2}>#{row.peringkat} {row.nama}</Text>
            <Text style={[styles.marginBadge, { color: '#C2410C', backgroundColor: '#C2410C18' }]}>{Number(row.qty).toLocaleString('id-ID')} pcs</Text>
          </View>
          <Text style={styles.returLine}>SKU {row.sku || '-'} · {Number(row.pesanan).toLocaleString('id-ID')} pesanan · Stok {row.stok === null || row.stok === undefined ? '-' : Number(row.stok).toLocaleString('id-ID')}</Text>
        </View>
      </View>
      {toko.length > 0 ? (
        <View style={{ marginTop: 6 }}>
          {toko.map((t, i) => (
            <Text key={i} style={styles.returLine}>{t.nama}{t.platform ? ` (${t.platform})` : ''}: <Text style={{ fontWeight: '700' }}>{Number(t.qty).toLocaleString('id-ID')} pcs</Text></Text>
          ))}
        </View>
      ) : null}
      {hari.length > 0 ? <Text style={styles.returLine}>{hari.map((h) => `${moment(h.tanggal).format('DD/MM')}: ${Number(h.qty).toLocaleString('id-ID')}`).join('  ·  ')}</Text> : null}
      {row.terikat === false ? <Text style={[styles.returLine, { color: '#92400E', fontWeight: '700' }]}>Belum terikat ke master barang (dihitung per SKU marketplace)</Text> : null}
      {onPress ? <Text style={styles.linkHint}>Ketuk untuk pilihan barang ›</Text> : null}
    </TouchableOpacity>
  );
}

function WinningCard({ row }: { row: any }) {
  const menipis = row.sisa_hari !== null && row.sisa_hari < 14;
  return (
    <View style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={2}>#{row.peringkat} {row.nama}</Text>
        <Text style={[styles.marginBadge, { color: '#16A34A', backgroundColor: '#16A34A18' }]}>{Number(row.kecepatan).toLocaleString('id-ID')}/hari</Text>
      </View>
      <Text style={styles.returLine}>{row.bucket === 'bulan' ? 'Per bulan' : 'Sepanjang waktu'} · SKU {row.sku || '-'}</Text>
      <Text style={styles.returLine}>Terjual {Number(row.terjual).toLocaleString('id-ID')} dalam {row.hari_tersedia} hari stok tersedia (dari {row.hari_periode} hari)</Text>
      <Text style={[styles.returLine, menipis && { color: '#DC2626', fontWeight: '700' }]}>
        Stok {Number(row.stok_sekarang).toLocaleString('id-ID')} · {row.sisa_hari === null ? '-' : row.sisa_hari === 0 ? 'Habis' : `perkiraan habis ${row.sisa_hari} hari${menipis ? ' · segera order' : ''}`}
      </Text>
    </View>
  );
}

function KaryawanCard({ row }: { row: any }) {
  const color = row.menit_telat > 0 ? '#DC2626' : '#D97706';
  return (
    <View style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>{row.nama}</Text>
        <Text style={[styles.marginBadge, { color, backgroundColor: color + '18' }]}>{row.jenis}</Text>
      </View>
      <Text style={styles.returLine}>{row.hari}, {moment(row.tanggal).format('DD MMM YYYY')}</Text>
      <Text style={styles.returLine}>Jadwal {row.jadwal_masuk} - {row.jadwal_keluar || '-'} · Aktual {row.jam_masuk || '-'} - {row.jam_keluar || '-'}</Text>
      {row.menit_telat > 0 ? <Text style={[styles.returLine, { color: '#DC2626', fontWeight: '700' }]}>Telat {row.menit_telat} menit</Text> : null}
      {row.menit_pulang_awal > 0 ? <Text style={[styles.returLine, { color: '#D97706', fontWeight: '700' }]}>Pulang awal {row.menit_pulang_awal} menit</Text> : null}
    </View>
  );
}

function ChatCard({ row, onPress }: { row: any; onPress?: () => void }) {
  const jam = row.menunggu_jam;
  const color = (jam || 0) >= 24 ? '#DC2626' : '#D97706';
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress} style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>{row.buyer_name}</Text>
        <Text style={[styles.marginBadge, { color, backgroundColor: color + '18' }]}>
          {jam == null ? '-' : jam >= 24 ? `${Math.floor(jam / 24)} hari` : `${jam} jam`}
        </Text>
      </View>
      <Text style={styles.returLine}>{row.shop_name || '-'} · {row.platform}</Text>
      <Text style={[styles.returLine, { color: '#111827' }]} numberOfLines={3}>{row.chat || '-'}</Text>
      <Text style={styles.returLine}>Belum dibaca: {row.unread_count} · {fmt(row.waktu)}</Text>
      <Text style={styles.linkHint}>Ketuk untuk buka chat ›</Text>
    </TouchableOpacity>
  );
}

/** Kartu per DP widget DP Beli Belum Lunas: supplier, nominal, keterangan, dan lampiran (ketuk untuk membuka). */
function DpCard({ row, onPress }: { row: any; onPress: () => void }) {
  const lampiran: { nama: string; link: string }[] = Array.isArray(row.lampiran) ? row.lampiran : [];
  const bukaLampiran = async (link: string) => {
    if (!link) return;
    // lampiran yang disimpan di server sendiri berupa jalur relatif (/attachments/...)
    const url = /^https?:\/\//i.test(link) ? link : `${API_BASE_URL}${link.startsWith('/') ? '' : '/'}${link}`;
    try { await Linking.openURL(url); } catch { Alert.alert('Gagal', 'Lampiran tidak bisa dibuka.'); }
  };
  return (
    <TouchableOpacity style={styles.returCard} activeOpacity={0.7} onPress={onPress}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>{row.nama}</Text>
        {row.source_type === 'valas_dp_pembelian' ? <Text style={styles.returPlat}>Valas</Text> : null}
        <Text style={[styles.marginBadge, { color: '#B45309', backgroundColor: '#B4530918' }]}>{rupiah(row.sisa)}</Text>
      </View>
      <Text style={styles.returLine}>{moment(row.tanggal, 'YYYY-MM-DD').format('DD MMM YYYY')} · {Number(row.umur_hari).toLocaleString('id-ID')} hari</Text>
      <Text style={styles.returLine}>
        Nominal DP {rupiah(row.nominal)}{Number(row.terpakai) > 0 ? ` · terpakai ${rupiah(row.terpakai)}` : ''}
        {row.source_type === 'valas_dp_pembelian' && Number(row.jumlah_valas) > 0 ? ` · ${Number(row.jumlah_valas).toLocaleString('id-ID')} valas` : ''}
      </Text>
      <Text style={[styles.returLine, { color: '#111827' }]}>{row.keterangan ? row.keterangan : 'Tanpa keterangan'}</Text>
      {lampiran.length > 0 ? lampiran.map((l, i) => (
        <TouchableOpacity key={i} onPress={() => bukaLampiran(l.link)} disabled={!l.link} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <Ionicons name="attach-outline" size={15} color="#2563EB" />
          <Text style={{ fontSize: 12, color: l.link ? '#2563EB' : '#6B7280', flex: 1 }} numberOfLines={1}>{l.nama}</Text>
        </TouchableOpacity>
      )) : <Text style={styles.returLine}>Tanpa lampiran</Text>}
      <Text style={styles.linkHint}>{row.source_type === 'valas_dp_pembelian' ? 'Ketuk untuk buka Pembayaran DP di Konversi Valas ›' : 'Ketuk untuk buka di DP Beli ›'}</Text>
    </TouchableOpacity>
  );
}

/** Kartu per Pre Order widget Pre Order Pending Lama: no. PO, supplier, umur, item, nilai, perkiraan sampai; ketuk membuka PO di menu Pre Order. */
function PoCard({ row, onPress }: { row: any; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.returCard} activeOpacity={0.7} onPress={onPress}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>PO #{row.id} · {row.nama}</Text>
        <Text style={[styles.marginBadge, { color: '#7C3AED', backgroundColor: '#7C3AED18' }]}>{rupiah(row.total)}</Text>
      </View>
      <Text style={styles.returLine}>{moment(row.tanggal, 'YYYY-MM-DD').format('DD MMM YYYY')} · {Number(row.umur_hari).toLocaleString('id-ID')} hari</Text>
      <Text style={styles.returLine}>
        {Number(row.jumlah_item || 0).toLocaleString('id-ID')} item · {Number(row.total_qty || 0).toLocaleString('id-ID')} pcs
        {row.tanggal_sampai ? ` · perkiraan sampai ${moment(row.tanggal_sampai, 'YYYY-MM-DD').format('DD MMM YYYY')}` : ''}
      </Text>
      {row.lewat_perkiraan ? <Text style={[styles.returLine, { color: '#DC2626', fontWeight: '700' }]}>Sudah lewat perkiraan sampai</Text> : null}
      <Text style={[styles.returLine, { color: '#111827' }]}>{row.keterangan ? row.keterangan : 'Tanpa catatan'}</Text>
      <Text style={styles.linkHint}>Ketuk untuk buka di Pre Order ›</Text>
    </TouchableOpacity>
  );
}

// Status booking Kilat menurut Shopee (booking_status)
const KILAT_STATUS: Record<string, string> = { READY_TO_SHIP: 'Menunggu match', PROCESSED: 'Diproses', SHIPPED: 'Dikirim' };

/** Kartu booking widget Kilat Belum Match (barang menunggu di gudang Shopee). */
function KilatCard({ row }: { row: any }) {
  const items: { sku: string; nama: string; qty: number }[] = Array.isArray(row.items) ? row.items : [];
  return (
    <View style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>{row.booking_sn}</Text>
        <Text style={[styles.marginBadge, { color: '#0E7490', backgroundColor: '#0E749018' }]}>{Number(row.umur_hari).toLocaleString('id-ID')} hari</Text>
      </View>
      <Text style={styles.returLine}>{row.shop_name || '-'} · booking {moment(String(row.tanggal).replace(' ', 'T')).format('DD MMM YYYY HH:mm')}</Text>
      {items.length > 0
        ? items.map((it, i) => <Text key={i} style={styles.returLine}>{it.nama} ({it.sku}) × {Number(it.qty || 1).toLocaleString('id-ID')}</Text>)
        : <Text style={styles.returLine}>Barang tidak tercatat</Text>}
      <Text style={styles.returLine}>Nilai {rupiah(row.total)}</Text>
      <Text style={[styles.returLine, { fontWeight: '700', color: row.dicek ? '#0E7490' : '#B45309' }]}>
        {row.dicek ? `Status Shopee: ${KILAT_STATUS[row.status_shopee] || row.status_shopee}` : 'Status Shopee belum bisa dicek'}
      </Text>
    </View>
  );
}

const IKLAN_WARNA: Record<string, string> = { habis: '#B91C1C', mentok: '#DC2626', hampir: '#D97706', aman: '#16A34A', tanpa_batas: '#64748B', gagal: '#94A3B8' };

/** Kartu per toko widget Iklan Hari Ini: biaya iklan, saldo, isi saldo hari ini vs batas harian. */
function IklanCard({ row }: { row: any }) {
  const warna = IKLAN_WARNA[row.status] || '#64748B';
  const saldoRendah = row.saldo != null && Number(row.saldo) < 10000;
  return (
    <View style={[styles.returCard, (row.status === 'habis' || row.status === 'mentok') && { borderColor: warna }]}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>{row.shop_name}</Text>
        <Text style={[styles.marginBadge, { color: warna, backgroundColor: warna + '18' }]}>{row.status_label}</Text>
      </View>
      <Text style={[styles.returLine, { fontWeight: '800' }]}>Biaya iklan hari ini {rupiah(row.biaya)}</Text>
      <Text style={styles.returLine}>Omzet iklan {rupiah(row.gmv)} · ROAS {row.roas == null ? '-' : Number(row.roas).toLocaleString('id-ID')}</Text>
      <Text style={[styles.returLine, saldoRendah && { color: '#DC2626', fontWeight: '800' }]}>Saldo iklan {row.saldo == null ? '-' : rupiah(row.saldo)}</Text>
      <Text style={styles.returLine}>
        Isi saldo hari ini {rupiah(row.isi_nominal)} ({Number(row.isi_kali).toLocaleString('id-ID')}x) · batas harian {row.batas > 0 ? rupiah(row.batas) : 'belum diatur'}
        {row.persen == null ? '' : ` · terpakai ${Number(row.persen).toLocaleString('id-ID')}%`}
      </Text>
      {row.catatan ? <Text style={[styles.returLine, { color: '#6B7280' }]}>{row.catatan}</Text> : null}
    </View>
  );
}

/** Kartu per toko widget Saldo Belum Ditarik. */
function SaldoCard({ row }: { row: any }) {
  const note = row.catatan || (row.tanpa_penjualan > 0 ? `${row.tanpa_penjualan} transaksi (${rupiah(row.nominal_tanpa_penjualan)}) belum punya penjualan, tidak ikut angka` : '');
  return (
    <View style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={1}>{row.shop_name}</Text>
        <Text style={styles.returPlat}>{row.platform}</Text>
        <Text style={[styles.marginBadge, { color: row.gagal ? '#9CA3AF' : '#0F766E', backgroundColor: row.gagal ? '#F3F4F6' : '#0F766E18' }]}>
          {row.gagal ? '-' : rupiah(row.nominal)}
        </Text>
      </View>
      <Text style={styles.returLine}>Transaksi: {Number(row.jumlah_transaksi).toLocaleString('id-ID')} · {rupiah(row.nominal_transaksi)}</Text>
      <Text style={styles.returLine}>Biaya lainnya: {Number(row.jumlah_biaya).toLocaleString('id-ID')} · {rupiah(row.nominal_biaya)}</Text>
      {note ? <Text style={[styles.returLine, { color: row.gagal ? '#DC2626' : '#6B7280' }]}>{note}</Text> : null}
    </View>
  );
}

const hitungMargin = (hpp: number, harga: number) => (harga > 0 ? Math.round(((harga - hpp) / harga) * 1000) / 10 : 0);

/** Kartu barang widget Margin Barang: ketuk harga jual untuk mengubahnya langsung di sini. */
function BarangCard({ row, batas, syncPrice, onSaved }: { row: any; batas: number; syncPrice: boolean | null; onSaved: (id: number, harga: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const locked = row.harga_ke === 2 && syncPrice === false;
  const canEdit = row.id != null && !locked;
  const preview = Math.round(Number(value.replace(/[^\d]/g, ''))) || 0;
  const margin = editing && preview > 0 ? hitungMargin(Number(row.hpp), preview) : row.margin;
  const color = margin < 0 ? '#DC2626' : margin >= batas ? '#16A34A' : '#D97706';
  const labelHarga = row.harga_ke === 2 ? 'Online' : 'Offline';

  const save = async () => {
    if (preview <= 0) { setMsg({ ok: false, text: 'Harga jual harus lebih dari 0' }); return; }
    if (preview === Number(row.harga)) { setEditing(false); return; }
    const field = row.harga_ke === 2 ? 'hargajual2' : 'hargajual';
    setSaving(true);
    setMsg(null);
    try {
      const res = await ApiService.patch('/masterbarang', { id: { key: 'id', value: row.id }, data: [{ [field]: preview }] });
      if (!res?.status) { setMsg({ ok: false, text: typeof res?.reason === 'string' ? res.reason : 'Gagal menyimpan harga' }); return; }
      onSaved(row.id, preview);
      setEditing(false);
      let ok = true;
      let text = `Tersimpan: ${rupiah(preview)}`;
      if (field === 'hargajual2') {
        // Harga Jual Online ikut dikirim ke marketplace, sama seperti edit di Master Barang
        try {
          const sync = await ApiService.post('/ecommerce/sync/price', [{ id_barang: row.id }]);
          if (!sync?.status) ok = false;
        } catch {
          ok = false;
        }
        if (!ok) text += ' (sinkron ke marketplace gagal, coba lagi nanti)';
      }
      setMsg({ ok, text });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Gagal menyimpan harga' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.returCard}>
      <View style={styles.returHead}>
        <Text style={[styles.returId, { flex: 1 }]} numberOfLines={2}>{row.nama}</Text>
        <Text style={[styles.marginBadge, { color, backgroundColor: color + '18' }]}>{margin}%</Text>
      </View>
      <Text style={styles.returLine}>SKU: {row.sku || '-'}{row.satuan ? ` (${row.satuan})` : ''} · Stok {Number(row.stok ?? 0).toLocaleString('id-ID')}</Text>
      <Text style={styles.returLine}>HPP {rupiah(row.hpp)}</Text>
      {editing ? (
        <View style={styles.editRow}>
          <Text style={styles.returLine}>Harga Jual {labelHarga} Rp</Text>
          <TextInput
            style={styles.editInput}
            value={value}
            onChangeText={setValue}
            keyboardType="number-pad"
            autoFocus
            editable={!saving}
            onSubmitEditing={save}
          />
          {saving ? (
            <ActivityIndicator color="#D97706" />
          ) : (
            <>
              <TouchableOpacity onPress={save} style={styles.editBtn}><Ionicons name="checkmark" size={20} color="#16A34A" /></TouchableOpacity>
              <TouchableOpacity onPress={() => { setEditing(false); setMsg(null); }} style={styles.editBtn}><Ionicons name="close" size={20} color="#6B7280" /></TouchableOpacity>
            </>
          )}
        </View>
      ) : (
        <TouchableOpacity
          activeOpacity={canEdit || locked ? 0.6 : 1}
          onPress={() => {
            if (locked) { setMsg({ ok: false, text: 'Harga Jual Online dikunci karena Sync Price mati (aktifkan di Pengaturan)' }); return; }
            if (!canEdit) return;
            setValue(String(Math.round(Number(row.harga))));
            setMsg(null);
            setEditing(true);
          }}
          style={styles.priceRow}
        >
          <Text style={[styles.returLine, { marginTop: 0 }]}>Harga Jual {labelHarga} </Text>
          <Text style={[styles.priceText, locked && { color: '#9CA3AF' }]}>{rupiah(row.harga)}</Text>
          <Ionicons name={locked ? 'lock-closed-outline' : 'create-outline'} size={14} color={locked ? '#9CA3AF' : '#B45309'} style={{ marginLeft: 4 }} />
          {canEdit ? <Text style={styles.linkHint}>  Ketuk untuk ubah</Text> : null}
        </TouchableOpacity>
      )}
      {msg ? <Text style={[styles.returLine, { color: msg.ok ? '#16A34A' : '#DC2626', fontWeight: '700' }]}>{msg.text}</Text> : null}
    </View>
  );
}

export default function WidgetDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { widgetId, title, kind, bucket, bucketLabel, config, pembatal: pembatalAwal } = route.params || {};
  const { begin, isCurrent, invalidate } = useRequestGuard();

  const [rows, setRows] = useState<any[]>([]);
  const [orders, setOrders] = useState<Record<string, any>>({});
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncPrice, setSyncPrice] = useState<boolean | null>(null);
  const batasMargin = Number(config?.batas ?? 20);
  // Resi Dicetak: hari yang dilihat (0 = hari ini, 1 = kemarin, 2 = 2 hari lalu)
  const isCetak = widgetId === 'resi_dicetak_hari_ini';
  // Pesanan bisa dipilih + Packing List: Resi Dicetak dan Pesanan Belum Dicetak (sama dengan web)
  const bisaPilih = isCetak || widgetId === 'pesanan_belum_dicetak';
  const [hari, setHari] = useState(0);
  const [tanggal, setTanggal] = useState<string | null>(null);
  // Dibatalkan Hari Ini & Kemarin: filter dibatalkan oleh (client-side; daftar sudah dimuat utuh dari server)
  const isBatal = widgetId === 'dibatalkan_harian';
  const [pembatal, setPembatal] = useState<string>(pembatalAwal || 'semua');
  const jumlahPembatal = useMemo(() => {
    const c: Record<string, number> = { semua: rows.length };
    for (const r of rows) c[r.pembatal] = (c[r.pembatal] || 0) + 1;
    return c;
  }, [rows]);
  // Resi Dicetak: filter jenis pesanan (client-side; r.kilat dan r.standard_booking dari server).
  // Standard by Booking = pesanan asli yang dicocokkan ke booking Kilat, dihitung di hari pesanan cocok (bukan hari booking dibuat).
  type JenisCetak = 'standard' | 'standard_booking' | 'kilat';
  const jenisCetakOf = (r: any): JenisCetak => (r.standard_booking ? 'standard_booking' : r.kilat ? 'kilat' : 'standard');
  const [jenis, setJenis] = useState<'semua' | JenisCetak>('semua');
  const jumlahJenis = useMemo(() => {
    const c = { semua: 0, standard: 0, standard_booking: 0, kilat: 0 };
    // hanya_cocok = cocok ke booking hari itu tapi resi dicetak di hari lain: tidak ikut "Semua", hanya di Standard by Booking
    for (const r of rows) { c[jenisCetakOf(r)]++; if (!r.hanya_cocok) c.semua++; }
    return c;
  }, [rows]);
  // Top Penjualan Barang: menu pilihan barang saat kartu diketuk (hanya barang yang terikat ke master)
  const [topMenuItem, setTopMenuItem] = useState<TopJualItem | null>(null);
  // Top Penjualan Barang: urutan daftar (bawaan jumlah terjual terbanyak, sama dengan urutan dari server)
  const [topSort, setTopSort] = useState<'qty_desc' | 'qty_asc' | 'nama' | 'stok'>('qty_desc');
  // Pesanan Belum Dicetak: urutan menurut tanggal order (bawaan terbaru; server mengirim terlama dulu, diurutkan ulang di sini)
  const isBelumCetak = widgetId === 'pesanan_belum_dicetak';
  const [urutBelumCetak, setUrutBelumCetak] = useState<'terbaru' | 'terlama'>('terbaru');
  const rowsTampil = useMemo(() => {
    if (isBelumCetak) {
      const arah = urutBelumCetak === 'terbaru' ? -1 : 1;
      return [...rows].sort((a, b) => arah * String(a.tanggal_order || '').localeCompare(String(b.tanggal_order || '')) || String(a.id_online || '').localeCompare(String(b.id_online || '')));
    }
    if (isBatal && pembatal !== 'semua') return rows.filter((r) => r.pembatal === pembatal);
    if (isCetak) return jenis === 'semua' ? rows.filter((r) => !r.hanya_cocok) : rows.filter((r) => jenisCetakOf(r) === jenis);
    if (kind === 'top_jual') {
      const byQty = (a: any, b: any) => Number(b.qty) - Number(a.qty) || String(a.nama).localeCompare(String(b.nama));
      return [...rows].sort((a, b) => {
        if (topSort === 'qty_asc') return -byQty(a, b);
        if (topSort === 'nama') return String(a.nama).localeCompare(String(b.nama));
        if (topSort === 'stok') return Number(b.stok ?? -1) - Number(a.stok ?? -1) || byQty(a, b);
        return byQty(a, b);
      });
    }
    return rows;
  }, [rows, isBatal, pembatal, isCetak, jenis, kind, topSort, isBelumCetak, urutBelumCetak]);

  // Resi Dicetak: pesanan yang dicentang (kunci = id_online)
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const semuaTercentang = rowsTampil.length > 0 && rowsTampil.every((r) => selected.has(r.id_online));
  const toggleSelect = (idOnline: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(idOnline)) next.delete(idOnline); else next.add(idOnline);
    return next;
  });
  const toggleSemua = () => setSelected((prev) => {
    const next = new Set(prev);
    if (semuaTercentang) rowsTampil.forEach((r) => next.delete(r.id_online));
    else rowsTampil.forEach((r) => next.add(r.id_online));
    return next;
  });
  // Rekap teks pesanan terpilih (no. pesanan, resi, daftar barang) untuk dibagikan/disalin
  const bagikanPilihan = async () => {
    const baris = rows.filter((r) => selected.has(r.id_online)).map((r) => {
      const items: any[] = orders[r.id_online]?.items || r.items || [];
      const barang = items.map((it) => `  - ${it.nama || it.name || '-'}${it.sku ? ` (${it.sku})` : ''} x${it.qty || 1}`).join('\n');
      return `${r.id_online}${r.no_resi ? ` · Resi ${r.no_resi}` : ''}${r.shop_name ? ` · ${r.shop_name}` : ''}${barang ? `\n${barang}` : ''}`;
    });
    if (baris.length === 0) return;
    try {
      await Share.share({ message: `Resi dicetak${tanggal ? ` ${tanggal}` : ''} (${baris.length} pesanan)\n\n${baris.join('\n\n')}` });
    } catch { /* dibatalkan pengguna */ }
  };

  // Packing List pesanan terpilih: barang digabung per SKU (sama dengan web), urut rak lalu nama
  const insets = useScreenInsets();
  const [packingOpen, setPackingOpen] = useState(false);
  const [skuRak, setSkuRak] = useState<Record<string, string>>({});
  // Urutan daftar: rak lalu nama (bawaan), jumlah terbanyak, atau jumlah tersedikit
  const [packingSort, setPackingSort] = useState<'rak' | 'terbanyak' | 'tersedikit'>('rak');
  // Barang Packing List yang diketuk: tampilkan pesanan terpilih yang berisi barang itu
  const [packingDetail, setPackingDetail] = useState<{ key: string; sku: string; nama: string } | null>(null);
  // Ketuk barang Packing List: menu pilihan barang (sama dengan detail pesanan) + "Cek Penjualan" (pesanan terpilih yang memuat barang itu)
  const [packingMenuItem, setPackingMenuItem] = useState<{ key: string; sku: string; nama: string } | null>(null);
  useEffect(() => { if (!packingOpen) { setPackingDetail(null); setPackingMenuItem(null); } }, [packingOpen]);
  const [skuGambar, setSkuGambar] = useState<Record<string, string>>({});
  useEffect(() => { if (selected.size === 0) setPackingOpen(false); }, [selected.size]);
  useEffect(() => {
    if (!packingOpen) return;
    let cancelled = false;
    ApiService.post('/get/picking_rak', {})
      .then((res: any) => { if (!cancelled && res?.status) setSkuRak(res.has_rak ? (res.sku_rak_map || {}) : {}); })
      .catch(() => { /* tanpa data rak, kolom rak disembunyikan */ });
    return () => { cancelled = true; };
  }, [packingOpen]);
  const packingItems = useMemo(() => {
    if (!packingOpen) return [];
    const map = new Map<string, { sku: string; nama: string; qty: number; pesanan: Set<string> }>();
    for (const r of rows) {
      if (!selected.has(r.id_online)) continue;
      const items: any[] = orders[r.id_online]?.items || r.items || [];
      for (const it of items) {
        const sku = String(it.sku || '').trim();
        const nama = String(it.nama || it.name || '-');
        const key = sku || nama;
        const cur = map.get(key) || { sku, nama, qty: 0, pesanan: new Set<string>() };
        cur.qty += Number(it.qty || 1);
        cur.pesanan.add(r.id_online);
        map.set(key, cur);
      }
    }
    return Array.from(map.entries())
      .map(([key, v]) => ({ key, sku: v.sku, nama: v.nama, qty: v.qty, pesanan: v.pesanan.size, rak: skuRak[v.sku] || '' }))
      .sort((a, b) => {
        const rakNama = (a.rak || '￿').localeCompare(b.rak || '￿') || a.nama.localeCompare(b.nama);
        if (packingSort === 'terbanyak') return b.qty - a.qty || rakNama;
        if (packingSort === 'tersedikit') return a.qty - b.qty || rakNama;
        return rakNama;
      });
  }, [packingOpen, rows, orders, selected, skuRak, packingSort]);
  const packingDetailRows = useMemo(() => {
    if (!packingDetail) return [];
    const kunci = (it: any) => String(it.sku || '').trim() || String(it.nama || it.name || '-');
    return rows
      .filter((r: any) => selected.has(r.id_online))
      .map((r: any) => {
        const items: any[] = orders[r.id_online]?.items || r.items || [];
        const cocok = items.filter((it) => kunci(it) === packingDetail.key);
        return { r, qty: cocok.reduce((t, it) => t + Number(it.qty || 1), 0), lain: items.filter((it) => kunci(it) !== packingDetail.key), ada: cocok.length > 0 };
      })
      .filter((x) => x.ada)
      .sort((a, b) => String(a.r.tanggal_order || '').localeCompare(String(b.r.tanggal_order || '')));
  }, [packingDetail, rows, orders, selected]);
  // Gambar barang per SKU (endpoint yang sama dengan Pesanan V2 / Grafik Penjualan)
  const packingSkusKey = useMemo(
    () => Array.from(new Set(packingItems.map((i) => i.sku).filter(Boolean))).sort().join('|'),
    [packingItems],
  );
  useEffect(() => {
    if (!packingOpen || !packingSkusKey) return;
    let cancelled = false;
    ApiService.post('/get/product/images', { skus: packingSkusKey.split('|') })
      .then((res: any) => { if (!cancelled && res?.status && res.data) setSkuGambar((prev) => ({ ...prev, ...res.data })); })
      .catch(() => { /* tanpa gambar, tampil ikon kosong */ });
    return () => { cancelled = true; };
  }, [packingOpen, packingSkusKey]);
  // Top Penjualan Barang: gambar per SKU (endpoint sama dengan Packing List); gagal = tampil ikon kosong
  const topSkusKey = useMemo(
    () => (kind === 'top_jual' ? Array.from(new Set(rows.map((r) => String(r.sku || '')).filter(Boolean))).sort().join('|') : ''),
    [rows, kind],
  );
  useEffect(() => {
    if (!topSkusKey) return;
    let cancelled = false;
    ApiService.post('/get/product/images', { skus: topSkusKey.split('|') })
      .then((res: any) => { if (!cancelled && res?.status && res.data) setSkuGambar((prev) => ({ ...prev, ...res.data })); })
      .catch(() => { /* tanpa gambar, tampil ikon kosong */ });
    return () => { cancelled = true; };
  }, [topSkusKey]);
  const bagikanPackingList = async () => {
    if (packingItems.length === 0) return;
    const baris = packingItems.map((i) => `${i.rak ? `[${i.rak}] ` : ''}${i.nama}${i.sku ? ` (${i.sku})` : ''} x${i.qty}`);
    try {
      await Share.share({ message: `Packing List${tanggal ? ` ${tanggal}` : ''} (${selected.size} pesanan)\n\n${baris.join('\n')}` });
    } catch { /* dibatalkan pengguna */ }
  };

  const pilihHari = (h: number) => {
    if (h === hari) return;
    // Kosongkan data hari sebelumnya supaya tidak sempat tampil di hari yang baru dipilih
    invalidate();
    setSelected(new Set());
    setRows([]);
    setOrders({});
    setTotal(0);
    setTruncated(false);
    setTanggal(null);
    setLoading(true);
    setHari(h);
  };

  // Setting Sync Price: Harga Jual Online hanya boleh diubah bila menyala (sama dengan Master Barang)
  useEffect(() => {
    if (widgetId !== 'margin_barang') return;
    let cancelled = false;
    ApiService.get('/get/settings')
      .then((r: any) => {
        if (cancelled) return;
        if (r?.status && Array.isArray(r.data)) setSyncPrice(r.data.find((s: any) => s.setting === 'sync_price')?.value === 'true');
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [widgetId]);

  const onHargaSaved = useCallback((id: number, harga: number) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, harga, margin: hitungMargin(Number(r.hpp), harga) } : r)));
  }, []);

  const load = useCallback(async () => {
    const id = begin();
    setError(null);
    try {
      const detail = await fetchWidgetDetail(widgetId, bucket, config || {}, isCetak ? hari : 0);
      if (!isCurrent(id)) return;
      setTanggal(detail.tanggal || null);
      setRows(detail.rows);
      setSelected(new Set());
      setTotal(detail.total);
      setTruncated(detail.truncated);
      setOrders({});
      if (detail.kind === 'order' && detail.id_onlines.length > 0) {
        // Data lengkap pesanan (format sama dengan Pesanan V2) supaya kartu & halaman rincian identik
        try {
          const full = await fetchOrdersByIds(detail.id_onlines);
          if (!isCurrent(id)) return;
          const map: Record<string, any> = {};
          for (const o of full) map[o.id_online] = normalizeOrderFlags(o);
          setOrders(map);
        } catch {
          /* tanpa data lengkap, daftar tetap tampil dengan kartu ringkas */
        }
      }
      // Resi Dicetak: Kilat yang cuma berupa kode booking tidak ada di Pesanan V2 (database); ambil detailnya
      // dari API marketplace agar kartunya sama dengan Standard.
      if (isCetak && detail.kind === 'order') {
        // Standard by Booking sudah pesanan asli di database (kartu dari fetchOrdersByIds), bukan kode booking mentah
        const kilatRows = detail.rows.filter((r: any) => r.kilat && !r.standard_booking);
        if (kilatRows.length > 0) {
          try {
            const kilatCards = await fetchKilatCardsByIds(kilatRows.map((r: any) => String(r.id_online)), kilatRows);
            if (!isCurrent(id)) return;
            setOrders((prev) => {
              const next = { ...prev };
              for (const [k, v] of Object.entries(kilatCards)) if (!next[k]) next[k] = normalizeOrderFlags(v);
              return next;
            });
          } catch {
            /* tanpa detail, baris Kilat tetap tampil dengan kartu ringkas */
          }
        }
      }
    } catch (e: any) {
      if (!isCurrent(id)) return;
      setError(e?.message || 'Gagal memuat detail');
    } finally {
      if (isCurrent(id)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [widgetId, bucket, config, hari, isCetak, begin, isCurrent]);

  useEffect(() => {
    load();
    return () => invalidate();
  }, [load, invalidate]);

  const openOrder = (item: any) => {
    navigation.navigate('OrderDetail', {
      id: item.isBookingOrder ? item.order_sn || item.booking_sn || item.id_online : item.id_online,
      id_ecommerce: item.ecommerce_id,
      scan_timestamp: item.scan_timestamp,
      print: item.print,
      print_timestamp: item.print_timestamp,
      scanned: item.scanned,
      packed: item.packed,
      pack_timestamp: item.pack_timestamp,
      booking_sn: item.isBookingOrder ? item.booking_sn : undefined,
      buyer_username: item.buyer_username,
      buyer_id: item.buyer_id,
      platform: item.platform,
      ecommerce_name: item.ecommerce_name,
      shop_id: item.shop_id || item.id_toko,
      order_status: item.status,
      has_penjualan: item.has_penjualan,
      has_retur: item.has_retur || item.retur,
      source: 'pesanan_v2',
      payment_method: item.payment_method,
      variasi_map: buildVariasiMap(item.items),
      kilat_order_data: item.isBookingOrder
        ? {
            buyer_username: item.buyer_username,
            buyer_city: item.buyer_city,
            nama_kurir: item.nama_kurir,
            no_resi: item.no_resi,
            tanggal_order: item.tanggal_order,
            total_harga: item.total_harga,
            ecommerce_name: item.ecommerce_name,
            platform: item.platform,
            status: item.status,
            items: (item.items || []).map((it: any) => ({ sku: it.sku || '-', nama: it.nama || it.name || '-', qty: it.qty || 1, harga_jual: it.harga_jual || it.price || 0 })),
          }
        : undefined,
    });
  };

  const openChat = (item: any) => {
    navigation.navigate('EcommerceChatDetail', {
      msgId: item.msg_id,
      idEcommerce: item.id_ecommerce,
      // buyer ikut dikirim backend; cadangan untuk respons lama yang hanya punya nama
      buyer: item.buyer || { id: '', name: item.buyer_name, avatar: '' },
      platform: item.platform,
      shopName: item.shop_name || undefined,
    });
  };

  const subtitle = useMemo(
    () => `${isCetak ? `${bucket === 'all' ? 'Semua marketplace' : bucketLabel}${tanggal ? ` · dicetak ${tanggal}` : ''}` : bucket === 'all' ? (widgetId === 'retur_pending' ? 'Semua status' : 'Semua tanggal') : bucketLabel} · ${loading ? 'memuat…' : `${total.toLocaleString('id-ID')} data`}`,
    [bucket, bucketLabel, loading, total, isCetak, tanggal, widgetId]
  );

  // Ketuk DP: DP Beli membuka DP itu di menu DP Beli; DP Beli Valas membuka tab Pembayaran DP di Konversi Valas (sama dengan Tambah Pembelian)
  const openDp = (item: any) => {
    if (item.source_type === 'valas_dp_pembelian') navigation.navigate('KonversiValas', { tab: 'dp', ts: Date.now() });
    else navigation.navigate('PembelianDPBeli', { id: item.id, ts: Date.now() });
  };
  // Ketuk Pre Order: buka PO itu di menu Pre Order (sama dengan Kartu Stok / Master Barang)
  const openPo = (item: any) => navigation.navigate('PreOrder', { screen: 'PreOrderMain', params: { openPoId: item.id } });

  const renderItem = ({ item }: { item: any }) => {
    if (kind === 'top_jual') {
      return (
        <TopJualCard
          row={item}
          gambar={item.sku ? skuGambar[item.sku] : undefined}
          onPress={item.id ? () => setTopMenuItem({ id: Number(item.id), nama: item.nama, sku: item.sku }) : undefined}
        />
      );
    }
    if (kind === 'winning') return <WinningCard row={item} />;
    if (kind === 'karyawan') return <KaryawanCard row={item} />;
    if (kind === 'chat') return <ChatCard row={item} onPress={() => openChat(item)} />;
    if (kind === 'saldo') return <SaldoCard row={item} />;
    if (kind === 'dp') return <DpCard row={item} onPress={() => openDp(item)} />;
    if (kind === 'po') return <PoCard row={item} onPress={() => openPo(item)} />;
    if (kind === 'kilat') return <KilatCard row={item} />;
    if (kind === 'iklan') return <IklanCard row={item} />;
    if (kind === 'barang') return <BarangCard row={item} batas={batasMargin} syncPrice={syncPrice} onSaved={onHargaSaved} />;
    if (kind === 'retur') return <ReturCard row={item} onPress={() => navigation.navigate('ReturOnline', { search: item.id_online, ts: Date.now() })} />;
    const full = orders[item.id_online];
    return (
      <View style={{ marginBottom: 12 }}>
        <ExtraStrip widgetId={widgetId} row={item} />
        {full ? (
          <PesananV2OrderCard
            order={full}
            isSelected={bisaPilih && selected.has(item.id_online)}
            onToggleSelect={bisaPilih ? () => toggleSelect(item.id_online) : () => {}}
            onPress={() => openOrder(full)}
          />
        ) : (
          <TouchableOpacity activeOpacity={bisaPilih ? 0.7 : 1} onPress={bisaPilih ? () => toggleSelect(item.id_online) : undefined} style={[styles.fallback, bisaPilih && selected.has(item.id_online) && styles.fallbackOn]}>
            <Text style={styles.fallbackId}>{item.id_online}</Text>
            <Text style={styles.fallbackLine}>{item.shop_name} · {item.platform}</Text>
            <Text style={styles.fallbackLine}>{fmt(item.tanggal_order)} · {item.status}</Text>
            {item.no_resi ? <Text style={styles.fallbackLine}>Resi: {item.no_resi}</Text> : null}
            {/* Daftar barang dari server (widget Resi Dicetak); server lama tidak mengirim items */}
            {Array.isArray(item.items) ? item.items.map((it: any, k: number) => (
              <Text key={k} style={styles.fallbackLine}>• {it.nama}{it.sku ? ` (${it.sku})` : ''} x{it.qty}</Text>
            )) : null}
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginRight: 12 }}>
          <Ionicons name="arrow-back" size={26} color="#D97706" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>
          <Text style={styles.headerSub}>{subtitle}</Text>
        </View>
      </View>

      {isCetak && (
        <View style={styles.hariRow}>
          {[{ v: 0, l: 'Hari ini' }, { v: 1, l: 'Kemarin' }, { v: 2, l: '2 hari lalu' }].map((h) => (
            <TouchableOpacity key={h.v} onPress={() => pilihHari(h.v)} style={[styles.hariChip, hari === h.v && styles.hariChipOn]}>
              <Text style={[styles.hariText, hari === h.v && styles.hariTextOn]}>{h.l}</Text>
            </TouchableOpacity>
          ))}
          <View style={{ width: '100%', height: 0 }} />
          {([{ v: 'semua', l: 'Semua' }, { v: 'standard', l: 'Standard' }, { v: 'standard_booking', l: 'Standard by Booking' }, { v: 'kilat', l: 'Pengiriman Kilat' }] as const).map((o) => (
            <TouchableOpacity key={o.v} onPress={() => setJenis(o.v)} style={[styles.hariChip, jenis === o.v && styles.hariChipOn]}>
              <Text style={[styles.hariText, jenis === o.v && styles.hariTextOn]}>{o.l} ({jumlahJenis[o.v].toLocaleString('id-ID')})</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {bisaPilih && !loading && !error && rowsTampil.length > 0 && kind === 'order' && (
        <View style={styles.pilihBar}>
          <TouchableOpacity onPress={toggleSemua} style={styles.pilihBtn}>
            <Ionicons name={semuaTercentang ? 'checkbox' : 'square-outline'} size={20} color="#4F46E5" />
            <Text style={styles.pilihText}>{semuaTercentang ? 'Batal pilih semua' : 'Pilih semua'}</Text>
          </TouchableOpacity>
          {selected.size > 0 ? (
            <>
              <Text style={styles.pilihCount}>{selected.size} dipilih</Text>
              <TouchableOpacity onPress={() => setPackingOpen(true)} style={styles.pilihBtn}>
                <Ionicons name="list-outline" size={20} color="#4F46E5" />
                <Text style={styles.pilihText}>Packing List</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={bagikanPilihan} style={styles.pilihBtn}>
                <Ionicons name="share-outline" size={20} color="#4F46E5" />
                <Text style={styles.pilihText}>Bagikan</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      )}

      {isBatal && (
        <View style={styles.hariRow}>
          {PEMBATAL_OPSI.filter((o) => o.v !== 'tidak_diketahui' || (jumlahPembatal[o.v] || 0) > 0).map((o) => (
            <TouchableOpacity key={o.v} onPress={() => setPembatal(o.v)} style={[styles.hariChip, pembatal === o.v && styles.hariChipOn]}>
              <Text style={[styles.hariText, pembatal === o.v && styles.hariTextOn]}>{o.l} ({(jumlahPembatal[o.v] || 0).toLocaleString('id-ID')})</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {isBelumCetak && (
        <View style={styles.hariRow}>
          {([['terbaru', 'Terbaru'], ['terlama', 'Terlama']] as const).map(([key, label]) => (
            <TouchableOpacity key={key} onPress={() => setUrutBelumCetak(key)} style={[styles.hariChip, urutBelumCetak === key && styles.hariChipOn]}>
              <Text style={[styles.hariText, urutBelumCetak === key && styles.hariTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {kind === 'top_jual' && (
        <View style={styles.hariRow}>
          {([['qty_desc', 'Qty terbanyak'], ['qty_asc', 'Qty tersedikit'], ['nama', 'Nama A-Z'], ['stok', 'Stok terbanyak']] as const).map(([key, label]) => (
            <TouchableOpacity key={key} onPress={() => setTopSort(key)} style={[styles.hariChip, topSort === key && styles.hariChipOn]}>
              <Text style={[styles.hariText, topSort === key && styles.hariTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {loading ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#D97706" /></View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={{ color: '#DC2626', marginBottom: 12 }}>{error}</Text>
          <TouchableOpacity onPress={() => { setLoading(true); load(); }}><Text style={{ color: '#B45309', fontWeight: '700' }}>Coba lagi</Text></TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={rowsTampil}
          extraData={{ selected, skuGambar }}
          keyExtractor={(it, i) => `${it.id_online || it.sku || it.msg_id || it.karyawan_id || it.id || ''}-${it.bucket || ''}-${it.tanggal || it.id_retur || ''}-${i}`}
          renderItem={renderItem}
          contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={['#D97706']} />}
          ListHeaderComponent={kind === 'dp' && rows.length > 0 ? (
            <View style={[styles.strip, { backgroundColor: '#B4530914', borderColor: '#B4530955' }]}>
              <Text style={[styles.stripText, { color: '#B45309' }]}>
                Total sisa DP {rupiah(rows.reduce((a, r) => a + Number(r.sisa || 0), 0))} · {rows.length.toLocaleString('id-ID')} DP
              </Text>
            </View>
          ) : kind === 'po' && rows.length > 0 ? (
            <View style={[styles.strip, { backgroundColor: '#7C3AED14', borderColor: '#7C3AED55' }]}>
              <Text style={[styles.stripText, { color: '#7C3AED' }]}>
                {rows.length.toLocaleString('id-ID')} Pre Order · nilai {rupiah(rows.reduce((a, r) => a + Number(r.total || 0), 0))}
              </Text>
            </View>
          ) : kind === 'kilat' && rows.length > 0 ? (
            <View style={[styles.strip, { backgroundColor: '#0E749014', borderColor: '#0E749055' }]}>
              <Text style={[styles.stripText, { color: '#0E7490' }]}>
                {rows.length.toLocaleString('id-ID')} booking · nilai {rupiah(rows.reduce((a, r) => a + Number(r.total || 0), 0))}
              </Text>
            </View>
          ) : kind === 'iklan' && rows.length > 0 ? (
            <View style={[styles.strip, { backgroundColor: '#EA580C14', borderColor: '#EA580C55' }]}>
              <Text style={[styles.stripText, { color: '#EA580C' }]}>
                Biaya iklan hari ini {rupiah(rows.reduce((a, r) => a + Number(r.biaya || 0), 0))} · isi saldo {rupiah(rows.reduce((a, r) => a + Number(r.isi_nominal || 0), 0))} · {rows.length} toko
              </Text>
            </View>
          ) : kind === 'saldo' && rows.length > 0 ? (
            <View style={[styles.strip, { backgroundColor: '#0F766E14', borderColor: '#0F766E55' }]}>
              <Text style={[styles.stripText, { color: '#0F766E' }]}>
                Total belum ditarik {rupiah(rows.reduce((a, r) => a + Number(r.nominal || 0), 0))} · {rows.filter((r) => !r.gagal).length} toko
              </Text>
            </View>
          ) : null}
          ListEmptyComponent={<Text style={styles.empty}>Tidak ada data.</Text>}
          ListFooterComponent={truncated ? <Text style={styles.empty}>Hanya {rows.length} data pertama dari {total} yang ditampilkan.</Text> : null}
        />
      )}
      <TopJualItemMenu item={topMenuItem} onClose={() => setTopMenuItem(null)} />
      <Modal visible={packingOpen} animationType="slide" onRequestClose={() => setPackingOpen(false)}>
        <View style={[styles.packWrap, { paddingTop: insets.top }]}>
          <View style={styles.packHead}>
            <View style={{ flex: 1 }}>
              <Text style={styles.packTitle}>{packingDetail ? 'Pesanan berisi barang ini' : 'Packing List'}</Text>
              <Text style={styles.packSub} numberOfLines={2}>
                {packingDetail
                  ? `${packingDetail.sku ? packingDetail.sku + ' · ' : ''}${packingDetail.nama} · ${packingDetailRows.length} pesanan · ${packingDetailRows.reduce((t, x) => t + x.qty, 0).toLocaleString('id-ID')} pcs`
                  : `${selected.size} pesanan · ${packingItems.length} jenis · total ${packingItems.reduce((s, i) => s + i.qty, 0).toLocaleString('id-ID')} pcs`}
              </Text>
            </View>
            {packingDetail && (
              <TouchableOpacity onPress={() => setPackingDetail(null)} style={styles.packIcon} hitSlop={8}>
                <Ionicons name="arrow-back" size={22} color="#4F46E5" />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={bagikanPackingList} style={styles.packIcon} hitSlop={8}>
              <Ionicons name="share-outline" size={22} color="#4F46E5" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPackingOpen(false)} style={styles.packIcon} hitSlop={8}>
              <Ionicons name="close" size={24} color="#374151" />
            </TouchableOpacity>
          </View>
          {packingDetail ? (
            <FlatList
              data={packingDetailRows}
              keyExtractor={(x) => String(x.r.id_online)}
              contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 24 }}
              renderItem={({ item: x }) => (
                <TouchableOpacity
                  style={styles.packRow}
                  activeOpacity={0.7}
                  onPress={() => {
                    const full = orders[x.r.id_online];
                    if (!full) return;
                    // iOS: tutup Modal dulu, navigasi setelah animasi selesai agar tidak hilang
                    setPackingOpen(false);
                    setTimeout(() => openOrder(full), 400);
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.packNama}>{x.r.id_online}</Text>
                    <Text style={styles.packMeta}>{x.r.shop_name || '-'} · {fmt(x.r.tanggal_order)}{x.r.no_resi ? ` · Resi ${x.r.no_resi}` : ''}</Text>
                    {x.lain.length > 0 && (
                      <Text style={styles.packMeta} numberOfLines={3}>
                        Barang lain: {x.lain.map((it: any) => `${it.nama || it.name}${it.qty ? ` x${it.qty}` : ''}`).join(', ')}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.packQty}>×{x.qty}</Text>
                </TouchableOpacity>
              )}
            />
          ) : (
          <>
          <View style={styles.packSortRow}>
            {([['rak', 'Rak & Nama'], ['terbanyak', 'Terbanyak'], ['tersedikit', 'Tersedikit']] as const).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                onPress={() => setPackingSort(key)}
                style={[styles.hariChip, packingSort === key && styles.hariChipOn]}
              >
                <Text style={[styles.hariText, packingSort === key && styles.hariTextOn]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <FlatList
            data={packingItems}
            keyExtractor={(i) => `${i.sku}|${i.nama}`}
            contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 24 }}
            ListEmptyComponent={<Text style={styles.empty}>Pesanan terpilih tidak punya daftar barang (mis. kode booking Kilat yang belum jadi pesanan).</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.packRow} activeOpacity={0.7} onPress={() => setPackingMenuItem({ key: item.key, sku: item.sku, nama: item.nama })}>
                {item.sku && skuGambar[item.sku] ? (
                  <Image source={{ uri: skuGambar[item.sku] }} style={styles.packImg} resizeMode="cover" />
                ) : (
                  <View style={[styles.packImg, styles.packImgKosong]}>
                    <Ionicons name="image-outline" size={22} color="#9CA3AF" />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.packNama}>{item.nama}</Text>
                  <Text style={styles.packMeta}>
                    {item.sku || '-'}{item.rak ? ` · Rak ${item.rak}` : ''} · {item.pesanan} pesanan
                  </Text>
                </View>
                <Text style={styles.packQty}>×{item.qty}</Text>
              </TouchableOpacity>
            )}
          />
          </>
          )}
          <TopJualItemMenu
            item={packingMenuItem ? { nama: packingMenuItem.nama, sku: packingMenuItem.sku } : null}
            onClose={() => setPackingMenuItem(null)}
            onNavigate={() => setPackingOpen(false)}
            extraOptions={[{
              icon: 'cart-outline',
              title: 'Cek Penjualan',
              sub: 'Pesanan di Packing List ini yang memuat barang ini',
              onPress: () => { if (packingMenuItem) setPackingDetail(packingMenuItem); },
            }]}
          />
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  packWrap: { flex: 1, backgroundColor: '#F9FAFB' },
  packHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  packTitle: { fontSize: 17, fontWeight: '800', color: '#111827' },
  packSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  packIcon: { padding: 6 },
  packRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFF', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#E5E7EB', marginBottom: 8 },
  packSortRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  packImg: { width: 56, height: 56, borderRadius: 8, backgroundColor: '#F3F4F6' },
  packImgKosong: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E5E7EB' },
  packNama: { fontSize: 14, fontWeight: '700', color: '#111827' },
  packMeta: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  packQty: { fontSize: 20, fontWeight: '800', color: '#4F46E5' },
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#1F2937' },
  headerSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  hariRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  hariChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#F9FAFB' },
  hariChipOn: { backgroundColor: '#4F46E5', borderColor: '#4F46E5' },
  hariText: { fontSize: 12, fontWeight: '700', color: '#4B5563' },
  hariTextOn: { color: '#FFF' },
  empty: { textAlign: 'center', color: '#9CA3AF', marginTop: 24, fontSize: 13 },
  strip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 6 },
  stripText: { fontSize: 12, fontWeight: '700' },
  stripNote: { fontSize: 11, color: '#92400E', marginTop: 2 },
  fallback: { backgroundColor: '#FFF', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#E5E7EB' },
  fallbackOn: { borderColor: '#4F46E5', backgroundColor: '#EEF2FF' },
  pilihBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  pilihBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pilihText: { fontSize: 13, fontWeight: '700', color: '#4F46E5' },
  pilihCount: { fontSize: 13, fontWeight: '700', color: '#374151', flex: 1, textAlign: 'right' },
  fallbackId: { fontWeight: '700', color: '#111827' },
  fallbackLine: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  returCard: { backgroundColor: '#FFF', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#E5E7EB', marginBottom: 12 },
  returHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  returId: { fontWeight: '800', color: '#111827' },
  returPlat: { fontSize: 11, color: '#6B7280', backgroundColor: '#F3F4F6', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  marginBadge: { fontSize: 13, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: 'hidden', marginLeft: 8 },
  linkHint: { fontSize: 11, color: '#B45309', fontWeight: '700', marginTop: 6 },
  returLine: { fontSize: 12, color: '#4B5563', marginTop: 3 },
  priceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 3 },
  priceText: { fontSize: 13, fontWeight: '800', color: '#111827' },
  editRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  editInput: { flex: 1, minWidth: 90, borderWidth: 1, borderColor: '#D97706', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, marginLeft: 6, fontSize: 14, fontWeight: '700', color: '#111827' },
  editBtn: { padding: 6, marginLeft: 2 },
});
