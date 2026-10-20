import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { showMessage } from 'react-native-flash-message';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

interface BindMassalModalProps {
  visible: boolean;
  selectedIds: (number | string)[];
  idEcommerce: number;
  onClose: () => void;
  onSuccess: () => void;
}

type BindType = 'barang' | 'bundling';

const TYPE_LABEL: Record<BindType, string> = { barang: 'Master Barang', bundling: 'Bundling' };

// Listing yang dilewati karena sudah terikat ke jenis lain (barang/bundling/resep)
interface BindConflict {
  id_import: number;
  nama: string;
  sku: string;
  existing_kind: 'masterbarang' | 'bundling' | 'recipe';
  existing_kind_label: string;
  existing_sku: string | null;
  existing_nama: string | null;
}

// Listing yang gagal di-bind (SKU kosong / tidak ditemukan)
interface BindFailed {
  id_import: number;
  nama: string;
  sku: string;
  reason: string;
  hint: string;
}

interface BindResult {
  type: BindType;
  ids: (number | string)[];
  bound: number;
  already: number;
  failedCount: number;
  conflictCount: number;
  conflictReasons: string[];
  conflicts: BindConflict[];
  failed: BindFailed[];
  note?: string;
  // Ikatan lama sudah dilepas tetapi bind ke target baru belum dijalankan
  pendingRebind?: boolean;
}

