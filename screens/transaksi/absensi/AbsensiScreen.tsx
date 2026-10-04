import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import DateTimePicker, { type DateTimePickerEvent } from '../../../components/AppDateTimePicker';
import moment from 'moment';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import AbsenSelfieTab from './AbsenSelfieTab';
import AbsensiReviewTab from './AbsensiReviewTab';
import AbsensiLokasiTab from './AbsensiLokasiTab';
import AbsensiWajahTab from './AbsensiWajahTab';
import { ENDPOINT, SelfieStatus } from './absensiSelfieApi';

interface AttendanceRecord {
  tanggal: string;
  jam_masuk: string | null;
  jam_keluar: string | null;
  total_jam_kerja: number | null;
  device_serial_number: string | null;
  keterangan: string | null;
}

interface EmployeeAttendance {
  karyawan_id: number;
  nama: string;
  id_absensi: number | null;
  attendance: AttendanceRecord[];
}

type TabKey = 'rekap' | 'absen' | 'review' | 'lokasi' | 'wajah';
const TABS: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'rekap', label: 'Rekap', icon: 'list' },
  { key: 'absen', label: 'Absen', icon: 'camera' },
  { key: 'review', label: 'Review', icon: 'shield-checkmark' },
  { key: 'lokasi', label: 'Lokasi', icon: 'location' },
  { key: 'wajah', label: 'Wajah', icon: 'happy' },
];

/**
 * Absensi Karyawan — absen selfie + lokasi (menggantikan mesin fingerprint).
 * Data lama dari fingerprint tetap tampil di Rekap karena memakai tabel absensi yang sama.
 */
