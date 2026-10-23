import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  RefreshControl,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, DrawerActions } from '@react-navigation/native';
import DateTimePicker from '../../../components/AppDateTimePicker';
import moment from 'moment';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

export interface PiutangItem {
  id: number;
  tanggal: string;
  id_customer: number;
  nama_cust: string | null;
  online_id: string | null;
  total: number | string;
  biaya_service: number | string | null;
  diskon?: number | string | null;
  diskon_persen?: number | string | null;
  bayar: number | string;
  tgl_jatuh_tempo: string | null;
}

interface CustomerWithPiutang {
  id_customer: number;
  nama_cust: string | null;
  total_piutang: number | string;
  total_sisa_piutang: number | string;
}

interface HistoryItem {
  tanggal: string;
  kodeBA: string | null;
  keterangan: string | null;
  saldo: number | string;
}

type TipeFilter = 'all' | 'online' | 'offline';
type StatusFilter = 'all' | 'lunas' | 'belum_lunas';
type TabFilter = 'all' | 'jatuh_tempo' | 'belum_jatuh_tempo';
type DatePreset = 'today' | '7days' | '30days' | 'thisMonth' | 'custom';

const toNum = (v: any): number => {
  const n = parseFloat(String(v ?? 0));
  return isNaN(n) ? 0 : n;
};

const formatRupiah = (val: number | string) => {
  const num = toNum(val);
  return (num < 0 ? '-Rp ' : 'Rp ') + Math.abs(Math.round(num)).toLocaleString('id-ID');
};

const getTotalNota = (item: PiutangItem) => toNum(item.total) + toNum(item.biaya_service) - toNum(item.diskon);
const getSisa = (item: PiutangItem) => getTotalNota(item) - toNum(item.bayar);

// Jatuh tempo = tanggalnya sudah lewat (sebelum hari ini) dan belum lunas -
// sama dengan hitungan `countJatuhTempo` di server (tgl_jatuh_tempo < CURDATE()).
const isJatuhTempo = (item: PiutangItem) =>
  !!item.tgl_jatuh_tempo &&
  getSisa(item) > 0 &&
  moment(item.tgl_jatuh_tempo).startOf('day').isBefore(moment().startOf('day'));

