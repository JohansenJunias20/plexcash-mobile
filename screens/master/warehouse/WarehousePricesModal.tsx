import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import {
  WarehouseStockItem,
  calcHargaFromMargin,
  calcMarginPercent,
  formatRupiah,
} from './types';

interface EditableGrosirRow {
  min_qty: string;
  harga_grosir: string;
  persen: string;
}

interface WarehousePricesModalProps {
  visible: boolean;
  item: WarehouseStockItem | null;
  warehouseId: number | null;
  warehouseName?: string;
  canSeeHpp: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export default function WarehousePricesModal({
  visible,
  item,
  warehouseId,
  warehouseName,
  canSeeHpp,
  onClose,
  onSaved,
}: WarehousePricesModalProps): React.JSX.Element {
  const [hargaJual, setHargaJual] = useState('');
  const [persenJual, setPersenJual] = useState('');
  const [grosirLevels, setGrosirLevels] = useState<EditableGrosirRow[]>([]);
  const [saving, setSaving] = useState(false);

  // Paritas dengan WarehousePricesModal.tsx di web: persentase margin dihitung dari HPP gudang
  const hpp: number = Number(item?.hpp) || 0;

  useEffect(() => {
    if (visible && item) {
      const hj =
        item.harga_jual !== null && item.harga_jual !== undefined
          ? String(item.harga_jual)
          : '';
      setHargaJual(hj);
      setPersenJual(calcMarginPercent(hj, hpp));
      setGrosirLevels(
        (item.grosir_levels || []).map((g) => ({
          min_qty: g.min_qty !== undefined && g.min_qty !== null ? String(g.min_qty) : '',
          harga_grosir:
            g.harga_grosir !== undefined && g.harga_grosir !== null
              ? String(g.harga_grosir)
              : '',
          persen: calcMarginPercent(g.harga_grosir, hpp),
        }))
      );
    }
  }, [visible, item, hpp]);

  const handleHargaJualChange = (val: string) => {
    setHargaJual(val);
    setPersenJual(calcMarginPercent(val, hpp));
  };

  const handlePersenJualChange = (val: string) => {
    setPersenJual(val);
    setHargaJual(calcHargaFromMargin(val, hpp));
  };

  const handleGrosirMinQtyChange = (index: number, val: string) => {
    setGrosirLevels((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], min_qty: val };
      return next;
    });
  };

  const handleGrosirHargaChange = (index: number, val: string) => {
    setGrosirLevels((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        harga_grosir: val,
        persen: calcMarginPercent(val, hpp),
      };
      return next;
    });
  };

  const handleGrosirPersenChange = (index: number, val: string) => {
    setGrosirLevels((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        persen: val,
        harga_grosir: calcHargaFromMargin(val, hpp),
      };
      return next;
    });
  };

  const addGrosirLevel = () => {
    setGrosirLevels((prev) => [...prev, { min_qty: '', harga_grosir: '', persen: '' }]);
  };

  const removeGrosirLevel = (index: number) => {
    setGrosirLevels((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    if (!item || !warehouseId) return;

    const trimmedHj = hargaJual.trim();
    if (trimmedHj !== '' && (Number.isNaN(Number(trimmedHj)) || Number(trimmedHj) < 0)) {
      Alert.alert('Validasi', 'Nominal Harga Jual harus berupa angka >= 0');
      return;
    }

    for (let i = 0; i < grosirLevels.length; i++) {
      const lvl = grosirLevels[i];
      const minQtyNum = Number(lvl.min_qty);
      const hgNum = Number(lvl.harga_grosir);
      if (!lvl.min_qty.trim() || Number.isNaN(minQtyNum) || minQtyNum <= 0) {
        Alert.alert('Validasi', `Min Qty pada Level ${i + 1} harus lebih dari 0`);
        return;
      }
      if (!lvl.harga_grosir.trim() || Number.isNaN(hgNum) || hgNum < 0) {
        Alert.alert('Validasi', `Harga Grosir pada Level ${i + 1} harus berupa angka >= 0`);
        return;
      }
    }

    try {
      setSaving(true);
      const res = await ApiService.post('/warehouse/item-prices', {
        warehouse_id: warehouseId,
        id_masterbarang: item.id,
        harga_jual: trimmedHj === '' ? null : Number(trimmedHj),
        grosir_levels: grosirLevels.map((g, idx) => ({
          level: idx + 1,
          min_qty: Number(g.min_qty),
          harga_grosir: Number(g.harga_grosir),
        })),
      });

      if (res?.status) {
        Alert.alert('Sukses', res.message || 'Harga barang di gudang berhasil disimpan');
        onSaved();
        onClose();
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan harga gudang');
      }
    } catch (e: any) {
      const msg =
        e?.message === 'Forbidden'
          ? 'Akun Anda tidak memiliki izin untuk menyimpan harga gudang'
          : e?.message || 'Terjadi kesalahan saat menyimpan harga';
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
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.title} numberOfLines={1}>
                Set Harga Gudang
              </Text>
              <Text style={styles.subtitle} numberOfLines={2}>
                {item?.nama || item?.sku || '-'}
                {warehouseName ? ` • ${warehouseName}` : ''}
              </Text>
              {canSeeHpp && (
                <View style={styles.hppBadge}>
                  <Text style={styles.hppBadgeText}>
                    {hpp > 0
                      ? `HPP Gudang: ${formatRupiah(hpp)}`
                      : 'HPP Gudang belum tersedia'}
                  </Text>
                </View>
              )}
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
            contentContainerStyle={{ paddingBottom: 18 }}
            keyboardShouldPersistTaps="handled"
          >
            {/* Harga Jual Normal */}
            <Text style={styles.sectionTitle}>Harga Jual (Normal)</Text>
            <View style={styles.rowInputs}>
              <View style={{ flex: canSeeHpp ? 1.35 : 1 }}>
                <Text style={styles.fieldLabel}>Nominal Harga Jual</Text>
                <View style={styles.adornedInput}>
                  <Text style={styles.prefix}>Rp</Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="numeric"
                    placeholder="Kosong = ikut master"
                    placeholderTextColor="#9ca3af"
                    value={hargaJual}
                    onChangeText={handleHargaJualChange}
                    editable={!saving}
                  />
                </View>
              </View>

              {canSeeHpp && (
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Margin HPP</Text>
                  <View
                    style={[
                      styles.adornedInput,
                      !hpp && styles.adornedInputDisabled,
                    ]}
                  >
                    <TextInput
                      style={styles.textInput}
                      keyboardType="decimal-pad"
                      placeholder={hpp ? '0' : 'N/A'}
                      placeholderTextColor="#9ca3af"
                      value={persenJual}
                      onChangeText={handlePersenJualChange}
                      editable={!saving && hpp > 0}
                    />
                    <Text style={styles.suffix}>%</Text>
                  </View>
                </View>
              )}
            </View>

            {/* Harga Grosir Bertingkat */}
            <View style={styles.grosirHeader}>
              <Text style={styles.sectionTitle}>Harga Grosir (Bertingkat)</Text>
              <TouchableOpacity
                style={styles.addLevelBtn}
                onPress={addGrosirLevel}
                disabled={saving}
              >
                <Ionicons name="add-circle-outline" size={16} color="#d97706" />
                <Text style={styles.addLevelText}>Tambah Level</Text>
              </TouchableOpacity>
            </View>

            {grosirLevels.length === 0 ? (
              <View style={styles.emptyGrosir}>
                <Text style={styles.emptyGrosirText}>
                  Belum ada harga grosir khusus di gudang ini.
                </Text>
              </View>
            ) : (
              grosirLevels.map((grosir, index) => (
                <View key={index} style={styles.grosirCard}>
                  <View style={styles.grosirCardHeader}>
                    <Text style={styles.grosirCardTitle}>Level {index + 1}</Text>
                    <TouchableOpacity
                      onPress={() => removeGrosirLevel(index)}
                      disabled={saving}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Ionicons name="trash-outline" size={18} color="#dc2626" />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.rowInputs}>
                    <View style={{ flex: 0.85 }}>
                      <Text style={styles.fieldLabel}>Min Qty</Text>
                      <View style={styles.adornedInput}>
                        <TextInput
                          style={styles.textInput}
                          keyboardType="numeric"
                          placeholder="0"
                          placeholderTextColor="#9ca3af"
                          value={grosir.min_qty}
                          onChangeText={(v) => handleGrosirMinQtyChange(index, v)}
                          editable={!saving}
                        />
                      </View>
                    </View>

                    <View style={{ flex: 1.35 }}>
                      <Text style={styles.fieldLabel}>Harga Grosir</Text>
                      <View style={styles.adornedInput}>
                        <Text style={styles.prefix}>Rp</Text>
                        <TextInput
                          style={styles.textInput}
                          keyboardType="numeric"
                          placeholder="0"
                          placeholderTextColor="#9ca3af"
                          value={grosir.harga_grosir}
                          onChangeText={(v) => handleGrosirHargaChange(index, v)}
                          editable={!saving}
                        />
                      </View>
                    </View>

                    {canSeeHpp && (
                      <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>Margin</Text>
                        <View
                          style={[
                            styles.adornedInput,
                            !hpp && styles.adornedInputDisabled,
                          ]}
                        >
                          <TextInput
                            style={styles.textInput}
                            keyboardType="decimal-pad"
                            placeholder={hpp ? '0' : 'N/A'}
                            placeholderTextColor="#9ca3af"
                            value={grosir.persen}
                            onChangeText={(v) => handleGrosirPersenChange(index, v)}
                            editable={!saving && hpp > 0}
                          />
                          <Text style={styles.suffix}>%</Text>
                        </View>
                      </View>
                    )}
                  </View>
                </View>
              ))
            )}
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
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.saveText}>Simpan Harga</Text>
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  subtitle: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
  },
  hppBadge: {
    alignSelf: 'flex-start',
    marginTop: 6,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  hppBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1d4ed8',
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 8,
  },
  rowInputs: {
    flexDirection: 'row',
    gap: 8,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6b7280',
    marginBottom: 4,
  },
  adornedInput: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 9,
    paddingHorizontal: 10,
    backgroundColor: '#f9fafb',
    height: 42,
  },
  adornedInputDisabled: {
    backgroundColor: '#f3f4f6',
    opacity: 0.65,
  },
  prefix: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6b7280',
    marginRight: 5,
  },
  suffix: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6b7280',
    marginLeft: 4,
  },
  textInput: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
    paddingVertical: 4,
  },
  grosirHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 4,
  },
  addLevelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  addLevelText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#b45309',
  },
  emptyGrosir: {
    padding: 14,
    borderRadius: 10,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
  },
  emptyGrosirText: {
    fontSize: 12,
    color: '#6b7280',
  },
  grosirCard: {
    marginBottom: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#fff',
  },
  grosirCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  grosirCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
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
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
});
