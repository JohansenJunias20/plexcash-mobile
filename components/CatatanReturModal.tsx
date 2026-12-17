import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { MIN_CATATAN_RETUR } from '../services/ecommerce/returCatatan';

interface Props {
  visible: boolean;
  /** Teks penjelasan (mis. dari server, atau jumlah pesanan). */
  pesan?: string;
  onCancel: () => void;
  onSubmit: (catatan: string) => void;
  /** Opsional: dipakai dialog lain (mis. alasan pembatalan persetujuan retur). Bawaan = dialog catatan retur status tidak wajar. */
  judul?: string;
  minKarakter?: number;
  labelTombol?: string;
  placeholder?: string;
  /** true = tanpa kalimat bawaan "Jika barang fisik memang dikembalikan..." */
  tanpaPenjelasanBawaan?: boolean;
}

/** Dialog catatan alasan retur untuk pesanan yang statusnya tidak wajar diretur (minimal 20 karakter). Paritas dengan prompt di website. */
export default function CatatanReturModal({ visible, pesan, onCancel, onSubmit, judul, minKarakter, labelTombol, placeholder, tanpaPenjelasanBawaan }: Props) {
  const minKar = minKarakter ?? MIN_CATATAN_RETUR;
  const [teks, setTeks] = useState('');
  useEffect(() => {
    if (visible) setTeks('');
  }, [visible]);

  const panjang = teks.trim().length;
  const cukup = panjang >= minKar;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.container}>
          <Text style={styles.title}>{judul || 'Status pesanan tidak wajar diretur'}</Text>
          <Text style={styles.subtitle}>
            {pesan || 'Retur akan menambah stok di gudang retur, padahal pesanan ini bukan pesanan gagal kirim, dibatalkan, atau sedang dikembalikan.'}
            {tanpaPenjelasanBawaan
              ? `\n\nTulis alasan (minimal ${minKar} karakter).`
              : `\n\nJika barang fisik memang dikembalikan, tulis alasan retur (minimal ${minKar} karakter).`}
          </Text>
          <TextInput
            style={styles.input}
            value={teks}
            onChangeText={setTeks}
            placeholder={placeholder || 'Contoh: paket fisik kembali dari pembeli, ukuran tidak sesuai'}
            placeholderTextColor="#9CA3AF"
            multiline
            autoFocus
            textAlignVertical="top"
          />
          <Text style={[styles.counter, cukup && styles.counterOk]}>
            {panjang}/{minKar} karakter
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onCancel}>
              <Text style={styles.cancelBtnText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, !cukup && styles.confirmBtnDisabled]}
              disabled={!cukup}
              onPress={() => onSubmit(teks.trim())}
            >
              <Text style={styles.confirmBtnText}>{labelTombol || 'Buat Retur'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  container: { width: '100%', maxWidth: 400, backgroundColor: '#FFF', borderRadius: 16, padding: 20 },
  title: { fontSize: 17, fontWeight: '700', color: '#1F2937', marginBottom: 6 },
  subtitle: { fontSize: 13, color: '#6B7280', marginBottom: 12 },
  input: { minHeight: 90, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, padding: 10, fontSize: 14, color: '#1F2937' },
  counter: { fontSize: 12, color: '#B91C1C', marginTop: 6, marginBottom: 12, textAlign: 'right' },
  counterOk: { color: '#047857' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, marginRight: 8 },
  cancelBtnText: { color: '#6B7280', fontWeight: '600', fontSize: 14 },
  confirmBtn: { backgroundColor: '#EF4444', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, minWidth: 110, alignItems: 'center' },
  confirmBtnDisabled: { backgroundColor: '#FCA5A5' },
  confirmBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
});
