import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, useWindowDimensions, ActivityIndicator, FlatList, RefreshControl, Alert, Modal, Platform, StatusBar, Switch, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TabView, TabBar } from 'react-native-tab-view';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import moment from 'moment';
import DiskonAddModal from './DiskonAddModal';
import { useFocusEffect } from '@react-navigation/native';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

export default function DiskonScreen({ navigation, route }: any) {
  const layout = useWindowDimensions();
  const analisisGuard = useRequestGuard();
  const itemCampaignGuard = useRequestGuard();

  // Dibuka dari detail pesanan untuk satu barang: cari kampanye Shopee yang memuat barang itu
  const [findingCampaign, setFindingCampaign] = useState(false);
  const [campaignPicker, setCampaignPicker] = useState<{ promos: any[]; itemName?: string } | null>(null);
  useEffect(() => () => itemCampaignGuard.invalidate(), []);

  const [index, setIndex] = useState(0);
  const [routes] = useState([
    { key: 'aktif', title: 'Live Shopee' },
    { key: 'riwayat', title: 'Riwayat' },
    { key: 'analisis', title: 'Analisis' },
  ]);

  const [promos, setPromos] = useState([]);
  const [livePromos, setLivePromos] = useState([]);
  const [historyPromos, setHistoryPromos] = useState([]);
  const [analisisItems, setAnalisisItems] = useState([]);

  const [loadingLokal, setLoadingLokal] = useState(false);
  const [loadingAktif, setLoadingAktif] = useState(false);
  const [loadingRiwayat, setLoadingRiwayat] = useState(false);
  const [loadingAnalisis, setLoadingAnalisis] = useState(false);

  const [shops, setShops] = useState<any[]>([]);
  const [analisisActiveShopId, setAnalisisActiveShopId] = useState<number>(0);
  const [filterShopName, setFilterShopName] = useState<string>('all');

  const [expandedVariants, setExpandedVariants] = useState<Set<number>>(new Set());
  const [etalaseModalVisible, setEtalaseModalVisible] = useState(false);
  const [etalaseModalItems, setEtalaseModalItems] = useState<any[]>([]);
  const [etalaseModalProductName, setEtalaseModalProductName] = useState('');
  
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [detailPromo, setDetailPromo] = useState<any>(null);
  const [shopeeDetailItems, setShopeeDetailItems] = useState<any[]>([]);
  const [loadingShopeeDetail, setLoadingShopeeDetail] = useState(false);
  const [editPriceMap, setEditPriceMap] = useState<Record<string, string>>({});
  const [savingPrice, setSavingPrice] = useState(false);
  const [activeStatusMap, setActiveStatusMap] = useState<Record<string, boolean>>({});
  const [initialActiveStatusMap, setInitialActiveStatusMap] = useState<Record<string, boolean>>({});
  const [togglingItem, setTogglingItem] = useState<Record<string, boolean>>({});

  const [isAddModalVisible, setAddModalVisible] = useState(false);
  const [preselectedItems, setPreselectedItems] = useState<any[]>([]);
  const [initialShopForModal, setInitialShopForModal] = useState<any>(null);

  const [autoRenewPromos, setAutoRenewPromos] = useState([]);
  const [liveSearch, setLiveSearch] = useState('');

  // Analisis multi-select
  const [analisisSelected, setAnalisisSelected] = useState<Set<number>>(new Set());
  const [analisisSearch, setAnalisisSearch] = useState('');
  const [analisisFilterEtalase, setAnalisisFilterEtalase] = useState<'all' | 'ada' | 'tidak'>('all');
  const [analisisFilterHpp, setAnalisisFilterHpp] = useState<'all' | 'ada' | 'tidak'>('all');
  const [analisisFilterBound, setAnalisisFilterBound] = useState<'all' | 'ada' | 'tidak'>('all');
  // Urutan daftar Analisis (seperti kolom Stok di web): default = urutan dari server
  const [analisisSort, setAnalisisSort] = useState<'default' | 'stok_desc' | 'stok_asc'>('default');

  // Cek Massal (bulk price check / auto-selection)
  const [selectedLivePromoIds, setSelectedLivePromoIds] = useState<Set<string>>(new Set());
  const [selectedShopeeDetailKeys, setSelectedShopeeDetailKeys] = useState<Set<string>>(new Set());
  const [bulkCheckOpen, setBulkCheckOpen] = useState(false);
  const [bulkCheckTarget, setBulkCheckTarget] = useState<'main' | 'detail'>('main');
  const [bulkCheckPriceA, setBulkCheckPriceA] = useState<'current_promo' | 'hj2' | 'hpp'>('current_promo');
  const [bulkCheckPriceB, setBulkCheckPriceB] = useState<'current_promo' | 'hj2' | 'hpp'>('hpp');
  const [bulkCheckOperator, setBulkCheckOperator] = useState<'lt' | 'lte' | 'gt' | 'gte' | 'eq'>('lt');
  const [bulkCheckVal, setBulkCheckVal] = useState('30');
  const [loadingBulkCheck, setLoadingBulkCheck] = useState(false);
  const [checkReportOpen, setCheckReportOpen] = useState(false);
  const [checkReportMatched, setCheckReportMatched] = useState<any[]>([]);
  const [checkReportUnmatched, setCheckReportUnmatched] = useState<any[]>([]);

  const livePromoKey = (item: any) => `${item.discount_id}:${item.id_ecommerce}`;

  const openAddModalWithItems = (items: any[], shopId?: number) => {
    if (items.length === 0) return;
    setPreselectedItems(items);
    if (shopId) {
      const shopObj = shops.find(s => s.id === shopId || s.ID === shopId);
      setInitialShopForModal(shopObj);
    } else {
      setInitialShopForModal(null);
    }
    setAddModalVisible(true);
  };

  const openAddModal = () => {
    setPreselectedItems([]);
    setInitialShopForModal(null);
    setAddModalVisible(true);
  };

  // Fetching Data
  const fetchShops = async () => {
    try {
      const res = await ApiService.get('/get/shopee_shops');
      if (res && res.data && res.data.length > 0) {
        setShops(res.data);
        // toko pilihan (mis. dari parameter navigasi) jangan ditimpa toko pertama tiap layar difokuskan
        setAnalisisActiveShopId(prev => prev || res.data[0].id || res.data[0].ID);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchPromos = async () => {
    setLoadingLokal(true);
    try {
      const res = await ApiService.get('/get/promo_marketplace');
      let items = [];
      if (Array.isArray(res)) items = res;
      else if (res && Array.isArray(res.data)) items = res.data;
      else if (res && res.data && Array.isArray(res.data.rows)) items = res.data.rows;
      else if (res && res.data && Array.isArray(res.data.data)) items = res.data.data;
      setPromos(items);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingLokal(false);
    }
  };

  const fetchLivePromos = async () => {
    setLoadingAktif(true);
    try {
      const searchParam = liveSearch.trim() ? `&search=${encodeURIComponent(liveSearch)}` : '';
      const res = await ApiService.get(`/get/live_promo_shopee?status=ongoing,upcoming${searchParam}`);
      let items = [];
      if (Array.isArray(res)) items = res;
      else if (res && Array.isArray(res.data)) items = res.data;
      else if (res && res.data && Array.isArray(res.data.rows)) items = res.data.rows;
      else if (res && res.data && Array.isArray(res.data.data)) items = res.data.data;
      setLivePromos(items);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingAktif(false);
    }
  };

  const fetchHistoryPromos = async () => {
    setLoadingRiwayat(true);
    try {
      const res = await ApiService.get('/get/live_promo_shopee?status=expired');
      let items = [];
      if (Array.isArray(res)) items = res;
      else if (res && Array.isArray(res.data)) items = res.data;
      else if (res && res.data && Array.isArray(res.data.rows)) items = res.data.rows;
      else if (res && res.data && Array.isArray(res.data.data)) items = res.data.data;
      setHistoryPromos(items);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingRiwayat(false);
    }
  };

  const fetchAnalisis = async () => {
    const requestId = analisisGuard.begin(); // hasil toko sebelumnya yang telat datang diabaikan
    setLoadingAnalisis(true);
    try {
      const shopParam = analisisActiveShopId ? `&id_ecommerce=${analisisActiveShopId}` : '';
      const res = await ApiService.get(`/get/analisis_produk_masterbarang?search=${shopParam}`);
      if (!analisisGuard.isCurrent(requestId)) return;
      let items = [];
      if (Array.isArray(res)) items = res;
      else if (res && Array.isArray(res.data)) items = res.data;
      else if (res && res.data && Array.isArray(res.data.rows)) items = res.data.rows;
      else if (res && res.data && Array.isArray(res.data.data)) items = res.data.data;
      else if (res && Array.isArray(res.result)) items = res.result;
      setAnalisisItems(items);
    } catch (e: any) {
      console.error(e);
      if (analisisGuard.isCurrent(requestId)) Alert.alert('Error API Analisis', e?.message || String(e));
    } finally {
      if (analisisGuard.isCurrent(requestId)) setLoadingAnalisis(false);
    }
  };

  const fetchAutoRenewPromos = async () => {
    try {
      const res = await ApiService.get('/get/auto_renew_promos');
      if (res && res.data) setAutoRenewPromos(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchShops();
      const currentRoute = routes[index]?.key;
      if (currentRoute === 'aktif') {
        fetchLivePromos();
      } else if (currentRoute === 'riwayat') {
        fetchHistoryPromos();
      } else if (currentRoute === 'analisis') {
        fetchAnalisis();
      }
    }, [index])
  );

  useEffect(() => {
    const currentRoute = routes[index]?.key;
    if (currentRoute === 'aktif' && livePromos.length === 0) fetchLivePromos();
    if (currentRoute === 'riwayat' && historyPromos.length === 0) fetchHistoryPromos();
    if (currentRoute === 'analisis' && analisisItems.length === 0) fetchAnalisis();
  }, [index]);

  useEffect(() => {
    const currentRoute = routes[index]?.key;
    if (currentRoute === 'analisis' && analisisActiveShopId !== 0) {
      fetchAnalisis();
    }
  }, [analisisActiveShopId, index]);

  // Dibuka dari detail pesanan ("Atur Diskon"): tampilkan promo Live Shopee milik toko pesanan tsb.
  // Bila item_ids ikut dikirim (ID produk/varian marketplace barang yang diketuk), langsung buka rincian kampanye yang memuat barang itu.
  const targetShopId = route?.params?.id_ecommerce;
  const targetTs = route?.params?.ts;
  const targetItemIds = route?.params?.item_ids;
  const targetItemName = route?.params?.item_name;
  useEffect(() => {
    if (!targetShopId || shops.length === 0) return;
    const shop = shops.find((s: any) => Number(s.id ?? s.ID) === Number(targetShopId));
    navigation.setParams({ id_ecommerce: undefined, item_ids: undefined, item_name: undefined, ts: undefined }); // pakai sekali, agar pilihan manual user tidak ditimpa lagi
    if (!shop) return;
    analisisGuard.invalidate();
    setAnalisisItems([]);
    setSelectedLivePromoIds(new Set());
    setIndex(0);
    setFilterShopName(shop.name);
    setAnalisisActiveShopId(Number(shop.id ?? shop.ID));
    if (targetItemIds) openCampaignForItem(Number(shop.id ?? shop.ID), String(targetItemIds), targetItemName ? String(targetItemName) : undefined);
  }, [targetShopId, targetTs, shops]);

  const handleDeletePromo = (id: number) => {
    Alert.alert("Konfirmasi", "Yakin ingin menghapus promo ini (Lokal)?", [
      { text: "Batal", style: "cancel" },
      { text: "Hapus", style: "destructive", onPress: async () => {
        try {
          const res = await ApiService.post(`/delete/promo_marketplace/${id}`, {});
          if (res.success) {
            fetchPromos();
          } else {
            Alert.alert("Gagal", "Gagal menghapus promo.");
          }
        } catch (err) {
          console.error(err);
        }
      }}
    ]);
  };

  const handleSyncPromo = (id: number) => {
    Alert.alert("Konfirmasi", "Yakin ingin melakukan sync promo ini ke semua toko Shopee?", [
      { text: "Batal", style: "cancel" },
      { text: "Sync", onPress: async () => {
        try {
          const res = await ApiService.post(`/sync/promo_marketplace/${id}`, {});
          if (res.success) {
            Alert.alert("Berhasil", "Sync berhasil!");
          } else {
            Alert.alert("Info", "Sync selesai dengan pesan: " + res.message);
          }
          fetchPromos();
        } catch (err) {
          Alert.alert("Gagal", "Gagal melakukan sync.");
        }
      }}
    ]);
  };

  const endLivePromo = (discount_id: number, id_ecommerce: number) => {
    Alert.alert("Akhiri Promo", "Yakin ingin mengakhiri promo ini? Promo akan dihentikan di Shopee.", [
      { text: "Batal", style: "cancel" },
      { text: "Akhiri", style: "destructive", onPress: async () => {
        try {
          const res = await ApiService.post('/end/live_promo_shopee', { discount_id, id_ecommerce });
          if (res.success || res.status) {
            Alert.alert("Berhasil", "Promo berhasil diakhiri");
            fetchLivePromos();
          } else {
            Alert.alert("Gagal", res.message || res.reason || "Gagal mengakhiri promo");
          }
        } catch (err: any) {
          Alert.alert("Error", err.message || String(err));
        }
      }}
    ]);
  };

  const openShopeeDetail = async (promo: any) => {
    setDetailModalVisible(true);
    setDetailPromo(promo);
    setLoadingShopeeDetail(true);
    setShopeeDetailItems([]);
    setEditPriceMap({});
    try {
      const res = await ApiService.get(`/get/promo_detail_shopee/${promo.discount_id}?id_ecommerce=${promo.id_ecommerce}&_t=${Date.now()}`);
      if (res && res.success) {
        setShopeeDetailItems(res.data || []);
        const map: Record<string, string> = {};
        const statusMap: Record<string, boolean> = {};
        (res.data || []).forEach((it: any) => {
          const key = `${it.item_id}:${it.model_id || ''}`;
          map[key] = String(it.harga_promo || '');
          statusMap[key] = it.is_active !== false;
        });
        setEditPriceMap(map);
        setActiveStatusMap(statusMap);
        setInitialActiveStatusMap({...statusMap});
      } else if (res && res.data) {
        setShopeeDetailItems(res.data);
      } else {
        Alert.alert("Gagal", res?.message || "Gagal memuat detail produk");
      }
    } catch (e: any) {
      Alert.alert("Error", e.message || String(e));
    } finally {
      setLoadingShopeeDetail(false);
    }
  };

  // Cari kampanye Live Shopee (berjalan/akan datang) di satu toko yang memuat produk/varian tertentu, lalu buka rinciannya.
  // 1 kampanye = langsung dibuka; beberapa = pilihan; tidak ada = tetap di daftar toko dengan pemberitahuan.
  const openCampaignForItem = async (idEcommerce: number, itemIds: string, itemName?: string) => {
    const requestId = itemCampaignGuard.begin(); // pindah toko / permintaan baru: hasil lama diabaikan
    setFindingCampaign(true);
    try {
      const res = await ApiService.get(`/get/live_promo_shopee?status=ongoing,upcoming&id_ecommerce=${idEcommerce}&item_id=${encodeURIComponent(itemIds)}`);
      if (!itemCampaignGuard.isCurrent(requestId)) return;
      const promos: any[] = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
      if (promos.length === 1) {
        openShopeeDetail(promos[0]);
      } else if (promos.length > 1) {
        setCampaignPicker({ promos, itemName });
      } else {
        Alert.alert('Kampanye tidak ditemukan', `${itemName || 'Barang ini'} belum ada di kampanye diskon yang sedang berjalan atau akan datang di toko ini. Menampilkan semua promo toko.`);
      }
    } catch (e: any) {
      if (itemCampaignGuard.isCurrent(requestId)) Alert.alert('Gagal mencari kampanye', e?.message || String(e));
    } finally {
      if (itemCampaignGuard.isCurrent(requestId)) setFindingCampaign(false);
    }
  };

  const pickCampaign = (promo: any) => {
    setCampaignPicker(null);
    setTimeout(() => openShopeeDetail(promo), 350); // tunggu modal pilihan tertutup (iOS tidak bisa menampilkan dua modal bersamaan)
  };

  const performToggle = async (item: any, action: string) => {
    const key = `${item.item_id}:${item.model_id || ''}`;
    setTogglingItem(prev => ({ ...prev, [key]: true }));
    try {
      let harga_promo = editPriceMap[key] ? parseFloat(editPriceMap[key].replace(/[^0-9]/g, '')) : Number(item.harga_promo || item.harga_jual_2 || 0);
      
      const res = await ApiService.post('/update/live_promo_item_status', {
        discount_id: detailPromo?.discount_id,
        id_ecommerce: detailPromo?.id_ecommerce,
        item_id: item.item_id,
        model_id: item.model_id || null,
        action,
        harga_promo,
        purchase_limit: item.purchase_limit ? Number(item.purchase_limit) : 0
      });
      
      if (res && res.success) {
        Alert.alert('Sukses', action === 'activate' ? 'Promo berhasil diaktifkan!' : 'Promo berhasil dinonaktifkan!');
        if (detailPromo) {
          openShopeeDetail(detailPromo);
        }
      } else {
        Alert.alert('Gagal', res?.message || 'Gagal mengubah status');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || String(e));
    } finally {
      setTogglingItem(prev => ({ ...prev, [key]: false }));
    }
  };

  const handleToggleItemStatus = (item: any, value: boolean) => {
    const action = value ? 'activate' : 'deactivate';
    if (action === 'deactivate') {
      Alert.alert(
        'Konfirmasi',
        `Apakah Anda yakin ingin menonaktifkan promo untuk "${item.model_name || item.item_name || item.nama}"?`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Nonaktifkan', onPress: () => performToggle(item, action) }
        ]
      );
    } else {
      Alert.alert(
        'Konfirmasi',
        `Aktifkan promo untuk "${item.model_name || item.item_name || item.nama}"?`,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Aktifkan', onPress: () => performToggle(item, action) }
        ]
      );
    }
  };

  const handleSavePromoPrice = async () => {
    if (!detailPromo || !detailPromo.discount_id) return;
    const priceItemsToUpdate = shopeeDetailItems.filter(item => {
      const key = `${item.item_id}:${item.model_id || ''}`;
      if (editPriceMap[key] === undefined) return false;
      const cleanVal = editPriceMap[key].replace(/[^0-9]/g, '');
      if (!cleanVal) return false;
      return parseFloat(cleanVal) !== Number(item.harga_promo);
    }).map(item => {
      const key = `${item.item_id}:${item.model_id || ''}`;
      const cleanVal = editPriceMap[key].replace(/[^0-9]/g, '');
      const numModel = item.model_id ? Number(item.model_id) : 0;
      return {
        item_id: Number(item.item_id),
        model_id: numModel,
        id_online: Number(item.item_id),
        id_model: numModel,
        harga_promo: parseFloat(cleanVal),
        purchase_limit: item.purchase_limit ? Number(item.purchase_limit) : 0,
        original_price: Number(item.harga_asli || item.original_price || item.harga_normal || 0)
      };
    }).filter(it => it.harga_promo > 0);

    if (priceItemsToUpdate.length === 0) {
      return Alert.alert('Info', 'Tidak ada perubahan harga untuk disimpan.');
    }

    setSavingPrice(true);
    try {
      const res = await ApiService.post('/update/live_promo_price', {
        discount_id: detailPromo.discount_id,
        id_ecommerce: detailPromo.id_ecommerce,
        items: priceItemsToUpdate
      });

      if (res.success || res.status) {
        Alert.alert('Sukses', 'Perubahan harga berhasil disimpan!', [
          { text: 'OK', onPress: () => {
            setDetailModalVisible(false);
            fetchLivePromos();
          }}
        ]);
        
        const updatedItems = shopeeDetailItems.map(it => {
          const key = `${it.item_id}:${it.model_id || ''}`;
          if (editPriceMap[key] !== undefined) {
             const cleanVal = editPriceMap[key].replace(/[^0-9]/g, '');
             if (cleanVal) return { ...it, harga_promo: parseFloat(cleanVal) };
          }
          return it;
        });
        setShopeeDetailItems(updatedItems);
        
        const newMap: Record<string, string> = {};
        updatedItems.forEach((it: any) => {
          const key = `${it.item_id}:${it.model_id || ''}`;
          newMap[key] = String(it.harga_promo || '');
        });
        setEditPriceMap(newMap);
      } else {
        Alert.alert('Gagal', res?.message || 'Gagal menyimpan harga promo');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || String(e));
    } finally {
      setSavingPrice(false);
    }
  };

  const handleSelectCheckPreset = (preset: string) => {
    switch (preset) {
      case 'margin_30_hpp': setBulkCheckPriceA('current_promo'); setBulkCheckPriceB('hpp'); setBulkCheckOperator('lt'); setBulkCheckVal('30'); break;
      case 'margin_40_hpp': setBulkCheckPriceA('current_promo'); setBulkCheckPriceB('hpp'); setBulkCheckOperator('lt'); setBulkCheckVal('40'); break;
      case 'margin_80_hpp': setBulkCheckPriceA('current_promo'); setBulkCheckPriceB('hpp'); setBulkCheckOperator('lt'); setBulkCheckVal('80'); break;
      case 'margin_90_hpp': setBulkCheckPriceA('current_promo'); setBulkCheckPriceB('hpp'); setBulkCheckOperator('lt'); setBulkCheckVal('90'); break;
      case 'promo_lt_hpp': setBulkCheckPriceA('current_promo'); setBulkCheckPriceB('hpp'); setBulkCheckOperator('lt'); setBulkCheckVal('0'); break;
      case 'disc_gt_50_hj2': setBulkCheckPriceA('current_promo'); setBulkCheckPriceB('hj2'); setBulkCheckOperator('lt'); setBulkCheckVal('-50'); break;
    }
  };

  const getBulkCheckValue = (param: string, item: any, editVal?: string) => {
    if (param === 'current_promo') {
      return editVal !== undefined ? (parseFloat(editVal.replace(/[^0-9.]/g, '')) || 0) : (Number(item.harga_promo) || 0);
    } else if (param === 'hj2') {
      return Number(item.harga_jual_2) || 0;
    } else if (param === 'hpp') {
      return Number(item.hpp) || 0;
    }
    return 0;
  };

  const evalBulkCheckMatch = (valA: number, valB: number, pct: number) => {
    const targetVal = valB * (1 + pct / 100);
    switch (bulkCheckOperator) {
      case 'gt': return valA > targetVal;
      case 'lt': return valA < targetVal;
      case 'eq': return Math.abs(valA - targetVal) < 0.01;
      case 'gte': return valA >= targetVal;
      case 'lte': return valA <= targetVal;
      default: return false;
    }
  };

  const handleApplyBulkCheck = async () => {
    const pct = parseFloat(bulkCheckVal || '0');
    if (isNaN(pct)) {
      Alert.alert('Error', 'Nilai persentase harus berupa angka.');
      return;
    }
    if (bulkCheckPriceA === bulkCheckPriceB) {
      Alert.alert('Error', 'Parameter Harga Utama dan Harga Pembanding tidak boleh sama.');
      return;
    }

    if (bulkCheckTarget === 'main') {
      const promosToEvaluate = selectedLivePromoIds.size > 0
        ? livePromos.filter((p: any) => selectedLivePromoIds.has(livePromoKey(p)))
        : livePromos.filter((p: any) => filterShopName === 'all' || p.shop_name === filterShopName);

      setLoadingBulkCheck(true);
      setBulkCheckOpen(false);
      try {
        const results = await Promise.all(promosToEvaluate.map(async (p: any) => {
          try {
            const data = await ApiService.get(`/get/promo_detail_shopee/${p.discount_id}?id_ecommerce=${p.id_ecommerce}&_t=${Date.now()}`);
            return { promo: p, data };
          } catch (e) {
            return { promo: p, data: null };
          }
        }));

        const nextSelected = new Set<string>();
        const matched: any[] = [];
        const unmatched: any[] = [];

        for (const res of results) {
          const label = `${res.promo.discount_name} - ${res.promo.shop_name}`;
          if (res.data && res.data.success) {
            let hasMatch = false;
            for (const item of (res.data.data || [])) {
              if (item.is_active === false) continue;
              const valA = getBulkCheckValue(bulkCheckPriceA, item);
              const valB = getBulkCheckValue(bulkCheckPriceB, item);
              if (evalBulkCheckMatch(valA, valB, pct)) {
                hasMatch = true;
              }
            }
            if (hasMatch) {
              nextSelected.add(livePromoKey(res.promo));
              matched.push({ label, promo: res.promo });
            } else {
              unmatched.push({ label, promo: res.promo });
            }
          } else {
            unmatched.push({ label: `${label} (Gagal memuat detail)`, promo: res.promo });
          }
        }

        setSelectedLivePromoIds(nextSelected);
        setCheckReportMatched(matched);
        setCheckReportUnmatched(unmatched);
        setCheckReportOpen(true);
      } catch (e: any) {
        Alert.alert('Error', 'Gagal mengevaluasi aturan.');
      } finally {
        setLoadingBulkCheck(false);
      }
    } else {
      const nextSelected = new Set<string>();
      const matched: any[] = [];
      const unmatched: any[] = [];
      shopeeDetailItems.forEach((item: any) => {
        if (item.is_active === false) return;
        const key = `${item.item_id}:${item.model_id || ''}`;
        const label = `${item.item_name || item.nama || ''}${item.model_name ? ' - ' + item.model_name : ''}`;
        const editVal = editPriceMap[key];
        const valA = getBulkCheckValue(bulkCheckPriceA, item, bulkCheckPriceA === 'current_promo' ? editVal : undefined);
        const valB = getBulkCheckValue(bulkCheckPriceB, item, bulkCheckPriceB === 'current_promo' ? editVal : undefined);
        if (evalBulkCheckMatch(valA, valB, pct)) {
          nextSelected.add(key);
          matched.push({ label });
        } else {
          unmatched.push({ label });
        }
      });
      setSelectedShopeeDetailKeys(nextSelected);
      setCheckReportMatched(matched);
      setCheckReportUnmatched(unmatched);
      setBulkCheckOpen(false);
      setCheckReportOpen(true);
    }
  };

  // Modal Cek Massal & Laporan: dirender di dua tempat (layar utama / nested di modal detail) karena iOS tidak menampilkan modal saudara dari dalam modal lain
  const hasPromoReport = checkReportMatched.some((m: any) => m.promo) || checkReportUnmatched.some((m: any) => m.promo);

  const renderBulkCheckModals = () => (
    <>
      {/* Modal Cek Massal (Bulk Check / Auto-Selection) */}
      <Modal visible={bulkCheckOpen} transparent animationType="fade" onRequestClose={() => setBulkCheckOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ backgroundColor: 'white', borderRadius: 16, width: '100%', maxHeight: '85%', padding: 20 }}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#0f172a' }}>Cek Massal (Seleksi Otomatis)</Text>
                <TouchableOpacity onPress={() => setBulkCheckOpen(false)}>
                  <Ionicons name="close-circle" size={28} color="#94a3b8" />
                </TouchableOpacity>
              </View>
              <Text style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
                Centang otomatis {bulkCheckTarget === 'main' ? 'promo' : 'barang'} yang memenuhi aturan perbandingan harga di bawah ini.
              </Text>

              <Text style={styles.bulkCheckLabel}>Template Cepat:</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {[
                  { label: 'Margin < 30% dari HPP', preset: 'margin_30_hpp' },
                  { label: 'Margin < 40% dari HPP', preset: 'margin_40_hpp' },
                  { label: 'Margin < 80% dari HPP', preset: 'margin_80_hpp' },
                  { label: 'Margin < 90% dari HPP', preset: 'margin_90_hpp' },
                  { label: 'Promo < HPP (Rugi)', preset: 'promo_lt_hpp' },
                  { label: 'Diskon > 50% dari Harga Online', preset: 'disc_gt_50_hj2' },
                ].map(t => (
                  <TouchableOpacity key={t.preset} style={styles.bulkCheckPresetChip} onPress={() => handleSelectCheckPreset(t.preset)}>
                    <Text style={styles.bulkCheckPresetChipText}>{t.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.bulkCheckLabel}>Harga Utama (Parameter 1)</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {(['current_promo', 'hj2', 'hpp'] as const).map(v => (
                  <TouchableOpacity key={v} style={[styles.filterChip, bulkCheckPriceA === v && styles.filterChipActive]} onPress={() => setBulkCheckPriceA(v)}>
                    <Text style={[styles.filterChipText, bulkCheckPriceA === v && styles.filterChipTextActive]}>
                      {v === 'current_promo' ? 'Harga Promo' : v === 'hj2' ? 'Harga Online' : 'HPP'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.bulkCheckLabel}>Harga Pembanding (Parameter 2)</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {(['current_promo', 'hj2', 'hpp'] as const).map(v => (
                  <TouchableOpacity key={v} style={[styles.filterChip, bulkCheckPriceB === v && styles.filterChipActive]} onPress={() => setBulkCheckPriceB(v)}>
                    <Text style={[styles.filterChipText, bulkCheckPriceB === v && styles.filterChipTextActive]}>
                      {v === 'current_promo' ? 'Harga Promo' : v === 'hj2' ? 'Harga Online' : 'HPP'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.bulkCheckLabel}>Hubungan (Operator)</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {([
                  { v: 'lt', label: '< Kurang dari' },
                  { v: 'lte', label: '≤ Kurang/sama' },
                  { v: 'gt', label: '> Lebih dari' },
                  { v: 'gte', label: '≥ Lebih/sama' },
                  { v: 'eq', label: '= Sama dengan' },
                ] as const).map(o => (
                  <TouchableOpacity key={o.v} style={[styles.filterChip, bulkCheckOperator === o.v && styles.filterChipActive]} onPress={() => setBulkCheckOperator(o.v)}>
                    <Text style={[styles.filterChipText, bulkCheckOperator === o.v && styles.filterChipTextActive]}>{o.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.bulkCheckLabel}>Persentase Selisih (%)</Text>
              <TextInput
                style={styles.analisisSearchInput}
                keyboardType="numeric"
                value={bulkCheckVal}
                onChangeText={setBulkCheckVal}
                placeholder="30"
              />

              <View style={{ backgroundColor: '#eff6ff', borderRadius: 8, padding: 10, marginTop: 12, marginBottom: 4 }}>
                <Text style={{ fontSize: 12, color: '#1e3a8a' }}>
                  Aturan: {bulkCheckPriceA === 'current_promo' ? 'Harga Promo' : bulkCheckPriceA === 'hj2' ? 'Harga Online' : 'HPP'}
                  {' '}{bulkCheckOperator === 'lt' ? '<' : bulkCheckOperator === 'lte' ? '≤' : bulkCheckOperator === 'gt' ? '>' : bulkCheckOperator === 'gte' ? '≥' : '='}{' '}
                  {bulkCheckPriceB === 'current_promo' ? 'Harga Promo' : bulkCheckPriceB === 'hj2' ? 'Harga Online' : 'HPP'}
                  {' '}{(parseFloat(bulkCheckVal || '0') >= 0 ? '+' : '')}{bulkCheckVal || '0'}%
                </Text>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setBulkCheckOpen(false)}>
                  <Text style={{ color: '#374151', fontWeight: '600' }}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.selectionPromoBtn, (bulkCheckPriceA === bulkCheckPriceB || !bulkCheckVal || isNaN(parseFloat(bulkCheckVal))) && { opacity: 0.5 }]}
                  disabled={bulkCheckPriceA === bulkCheckPriceB || !bulkCheckVal || isNaN(parseFloat(bulkCheckVal))}
                  onPress={handleApplyBulkCheck}
                >
                  <Text style={styles.selectionPromoText}>Terapkan Cek</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal Laporan Cek Massal */}
      <Modal visible={checkReportOpen} transparent animationType="fade" onRequestClose={() => setCheckReportOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ backgroundColor: 'white', borderRadius: 16, width: '100%', maxHeight: '80%', padding: 20 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#0f172a' }}>Laporan Cek Massal</Text>
              <TouchableOpacity onPress={() => setCheckReportOpen(false)}>
                <Ionicons name="close-circle" size={28} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <FlatList
              data={[
                ...checkReportMatched.map((m: any) => ({ ...m, matched: true })),
                ...checkReportUnmatched.map((m: any) => ({ ...m, matched: false })),
              ]}
              keyExtractor={(_, i) => i.toString()}
              ListHeaderComponent={
                <Text style={{ fontSize: 13, color: '#374151', marginBottom: 10 }}>
                  {checkReportMatched.length} melanggar aturan &middot; {checkReportUnmatched.length} sesuai aturan
                  {hasPromoReport ? '\nKetuk promo untuk melihat detailnya.' : ''}
                </Text>
              }
              renderItem={({ item }: any) => (
                <TouchableOpacity
                  activeOpacity={item.promo ? 0.6 : 1}
                  disabled={!item.promo}
                  onPress={() => {
                    // Tutup laporan dulu; iOS gagal menampilkan modal baru selagi modal lain masih menutup
                    setCheckReportOpen(false);
                    setTimeout(() => openShopeeDetail(item.promo), 400);
                  }}
                  style={{
                    padding: 10, borderRadius: 8, marginBottom: 8,
                    flexDirection: 'row', alignItems: 'center',
                    backgroundColor: item.matched ? '#fff5f5' : '#f0fdf4',
                    borderWidth: 1, borderColor: item.matched ? '#fee2e2' : '#dcfce7'
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 13, color: item.matched ? '#b91c1c' : '#15803d', fontWeight: '600' }}>
                    {item.matched ? '❌ ' : '✅ '}{item.label}
                  </Text>
                  {item.promo ? <Ionicons name="chevron-forward" size={18} color={item.matched ? '#b91c1c' : '#15803d'} /> : null}
                </TouchableOpacity>
              )}
              ListEmptyComponent={<Text style={styles.emptyText}>Tidak ada data.</Text>}
            />
          </View>
        </View>
      </Modal>
    </>
  );

  // Rendering Tabs
  const renderShopTabs = (currentValue: any, onSelect: (val: any) => void, useName: boolean = false, allowAll: boolean = true) => {
    const data = allowAll ? [{ id: 0, name: 'Semua Toko' }, ...shops] : shops;
    return (
      <View style={{ marginBottom: 12, marginTop: 8 }}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={data}
          keyExtractor={item => item.id.toString()}
          renderItem={({ item }) => {
            const val = useName && item.id !== 0 ? item.name : item.id;
            const isActive = currentValue === val || (currentValue === 'all' && item.id === 0);
            return (
              <TouchableOpacity
                style={[styles.shopTab, isActive && styles.shopTabActive]}
                onPress={() => onSelect(val === 0 && useName ? 'all' : val)}
              >
                <Text style={[styles.shopTabText, isActive && styles.shopTabTextActive]}>{item.name}</Text>
              </TouchableOpacity>
            );
          }}
          contentContainerStyle={{ paddingHorizontal: 16 }}
        />
      </View>
    );
  };

  const renderLokal = () => (
    <View style={styles.tabContent}>
      {autoRenewPromos.length > 0 && (
        <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 8, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb', flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="sync-circle" size={28} color="#3b82f6" />
          <View style={{ marginLeft: 12, flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: 'bold', color: '#1e293b' }}>Promo Perpanjang Otomatis</Text>
            <Text style={{ fontSize: 12, color: '#64748b' }}>{autoRenewPromos.length} promo dijadwalkan</Text>
          </View>
        </View>
      )}
      {loadingLokal ? <ActivityIndicator size="large" color="#f59e0b" style={styles.loader} /> : (
        <FlatList
          data={promos}
          keyExtractor={(item: any) => item.id.toString()}
          refreshControl={<RefreshControl refreshing={loadingLokal} onRefresh={fetchPromos} />}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>{item.nama_promo}</Text>
                <View style={[styles.statusBadge, item.status === 'ACTIVE' ? styles.statusActive : styles.statusInactive]}>
                  <Text style={styles.statusText}>{item.status}</Text>
                </View>
              </View>
              <Text style={styles.cardDetail}>Mulai: {moment(item.start_time).format('DD MMM YYYY HH:mm')}</Text>
              <Text style={styles.cardDetail}>Akhir: {moment(item.end_time).format('DD MMM YYYY HH:mm')}</Text>
              <Text style={styles.cardDetail}>Auto Renew: {item.auto_renew ? 'Ya' : 'Tidak'}</Text>
              
              <View style={styles.cardActions}>
                <TouchableOpacity style={styles.actionBtn} onPress={() => handleDeletePromo(item.id)}>
                  <Ionicons name="trash-outline" size={20} color="#ef4444" />
                  <Text style={[styles.actionText, {color: '#ef4444'}]}>Hapus</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.actionBtn} onPress={() => handleSyncPromo(item.id)}>
                  <Ionicons name="sync-outline" size={20} color="#3b82f6" />
                  <Text style={[styles.actionText, {color: '#3b82f6'}]}>Sync</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          ListEmptyComponent={<Text style={styles.emptyText}>Tidak ada promo lokal.</Text>}
        />
      )}
    </View>
  );

  const renderAktif = () => {
    const filteredLive = livePromos.filter((p: any) => filterShopName === 'all' || p.shop_name === filterShopName);
    const allLiveIds = filteredLive.map((p: any) => livePromoKey(p));
    const allLiveSelected = allLiveIds.length > 0 && allLiveIds.every((k: string) => selectedLivePromoIds.has(k));
    const liveSelectedCount = selectedLivePromoIds.size;

    const toggleLiveOne = (key: string) => {
      setSelectedLivePromoIds(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
      });
    };
    const selectAllLive = () => setSelectedLivePromoIds(new Set(allLiveIds));
    const clearAllLive = () => setSelectedLivePromoIds(new Set());

    return (
    <View style={styles.tabContent}>
      {renderShopTabs(filterShopName, setFilterShopName, true)}
      <View style={[styles.searchBarRow, { marginBottom: 12, paddingHorizontal: 0, borderBottomWidth: 0 }]}>
        <TextInput
          style={styles.analisisSearchInput}
          placeholder="Cari promo..."
          value={liveSearch}
          onChangeText={setLiveSearch}
          onSubmitEditing={fetchLivePromos}
        />
        <TouchableOpacity style={styles.refreshBtn} onPress={fetchLivePromos}>
          <Ionicons name="search" size={18} color="#6b7280" />
        </TouchableOpacity>
      </View>
      {filteredLive.length > 0 && (
        <View style={styles.selectAllBar}>
          <TouchableOpacity onPress={allLiveSelected ? clearAllLive : selectAllLive} style={styles.selectAllBtn}>
            <Ionicons name={allLiveSelected ? 'checkbox' : 'square-outline'} size={20} color="#f59e0b" />
            <Text style={styles.selectAllText}>
              {allLiveSelected ? 'Batal Semua' : `Pilih Semua (${filteredLive.length})`}
            </Text>
          </TouchableOpacity>
        </View>
      )}
      {(loadingAktif || loadingBulkCheck) ? <ActivityIndicator size="large" color="#f59e0b" style={styles.loader} /> : (
        <FlatList
          data={filteredLive}
          keyExtractor={(item: any) => livePromoKey(item)}
          refreshControl={<RefreshControl refreshing={loadingAktif} onRefresh={fetchLivePromos} />}
          renderItem={({ item }) => {
            const key = livePromoKey(item);
            const isSelected = selectedLivePromoIds.has(key);
            return (
            <TouchableOpacity style={[styles.card, isSelected && styles.cardSelected]} onPress={() => openShopeeDetail(item)}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <TouchableOpacity
                  onPress={(e) => { e.stopPropagation(); toggleLiveOne(key); }}
                  style={{ marginRight: 10, marginTop: 2 }}
                >
                  <Ionicons name={isSelected ? 'checkbox' : 'square-outline'} size={22} color={isSelected ? '#f59e0b' : '#d1d5db'} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{item.discount_name}</Text>
                  <Text style={styles.cardShop}>{item.shop_name}</Text>
                  <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 8}}>
                    <Text style={styles.cardDetail}>{moment(item.start_time * 1000).format('DD MMM YYYY')}</Text>
                    <Text style={styles.cardDetail}>sd {moment(item.end_time * 1000).format('DD MMM YYYY')}</Text>
                  </View>
                  <View style={[styles.statusBadge, { alignSelf: 'flex-start', marginTop: 8 }, item.status_api === 'ongoing' ? styles.statusActive : styles.statusUpcoming]}>
                      <Text style={styles.statusText}>{item.status_api.toUpperCase()}</Text>
                  </View>
                  {item.status_api === 'ongoing' && (
                    <TouchableOpacity
                      style={{ position: 'absolute', right: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fee2e2', padding: 6, borderRadius: 6 }}
                      onPress={(e) => { e.stopPropagation(); endLivePromo(item.discount_id, item.id_ecommerce); }}
                    >
                      <Ionicons name="trash-outline" size={16} color="#ef4444" />
                      <Text style={{ color: '#ef4444', fontSize: 12, fontWeight: 'bold', marginLeft: 4 }}>Akhiri</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </TouchableOpacity>
            );
          }}
          ListEmptyComponent={<Text style={styles.emptyText}>Tidak ada promo Shopee aktif.</Text>}
          contentContainerStyle={{ paddingBottom: liveSelectedCount > 0 ? 100 : 16 }}
        />
      )}

      {liveSelectedCount > 0 && (
        <View style={styles.selectionActionBar}>
          <Text style={styles.selectionCount}>{liveSelectedCount} promo dipilih</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={styles.selectionClearBtn} onPress={clearAllLive}>
              <Text style={styles.selectionClearText}>Batal</Text>
            </TouchableOpacity>
            {hasPromoReport && (
              <TouchableOpacity style={styles.selectionClearBtn} onPress={() => setCheckReportOpen(true)}>
                <Text style={styles.selectionClearText}>Laporan</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.selectionPromoBtn}
              onPress={() => {
                setBulkCheckTarget('main');
                setBulkCheckPriceA('current_promo');
                setBulkCheckPriceB('hpp');
                setBulkCheckOperator('lt');
                setBulkCheckVal('30');
                setBulkCheckOpen(true);
              }}
            >
              <Ionicons name="search" size={16} color="#fff" />
              <Text style={styles.selectionPromoText}>Cek Massal</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
    );
  };

  const renderRiwayat = () => (
    <View style={styles.tabContent}>
      {renderShopTabs(filterShopName, setFilterShopName, true)}
      {loadingRiwayat ? <ActivityIndicator size="large" color="#f59e0b" style={styles.loader} /> : (
        <FlatList
          data={historyPromos.filter((p: any) => filterShopName === 'all' || p.shop_name === filterShopName)}
          keyExtractor={(item: any) => item.discount_id.toString() + item.id_ecommerce}
          refreshControl={<RefreshControl refreshing={loadingRiwayat} onRefresh={fetchHistoryPromos} />}
          renderItem={({ item }) => (
            <TouchableOpacity style={[styles.card, { opacity: 0.7 }]} onPress={() => openShopeeDetail(item)}>
              <Text style={styles.cardTitle}>{item.discount_name}</Text>
              <Text style={styles.cardShop}>{item.shop_name}</Text>
              <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 8}}>
                <Text style={styles.cardDetail}>{moment(item.start_time * 1000).format('DD MMM YYYY')}</Text>
                <Text style={styles.cardDetail}>sd {moment(item.end_time * 1000).format('DD MMM YYYY')}</Text>
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={<Text style={styles.emptyText}>Tidak ada riwayat promo.</Text>}
        />
      )}
    </View>
  );

  const renderAnalisis = () => {
    // Filter
    let filtered = [...analisisItems] as any[];
    if (analisisSearch) {
      const q = analisisSearch.toLowerCase();
      filtered = filtered.filter((i: any) =>
        (i.nama && i.nama.toLowerCase().includes(q)) ||
        (i.sku && i.sku.toLowerCase().includes(q)) ||
        (i.merk && i.merk.toLowerCase().includes(q))
      );
    }
    if (analisisFilterHpp === 'ada') filtered = filtered.filter((i: any) => i.hpp > 0);
    if (analisisFilterHpp === 'tidak') filtered = filtered.filter((i: any) => !(i.hpp > 0));
    if (analisisFilterBound === 'ada') filtered = filtered.filter((i: any) => i.jumlah_shopee_bound > 0);
    if (analisisFilterBound === 'tidak') filtered = filtered.filter((i: any) => !(i.jumlah_shopee_bound > 0));
    if (analisisFilterEtalase === 'ada') filtered = filtered.filter((i: any) => i.jumlah_etalase_harga_coret > 0);
    if (analisisFilterEtalase === 'tidak') filtered = filtered.filter((i: any) => !(i.jumlah_etalase_harga_coret > 0));
    // Urut stok: produk bervarian memakai total stok semua varian; varian di dalamnya ikut diurutkan
    if (analisisSort !== 'default') {
      const dir = analisisSort === 'stok_desc' ? -1 : 1;
      const byStok = (a: any, b: any) => (Number(a.stok || 0) - Number(b.stok || 0)) * dir;
      filtered = filtered
        .map((i: any) => (i.variants && i.variants.length > 1 ? { ...i, variants: [...i.variants].sort(byStok) } : i))
        .sort(byStok);
    }

    const allIds = filtered.map((i: any) => i.id || i.id_masterbarang || i.id_produk);
    const allSelected = allIds.length > 0 && allIds.every((id: number) => analisisSelected.has(id));
    const selectedCount = analisisSelected.size;

    const toggleOne = (id: number) => {
      setAnalisisSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
    };

    const selectAll = () => setAnalisisSelected(new Set(allIds));
    const clearAll = () => setAnalisisSelected(new Set());

    // id / v.id dari endpoint analisis bisa berupa item_id Shopee (produk belum ter-bind),
    // jadi id master barang HARUS dari id_masterbarang; yang tidak ter-bind dilewati.
    const buildPromoItems = (ids: Set<number>) => {
      const items: any[] = [];
      (analisisItems as any[]).forEach((i: any) => {
        const currentId = i.id || i.id_masterbarang || i.id_produk;
        if (ids.has(currentId)) {
          if (i.variants && i.variants.length > 0 && !i.is_single_product) {
            i.variants.forEach((v: any) => {
              const fullName = v.nama
                ? (v.nama.toLowerCase().includes(i.nama.toLowerCase())
                  ? v.nama
                  : `${i.nama} - ${v.nama}`)
                : i.nama;
              items.push({
                id_masterbarang: v.id_masterbarang,
                is_bundling: !!v.is_bundling,
                nama: fullName,
                sku: v.sku || i.sku,
                merk: v.merk || i.merk,
                hpp: v.hpp || i.hpp,
                harga_jual_2: v.harga_jual_2 || i.harga_jual_2,
                harga_promo: '',
                persentase_promo: '',
                purchase_limit: '0',
                included_id_onlines: [],
                showMappings: false,
              });
            });
          } else {
            items.push({
              id_masterbarang: i.id_masterbarang,
              is_bundling: !!i.is_bundling,
              nama: i.nama,
              sku: i.sku,
              merk: i.merk,
              hpp: i.hpp,
              harga_jual_2: i.harga_jual_2,
              harga_promo: '',
              persentase_promo: '',
              purchase_limit: '0',
              included_id_onlines: [],
              showMappings: false,
            });
          }
        }
      });
      const bound = items.filter((it: any) => !!it.id_masterbarang);
      if (bound.length < items.length) {
        Alert.alert('Info', `${items.length - bound.length} produk/varian belum ter-bind ke master barang sehingga tidak bisa dipromokan dari sini dan dilewati.`);
      }
      // Satu barang/bundling bisa terikat ke beberapa listing/varian sehingga muncul di beberapa baris pilihan. Cukup satu baris
      // (semua listing-nya ikut lewat ikatan); kalau dua baris dikirim, Shopee menolak "model id ... duplicated".
      const sudahAda = new Set<string>();
      return bound.filter((it: any) => {
        const k = `${it.is_bundling ? 'B' : 'M'}${it.id_masterbarang}`;
        if (sudahAda.has(k)) return false;
        sudahAda.add(k);
        return true;
      });
    };

    return (
      <View style={{ flex: 1 }}>
        {renderShopTabs(analisisActiveShopId, setAnalisisActiveShopId, false, false)}
        
        {/* Search bar */}
        <View style={[styles.searchBarRow]}>
          <TextInput
            style={styles.analisisSearchInput}
            placeholder="Cari nama/SKU/merk..."
            value={analisisSearch}
            onChangeText={setAnalisisSearch}
          />
          <TouchableOpacity style={styles.refreshBtn} onPress={fetchAnalisis}>
            <Ionicons name="refresh" size={18} color="#6b7280" />
          </TouchableOpacity>
        </View>

        {/* Filter badges */}
        <View style={styles.filterRow}>
          <Text style={styles.filterLabel}>Harga Coret:</Text>
          {(['all', 'ada', 'tidak'] as const).map(v => (
            <TouchableOpacity
              key={v}
              style={[styles.filterChip, analisisFilterEtalase === v && styles.filterChipActive]}
              onPress={() => setAnalisisFilterEtalase(v)}
            >
              <Text style={[styles.filterChipText, analisisFilterEtalase === v && styles.filterChipTextActive]}>
                {v === 'all' ? 'Semua' : v === 'ada' ? '✅ Ada' : '❌ Belum Ada'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.filterRow}>
          <Text style={styles.filterLabel}>Urut Stok:</Text>
          {(['default', 'stok_desc', 'stok_asc'] as const).map(v => (
            <TouchableOpacity
              key={v}
              style={[styles.filterChip, analisisSort === v && styles.filterChipActive]}
              onPress={() => setAnalisisSort(v)}
            >
              <Text style={[styles.filterChipText, analisisSort === v && styles.filterChipTextActive]}>
                {v === 'default' ? 'Default' : v === 'stok_desc' ? 'Terbanyak ↓' : 'Tersedikit ↑'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Select-all bar */}
        <View style={styles.selectAllBar}>
          <TouchableOpacity onPress={allSelected ? clearAll : selectAll} style={styles.selectAllBtn}>
            <Ionicons name={allSelected ? 'checkbox' : 'square-outline'} size={20} color="#f59e0b" />
            <Text style={styles.selectAllText}>
              {allSelected ? 'Batal Semua' : `Pilih Semua (${filtered.length})`}
            </Text>
          </TouchableOpacity>
          {analisisFilterEtalase === 'tidak' && filtered.length > 0 && (
            <TouchableOpacity
              style={styles.selectAllQuickBtn}
              onPress={() => setAnalisisSelected(new Set(allIds))}
            >
              <Text style={styles.selectAllQuickText}>Pilih Semua Belum Promo</Text>
            </TouchableOpacity>
          )}
        </View>

        {loadingAnalisis
          ? <ActivityIndicator size="large" color="#f59e0b" style={styles.loader} />
          : (
          <FlatList
            data={filtered}
            keyExtractor={(item: any, index: number) => String(item.id || item.id_masterbarang || item.id_produk || index)}
            refreshControl={<RefreshControl refreshing={loadingAnalisis} onRefresh={fetchAnalisis} />}
            renderItem={({ item }: any) => {
              const currentId = item.id || item.id_masterbarang || item.id_produk;
              const isChecked = analisisSelected.has(currentId);
              const hasEtalase = item.jumlah_etalase_harga_coret > 0;
              return (
                <TouchableOpacity
                  style={[styles.card, isChecked && styles.cardSelected]}
                  onPress={() => toggleOne(currentId)}
                  onLongPress={() => {
                    openAddModalWithItems(buildPromoItems(new Set([currentId])), analisisActiveShopId);
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <Ionicons
                      name={isChecked ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={isChecked ? '#f59e0b' : '#d1d5db'}
                      style={{ marginRight: 10, marginTop: 2 }}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={[styles.cardTitle, { flex: 1 }]}>{item.nama}</Text>
                        <View style={[styles.etalaseBadge, hasEtalase ? styles.etalaseBadgeActive : styles.etalaseBadgeNone]}>
                          <Text style={[styles.etalaseBadgeText, hasEtalase ? { color: '#15803d' } : { color: '#9ca3af' }]}>
                            {hasEtalase ? `✓ ${item.jumlah_etalase_harga_coret} Promo` : '— Belum Promo'}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.rowBetween}>
                        <Text style={[styles.cardDetail, { flex: 1 }]}>SKU: {item.sku}{item.merk ? ` · ${item.merk}` : ''}</Text>
                        <Text style={[styles.cardDetail, { fontWeight: 'bold', color: Number(item.stok || 0) > 0 ? '#0f766e' : '#dc2626' }]}>
                          Stok: {Number(item.stok || 0).toLocaleString('id-ID')}
                        </Text>
                      </View>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardDetail}>HPP: Rp {Number(item.hpp).toLocaleString('id-ID')}</Text>
                        <Text style={styles.cardDetail}>Harga Online: Rp {Number(item.harga_jual_2).toLocaleString('id-ID')}</Text>
                      </View>
                      {/* Harga yang sedang tayang di marketplace sekarang (Shopee live; induk bervarian = rentang). Hilang bila server belum mengirimnya. */}
                      {Number(item.harga_marketplace) > 0 && (
                        <Text style={[styles.cardDetail, { fontWeight: 'bold', color: '#0f766e' }]}>
                          Harga di Marketplace: Rp {Number(item.harga_marketplace).toLocaleString('id-ID')}
                          {Number(item.harga_marketplace_maks) > Number(item.harga_marketplace) ? ` - Rp ${Number(item.harga_marketplace_maks).toLocaleString('id-ID')}` : ''}
                        </Text>
                      )}
                      
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                        <Text style={[styles.cardDetail, { fontWeight: 'bold', marginBottom: 0 }]}>
                          Shopee Bound: {item.jumlah_shopee_bound}
                        </Text>
                        {hasEtalase && (
                          <TouchableOpacity 
                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#e0f2fe', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 }}
                            onPress={(e) => {
                              e.stopPropagation();
                              setEtalaseModalItems(item.etalase_harga_coret);
                              setEtalaseModalProductName(`${item.nama} (${item.sku})`);
                              setEtalaseModalVisible(true);
                            }}
                          >
                            <Ionicons name="information-circle" size={16} color="#0284c7" />
                            <Text style={{ fontSize: 12, color: '#0284c7', fontWeight: 'bold', marginLeft: 4 }}>Detail Etalase</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {item.variants && item.variants.length > 0 && !item.is_single_product && (
                        <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f3f4f6' }}>
                          <TouchableOpacity 
                            onPress={(e) => {
                              e.stopPropagation();
                              setExpandedVariants(prev => {
                                const next = new Set(prev);
                                if (next.has(currentId)) next.delete(currentId);
                                else next.add(currentId);
                                return next;
                              });
                            }}
                            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}
                          >
                            <Text style={{ color: '#3b82f6', fontWeight: '600', fontSize: 13 }}>
                              {item.variants.length} Varian
                            </Text>
                            <Ionicons name={expandedVariants.has(currentId) ? "chevron-up" : "chevron-down"} size={14} color="#3b82f6" style={{ marginLeft: 4 }} />
                          </TouchableOpacity>
                          
                          {expandedVariants.has(currentId) && (
                            <View style={{ marginTop: 4, backgroundColor: '#f8fafc', padding: 8, borderRadius: 6 }}>
                              {item.variants.map((v: any, vIdx: number) => (
                                <View key={vIdx} style={{ marginBottom: vIdx < item.variants.length - 1 ? 8 : 0, paddingBottom: vIdx < item.variants.length - 1 ? 8 : 0, borderBottomWidth: vIdx < item.variants.length - 1 ? 1 : 0, borderBottomColor: '#e2e8f0' }}>
                                  <Text style={{ fontSize: 13, fontWeight: '500', color: '#1e293b' }}>{v.nama}</Text>
                                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                    <Text style={{ fontSize: 11, color: '#64748b', flex: 1 }}>{v.sku}</Text>
                                    <Text style={{ fontSize: 12, fontWeight: 'bold', color: Number(v.stok || 0) > 0 ? '#0f766e' : '#dc2626' }}>
                                      Stok: {Number(v.stok || 0).toLocaleString('id-ID')}
                                    </Text>
                                  </View>
                                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                                    <Text style={{ fontSize: 12, color: '#475569' }}>HPP: Rp {Number(v.hpp).toLocaleString('id-ID')}</Text>
                                    <Text style={{ fontSize: 12, color: '#475569' }}>Harga Online: Rp {Number(v.harga_jual_2).toLocaleString('id-ID')}</Text>
                                  </View>
                                  {Number(v.harga_marketplace) > 0 && (
                                    <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#0f766e', marginTop: 2 }}>
                                      Harga di Marketplace: Rp {Number(v.harga_marketplace).toLocaleString('id-ID')}
                                    </Text>
                                  )}
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={<Text style={styles.emptyText}>Tidak ada data analisis.</Text>}
            contentContainerStyle={{ paddingBottom: selectedCount > 0 ? 100 : 16 }}
          />
        )}

        {/* Floating action bar when items selected */}
        {selectedCount > 0 && (
          <View style={styles.selectionActionBar}>
            <Text style={styles.selectionCount}>{selectedCount} barang dipilih</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={styles.selectionClearBtn} onPress={clearAll}>
                <Text style={styles.selectionClearText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.selectionPromoBtn}
                onPress={() => {
                  openAddModalWithItems(buildPromoItems(analisisSelected), analisisActiveShopId);
                  clearAll();
                }}
              >
                <Ionicons name="pricetag" size={16} color="#fff" />
                <Text style={styles.selectionPromoText}>Buat Promo</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  };

  const renderScene = ({ route }: any) => {
    switch (route.key) {
      case 'lokal': return renderLokal();
      case 'aktif': return renderAktif();
      case 'riwayat': return renderRiwayat();
      case 'analisis': return renderAnalisis();
      default: return null;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.screenHeader}>
        <TouchableOpacity onPress={() => navigation.toggleDrawer?.()} style={styles.menuBtn}>
          <Ionicons name="menu" size={28} color="white" />
        </TouchableOpacity>
        <Text style={styles.screenHeaderTitle}>Diskon & Promo</Text>
      </View>
      <View style={styles.container}>
      <TabView
        navigationState={{ index, routes }}
        renderScene={renderScene}
        onIndexChange={setIndex}
        initialLayout={{ width: layout.width }}
        renderTabBar={props => (
          <TabBar
            {...props}
            scrollEnabled
            indicatorStyle={{ backgroundColor: '#f59e0b' }}
            style={{ backgroundColor: '#fff' }}
            labelStyle={{ color: '#374151', fontWeight: 'bold', fontSize: 13, textTransform: 'none' }}
            activeColor="#f59e0b"
            inactiveColor="#9ca3af"
            tabStyle={{ width: 'auto', minWidth: 100 }}
          />
        )}
      />

      {/* FAB Tambah Promo - di tab Live Shopee */}
      {routes[index]?.key === 'aktif' && (
        <TouchableOpacity 
          style={styles.fab}
          onPress={openAddModal}
        >
          <Ionicons name="add" size={24} color="white" />
        </TouchableOpacity>
      )}

      {/* Modal Detail Live Shopee */}
      {/* Mencari kampanye yang memuat barang dari detail pesanan (bukan Modal agar tidak bentrok dengan modal rincian di iOS) */}
      {findingCampaign && (
        <View style={styles.findingOverlay} pointerEvents="auto">
          <View style={styles.findingBox}>
            <ActivityIndicator size="large" color="#f59e0b" />
            <Text style={styles.findingText}>Mencari kampanye yang memuat barang ini...</Text>
          </View>
        </View>
      )}

      {/* Beberapa kampanye memuat barang yang sama: pilih salah satu untuk dibuka rinciannya */}
      <Modal visible={!!campaignPicker} transparent animationType="fade" onRequestClose={() => setCampaignPicker(null)} statusBarTranslucent>
        <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={() => setCampaignPicker(null)}>
          <TouchableOpacity activeOpacity={1} style={styles.pickerSheet} onPress={() => {}}>
            <Text style={styles.pickerTitle}>Pilih Kampanye</Text>
            <Text style={styles.pickerSub} numberOfLines={2}>{campaignPicker?.itemName || 'Barang ini'} ada di {campaignPicker?.promos.length || 0} kampanye</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {(campaignPicker?.promos || []).map((p: any) => (
                <TouchableOpacity key={livePromoKey(p)} style={styles.pickerItem} onPress={() => pickCampaign(p)}>
                  <Text style={styles.cardTitle}>{p.discount_name}</Text>
                  <Text style={styles.cardDetail}>{moment(p.start_time * 1000).format('DD MMM YYYY')} sd {moment(p.end_time * 1000).format('DD MMM YYYY')}</Text>
                  <View style={[styles.statusBadge, { alignSelf: 'flex-start', marginTop: 4 }, p.status_api === 'ongoing' ? styles.statusActive : styles.statusUpcoming]}>
                    <Text style={styles.statusText}>{String(p.status_api || '').toUpperCase()}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.pickerCancel} onPress={() => setCampaignPicker(null)}>
              <Text style={styles.pickerCancelText}>Tutup</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal visible={detailModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setDetailModalVisible(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#f8fafc' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' }}>
            <TouchableOpacity onPress={() => setDetailModalVisible(false)} style={{ padding: 8, marginRight: 8 }}>
              <Ionicons name="close" size={24} color="#334155" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#0f172a' }}>{detailPromo?.discount_name || detailPromo?.nama_promo}</Text>
              <Text style={{ fontSize: 13, color: '#64748b' }}>{detailPromo?.shop_name}</Text>
            </View>
            {(detailPromo?.status_api === 'ongoing' || detailPromo?.status_api === 'upcoming') && shopeeDetailItems.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setBulkCheckTarget('detail');
                  setBulkCheckPriceA('current_promo');
                  setBulkCheckPriceB('hpp');
                  setBulkCheckOperator('lt');
                  setBulkCheckVal('30');
                  setBulkCheckOpen(true);
                }}
                style={{ backgroundColor: '#eff6ff', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, marginRight: 8 }}
              >
                <Text style={{ color: '#2563eb', fontWeight: 'bold', fontSize: 13 }}>Cek Massal</Text>
              </TouchableOpacity>
            )}
            {(detailPromo?.status_api === 'ongoing' || detailPromo?.status_api === 'upcoming') && (
              <TouchableOpacity onPress={handleSavePromoPrice} disabled={savingPrice} style={{ backgroundColor: '#f59e0b', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 }}>
                {savingPrice ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 13 }}>Simpan</Text>}
              </TouchableOpacity>
            )}
          </View>
          {shopeeDetailItems.length > 0 && (
            <View style={[styles.selectAllBar, { backgroundColor: '#fff' }]}>
              <TouchableOpacity
                onPress={() => {
                  const allKeys = shopeeDetailItems.map((it: any) => `${it.item_id}:${it.model_id || ''}`);
                  const allSel = allKeys.length > 0 && allKeys.every((k: string) => selectedShopeeDetailKeys.has(k));
                  setSelectedShopeeDetailKeys(allSel ? new Set() : new Set(allKeys));
                }}
                style={styles.selectAllBtn}
              >
                <Ionicons
                  name={shopeeDetailItems.every((it: any) => selectedShopeeDetailKeys.has(`${it.item_id}:${it.model_id || ''}`)) ? 'checkbox' : 'square-outline'}
                  size={20}
                  color="#f59e0b"
                />
                <Text style={styles.selectAllText}>
                  {selectedShopeeDetailKeys.size > 0 ? `${selectedShopeeDetailKeys.size} Dipilih` : `Pilih Semua (${shopeeDetailItems.length})`}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          {loadingShopeeDetail ? (
            <ActivityIndicator size="large" color="#f59e0b" style={{ marginTop: 40 }} />
          ) : (
            <FlatList
              data={shopeeDetailItems}
              keyExtractor={(_, idx) => idx.toString()}
              contentContainerStyle={{ padding: 16 }}
              renderItem={({ item }) => {
                const detailKey = `${item.item_id}:${item.model_id || ''}`;
                const isItemSelected = selectedShopeeDetailKeys.has(detailKey);
                return (
                <View style={{ backgroundColor: 'white', padding: 16, borderRadius: 12, marginBottom: 12, borderWidth: isItemSelected ? 2 : 1, borderColor: isItemSelected ? '#f59e0b' : '#e2e8f0' }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                    <View style={{ flexDirection: 'row', flex: 1, paddingRight: 8 }}>
                      <TouchableOpacity
                        onPress={() => {
                          setSelectedShopeeDetailKeys(prev => {
                            const next = new Set(prev);
                            if (next.has(detailKey)) next.delete(detailKey); else next.add(detailKey);
                            return next;
                          });
                        }}
                        style={{ marginRight: 8, marginTop: 2 }}
                      >
                        <Ionicons name={isItemSelected ? 'checkbox' : 'square-outline'} size={20} color={isItemSelected ? '#f59e0b' : '#d1d5db'} />
                      </TouchableOpacity>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#1e293b', marginBottom: 4 }}>
                          {item.item_name || item.nama || `Item #${item.item_id}`} {item.model_name ? `- ${item.model_name}` : ''}
                        </Text>
                        <Text style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
                          {item.item_sku || item.model_sku || item.sku || ''}
                        </Text>
                      </View>
                    </View>
                    <View style={{ alignItems: 'center' }}>
                      {togglingItem[`${item.item_id}:${item.model_id || ''}`] ? (
                        <ActivityIndicator size="small" color="#f59e0b" style={{ marginVertical: 4 }} />
                      ) : (
                        <Switch 
                          value={activeStatusMap[`${item.item_id}:${item.model_id || ''}`] ?? true}
                          onValueChange={(val) => handleToggleItemStatus(item, val)}
                          disabled={detailPromo?.status_api !== 'ongoing' && detailPromo?.status_api !== 'upcoming'}
                        />
                      )}
                      <Text style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>{activeStatusMap[`${item.item_id}:${item.model_id || ''}`] !== false ? 'Aktif' : 'Nonaktif'}</Text>
                    </View>
                  </View>
                  
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                    <Text style={{ color: '#475569' }}>Harga Normal</Text>
                    <Text style={{ textDecorationLine: 'line-through', color: '#94a3b8' }}>Rp {Number(item.harga_asli || item.original_price || item.harga_normal || 0).toLocaleString('id-ID')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12, alignItems: 'center' }}>
                    <Text style={{ color: '#ef4444', fontWeight: 'bold' }}>Harga Promo</Text>
                    {detailPromo?.status_api === 'ongoing' || detailPromo?.status_api === 'upcoming' ? (
                       <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={{ color: '#ef4444', fontWeight: 'bold', marginRight: 4 }}>Rp</Text>
                          <TextInput 
                             style={{ borderWidth: 1, borderColor: '#ef4444', color: '#ef4444', fontWeight: 'bold', paddingVertical: 2, paddingHorizontal: 6, borderRadius: 4, textAlign: 'right', minWidth: 80 }}
                             keyboardType="numeric"
                             value={editPriceMap[`${item.item_id}:${item.model_id || ''}`]}
                             onChangeText={(val) => setEditPriceMap(prev => ({...prev, [`${item.item_id}:${item.model_id || ''}`]: val}))}
                          />
                       </View>
                    ) : (
                       <Text style={{ color: '#ef4444', fontWeight: 'bold' }}>Rp {Number(item.harga_promo).toLocaleString('id-ID')}</Text>
                    )}
                  </View>
                  {(() => {
                    const hargaNormal = Number(item.harga_asli || item.original_price || item.harga_normal || 0);
                    const editing = detailPromo?.status_api === 'ongoing' || detailPromo?.status_api === 'upcoming';
                    const promoNow = Number(editing ? (editPriceMap[`${item.item_id}:${item.model_id || ''}`] ?? item.harga_promo ?? 0) : (item.harga_promo || 0));
                    return hargaNormal > 0 && promoNow >= hargaNormal ? (
                      <Text style={{ color: '#ef4444', fontSize: 11, fontWeight: 'bold', textAlign: 'right', marginTop: -8, marginBottom: 10 }}>
                        {promoNow === hargaNormal ? 'Sama dengan' : 'Melebihi'} harga normal (Rp {hargaNormal.toLocaleString('id-ID')})
                      </Text>
                    ) : null;
                  })()}

                  <View style={{ backgroundColor: '#f8fafc', padding: 12, borderRadius: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>HPP</Text>
                      <Text style={{ fontSize: 12, fontWeight: '600' }}>Rp {Number(item.hpp).toLocaleString('id-ID')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>Base (Harga Online)</Text>
                      <Text style={{ fontSize: 12, fontWeight: '600' }}>Rp {Number(item.harga_jual_2 ?? item.harga_base ?? item.hargajual2 ?? 0).toLocaleString('id-ID')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingTop: 4, borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>Margin Promo</Text>
                      <Text style={{ fontSize: 12, fontWeight: 'bold', color: item.harga_promo - item.hpp > 0 ? '#16a34a' : '#ef4444' }}>
                        Rp {Number(item.harga_promo - item.hpp).toLocaleString('id-ID')}
                        {(() => {
                          const hppVal = Number(item.hpp) || 0;
                          const promoVal = Number(item.harga_promo) || 0;
                          if (hppVal > 0) {
                            const perc = (((promoVal - hppVal) / hppVal) * 100).toFixed(1);
                            return ` (${perc}%)`;
                          }
                          return ' (-)';
                        })()}
                      </Text>
                    </View>
                  </View>
                </View>
                );
              }}
              ListEmptyComponent={
                <View style={{ alignItems: 'center', marginTop: 30, padding: 20 }}>
                  <Ionicons name="time-outline" size={48} color="#94a3b8" />
                  <Text style={{ textAlign: 'center', marginTop: 12, color: '#64748b', fontSize: 16 }}>
                    Detail produk belum tersedia.
                  </Text>
                  <Text style={{ textAlign: 'center', marginTop: 8, color: '#94a3b8', fontSize: 13 }}>
                    Untuk promo yang baru dibuat, Shopee membutuhkan waktu sekitar 1-3 menit untuk memproses dan menampilkan detail barang. Silakan tutup dan coba buka lagi beberapa saat lagi.
                  </Text>
                </View>
              }
            />
          )}
          {/* Modal anak harus nested di dalam modal induk agar tampil di iOS */}
          {renderBulkCheckModals()}
        </SafeAreaView>
      </Modal>

      {/* Modal Detail Etalase Info */}
      <Modal visible={etalaseModalVisible} transparent={true} animationType="fade" onRequestClose={() => setEtalaseModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ backgroundColor: 'white', borderRadius: 16, width: '100%', maxHeight: '80%', padding: 20 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#0f172a', flex: 1 }}>Detail Etalase Harga Coret</Text>
              <TouchableOpacity onPress={() => setEtalaseModalVisible(false)}>
                <Ionicons name="close-circle" size={28} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 14, color: '#334155', marginBottom: 12, fontWeight: '500' }}>{etalaseModalProductName}</Text>
            <FlatList
              data={etalaseModalItems}
              keyExtractor={(_, i) => i.toString()}
              renderItem={({ item }) => (
                <View style={{ padding: 12, backgroundColor: '#f8fafc', borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: '#e2e8f0' }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: 'bold', color: '#1e293b', fontSize: 14 }}>{item.discount_name}</Text>
                      <Text style={{ fontSize: 11, color: '#64748b' }}>ID: {item.discount_id}</Text>
                    </View>
                    <View style={{ backgroundColor: item.status_api === 'ongoing' ? '#dcfce7' : '#e0f2fe', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginLeft: 8 }}>
                      <Text style={{ color: item.status_api === 'ongoing' ? '#166534' : '#0369a1', fontSize: 10, fontWeight: 'bold' }}>
                        {item.status_api?.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <View style={{ backgroundColor: '#fff3e0', alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginBottom: 8 }}>
                    <Text style={{ color: '#e65100', fontSize: 11, fontWeight: 'bold' }}>{item.variant_name || item.shop_name}</Text>
                  </View>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <Text style={{ fontSize: 12, color: '#475569' }}>Harga Normal</Text>
                    <Text style={{ fontSize: 12, textDecorationLine: 'line-through', color: '#9ca3af' }}>Rp {Number(item.harga_asli || 0).toLocaleString('id-ID')}</Text>
                  </View>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <Text style={{ fontSize: 12, fontWeight: 'bold', color: '#1e293b' }}>Harga Promo</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={{ fontSize: 13, fontWeight: 'bold', color: '#ef4444', marginRight: 6 }}>Rp {Number(item.harga_promo || 0).toLocaleString('id-ID')}</Text>
                      {item.diskon_pct ? (
                        <View style={{ backgroundColor: '#fee2e2', paddingHorizontal: 4, paddingVertical: 2, borderRadius: 4 }}>
                          <Text style={{ color: '#ef4444', fontSize: 10, fontWeight: 'bold' }}>-{item.diskon_pct}%</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
                    <Text style={{ fontSize: 11, color: '#64748b' }}>HPP: Rp {Number(item.hpp || 0).toLocaleString('id-ID')}</Text>
                    {item.margin_pct !== null && item.margin_pct !== undefined ? (
                      <View style={{ backgroundColor: Number(item.margin_pct) < 0 ? '#fee2e2' : '#dcfce7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                        <Text style={{ fontSize: 10, fontWeight: 'bold', color: Number(item.margin_pct) < 0 ? '#ef4444' : '#16a34a' }}>
                          Margin: {item.margin_pct}%
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Cek Massal dari layar utama; saat modal detail terbuka, dirender nested di dalamnya (iOS) */}
      {!detailModalVisible && renderBulkCheckModals()}

      {/* Modal Add Promo */}
      <Modal
        visible={isAddModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setAddModalVisible(false)}
      >
        <DiskonAddModal 
          initialItems={preselectedItems}
          initialShop={initialShopForModal}
          onClose={() => setAddModalVisible(false)} 
          onSuccess={() => {
            setAddModalVisible(false);
            fetchLivePromos();
            fetchAnalisis();
          }} 
        />
      </Modal>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f59e0b' },
  screenHeader: { flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: '#f59e0b' },
  menuBtn: { marginRight: 16 },
  screenHeaderTitle: { fontSize: 20, fontWeight: 'bold', color: 'white' },
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  tabContent: { flex: 1, padding: 12 },
  loader: { marginTop: 40 },
  card: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  shopTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f3f4f6',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  shopTabActive: {
    backgroundColor: '#eff6ff',
    borderColor: '#3b82f6',
  },
  shopTabText: {
    color: '#4b5563',
    fontWeight: '500',
    fontSize: 13,
  },
  shopTabTextActive: {
    color: '#1d4ed8',
    fontWeight: 'bold',
  },
  cardSelected: {
    borderColor: '#f59e0b',
    borderWidth: 2,
    backgroundColor: '#fffbeb',
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardTitle: { fontSize: 16, fontWeight: 'bold', color: '#1f2937', flex: 1 },
  cardShop: { fontSize: 14, color: '#f59e0b', fontWeight: '600', marginBottom: 4 },
  cardDetail: { fontSize: 13, color: '#4b5563', marginBottom: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  statusActive: { backgroundColor: '#dcfce7' },
  statusInactive: { backgroundColor: '#f3f4f6' },
  statusUpcoming: { backgroundColor: '#fef9c3' },
  statusText: { fontSize: 12, fontWeight: 'bold', color: '#374151' },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12, borderTopWidth: 1, borderTopColor: '#e5e7eb', paddingTop: 12 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', marginLeft: 16 },
  actionText: { marginLeft: 4, fontSize: 14, fontWeight: '600' },
  emptyText: { textAlign: 'center', marginTop: 40, color: '#9ca3af' },
  findingOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.75)', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  findingBox: { backgroundColor: '#fff', borderRadius: 12, paddingVertical: 20, paddingHorizontal: 24, alignItems: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  findingText: { marginTop: 10, fontSize: 13, color: '#4b5563' },
  pickerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  pickerSheet: { width: '100%', maxWidth: 520, backgroundColor: '#fff', borderRadius: 14, padding: 16 },
  pickerTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  pickerSub: { fontSize: 13, color: '#6b7280', marginTop: 2, marginBottom: 10 },
  pickerItem: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, padding: 12, marginBottom: 8 },
  pickerCancel: { marginTop: 4, paddingVertical: 10, alignItems: 'center' },
  pickerCancelText: { fontSize: 14, fontWeight: '600', color: '#6b7280' },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#f59e0b',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  etalaseContainer: { marginTop: 8, backgroundColor: '#f8fafc', padding: 8, borderRadius: 6 },
  etalaseTitle: { fontSize: 12, fontWeight: 'bold', color: '#64748b', marginBottom: 4 },
  etalaseText: { fontSize: 12, color: '#334155', marginBottom: 2 },
  // Analisis

  etalaseBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10, marginLeft: 6 },
  etalaseBadgeActive: { backgroundColor: '#dcfce7' },
  etalaseBadgeNone: { backgroundColor: '#f3f4f6' },
  etalaseBadgeText: { fontSize: 10, fontWeight: 'bold' },
  searchBarRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  analisisSearchInput: { flex: 1, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 8, fontSize: 13, backgroundColor: '#f9fafb', marginRight: 8 },
  refreshBtn: { padding: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff', gap: 6, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  filterLabel: { fontSize: 12, color: '#6b7280', fontWeight: '600', marginRight: 4 },
  filterChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#e5e7eb' },
  filterChipActive: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  filterChipText: { fontSize: 11, color: '#6b7280', fontWeight: '600' },
  filterChipTextActive: { color: '#d97706' },
  selectAllBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#f9fafb', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  selectAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectAllText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  selectAllQuickBtn: { backgroundColor: '#fff3cd', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: '#f59e0b' },
  selectAllQuickText: { fontSize: 11, color: '#d97706', fontWeight: 'bold' },
  selectionActionBar: { position: 'absolute', bottom: 24, left: 12, right: 12, backgroundColor: '#1e3a8a', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 6, elevation: 8 },
  selectionCount: { color: '#fff', fontWeight: 'bold', fontSize: 14 },
  selectionClearBtn: { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  selectionClearText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  selectionPromoBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f59e0b', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  selectionPromoText: { color: '#fff', fontWeight: 'bold', fontSize: 13 },
  // Cek Massal
  bulkCheckLabel: { fontSize: 12, color: '#374151', fontWeight: '600', marginBottom: 6 },
  bulkCheckPresetChip: { backgroundColor: '#f3f4f6', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: '#e5e7eb' },
  bulkCheckPresetChipText: { fontSize: 11, color: '#374151', fontWeight: '600' },
  modalCancelBtn: { backgroundColor: '#f3f4f6', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center' },
});
