import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';

// Naikkan versi bila penyedia AI atau jenis data yang dikirim berubah, supaya user diminta setuju ulang.
const AI_CONSENT_KEY = '@ai_assist_consent_v1';
const PRIVACY_URL = 'https://plexseller.com/kebijakan-privasi.html';

interface Props {
  children: React.ReactNode;
}

// Pagar persetujuan (App Store 5.1.1(i) & 5.1.2(i)): tidak ada data dikirim ke layanan AI pihak ketiga
// sebelum user membaca apa yang dikirim, ke siapa, dan menyetujuinya.
export default function AIConsentGate({ children }: Props): React.JSX.Element {
  const navigation = useNavigation<any>();
  const [state, setState] = useState<'loading' | 'needed' | 'granted'>('loading');

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(AI_CONSENT_KEY)
      .then((v) => {
        if (!cancelled) setState(v === '1' ? 'granted' : 'needed');
      })
      .catch(() => {
        if (!cancelled) setState('needed');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const accept = async () => {
    try {
      await AsyncStorage.setItem(AI_CONSENT_KEY, '1');
    } catch {
      // tetap lanjut pada sesi ini; persetujuan akan ditanyakan lagi bila gagal tersimpan
    }
    setState('granted');
  };

  const decline = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Home');
  };

  if (state === 'granted') return <>{children}</>;

  if (state === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#f59e0b" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark-outline" size={44} color="#d97706" />
        </View>
        <Text style={styles.title}>Izin Penggunaan Layanan AI</Text>
        <Text style={styles.lead}>
          AI Assist memakai model AI yang dijalankan di server PlexSeller. Sebelum memakainya, mohon baca dan setujui hal berikut.
        </Text>

        <Text style={styles.heading}>Data yang dikirim</Text>
        <Text style={styles.li}>• Pesan teks yang Anda ketik di AI Assist.</Text>
        <Text style={styles.li}>• Foto, PDF, Excel, atau CSV yang Anda lampirkan (misalnya foto nota pembelian atau mutasi rekening).</Text>
        <Text style={styles.li}>• Data toko yang relevan dengan permintaan Anda (misalnya daftar barang, stok, supplier, atau transaksi) agar AI dapat menjawab.</Text>

        <Text style={styles.heading}>Dikirim kepada siapa</Text>
        <Text style={styles.li}>
          • Server PlexSeller, yang meneruskannya ke model AI Qwen yang dijalankan di infrastruktur PlexSeller sendiri. Data tidak dikirim ke Google, Alibaba, atau penyedia AI pihak ketiga lainnya.
        </Text>

        <Text style={styles.heading}>Untuk apa</Text>
        <Text style={styles.li}>
          • Hanya untuk membaca lampiran dan menghasilkan jawaban atau tindakan yang Anda minta. PlexSeller tidak memakai data Anda untuk melatih model AI.
        </Text>

        <Text style={styles.note}>
          Hindari mengirim data pribadi yang tidak diperlukan. Anda dapat menolak; fitur lain di aplikasi tetap dapat dipakai tanpa AI Assist. Rincian lengkap ada di Kebijakan Privasi ({PRIVACY_URL}).
        </Text>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity style={styles.acceptBtn} onPress={accept} activeOpacity={0.85}>
          <Text style={styles.acceptText}>Setuju & Lanjutkan</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.declineBtn} onPress={decline} activeOpacity={0.85}>
          <Text style={styles.declineText}>Tidak Setuju</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  content: { padding: 20, paddingBottom: 12 },
  iconWrap: { alignItems: 'center', marginTop: 12, marginBottom: 12 },
  title: { fontSize: 22, fontWeight: '700', color: '#1F2937', textAlign: 'center', marginBottom: 10 },
  lead: { fontSize: 15, color: '#4B5563', lineHeight: 22, textAlign: 'center', marginBottom: 18 },
  heading: { fontSize: 15, fontWeight: '700', color: '#92400e', marginTop: 10, marginBottom: 6 },
  li: { fontSize: 14, color: '#374151', lineHeight: 21, marginBottom: 4 },
  note: { fontSize: 12.5, color: '#6B7280', lineHeight: 19, marginTop: 16 },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  acceptBtn: { backgroundColor: '#d97706', borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  acceptText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  declineBtn: { paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  declineText: { color: '#6B7280', fontSize: 15, fontWeight: '600' },
});
