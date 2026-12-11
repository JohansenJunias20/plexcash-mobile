import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Linking,
  AppState,
  Modal,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import ApiService from '../../services/api';
import type { IntegrationReturn } from '../../components/ecommerce/IntegrationLinkHandler';

import ModalMarketplace from './components/ModalMarketplace';
import ModalTokopediaApiKey from './components/ModalTokopediaApiKey';
import ModalChatNotIntegrated from './components/ModalChatNotIntegrated';
import ModalImportWizard from './components/ModalImportWizard';

// Label status sama dengan web (Integration.tsx)
const STATUS_LABEL: Record<string, string> = {
  APPROVED: 'Terhubung',
  PENDING_NAME: 'Menunggu Nama Toko',
  PENDING: 'Menunggu Konfirmasi',
  EMAILED: 'Menunggu Verifikasi Email',
  EXPIRED: 'Terputus (Expired)',
};

interface Shop {
  id: number;
  id_owner: number;
  platform: string;
  name: string;
  shop_id: string;
  auth_url?: string;
  auth_token?: string;
  auth_expire?: string;
  status: string;
  chat_app_id?: string;
  ads_app_id?: string;
}

export default function IntegrationScreen() {
  const navigation = useNavigation();
  const route = useRoute();

  const [shops, setShops] = useState<Shop[]>([]);
  const [waAkun, setWaAkun] = useState<Array<{ phone_number_id: string; display_phone_number: string | null; nama_tampilan: string | null; status: string }>>([]);
  const [waMemproses, setWaMemproses] = useState(false);
  const muatWaAkun = () =>
    ApiService.get('/api/whatsapp/akun')
      .then((res) => { if (res?.status) setWaAkun(res.akun || []); })
      .catch(() => { /* status WhatsApp opsional */ });
  useEffect(() => {
    muatWaAkun();
    // setelah kembali dari browser (proses Hubungkan WhatsApp), muat ulang status
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') muatWaAkun(); });
    return () => sub.remove();
  }, []);

  const hubungkanWhatsApp = async () => {
    setWaMemproses(true);
    try {
      const res = await ApiService.post('/api/whatsapp/hubungkan-tiket', {});
      if (res?.status && res.url) await Linking.openURL(res.url);
      else Alert.alert('Error', res?.reason || 'Gagal membuka halaman penghubung WhatsApp');
    } catch {
      Alert.alert('Error', 'Terjadi kesalahan jaringan');
    } finally {
      setWaMemproses(false);
    }
  };

  const putuskanWhatsApp = (a: { phone_number_id: string; display_phone_number: string | null; nama_tampilan: string | null }) => {
    Alert.alert(
      'Putuskan WhatsApp',
      `Putuskan ${a.display_phone_number || a.nama_tampilan || a.phone_number_id}? Pesan tidak akan masuk lagi ke aplikasi. Riwayat chat tetap tersimpan.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Putuskan',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await ApiService.post('/api/whatsapp/putus', { phone_number_id: a.phone_number_id });
              if (!res?.status) Alert.alert('Error', res?.reason || 'Gagal memutuskan');
              await muatWaAkun();
            } catch {
              Alert.alert('Error', 'Terjadi kesalahan jaringan');
            }
          },
        },
      ]
    );
  };
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Modals state
  const [modalMarketplaceOpen, setModalMarketplaceOpen] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState('');
  // shop_id toko PENDING_NAME yang sedang dinamai lewat /shop/add ('New Shop' = tambah toko manual Blibli)
  const [selectedShopIdStr, setSelectedShopIdStr] = useState('New Shop');

  const [modalTokoKeyOpen, setModalTokoKeyOpen] = useState(false);
  const [selectedShopId, setSelectedShopId] = useState<number>(0);

  const [modalChatOpen, setModalChatOpen] = useState(false);
  const [unintegratedShops, setUnintegratedShops] = useState<Shop[]>([]);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardIdEcommerce, setWizardIdEcommerce] = useState(0);
  const [wizardShopIdStr, setWizardShopIdStr] = useState('');
  const [wizardPlatform, setWizardPlatform] = useState('');
  const [wizardShopName, setWizardShopName] = useState('');

  const [editNameModalOpen, setEditNameModalOpen] = useState(false);
  const [editShopTarget, setEditShopTarget] = useState<Shop | null>(null);
  const [editNameValue, setEditNameValue] = useState('');

  const fetchShops = async (): Promise<Shop[] | null> => {
    try {
      setLoading(true);
      const res = await ApiService.get('/get/ecommerce');
      if (res.status && res.data) {
        setShops(res.data);
        const unintegrated = res.data.filter((s: Shop) => s.status === 'APPROVED' && !s.chat_app_id);
        if (unintegrated.length > 0) {
          setUnintegratedShops(unintegrated);
          setModalChatOpen(true);
        }
        return res.data as Shop[];
      }
    } catch (e) {
      console.error(e);
      Alert.alert('Error', 'Gagal memuat data integrasi');
    } finally {
      setLoading(false);
    }
    return null;
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchShops();
    setRefreshing(false);
  };

  useEffect(() => {
    fetchShops();
  }, []);

  // Kembali dari otorisasi marketplace di browser (plexcash://integration?... lewat IntegrationLinkHandler di App).
  const returned = (route.params as { returned?: IntegrationReturn } | undefined)?.returned;
  useEffect(() => {
    if (!returned) return;
    (navigation as any).setParams({ returned: undefined });
    (async () => {
      const list = await fetchShops();
      if (returned.status !== 'ok') {
        Alert.alert('Integrasi gagal', returned.message || 'Terjadi kesalahan saat menghubungkan toko.');
      } else if (returned.pendingName) {
        const shop = list?.find((s) => String(s.shop_id) === returned.pendingName);
        if (shop) handleEditName(shop); // toko baru: minta nama (sama seperti web)
        else Alert.alert('Berhasil', 'Toko berhasil terhubung. Silakan beri nama toko.');
      } else {
        Alert.alert('Berhasil', 'Toko berhasil disambungkan ulang.');
      }
    })();
  }, [returned?.ts]);

  // Tautan bertiket (?mobile=1): backend mengenali user dari tiket (browser HP tak punya sesi web) dan
  // menutup alur dengan membuka aplikasi lagi. Backend lama mengabaikan ?mobile=1 (Shopee tetap jalan);
  // untuk TikTok/Lazada jatuh ke URL otorisasi lama.
  const MARKETPLACE_FALLBACK_URL: Record<string, string> = {
    TIKTOK: 'https://services.tiktokshop.com/open/authorize?service_id=7345804330824320774',
    LAZADA: 'https://auth.lazada.com/oauth/authorize?response_type=code&client_id=129019',
  };
  const handleAddPlatform = async (platform: string) => {
    if (platform === 'SHOPEE' || platform === 'TIKTOK' || platform === 'LAZADA') {
      let url: string | undefined;
      try {
        const res = await ApiService.get(`/get/${platform.toLowerCase()}/auth_url?mobile=1`);
        if (res.status && res.data) url = res.data;
      } catch (e) {
        console.error(e);
      }
      url = url || MARKETPLACE_FALLBACK_URL[platform];
      if (url) Linking.openURL(url);
      else Alert.alert('Error', 'Gagal membuka halaman otorisasi. Coba lagi.');
    } else {
      // Tokopedia or Blibli
      setSelectedPlatform(platform);
      setSelectedShopIdStr('New Shop');
      setModalMarketplaceOpen(true);
    }
  };

  const handleEditName = (shop: Shop) => {
    if (shop.status === 'PENDING_NAME') {
      // Sama seperti web: nama toko baru disimpan lewat /shop/add (set APPROVED + bagan akun).
      // PATCH /ecommerce hanya mengganti nama sehingga toko tertahan di PENDING_NAME.
      setSelectedPlatform(shop.platform);
      setSelectedShopIdStr(shop.shop_id);
      setModalMarketplaceOpen(true);
      return;
    }
    setEditShopTarget(shop);
    setEditNameValue(shop.name || '');
    setEditNameModalOpen(true);
  };

  const saveEditName = async () => {
    if (!editShopTarget || !editNameValue.trim()) return;
    try {
      const text = editNameValue.trim();
      const res = await ApiService.patch('/ecommerce', { id: editShopTarget.id, name: text });
      if (res.status) {
        setShops((prev) => prev.map((s) => (s.id === editShopTarget.id ? { ...s, name: text } : s)));
        setEditNameModalOpen(false);
      } else {
        Alert.alert('Error', res.reason || 'Gagal menyimpan');
      }
    } catch (e) {
      Alert.alert('Error', 'Terjadi kesalahan jaringan');
    }
  };

  const handleRemove = (shop: Shop) => {
    Alert.alert(
      'Peringatan',
      `Anda yakin ingin menghapus ${shop.name || shop.shop_id}?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await ApiService.get(`/marketplace/remove?id=${shop.id}`);
              if (res.status) {
                setShops((prev) => prev.filter((s) => s.id !== shop.id));
              } else {
                Alert.alert('Error', res.reason || 'Gagal menghapus toko');
              }
            } catch (e) {
              Alert.alert('Error', 'Terjadi kesalahan jaringan');
            }
          },
        },
      ]
    );
  };

  const handleIntegrateChat = async (shop: Shop) => {
    if (shop.platform === 'LAZADA') {
      Linking.openURL('https://auth.lazada.com/oauth/authorize?response_type=code&client_id=129019');
    } else if (shop.platform === 'SHOPEE') {
      const res = await ApiService.get('/get/SHOPEE/chat_auth_url');
      if (res.status && res.data) {
        Linking.openURL(res.data);
      }
    } else {
      Alert.alert('Info', `Integrasi chat Tokopedia akan segera hadir!`);
    }
  };

  const getPlatformColor = (platform: string) => {
    switch (platform) {
      case 'SHOPEE': return '#EE4D2D';
      case 'TOKOPEDIA': return '#42B549';
      case 'LAZADA': return '#0F146D';
      case 'TIKTOK': return '#000000';
      case 'BLIBLI': return '#0095DA';
      default: return '#666';
    }
  };

  const renderPlatformButtons = () => {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.platformRow}>
        {/* Tokopedia sudah bergabung ke TikTok Shop: sambungkan lewat TIKTOK */}
        {['SHOPEE', 'LAZADA', 'TIKTOK', 'BLIBLI'].map((plat) => (
          <TouchableOpacity
            key={plat}
            style={[styles.platformBtn, { borderColor: getPlatformColor(plat) }]}
            onPress={() => handleAddPlatform(plat)}
          >
            <Ionicons name="add" size={16} color={getPlatformColor(plat)} />
            <Text style={[styles.platformBtnText, { color: getPlatformColor(plat) }]}>{plat}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    );
  };

  const renderShopCard = (shop: Shop) => {
    const isApproved = shop.status === 'APPROVED';
    const color = getPlatformColor(shop.platform);

    return (
      <View key={shop.id} style={styles.shopCard}>
        <View style={styles.shopCardHeader}>
          <View style={styles.shopInfo}>
            <Text style={styles.shopName}>{shop.name || shop.shop_id}</Text>
            <View style={[styles.platformBadge, { backgroundColor: color }]}>
              <Text style={styles.platformBadgeText}>{shop.platform}</Text>
            </View>
          </View>
          <View style={[styles.statusBadge, isApproved ? styles.statusApproved : styles.statusPending]}>
            <Text style={[styles.statusText, isApproved ? styles.statusTextApproved : styles.statusTextPending]}>
              {STATUS_LABEL[shop.status] || shop.status}
            </Text>
          </View>
        </View>

        <Text style={styles.shopIdText}>ID: {shop.shop_id}</Text>

        <View style={styles.actionsRow}>
          {isApproved ? (
            <>
              <TouchableOpacity style={styles.actionBtn} onPress={() => handleEditName(shop)}>
                <Ionicons name="pencil" size={18} color="#4b5563" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => {
                  setWizardIdEcommerce(shop.id);
                  setWizardShopIdStr(shop.shop_id);
                  setWizardPlatform(shop.platform);
                  setWizardShopName(shop.name || shop.shop_id);
                  setWizardOpen(true);
                }}
              >
                <Ionicons name="cloud-download" size={18} color="#059669" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionBtn} onPress={() => handleRemove(shop)}>
                <Ionicons name="trash" size={18} color="#ef4444" />
              </TouchableOpacity>

              {shop.platform === 'TOKOPEDIA' && (
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={() => {
                    setSelectedShopId(shop.id);
                    setModalTokoKeyOpen(true);
                  }}
                >
                  <Ionicons name="key" size={18} color="#f59e0b" />
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={[styles.actionBtn, !shop.chat_app_id && styles.actionWarningBtn]}
                onPress={() => handleIntegrateChat(shop)}
              >
                <Ionicons name="chatbubbles" size={18} color={!shop.chat_app_id ? '#b45309' : '#3b82f6'} />
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity style={styles.actionBtn} onPress={() => handleEditName(shop)}>
                <Ionicons name="pencil" size={18} color="#4b5563" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionBtn} onPress={() => handleRemove(shop)}>
                <Ionicons name="trash" size={18} color="#ef4444" />
              </TouchableOpacity>

              {shop.platform === 'TOKOPEDIA' && (
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={async () => {
                    try {
                      const res = await ApiService.get(`/tokopedia-shop/acc?id=${shop.id}`);
                      if (res.status) {
                        Alert.alert('Sukses', 'Berhasil konfirmasi');
                        fetchShops();
                      } else {
                        Alert.alert('Error', res.reason || 'Gagal');
                      }
                    } catch (e) {}
                  }}
                >
                  <Ionicons name="checkmark-circle" size={18} color="#10b981" />
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#1f2937" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Integration</Text>
        <TouchableOpacity onPress={onRefresh} style={styles.refreshButton}>
          <Ionicons name="refresh" size={24} color="#1f2937" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.sectionTitle}>Tambah Toko Baru</Text>
        {renderPlatformButtons()}

        <Text style={[styles.sectionTitle, { marginTop: 20 }]}>WhatsApp</Text>
        {waAkun.length === 0 ? (
          <Text style={{ color: '#6b7280', fontSize: 13 }}>
            Belum ada nomor WhatsApp terhubung. Hubungkan nomor WhatsApp Business Anda, lalu pesan pelanggan bisa dibaca dan dibalas di menu Chat WhatsApp. Bila nomor Anda masih WhatsApp biasa, ganti dulu ke aplikasi WhatsApp Business.
          </Text>
        ) : (
          waAkun.map((a) => (
            <TouchableOpacity
              key={a.phone_number_id}
              style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, marginBottom: 8, backgroundColor: '#fff' }}
              onPress={() => (navigation as any).navigate('WhatsAppChat')}
            >
              <Ionicons name="logo-whatsapp" size={26} color="#25D366" />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={{ fontWeight: '700', color: '#111827' }}>{a.nama_tampilan || 'WhatsApp Business'}</Text>
                <Text style={{ color: '#6b7280', fontSize: 12 }}>
                  {a.display_phone_number || a.phone_number_id} · {a.status === 'aktif' ? 'Terhubung' : 'Perlu dihubungkan ulang'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => putuskanWhatsApp(a)} style={{ padding: 6, marginRight: 4 }}>
                <Ionicons name="unlink-outline" size={20} color="#dc2626" />
              </TouchableOpacity>
              <Ionicons name="chevron-forward" size={18} color="#9ca3af" />
            </TouchableOpacity>
          ))
        )}
        <TouchableOpacity
          style={{ marginTop: 6, backgroundColor: '#25D366', borderRadius: 10, paddingVertical: 12, alignItems: 'center', opacity: waMemproses ? 0.6 : 1 }}
          onPress={hubungkanWhatsApp}
          disabled={waMemproses}
        >
          {waMemproses ? <ActivityIndicator color="#fff" /> : (
            <Text style={{ color: '#fff', fontWeight: '700' }}>
              {waAkun.length === 0 ? 'Hubungkan WhatsApp' : 'Tambah / hubungkan ulang nomor'}
            </Text>
          )}
        </TouchableOpacity>

        <Text style={[styles.sectionTitle, { marginTop: 20 }]}>Toko Terhubung</Text>
        {loading && !refreshing ? (
          <ActivityIndicator size="large" color="#f59e0b" style={{ marginTop: 40 }} />
        ) : shops.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="storefront-outline" size={60} color="#9ca3af" />
            <Text style={styles.emptyText}>Belum ada toko yang terhubung</Text>
          </View>
        ) : (
          shops.map(renderShopCard)
        )}
      </ScrollView>

      {/* Modals */}
      <ModalMarketplace
        open={modalMarketplaceOpen}
        onClose={() => setModalMarketplaceOpen(false)}
        platform={selectedPlatform}
        shop_id={selectedShopIdStr}
        onSuccess={(idEcommerce) => {
          setModalMarketplaceOpen(false);
          fetchShops();
          if (idEcommerce) {
            setWizardIdEcommerce(idEcommerce);
            setWizardShopIdStr(selectedShopIdStr);
            setWizardPlatform(selectedPlatform);
            setWizardShopName(selectedShopIdStr);
            setWizardOpen(true);
          }
        }}
      />

      <ModalTokopediaApiKey
        open={modalTokoKeyOpen}
        onClose={() => setModalTokoKeyOpen(false)}
        id_ecommerce={selectedShopId}
        onConfirm={async (appId, apiKey, apiSecret) => {
          try {
            const res = await ApiService.post('/tokopedia/apikey', {
              id_ecommerce: selectedShopId,
              app_id: appId,
              api_key: apiKey,
              api_secret: apiSecret,
            });
            if (res.status) {
              Alert.alert('Sukses', 'API Key disimpan');
              setModalTokoKeyOpen(false);
            } else {
              Alert.alert('Error', res.reason || 'Gagal menyimpan');
            }
          } catch (e) {}
        }}
      />

      <ModalChatNotIntegrated
        open={modalChatOpen}
        onClose={() => setModalChatOpen(false)}
        unintegratedShops={unintegratedShops}
      />

      <ModalImportWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        shopId={wizardShopIdStr}
        platform={wizardPlatform}
        idEcommerce={wizardIdEcommerce}
        shopName={wizardShopName}
      />

      {/* Edit Name Modal */}
      <Modal visible={editNameModalOpen} animationType="fade" transparent={true} onRequestClose={() => setEditNameModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContentSmall}>
            <Text style={styles.modalTitle}>Ubah Nama Toko</Text>
            <Text style={styles.modalSubtitle}>Masukkan nama baru untuk toko ini.</Text>
            <TextInput
              style={styles.modalInput}
              value={editNameValue}
              onChangeText={setEditNameValue}
              placeholder="Nama Toko"
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setEditNameModalOpen(false)}>
                <Text style={styles.modalCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={saveEditName}>
                <Text style={styles.modalSaveText}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f3f4f6',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1f2937',
  },
  refreshButton: {
    padding: 8,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#374151',
    marginBottom: 12,
  },
  platformRow: {
    flexDirection: 'row',
    gap: 12,
    paddingBottom: 8,
  },
  platformBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: '#fff',
    marginRight: 8,
  },
  platformBtnText: {
    fontWeight: 'bold',
    marginLeft: 4,
    fontSize: 12,
  },
  shopCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  shopCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  shopInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  shopName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1f2937',
    marginRight: 8,
  },
  platformBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 2,
  },
  platformBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusApproved: {
    backgroundColor: '#d1fae5',
  },
  statusPending: {
    backgroundColor: '#fef3c7',
  },
  statusText: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  statusTextApproved: {
    color: '#047857',
  },
  statusTextPending: {
    color: '#b45309',
  },
  shopIdText: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 8,
    marginBottom: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    paddingTop: 12,
    gap: 8,
  },
  actionBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
  },
  actionWarningBtn: {
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  emptyText: {
    marginTop: 12,
    color: '#6b7280',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContentSmall: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginBottom: 16,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: '#1f2937',
    marginBottom: 20,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  modalCancelText: {
    color: '#6b7280',
    fontWeight: '600',
    fontSize: 15,
  },
  modalSaveBtn: {
    backgroundColor: '#f59e0b',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  modalSaveText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 15,
  },
});
