import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../../services/api';
import { useRequestGuard } from '../../../../hooks/useRequestGuard';
import { BetaBadge } from '../../../../components/ecommerce/ChatAutoReplyAIModal';

/**
 * Saran balasan AI (BETA) di atas kotak ketik — paritas dengan website (ChatAiSaran.tsx).
 * Ketuk saran -> teks masuk kotak ketik; admin tetap yang mengirim.
 * Endpoint: GET /get/ecommerce/chat/ai-reply/saran?id_ecommerce=&msg_id=[&ulang=1]
 */

interface Props {
  idEcommerce: number;
  msgId: string;
  /** Berubah tiap ada pesan pembeli baru di ujung percakapan; null bila pesan terakhir dari toko. */
  lastBuyerKey: string | null;
  onPick: (text: string) => void;
}

// Alasan yang tidak perlu ditampilkan ke admin (kotak saran disembunyikan saja).
const DIAM = /dimatikan|belum tersedia|Pesan terakhir dari toko|Percakapan kosong/;

export default function ChatAiSaran({ idEcommerce, msgId, lastBuyerKey, onPick }: Props) {
  const [loading, setLoading] = useState(false);
  const [saran, setSaran] = useState<string | null>(null);
  const [alasan, setAlasan] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [produk, setProduk] = useState<string[]>([]);
  // Anti respons usang (AGENTS.md #35): saran pesan lama tidak boleh menimpa saran pesan terbaru.
  const guard = useRequestGuard();

  const load = useCallback(
    async (ulang = false) => {
      const requestId = guard.begin();
      setLoading(true);
      setAlasan(null);
      setProduk([]);
      if (ulang) setSaran(null);
      try {
        const res = await ApiService.authenticatedRequest(
          `/get/ecommerce/chat/ai-reply/saran?id_ecommerce=${idEcommerce}&msg_id=${encodeURIComponent(msgId)}${ulang ? '&ulang=1' : ''}`,
          { method: 'GET' }
        );
        if (!guard.isCurrent(requestId)) return;
        if (res?.status) {
          setSaran(res.saran || null);
          setProduk(Array.isArray(res.produk) ? res.produk : []);
          setAlasan(res.saran ? null : res.alasan || null);
        } else {
          setSaran(null);
          setAlasan(res?.reason || null);
        }
      } catch (e: any) {
        if (!guard.isCurrent(requestId)) return;
        setSaran(null);
        // Server lama (belum punya endpoint ini) -> diam saja.
        setAlasan(null);
      } finally {
        if (guard.isCurrent(requestId)) setLoading(false);
      }
    },
    [guard, idEcommerce, msgId]
  );

  useEffect(() => {
    guard.invalidate();
    setSaran(null);
    setAlasan(null);
    setProduk([]);
    setHidden(false);
    setLoading(false);
    if (!idEcommerce || !msgId || !lastBuyerKey) return;
    load();
    return () => guard.invalidate();
  }, [idEcommerce, msgId, lastBuyerKey, load, guard]);

  if (!lastBuyerKey || hidden) return null;
  if (!loading && !saran && (!alasan || DIAM.test(alasan))) return null;

  return (
    <View style={styles.box}>
      <View style={styles.header}>
        <Ionicons name="sparkles-outline" size={14} color="#4338CA" />
        <Text style={styles.title}>Saran balasan AI</Text>
        <BetaBadge small />
        <View style={{ flex: 1 }} />
        {!loading && (
          <TouchableOpacity onPress={() => load(true)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={styles.iconBtn}>
            <Ionicons name="refresh" size={16} color="#6366F1" />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() => {
            guard.invalidate();
            setHidden(true);
          }}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.iconBtn}
        >
          <Ionicons name="close" size={16} color="#6B7280" />
        </TouchableOpacity>
      </View>
      {loading ? (
        <View style={styles.row}>
          <ActivityIndicator size="small" color="#6366F1" />
          <Text style={styles.muted}>AI sedang menyiapkan saran...</Text>
        </View>
      ) : saran ? (
        <TouchableOpacity activeOpacity={0.7} onPress={() => onPick(saran)} style={styles.saran}>
          <Text style={styles.saranText}>{saran}</Text>
          <Text style={styles.pakai}>Ketuk untuk memakai · periksa dulu sebelum mengirim</Text>
        </TouchableOpacity>
      ) : (
        <Text style={styles.muted}>{alasan}</Text>
      )}
      {!loading && produk.length > 0 && (
        <View style={styles.produkRow}>
          <Ionicons name="cube-outline" size={12} color="#6366F1" />
          <Text style={styles.produkText}>AI membaca nama, deskripsi, dan variasi produk: {produk.join(', ')}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginHorizontal: 8,
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    backgroundColor: '#EEF2FF',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 12, fontWeight: '700', color: '#4338CA' },
  iconBtn: { paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6 },
  muted: { fontSize: 12, color: '#6B7280', paddingTop: 4 },
  saran: {
    marginTop: 6,
    backgroundColor: '#FFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E0E7FF',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  saranText: { fontSize: 13, color: '#111827', lineHeight: 18 },
  pakai: { fontSize: 10, color: '#6366F1', marginTop: 4 },
  produkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, marginTop: 6 },
  produkText: { flex: 1, fontSize: 10, color: '#6366F1' },
});
