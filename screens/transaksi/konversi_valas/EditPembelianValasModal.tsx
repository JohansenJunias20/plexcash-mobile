import React, { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useScreenInsets } from '../../../hooks/useScreenInsets';
import ApiService from '../../../services/api';
import {
  FieldLabel,
  HelperText,
  PembelianHistory,
  ReadOnlyField,
  SubmitButton,
  formatIDR,
  formatNumber,
  formatTanggalServer,
  getErrorMessage,
  getRequestError,
  num,
  sanitizeDecimal,
  styles as shared,
} from './valasShared';

interface Props {
  item: PembelianHistory | null;
  onClose: () => void;
  onSaved: () => void;
}

// Edit jumlah, kurs, keterangan pembelian valas: PUT /valas/pembelian/:id.
// Server menghitung ulang stok + HPP rata-rata (termasuk HPP DP setelahnya) dan menolak (rollback)
// bila stok valas akan minus; pesan penolakan ditampilkan apa adanya.
export default function EditPembelianValasModal({ item, onClose, onSaved }: Props) {
  const insets = useScreenInsets();
  const [jumlah, setJumlah] = useState('');
  const [kurs, setKurs] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (item) {
      setJumlah(String(num(item.jumlah)));
      setKurs(String(num(item.kurs)));
      setKeterangan(item.keterangan || '');
    }
  }, [item]);

  const jumlahNum = num(jumlah);
  const kursNum = num(kurs);
  const totalBaru = Math.round(jumlahNum * kursNum * 100) / 100;

  const submit = async () => {
    if (!item || savingRef.current) return;
    if (jumlahNum <= 0) return Alert.alert('Error', 'Jumlah harus lebih dari 0');
    if (kursNum <= 0) return Alert.alert('Error', 'Kurs harus lebih dari 0');

    savingRef.current = true;
    setSaving(true);
    try {
      const res = await ApiService.put(`/valas/pembelian/${item.id}`, {
        jumlah: jumlahNum,
        kurs: kursNum,
        keterangan,
      });
      if (res?.status) {
        Alert.alert('Sukses', res.message || 'Pembelian valas berhasil diubah');
        onSaved();
        onClose();
      } else {
        Alert.alert('Tidak dapat mengubah', getErrorMessage(res?.reason, 'Gagal mengubah pembelian valas'));
      }
    } catch (e: any) {
      Alert.alert('Error', getRequestError(e, 'Error mengubah pembelian valas'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal visible={!!item} animationType="slide" onRequestClose={() => !saving && onClose()}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[local.container, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
          <View style={local.header}>
            <Text style={local.title} numberOfLines={1}>
              Edit Pembelian Valas #{item?.id}
            </Text>
            <TouchableOpacity onPress={() => !saving && onClose()} hitSlop={8}>
              <Ionicons name="close" size={26} color="#374151" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
            {item ? (
              <>
                <Text style={local.info}>
                  {item.kode_valas} - {item.nama_valas} · {formatTanggalServer(item.tanggal)}
                </Text>
                <HelperText>
                  Semula: {formatNumber(num(item.jumlah))} × {formatNumber(num(item.kurs))} = {formatIDR(num(item.total_idr))}. Tanggal tidak dapat diubah.
                </HelperText>

                <View style={[shared.row, { marginTop: 4 }]}>
                  <View style={{ flex: 1 }}>
                    <FieldLabel>Jumlah ({item.kode_valas})</FieldLabel>
                    <TextInput
                      style={shared.input}
                      value={jumlah}
                      onChangeText={(v) => setJumlah(sanitizeDecimal(v))}
                      placeholder="0"
                      keyboardType="decimal-pad"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldLabel>Kurs (IDR)</FieldLabel>
                    <TextInput
                      style={shared.input}
                      value={kurs}
                      onChangeText={(v) => setKurs(sanitizeDecimal(v))}
                      placeholder="0"
                      keyboardType="decimal-pad"
                    />
                  </View>
                </View>

                <FieldLabel>Total (IDR)</FieldLabel>
                <ReadOnlyField value={formatIDR(totalBaru)} />

                <FieldLabel>Keterangan</FieldLabel>
                <TextInput
                  style={[shared.input, shared.inputMultiline]}
                  value={keterangan}
                  onChangeText={setKeterangan}
                  placeholder="Keterangan (opsional)"
                  multiline
                />

                <HelperText>
                  Stok dan HPP rata-rata (termasuk HPP pembayaran DP, retur DP, dan opname setelahnya) dihitung ulang. Perubahan ditolak bila stok valas akan menjadi minus pada tanggal mana pun.
                </HelperText>

                <View style={{ marginTop: 16 }}>
                  <SubmitButton label="Simpan Perubahan" loading={saving} onPress={submit} />
                </View>
              </>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const local = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    gap: 12,
  },
  title: { flex: 1, fontSize: 17, fontWeight: '700', color: '#111827' },
  info: { fontSize: 14, fontWeight: '600', color: '#111827' },
});
