import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { CommonActions } from '@react-navigation/native';
import { useScreenInsets } from '../../hooks/useScreenInsets';
import { useRequestGuard } from '../../hooks/useRequestGuard';
import type { ReturnTarget } from '../../hooks/useReturnToSource';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
  Modal,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  FlatList,
  BackHandler,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import KartuStokModal from '../../components/KartuStokModal';

interface Item {
  id: number;
  id_dso: number;
  nama: string;
  merk: string;
  kategori: string;
  harga: string;
  qty: string;
  keterangan: string;
  sku: string;
}

interface StokOpname {
  id: string;
  tanggal: string;
  user?: string;
  jumlah_barang?: number;
  cocok?: { nama: string; sku: string; qty: number }[];
}

// Pesanan marketplace yang belum dicetak / belum scan out untuk SATU barang (dari /stokopname/info-stok).
// Stok master baru berkurang saat scan out, jadi barang ini kemungkinan sudah diambil gudang (fisik lebih sedikit dari master).
interface PesananToko {
  toko: string;
  platform: string;
  belum_cetak_pesanan: number;
  belum_cetak_qty: number;
  belum_scanout_pesanan: number;
  belum_scanout_qty: number;
  contoh: string[];
}
interface PesananBarang {
  belum_cetak_qty: number;
  belum_scanout_qty: number;
  toko: PesananToko[];
}

