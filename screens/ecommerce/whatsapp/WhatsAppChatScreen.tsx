import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import ApiService from '../../../services/api';
import { WaAkun, WaPercakapan, waNama, waWaktu } from './whatsapp';
import WhatsAppTemplateModal from './WhatsAppTemplateModal';
import { useAccess } from '../../../context/AccessContext';

const POLL_MS = 8000;

export default function WhatsAppChatScreen() {
  const navigation = useNavigation<any>();
  const { access } = useAccess();
  const bisaLihatTemplate = !!access?.ecommerce?.whatsapp_template;
  const [templateBuka, setTemplateBuka] = useState(false);
  const [akun, setAkun] = useState<WaAkun[]>([]);
  const [daftar, setDaftar] = useState<WaPercakapan[]>([]);
  const [pilihNomor, setPilihNomor] = useState('');
  const [cari, setCari] = useState('');
  const [memuat, setMemuat] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const aktifRef = useRef(true);

  const muat = useCallback(async () => {
    try {
      const qs: string[] = [];
      if (pilihNomor) qs.push(`phone_number_id=${encodeURIComponent(pilihNomor)}`);
      if (cari.trim()) qs.push(`q=${encodeURIComponent(cari.trim())}`);
      const res = await ApiService.get(`/api/whatsapp/chat/percakapan?${qs.join('&')}`);
      if (!aktifRef.current) return;
      if (res?.status) {
        setGalat(null);
        setAkun(res.akun || []);
        setDaftar(res.percakapan || []);
      } else {
        setGalat(res?.reason || 'Gagal memuat percakapan');
      }
    } catch {
      if (aktifRef.current) setGalat('Tidak bisa terhubung ke server');
    } finally {
      if (aktifRef.current) {
        setMemuat(false);
        setRefreshing(false);
      }
    }
  }, [pilihNomor, cari]);

  // muat saat layar fokus + berkala selama layar terlihat
  useFocusEffect(
    useCallback(() => {
      aktifRef.current = true;
      muat();
      const t = setInterval(muat, POLL_MS);
      return () => {
        aktifRef.current = false;
        clearInterval(t);
      };
    }, [muat])
  );

  const belumTerhubung = !memuat && !galat && akun.length === 0;

  const renderItem = ({ item }: { item: WaPercakapan }) => (
    <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('WhatsAppChatDetail', { percakapan: item })}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{waNama(item).replace('+', '').charAt(0).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.rowTop}>
          <Text style={[styles.nama, item.belum_dibaca > 0 && { fontWeight: '800' }]} numberOfLines={1}>{waNama(item)}</Text>
          <Text style={styles.waktu}>{waWaktu(item.terakhir_pesan_at)}</Text>
        </View>
        <View style={styles.rowTop}>
          <Text style={styles.ringkas} numberOfLines={1}>{item.terakhir_pesan || ''}</Text>
          {item.belum_dibaca > 0 && (
            <View style={styles.badge}><Text style={styles.badgeText}>{item.belum_dibaca > 99 ? '99+' : item.belum_dibaca}</Text></View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (navigation as any).openDrawer?.()} style={styles.iconBtn}>
          <Ionicons name="menu" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={[styles.title, { flex: 1 }]}>Chat WhatsApp</Text>
        {bisaLihatTemplate && (
          <TouchableOpacity onPress={() => setTemplateBuka(true)} style={styles.iconBtn}>
            <Ionicons name="document-text-outline" size={22} color="#fff" />
          </TouchableOpacity>
        )}
      </View>

      {memuat ? (
        <ActivityIndicator size="large" color="#25D366" style={{ marginTop: 40 }} />
      ) : galat ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color="#f59e0b" />
          <Text style={styles.info}>{galat}</Text>
          <TouchableOpacity style={styles.btn} onPress={() => { setMemuat(true); muat(); }}>
            <Text style={styles.btnText}>Coba lagi</Text>
          </TouchableOpacity>
        </View>
      ) : belumTerhubung ? (
        <View style={styles.center}>
          <Ionicons name="logo-whatsapp" size={56} color="#25D366" />
          <Text style={styles.info}>
            Belum ada nomor WhatsApp yang terhubung. Hubungkan nomor WhatsApp Business Anda lewat menu Integrasi, lalu pesan pelanggan akan muncul di sini.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.cariBox}>
            <TextInput
              style={styles.cari}
              placeholder="Cari nama atau nomor"
              value={cari}
              onChangeText={setCari}
              autoCorrect={false}
            />
          </View>
          {akun.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {[{ phone_number_id: '', nama_tampilan: 'Semua nomor', display_phone_number: null, status: 'aktif' } as WaAkun, ...akun].map((a) => (
                <TouchableOpacity
                  key={a.phone_number_id || 'semua'}
                  style={[styles.chip, pilihNomor === a.phone_number_id && styles.chipAktif]}
                  onPress={() => setPilihNomor(a.phone_number_id)}
                >
                  <Text style={[styles.chipText, pilihNomor === a.phone_number_id && { color: '#fff' }]}>
                    {a.nama_tampilan || a.display_phone_number || a.phone_number_id}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
          {akun.some((a) => a.status === 'token_bermasalah') && (
            <View style={styles.peringatan}>
              <Text style={styles.peringatanText}>Akses WhatsApp ditolak Meta. Pesan masuk tetap tersimpan, tetapi balasan tidak bisa dikirim. Hubungkan ulang lewat menu Integrasi.</Text>
            </View>
          )}
          <FlatList
            data={daftar}
            keyExtractor={(i) => String(i.id)}
            renderItem={renderItem}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); muat(); }} />}
            ListEmptyComponent={<Text style={[styles.info, { marginTop: 40 }]}>Belum ada percakapan. Pesan WhatsApp dari pelanggan akan muncul di sini.</Text>}
          />
        </>
      )}
      {bisaLihatTemplate && (
        <WhatsAppTemplateModal visible={templateBuka} onClose={() => setTemplateBuka(false)} phoneNumberId={pilihNomor || akun.find((a) => a.status === 'aktif')?.phone_number_id} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#075e54', paddingHorizontal: 8, paddingVertical: 10 },
  iconBtn: { padding: 6 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', marginLeft: 6 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  info: { textAlign: 'center', color: '#6b7280', marginTop: 12, fontSize: 14 },
  btn: { marginTop: 16, backgroundColor: '#25D366', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '700' },
  cariBox: { padding: 10 },
  cari: { backgroundColor: '#f3f4f6', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  chips: { paddingHorizontal: 10, paddingBottom: 8, gap: 8 },
  chip: { borderWidth: 1, borderColor: '#25D366', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 5 },
  chipAktif: { backgroundColor: '#25D366' },
  chipText: { color: '#075e54', fontSize: 13 },
  peringatan: { backgroundColor: '#fef3c7', padding: 10, marginHorizontal: 10, borderRadius: 8, marginBottom: 6 },
  peringatanText: { color: '#92400e', fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e5e7eb' },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#d1fae5', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { color: '#065f46', fontWeight: '800', fontSize: 18 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  nama: { flex: 1, fontSize: 15, color: '#111827', marginRight: 8 },
  waktu: { fontSize: 12, color: '#6b7280' },
  ringkas: { flex: 1, fontSize: 13, color: '#6b7280', marginRight: 8, marginTop: 2 },
  badge: { backgroundColor: '#25D366', minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
});
