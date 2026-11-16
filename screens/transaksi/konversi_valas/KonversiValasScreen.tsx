import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, DrawerActions } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import BeliValasTab from './BeliValasTab';
import RiwayatPembelianTab from './RiwayatPembelianTab';
import StokValasTab from './StokValasTab';
import PembayaranDpTab from './PembayaranDpTab';
import StokOpnameValasTab from './StokOpnameValasTab';
import { StokValas, ValasMaster, getErrorMessage, getRequestError } from './valasShared';

type TabKey = 'beli' | 'riwayat' | 'stok' | 'dp' | 'opname';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'beli', label: 'Beli Valas' },
  { key: 'riwayat', label: 'Riwayat Pembelian' },
  { key: 'stok', label: 'Stok Valas' },
  { key: 'dp', label: 'Pembayaran DP' },
  { key: 'opname', label: 'Stok Opname' },
];

// Konversi Valas (paritas website): beli valas, riwayat pembelian, stok + kartu stok, pembayaran DP, stok opname.
// Backend: /get/valas_*, /valas/* (KonversiValas.ts). Hak akses: access.transaksi.konversi_valas.
export default function KonversiValasScreen() {
  const navigation = useNavigation<any>();

  const [activeTab, setActiveTab] = useState<TabKey>('beli');
  // Tab dipasang saat pertama dibuka lalu dipertahankan (isian form & periode riwayat tidak hilang saat pindah tab)
  const [visited, setVisited] = useState<Set<TabKey>>(new Set(['beli']));
  const [refreshKey, setRefreshKey] = useState(0);

  const [valasMaster, setValasMaster] = useState<ValasMaster[]>([]);
  const [stokValas, setStokValas] = useState<StokValas[]>([]);
  const [stokLoading, setStokLoading] = useState(false);
  const [stokError, setStokError] = useState<string | null>(null);
  // Lampiran disimpan di Google Drive tenant (sama dengan website); upload butuh Drive terhubung
  const [isGDriveConnected, setIsGDriveConnected] = useState(false);

  const masterGuard = useRequestGuard();
  const stokGuard = useRequestGuard();

  const loadMaster = useCallback(async () => {
    const requestId = masterGuard.begin();
    try {
      const res = await ApiService.get('/get/valas_master');
      if (!masterGuard.isCurrent(requestId)) return;
      if (res?.status) setValasMaster(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.error('[KonversiValas] load master error:', e);
    }
  }, [masterGuard]);

  const loadStok = useCallback(async () => {
    const requestId = stokGuard.begin();
    setStokLoading(true);
    setStokError(null);
    try {
      const res = await ApiService.get('/get/valas_stok');
      if (!stokGuard.isCurrent(requestId)) return;
      if (res?.status) {
        setStokValas(Array.isArray(res.data) ? res.data : []);
      } else {
        setStokError(getErrorMessage(res?.reason, 'Gagal memuat data stok valas'));
      }
    } catch (e: any) {
      if (!stokGuard.isCurrent(requestId)) return;
      setStokError(getRequestError(e, 'Gagal memuat data stok valas'));
    } finally {
      if (stokGuard.isCurrent(requestId)) setStokLoading(false);
    }
  }, [stokGuard]);

  useEffect(() => {
    loadMaster();
    loadStok();
  }, [loadMaster, loadStok]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await ApiService.get('/google-drive/status');
        if (!cancelled) setIsGDriveConnected(!!res?.connected);
      } catch (e) {
        console.error('[KonversiValas] cek status Google Drive gagal:', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Ada transaksi baru/terhapus: muat ulang stok dan beritahu tab riwayat agar menyegarkan daftarnya
  const handleChanged = useCallback(() => {
    loadStok();
    setRefreshKey((k) => k + 1);
  }, [loadStok]);

  const selectTab = (key: TabKey) => {
    setActiveTab(key);
    setVisited((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
    // Stok selalu segar saat membuka tab yang bergantung padanya
    if (key === 'stok' || key === 'dp' || key === 'opname') loadStok();
  };

  // Dibuka dari layar lain dengan parameter { tab } (mis. DP Valas dari Tambah Pembelian): langsung ke tab itu, sekali pakai.
  const route = useRoute<any>();
  const linkTab = route.params?.tab as TabKey | undefined;
  const linkTs = route.params?.ts;
  useEffect(() => {
    if (!linkTab) return;
    if (TABS.some((t) => t.key === linkTab)) selectTab(linkTab);
    navigation.setParams({ tab: undefined, ts: undefined });
  }, [linkTab, linkTs]);

  const pane = (key: TabKey, node: React.ReactElement) =>
    visited.has(key) ? (
      <View style={[styles.pane, { display: activeTab === key ? 'flex' : 'none' }]}>{node}</View>
    ) : null;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Konversi Valas</Text>
        <View style={styles.headerRight} />
      </View>

      <View style={styles.tabBarWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {TABS.map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[styles.tabItem, activeTab === t.key && styles.tabItemActive]}
              onPress={() => selectTab(t.key)}
            >
              <Text style={[styles.tabText, activeTab === t.key && styles.tabTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {pane('beli', <BeliValasTab valasMaster={valasMaster} isGDriveConnected={isGDriveConnected} onSaved={handleChanged} />)}
      {pane('riwayat', <RiwayatPembelianTab isGDriveConnected={isGDriveConnected} refreshKey={refreshKey} onChanged={handleChanged} />)}
      {pane(
        'stok',
        <StokValasTab stokValas={stokValas} loading={stokLoading} error={stokError} onRefresh={loadStok} />
      )}
      {pane(
        'dp',
        <PembayaranDpTab
          valasMaster={valasMaster}
          stokValas={stokValas}
          isGDriveConnected={isGDriveConnected}
          refreshKey={refreshKey}
          onChanged={handleChanged}
        />
      )}
      {pane(
        'opname',
        <StokOpnameValasTab
          valasMaster={valasMaster}
          stokValas={stokValas}
          isGDriveConnected={isGDriveConnected}
          refreshKey={refreshKey}
          onChanged={handleChanged}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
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
  tabBarWrap: {
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  tabItem: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: { borderBottomColor: '#f59e0b' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#6b7280' },
  tabTextActive: { color: '#f59e0b', fontWeight: '700' },
  pane: { flex: 1 },
});
