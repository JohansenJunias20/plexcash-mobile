import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { API_BASE_URL } from '../services/api';
import { useRequestGuard } from '../hooks/useRequestGuard';

type ChangeType = 'fitur' | 'pembaruan' | 'perbaikan';

interface UpdateChange {
  type: ChangeType;
  description: string;
}

interface UpdateLogVersion {
  version: string;
  date: string;
  title?: string;
  badge?: string;
  changes: UpdateChange[];
}

type FilterKey = 'all' | ChangeType;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'fitur', label: 'Fitur Baru' },
  { key: 'pembaruan', label: 'Pembaruan' },
  { key: 'perbaikan', label: 'Perbaikan' },
];

const TYPE_STYLE: Record<ChangeType, { label: string; icon: keyof typeof Ionicons.glyphMap; bg: string; fg: string; border: string }> = {
  fitur: { label: 'Fitur Baru', icon: 'sparkles', bg: '#dcfce7', fg: '#15803d', border: '#bbf7d0' },
  pembaruan: { label: 'Pembaruan', icon: 'checkmark-circle', bg: '#dbeafe', fg: '#1d4ed8', border: '#bfdbfe' },
  perbaikan: { label: 'Perbaikan', icon: 'build', bg: '#fef3c7', fg: '#b45309', border: '#fde68a' },
};

// Log Pembaruan (paritas modal "Log Pembaruan" di website). Data dari backend: GET /get/mobile/update-logs
// (sumber yang sama dengan website: Server/view/data/updateLogs.json), jadi otomatis ikut terbarui tiap deploy.
export default function UpdateLogScreen() {
  const navigation = useNavigation<any>();
  const { begin, isCurrent } = useRequestGuard();

  const [logs, setLogs] = useState<UpdateLogVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');

  const load = useCallback(
    async (isRefresh = false) => {
      const requestId = begin();
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetch(`${API_BASE_URL}/get/mobile/update-logs`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!isCurrent(requestId)) return;
        if (!json?.status || !Array.isArray(json.data)) {
          throw new Error(json?.reason || 'Format data tidak dikenali');
        }
        setLogs(json.data as UpdateLogVersion[]);
        setError(null);
      } catch (e: any) {
        if (!isCurrent(requestId)) return;
        setError(e?.message || 'Gagal memuat log pembaruan');
      } finally {
        if (isCurrent(requestId)) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [begin, isCurrent]
  );

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs
      .map((v) => ({
        ...v,
        changes: (v.changes || []).filter((c) => {
          const matchType = filter === 'all' || c.type === filter;
          const matchQuery =
            !q ||
            c.description.toLowerCase().includes(q) ||
            v.version.toLowerCase().includes(q) ||
            (v.title || '').toLowerCase().includes(q);
          return matchType && matchQuery;
        }),
      }))
      .filter((v) => v.changes.length > 0);
  }, [logs, filter, query]);

  const renderItem = ({ item, index }: { item: UpdateLogVersion; index: number }) => (
    <View style={styles.card}>
      <View style={[styles.cardHeader, index === 0 && styles.cardHeaderFirst]}>
        <View style={styles.cardHeaderTop}>
          <Text style={styles.versionText}>{item.version}</Text>
          {!!item.badge && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.badge}</Text>
            </View>
          )}
          <View style={{ flex: 1 }} />
          <Ionicons name="calendar-outline" size={13} color="#64748b" />
          <Text style={styles.dateText}>{item.date}</Text>
        </View>
        {!!item.title && <Text style={styles.titleText}>{item.title}</Text>}
      </View>
      <View style={styles.changes}>
        {item.changes.map((c, i) => {
          const t = TYPE_STYLE[c.type] || TYPE_STYLE.pembaruan;
          return (
            <View key={i} style={styles.changeRow}>
              <View style={[styles.typeChip, { backgroundColor: t.bg, borderColor: t.border }]}>
                <Ionicons name={t.icon} size={12} color={t.fg} />
                <Text style={[styles.typeChipText, { color: t.fg }]}>{t.label}</Text>
              </View>
              <Text style={styles.changeText}>{c.description}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );

  const renderEmpty = () => {
    if (loading) return null;
    if (error) {
      return (
        <View style={styles.emptyWrap}>
          <Ionicons name="cloud-offline-outline" size={44} color="#cbd5e1" />
          <Text style={styles.emptyTitle}>Log pembaruan belum bisa dimuat</Text>
          <Text style={styles.emptyHint}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => load()}>
            <Text style={styles.retryText}>Coba Lagi</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View style={styles.emptyWrap}>
        <Ionicons name="time-outline" size={44} color="#cbd5e1" />
        <Text style={styles.emptyTitle}>Tidak ada catatan pembaruan yang sesuai</Text>
        <Text style={styles.emptyHint}>Coba ubah kata kunci pencarian atau ganti filter kategori.</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Log Pembaruan</Text>
        <View style={styles.headerRight} />
      </View>

      <View style={styles.filterWrap}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color="#94a3b8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari pembaruan..."
            placeholderTextColor="#94a3b8"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {!!query && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={16} color="#94a3b8" />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.chipRow}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[styles.filterChip, filter === f.key && styles.filterChipActive]}
              onPress={() => setFilter(f.key)}
            >
              <Text style={[styles.filterChipText, filter === f.key && styles.filterChipTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color="#f59e0b" />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item, idx) => item.version + idx}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={renderEmpty}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#f59e0b" />}
          ListFooterComponent={
            logs.length > 0 ? (
              <Text style={styles.footerText}>Versi saat ini: {logs[0]?.version}</Text>
            ) : null
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  hamburgerButton: { padding: 5 },
  topHeaderTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  headerRight: { width: 38 },
  filterWrap: {
    backgroundColor: '#f8fafc',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 38,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#0f172a', paddingVertical: 0 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: 'white',
  },
  filterChipActive: { backgroundColor: '#f59e0b', borderColor: '#f59e0b' },
  filterChipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  filterChipTextActive: { color: 'white' },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: 16, paddingBottom: 32, flexGrow: 1 },
  card: {
    backgroundColor: 'white',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
    overflow: 'hidden',
  },
  cardHeader: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 4,
  },
  cardHeaderFirst: { backgroundColor: '#f8fafc' },
  cardHeaderTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  versionText: {
    fontFamily: 'monospace',
    fontWeight: '800',
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  badge: { backgroundColor: '#10b981', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: 'white', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  dateText: { fontSize: 12, color: '#64748b', fontWeight: '500' },
  titleText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  changes: { padding: 14, gap: 12 },
  changeRow: { gap: 6 },
  typeChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  typeChipText: { fontSize: 11, fontWeight: '700' },
  changeText: { fontSize: 13.5, color: '#334155', lineHeight: 20 },
  emptyWrap: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#64748b', textAlign: 'center' },
  emptyHint: { fontSize: 13, color: '#94a3b8', textAlign: 'center' },
  retryButton: { marginTop: 10, backgroundColor: '#f59e0b', borderRadius: 8, paddingHorizontal: 18, paddingVertical: 8 },
  retryText: { color: 'white', fontWeight: '700', fontSize: 13 },
  footerText: { textAlign: 'center', fontSize: 12, color: '#64748b', marginTop: 4 },
});
