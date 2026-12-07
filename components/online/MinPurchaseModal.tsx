import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import { useScreenInsets } from '../../hooks/useScreenInsets';

export interface MinPurchaseTarget {
  id_ecommerce: number;
  /** "TIKTOK" membatasi isian 1-20; selain itu dianggap Shopee. */
  platform?: string;
  /** ID item induk Shopee (bukan ID varian). Min. pembelian berlaku untuk seluruh produk. */
  item_id: string;
  shop_name?: string;
  product_name?: string;
  /** Nilai saat ini di Shopee (null/undefined = belum terbaca). */
  current?: number | null;
  /** Harga normal produk tanpa varian (dasar saran); kosong untuk produk bervarian. */
  harga?: number | null;
  /** Stok produk tanpa varian di marketplace; bila lebih kecil dari min. pembelian pembeli tidak bisa memesan. */
  stok?: number | null;
  isVariant?: boolean;
}

interface Props {
  visible: boolean;
  target: MinPurchaseTarget | null;
  onClose: () => void;
  /** Dipanggil setelah tersimpan dengan nilai yang terbaca ulang dari Shopee. */
  onSaved: (target: MinPurchaseTarget, value: number) => void;
}

/** Saran produk murah (aturan owner): di bawah Rp2.000 -> 10, di bawah Rp5.000 -> 3. */
export const saranMinPembelian = (harga?: number | null): number | null => {
  const h = Number(harga);
  if (!h || h <= 0) return null;
  if (h < 2000) return 10;
  if (h < 5000) return 3;
  return null;
};

/**
 * Ubah "Min. Jumlah Pembelian" produk Shopee/TikTok dari layar Online. Hanya mengirim field itu lewat
 * PATCH /ecommerce/shopee/min-purchase (tidak menyentuh data produk lain). Level produk: berlaku untuk semua varian.
 * Anti respons usang: hasil simpan lama diabaikan bila modal sudah ditutup/berganti produk.
 */
export default function MinPurchaseModal({ visible, target, onClose, onSaved }: Props) {
  const insets = useScreenInsets();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetKey = target ? `${target.id_ecommerce}:${target.item_id}` : '';
  useEffect(() => {
    // Buka/ganti produk: isi nilai terbaru dan batalkan simpan yang masih berjalan
    invalidate();
    setText(target?.current != null ? String(target.current) : '');
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, targetKey]);

  const tiktok = target?.platform === 'TIKTOK';
  const namaPlatform = tiktok ? 'TikTok' : 'Shopee';
  const n = Number(text);
  const valid = text.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= (tiktok ? 20 : 9999);
  const changed = valid && n !== target?.current;
  const saran = saranMinPembelian(target?.harga);
  const stokKurang = valid && target?.stok != null && n > Number(target.stok);

  const save = async () => {
    if (!target || !changed || saving) return;
    const requestId = begin();
    setSaving(true);
    setError(null);
    try {
      const res = await ApiService.patch('/ecommerce/shopee/min-purchase', {
        id_ecommerce: target.id_ecommerce,
        item_id: target.item_id,
        min_purchase: n,
      });
      if (!isCurrent(requestId)) return;
      if (res?.status) {
        onSaved(target, Number(res.min_purchase));
        if (res.terverifikasi === false) {
          Alert.alert('Terkirim ke TikTok', `Belum bisa dibaca ulang. Cek min. ${res.min_purchase} di Seller Center. ${res.catatan || ''}`);
        } else if (res.catatan) {
          Alert.alert('Tersimpan', res.catatan);
        }
        onClose();
      } else {
        setError(res?.reason || 'Gagal menyimpan');
      }
    } catch (e: any) {
      if (!isCurrent(requestId)) return;
      setError(e?.message || 'Gagal menyimpan');
    } finally {
      if (isCurrent(requestId)) setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Min. Pembelian {namaPlatform}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color="#374151" />
            </TouchableOpacity>
          </View>

          <View style={styles.infoBox}>
            <Text style={styles.infoName} numberOfLines={2}>{target?.product_name || '-'}</Text>
            <Text style={styles.infoShop}>{namaPlatform.toUpperCase()} · {target?.shop_name || 'Toko'}</Text>
            <Text style={styles.hint}>
              Jumlah minimum yang bisa dibeli dalam satu pesanan.{tiktok ? ' TikTok: 1 sampai 20. Seluruh data produk dikirim ulang, jadi bisa direview ulang dan setelan asuransi pengiriman bisa berubah.' : ''}{target?.isVariant ? ' Berlaku untuk semua varian produk ini.' : ''}
            </Text>
          </View>

          <Text style={styles.label}>Min. Jumlah Pembelian</Text>
          <TextInput
            style={[styles.input, text.trim() !== '' && !valid ? styles.inputError : null]}
            value={text}
            onChangeText={(v) => { setText(v.replace(/[^0-9]/g, '')); setError(null); }}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="1"
            editable={!saving}
          />

          {saran != null && saran !== target?.current ? (
            <TouchableOpacity style={styles.saranChip} onPress={() => { setText(String(saran)); setError(null); }}>
              <Ionicons name="bulb-outline" size={14} color="#0369a1" />
              <Text style={styles.saranText}>Saran produk murah: {saran}</Text>
            </TouchableOpacity>
          ) : null}
          {stokKurang ? (
            <Text style={styles.warn}>
              Stok ({target?.stok}) lebih kecil dari min. pembelian: pembeli tidak bisa memesan.
            </Text>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <TouchableOpacity style={[styles.saveBtn, (!changed || saving) && styles.saveBtnDisabled]} onPress={save} disabled={!changed || saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>Simpan ke {namaPlatform}</Text>}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 16 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  infoBox: { backgroundColor: '#f9fafb', borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: '#e5e7eb' },
  infoName: { fontSize: 14, fontWeight: '600', color: '#1f2937' },
  infoShop: { fontSize: 12, color: '#6b7280', marginTop: 2, marginBottom: 6 },
  hint: { fontSize: 12, color: '#6b7280', lineHeight: 17 },
  label: { fontSize: 13, color: '#374151', fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, fontWeight: '700', color: '#111827' },
  inputError: { borderColor: '#dc2626' },
  saranChip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#f0f9ff', borderColor: '#bae6fd', borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  saranText: { fontSize: 12, color: '#0369a1', fontWeight: '600' },
  warn: { fontSize: 12, color: '#c2410c', marginTop: 8 },
  error: { fontSize: 13, color: '#b91c1c', marginTop: 8 },
  saveBtn: { backgroundColor: '#ea580c', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  saveBtnDisabled: { backgroundColor: '#fdba74' },
  saveBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