const BindMassalModal: React.FC<BindMassalModalProps> = ({
  visible,
  selectedIds,
  idEcommerce,
  onClose,
  onSuccess,
}) => {
  const [bindType, setBindType] = useState<BindType>('barang');
  const [isBinding, setIsBinding] = useState(false);
  const [result, setResult] = useState<BindResult | null>(null);
  const [selectedConflicts, setSelectedConflicts] = useState<Set<number>>(new Set());
  const { begin, isCurrent, invalidate } = useRequestGuard();

  const toResult = (data: any, type: BindType, ids: (number | string)[], note?: string): BindResult => ({
    type,
    ids,
    bound: data?.bound_count || 0,
    already: data?.already_bound_count || 0,
    failedCount: data?.failed_sku_count || 0,
    conflictCount: data?.conflict_count || 0,
    conflictReasons: data?.conflict_reasons || [],
    conflicts: data?.conflicts || [],
    failed: data?.failed_items || [],
    note,
  });

  const showResult = (r: BindResult) => {
    setResult(r);
    // Semua listing yang dilewati terpilih secara default
    setSelectedConflicts(new Set(r.conflicts.map(c => c.id_import)));
  };

  const handleBind = async () => {
    if (selectedIds.length === 0) {
      showMessage({
        message: 'Peringatan',
        description: 'Tidak ada produk yang dipilih',
        type: 'warning',
      });
      return;
    }

    const requestId = begin();
    setIsBinding(true);

    try {
      const endpoint = bindType === 'barang' ? '/bind-barang-massal' : '/bind-bundling-massal';

      const response = await ApiService.post(endpoint, {
        ids: selectedIds,
        id_ecommerce: idEcommerce,
      });
      if (!isCurrent(requestId)) return;

      if (response?.status) {
        const r = toResult(response.data, bindType, [...selectedIds]);
        if (r.conflictCount > 0 || r.failedCount > 0) {
          // Ada yang dilewati/gagal: tampilkan rinciannya beserta aksi, jangan langsung menutup modal
          showResult(r);
        } else {
          showMessage({
            message: 'Berhasil',
            description: `Bind berhasil: ${r.bound + r.already}`,
            type: 'success',
            duration: 4000,
          });
          onSuccess();
        }
      } else {
        throw new Error(response?.reason || 'Bind gagal');
      }
    } catch (error: any) {
      if (!isCurrent(requestId)) return;
      console.error('Error binding products:', error);
      showMessage({
        message: 'Error',
        description: error.message || 'Gagal melakukan bind',
        type: 'danger',
        duration: 4000,
      });
    } finally {
      if (isCurrent(requestId)) setIsBinding(false);
    }
  };

  // Lepas ikatan lama listing yang dilewati, lalu (opsional) jalankan ulang bind dengan pilihan asli.
  // rebindOnly = hanya bind ulang (ikatan lama sudah dilepas sebelumnya), tanpa melepas ikatan lain.
  const handleResolve = async (alsoBind: boolean, rebindOnly = false) => {
    const current = result;
    if (!current) return;
    const conflictIds = rebindOnly ? [] : Array.from(selectedConflicts);
    if (conflictIds.length === 0 && !rebindOnly) return;

    const requestId = begin();
    setIsBinding(true);
    let releasedCount = 0;
    try {
      if (conflictIds.length > 0) {
        const unbind = await ApiService.patch('/unbind-konflik-import', { ids: conflictIds, target: current.type });
        if (!isCurrent(requestId)) return;
        if (!unbind?.status) throw new Error(unbind?.reason || 'Gagal melepas ikatan lama');
        releasedCount = unbind.data?.released_count || 0;
      }
      const releasedNote = releasedCount > 0 ? `${releasedCount} ikatan lama berhasil dilepas.` : undefined;

      if (!alsoBind) {
        const released = new Set<number>(conflictIds);
        const remaining = current.conflicts.filter(c => !released.has(c.id_import));
        setResult({
          ...current,
          conflicts: remaining,
          conflictCount: Math.max(0, current.conflictCount - releasedCount),
          note: `${releasedNote || 'Tidak ada ikatan lama yang perlu dilepas.'} Tekan "Bind sekarang" untuk mengikat produk tadi ke ${TYPE_LABEL[current.type]}.`,
          pendingRebind: true,
        });
        setSelectedConflicts(new Set(remaining.map(c => c.id_import)));
        return;
      }

      const endpoint = current.type === 'barang' ? '/bind-barang-massal' : '/bind-bundling-massal';
      const bind = await ApiService.post(endpoint, { ids: current.ids, id_ecommerce: idEcommerce });
      if (!isCurrent(requestId)) return;
      if (!bind?.status) {
        setResult({ ...current, note: `${releasedNote || ''} Bind ulang gagal, coba tekan "Bind sekarang".`.trim(), pendingRebind: true });
        throw new Error(bind?.reason || 'Bind gagal');
      }
      const r = toResult(bind.data, current.type, current.ids, releasedNote);
      if (r.conflictCount === 0 && r.failedCount === 0) {
        showMessage({
          message: 'Berhasil',
          description: `${releasedNote ? releasedNote + ' ' : ''}Bind berhasil: ${r.bound + r.already}`,
          type: 'success',
          duration: 4000,
        });
        onSuccess();
      } else {
        showResult(r);
      }
    } catch (error: any) {
      if (!isCurrent(requestId)) return;
      console.error('Error resolving bind conflicts:', error);
      showMessage({
        message: 'Error',
        description: error.message || 'Gagal memproses',
        type: 'danger',
        duration: 4000,
      });
    } finally {
      if (isCurrent(requestId)) setIsBinding(false);
    }
  };

  const toggleConflict = (id: number) => {
    setSelectedConflicts(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleClose = () => {
    if (isBinding) return;
    if (result) {
      // Hasil sudah ditampilkan: tutup + segarkan daftar produk (ikatan bisa saja sudah berubah)
      invalidate();
      setResult(null);
      setSelectedConflicts(new Set());
      onSuccess();
      return;
    }
    onClose();
  };

  const targetLabel = result ? TYPE_LABEL[result.type] : '';
  const allConflictsSelected = !!result && result.conflicts.length > 0 && selectedConflicts.size === result.conflicts.length;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          <View style={styles.header}>
            <Text style={styles.title}>{result ? `Hasil Bind ke ${targetLabel}` : 'Bind Massal'}</Text>
            <TouchableOpacity onPress={handleClose} disabled={isBinding}>
              <Ionicons name="close" size={24} color="#6b7280" />
            </TouchableOpacity>
          </View>

          {result ? (
            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
              {!!result.note && (
                <View style={styles.noteBox}>
                  <Ionicons name="checkmark-circle" size={20} color="#15803d" />
                  <Text style={styles.noteText}>{result.note}</Text>
                </View>
              )}

              <View style={styles.summaryRow}>
                <Text style={styles.summaryItem}>✅ {result.bound} berhasil (baru)</Text>
                <Text style={styles.summaryItem}>ℹ️ {result.already} sudah pernah di-bind</Text>
                <Text style={styles.summaryItem}>⚠️ {result.conflictCount} dilewati (sudah terikat ke jenis lain)</Text>
                <Text style={styles.summaryItem}>❌ {result.failedCount} gagal (SKU tidak cocok)</Text>
              </View>

              {result.conflictCount === 0 && result.failedCount === 0 && !result.pendingRebind && (
                <View style={styles.noteBox}>
                  <Ionicons name="checkmark-circle" size={20} color="#15803d" />
                  <Text style={styles.noteText}>Semua produk terpilih sudah terhubung ke {targetLabel}.</Text>
                </View>
              )}

              {result.conflictCount > 0 && (
                <View style={styles.warnBox}>
                  <Text style={styles.boxTitle}>⚠️ Dilewati: listing sudah terikat ke jenis lain</Text>
                  <Text style={styles.boxText}>
                    Satu listing marketplace hanya boleh terikat ke satu jenis (barang, bundling, atau resep). Jika terikat ganda,
                    pesanan bisa mengambil stok dari target yang salah dan gagal "stok tidak mencukupi".
                    {result.conflicts.length > 0 ? ` Pilih produk di bawah, lalu lepas ikatan lamanya agar bisa diikat ke ${targetLabel}.` : ''}
                  </Text>

                  {result.conflicts.length > 0 ? (
                    <>
                      <TouchableOpacity
                        style={styles.selectAllRow}
                        disabled={isBinding}
                        onPress={() => setSelectedConflicts(allConflictsSelected ? new Set() : new Set(result.conflicts.map(c => c.id_import)))}
                      >
                        <Ionicons
                          name={allConflictsSelected ? 'checkbox' : 'square-outline'}
                          size={22}
                          color={allConflictsSelected ? '#f59e0b' : '#9ca3af'}
                        />
                        <Text style={styles.selectAllText}>Pilih semua ({result.conflicts.length})</Text>
                      </TouchableOpacity>
                      {result.conflicts.map(c => (
                        <TouchableOpacity
                          key={c.id_import}
                          style={styles.itemRow}
                          disabled={isBinding}
                          onPress={() => toggleConflict(c.id_import)}
                        >
                          <Ionicons
                            name={selectedConflicts.has(c.id_import) ? 'checkbox' : 'square-outline'}
                            size={22}
                            color={selectedConflicts.has(c.id_import) ? '#f59e0b' : '#9ca3af'}
                          />
                          <View style={styles.itemContent}>
                            <Text style={styles.itemName} numberOfLines={2}>{c.nama}</Text>
                            <Text style={styles.itemSub}>SKU: {c.sku || '-'}</Text>
                            <Text style={styles.itemSub}>
                              Sekarang terikat ke {c.existing_kind_label}
                              {c.existing_sku || c.existing_nama ? ` "${c.existing_sku || c.existing_nama}"` : ''}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      ))}
                      {result.conflictCount > result.conflicts.length && (
                        <Text style={styles.itemSub}>
                          Dan {result.conflictCount - result.conflicts.length} produk lainnya tidak ditampilkan. Setelah ini selesai, jalankan Bind Massal lagi.
                        </Text>
                      )}
                      <Text style={styles.reassure}>
                        Melepas ikatan hanya menghapus hubungan listing ke target lamanya. Barang, bundling, resep, dan stok tidak berubah.
                      </Text>
                    </>
                  ) : (
                    <>
                      {result.conflictReasons.map((r, i) => (
                        <Text key={i} style={styles.itemSub}>• {r}</Text>
                      ))}
                      {result.conflictCount > result.conflictReasons.length && (
                        <Text style={styles.itemSub}>• dan {result.conflictCount - result.conflictReasons.length} lainnya</Text>
                      )}
                    </>
                  )}
                </View>
              )}

              {result.failed.length > 0 && (
                <View style={styles.errorBox}>
                  <Text style={styles.boxTitle}>❌ Gagal: SKU tidak cocok</Text>
                  <Text style={styles.boxText}>
                    Bind mencocokkan SKU produk marketplace dengan SKU di {targetLabel}. Pastikan penulisannya persis sama, atau buat dulu datanya.
                  </Text>
                  {result.failed.map(f => (
                    <View key={f.id_import} style={styles.failedRow}>
                      <Text style={styles.itemName} numberOfLines={2}>{f.nama}</Text>
                      <Text style={styles.itemSub}>{f.reason}</Text>
                      <Text style={styles.itemHint}>{f.hint}</Text>
                    </View>
                  ))}
                  {result.failedCount > result.failed.length && (
                    <Text style={styles.itemSub}>Dan {result.failedCount - result.failed.length} produk lainnya tidak ditampilkan.</Text>
                  )}
                </View>
              )}
            </ScrollView>
          ) : (
            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
              <View style={styles.infoBox}>
                <Ionicons name="information-circle" size={24} color="#3b82f6" />
                <Text style={styles.infoText}>
                  Sistem akan mencocokkan SKU produk dari marketplace dengan SKU di PlexSeller.
                  {'\n\n'}
                  Produk yang dipilih: <Text style={styles.infoBold}>{selectedIds.length}</Text>
                </Text>
              </View>

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Bind ke:</Text>

                <TouchableOpacity
                  style={[styles.radioOption, bindType === 'barang' && styles.radioOptionSelected]}
                  onPress={() => setBindType('barang')}
                  disabled={isBinding}
                >
                  <Ionicons
                    name={bindType === 'barang' ? 'radio-button-on' : 'radio-button-off'}
                    size={24}
                    color={bindType === 'barang' ? '#fbbf24' : '#9ca3af'}
                  />
                  <View style={styles.radioContent}>
                    <Text style={styles.radioLabel}>Master Barang</Text>
                    <Text style={styles.radioDescription}>Bind produk ke master barang utama</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.radioOption, bindType === 'bundling' && styles.radioOptionSelected]}
                  onPress={() => setBindType('bundling')}
                  disabled={isBinding}
                >
                  <Ionicons
                    name={bindType === 'bundling' ? 'radio-button-on' : 'radio-button-off'}
                    size={24}
                    color={bindType === 'bundling' ? '#fbbf24' : '#9ca3af'}
                  />
                  <View style={styles.radioContent}>
                    <Text style={styles.radioLabel}>Bundling</Text>
                    <Text style={styles.radioDescription}>Bind produk ke bundling</Text>
                  </View>
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}

          {result ? (
            <View style={styles.footerColumn}>
              {result.pendingRebind && (
                <TouchableOpacity
                  style={[styles.button, styles.bindButton, isBinding && styles.buttonDisabled]}
                  onPress={() => handleResolve(true, true)}
                  disabled={isBinding}
                >
                  {isBinding ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={styles.bindButtonText}>Bind sekarang ke {targetLabel}</Text>}
                </TouchableOpacity>
              )}
              {result.conflicts.length > 0 && (
                <>
                  <TouchableOpacity
                    style={[styles.button, styles.bindButton, (isBinding || selectedConflicts.size === 0) && styles.buttonDisabled]}
                    onPress={() => handleResolve(true)}
                    disabled={isBinding || selectedConflicts.size === 0}
                  >
                    {isBinding && !result.pendingRebind ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={styles.bindButtonText}>Lepas ikatan lama & bind ke {targetLabel} ({selectedConflicts.size})</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.button, styles.outlineButton, (isBinding || selectedConflicts.size === 0) && styles.buttonDisabled]}
                    onPress={() => handleResolve(false)}
                    disabled={isBinding || selectedConflicts.size === 0}
                  >
                    <Text style={styles.outlineButtonText}>Lepas ikatan lama saja ({selectedConflicts.size})</Text>
                  </TouchableOpacity>
                </>
              )}
              <TouchableOpacity style={[styles.button, styles.cancelButton]} onPress={handleClose} disabled={isBinding}>
                <Text style={styles.cancelButtonText}>Tutup</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.footer}>
              <TouchableOpacity style={[styles.button, styles.cancelButton]} onPress={handleClose} disabled={isBinding}>
                <Text style={styles.cancelButtonText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.button, styles.bindButton, isBinding && styles.buttonDisabled]} onPress={handleBind} disabled={isBinding}>
                {isBinding ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={styles.bindButtonText}>Bind Sekarang</Text>}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};