export default function AbsensiScreen(): React.JSX.Element {
  const navigation = useNavigation();
  const { begin, isCurrent } = useRequestGuard();

  const [tab, setTab] = useState<TabKey>('rekap');
  const [status, setStatus] = useState<SelfieStatus | null>(null);
  const [pendingReview, setPendingReview] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  // Date range state (default to start of current month until today)
  const [startDate, setStartDate] = useState<Date>(moment().startOf('month').toDate());
  const [endDate, setEndDate] = useState<Date>(moment().toDate());

  // DateTimePicker modal state
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  // Data state
  const [employees, setEmployees] = useState<EmployeeAttendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Expanded employee cards
  const [expandedEmployees, setExpandedEmployees] = useState<{ [id: number]: boolean }>({});

  const toggleExpand = (id: number) => {
    setExpandedEmployees((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const loadStatus = useCallback(async () => {
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/status`);
      if (res?.status) setStatus(res);
    } catch (e) {
      console.error('Error loading selfie status:', e);
    }
  }, []);

  const loadPending = useCallback(async () => {
    try {
      const res = await ApiService.authenticatedRequest(`${ENDPOINT}/log?status=review&limit=100`);
      if (res?.status) setPendingReview((res.data || []).length);
    } catch (e) {
      /* hanya badge */
    }
  }, []);

  const loadAttendance = useCallback(
    async (silent: boolean = false) => {
      const requestId = begin(); // hanya permintaan terbaru yang boleh menulis state
      if (!silent) {
        setLoading(true);
        setEmployees([]);
      }
      try {
        const startStr = moment(startDate).format('YYYY-MM-DD');
        const endStr = moment(endDate).format('YYYY-MM-DD');
        const res = await ApiService.authenticatedRequest(
          `/api/attendance/records?start_date=${startStr}&end_date=${endStr}`
        );
        if (!isCurrent(requestId)) return;

        if (res?.status) {
          setEmployees(res.employees || []);
        }
      } catch (e) {
        console.error('Error loading attendance records:', e);
      } finally {
        if (isCurrent(requestId)) {
          if (!silent) setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [startDate, endDate, begin, isCurrent]
  );

  useEffect(() => {
    loadStatus();
    loadPending();
    loadAttendance();

    // Auto-refresh attendance every 15s (like web)
    const attTimer = setInterval(() => {
      loadAttendance(true);
      loadPending();
    }, 15000);

    return () => clearInterval(attTimer);
  }, [loadAttendance, loadStatus, loadPending]);

  const refreshAll = () => {
    setReloadKey((k) => k + 1);
    loadStatus();
    loadPending();
    loadAttendance(true);
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadStatus();
    loadPending();
    loadAttendance();
  };

  const handleStartDateChange = (_: DateTimePickerEvent, selected?: Date) => {
    setShowStartPicker(false);
    if (selected) {
      setStartDate(selected);
    }
  };

  const handleEndDateChange = (_: DateTimePickerEvent, selected?: Date) => {
    setShowEndPicker(false);
    if (selected) {
      setEndDate(selected);
    }
  };

  const setPresetRange = (preset: 'today' | '7days' | 'month') => {
    if (preset === 'today') {
      setStartDate(moment().toDate());
      setEndDate(moment().toDate());
    } else if (preset === '7days') {
      setStartDate(moment().subtract(6, 'days').toDate());
      setEndDate(moment().toDate());
    } else if (preset === 'month') {
      setStartDate(moment().startOf('month').toDate());
      setEndDate(moment().endOf('month').toDate());
    }
  };

  const renderEmployeeCard = ({ item }: { item: EmployeeAttendance }) => {
    const isExpanded = Boolean(expandedEmployees[item.karyawan_id]);
    const presentRecords = (item.attendance || []).filter((r) => r.jam_masuk);
    const totalHours = (item.attendance || []).reduce(
      (sum, r) => sum + (Number(r.total_jam_kerja) || 0),
      0
    );

    return (
      <View style={styles.card}>
        <TouchableOpacity
          style={styles.cardHeader}
          activeOpacity={0.7}
          onPress={() => toggleExpand(item.karyawan_id)}
        >
          <View style={styles.empAvatar}>
            <Text style={styles.empAvatarText}>
              {item.nama ? item.nama.charAt(0).toUpperCase() : '?'}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.empName}>{item.nama}</Text>
            <Text style={styles.empId}>
              ID Absensi: {item.id_absensi !== null ? item.id_absensi : '-'}
            </Text>
          </View>
          <View style={styles.statsCol}>
            <View style={styles.statBadge}>
              <Text style={styles.statLabel}>Hadir</Text>
              <Text style={styles.statValue}>{presentRecords.length} hr</Text>
            </View>
            <View style={[styles.statBadge, { backgroundColor: '#f3e8ff' }]}>
              <Text style={[styles.statLabel, { color: '#7c3aed' }]}>Jam Kerja</Text>
              <Text style={[styles.statValue, { color: '#7c3aed' }]}>
                {totalHours.toFixed(1)} j
              </Text>
            </View>
          </View>
          <Ionicons
            name={isExpanded ? 'chevron-up' : 'chevron-down'}
            size={20}
            color="#9ca3af"
            style={{ marginLeft: 6 }}
          />
        </TouchableOpacity>

        {/* Expanded Daily Logs */}
        {isExpanded && (
          <View style={styles.logList}>
            <View style={styles.logHeader}>
              <Text style={[styles.logCol, { flex: 2 }]}>Tanggal</Text>
              <Text style={[styles.logCol, { flex: 1.5, textAlign: 'center' }]}>Masuk</Text>
              <Text style={[styles.logCol, { flex: 1.5, textAlign: 'center' }]}>Keluar</Text>
              <Text style={[styles.logCol, { flex: 1.5, textAlign: 'right' }]}>Total</Text>
            </View>

            {(item.attendance || []).length === 0 ? (
              <Text style={styles.noLogs}>Tidak ada catatan absensi pada periode ini</Text>
            ) : (
              (item.attendance || []).map((rec, idx) => {
                const hasClockIn = Boolean(rec.jam_masuk);
                const isComplete = Boolean(rec.jam_masuk && rec.jam_keluar);

                return (
                  <View key={idx} style={styles.logRow}>
                    <View style={{ flex: 2 }}>
                      <Text style={styles.logDate}>
                        {moment(rec.tanggal).format('DD/MM/YYYY')}
                      </Text>
                      <Text style={styles.logDay}>
                        {moment(rec.tanggal).format('dddd')}
                      </Text>
                    </View>
                    <View style={{ flex: 1.5, alignItems: 'center' }}>
                      <Text
                        style={[
                          styles.logTime,
                          hasClockIn ? styles.timePresent : styles.timeAbsent,
                        ]}
                      >
                        {rec.jam_masuk ? rec.jam_masuk.substring(0, 5) : '-'}
                      </Text>
                    </View>
                    <View style={{ flex: 1.5, alignItems: 'center' }}>
                      <Text
                        style={[
                          styles.logTime,
                          rec.jam_keluar ? styles.timePresent : styles.timeAbsent,
                        ]}
                      >
                        {rec.jam_keluar ? rec.jam_keluar.substring(0, 5) : '-'}
                      </Text>
                    </View>
                    <View style={{ flex: 1.5, alignItems: 'flex-end' }}>
                      <Text style={styles.logHours}>
                        {rec.total_jam_kerja ? `${Number(rec.total_jam_kerja).toFixed(1)} j` : '-'}
                      </Text>
                      {rec.keterangan ? (
                        <Text style={styles.logKet} numberOfLines={1}>
                          {rec.keterangan}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
      </View>
    );
  };

  const driveOk = status ? status.drive_connected : true; // sambil memuat jangan tampilkan peringatan palsu

  const rekapHeader = (
    <View>
      {/* Date Range Filter */}
      <View style={styles.filterCard}>
        <Text style={styles.filterTitle}>Periode Absensi</Text>

        {/* Preset Chips */}
        <View style={styles.presetRow}>
          <TouchableOpacity style={styles.presetChip} onPress={() => setPresetRange('today')}>
            <Text style={styles.presetChipText}>Hari Ini</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.presetChip} onPress={() => setPresetRange('7days')}>
            <Text style={styles.presetChipText}>7 Hari</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.presetChip} onPress={() => setPresetRange('month')}>
            <Text style={styles.presetChipText}>Bulan Ini</Text>
          </TouchableOpacity>
        </View>

        {/* Date Input Buttons */}
        <View style={styles.dateRow}>
          <TouchableOpacity style={styles.dateBtn} onPress={() => setShowStartPicker(true)}>
            <Ionicons name="calendar-outline" size={16} color="#6b7280" />
            <Text style={styles.dateBtnText}>{moment(startDate).format('DD MMM YYYY')}</Text>
          </TouchableOpacity>

          <Text style={styles.dateTo}>s/d</Text>

          <TouchableOpacity style={styles.dateBtn} onPress={() => setShowEndPicker(true)}>
            <Ionicons name="calendar-outline" size={16} color="#6b7280" />
            <Text style={styles.dateBtnText}>{moment(endDate).format('DD MMM YYYY')}</Text>
          </TouchableOpacity>
        </View>

        {showStartPicker && (
          <DateTimePicker
            value={startDate}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handleStartDateChange}
          />
        )}

        {showEndPicker && (
          <DateTimePicker
            value={endDate}
            mode="date"
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handleEndDateChange}
          />
        )}
      </View>
    </View>
  );

  const blockedByDrive = (
    <View style={styles.blocked}>
      <Ionicons name="cloud-offline-outline" size={44} color="#b45309" />
      <Text style={styles.blockedText}>
        Fitur ini membutuhkan integrasi Google Drive. Hubungkan Google Drive di menu Setting terlebih dahulu.
      </Text>
      <TouchableOpacity style={styles.settingBtn} onPress={() => (navigation as any).navigate('Setting')}>
        <Text style={styles.settingBtnText}>Buka Setting</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={26} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Absensi Karyawan</Text>
        <TouchableOpacity style={styles.headerBtn} onPress={onRefresh}>
          <Ionicons name="refresh" size={22} color="#f59e0b" />
        </TouchableOpacity>
      </View>

      {status && !status.drive_connected ? (
        <TouchableOpacity style={styles.warnBanner} onPress={() => (navigation as any).navigate('Setting')}>
          <Ionicons name="warning" size={18} color="#b45309" />
          <Text style={styles.warnText}>
            Absensi selfie membutuhkan integrasi Google Drive. Ketuk untuk membuka Setting.
          </Text>
        </TouchableOpacity>
      ) : null}
      {status && !status.gemini_configured ? (
        <View style={[styles.warnBanner, { backgroundColor: '#fee2e2' }]}>
          <Text style={[styles.warnText, { color: '#b91c1c' }]}>
            Pencocokan wajah belum aktif: kunci Gemini belum dikonfigurasi di server.
          </Text>
        </View>
      ) : null}
      {status && status.lokasi_aktif === 0 ? (
        <TouchableOpacity style={[styles.warnBanner, { backgroundColor: '#dbeafe' }]} onPress={() => setTab('lokasi')}>
          <Text style={[styles.warnText, { color: '#1e40af' }]}>
            Belum ada lokasi absensi aktif. Ketuk untuk mengatur lokasi kerja.
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Tab bar */}
      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.key}
            style={[styles.tabItem, tab === t.key && styles.tabItemActive]}
            onPress={() => setTab(t.key)}
          >
            <View>
              <Ionicons name={t.icon} size={20} color={tab === t.key ? '#f59e0b' : '#9ca3af'} />
              {t.key === 'review' && pendingReview > 0 ? (
                <View style={styles.tabBadge}>
                  <Text style={styles.tabBadgeText}>{pendingReview > 99 ? '99+' : pendingReview}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.tabLabel, tab === t.key && styles.tabLabelActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {tab === 'rekap' && (
        <FlatList
          data={employees}
          keyExtractor={(item) => String(item.karyawan_id)}
          renderItem={renderEmployeeCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#f59e0b']} />
          }
          ListHeaderComponent={rekapHeader}
          ListEmptyComponent={
            !loading ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="people-outline" size={48} color="#cbd5e1" />
                <Text style={styles.emptyText}>Tidak ada data absensi pada rentang tanggal ini</Text>
              </View>
            ) : null
          }
          ListFooterComponent={
            loading ? (
              <View style={{ paddingVertical: 20 }}>
                <ActivityIndicator size="small" color="#f59e0b" />
              </View>
            ) : null
          }
        />
      )}
      {tab === 'absen' && (driveOk ? <AbsenSelfieTab reloadKey={reloadKey} onDone={refreshAll} /> : blockedByDrive)}
      {tab === 'review' && <AbsensiReviewTab onChanged={refreshAll} />}
      {tab === 'lokasi' && <AbsensiLokasiTab onChanged={refreshAll} />}
      {tab === 'wajah' &&
        (driveOk ? <AbsensiWajahTab info={status} reloadKey={reloadKey} onChanged={refreshAll} /> : blockedByDrive)}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  headerBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  listContent: { padding: 12, paddingBottom: 40 },

  // Peringatan & tab
  warnBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fef3c7', paddingHorizontal: 14, paddingVertical: 10 },
  warnText: { flex: 1, fontSize: 12, color: '#92400e', fontWeight: '600' },
  tabBar: { flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  tabItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabItemActive: { borderBottomColor: '#f59e0b' },
  tabLabel: { fontSize: 11, color: '#9ca3af', marginTop: 2, fontWeight: '600' },
  tabLabelActive: { color: '#f59e0b' },
  tabBadge: { position: 'absolute', top: -4, right: -10, backgroundColor: '#dc2626', borderRadius: 8, minWidth: 16, paddingHorizontal: 4, alignItems: 'center' },
  tabBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  blocked: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  blockedText: { textAlign: 'center', color: '#92400e', fontSize: 14 },
  settingBtn: { backgroundColor: '#f59e0b', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10 },
  settingBtnText: { color: '#fff', fontWeight: '700' },

  // Filter Card
  filterCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 12,
  },
  filterTitle: { fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 8 },
  presetRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  presetChip: {
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  presetChipText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  dateBtnText: { fontSize: 13, color: '#111827' },
  dateTo: { fontSize: 12, color: '#6b7280' },

  // Employee card
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    overflow: 'hidden',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
  },
  empAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#fef3c7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  empAvatarText: { fontSize: 16, fontWeight: '700', color: '#b45309' },
  empName: { fontSize: 14, fontWeight: '700', color: '#111827' },
  empId: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  statsCol: { flexDirection: 'row', gap: 6 },
  statBadge: {
    backgroundColor: '#dbeafe',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignItems: 'center',
  },
  statLabel: { fontSize: 10, color: '#1d4ed8', fontWeight: '500' },
  statValue: { fontSize: 12, fontWeight: '700', color: '#1d4ed8' },

  // Logs breakdown
  logList: {
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    backgroundColor: '#fafafa',
    padding: 12,
  },
  logHeader: {
    flexDirection: 'row',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    marginBottom: 6,
  },
  logCol: { fontSize: 11, fontWeight: '700', color: '#6b7280' },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  logDate: { fontSize: 12, fontWeight: '600', color: '#111827' },
  logDay: { fontSize: 10, color: '#6b7280' },
  logTime: { fontSize: 12, fontWeight: '700' },
  timePresent: { color: '#16a34a' },
  timeAbsent: { color: '#9ca3af' },
  logHours: { fontSize: 12, fontWeight: '600', color: '#374151' },
  logKet: { fontSize: 10, color: '#6b7280' },
  noLogs: { textAlign: 'center', color: '#9ca3af', fontSize: 12, paddingVertical: 12 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 40 },
  emptyText: { marginTop: 10, fontSize: 14, color: '#9ca3af' },
});
