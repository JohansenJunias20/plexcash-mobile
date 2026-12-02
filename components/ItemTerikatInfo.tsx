import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

// Barang/bundling yang TERIKAT di PlexSeller untuk satu baris pesanan online.
// SKU kiriman marketplace bisa berbeda dari yang benar-benar dipotong stoknya (contoh: listing "Klip ..." terikat ke
// bundling "Segitiga + Klip"), jadi baris barang menampilkan ini agar packer tidak salah paham.
export interface ItemTerikatData {
  tipe: 'barang' | 'bundling';
  sku: string;
  nama: string;
  komponen?: { sku: string; nama: string; qty: number }[];
}

interface Props {
  terikat?: ItemTerikatData | null;
  // SKU marketplace yang sudah ditampilkan di baris; barang ecer dengan SKU sama tidak perlu info tambahan.
  skuMarketplace?: string | null;
  qty?: number;
  // true = ukuran besar untuk panel packing
  large?: boolean;
}

export default function ItemTerikatInfo({ terikat, skuMarketplace, qty, large }: Props): React.JSX.Element | null {
  if (!terikat) return null;
  const sama = (terikat.sku || '').trim() === String(skuMarketplace || '').trim();
  if (terikat.tipe === 'barang' && sama) return null;
  const isBundling = terikat.tipe === 'bundling';
  const jumlah = Number(qty) > 0 ? Number(qty) : 1;
  const fs = large ? 15 : 12;
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={[styles.badge, isBundling ? styles.badgeBundling : styles.badgeTerikat]}>
          <Text style={styles.badgeText}>{isBundling ? 'BUNDLING' : 'TERIKAT'}</Text>
        </View>
        <Text style={[styles.sku, { fontSize: fs }]}>{terikat.sku || '-'}</Text>
      </View>
      <Text style={[styles.nama, { fontSize: fs }]}>{terikat.nama}</Text>
      {isBundling && !!terikat.komponen && terikat.komponen.length > 0 && (
        <Text style={[styles.isi, { fontSize: fs }]}>
          Isi paket: {terikat.komponen.map(k => `${k.nama} (${k.sku}) x${k.qty * jumlah}`).join(' + ')}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, marginRight: 8 },
  badgeBundling: { backgroundColor: '#F59E0B' },
  badgeTerikat: { backgroundColor: '#3B82F6' },
  badgeText: { color: 'white', fontSize: 11, fontWeight: '800' },
  sku: { fontWeight: '700', color: '#111827' },
  nama: { color: '#4B5563', marginTop: 2 },
  isi: { color: '#92400E', fontWeight: '600', marginTop: 2 },
});