// Helper function to format date
const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = date.getDate().toString().padStart(2, '0');
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${day} ${month} ${year} ${hours}:${minutes}`;
};

const getCurrentDateTime = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const day = now.getDate().toString().padStart(2, '0');
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
};

const StokOpnameScreen = ({ navigation, route }: any) => {
  const insets = useScreenInsets();
  const openGuard = useRequestGuard();
  // Layar asal bila stok opname dibuka dari Kartu Stok (ID diketuk): tombol kembali membawa user ke sana
  const [sourceTarget, setSourceTarget] = useState<ReturnTarget | null>(null);
  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [id, setId] = useState<string>('BARU');
  const [tanggal, setTanggal] = useState<string>(getCurrentDateTime());
  const [items, setItems] = useState<Item[]>([]);
  const [lawanmodal, setLawanmodal] = useState<boolean>(true);
  const [stockMode, setStockMode] = useState<'REPLACE' | 'ADJUST'>('ADJUST');
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [stokOpnameList, setStokOpnameList] = useState<StokOpname[]>([]);
  const [showSearchBarang, setShowSearchBarang] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [showKartuStok, setShowKartuStok] = useState<boolean>(false);
  const [kartuStokItemId, setKartuStokItemId] = useState<number | null>(null);
  const [kartuStokItemNama, setKartuStokItemNama] = useState<string>('');
  // Pilihan ganda di pencarian barang (id -> barang); modal tetap terbuka sampai "Tambah"
  const [pilihan, setPilihan] = useState<Map<number, any>>(new Map());
  // Stok master terkini per barang (id -> stok). Sengaja TERPISAH dari `items` agar qty yang sudah diketik tidak ikut berubah saat refresh.
  const [stokMaster, setStokMaster] = useState<Record<number, number>>({});
  const [stokLoading, setStokLoading] = useState<boolean>(false);
  const [stokWaktu, setStokWaktu] = useState<string>('');
  const [pesananBarang, setPesananBarang] = useState<Record<number, PesananBarang>>({});
  const stokGuard = useRequestGuard();
  // Lawan Modal: nilai tersimpan (untuk tahu apakah user mengubahnya saat edit) + kode akun lawan bila bukan 31.1/73
  const [lawanmodalAwal, setLawanmodalAwal] = useState<boolean>(true);
  const [kodeLawanLain, setKodeLawanLain] = useState<string>('');
  // Daftar: cari barang/SKU + filter user
  const [cariText, setCariText] = useState<string>('');
  const [filterUser, setFilterUser] = useState<string>('');
  const [userList, setUserList] = useState<string[]>([]);
  const [daftarTerpotong, setDaftarTerpotong] = useState<boolean>(false);
  const listGuard = useRequestGuard();

  // Ambil stok master terkini + peringatan pesanan. Tidak menyentuh `items` (qty/harga/keterangan tetap).
  const refreshStok = useCallback(async (daftar: Item[]) => {
    const requestId = stokGuard.begin();
    try {
      setStokLoading(true);
      const ids = daftar.map(i => i.id).filter(n => Number.isInteger(n) && n > 0).slice(0, 500);
      const res = await ApiService.get(`/stokopname/info-stok?ids=${ids.join(',')}`);
      if (!stokGuard.isCurrent(requestId)) return;
      if (res?.status) {
        const peta: Record<number, number> = {};
        (res.stok || []).forEach((s: any) => { peta[Number(s.id)] = Number(s.stok); });
        setStokMaster(peta);
        setPesananBarang(res.pesanan || {});
        const d = new Date();
        setStokWaktu(`${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`);
      }
    } catch (error) {
      if (!stokGuard.isCurrent(requestId)) return;
      console.error('Error loading info stok:', error);
    } finally {
      if (stokGuard.isCurrent(requestId)) setStokLoading(false);
    }
  }, [stokGuard]);

  // Saat masuk layar rincian / daftar barang berubah (tambah/hapus): muat stok + peringatan. Hanya id barang yang jadi pemicu.
  const idsKey = items.map(i => i.id).join(',');
  useEffect(() => {
    if (mode === 'list') {
      stokGuard.invalidate();
      setStokLoading(false);
      setStokMaster({});
      setPesananBarang({});
      return;
    }
    refreshStok(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, idsKey]);

  // Baca akun lawan stok opname yang tersimpan dari baris rincian (kodeBAbonus: 31.1 = Lawan Modal, 73 = bukan)
  const terapkanLawanModal = (rows: any[]) => {
    const kode = String(rows?.[0]?.kodeBAbonus ?? '').trim();
    const nilai = kode === '31.1';
    setLawanmodal(nilai);
    setLawanmodalAwal(nilai);
    setKodeLawanLain(kode && kode !== '31.1' && kode !== '73' ? kode : '');
  };

  const openKartuStokInline = (item: Item) => {
    setKartuStokItemId(item.id);
    setKartuStokItemNama(item.nama);
    setShowKartuStok(true);
  };

  // Daftar: muat saat masuk mode daftar; saat cari/filter berubah tunggu user berhenti mengetik
  useEffect(() => {
    if (mode !== 'list') return undefined;
    const t = setTimeout(() => loadStokOpnameList(), cariText ? 400 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, cariText, filterUser]);

  // Buka langsung rincian stok opname yang diketuk dari Kartu Stok (params: openId, returnTo, ts)
  const openId = route?.params?.openId;
  const openTs = route?.params?.ts;
  useEffect(() => {
    if (!openId) return;
    const requestId = openGuard.begin();
    const target: ReturnTarget | null = route?.params?.returnTo ?? null;
    (async () => {
      try {
        setLoading(true);
        const [listRes, detailRes] = await Promise.all([
          ApiService.get('/get/stokop'),
          ApiService.get(`/get/detailstokop/join/masterbarang/${openId}`),
        ]);
        if (!openGuard.isCurrent(requestId)) return;
        if (!detailRes?.status || !Array.isArray(detailRes.data) || detailRes.data.length === 0) {
          Alert.alert('Info', `Rincian Stok Opname #${openId} tidak ditemukan`);
          return;
        }
        const header = (listRes?.data || []).find((s: StokOpname) => String(s.id) === String(openId));
        setItems(detailRes.data.map((item: any) => ({ ...item, id: item.id_barang })));
        terapkanLawanModal(detailRes.data);
        setId(String(openId));
        if (header?.tanggal) setTanggal(String(header.tanggal).replace(' ', 'T'));
        setSourceTarget(target);
        setMode('edit');
      } catch (error) {
        if (!openGuard.isCurrent(requestId)) return;
        console.error('Error opening stok opname from kartu stok:', error);
        Alert.alert('Error', 'Gagal memuat stok opname');
      } finally {
        if (openGuard.isCurrent(requestId)) {
          setLoading(false);
          // Params dibersihkan SETELAH selesai (membersihkan lebih awal memicu cleanup effect dan membatalkan permintaan ini)
          navigation.setParams?.({ openId: undefined, returnTo: undefined });
        }
      }
    })();
    return () => openGuard.invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, openTs]);

  // Dari rincian kembali: ke Kartu Stok bila dibuka dari sana, selain itu ke daftar stok opname
  const handleBackFromEdit = useCallback(() => {
    if (sourceTarget?.name) {
      navigation.dispatch(CommonActions.navigate(sourceTarget.name, sourceTarget.params));
    }
    setSourceTarget(null);
    setMode('list');
  }, [sourceTarget, navigation]);

  useEffect(() => {
    if (mode !== 'edit' || !sourceTarget) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBackFromEdit();
      return true;
    });
    return () => sub.remove();
  }, [mode, sourceTarget, handleBackFromEdit]);

  // Reset search when modal opens/closes
  useEffect(() => {
    if (!showSearchBarang) {
      // Reset when modal closes
      setSearchQuery('');
      setSearchResults([]);
      setSearchLoading(false);
      setPilihan(new Map());
    }
  }, [showSearchBarang]);

  // Debounced search effect
  useEffect(() => {
    if (!showSearchBarang) {
      return;
    }

    if (searchQuery.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    setSearchLoading(true);
    let cancelled = false; // anti respons usang: hasil pencarian lama tidak boleh menimpa pencarian terbaru
    const timeoutId = setTimeout(async () => {
      try {
        // Use the proper /get/masterbarang/search endpoint with OR logic
        // Backend will detect OR logic when all search params are the same
        // SQL: WHERE (NAMA LIKE '%query%' OR SKU LIKE '%query%' OR MERK LIKE '%query%' OR KATEGORI LIKE '%query%')
        const params = new URLSearchParams({
          nama: searchQuery,
          sku: searchQuery,
          merk: searchQuery,
          kategori: searchQuery,
          start: '0',
          end: '50', // Get up to 50 results
          jumlah_online: '2147483647', // Max int to get all items
          search_mode: 'or' // Explicitly request OR logic
        });

        console.log('🔍 Searching with query:', searchQuery);

        const response = await ApiService.get(`/get/masterbarang/search?${params.toString()}`);

        if (cancelled) return;

        if (response.status && response.data) {
          setSearchResults(response.data.slice(0, 20)); // Limit to 20 results for display
        } else {
          setSearchResults([]);
        }
      } catch (error) {
        if (cancelled) return;
        console.error('❌ Error searching barang:', error);
        setSearchResults([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 500); // 500ms debounce

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [searchQuery, showSearchBarang]);

  const loadStokOpnameList = async () => {
    const requestId = listGuard.begin(); // anti respons usang: hasil cari/filter lama tidak boleh menimpa yang terbaru
    try {
      setRefreshing(true);
      const params = new URLSearchParams();
      if (cariText.trim()) params.set('q', cariText.trim());
      if (filterUser) params.set('user', filterUser);
      const response = await ApiService.get(`/stokopname/daftar?${params.toString()}`);
      if (!listGuard.isCurrent(requestId)) return;
      if (response.status && Array.isArray(response.data)) {
        setStokOpnameList(response.data); // sudah terbaru di atas dari server
        setUserList(Array.isArray(response.users) ? response.users : []);
        setDaftarTerpotong(!!response.truncated);
      } else {
        throw new Error('daftar tidak tersedia');
      }
    } catch (error) {
      if (!listGuard.isCurrent(requestId)) return;
      try {
        // Cadangan (server belum punya /stokopname/daftar): daftar lama tanpa cari/filter
        const response = await ApiService.get('/get/stokop');
        if (!listGuard.isCurrent(requestId)) return;
        if (response.status && response.data) {
          // Terbaru di atas (tanggal menurun, lalu id menurun)
          const urut = [...response.data].sort((a: StokOpname, b: StokOpname) => {
            const ta = new Date(String(a.tanggal).replace(' ', 'T')).getTime() || 0;
            const tb = new Date(String(b.tanggal).replace(' ', 'T')).getTime() || 0;
            if (tb !== ta) return tb - ta;
            return Number(b.id) - Number(a.id);
          });
          setStokOpnameList(urut);
          setDaftarTerpotong(false);
        }
      } catch (error2) {
        if (!listGuard.isCurrent(requestId)) return;
        console.error('Error loading stok opname list:', error2);
        Alert.alert('Error', 'Gagal memuat daftar stok opname');
      }
    } finally {
      if (listGuard.isCurrent(requestId)) setRefreshing(false);
    }
  };

  const loadStokOpname = async (stokOpnameId: string, stokOpnameTanggal?: string) => {
    try {
      setLoading(true);
      const response = await ApiService.get(`/get/detailstokop/join/masterbarang/${stokOpnameId}`);
      if (response.status && response.data) {
        const loadedItems = response.data.map((item: any) => ({
          ...item,
          id: item.id_barang,
        }));
        setItems(loadedItems);
        terapkanLawanModal(response.data);
        setId(stokOpnameId);
        if (stokOpnameTanggal) {
          setTanggal(stokOpnameTanggal.replace(' ', 'T'));
        }
        setMode('edit');
      }
    } catch (error) {
      console.error('Error loading stok opname:', error);
      Alert.alert('Error', 'Gagal memuat stok opname');
    } finally {
      setLoading(false);
    }
  };



  // Pilihan ganda: ketuk untuk centang/lepas centang; barang yang sudah ada di daftar tidak bisa dipilih lagi
  const handleToggleBarang = (barang: any) => {
    if (items.some(item => item.id === barang.id)) return;
    setPilihan(prev => {
      const next = new Map(prev);
      if (next.has(barang.id)) next.delete(barang.id);
      else next.set(barang.id, barang);
      return next;
    });
  };

  // Tambahkan semua barang terpilih sekaligus lalu tutup modal (qty/keterangan barang lama tidak disentuh)
  const handleTambahTerpilih = () => {
    if (pilihan.size === 0) return;
    const baru: Item[] = [];
    pilihan.forEach((barang) => {
      if (items.some(item => item.id === barang.id)) return;
      baru.push({
        id: barang.id,
        id_dso: 0,
        nama: barang.nama,
        merk: barang.merk,
        kategori: barang.kategori,
        harga: barang.hpp?.toString() || barang.harga_beli?.toString() || '0',
        qty: '0',
        keterangan: '',
        sku: barang.sku || '',
      });
    });
    setItems(prev => [...prev, ...baru]);
    setShowSearchBarang(false);
  };

  const handleUpdateItem = (index: number, field: keyof Item, value: string) => {
    const updatedItems = [...items];
    updatedItems[index] = { ...updatedItems[index], [field]: value };
    setItems(updatedItems);
  };

  const handleRemoveItem = (index: number) => {
    Alert.alert(
      'Konfirmasi',
      'Hapus barang dari daftar?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            const updatedItems = items.filter((_, i) => i !== index);
            setItems(updatedItems);
          },
        },
      ]
    );
  };

  const handleSave = async () => {
    if (items.length === 0) {
      Alert.alert('Error', 'Isi barang terlebih dahulu');
      return;
    }

    // Keterangan WAJIB diisi per barang (keputusan user, 8 Okt 2026): agar stok opname berikutnya
    // tahu alasan stok opname sebelumnya (tidak lupa). Jangan jadikan opsional tanpa konfirmasi user.
    // Aturan yang sama ada di web (StokOpname.tsx) dan backend (Controllers/Transaksi/StokOpname.ts).
    const tanpaKeterangan = items.filter(item => !String(item.keterangan ?? '').trim());
    if (tanpaKeterangan.length > 0) {
      Alert.alert('Error', 'Keterangan wajib diisi untuk setiap barang (alasan stok opname).');
      return;
    }

    // Only validate qty for non-REPLACE modes
    // In REPLACE mode, qty can be 0 (to set stock to 0)
    if (stockMode !== 'REPLACE') {
      const hasZeroQty = items.find(item => item.qty === '0' || item.qty === '');
      if (hasZeroQty) {
        Alert.alert('Error', 'Qty tidak boleh 0');
        return;
      }
    }

    try {
      setLoading(true);
      let response: any;
      
      if (id === 'BARU') {
        response = await ApiService.post('/stokopname', {
          tanggal: getCurrentDateTime(),
          items,
          lawanmodal,
          stockMode,
        });
        
        if (response.status) {
          Alert.alert('Sukses', 'Stok opname berhasil dibuat', [
            {
              text: 'OK',
              onPress: () => {
                setId(response.id || 'BARU');
                setMode('list');
                resetForm();
              },
            },
          ]);
        } else {
          Alert.alert('Error', response.reason || 'Gagal menyimpan stok opname');
        }
      } else {
        response = await ApiService.patch('/stokopname', {
          id,
          tanggal: getCurrentDateTime(),
          items,
          stockMode,
          // Lawan Modal hanya dikirim bila user mengubahnya (server lama / akun lawan lain tetap aman)
          ...(lawanmodal !== lawanmodalAwal ? { lawanmodal } : {}),
        });
        
        if (response.status) {
          Alert.alert('Sukses', 'Stok opname berhasil diupdate', [
            {
              text: 'OK',
              onPress: () => {
                setMode('list');
                resetForm();
              },
            },
          ]);
        } else {
          Alert.alert('Error', response.reason || 'Gagal mengupdate stok opname');
        }
      }
    } catch (error) {
      console.error('Error saving stok opname:', error);
      Alert.alert('Error', 'Terjadi kesalahan saat menyimpan');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = () => {
    if (id === 'BARU') return;

    Alert.alert(
      'Konfirmasi Hapus',
      'Apakah Anda yakin ingin menghapus stok opname ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true);
              const response = await ApiService.delete('/stokopname', { id });
              
              if (response.status) {
                Alert.alert('Sukses', 'Stok opname berhasil dihapus', [
                  {
                    text: 'OK',
                    onPress: () => {
                      setMode('list');
                      resetForm();
                    },
                  },
                ]);
              } else {
                Alert.alert('Error', 'Gagal menghapus stok opname');
              }
            } catch (error) {
              console.error('Error deleting stok opname:', error);
              Alert.alert('Error', 'Terjadi kesalahan saat menghapus');
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  const resetForm = () => {
    setId('BARU');
    setItems([]);
    setTanggal(getCurrentDateTime());
    setLawanmodal(true);
    setLawanmodalAwal(true);
    setKodeLawanLain('');
    setStockMode('ADJUST');
  };

  const handleNewStokOpname = () => {
    resetForm();
    setMode('create');
  };

  // Memoized render functions for better performance
  const renderStokOpnameItem = useCallback(({ item }: { item: StokOpname }) => (
    <TouchableOpacity
      style={styles.listCard}
      onPress={() => loadStokOpname(item.id, item.tanggal)}
    >
      <View style={styles.listCardHeader}>
        <Text style={styles.listCardId}>ID: {item.id}</Text>
        <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
      </View>
      <Text style={styles.listCardDate}>
        {formatDate(item.tanggal)}
      </Text>
      {item.user && (
        <Text style={styles.listCardUser}>User: {item.user}</Text>
      )}
      {typeof item.jumlah_barang === 'number' && (
        <Text style={styles.listCardUser}>{item.jumlah_barang} barang</Text>
      )}
      {(item.cocok || []).map((c, idx) => (
        <Text key={idx} style={styles.listCardCocok} numberOfLines={1}>
          {c.nama} ({c.sku || '-'}) • qty {c.qty}
        </Text>
      ))}
    </TouchableOpacity>
  ), []);

  const renderEmptyList = useMemo(() => (
    <View style={styles.emptyState}>
      <Ionicons name="document-text-outline" size={64} color="#D1D5DB" />
      <Text style={styles.emptyStateText}>{cariText.trim() || filterUser ? 'Tidak ada stok opname yang cocok' : 'Belum ada stok opname'}</Text>
      {!(cariText.trim() || filterUser) && (
        <TouchableOpacity style={styles.emptyStateButton} onPress={handleNewStokOpname}>
          <Text style={styles.emptyStateButtonText}>Buat Stok Opname Baru</Text>
        </TouchableOpacity>
      )}
    </View>
  ), [cariText, filterUser]);

  const keyExtractor = useCallback((item: StokOpname) => item.id, []);

  if (mode === 'list') {
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: Math.max(50, insets.top + 3) }]}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#111827" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Stok Opname</Text>
          <TouchableOpacity onPress={handleNewStokOpname} style={styles.addButton}>
            <Ionicons name="add" size={24} color="#f59e0b" />
          </TouchableOpacity>
        </View>

        <View style={styles.listFilterBox}>
          <View style={styles.listSearchRow}>
            <Ionicons name="search" size={18} color="#9CA3AF" />
            <TextInput
              style={styles.listSearchInput}
              placeholder="Cari nama barang atau SKU..."
              value={cariText}
              onChangeText={setCariText}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {cariText !== '' && (
              <TouchableOpacity onPress={() => setCariText('')}>
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>
          {userList.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.userChipRow} keyboardShouldPersistTaps="handled">
              <TouchableOpacity
                style={[styles.userChip, filterUser === '' && styles.userChipActive]}
                onPress={() => setFilterUser('')}
              >
                <Text style={[styles.userChipText, filterUser === '' && styles.userChipTextActive]}>Semua user</Text>
              </TouchableOpacity>
              {userList.map((u) => (
                <TouchableOpacity
                  key={u}
                  style={[styles.userChip, filterUser === u && styles.userChipActive]}
                  onPress={() => setFilterUser(filterUser === u ? '' : u)}
                >
                  <Text style={[styles.userChipText, filterUser === u && styles.userChipTextActive]} numberOfLines={1}>{u}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          {daftarTerpotong && (
            <Text style={styles.listHint}>Menampilkan 500 terbaru. Persempit dengan cari atau filter user.</Text>
          )}
        </View>

        <FlatList
          data={stokOpnameList}
          renderItem={renderStokOpnameItem}
          keyExtractor={keyExtractor}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={loadStokOpnameList} />
          }
          ListEmptyComponent={renderEmptyList}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={true}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: Math.max(50, insets.top + 3) }]}>
        <TouchableOpacity onPress={handleBackFromEdit} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#111827" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {id === 'BARU' ? 'Stok Opname Baru' : `Edit Stok Opname #${id}`}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ScrollView style={styles.content}>
        {/* Info Section */}
        <View style={styles.infoCard}>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>ID</Text>
            <Text style={styles.infoValue}>{id}</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Tanggal</Text>
            <Text style={styles.infoValue}>
              {formatDate(tanggal)}
            </Text>
          </View>
        </View>

        {/* Mode Selection */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Mode Penyesuaian</Text>
          <View style={styles.modeContainer}>
            <TouchableOpacity
              style={[styles.modeButton, stockMode === 'REPLACE' && styles.modeButtonActive]}
              onPress={() => setStockMode('REPLACE')}
            >
              <Text style={[styles.modeButtonText, stockMode === 'REPLACE' && styles.modeButtonTextActive]}>
                REPLACE
              </Text>
              <Text style={styles.modeButtonDesc}>Set stok = qty</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeButton, stockMode === 'ADJUST' && styles.modeButtonActive]}
              onPress={() => setStockMode('ADJUST')}
            >
              <Text style={[styles.modeButtonText, stockMode === 'ADJUST' && styles.modeButtonTextActive]}>
                ADJUST
              </Text>
              <Text style={styles.modeButtonDesc}>Qty = delta</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Lawan Modal: tampil juga saat edit (nilai tersimpan dimuat; hanya dikirim bila diubah) */}
        <TouchableOpacity
          style={styles.checkboxContainer}
          onPress={() => setLawanmodal(!lawanmodal)}
        >
          <Ionicons
            name={lawanmodal ? 'checkbox' : 'square-outline'}
            size={24}
            color="#f59e0b"
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.checkboxLabel}>Lawan Modal</Text>
            {id !== 'BARU' && kodeLawanLain !== '' && lawanmodal === lawanmodalAwal && (
              <Text style={styles.checkboxHint}>Akun lawan tersimpan: {kodeLawanLain} (bukan Modal / 73). Centang atau hapus centang hanya bila ingin menggantinya.</Text>
            )}
            {id !== 'BARU' && lawanmodal !== lawanmodalAwal && (
              <Text style={styles.checkboxHint}>Akan diubah saat disimpan: akun lawan jadi {lawanmodal ? 'Modal (31.1)' : 'bukan Modal (73)'}.</Text>
            )}
          </View>
        </TouchableOpacity>

        {/* Items List */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Daftar Barang ({items.length})</Text>
            <View style={styles.cardHeaderActions}>
              <TouchableOpacity
                style={styles.refreshStokButton}
                onPress={() => refreshStok(items)}
                disabled={stokLoading}
              >
                {stokLoading ? (
                  <ActivityIndicator size="small" color="#f59e0b" />
                ) : (
                  <Ionicons name="refresh" size={20} color="#f59e0b" />
                )}
                <Text style={styles.refreshStokText}>Stok</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.addItemButton}
                onPress={() => setShowSearchBarang(true)}
              >
                <Ionicons name="add-circle" size={24} color="#f59e0b" />
              </TouchableOpacity>
            </View>
          </View>
          {stokWaktu !== '' && items.length > 0 && (
            <Text style={styles.stokWaktu}>Stok master per {stokWaktu} (ketuk Stok untuk memperbarui; isian Qty tidak berubah)</Text>
          )}

          {items.length === 0 ? (
            <View style={styles.emptyItems}>
              <Ionicons name="cube-outline" size={48} color="#D1D5DB" />
              <Text style={styles.emptyItemsText}>Belum ada barang</Text>
            </View>
          ) : (
            items.map((item, index) => (
              <View key={`${item.id}-${index}`} style={styles.itemCard}>
                <View style={styles.itemHeader}>
                  <View style={styles.itemHeaderLeft}>
                    <Text style={styles.itemName}>{item.nama}</Text>
                    <Text style={styles.itemDetails}>
                      {item.merk} • {item.kategori}
                    </Text>
                    <Text style={styles.itemSku}>SKU: {item.sku || '-'}</Text>
                    {stokMaster[item.id] !== undefined && (
                      <Text style={styles.itemStokMaster}>
                        Stok master: {stokMaster[item.id]}
                        {(() => {
                          const q = parseInt(item.qty, 10);
                          // Hanya untuk opname baru; opname yang sudah tersimpan qty-nya sudah masuk ke stok master
                          if (id !== 'BARU' || !Number.isFinite(q) || item.qty === '') return '';
                          const akhir = stockMode === 'REPLACE' ? q : stokMaster[item.id] + q;
                          return `  →  menjadi ${akhir}`;
                        })()}
                      </Text>
                    )}
                    {(() => {
                      const pb = pesananBarang[item.id];
                      if (!pb || (pb.belum_cetak_qty <= 0 && pb.belum_scanout_qty <= 0)) return null;
                      return (
                        <View style={styles.warnBox}>
                          <View style={styles.warnTitleRow}>
                            <Ionicons name="warning" size={16} color="#B45309" />
                            <Text style={styles.warnTitle}>
                              {item.nama}: ada pesanan belum scan out, total -{pb.belum_cetak_qty + pb.belum_scanout_qty}
                            </Text>
                          </View>
                          {pb.toko.map((t, ti) => (
                            <View key={ti} style={styles.warnTokoRow}>
                              <Text style={styles.warnText}>
                                {t.toko}
                                {t.belum_scanout_qty > 0 ? `  •  -${t.belum_scanout_qty} sudah dicetak, belum scan out (${t.belum_scanout_pesanan} pesanan)` : ''}
                                {t.belum_cetak_qty > 0 ? `  •  -${t.belum_cetak_qty} belum dicetak (${t.belum_cetak_pesanan} pesanan)` : ''}
                              </Text>
                              {t.contoh.length > 0 && (
                                <Text style={styles.warnContoh}>No. pesanan: {t.contoh.join(', ')}{(t.belum_scanout_pesanan + t.belum_cetak_pesanan) > t.contoh.length ? ', ...' : ''}</Text>
                              )}
                            </View>
                          ))}
                          <Text style={styles.warnHint}>Stok master belum berkurang untuk pesanan ini; barangnya mungkin sudah diambil gudang.</Text>
                        </View>
                      );
                    })()}
                  </View>
                  <View style={styles.itemHeaderActions}>
                    <TouchableOpacity
                      style={styles.infoBtn}
                      onPress={() => openKartuStokInline(item)}
                    >
                      <Ionicons name="information-circle" size={22} color="#3b82f6" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleRemoveItem(index)}>
                      <Ionicons name="trash-outline" size={20} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.itemInputs}>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Harga Opname</Text>
                    <TextInput
                      style={styles.input}
                      value={item.harga}
                      onChangeText={(value) => {
                        if (/^\d*\.?\d*$/.test(value) || value === '') {
                          handleUpdateItem(index, 'harga', value);
                        }
                      }}
                      keyboardType="decimal-pad"
                      placeholder="0"
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Qty</Text>
                    <TextInput
                      style={styles.input}
                      value={item.qty}
                      onChangeText={(value) => {
                        if (/^-?\d*$/.test(value) || value === '') {
                          handleUpdateItem(index, 'qty', value);
                        }
                      }}
                      keyboardType="number-pad"
                      placeholder="0"
                    />
                  </View>
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>Keterangan *</Text>
                  <TextInput
                    style={styles.input}
                    value={item.keterangan}
                    onChangeText={(value) => handleUpdateItem(index, 'keterangan', value)}
                    placeholder="Alasan opname (wajib)"
                  />
                </View>
              </View>
            ))
          )}
        </View>

        {/* Action Buttons */}
        <View style={styles.actionButtons}>
          {id !== 'BARU' && (
            <TouchableOpacity
              style={[styles.actionButton, styles.deleteButton]}
              onPress={handleDelete}
              disabled={loading}
            >
              <Ionicons name="trash-outline" size={20} color="white" />
              <Text style={styles.actionButtonText}>Hapus</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.actionButton, styles.saveButton]}
            onPress={handleSave}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="white" />
            ) : (
              <>
                <Ionicons name="save-outline" size={20} color="white" />
                <Text style={styles.actionButtonText}>Simpan</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Search Barang Modal */}
      <Modal
        visible={showSearchBarang}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowSearchBarang(false)}
      >
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <TouchableOpacity 
            style={styles.modalBackdrop} 
            activeOpacity={1} 
            onPress={() => setShowSearchBarang(false)}
          />
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Cari Barang</Text>
              <TouchableOpacity onPress={() => setShowSearchBarang(false)}>
                <Ionicons name="close" size={24} color="#111827" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchContainer}>
              <Ionicons name="search" size={20} color="#9CA3AF" style={styles.searchIcon} />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari nama, merk, kategori, atau SKU..."
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoFocus
              />
            </View>

            {searchQuery.length < 2 ? (
              <View style={styles.searchEmpty}>
                <Text style={styles.searchEmptyText}>Ketik minimal 2 karakter untuk mencari</Text>
              </View>
            ) : searchLoading ? (
              <View style={styles.searchLoading}>
                <ActivityIndicator size="large" color="#f59e0b" />
              </View>
            ) : (
              <FlatList
                data={searchResults}
                keyExtractor={(item) => item.id.toString()}
                extraData={pilihan}
                renderItem={({ item: barang }) => {
                  const sudahAda = items.some(it => it.id === barang.id);
                  const dipilih = pilihan.has(barang.id);
                  return (
                  <TouchableOpacity
                    style={[styles.searchResultItem, dipilih && styles.searchResultItemSelected, sudahAda && { opacity: 0.5 }]}
                    onPress={() => handleToggleBarang(barang)}
                    disabled={sudahAda}
                  >
                    <View style={styles.searchResultContent}>
                      <Text style={styles.searchResultName}>{barang.nama}</Text>
                      <Text style={styles.searchResultDetails}>
                        {barang.merk} • {barang.kategori}
                      </Text>
                      <Text style={styles.searchResultSku}>SKU: {barang.sku || '-'}</Text>
                      <Text style={styles.searchResultStock}>
                        Stok Sekarang: {barang.stok !== undefined && barang.stok !== null ? barang.stok : '0'}
                      </Text>
                    </View>
                    {sudahAda ? (
                      <Text style={styles.searchResultAda}>Sudah ada</Text>
                    ) : (
                      <Ionicons name={dipilih ? 'checkbox' : 'square-outline'} size={26} color="#f59e0b" />
                    )}
                  </TouchableOpacity>
                  );
                }}
                ListEmptyComponent={
                  <View style={styles.searchEmpty}>
                    <Text style={styles.searchEmptyText}>Barang tidak ditemukan</Text>
                  </View>
                }
                style={styles.searchResults}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={10}
                maxToRenderPerBatch={5}
                windowSize={3}
                removeClippedSubviews={true}
              />
            )}

            <View style={styles.pilihFooter}>
              <Text style={styles.pilihInfo}>
                {pilihan.size > 0 ? `${pilihan.size} barang dipilih (pilihan tetap tersimpan saat mencari lagi)` : 'Ketuk barang untuk memilih, bisa lebih dari satu'}
              </Text>
              <TouchableOpacity
                style={[styles.pilihButton, pilihan.size === 0 && styles.pilihButtonDisabled]}
                onPress={handleTambahTerpilih}
                disabled={pilihan.size === 0}
              >
                <Text style={styles.pilihButtonText}>
                  {pilihan.size > 0 ? `Tambah ${pilihan.size} barang` : 'Tambah'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Kartu Stok Inline Modal */}
      <KartuStokModal
        visible={showKartuStok}
        itemId={kartuStokItemId}
        itemNama={kartuStokItemNama}
        onClose={() => setShowKartuStok(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 50,
    paddingHorizontal: 20,
    paddingBottom: 15,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
  },
  addButton: {
    padding: 8,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  // List Mode Styles
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyStateText: {
    fontSize: 16,
    color: '#9CA3AF',
    marginTop: 16,
    marginBottom: 24,
  },
  emptyStateButton: {
    backgroundColor: '#f59e0b',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  emptyStateButtonText: {
    color: 'white',
    fontWeight: '600',
  },
  listCard: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  listCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  listCardId: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
  },
  listCardDate: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 4,
  },
  listCardUser: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  listCardCocok: {
    fontSize: 12,
    color: '#2563EB',
    marginTop: 2,
  },
  listFilterBox: {
    backgroundColor: 'white',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  listSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingHorizontal: 10,
    gap: 8,
  },
  listSearchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
  },
  userChipRow: {
    gap: 8,
    paddingTop: 10,
    paddingBottom: 2,
  },
  userChip: {
    maxWidth: 220,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: 'white',
  },
  userChipActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#f59e0b',
  },
  userChipText: {
    fontSize: 13,
    color: '#6B7280',
  },
  userChipTextActive: {
    color: '#92400E',
    fontWeight: '600',
  },
  listHint: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 6,
  },
  // Form Mode Styles
  infoCard: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  infoLabel: {
    fontSize: 14,
    color: '#6B7280',
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  card: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
  },
  addItemButton: {
    padding: 4,
  },
  modeContainer: {
    flexDirection: 'row',
    gap: 12,
  },
  modeButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
  },
  modeButtonActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#f59e0b',
  },
  modeButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  modeButtonTextActive: {
    color: '#f59e0b',
  },
  modeButtonDesc: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 4,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  checkboxLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginLeft: 12,
  },
  checkboxHint: {
    fontSize: 12,
    color: '#6B7280',
    marginLeft: 12,
    marginTop: 2,
  },
  emptyItems: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyItemsText: {
    fontSize: 14,
    color: '#9CA3AF',
    marginTop: 12,
  },
  itemCard: {
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    paddingTop: 16,
    marginTop: 16,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  itemHeaderLeft: {
    flex: 1,
  },
  itemHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  infoBtn: {
    padding: 2,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 4,
  },
  itemDetails: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 2,
  },
  itemSku: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  itemInputs: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  inputGroup: {
    flex: 1,
  },
  inputLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    color: '#111827',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    gap: 8,
  },
  deleteButton: {
    backgroundColor: '#EF4444',
  },
  saveButton: {
    backgroundColor: '#10B981',
  },
  actionButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalContent: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    margin: 16,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 16,
    color: '#111827',
  },
  searchResults: {
    maxHeight: 400,
  },
  searchLoading: {
    padding: 40,
    alignItems: 'center',
  },
  searchEmpty: {
    padding: 40,
    alignItems: 'center',
  },
  searchEmptyText: {
    fontSize: 14,
    color: '#9CA3AF',
  },
  searchResultItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  searchResultItemSelected: {
    backgroundColor: '#FFFBEB',
  },
  searchResultAda: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '600',
  },
  pilihFooter: {
    padding: 16,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    backgroundColor: 'white',
  },
  pilihInfo: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 8,
  },
  pilihButton: {
    backgroundColor: '#f59e0b',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  pilihButtonDisabled: {
    backgroundColor: '#FCD9A0',
  },
  pilihButtonText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 15,
  },
  searchResultContent: {
    flex: 1,
  },
  warnBox: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
  },
  warnTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  warnTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400E',
    flex: 1,
  },
  warnTokoRow: {
    marginBottom: 4,
  },
  warnContoh: {
    fontSize: 11,
    color: '#92400E',
  },
  warnText: {
    fontSize: 13,
    color: '#78350F',
    marginBottom: 4,
  },
  warnHint: {
    fontSize: 12,
    color: '#92400E',
    marginTop: 4,
  },
  cardHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  refreshStokButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#f59e0b',
  },
  refreshStokText: {
    fontSize: 13,
    color: '#f59e0b',
    fontWeight: '600',
  },
  stokWaktu: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: -8,
    marginBottom: 10,
  },
  itemStokMaster: {
    fontSize: 12,
    color: '#2563EB',
    fontWeight: '600',
    marginTop: 2,
  },
  searchResultName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 4,
  },
  searchResultDetails: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 2,
  },
  searchResultSku: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  searchResultStock: {
    fontSize: 12,
    color: '#f59e0b',
    fontWeight: '600',
    marginTop: 4,
  },
});

export default StokOpnameScreen;