const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    width: '100%',
    maxWidth: 500,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1f2937',
    flex: 1,
    marginRight: 8,
  },
  content: {
    padding: 20,
  },
  infoBox: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    marginBottom: 20,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: '#1e40af',
    lineHeight: 20,
  },
  infoBold: {
    fontWeight: '700',
  },
  section: {
    gap: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 4,
  },
  radioOption: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    backgroundColor: '#ffffff',
  },
  radioOptionSelected: {
    borderColor: '#fbbf24',
    backgroundColor: '#fef3c7',
  },
  radioContent: {
    flex: 1,
    gap: 4,
  },
  radioLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f2937',
  },
  radioDescription: {
    fontSize: 13,
    color: '#6b7280',
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  footerColumn: {
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  button: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  cancelButton: {
    backgroundColor: '#f3f4f6',
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#6b7280',
  },
  bindButton: {
    backgroundColor: '#fbbf24',
  },
  bindButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#ffffff',
    textAlign: 'center',
  },
  outlineButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#f59e0b',
  },
  outlineButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#b45309',
    textAlign: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  noteBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    backgroundColor: '#f0fdf4',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    marginBottom: 12,
  },
  noteText: {
    flex: 1,
    fontSize: 13,
    color: '#166534',
    lineHeight: 19,
  },
  summaryRow: {
    gap: 4,
    marginBottom: 14,
  },
  summaryItem: {
    fontSize: 13,
    color: '#374151',
  },
  warnBox: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fcd34d',
    backgroundColor: '#fffbeb',
    gap: 8,
    marginBottom: 14,
  },
  errorBox: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
    gap: 8,
    marginBottom: 14,
  },
  boxTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1f2937',
  },
  boxText: {
    fontSize: 12.5,
    color: '#4b5563',
    lineHeight: 18,
  },
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  selectAllText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1f2937',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#fde68a',
  },
  itemContent: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1f2937',
  },
  itemSub: {
    fontSize: 12,
    color: '#6b7280',
  },
  itemHint: {
    fontSize: 12,
    color: '#92400e',
  },
  failedRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#fecaca',
    gap: 2,
  },
  reassure: {
    fontSize: 12,
    color: '#1e40af',
    backgroundColor: '#eff6ff',
    borderRadius: 8,
    padding: 8,
    lineHeight: 17,
  },
});

export default BindMassalModal;
