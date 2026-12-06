import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import ApiService, { API_BASE_URL } from '../../../services/api';
import { WaPercakapan, WaPesan, waNama, waSisa, waTanda, waWaktu } from './whatsapp';

const POLL_MS = 5000;

export default function WhatsAppChatDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const awal: WaPercakapan = route.params?.percakapan;

  const [perc, setPerc] = useState<WaPercakapan>(awal);
  const [pesan, setPesan] = useState<WaPesan[]>([]);
  const [teks, setTeks] = useState('');
  const [memuat, setMemuat] = useState(true);
  const [mengirim, setMengirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [galatKirim, setGalatKirim] = useState<string | null>(null);
  const [authHeader, setAuthHeader] = useState<Record<string, string> | null>(null);
  const aktifRef = useRef(true);

  useEffect(() => {
    ApiService.getAuthHeader().then((h) => setAuthHeader(h as any)).catch(() => setAuthHeader(null));
  }, []);

  const muat = useCallback(async () => {
    try {
      const res = await ApiService.get(`/api/whatsapp/chat/pesan?percakapan_id=${awal.id}&limit=100`);
      if (!aktifRef.current) return;
      if (res?.status) {
        setGalat(null);
        setPesan(res.pesan || []);
        if (res.percakapan) setPerc(res.percakapan);
      } else {
        setGalat(res?.reason || 'Gagal memuat pesan');
      }
    } catch {
      if (aktifRef.current) setGalat('Tidak bisa terhubung ke server');
    } finally {
      if (aktifRef.current) setMemuat(false);
    }
  }, [awal.id]);

  const tandaiDibaca = useCallback(() => {
    ApiService.post('/api/whatsapp/chat/dibaca', { percakapan_id: awal.id }).catch(() => {});
  }, [awal.id]);

  useFocusEffect(
    useCallback(() => {
      aktifRef.current = true;
      muat().then(tandaiDibaca);
      const t = setInterval(muat, POLL_MS);
      return () => {
        aktifRef.current = false;
        clearInterval(t);
      };
    }, [muat, tandaiDibaca])
  );

  const kirim = async () => {
    const isi = teks.trim();
    if (!isi || mengirim) return;
    setMengirim(true);
    setGalatKirim(null);
    try {
      const res = await ApiService.post('/api/whatsapp/chat/kirim', { percakapan_id: awal.id, teks: isi });
      if (res?.status) {
        setTeks('');
        setPesan((p) => [...p, res.pesan]);
      } else {
        setGalatKirim(res?.reason || 'Pesan gagal dikirim');
      }
    } catch {
      setGalatKirim('Tidak bisa terhubung ke server');
    } finally {
      setMengirim(false);
    }
  };

  const renderItem = ({ item }: { item: WaPesan }) => {
    const keluar = item.arah === 'keluar';
    const gambar = item.punya_media && item.tipe === 'image' && authHeader;
    const tampilIsi = item.isi && !(item.tipe === 'image' && item.isi === '[Gambar]');
    return (
      <View style={[styles.baris, keluar ? styles.barisKeluar : styles.barisMasuk]}>
        <View style={[styles.gelembung, keluar ? styles.gelKeluar : styles.gelMasuk]}>
          {gambar ? (
            <Image
              source={{ uri: `${API_BASE_URL}/api/whatsapp/chat/media?pesan_id=${item.id}`, headers: authHeader as any }}
              style={styles.gambar}
              resizeMode="cover"
            />
          ) : null}
          {tampilIsi ? <Text style={styles.isi}>{item.isi}</Text> : null}
          <Text style={[styles.meta, item.status === 'gagal' && { color: '#dc2626' }]}>
            {keluar && item.dikirim_oleh ? `${item.dikirim_oleh} · ` : ''}
            {waWaktu(item.waktu)} {waTanda(item)}
          </Text>
          {item.status === 'gagal' && item.error ? <Text style={[styles.meta, { color: '#dc2626' }]}>{item.error}</Text> : null}
        </View>
      </View>
    );
  };

  const bisaBalas = perc.bisa_balas;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>{waNama(perc)}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            +{perc.wa_id} · {bisaBalas ? `bisa dibalas ${waSisa(perc.sisa_jendela_detik)} lagi` : 'jendela 24 jam habis'}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {memuat ? (
          <ActivityIndicator size="large" color="#25D366" style={{ marginTop: 40 }} />
        ) : galat && pesan.length === 0 ? (
          <Text style={styles.galat}>{galat}</Text>
        ) : (
          <FlatList
            style={styles.daftar}
            data={[...pesan].reverse()}
            inverted
            keyExtractor={(i) => String(i.id)}
            renderItem={renderItem}
            contentContainerStyle={{ padding: 10 }}
          />
        )}

        {!bisaBalas && (
          <View style={styles.peringatan}>
            <Text style={styles.peringatanText}>
              Sudah lewat 24 jam sejak pesan terakhir dari pelanggan. WhatsApp hanya mengizinkan balasan bebas dalam 24 jam. Anda bisa membalas lagi begitu pelanggan mengirim pesan baru.
            </Text>
          </View>
        )}
        {galatKirim ? (
          <TouchableOpacity style={styles.galatBox} onPress={() => setGalatKirim(null)}>
            <Text style={styles.galatBoxText}>{galatKirim} (ketuk untuk menutup)</Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            placeholder={bisaBalas ? 'Ketik balasan' : 'Tidak bisa membalas di luar 24 jam'}
            value={teks}
            onChangeText={setTeks}
            editable={bisaBalas}
            multiline
            maxLength={4096}
          />
          <TouchableOpacity
            style={[styles.kirim, (!teks.trim() || !bisaBalas || mengirim) && { opacity: 0.4 }]}
            onPress={kirim}
            disabled={!teks.trim() || !bisaBalas || mengirim}
          >
            {mengirim ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={20} color="#fff" />}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#efeae2' },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#075e54', paddingHorizontal: 8, paddingVertical: 8 },
  iconBtn: { padding: 6 },
  title: { color: '#fff', fontSize: 17, fontWeight: '700' },
  sub: { color: '#d1fae5', fontSize: 12 },
  daftar: { flex: 1 },
  baris: { flexDirection: 'row', marginVertical: 3 },
  barisMasuk: { justifyContent: 'flex-start' },
  barisKeluar: { justifyContent: 'flex-end' },
  gelembung: { maxWidth: '80%', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  gelMasuk: { backgroundColor: '#fff' },
  gelKeluar: { backgroundColor: '#d9fdd3' },
  isi: { fontSize: 15, color: '#111827' },
  meta: { fontSize: 11, color: '#6b7280', textAlign: 'right', marginTop: 2 },
  gambar: { width: 220, height: 220, borderRadius: 8, marginBottom: 4, backgroundColor: '#e5e7eb' },
  galat: { textAlign: 'center', color: '#dc2626', marginTop: 40, paddingHorizontal: 20 },
  peringatan: { backgroundColor: '#fef3c7', padding: 10 },
  peringatanText: { color: '#92400e', fontSize: 12 },
  galatBox: { backgroundColor: '#fee2e2', padding: 10 },
  galatBoxText: { color: '#991b1b', fontSize: 12 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', padding: 8, backgroundColor: '#f0f2f5', gap: 8 },
  input: { flex: 1, backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 8, maxHeight: 120, fontSize: 15 },
  kirim: { backgroundColor: '#25D366', width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
