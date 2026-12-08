import { Alert } from 'react-native';

// Sama dengan website (ReturOnline/returDitutup.ts): kasus retur yang ditutup marketplace biasanya tanpa refund.
export const LABEL_RETUR_DITUTUP = '🚫 Retur Ditutup';

export function isReturDitutup(row: any): boolean {
  const kasus = String(row?.status_kasus || '').toUpperCase();
  if (kasus !== 'CLOSED' && kasus !== 'CANCELLED') return false;
  const reason = String(row?.reason || '').toLowerCase();
  return reason !== 'pengiriman_gagal' && reason !== 'dibatalkan';
}

/** true = lanjut menyetujui */
export function konfirmasiReturDitutup(rows: any[]): Promise<boolean> {
  const ditutup = rows.filter(isReturDitutup);
  if (ditutup.length === 0) return Promise.resolve(true);
  const daftar = ditutup.slice(0, 8).map((r) => `• ${r.id_online || r.invoice || r.order_id}`);
  if (ditutup.length > 8) daftar.push(`• …dan ${ditutup.length - 8} lainnya`);
  return new Promise((resolve) => {
    Alert.alert(
      'Retur sudah ditutup di Shopee',
      `${daftar.join('\n')}\n\nKasus yang ditutup biasanya TANPA refund ke pembeli (dana tetap cair ke Anda). Bila disetujui, stok bertambah dan omzet berkurang, dan tidak bisa dibatalkan dari aplikasi.\n\nCek dulu di Seller Centre.`,
      [
        { text: 'Batal', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Tetap Setujui', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
