import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, Switch, Alert, ActivityIndicator, Modal, FlatList, KeyboardAvoidingView, Platform, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import moment from 'moment';
import DateTimePicker from '../../../components/AppDateTimePicker';

interface DiskonAddModalProps {
  onClose: () => void;
  onSuccess: () => void;
  initialItems?: any[];
  initialShop?: any;
}

// Produk BUNDLING memakai tabel & ID sendiri (bundling.id) yang bisa kebetulan sama dengan masterbarang.id.
// Kunci item/ikatan selalu menyertakan jenisnya supaya bundling tidak tertukar dengan master barang ber-ID sama.
const keyOf = (id: any, isBundling?: boolean) => `${isBundling ? 'B' : 'M'}${id}`;
const itemKey = (it: any) => keyOf(it.id_masterbarang, it.is_bundling);
const mapKey = (m: any) => keyOf(m.id_masterbarang, m.is_bundling);

export default function DiskonAddModal({ onClose, onSuccess, initialItems, initialShop }: DiskonAddModalProps) {
  const [namaPromo, setNamaPromo] = useState(`Promo ${moment().format('YYYY-MM-DD')}`);
  const [startTime, setStartTime] = useState(moment().add(5, 'minutes').toDate());
  const [endTime, setEndTime] = useState(moment().add(179, 'days').toDate());
  
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [shops, setShops] = useState<any[]>([]);
  const [selectedShop, setSelectedShop] = useState<any>(null);
  const [showShopPicker, setShowShopPicker] = useState(false);
  const [autoRenew, setAutoRenew] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedItems, setSelectedItems] = useState<any[]>([]);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [promoConflicts, setPromoConflicts] = useState<any[]>([]);
  const [onlineMappings, setOnlineMappings] = useState<any[]>([]);
  const [markupPct, setMarkupPct] = useState('');

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchShops();
    if (initialShop) {
      setSelectedShop(initialShop);
    }
    if (initialItems && initialItems.length > 0) {
      const sudahAda = new Set<string>();
      const mapped = initialItems.filter((it: any) => {
        const k = keyOf(it.id_masterbarang || it.id || it.ID, !!it.is_bundling);
        if (sudahAda.has(k)) return false; // barang/bundling yang sama hanya satu baris
        sudahAda.add(k);
        return true;
      }).map((it: any) => ({
        id_masterbarang: it.id_masterbarang || it.id || it.ID,
        is_bundling: !!it.is_bundling,
        nama: it.nama || it.NAMA,
        hpp: Number(it.hpp || it.HPP || 0),
        harga_jual_2: Number(it.harga_jual_2 || it.hargajual2 || it.HARGAJUAL2 || 0),
        harga_promo: it.harga_promo || '',
        persentase_promo: it.persentase_promo || '',
        purchase_limit: it.purchase_limit || '0',
        included_id_onlines: it.included_id_onlines || [],
        showMappings: false,
      }));
      setSelectedItems(mapped);
      if (initialShop) {
        checkPromoConflicts(initialShop.id || initialShop.ID, mapped);
      }
    }
  }, []);

  const fetchShops = async () => {
    try {
      const res = await ApiService.get('/get/shopee_shops');
      if (res.success) setShops(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  const handleSearch = async () => {
    if (!searchQuery) return;
    if (!selectedShop) {
      Alert.alert('Info', 'Pilih toko terlebih dahulu sebelum mencari barang.');
      return;
    }
    setSearching(true);
    try {
      const shopId = selectedShop.id || selectedShop.ID;
      const res = await ApiService.get(`/get/analisis_produk_masterbarang?search=${encodeURIComponent(searchQuery)}&id_ecommerce=${shopId}`);
      let items = [];
      if (Array.isArray(res)) items = res;
      else if (res && Array.isArray(res.data)) items = res.data;
      else if (res && res.data && Array.isArray(res.data.rows)) items = res.data.rows;
      else if (res && res.data && Array.isArray(res.data.data)) items = res.data.data;
      else if (res && Array.isArray(res.result)) items = res.result;

      // Filter only items that are bound to Shopee
      const validItems = items.filter((i: any) => i.id_online || i.id_parent || i.id_ecommerce);
      setSearchResults(validItems.slice(0, 10));
    } catch (e) {
      console.error(e);
    } finally {
      setSearching(false);
    }
  };

  const handleSelectItem = (item: any) => {
    if (item.variants && item.variants.length > 0 && !item.is_single_product) {
      const newItemsToAdd: any[] = [];
      item.variants.forEach((v: any) => {
        // id dari endpoint analisis bisa item_id Shopee (belum ter-bind) -> hanya pakai id_masterbarang
        const vId = v.id_masterbarang;
        // Cek juga baris yang SEDANG ditambahkan di batch ini: barang/bundling yang terpetakan ke beberapa listing muncul
        // sebagai beberapa varian ber-id sama (dulu masuk dua kali -> Shopee menolak "model id ... duplicated").
        if (vId && !selectedItems.find(i => itemKey(i) === keyOf(vId, v.is_bundling)) && !newItemsToAdd.find(i => itemKey(i) === keyOf(vId, v.is_bundling))) {
          const parentName = item.nama || item.NAMA || item.local_nama || '';
          const fullName = v.nama
            ? (v.nama.toLowerCase().includes(parentName.toLowerCase())
              ? v.nama
              : `${parentName} - ${v.nama}`)
            : parentName;
          newItemsToAdd.push({
            id_masterbarang: vId,
            is_bundling: !!v.is_bundling,
            nama: fullName,
            hpp: Number(v.hpp || v.HPP || 0),
            harga_jual_2: Number(v.harga_jual_2 || v.hargajual2 || v.HARGAJUAL2 || 0),
            harga_promo: '',
            persentase_promo: '',
            purchase_limit: '0',
            included_id_onlines: [],
            showMappings: false
          });
        }
      });

      if (newItemsToAdd.length === 0) {
        Alert.alert('Info', 'Semua varian barang sudah ada di daftar');
        return;
      }

      const newItems = [...selectedItems, ...newItemsToAdd];
      setSelectedItems(newItems);
      setSearchResults([]);
      setSearchQuery('');
      checkPromoConflicts(selectedShop?.id || selectedShop?.ID, newItems);
    } else {
      const currentId = item.id_masterbarang;
      if (!currentId) {
        Alert.alert('Info', 'Barang ini belum ter-bind ke master barang sehingga tidak bisa dipromokan.');
        return;
      }
      if (selectedItems.find(i => itemKey(i) === keyOf(currentId, item.is_bundling))) {
        Alert.alert('Info', 'Barang sudah ada di daftar');
        return;
      }
      const newItem = {
        id_masterbarang: currentId,
        is_bundling: !!item.is_bundling,
        nama: item.nama || item.NAMA || item.local_nama,
        hpp: Number(item.hpp || item.HPP || 0),
        harga_jual_2: Number(item.harga_jual_2 || item.hargajual2 || item.HARGAJUAL2 || 0),
        harga_promo: '',
        persentase_promo: '',
        purchase_limit: '0',
        included_id_onlines: [],
        showMappings: false
      };
      const newItems = [...selectedItems, newItem];
      setSelectedItems(newItems);
      setSearchResults([]);
      setSearchQuery('');
      checkPromoConflicts(selectedShop?.id || selectedShop?.ID, newItems);
    }
  };

  const handleRemoveItem = (key: string) => {
    const newItems = selectedItems.filter(i => itemKey(i) !== key);
    setSelectedItems(newItems);
    checkPromoConflicts(selectedShop?.id || selectedShop?.ID, newItems);
  };

  const checkPromoConflicts = async (shopId: number | undefined, items: any[]) => {
    if (!shopId || items.length === 0) {
      setPromoConflicts([]);
      return;
    }
    setCheckingConflicts(true);
    try {
      const res = await ApiService.post('/check/promo_conflicts', {
        id_masterbarang_list: items.filter(i => !i.is_bundling).map(i => i.id_masterbarang),
        id_bundling_list: items.filter(i => i.is_bundling).map(i => i.id_masterbarang),
        id_ecommerce: shopId
      });
      if (res.success) {
        setPromoConflicts(res.conflicts || []);
        setOnlineMappings(prev => {
          const newMappings = res.mappings || [];
          const existingMapIds = new Set(newMappings.map((m: any) => m.id_online));
          const missingMappings = prev.filter((m: any) => !existingMapIds.has(m.id_online));
          return [...newMappings, ...missingMappings];
        });
        
        setSelectedItems(prevItems => prevItems.map(it => {
          const newMappings = res.mappings || [];
          const m = newMappings.find((m: any) => mapKey(m) === itemKey(it));
          if (m) {
            const p = m.harga_normal || m.original_price || m.harga_asli || m.price || m.harga || 0;
            if (Number(p) > 0) return { ...it, base_price_online: Number(p) };
          }
          return it;
        }));
      }
    } catch (e) {
      console.error(e);
    } finally {
      setCheckingConflicts(false);
    }
  };

  const handleShopChange = (shop: any) => {
    setSelectedShop(shop);
    setShowShopPicker(false);
    checkPromoConflicts(shop.id || shop.ID, selectedItems);
  };

  const applyMarkupFromHpp = () => {
    const pct = parseFloat(markupPct);
    if (isNaN(pct) || pct <= 0) {
      Alert.alert('Error', 'Masukkan persentase markup yang valid');
      return;
    }
    
    setSelectedItems(prev => prev.map(item => {
      const hpp = Number(item.hpp);
      if (!hpp || hpp <= 0) return item;
      
      const hargaCoret = Math.round(hpp * (1 + pct / 100));
      const base = item.base_price_online || Number(item.harga_jual_2);
      const diskonPct = base > 0 ? ((1 - hargaCoret / base) * 100).toFixed(1) : '';
      
      return {
        ...item,
        harga_promo: hargaCoret.toString(),
        persentase_promo: diskonPct
      };
    }));
  };

  const updateItem = (key: string, field: string, value: any) => {
    setSelectedItems(prev => prev.map(item => {
      if (itemKey(item) !== key) return item;
      
      const basePrice = item.base_price_online || item.harga_jual_2;
      
      const newItem = { ...item, [field]: value };
      
      if (field === 'harga_promo') {
        const hp = parseFloat(value);
        if (!isNaN(hp) && basePrice > 0) {
          newItem.persentase_promo = ((1 - hp / basePrice) * 100).toFixed(1);
        } else {
          newItem.persentase_promo = '';
        }
      } else if (field === 'persentase_promo') {
        const pct = parseFloat(value);
        if (!isNaN(pct) && basePrice > 0) {
          newItem.harga_promo = Math.round(basePrice * (1 - pct / 100)).toString();
        } else {
          newItem.harga_promo = '';
        }
      }
      
      return newItem;
    }));
  };

  const handleSave = async () => {
    if (!namaPromo) return Alert.alert('Error', 'Nama promo harus diisi');
    if (!selectedShop) return Alert.alert('Error', 'Toko belum dipilih');
    if (selectedItems.length === 0) return Alert.alert('Error', 'Pilih minimal 1 barang');

    for (let item of selectedItems) {
      const hp = Number(item.harga_promo);
      if (!hp || hp <= 0) return Alert.alert('Error', `Harga promo untuk "${item.nama}" belum diisi/tidak valid`);
      const basePrice = item.base_price_online || item.harga_jual_2;
      if (basePrice > 0 && hp >= basePrice) {
        return Alert.alert('Error', `Harga promo "${item.nama}" tidak boleh lebih besar atau sama dengan Harga Asli/Jual`);
      }
    }

    const payload = {
      nama_promo: namaPromo,
      start_time: moment(startTime).format('YYYY-MM-DDTHH:mm'),
      end_time: moment(endTime).format('YYYY-MM-DDTHH:mm'),
      id_ecommerce: selectedShop.id || selectedShop.ID,
      auto_renew: autoRenew,
      details: (() => {
        let flattened: any[] = [];
        const sudahDikirim = new Set<string>(); // satu (item, model) hanya sekali; Shopee menolak seluruh promo bila ganda
        selectedItems.forEach(i => {
          const itemMappings = onlineMappings.filter(m => mapKey(m) === itemKey(i));
          let includedIds = i.included_id_onlines;
          if (!includedIds || includedIds.length === 0) {
            includedIds = itemMappings.map(m => m.id_online);
          }
          
          itemMappings.forEach(m => {
            if (includedIds.includes(m.id_online)) {
              const isVariant = m.id_parent !== null && m.id_parent !== "" && m.id_parent !== "0" && m.id_parent !== 0;
              const kunciModel = `${isVariant ? m.id_parent : m.id_online}:${isVariant ? m.id_online : 0}`;
              if (sudahDikirim.has(kunciModel)) return;
              sudahDikirim.add(kunciModel);
              flattened.push({
                id_masterbarang: i.id_masterbarang,
                id_online: isVariant ? m.id_parent : m.id_online,
                id_model: isVariant ? m.id_online : 0,
                harga_promo: Number(i.harga_promo),
                harga_jual_2: Number(i.harga_jual_2),
                persentase_promo: i.persentase_promo ? Number(i.persentase_promo) : null,
                purchase_limit: Number(i.purchase_limit),
                included_id_onlines: includedIds.length > 0 ? includedIds : null
              });
            }
          });
        });
        return flattened;
      })()
    };

    if (payload.details.length === 0) {
      return Alert.alert('Error', 'Tidak ada produk yang terhubung ke toko ini, promo tidak dibuat. Pastikan produk sudah ter-bind ke master barang.');
    }

    setSaving(true);
    try {
      const res = await ApiService.post('/insert/promo_shopee_direct', payload);
      if (res.success) {
        Alert.alert('Sukses', 'Promo berhasil disimpan dan disync ke Shopee.');
        onSuccess();
      } else {
        Alert.alert('Gagal', res.message || 'Terjadi kesalahan');
      }
    } catch (e) {
      Alert.alert('Gagal', 'Terjadi kesalahan sistem');
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  // Konflik promo hanya tercatat per master barang; bundling tidak punya catatan itu (Shopee yang menolak bila bentrok).
  const hasConflictForItem = (item: any) => getItemConflicts(item).length > 0;

  const getItemConflicts = (item: any) =>
    item.is_bundling ? [] : promoConflicts.filter((c: any) => String(c.id_masterbarang) === String(item.id_masterbarang));

  const isNotInShop = (item: any) => {
    // If the modal was opened from the Analisis tab (initialShop is provided),
    // the products are already validated to be in the shop, so we bypass this check.
    if (!!initialShop) return false;

    if (!selectedShop) return false;
    return getMappingsForItem(item).length === 0;
  };

  const getMappingsForItem = (item: any) =>
    onlineMappings.filter((m: any) => mapKey(m) === itemKey(item));

  const hasVariantConflict = (item: any, id_online: number) => {
    return getItemConflicts(item).some((c: any) => {
      if (!c.included_id_onlines) return true;
      try {
        const ids = JSON.parse(c.included_id_onlines);
        return ids.includes(id_online);
      } catch { return true; }
    });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#f3f4f6' }}>
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Ionicons name="close" size={24} color="#374151" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Buat Promo Baru</Text>
        <TouchableOpacity onPress={handleSave} disabled={saving} style={styles.saveBtn}>
          {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveBtnText}>Simpan</Text>}
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">
        {/* Basic Info */}
        <View style={styles.section}>
          <Text style={styles.label}>Nama Promo</Text>
          <TextInput 
            style={styles.input} 
            value={namaPromo} 
            onChangeText={setNamaPromo} 
            placeholder="Contoh: Promo Gajian"
          />

          <View style={styles.row}>
            <View style={{flex: 1, marginRight: 8}}>
              <Text style={styles.label}>Mulai</Text>
              <TouchableOpacity style={styles.dateBtn} onPress={() => setShowStartPicker(true)}>
                <Text>{moment(startTime).format('DD MMM YYYY HH:mm')}</Text>
              </TouchableOpacity>
            </View>
            <View style={{flex: 1, marginLeft: 8}}>
              <Text style={styles.label}>Berakhir</Text>
              <TouchableOpacity style={styles.dateBtn} onPress={() => setShowEndPicker(true)}>
                <Text>{moment(endTime).format('DD MMM YYYY HH:mm')}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {showStartPicker && (
            <DateTimePicker
              value={startTime}
              mode="datetime"
              display="default"
              onChange={(e, d) => {
                setShowStartPicker(false);
                if (d) setStartTime(d);
              }}
            />
          )}
          {showEndPicker && (
            <DateTimePicker
              value={endTime}
              mode="datetime"
              display="default"
              onChange={(e, d) => {
                setShowEndPicker(false);
                if (d) setEndTime(d);
              }}
            />
          )}

          <Text style={[styles.label, {marginTop: 12}]}>Toko Shopee</Text>
          {initialShop ? (
            <View style={[styles.shopBtn, { backgroundColor: '#e5e7eb' }]}>
              <Text style={{color: '#4b5563', fontWeight: 'bold'}}>{initialShop.name}</Text>
            </View>
          ) : (
            <TouchableOpacity style={styles.shopBtn} onPress={() => setShowShopPicker(true)}>
              <Text style={{color: selectedShop ? '#111827' : '#9ca3af'}}>
                {selectedShop ? selectedShop.name : 'Pilih Toko...'}
              </Text>
              <Ionicons name="chevron-down" size={20} color="#6b7280" />
            </TouchableOpacity>
          )}

          <View style={styles.switchRow}>
            <Text style={styles.label}>Perpanjang Otomatis</Text>
            <Switch value={autoRenew} onValueChange={setAutoRenew} trackColor={{ true: '#f59e0b', false: '#d1d5db' }}/>
          </View>
        </View>

        {/* Search & Select Items */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Produk Promo</Text>
          
          <View style={styles.searchContainer}>
            <TextInput 
              style={styles.searchInput}
              placeholder="Cari nama barang..."
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearch}
            />
            <TouchableOpacity style={styles.searchBtn} onPress={handleSearch}>
              {searching ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="search" size={20} color="#fff" />}
            </TouchableOpacity>
          </View>

          {searchResults.length > 0 && (
            <View style={styles.searchResultBox}>
              {searchResults.map((item, idx) => (
                <TouchableOpacity key={idx} style={styles.searchResultItem} onPress={() => handleSelectItem(item)}>
                  <Text style={styles.searchResultText} numberOfLines={2}>{item.nama || item.NAMA}</Text>
                  <Ionicons name="add-circle-outline" size={24} color="#f59e0b" />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {checkingConflicts && <Text style={{color: '#f59e0b', marginVertical: 8}}>Mengecek konflik promo...</Text>}

          {selectedItems.length > 0 && (
            <View style={styles.bulkMarkupContainer}>
              <Text style={styles.bulkMarkupLabel}>Set Harga Promo Masal (dari HPP)</Text>
              <View style={styles.bulkMarkupRow}>
                <TextInput
                  style={styles.bulkMarkupInput}
                  keyboardType="numeric"
                  placeholder="Markup % (misal: 10)"
                  value={markupPct}
                  onChangeText={setMarkupPct}
                />
                <TouchableOpacity style={styles.bulkMarkupBtn} onPress={applyMarkupFromHpp}>
                  <Text style={styles.bulkMarkupBtnText}>Terapkan</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {selectedItems.map((item) => {
            const ikey = itemKey(item);
            const notInShop = isNotInShop(item);
            const conflict = hasConflictForItem(item);
            const itemMappings = getMappingsForItem(item);
            const cardOpacity = notInShop ? 0.45 : 1;

            const includedSet = new Set(
              item.included_id_onlines?.length > 0
                ? item.included_id_onlines
                : itemMappings.map((m: any) => m.id_online)
            );

            return (
              <View key={ikey} style={[styles.selectedCard, { opacity: cardOpacity }]}>
                <View style={styles.selectedHeader}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[styles.selectedTitle, { flex: 0, marginRight: 0 }]} numberOfLines={1}>{item.nama}</Text>
                  </ScrollView>
                  <TouchableOpacity onPress={() => handleRemoveItem(ikey)} style={{ paddingLeft: 4 }}>
                    <Ionicons name="trash" size={20} color="#ef4444" />
                  </TouchableOpacity>
                </View>

                <View style={styles.priceInfo}>
                  <Text style={styles.priceLabel}>Base: Rp {(item.base_price_online || item.harga_jual_2).toLocaleString('id-ID')}</Text>
                  <Text style={styles.priceLabel}>HPP: Rp {item.hpp.toLocaleString('id-ID')}</Text>
                </View>

                {notInShop && (
                  <Text style={styles.notInShopWarn}>🚫 Produk tidak ada di toko {selectedShop?.name}</Text>
                )}
                {conflict && !notInShop && (
                  <Text style={styles.conflictWarn}>⚠️ Produk sudah mengikuti promo aktif</Text>
                )}

                {/* Variant expand (≥2 mappings di toko ini) */}
                {itemMappings.length > 1 && (
                  <View style={styles.variantContainer}>
                    <TouchableOpacity
                      style={styles.variantToggleBtn}
                      onPress={() => updateItem(ikey, 'showMappings', !item.showMappings)}
                    >
                      <Text style={styles.variantToggleText}>
                        {itemMappings.length} Varian Toko ({includedSet.size} dipilih)
                      </Text>
                      <Ionicons name={item.showMappings ? 'chevron-up' : 'chevron-down'} size={16} color="#3b82f6" />
                    </TouchableOpacity>

                    {item.showMappings && (
                      <View style={styles.variantList}>
                        {itemMappings.map((m: any, idx: number) => {
                          const isIncluded = includedSet.has(m.id_online);
                          const vConflict = hasVariantConflict(item, m.id_online);
                          return (
                            <TouchableOpacity
                              key={idx}
                              style={styles.variantItem}
                              onPress={() => {
                                const newSet = new Set(includedSet);
                                if (isIncluded) newSet.delete(m.id_online);
                                else newSet.add(m.id_online);
                                updateItem(ikey, 'included_id_onlines', Array.from(newSet));
                              }}
                            >
                              <Ionicons
                                name={isIncluded ? 'checkbox' : 'square-outline'}
                                size={20}
                                color={isIncluded ? '#f59e0b' : '#9ca3af'}
                              />
                              <View style={{ flex: 1 }}>
                                <Text style={styles.variantItemText} numberOfLines={2}>
                                  {m.shopee_item_name
                                    ? `${m.shopee_item_name}${m.shopee_model_name ? ' - ' + m.shopee_model_name : ''}`
                                    : `ID: ${m.id_online}`}
                                </Text>
                                {vConflict && (
                                  <Text style={{ color: '#d97706', fontSize: 10, fontWeight: 'bold' }}>
                                    ⚠️ Sudah ikut promo aktif
                                  </Text>
                                )}
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                )}

                <View style={styles.inputGrid}>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Harga Promo</Text>
                    <TextInput
                      style={[styles.numberInput, notInShop && styles.inputDisabled]}
                      keyboardType="numeric"
                      value={item.harga_promo}
                      onChangeText={v => updateItem(ikey, 'harga_promo', v)}
                      placeholder="Rp"
                      editable={!notInShop && !conflict}
                    />
                    {Number(item.harga_promo) > 0 && Number(item.harga_promo) < item.hpp && (
                      <Text style={styles.errorText}>Di bawah HPP!</Text>
                    )}
                    {Number(item.harga_promo) > 0 && Number(item.base_price_online || item.harga_jual_2) > 0 && Number(item.harga_promo) >= Number(item.base_price_online || item.harga_jual_2) && (
                      <Text style={styles.errorText}>
                        Harus {'<'} Base (Rp {Number(item.base_price_online || item.harga_jual_2).toLocaleString('id-ID')})
                      </Text>
                    )}
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Diskon (%)</Text>
                    <TextInput
                      style={[styles.numberInput, notInShop && styles.inputDisabled]}
                      keyboardType="numeric"
                      value={item.persentase_promo}
                      onChangeText={v => updateItem(ikey, 'persentase_promo', v)}
                      placeholder="%"
                      editable={!notInShop && !conflict}
                    />
                  </View>
                  <View style={styles.inputCol}>
                    <Text style={styles.inputLabel}>Limit</Text>
                    <TextInput
                      style={[styles.numberInput, notInShop && styles.inputDisabled]}
                      keyboardType="numeric"
                      value={item.purchase_limit}
                      onChangeText={v => updateItem(ikey, 'purchase_limit', v)}
                      editable={!notInShop && !conflict}
                    />
                  </View>
                </View>
              </View>
            );
          })}
          
          {selectedItems.length === 0 && (
            <Text style={styles.emptyItemsText}>Belum ada produk yang dipilih.</Text>
          )}
        </View>
        <View style={{height: 100}} />
      </ScrollView>

      {/* Shop Picker Modal */}
      <Modal visible={showShopPicker} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.shopModal}>
            <Text style={styles.shopModalTitle}>Pilih Toko</Text>
            <FlatList
              data={shops}
              keyExtractor={item => (item.id || item.ID).toString()}
              renderItem={({item}) => (
                <TouchableOpacity style={styles.shopItem} onPress={() => handleShopChange(item)}>
                  <Text style={styles.shopItemText}>{item.name}</Text>
                </TouchableOpacity>
              )}
            />
            <TouchableOpacity style={styles.shopCancelBtn} onPress={() => setShowShopPicker(false)}>
              <Text style={styles.shopCancelText}>Batal</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: { 
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', 
    padding: 16, backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  closeBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#1f2937' },
  saveBtn: { backgroundColor: '#f59e0b', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 },
  saveBtnText: { color: 'white', fontWeight: 'bold' },
  content: { flex: 1, padding: 16 },
  section: { backgroundColor: 'white', padding: 16, borderRadius: 12, marginBottom: 16 },
  sectionTitle: { fontSize: 16, fontWeight: 'bold', color: '#1f2937', marginBottom: 12 },
  label: { fontSize: 13, color: '#4b5563', marginBottom: 6, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10, fontSize: 14, backgroundColor: '#f9fafb', marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  dateBtn: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10, backgroundColor: '#f9fafb' },
  shopBtn: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10, backgroundColor: '#f9fafb' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 },
  searchContainer: { flexDirection: 'row', marginBottom: 12 },
  searchInput: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 10, backgroundColor: '#f9fafb', borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  searchBtn: { backgroundColor: '#f59e0b', padding: 12, borderTopRightRadius: 8, borderBottomRightRadius: 8, justifyContent: 'center', alignItems: 'center' },
  searchResultBox: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, marginBottom: 16, maxHeight: 200 },
  searchResultItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  searchResultText: { fontSize: 13, color: '#334155', flex: 1, marginRight: 8 },
  selectedCard: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 12, marginBottom: 12, backgroundColor: '#fff' },
  selectedHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
  selectedTitle: { fontSize: 14, fontWeight: 'bold', color: '#1f2937', flex: 1, marginRight: 8 },
  priceInfo: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  priceLabel: { fontSize: 12, color: '#6b7280', backgroundColor: '#f3f4f6', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  conflictWarn: { color: '#d97706', fontSize: 12, fontWeight: 'bold', marginBottom: 8 },
  notInShopWarn: { color: '#ef4444', fontSize: 12, fontWeight: 'bold', marginBottom: 8, backgroundColor: '#fef2f2', padding: 6, borderRadius: 6 },
  inputDisabled: { backgroundColor: '#e5e7eb', color: '#9ca3af' },
  inputGrid: { flexDirection: 'row', gap: 8 },
  inputCol: { flex: 1 },
  inputLabel: { fontSize: 11, color: '#6b7280', marginBottom: 4 },
  numberInput: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, padding: 8, fontSize: 13, backgroundColor: '#f9fafb', textAlign: 'center' },
  errorText: { color: '#ef4444', fontSize: 10, marginTop: 4, fontWeight: 'bold' },
  emptyItemsText: { textAlign: 'center', color: '#9ca3af', marginTop: 20, fontStyle: 'italic' },
  bulkMarkupContainer: { backgroundColor: '#fff', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb', marginBottom: 12 },
  bulkMarkupLabel: { fontSize: 13, fontWeight: 'bold', color: '#374151', marginBottom: 8 },
  bulkMarkupRow: { flexDirection: 'row', gap: 8 },
  bulkMarkupInput: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, padding: 8, fontSize: 14, backgroundColor: '#f9fafb' },
  bulkMarkupBtn: { backgroundColor: '#3b82f6', paddingHorizontal: 16, justifyContent: 'center', borderRadius: 6 },
  bulkMarkupBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 13 },
  variantContainer: { backgroundColor: '#f8fafc', borderRadius: 6, marginBottom: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  variantToggleBtn: { flexDirection: 'row', justifyContent: 'space-between', padding: 10, alignItems: 'center' },
  variantToggleText: { color: '#3b82f6', fontSize: 12, fontWeight: 'bold' },
  variantList: { borderTopWidth: 1, borderTopColor: '#e2e8f0', padding: 8 },
  variantItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  variantItemText: { fontSize: 12, color: '#4b5563', flex: 1 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  shopModal: { backgroundColor: 'white', borderRadius: 12, padding: 20, maxHeight: '80%' },
  shopModalTitle: { fontSize: 18, fontWeight: 'bold', marginBottom: 16, textAlign: 'center' },
  shopItem: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  shopItemText: { fontSize: 16, color: '#1f2937' },
  shopCancelBtn: { marginTop: 16, padding: 12, alignItems: 'center' },
  shopCancelText: { color: '#ef4444', fontWeight: 'bold', fontSize: 16 },
});
