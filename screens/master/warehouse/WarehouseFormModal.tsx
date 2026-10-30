import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Switch,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { EcommerceShop, WarehouseRecord, WarehouseType } from './types';

interface WarehouseFormModalProps {
  visible: boolean;
  editingWarehouse: WarehouseRecord | null;
  shops: EcommerceShop[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    type: WarehouseType;
    shop_id: number | null;
    is_active: boolean;
  }) => void;
}

export default function WarehouseFormModal({
  visible,
  editingWarehouse,
  shops,
  submitting,
  onClose,
  onSubmit,
}: WarehouseFormModalProps): React.JSX.Element {
  const [name, setName] = useState('');
  const [type, setType] = useState<WarehouseType>('CUSTOM');
  const [shopId, setShopId] = useState<number | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [showShopPicker, setShowShopPicker] = useState(false);
  const [shopQuery, setShopQuery] = useState('');
  const [nameError, setNameError] = useState('');

  useEffect(() => {
    if (visible) {
      if (editingWarehouse) {
        setName(editingWarehouse.name || '');
        setType(editingWarehouse.type || 'CUSTOM');
        setShopId(editingWarehouse.shop_id ?? null);
        setIsActive(editingWarehouse.is_active !== false);
      } else {
        setName('');
        setType('CUSTOM');
        setShopId(null);
        setIsActive(true);
      }
      setShowShopPicker(false);
      setShopQuery('');
      setNameError('');
    }
  }, [visible, editingWarehouse]);

  const selectedShop = shops.find((s) => Number(s.id) === Number(shopId)) || null;

  const filteredShops = shops.filter((s) => {
    const q = shopQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name?.toLowerCase().includes(q) ||
      s.platform?.toLowerCase().includes(q) ||
      String(s.id).includes(q)
    );
  });

  const handlePressSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Nama gudang wajib diisi');
      return;
    }
    setNameError('');
    onSubmit({
      name: trimmed,
      type,
      shop_id: shopId,
      is_active: isActive,
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => !submitting && onClose()}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={() => !submitting && onClose()}
        />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIcon}>
                <Ionicons name="business" size={18} color="#d97706" />
              </View>
              <Text style={styles.title}>
                {editingWarehouse ? 'Edit Gudang' : 'Tambah Gudang Baru'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => !submitting && onClose()}
              disabled={submitting}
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
            {/* Nama Gudang */}
            <Text style={styles.label}>
              Nama Gudang <Text style={styles.req}>*</Text>
            </Text>
            <TextInput
              style={[styles.input, !!nameError && styles.inputError]}
              placeholder="Contoh: Gudang Cabang Surabaya"
              placeholderTextColor="#9ca3af"
              value={name}
              onChangeText={(txt) => {
                setName(txt);
                if (nameError) setNameError('');
              }}
              editable={!submitting}
            />
            {!!nameError && <Text style={styles.errorText}>{nameError}</Text>}

            {/* Tipe Gudang */}
            <Text style={[styles.label, { marginTop: 14 }]}>Tipe Gudang</Text>
            <View style={styles.typeRow}>
              <TouchableOpacity
                style={[styles.typeCard, type === 'CUSTOM' && styles.typeCardActive]}
                onPress={() => !submitting && setType('CUSTOM')}
                disabled={submitting}
              >
                <Ionicons
                  name="cube-outline"
                  size={18}
                  color={type === 'CUSTOM' ? '#d97706' : '#6b7280'}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.typeCardTitle,
                      type === 'CUSTOM' && styles.typeCardTitleActive,
                    ]}
                  >
                    Custom
                  </Text>
                  <Text style={styles.typeCardDesc}>Gudang reguler / cabang</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.typeCard,
                  type === 'SHOPEE_BOOKING_PENDING' && styles.typeCardActive,
                ]}
                onPress={() => !submitting && setType('SHOPEE_BOOKING_PENDING')}
                disabled={submitting}
              >
                <Ionicons
                  name="airplane-outline"
                  size={18}
                  color={type === 'SHOPEE_BOOKING_PENDING' ? '#d97706' : '#6b7280'}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.typeCardTitle,
                      type === 'SHOPEE_BOOKING_PENDING' && styles.typeCardTitleActive,
                    ]}
                  >
                    Shopee Booking
                  </Text>
                  <Text style={styles.typeCardDesc}>Stok pengiriman kilat</Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Toko Terkait */}
            <Text style={[styles.label, { marginTop: 14 }]}>Toko Terkait (Opsional)</Text>
            <TouchableOpacity
              style={styles.selectorBtn}
              onPress={() => !submitting && setShowShopPicker(!showShopPicker)}
              disabled={submitting}
            >
              <View style={{ flex: 1 }}>
                {selectedShop ? (
                  <Text style={styles.selectorText} numberOfLines={1}>
                    {selectedShop.name} ({selectedShop.platform})
                  </Text>
                ) : (
                  <Text style={styles.selectorPlaceholder}>Tidak ada (Umum)</Text>
                )}
              </View>
              <Ionicons
                name={showShopPicker ? 'chevron-up' : 'chevron-down'}
                size={18}
                color="#6b7280"
              />
            </TouchableOpacity>

            {showShopPicker && (
              <View style={styles.shopPickerBox}>
                <View style={styles.shopSearchRow}>
                  <Ionicons name="search" size={16} color="#9ca3af" />
                  <TextInput
                    style={styles.shopSearchInput}
                    placeholder="Cari toko..."
                    placeholderTextColor="#9ca3af"
                    value={shopQuery}
                    onChangeText={setShopQuery}
                  />
                  {shopQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setShopQuery('')}>
                      <Ionicons name="close-circle" size={16} color="#9ca3af" />
                    </TouchableOpacity>
                  )}
                </View>

                <ScrollView style={{ maxHeight: 170 }} nestedScrollEnabled>
                  <TouchableOpacity
                    style={[styles.shopOption, shopId === null && styles.shopOptionActive]}
                    onPress={() => {
                      setShopId(null);
                      setShowShopPicker(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.shopOptionText,
                        shopId === null && styles.shopOptionTextActive,
                      ]}
                    >
                      Tidak ada (Umum)
                    </Text>
                    {shopId === null && (
                      <Ionicons name="checkmark-circle" size={18} color="#f59e0b" />
                    )}
                  </TouchableOpacity>

                  {filteredShops.map((shop) => {
                    const selected = Number(shop.id) === Number(shopId);
                    return (
                      <TouchableOpacity
                        key={shop.id}
                        style={[styles.shopOption, selected && styles.shopOptionActive]}
                        onPress={() => {
                          setShopId(Number(shop.id));
                          setShowShopPicker(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.shopOptionText,
                              selected && styles.shopOptionTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {shop.name}
                          </Text>
                          <Text style={styles.shopPlatformText}>{shop.platform}</Text>
                        </View>
                        {selected && (
                          <Ionicons name="checkmark-circle" size={18} color="#f59e0b" />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Status Aktif */}
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.switchTitle}>Status Gudang Aktif</Text>
                <Text style={styles.switchSub}>
                  Gudang aktif dapat dipilih pada transaksi dan sinkronisasi stok
                </Text>
              </View>
              <Switch
                value={isActive}
                onValueChange={setIsActive}
                disabled={submitting}
                trackColor={{ false: '#d1d5db', true: '#fde68a' }}
                thumbColor={isActive ? '#f59e0b' : '#f3f4f6'}
              />
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={submitting}
            >
              <Text style={styles.cancelBtnText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveBtn, submitting && { opacity: 0.7 }]}
              onPress={handlePressSave}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="checkmark" size={18} color="#fff" />
                  <Text style={styles.saveBtnText}>
                    {editingWarehouse ? 'Simpan Perubahan' : 'Buat Gudang'}
                  </Text>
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
    maxHeight: '88%',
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
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#fef3c7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
  },
  req: {
    color: '#dc2626',
  },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
    backgroundColor: '#f9fafb',
  },
  inputError: {
    borderColor: '#dc2626',
    backgroundColor: '#fef2f2',
  },
  errorText: {
    color: '#dc2626',
    fontSize: 12,
    marginTop: 4,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  typeCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
  },
  typeCardActive: {
    borderColor: '#f59e0b',
    backgroundColor: '#fffbeb',
  },
  typeCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
  },
  typeCardTitleActive: {
    color: '#b45309',
  },
  typeCardDesc: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 1,
  },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#f9fafb',
  },
  selectorText: {
    fontSize: 14,
    color: '#111827',
    fontWeight: '500',
  },
  selectorPlaceholder: {
    fontSize: 14,
    color: '#6b7280',
  },
  shopPickerBox: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  shopSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
    backgroundColor: '#f9fafb',
  },
  shopSearchInput: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    paddingVertical: 2,
  },
  shopOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f9fafb',
  },
  shopOptionActive: {
    backgroundColor: '#fffbeb',
  },
  shopOptionText: {
    fontSize: 13,
    color: '#374151',
    fontWeight: '500',
  },
  shopOptionTextActive: {
    color: '#b45309',
    fontWeight: '700',
  },
  shopPlatformText: {
    fontSize: 11,
    color: '#9ca3af',
    marginTop: 1,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  switchSub: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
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
  cancelBtnText: {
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
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
});
