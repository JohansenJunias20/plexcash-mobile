import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Image,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  FlashSaleService,
  IAutoFlashSaleItem,
  translateShopeeError,
} from '../../../../services/ecommerce/flashSaleService';
import { useRequestGuard } from '../../../../hooks/useRequestGuard';

interface AutoFlashSaleTabProps {
  idEcommerce: number;
}

export default function AutoFlashSaleTab({ idEcommerce }: AutoFlashSaleTabProps) {
  const { begin, isCurrent } = useRequestGuard();
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [items, setItems] = useState<IAutoFlashSaleItem[]>([]);
  const [lookupMap, setLookupMap] = useState<Record<string, any>>({});
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState(false);

  // Edit harga/stok (satu baris atau banyak baris terpilih), sama seperti di website
  const [editIds, setEditIds] = useState<number[]>([]);
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const fetchItems = useCallback(async () => {
    const requestId = begin(); // permintaan toko sebelumnya yang belum selesai otomatis diabaikan
    if (!idEcommerce) return;
    setLoading(true);
    try {
      const [res, catalog] = await Promise.all([
        FlashSaleService.getAutoFlashSaleList(idEcommerce),
        FlashSaleService.getProductCatalog(idEcommerce),
      ]);
      if (!isCurrent(requestId)) return;
      if (catalog && catalog.lookupMap) {
        setLookupMap(catalog.lookupMap);
      }
      if (res.status && Array.isArray(res.data)) {
        setItems(res.data);
      } else {
        setItems([]);
      }
      setSelectedIds(new Set());
    } catch (err) {
      console.error('[AutoFlashSaleTab] Error fetching auto items:', err);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [idEcommerce, begin, isCurrent]);

  useEffect(() => {
    setSearchQuery('');
    fetchItems();
  }, [fetchItems]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchItems();
    setRefreshing(false);
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase().trim();
    return items.filter((item) => {
      const cat = lookupMap[String(item.item_id)];
      const displayName =
        cat?.name ||
        (item.product_name && item.product_name !== 'Unknown Product'
          ? item.product_name
          : '') ||
        item.item_name ||
        item.name ||
        '';
      const displaySku =
        cat?.sku ||
        (item.sku && item.sku !== '-' ? item.sku : '') ||
        item.item_sku ||
        '';
      const itemIdStr = String(item.item_id || '');

      return (
        displayName.toLowerCase().includes(q) ||
        displaySku.toLowerCase().includes(q) ||
        itemIdStr.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, lookupMap]);

  const selectAll = () => {
    const visibleIds = filteredItems.map((i) => i.id);
    const allVisibleSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const selectRejectedOnly = () => {
    const rejectedIds = filteredItems
      .filter((i) => i.last_sync_status === 'failed' || !!i.reason_failed)
      .map((i) => i.id);

    if (rejectedIds.length === 0) {
      Alert.alert('Info', 'Tidak ada item yang ditolak oleh Shopee.');
      return;
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      rejectedIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleDeleteSelected = () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0) return;

    Alert.alert(
      'Hapus Konfigurasi Otomatis',
      `Apakah Anda yakin ingin menghapus ${idsToDelete.length} item dari pendaftaran otomatis Flash Sale?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              const res = await FlashSaleService.deleteAutoFlashSaleItems(
                idEcommerce,
                idsToDelete
              );
              if (res.status) {
                Alert.alert('Sukses', 'Item berhasil dihapus dari konfigurasi otomatis.');
                fetchItems();
              } else {
                Alert.alert('Gagal', res.reason || 'Gagal menghapus item.');
              }
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Gagal menghubungi server.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  };

  const openEdit = (ids: number[]) => {
    if (ids.length === 0) return;
    // Satu baris: kolom terisi nilai sekarang. Banyak baris: kosong, nilai yang diisi berlaku untuk semuanya.
    const single = ids.length === 1 ? items.find((i) => i.id === ids[0]) : undefined;
    setEditIds(ids);
    setEditPrice(single ? String(Number(single.flash_price)) : '');
    setEditStock(single ? String(single.stock_allocated) : '');
    setEditError(null);
  };

  const closeEdit = () => {
    if (saving) return;
    setEditIds([]);
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    const priceText = editPrice.trim();
    const stockText = editStock.trim();
    if (priceText === '' && stockText === '') {
      setEditError('Isi harga atau stok yang ingin diubah');
      return;
    }
    const price = priceText !== '' ? Number(priceText) : undefined;
    const stock = stockText !== '' ? Number(stockText) : undefined;
    if ((price !== undefined && !(price > 0)) || (stock !== undefined && !(stock > 0))) {
      setEditError('Harga dan stok harus lebih dari 0');
      return;
    }
    if (stock !== undefined && !Number.isInteger(stock)) {
      setEditError('Stok harus berupa bilangan bulat');
      return;
    }

    const payload = editIds.map((id) => ({
      id,
      ...(price !== undefined ? { flash_price: price } : {}),
      ...(stock !== undefined ? { stock_allocated: stock } : {}),
    }));

    setSaving(true);
    setEditError(null);
    try {
      const res = await FlashSaleService.updateAutoFlashSaleItems(payload);
      if (!res.status) {
        setEditError(typeof res.reason === 'string' ? res.reason : 'Gagal menyimpan perubahan');
        return;
      }
      let msg = `${res.updated ?? payload.length} konfigurasi diubah.`;
      if ((res.sessions_total ?? 0) > 0) {
        msg += ` ${res.sessions_updated ?? 0}/${res.sessions_total} sesi flash sale akan datang ikut diperbarui.`;
      } else {
        msg += ' Belum ada sesi akan datang yang memuat produk ini.';
      }
      if (res.failures && res.failures.length > 0) {
        msg += `\n\nDitolak Shopee:\n${res.failures.join('\n')}`;
      }
      setEditIds([]);
      await fetchItems();
      Alert.alert('Berhasil', msg);
    } catch (err: any) {
      setEditError(err?.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const rejectedCount = useMemo(() => {
    return filteredItems.filter((i) => i.last_sync_status === 'failed' || !!i.reason_failed).length;
  }, [filteredItems]);

  return (
    <View style={styles.container}>
      {/* Search Bar */}
      {items.length > 0 && (
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={18} color="#9CA3AF" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama produk, SKU, Item ID..."
            placeholderTextColor="#9CA3AF"
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Action Toolbar */}
      {items.length > 0 && (
        <View style={styles.toolbar}>
          <TouchableOpacity style={styles.toolBtn} onPress={selectAll}>
            <Ionicons
              name={
                filteredItems.length > 0 &&
                filteredItems.every((i) => selectedIds.has(i.id))
                  ? 'checkbox'
                  : 'square-outline'
              }
              size={18}
              color="#4B5563"
            />
            <Text style={styles.toolBtnText}>
              {filteredItems.length > 0 &&
              filteredItems.every((i) => selectedIds.has(i.id))
                ? 'Batal Semua'
                : 'Pilih Semua'}
            </Text>
          </TouchableOpacity>

          {rejectedCount > 0 && (
            <TouchableOpacity style={styles.rejectedFilterBtn} onPress={selectRejectedOnly}>
              <Ionicons name="filter-circle" size={18} color="#DC2626" />
              <Text style={styles.rejectedFilterText}>
                Pilih Yang Ditolak ({rejectedCount})
              </Text>
            </TouchableOpacity>
          )}

          {selectedIds.size > 0 && (
            <TouchableOpacity
              style={styles.editSelectedBtn}
              onPress={() => openEdit(Array.from(selectedIds))}
              disabled={deleting}
            >
              <Ionicons name="create-outline" size={16} color="#FFFFFF" />
              <Text style={styles.deleteSelectedText}>
                Edit ({selectedIds.size})
              </Text>
            </TouchableOpacity>
          )}

          {selectedIds.size > 0 && (
            <TouchableOpacity
              style={styles.deleteSelectedBtn}
              onPress={handleDeleteSelected}
              disabled={deleting}
            >
              <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
              <Text style={styles.deleteSelectedText}>
                Hapus ({selectedIds.size})
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Items List */}
      {loading && !refreshing ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#EE4D2D" />
          <Text style={styles.centerText}>Memuat item otomatis...</Text>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons name="repeat-outline" size={48} color="#D1D5DB" />
          <Text style={styles.emptyTitle}>Belum Ada Produk Auto Flash Sale</Text>
          <Text style={styles.emptySubtitle}>
            Aktifkan opsi "Perbarui flash sale otomatis" saat membuat sesi Flash Sale baru agar produk didaftarkan otomatis ke Shopee setiap hari.
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          ListEmptyComponent={
            items.length > 0 && filteredItems.length === 0 ? (
              <View style={styles.centerBox}>
                <Ionicons name="search-outline" size={48} color="#D1D5DB" />
                <Text style={styles.emptyTitle}>Tidak Ditemukan</Text>
                <Text style={styles.emptySubtitle}>
                  Tidak ada produk auto flash sale yang cocok dengan "{searchQuery}"
                </Text>
              </View>
            ) : null
          }
          keyExtractor={(item) => String(item.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isSelected = selectedIds.has(item.id);
            const isFailed = item.last_sync_status === 'failed' || !!item.reason_failed;
            // Backend menyimpan status huruf kecil ('active' / 'finished'), jadi bandingkan tanpa peduli kapital
            const isActive = String(item.status || '').toLowerCase() === 'active';
            const friendlyErr = translateShopeeError(item.reason_failed || '');

            const cat = lookupMap[String(item.item_id)];
            const displayName =
              cat?.name ||
              (item.product_name && item.product_name !== 'Unknown Product'
                ? item.product_name
                : '') ||
              item.item_name ||
              item.name ||
              `Produk Shopee #${item.item_id}`;
            const displayImage = cat?.picture || item.picture || item.image;
            const displaySku =
              cat?.sku ||
              (item.sku && item.sku !== '-' ? item.sku : '') ||
              item.item_sku ||
              '';

            return (
              <TouchableOpacity
                style={[styles.itemCard, isFailed && styles.itemCardFailed]}
                activeOpacity={0.9}
                onPress={() => toggleSelect(item.id)}
              >
                <View style={styles.cardHeader}>
                  <TouchableOpacity
                    onPress={() => toggleSelect(item.id)}
                    style={styles.checkboxContainer}
                  >
                    <Ionicons
                      name={isSelected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={isSelected ? '#EE4D2D' : '#9CA3AF'}
                    />
                  </TouchableOpacity>

                  {displayImage ? (
                    <Image
                      source={{ uri: displayImage }}
                      style={styles.productThumb}
                    />
                  ) : (
                    <View style={styles.productThumbPlaceholder}>
                      <Ionicons name="image-outline" size={18} color="#9CA3AF" />
                    </View>
                  )}

                  <View style={styles.cardTitleCol}>
                    <Text style={styles.itemName} numberOfLines={2}>
                      {displayName}
                    </Text>
                    {displaySku ? (
                      <Text style={styles.itemSku}>SKU: {displaySku}</Text>
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.statusChip,
                      isActive ? styles.statusChipActive : styles.statusChipEnded,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusChipText,
                        isActive ? styles.statusChipTextActive : styles.statusChipTextEnded,
                      ]}
                    >
                      {isActive ? 'AKTIF' : 'BERAKHIR'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => openEdit([item.id])}
                    style={styles.cardEditBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="create-outline" size={18} color="#2563EB" />
                  </TouchableOpacity>
                </View>

                {/* Pricing & Quota row */}
                <View style={styles.metaRow}>
                  <View style={styles.metaCol}>
                    <Text style={styles.metaLabel}>Harga Promo</Text>
                    <Text style={styles.metaValPrice}>
                      Rp {item.flash_price.toLocaleString('id-ID')}
                    </Text>
                  </View>
                  <View style={styles.metaCol}>
                    <Text style={styles.metaLabel}>Stok per Sesi</Text>
                    <Text style={styles.metaVal}>{item.stock_allocated} unit</Text>
                  </View>
                  <View style={styles.metaCol}>
                    <Text style={styles.metaLabel}>Berakhir Pada</Text>
                    <Text style={styles.metaVal}>
                      {item.end_date ? item.end_date : 'Selamanya'}
                    </Text>
                  </View>
                </View>

                {/* Error Banner if Shopee Rejected */}
                {isFailed && (
                  <View style={styles.failedBox}>
                    <Ionicons name="alert-circle" size={16} color="#DC2626" />
                    <View style={{ flex: 1, marginLeft: 6 }}>
                      <Text style={styles.failedTitle}>Ditolak Shopee saat Sinkronisasi:</Text>
                      <Text style={styles.failedText}>{friendlyErr}</Text>
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* Edit Harga & Stok */}
      <Modal visible={editIds.length > 0} transparent animationType="fade" onRequestClose={closeEdit}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editIds.length === 1 ? 'Edit Harga & Stok' : `Edit ${editIds.length} Konfigurasi`}
            </Text>
            {editIds.length > 1 && (
              <Text style={styles.modalHint}>
                Kosongkan kolom yang tidak ingin diubah. Nilai yang diisi berlaku untuk semua produk terpilih.
              </Text>
            )}

            <Text style={styles.modalLabel}>Harga Promo (Rp)</Text>
            <TextInput
              style={styles.modalInput}
              value={editPrice}
              onChangeText={(t) => setEditPrice(t.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              placeholder={editIds.length > 1 ? 'Tidak diubah' : 'Harga promo'}
              editable={!saving}
            />

            <Text style={styles.modalLabel}>Stok per Sesi (unit)</Text>
            <TextInput
              style={styles.modalInput}
              value={editStock}
              onChangeText={(t) => setEditStock(t.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              placeholder={editIds.length > 1 ? 'Tidak diubah' : 'Stok per sesi'}
              editable={!saving}
            />

            <Text style={styles.modalHint}>
              Perubahan juga diterapkan ke sesi flash sale akan datang yang sudah memuat produk ini.
            </Text>

            {editError ? <Text style={styles.modalError}>{editError}</Text> : null}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={closeEdit} disabled={saving}>
                <Text style={styles.modalCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleSaveEdit} disabled={saving}>
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSaveText}>Simpan</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  editSelectedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  cardEditBtn: {
    marginLeft: 8,
    padding: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
  },
  modalTitle: { fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 8 },
  modalHint: { fontSize: 12, color: '#6B7280', marginTop: 8 },
  modalLabel: { fontSize: 13, fontWeight: '600', color: '#374151', marginTop: 12, marginBottom: 6 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
    backgroundColor: '#F9FAFB',
  },
  modalError: { color: '#DC2626', fontSize: 12, marginTop: 10 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 16, gap: 10 },
  modalCancelBtn: { paddingHorizontal: 16, paddingVertical: 10 },
  modalCancelText: { color: '#6B7280', fontWeight: '600' },
  modalSaveBtn: {
    backgroundColor: '#EE4D2D',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    minWidth: 90,
    alignItems: 'center',
  },
  modalSaveText: { color: '#FFFFFF', fontWeight: '700' },
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    gap: 10,
    flexWrap: 'wrap',
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  toolBtnText: {
    fontSize: 12,
    color: '#4B5563',
    fontWeight: '500',
  },
  rejectedFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  rejectedFilterText: {
    fontSize: 11,
    color: '#DC2626',
    fontWeight: '600',
  },
  deleteSelectedBtn: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EF4444',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  deleteSelectedText: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  centerText: {
    marginTop: 10,
    fontSize: 13,
    color: '#6B7280',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#374151',
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  listContent: {
    padding: 16,
    paddingBottom: 80,
  },
  itemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    marginBottom: 10,
  },
  itemCardFailed: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FFFBFB',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkboxContainer: {
    marginRight: 8,
  },
  productThumb: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
  },
  productThumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardTitleCol: {
    flex: 1,
    marginLeft: 8,
  },
  itemName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
  },
  itemSku: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 1,
  },
  statusChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusChipActive: {
    backgroundColor: '#DEF7EC',
  },
  statusChipEnded: {
    backgroundColor: '#F3F4F6',
  },
  statusChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  statusChipTextActive: {
    color: '#03543F',
  },
  statusChipTextEnded: {
    color: '#6B7280',
  },
  metaRow: {
    flexDirection: 'row',
    backgroundColor: '#F9FAFB',
    borderRadius: 6,
    padding: 8,
    marginTop: 10,
  },
  metaCol: {
    flex: 1,
  },
  metaLabel: {
    fontSize: 10,
    color: '#6B7280',
  },
  metaValPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EE4D2D',
    marginTop: 2,
  },
  metaVal: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1F2937',
    marginTop: 2,
  },
  failedBox: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
    alignItems: 'flex-start',
  },
  failedTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  failedText: {
    fontSize: 11,
    color: '#B91C1C',
    marginTop: 1,
    lineHeight: 15,
  },
});
