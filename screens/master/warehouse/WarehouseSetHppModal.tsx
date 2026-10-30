import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { WarehouseStockItem, formatRupiah } from './types';

interface WarehouseSetHppModalProps {
  visible: boolean;
  item: WarehouseStockItem | null;
  warehouseId: number | null;
  warehouseName?: string;
  onClose: () => void;
  onSaved: () => void;
}

export default function WarehouseSetHppModal({
  visible,
  item,
  warehouseId,
  warehouseName,
  onClose,
  onSaved,
}: WarehouseSetHppModalProps): React.JSX.Element {
  const [hppInput, setHppInput] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && item) {
      setHppInput(
        item.hpp !== null && item.hpp !== undefined ? String(item.hpp) : ''
      );
    }
  }, [visible, item]);

  const handleSubmit = async () => {
    if (!item || !warehouseId) return;

    const cleaned = hppInput.replace(/[^0-9.]/g, '');
    const hppValue = parseFloat(cleaned);
    if (cleaned === '' || Number.isNaN(hppValue) || hppValue < 0) {
      Alert.alert('Validasi', 'HPP harus berupa angka >= 0');
      return;
    }

    try {
      setSaving(true);
      const res = await ApiService.post('/warehouse/stock/set-hpp', {
        warehouse_id: warehouseId,
        sku_id: item.id,
        new_hpp: hppValue,
      });

      if (res?.status) {
        Alert.alert('Sukses', res.message || 'HPP gudang berhasil diperbarui');
        onSaved();
        onClose();
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal memperbarui HPP gudang');
      }
    } catch (e: any) {
      const msg =
        e?.message === 'Forbidden'
          ? 'Akun Anda tidak memiliki izin untuk mengubah HPP gudang'
          : e?.message || 'Terjadi kesalahan jaringan saat menyimpan HPP';
      Alert.alert('Error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => !saving && onClose()}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={() => !saving && onClose()}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <Ionicons name="cash-outline" size={18} color="#2563eb" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Set HPP Manual</Text>
                {!!warehouseName && (
                  <Text style={styles.subtitle} numberOfLines={1}>
                    {warehouseName}
                  </Text>
                )}
              </View>
            </View>
            <TouchableOpacity
              onPress={() => !saving && onClose()}
              disabled={saving}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={22} color="#6b7280" />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.itemSummary}>
              <Text style={styles.itemName}>{item?.nama || item?.sku || '-'}</Text>
              <Text style={styles.itemSku}>SKU: {item?.sku || '-'}</Text>
              <Text style={styles.currentHpp}>
                HPP saat ini:{' '}
                <Text style={styles.currentHppStrong}>
                  {item?.hpp !== null && item?.hpp !== undefined
                    ? formatRupiah(item.hpp)
                    : `— (Master: ${formatRupiah(item?.master_hpp || 0)})`}
                </Text>
              </Text>
            </View>

            {item?.hpp_manual_override && (
              <View style={styles.warnBox}>
                <Ionicons name="warning-outline" size={18} color="#b45309" />
                <Text style={styles.warnText}>
                  HPP ini sudah di-set manual sebelumnya. Menyimpan HPP baru akan
                  menggantikan HPP lama melalui 2 entri stok opname.
                </Text>
              </View>
            )}

            <View style={styles.infoBox}>
              <Ionicons name="information-circle-outline" size={18} color="#1d4ed8" />
              <View style={{ flex: 1 }}>
                <Text style={styles.infoTitle}>Alur Penyesuaian Otomatis:</Text>
                <Text style={styles.infoText}>
                  1. Stok opname ke 0 (reset sementara dengan HPP lama){'\n'}
                  2. Stok opname ulang {item?.on_hand || 0} unit dengan HPP baru{'\n'}
                  Kedua entri tercatat transparan di Kartu Stok gudang.
                </Text>
              </View>
            </View>

            <Text style={styles.label}>HPP Baru per Unit (Rp)</Text>
            <View style={styles.inputWrap}>
              <Text style={styles.prefix}>Rp</Text>
              <TextInput
                style={styles.input}
                keyboardType="decimal-pad"
                placeholder="Masukkan HPP per unit"
                placeholderTextColor="#9ca3af"
                value={hppInput}
                onChangeText={setHppInput}
                editable={!saving}
                autoFocus
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={saving}
            >
              <Text style={styles.cancelText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.saveBtn,
                (saving || !hppInput.trim()) && { opacity: 0.6 },
              ]}
              onPress={handleSubmit}
              disabled={saving || !hppInput.trim()}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="checkmark" size={18} color="#fff" />
                  <Text style={styles.saveText}>Set HPP</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  subtitle: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 1,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  itemSummary: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 12,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  itemSku: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  currentHpp: {
    fontSize: 12,
    color: '#374151',
    marginTop: 6,
  },
  currentHppStrong: {
    fontWeight: '700',
    color: '#111827',
  },
  warnBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 11,
    borderRadius: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    marginBottom: 10,
  },
  warnText: {
    flex: 1,
    fontSize: 12,
    color: '#92400e',
    lineHeight: 17,
  },
  infoBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 11,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    marginBottom: 14,
  },
  infoTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e40af',
    marginBottom: 2,
  },
  infoText: {
    fontSize: 12,
    color: '#1e3a8a',
    lineHeight: 17,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
    height: 46,
  },
  prefix: {
    fontSize: 14,
    fontWeight: '700',
    color: '#6b7280',
    marginRight: 6,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  saveBtn: {
    flex: 1.5,
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
});