export default function PenjualanPiutangScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  // Pengaman respons usang (AGENTS.md #35): tiap jenis permintaan punya guard sendiri
  const listGuard = useRequestGuard();
  const summaryGuard = useRequestGuard();
  const customersGuard = useRequestGuard();
  const historyGuard = useRequestGuard();

  // Filter
  const [tipeFilter, setTipeFilter] = useState<TipeFilter>('offline'); // default sama dengan website
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('belum_lunas');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerWithPiutang | null>(null);
  const [dateStart, setDateStart] = useState<string>(moment().subtract(30, 'days').format('YYYY-MM-DD'));
  const [dateEnd, setDateEnd] = useState<string>(moment().format('YYYY-MM-DD'));
  const [datePreset, setDatePreset] = useState<DatePreset>('30days');
  const [activeTab, setActiveTab] = useState<TabFilter>('all');
  const [showStartDatePicker, setShowStartDatePicker] = useState(false);
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(50);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRows, setTotalRows] = useState(0);

  // Data
  const [piutangList, setPiutangList] = useState<PiutangItem[]>([]);
  const [customerList, setCustomerList] = useState<CustomerWithPiutang[]>([]);
  const [summary, setSummary] = useState({ totalPiutangBelumLunas: 0, countJatuhTempo: 0, totalTerbayar: 0 });
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0); // naik -> paksa muat ulang dengan filter yang sama
  const isRefreshRef = useRef(false);

  // Lunasi terpilih (aktif bila customer dipilih)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);

  // Modal pemilih customer
  const [customerModalVisible, setCustomerModalVisible] = useState(false);
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');

  // Modal detail
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [selectedItem, setSelectedItem] = useState<PiutangItem | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [editingDueDate, setEditingDueDate] = useState<string | null>(null);
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);
  const [updatingDueDate, setUpdatingDueDate] = useState(false);

  const customerId = selectedCustomer ? selectedCustomer.id_customer : undefined;

  // --- Fetchers --------------------------------------------------------------

  const fetchList = useCallback(
    async (isRefresh = false) => {
      const requestId = listGuard.begin();
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await ApiService.getPiutangList({
          tipe: tipeFilter,
          status: statusFilter,
          dateStart,
          dateEnd,
          page: currentPage,
          pageSize,
          sortBy: 'tanggal',
          sortOrder: 'DESC',
          id_customer: customerId,
        });
        if (!listGuard.isCurrent(requestId)) return;
        if (res.status && res.data) {
          setPiutangList(res.data);
          setTotalPages(res.pagination?.totalPages || 1);
          setTotalRows(res.pagination?.totalRows ?? res.data.length);
        } else {
          setPiutangList([]);
          setTotalPages(1);
          setTotalRows(0);
        }
      } catch (error) {
        if (!listGuard.isCurrent(requestId)) return;
        console.error('Error loading piutang data:', error);
        Alert.alert('Error', 'Gagal memuat data piutang');
      } finally {
        if (listGuard.isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tipeFilter, statusFilter, customerId, dateStart, dateEnd, currentPage, pageSize, listGuard]
  );

  const fetchSummary = useCallback(async () => {
    const requestId = summaryGuard.begin();
    try {
      const res = await ApiService.getPiutangSummary({
        tipe: tipeFilter,
        status: statusFilter,
        dateStart,
        dateEnd,
        id_customer: customerId,
      });
      if (!summaryGuard.isCurrent(requestId)) return;
      if (res.status && res.data) {
        setSummary({
          totalPiutangBelumLunas: toNum(res.data.totalPiutangBelumLunas),
          countJatuhTempo: toNum(res.data.countJatuhTempo),
          totalTerbayar: toNum(res.data.totalTerbayar),
        });
      }
    } catch (error) {
      if (!summaryGuard.isCurrent(requestId)) return;
      console.error('Error fetching piutang summary:', error);
    }
  }, [tipeFilter, statusFilter, customerId, dateStart, dateEnd, summaryGuard]);

  const fetchCustomers = useCallback(async () => {
    const requestId = customersGuard.begin();
    try {
      const res = await ApiService.getPiutangCustomers(dateStart, dateEnd);
      if (!customersGuard.isCurrent(requestId)) return;
      if (res.status && res.data) setCustomerList(res.data);
    } catch (error) {
      if (!customersGuard.isCurrent(requestId)) return;
      console.error('Error fetching customers with piutang:', error);
    }
  }, [dateStart, dateEnd, customersGuard]);

  useEffect(() => {
    // Hanya muat ulang yang dipicu tombol/tarik-segarkan yang memakai indikator refresh;
    // perubahan filter tetap memakai spinner daftar.
    const isRefresh = isRefreshRef.current;
    isRefreshRef.current = false;
    fetchList(isRefresh);
  }, [fetchList, refreshTick]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary, refreshTick]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers, refreshTick]);

  // Deep link: { detailId } membuka detail nota bila ada di daftar yang sedang tampil
  useEffect(() => {
    const detailId = route.params?.detailId;
    if (detailId && piutangList.length > 0) {
      const item = piutangList.find((i) => i.id === Number(detailId));
      if (item) openDetailModal(item);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.detailId, piutangList]);

  // --- Filter handlers (selalu reset halaman & pilihan) -----------------------

  const resetPaging = () => {
    setCurrentPage(1);
    setSelectedIds(new Set());
  };

  const handleTipeChange = (tipe: TipeFilter) => {
    setTipeFilter(tipe);
    resetPaging();
  };

  const handleStatusChange = (status: StatusFilter) => {
    setStatusFilter(status);
    resetPaging();
  };

  const handleCustomerSelect = (customer: CustomerWithPiutang | null) => {
    listGuard.invalidate(); // jangan biarkan daftar customer sebelumnya muncul
    setPiutangList([]);
    setLoading(true);
    setSelectedCustomer(customer);
    setCustomerModalVisible(false);
    resetPaging();
  };

  const applyDatePreset = (preset: Exclude<DatePreset, 'custom'>) => {
    setDatePreset(preset);
    let start = moment();
    if (preset === '7days') start = moment().subtract(7, 'days');
    else if (preset === '30days') start = moment().subtract(30, 'days');
    else if (preset === 'thisMonth') start = moment().startOf('month');
    setDateStart(start.format('YYYY-MM-DD'));
    setDateEnd(moment().format('YYYY-MM-DD'));
    resetPaging();
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    setSelectedIds(new Set()); // pilihan hanya berlaku untuk halaman yang tampil
  };

  const handleRefresh = () => {
    isRefreshRef.current = true;
    setRefreshTick((t) => t + 1);
  };

  // Daftar yang tampil setelah tab jatuh tempo (sisi klien, seperti website)
  const visibleList = useMemo(() => {
    if (activeTab === 'jatuh_tempo') return piutangList.filter(isJatuhTempo);
    if (activeTab === 'belum_jatuh_tempo') return piutangList.filter((i) => !isJatuhTempo(i));
    return piutangList;
  }, [piutangList, activeTab]);

  // --- Pilihan massal --------------------------------------------------------

  const toggleSelectId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectableIds = visibleList.filter((i) => getSisa(i) > 0).map((i) => i.id);
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(selectableIds));
  };

  const totalSisaTerpilih = piutangList.reduce(
    (acc, item) => (selectedIds.has(item.id) ? acc + Math.max(getSisa(item), 0) : acc),
    0
  );

  const handleLunasiTerpilih = async () => {
    if (selectedIds.size === 0) {
      Alert.alert('Peringatan', 'Pilih minimal satu nota untuk dilunasi.');
      return;
    }
    const ids = Array.from(selectedIds);
    try {
      setBulkLoading(true);
      const res = await ApiService.lunasiPiutangTerpilih(ids);
      if (res.status) {
        navigation.navigate('PenjualanPelunasan', { ids: ids.join(',') });
      } else {
        Alert.alert('Gagal', res.reason || 'Gagal memproses pelunasan terpilih');
      }
    } catch (error) {
      console.error('Error settling selected piutang:', error);
      Alert.alert('Error', 'Terjadi kesalahan saat memproses pelunasan massal.');
    } finally {
      setBulkLoading(false);
    }
  };

  // --- Detail ----------------------------------------------------------------

  const openDetailModal = async (item: PiutangItem) => {
    const requestId = historyGuard.begin();
    setSelectedItem(item);
    setEditingDueDate(item.tgl_jatuh_tempo ? moment(item.tgl_jatuh_tempo).format('YYYY-MM-DD') : null);
    setHistory([]); // jangan tampilkan riwayat nota sebelumnya
    setDetailModalVisible(true);
    setLoadingHistory(true);
    try {
      const res = await ApiService.getDetailPelunasanPiutang(item.id);
      if (!historyGuard.isCurrent(requestId)) return;
      setHistory(res.status && res.data ? res.data : []);
    } catch (error) {
      if (!historyGuard.isCurrent(requestId)) return;
      console.error('Error loading payment history:', error);
      setHistory([]);
    } finally {
      if (historyGuard.isCurrent(requestId)) setLoadingHistory(false);
    }
  };

  const closeDetailModal = () => {
    historyGuard.invalidate();
    setDetailModalVisible(false);
  };

  const handleSaveDueDate = async () => {
    if (!selectedItem || !editingDueDate) return;
    const itemId = selectedItem.id;
    try {
      setUpdatingDueDate(true);
      const res = await ApiService.updateJatuhTempoPenjualan(itemId, editingDueDate);
      if (res.status) {
        Alert.alert('Sukses', 'Tanggal jatuh tempo berhasil diperbarui.');
        setSelectedItem((cur) => (cur && cur.id === itemId ? { ...cur, tgl_jatuh_tempo: editingDueDate } : cur));
        setPiutangList((list) => list.map((i) => (i.id === itemId ? { ...i, tgl_jatuh_tempo: editingDueDate } : i)));
        fetchSummary(); // jumlah "jatuh tempo" bisa berubah
      } else {
        Alert.alert('Gagal', res.reason || 'Gagal memperbarui tanggal jatuh tempo');
      }
    } catch (error) {
      console.error('Error updating due date:', error);
      Alert.alert('Error', 'Terjadi kesalahan saat memperbarui tanggal jatuh tempo.');
    } finally {
      setUpdatingDueDate(false);
    }
  };

  // --- Presentasi ------------------------------------------------------------

  const getStatusBadge = (item: PiutangItem) => {
    if (getSisa(item) <= 0) return { status: 'LUNAS', color: '#10B981', bg: '#D1FAE5', border: '#6EE7B7' };
    if (isJatuhTempo(item)) return { status: 'JATUH TEMPO', color: '#EF4444', bg: '#FEE2E2', border: '#FCA5A5' };
    return { status: 'BELUM LUNAS', color: '#F59E0B', bg: '#FEF3C7', border: '#FDE68A' };
  };

  // Umur piutang dihitung dari tanggal penjualan (sama dengan website)
  const getUmur = (item: PiutangItem) => {
    if (getSisa(item) <= 0) return { text: '-', color: '#6B7280' };
    const hari = moment().startOf('day').diff(moment(item.tanggal).startOf('day'), 'days');
    const color = hari < 30 ? '#059669' : hari <= 60 ? '#D97706' : '#DC2626';
    return { text: `${hari} hari`, color };
  };

  const filteredCustomers = customerList.filter((c) =>
    (c.nama_cust || '').toLowerCase().includes(customerSearchQuery.toLowerCase())
  );

  const goToRincianPenjualan = (id: number) => {
    closeDetailModal();
    // PenjualanRincian hidup di dalam stack "PenjualanSearch", jadi harus lewat nested navigate
    navigation.navigate('PenjualanSearch', { screen: 'PenjualanRincian', params: { id } });
  };

  const goToBayar = (id: number) => {
    closeDetailModal();
    navigation.navigate('PenjualanPelunasan', { ids: String(id) });
  };

  const tabs: Array<{ key: TabFilter; label: string }> = [
    { key: 'all', label: 'Semua' },
    { key: 'jatuh_tempo', label: 'Jatuh Tempo' },
    { key: 'belum_jatuh_tempo', label: 'Belum Jatuh Tempo' },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.drawerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={24} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Piutang (Accounts Receivable)</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={handleRefresh}>
          <Ionicons name="refresh" size={22} color="#FFF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        {/* Ringkasan (seluruh data sesuai filter, bukan hanya halaman ini) */}
        <View style={styles.summaryContainer}>
          <View style={[styles.summaryCard, styles.summaryCardRed]}>
            <View style={styles.summaryCardHeader}>
              <Ionicons name="alert-circle-outline" size={20} color="#DC2626" />
              <Text style={styles.summaryCardTitle}>Piutang Belum Lunas</Text>
            </View>
            <Text style={styles.summaryCardValueRed}>{formatRupiah(summary.totalPiutangBelumLunas)}</Text>
          </View>
          <View style={[styles.summaryCard, styles.summaryCardGreen]}>
            <View style={styles.summaryCardHeader}>
              <Ionicons name="checkmark-circle-outline" size={20} color="#059669" />
              <Text style={styles.summaryCardTitle}>Total Terbayar</Text>
            </View>
            <Text style={styles.summaryCardValueGreen}>{formatRupiah(summary.totalTerbayar)}</Text>
          </View>
        </View>
        <View style={[styles.summaryCard, styles.summaryCardAmber, { marginBottom: 16, marginHorizontal: 4 }]}>
          <View style={styles.summaryCardHeader}>
            <Ionicons name="time-outline" size={20} color="#D97706" />
            <Text style={styles.summaryCardTitle}>Jatuh Tempo</Text>
          </View>
          <Text style={styles.summaryCardValueAmber}>{summary.countJatuhTempo} Transaksi</Text>
        </View>

        {/* Filter */}
        <View style={styles.filterSection}>
          <Text style={styles.filterLabel}>Tipe Penjualan</Text>
          <View style={styles.chipContainer}>
            {(
              [
                ['offline', 'Offline'],
                ['online', 'Online'],
                ['all', 'Semua'],
              ] as Array<[TipeFilter, string]>
            ).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={[styles.chip, tipeFilter === key && styles.chipActive]}
                onPress={() => handleTipeChange(key)}
              >
                <Text style={[styles.chipText, tipeFilter === key && styles.chipTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.filterLabel}>Status Pembayaran</Text>
          <View style={styles.chipContainer}>
            {(
              [
                ['belum_lunas', 'Belum Lunas'],
                ['lunas', 'Lunas'],
                ['all', 'Semua'],
              ] as Array<[StatusFilter, string]>
            ).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={[styles.chip, statusFilter === key && styles.chipActive]}
                onPress={() => handleStatusChange(key)}
              >
                <Text style={[styles.chipText, statusFilter === key && styles.chipTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.filterLabel}>Filter Customer (yang punya piutang)</Text>
          <TouchableOpacity style={styles.customerSelector} onPress={() => setCustomerModalVisible(true)}>
            <Ionicons name="person-outline" size={20} color="#4B5563" />
            <Text style={styles.customerSelectorText}>
              {selectedCustomer ? selectedCustomer.nama_cust || '(Tanpa nama)' : 'Semua Customer'}
            </Text>
            {selectedCustomer ? (
              <TouchableOpacity onPress={() => handleCustomerSelect(null)} style={{ padding: 4 }}>
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            ) : (
              <Ionicons name="chevron-down" size={18} color="#9CA3AF" />
            )}
          </TouchableOpacity>

          <Text style={styles.filterLabel}>Rentang Tanggal Penjualan</Text>
          <View style={styles.presetContainer}>
            {(
              [
                ['today', 'Hari Ini'],
                ['7days', '7 Hari'],
                ['30days', '30 Hari'],
                ['thisMonth', 'Bulan Ini'],
              ] as Array<[Exclude<DatePreset, 'custom'>, string]>
            ).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                style={[styles.presetButton, datePreset === key && styles.presetButtonActive]}
                onPress={() => applyDatePreset(key)}
              >
                <Text style={[styles.presetText, datePreset === key && styles.presetTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.dateInputsRow}>
            <TouchableOpacity style={styles.dateInputBox} onPress={() => setShowStartDatePicker(true)}>
              <Ionicons name="calendar-outline" size={16} color="#6B7280" />
              <Text style={styles.dateInputText}>{dateStart}</Text>
            </TouchableOpacity>
            <Text style={{ marginHorizontal: 8, color: '#6B7280' }}>s/d</Text>
            <TouchableOpacity style={styles.dateInputBox} onPress={() => setShowEndDatePicker(true)}>
              <Ionicons name="calendar-outline" size={16} color="#6B7280" />
              <Text style={styles.dateInputText}>{dateEnd}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {showStartDatePicker && (
          <DateTimePicker
            value={moment(dateStart, 'YYYY-MM-DD').toDate()}
            mode="date"
            display="default"
            onChange={(_event, date) => {
              setShowStartDatePicker(false);
              if (date) {
                setDateStart(moment(date).format('YYYY-MM-DD'));
                setDatePreset('custom');
                resetPaging();
              }
            }}
          />
        )}
        {showEndDatePicker && (
          <DateTimePicker
            value={moment(dateEnd, 'YYYY-MM-DD').toDate()}
            mode="date"
            display="default"
            onChange={(_event, date) => {
              setShowEndDatePicker(false);
              if (date) {
                setDateEnd(moment(date).format('YYYY-MM-DD'));
                setDatePreset('custom');
                resetPaging();
              }
            }}
          />
        )}

        {/* Tab jatuh tempo */}
        <View style={styles.tabRow}>
          {tabs.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabButton, activeTab === tab.key && styles.tabButtonActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>{tab.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.listHeaderRow}>
          <Text style={styles.listCountText}>
            Menampilkan {visibleList.length} dari {totalRows} nota
          </Text>
          {selectedCustomer && selectableIds.length > 0 && (
            <TouchableOpacity style={styles.selectAllButton} onPress={toggleSelectAll}>
              <Ionicons name={allSelected ? 'checkbox' : 'square-outline'} size={18} color="#059669" />
              <Text style={styles.selectAllText}>Pilih Semua</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Daftar */}
        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color="#F59E0B" />
            <Text style={styles.loadingText}>Memuat data piutang...</Text>
          </View>
        ) : visibleList.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={48} color="#9CA3AF" />
            <Text style={styles.emptyText}>Tidak ada data piutang ditemukan</Text>
          </View>
        ) : (
          visibleList.map((item) => {
            const badge = getStatusBadge(item);
            const sisa = getSisa(item);
            const umur = getUmur(item);
            const selectable = !!selectedCustomer && sisa > 0;
            const isSelected = selectedIds.has(item.id);

            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.card, isSelected && styles.cardSelected]}
                onPress={() => (selectable ? toggleSelectId(item.id) : openDetailModal(item))}
                activeOpacity={0.8}
              >
                <View style={styles.cardHeader}>
                  <View style={styles.cardHeaderLeft}>
                    {selectable && (
                      <TouchableOpacity style={{ marginRight: 8 }} onPress={() => toggleSelectId(item.id)}>
                        <Ionicons
                          name={isSelected ? 'checkbox' : 'square-outline'}
                          size={22}
                          color={isSelected ? '#059669' : '#9CA3AF'}
                        />
                      </TouchableOpacity>
                    )}
                    <Text style={styles.cardNotaId}>#{item.id}</Text>
                  </View>
                  <View style={styles.badgesRow}>
                    <View style={styles.typeBadge}>
                      <Text style={styles.typeBadgeText}>{item.online_id !== null ? '🌐 Online' : '🏪 Offline'}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: badge.bg, borderColor: badge.border }]}>
                      <Text style={[styles.statusBadgeText, { color: badge.color }]}>{badge.status}</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.cardBody}>
                  <Text style={styles.customerName}>{item.nama_cust || '(Tanpa nama)'}</Text>
                  <Text style={styles.cardDate}>Tanggal: {moment(item.tanggal).format('DD/MM/YYYY HH:mm')}</Text>

                  <View style={styles.divider} />

                  <View style={styles.amountGrid}>
                    <View style={styles.amountCol}>
                      <Text style={styles.amountLabel}>Total Nota</Text>
                      <Text style={styles.amountValue}>{formatRupiah(getTotalNota(item))}</Text>
                    </View>
                    <View style={styles.amountCol}>
                      <Text style={styles.amountLabel}>Terbayar</Text>
                      <Text style={styles.amountValueGreen}>{formatRupiah(item.bayar)}</Text>
                    </View>
                    <View style={styles.amountCol}>
                      <Text style={styles.amountLabel}>Sisa Piutang</Text>
                      <Text style={[styles.amountValueRed, sisa <= 0 && { color: '#10B981' }]}>
                        {formatRupiah(Math.max(sisa, 0))}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.dueRow}>
                    <Text style={styles.dueLabel}>Jatuh Tempo: </Text>
                    <Text style={styles.dueValue}>
                      {item.tgl_jatuh_tempo ? moment(item.tgl_jatuh_tempo).format('DD/MM/YYYY') : '-'}
                    </Text>
                    <Text style={{ marginHorizontal: 4, color: '#9CA3AF' }}>|</Text>
                    <Text style={styles.dueLabel}>Umur: </Text>
                    <Text style={[styles.dueText, { color: umur.color, fontWeight: 'bold' }]}>{umur.text}</Text>
                  </View>
                </View>

                <View style={styles.cardFooter}>
                  <TouchableOpacity style={styles.detailButton} onPress={() => openDetailModal(item)}>
                    <Ionicons name="information-circle-outline" size={16} color="#0284C7" />
                    <Text style={styles.detailButtonText}>Detail & Riwayat</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          })
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <View style={styles.paginationContainer}>
            <TouchableOpacity
              style={[styles.pageButton, currentPage <= 1 && styles.pageButtonDisabled]}
              disabled={currentPage <= 1}
              onPress={() => handlePageChange(Math.max(1, currentPage - 1))}
            >
              <Ionicons name="chevron-back" size={18} color={currentPage <= 1 ? '#9CA3AF' : '#1F2937'} />
              <Text style={[styles.pageButtonText, currentPage <= 1 && { color: '#9CA3AF' }]}>Sebelumnya</Text>
            </TouchableOpacity>
            <Text style={styles.pageInfoText}>
              Hal {currentPage} / {totalPages}
            </Text>
            <TouchableOpacity
              style={[styles.pageButton, currentPage >= totalPages && styles.pageButtonDisabled]}
              disabled={currentPage >= totalPages}
              onPress={() => handlePageChange(Math.min(totalPages, currentPage + 1))}
            >
              <Text style={[styles.pageButtonText, currentPage >= totalPages && { color: '#9CA3AF' }]}>Selanjutnya</Text>
              <Ionicons name="chevron-forward" size={18} color={currentPage >= totalPages ? '#9CA3AF' : '#1F2937'} />
            </TouchableOpacity>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Bar aksi Lunasi Terpilih */}
      {selectedCustomer && selectedIds.size > 0 && (
        <View style={styles.floatingBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.floatingBarTitle}>{selectedIds.size} Nota Dipilih</Text>
            <Text style={styles.floatingBarSub}>Total Sisa: {formatRupiah(totalSisaTerpilih)}</Text>
          </View>
          <TouchableOpacity
            style={[styles.bulkPayButton, bulkLoading && { opacity: 0.6 }]}
            onPress={handleLunasiTerpilih}
            disabled={bulkLoading}
          >
            {bulkLoading ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <>
                <Ionicons name="cash" size={20} color="#FFF" />
                <Text style={styles.bulkPayButtonText}>Lunasi Terpilih</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* Modal pilih customer */}
      <Modal
        visible={customerModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setCustomerModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalHeaderTitle}>Pilih Customer</Text>
              <TouchableOpacity onPress={() => setCustomerModalVisible(false)}>
                <Ionicons name="close" size={24} color="#4B5563" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color="#9CA3AF" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari nama customer..."
                placeholderTextColor="#9CA3AF"
                value={customerSearchQuery}
                onChangeText={setCustomerSearchQuery}
              />
            </View>

            <TouchableOpacity style={styles.customerItemOption} onPress={() => handleCustomerSelect(null)}>
              <View>
                <Text style={styles.customerItemName}>Semua Customer</Text>
                <Text style={styles.customerItemSub}>Menampilkan semua transaksi</Text>
              </View>
              {!selectedCustomer && <Ionicons name="checkmark" size={20} color="#059669" />}
            </TouchableOpacity>

            <ScrollView style={{ maxHeight: 400 }}>
              {filteredCustomers.map((c) => {
                const isSelected = selectedCustomer?.id_customer === c.id_customer;
                return (
                  <TouchableOpacity
                    key={c.id_customer}
                    style={[styles.customerItemOption, isSelected && styles.customerItemOptionSelected]}
                    onPress={() => handleCustomerSelect(c)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.customerItemName}>{c.nama_cust || '(Tanpa nama)'}</Text>
                      <Text style={styles.customerItemSub}>
                        {toNum(c.total_piutang)} nota · Sisa {formatRupiah(c.total_sisa_piutang)}
                      </Text>
                    </View>
                    {isSelected && <Ionicons name="checkmark" size={20} color="#059669" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal detail & riwayat */}
      <Modal visible={detailModalVisible} animationType="slide" transparent={true} onRequestClose={closeDetailModal}>
        {selectedItem && (
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContainer, { maxHeight: '90%' }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalHeaderTitle}>Detail Nota #{selectedItem.id}</Text>
                <TouchableOpacity onPress={closeDetailModal}>
                  <Ionicons name="close" size={24} color="#4B5563" />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ padding: 16 }}>
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Rincian Transaksi</Text>
                  <View style={styles.detailGrid}>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Customer:</Text>
                      <Text style={styles.detailValueBold}>{selectedItem.nama_cust || '(Tanpa nama)'}</Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Tanggal Transaksi:</Text>
                      <Text style={styles.detailValue}>{moment(selectedItem.tanggal).format('DD/MM/YYYY HH:mm')}</Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Tipe Transaksi:</Text>
                      <Text style={styles.detailValue}>
                        {selectedItem.online_id !== null ? '🌐 Online' : '🏪 Offline'}
                      </Text>
                    </View>
                    {toNum(selectedItem.diskon) > 0 && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>
                          Diskon{toNum(selectedItem.diskon_persen) > 0 ? ` (${toNum(selectedItem.diskon_persen)}%)` : ''}:
                        </Text>
                        <Text style={[styles.detailValueBold, { color: '#DC2626' }]}>
                          -{formatRupiah(selectedItem.diskon || 0)}
                        </Text>
                      </View>
                    )}
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Total Nota:</Text>
                      <Text style={styles.detailValueBold}>{formatRupiah(getTotalNota(selectedItem))}</Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Total Terbayar:</Text>
                      <Text style={[styles.detailValueBold, { color: '#059669' }]}>
                        {formatRupiah(selectedItem.bayar)}
                      </Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Sisa Piutang:</Text>
                      <Text style={[styles.detailValueBold, { color: '#DC2626' }]}>
                        {formatRupiah(Math.max(getSisa(selectedItem), 0))}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.dueDateEditBox}>
                    <Text style={styles.detailLabel}>Tanggal Jatuh Tempo:</Text>
                    <View style={styles.dueDateActionRow}>
                      <TouchableOpacity style={styles.dueDateInput} onPress={() => setShowDueDatePicker(true)}>
                        <Ionicons name="calendar-outline" size={18} color="#4B5563" />
                        <Text style={styles.dueDateInputText}>
                          {editingDueDate ? moment(editingDueDate).format('DD/MM/YYYY') : 'Belum diatur'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.saveDueDateBtn, (!editingDueDate || updatingDueDate) && { opacity: 0.6 }]}
                        onPress={handleSaveDueDate}
                        disabled={!editingDueDate || updatingDueDate}
                      >
                        {updatingDueDate ? (
                          <ActivityIndicator size="small" color="#FFF" />
                        ) : (
                          <Text style={styles.saveDueDateBtnText}>Simpan</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  {showDueDatePicker && (
                    <DateTimePicker
                      value={editingDueDate ? moment(editingDueDate, 'YYYY-MM-DD').toDate() : new Date()}
                      mode="date"
                      display="default"
                      onChange={(_event, date) => {
                        setShowDueDatePicker(false);
                        if (date) setEditingDueDate(moment(date).format('YYYY-MM-DD'));
                      }}
                    />
                  )}
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Riwayat Pembayaran / Pelunasan</Text>
                  {loadingHistory ? (
                    <ActivityIndicator size="small" color="#F59E0B" style={{ marginVertical: 12 }} />
                  ) : history.length === 0 ? (
                    <Text style={styles.noHistoryText}>Belum ada riwayat pembayaran</Text>
                  ) : (
                    <View style={styles.historyTable}>
                      <View style={styles.historyTableHeader}>
                        <Text style={[styles.historyCellHeader, { flex: 1.2 }]}>Tanggal</Text>
                        <Text style={[styles.historyCellHeader, { flex: 1 }]}>Kas/Bank</Text>
                        <Text style={[styles.historyCellHeader, { flex: 1.5 }]}>Keterangan</Text>
                        <Text style={[styles.historyCellHeader, { flex: 1.2, textAlign: 'right' }]}>Nominal</Text>
                      </View>
                      {history.map((h, idx) => (
                        <View key={idx} style={styles.historyTableRow}>
                          <Text style={[styles.historyCell, { flex: 1.2 }]}>
                            {h.tanggal ? moment(h.tanggal).format('DD/MM/YY') : '-'}
                          </Text>
                          <Text style={[styles.historyCell, { flex: 1 }]}>{h.kodeBA || '-'}</Text>
                          <Text style={[styles.historyCell, { flex: 1.5 }]}>{h.keterangan || '-'}</Text>
                          <Text
                            style={[
                              styles.historyCell,
                              { flex: 1.2, textAlign: 'right', color: '#059669', fontWeight: '600' },
                            ]}
                          >
                            {formatRupiah(h.saldo)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </ScrollView>

              <View style={styles.modalFooterActions}>
                <TouchableOpacity style={styles.btnSecondary} onPress={() => goToRincianPenjualan(selectedItem.id)}>
                  <Ionicons name="document-text-outline" size={18} color="#0284C7" />
                  <Text style={styles.btnSecondaryText}>Rincian Penjualan</Text>
                </TouchableOpacity>
                {getSisa(selectedItem) > 0 && (
                  <TouchableOpacity style={styles.btnPrimary} onPress={() => goToBayar(selectedItem.id)}>
                    <Ionicons name="cash-outline" size={18} color="#FFF" />
                    <Text style={styles.btnPrimaryText}>Bayar / Lunasi</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        )}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F9FAFB' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F59E0B',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  drawerButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#FFF' },
  refreshButton: { padding: 4 },
  container: { flex: 1, padding: 16 },
  summaryContainer: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  summaryCard: {
    flex: 1,
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 14,
    borderLeftWidth: 4,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
    marginHorizontal: 4,
  },
  summaryCardRed: { borderLeftColor: '#DC2626' },
  summaryCardGreen: { borderLeftColor: '#059669' },
  summaryCardAmber: { borderLeftColor: '#F59E0B' },
  summaryCardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  summaryCardTitle: { fontSize: 12, color: '#6B7280', fontWeight: '600', marginLeft: 6 },
  summaryCardValueRed: { fontSize: 16, fontWeight: 'bold', color: '#DC2626' },
  summaryCardValueGreen: { fontSize: 16, fontWeight: 'bold', color: '#059669' },
  summaryCardValueAmber: { fontSize: 16, fontWeight: 'bold', color: '#D97706' },
  filterSection: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  filterLabel: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6, marginTop: 4 },
  chipContainer: { flexDirection: 'row', marginBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, backgroundColor: '#F3F4F6', marginRight: 8 },
  chipActive: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B' },
  chipText: { fontSize: 12, color: '#4B5563', fontWeight: '500' },
  chipTextActive: { color: '#D97706', fontWeight: '700' },
  customerSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  customerSelectorText: { flex: 1, fontSize: 14, color: '#1F2937', marginLeft: 8, fontWeight: '500' },
  presetContainer: { flexDirection: 'row', marginBottom: 8 },
  presetButton: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
    marginRight: 6,
  },
  presetButtonActive: { backgroundColor: '#F59E0B' },
  presetText: { fontSize: 11, color: '#4B5563', fontWeight: '600' },
  presetTextActive: { color: '#FFF' },
  dateInputsRow: { flexDirection: 'row', alignItems: 'center' },
  dateInputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  dateInputText: { fontSize: 12, color: '#374151', marginLeft: 6 },
  tabRow: { flexDirection: 'row', marginBottom: 12, backgroundColor: '#E5E7EB', borderRadius: 8, padding: 3 },
  tabButton: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: 6 },
  tabButtonActive: { backgroundColor: '#FFF' },
  tabText: { fontSize: 11, color: '#6B7280', fontWeight: '600' },
  tabTextActive: { color: '#D97706', fontWeight: '700' },
  listHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  listCountText: { fontSize: 12, color: '#6B7280', fontWeight: '500' },
  selectAllButton: { flexDirection: 'row', alignItems: 'center' },
  selectAllText: { fontSize: 12, color: '#059669', fontWeight: '600', marginLeft: 4 },
  loadingBox: { padding: 30, alignItems: 'center' },
  loadingText: { marginTop: 10, color: '#6B7280', fontSize: 14 },
  emptyBox: { padding: 40, alignItems: 'center' },
  emptyText: { marginTop: 10, color: '#9CA3AF', fontSize: 14 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  cardSelected: { borderColor: '#059669', backgroundColor: '#F0FDF4' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardHeaderLeft: { flexDirection: 'row', alignItems: 'center' },
  cardNotaId: { fontSize: 14, fontWeight: 'bold', color: '#1F2937' },
  badgesRow: { flexDirection: 'row', alignItems: 'center' },
  typeBadge: { backgroundColor: '#F3F4F6', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, marginRight: 6 },
  typeBadgeText: { fontSize: 10, color: '#4B5563', fontWeight: '600' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  statusBadgeText: { fontSize: 10, fontWeight: 'bold' },
  cardBody: { marginBottom: 10 },
  customerName: { fontSize: 15, fontWeight: 'bold', color: '#111827' },
  cardDate: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginVertical: 10 },
  amountGrid: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  amountCol: { flex: 1 },
  amountLabel: { fontSize: 11, color: '#6B7280' },
  amountValue: { fontSize: 13, fontWeight: '600', color: '#1F2937' },
  amountValueGreen: { fontSize: 13, fontWeight: '600', color: '#059669' },
  amountValueRed: { fontSize: 13, fontWeight: 'bold', color: '#DC2626' },
  dueRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, flexWrap: 'wrap' },
  dueLabel: { fontSize: 11, color: '#6B7280' },
  dueValue: { fontSize: 11, fontWeight: '600', color: '#374151' },
  dueText: { fontSize: 11, color: '#4B5563', fontWeight: '500' },
  cardFooter: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 8, alignItems: 'flex-end' },
  detailButton: { flexDirection: 'row', alignItems: 'center' },
  detailButtonText: { fontSize: 12, color: '#0284C7', fontWeight: '600', marginLeft: 4 },
  paginationContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 16,
    paddingHorizontal: 8,
  },
  pageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#FFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  pageButtonDisabled: { backgroundColor: '#F3F4F6', borderColor: '#F3F4F6' },
  pageButtonText: { fontSize: 12, fontWeight: '600', color: '#1F2937', marginHorizontal: 4 },
  pageInfoText: { fontSize: 12, color: '#6B7280', fontWeight: '500' },
  floatingBar: {
    position: 'absolute',
    bottom: 20,
    left: 16,
    right: 16,
    backgroundColor: '#1F2937',
    borderRadius: 12,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  floatingBarTitle: { fontSize: 14, fontWeight: 'bold', color: '#FFF' },
  floatingBarSub: { fontSize: 12, color: '#D1D5DB' },
  bulkPayButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  bulkPayButtonText: { color: '#FFF', fontSize: 13, fontWeight: 'bold', marginLeft: 6 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContainer: {
    width: '100%',
    backgroundColor: '#FFF',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  modalHeaderTitle: { fontSize: 16, fontWeight: 'bold', color: '#1F2937' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingHorizontal: 12,
    margin: 16,
  },
  searchInput: { flex: 1, paddingVertical: 8, marginLeft: 8, fontSize: 13, color: '#1F2937' },
  customerItemOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  customerItemOptionSelected: { backgroundColor: '#ECFDF5' },
  customerItemName: { fontSize: 14, fontWeight: '600', color: '#1F2937' },
  customerItemSub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  detailSection: { marginBottom: 20 },
  detailSectionTitle: { fontSize: 14, fontWeight: 'bold', color: '#1F2937', marginBottom: 10 },
  detailGrid: { backgroundColor: '#F9FAFB', borderRadius: 8, padding: 12 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  detailLabel: { fontSize: 13, color: '#6B7280' },
  detailValue: { fontSize: 13, color: '#1F2937' },
  detailValueBold: { fontSize: 13, fontWeight: 'bold', color: '#1F2937' },
  dueDateEditBox: {
    marginTop: 12,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    padding: 12,
  },
  dueDateActionRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  dueDateInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginRight: 10,
  },
  dueDateInputText: { fontSize: 13, color: '#1F2937', marginLeft: 6 },
  saveDueDateBtn: { backgroundColor: '#059669', borderRadius: 6, paddingHorizontal: 14, paddingVertical: 9 },
  saveDueDateBtnText: { color: '#FFF', fontSize: 12, fontWeight: 'bold' },
  noHistoryText: { fontSize: 12, color: '#9CA3AF', fontStyle: 'italic', paddingVertical: 8 },
  historyTable: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, overflow: 'hidden' },
  historyTableHeader: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  historyCellHeader: { fontSize: 11, fontWeight: 'bold', color: '#374151' },
  historyTableRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  historyCell: { fontSize: 11, color: '#4B5563' },
  modalFooterActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    backgroundColor: '#FFF',
  },
  btnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginRight: 10,
  },
  btnSecondaryText: { color: '#0284C7', fontSize: 13, fontWeight: '600', marginLeft: 4 },
  btnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  btnPrimaryText: { color: '#FFF', fontSize: 13, fontWeight: 'bold', marginLeft: 6 },
});
