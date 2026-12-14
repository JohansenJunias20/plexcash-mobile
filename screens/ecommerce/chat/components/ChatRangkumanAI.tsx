import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import ApiService from '../../../../services/api';
import { useRequestGuard } from '../../../../hooks/useRequestGuard';
import { useScreenInsets } from '../../../../hooks/useScreenInsets';
import { BetaBadge } from '../../../../components/ecommerce/ChatAutoReplyAIModal';

/**
 * Rangkuman AI chat 3 hari terakhir (BETA) di atas daftar chat — paritas dengan website (ChatRangkumanAI.tsx).
 * Isinya disusun di server (latar belakang) dan hanya DIBACA di sini, jadi membuka layar Chat tidak menunggu AI.
 * Endpoint: GET /get/ecommerce/chat/rangkuman, POST /insert/ecommerce/chat/rangkuman/perbarui.
 * Server lama (belum punya endpoint) -> banner tidak tampil.
 */

interface IPerhatian {
  id_ecommerce: number;
  msg_id: string;
  toko: string;
  platform: string;
  pembeli: string;
  kategori: string;
  label: string;
  tingkat: string;
  produk: string;
  ringkas: string;
  belum_dibalas: boolean;
  last_ts: number;
}

interface IRangkuman {
  status: boolean;
  reason?: string;
  tersedia?: boolean;
  berjalan?: boolean;
  jendela_hari?: number;
  diperbarui_ts?: number | null;
  tertunda?: number;
  catatan?: string | null;
  narasi?: string | null;
  total?: number;
  belum_dibalas?: number;
  perlu_tindakan?: number;
  kategori?: { kategori: string; label: string; jumlah: number }[];
  perhatian?: IPerhatian[];
  produk?: { produk: string; jumlah: number; kategori: string[]; tingkat: string }[];
  toko?: { id_ecommerce: number; toko: string; platform: string; total: number; masalah: number; belum_dibalas: number }[];
}

interface Props {
  /** Buka percakapan. Mengembalikan false bila percakapan tidak ada di daftar yang sedang dimuat. */
  onOpenChat: (idEcommerce: number, msgId: string) => boolean;
  /** Dipakai bila percakapan tidak ada di daftar: isi kotak pencarian dengan nama pembeli. */
  onSearchBuyer: (name: string) => void;
  onNotify: (message: string) => void;
}

const POLL_MS = 15000;

const warna = (t: string) =>
  t === 'tinggi'
    ? { bg: '#FEE2E2', fg: '#B91C1C' }
    : t === 'sedang'
      ? { bg: '#FEF3C7', fg: '#B45309' }
      : { bg: '#F3F4F6', fg: '#4B5563' };

function waktuRelatif(ts: number | null | undefined): string {
  if (!ts) return '';
  const detik = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (detik < 60) return 'baru saja';
  if (detik < 3600) return `${Math.floor(detik / 60)} menit lalu`;
  if (detik < 86400) return `${Math.floor(detik / 3600)} jam lalu`;
  return `${Math.floor(detik / 86400)} hari lalu`;
}

export default function ChatRangkumanAI({ onOpenChat, onSearchBuyer, onNotify }: Props) {
  const [data, setData] = useState<IRangkuman | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [memulai, setMemulai] = useState(false);
  const insets = useScreenInsets();
  // Anti respons usang (AGENTS.md #35): permintaan lama tidak boleh menimpa hasil yang lebih baru.
  const guard = useRequestGuard();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const muat = useCallback(async () => {
    const requestId = guard.begin();
    try {
      const res: IRangkuman = await ApiService.authenticatedRequest('/get/ecommerce/chat/rangkuman', { method: 'GET' });
      if (!guard.isCurrent(requestId)) return;
      setData(res);
    } catch (_e) {
      if (!guard.isCurrent(requestId)) return;
      // Server lama / jaringan: biarkan data lama; bila belum ada, banner tidak tampil.
      setData((prev) => prev || { status: false });
    } finally {
      if (guard.isCurrent(requestId)) setLoading(false);
    }
  }, [guard]);

  useEffect(() => {
    muat();
    return () => {
      guard.invalidate();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [muat, guard]);

  // Selama AI sedang menyusun, periksa hasilnya berkala.
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (data?.berjalan) timerRef.current = setTimeout(muat, POLL_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [data, muat]);

  const perbarui = async () => {
    setMemulai(true);
    try {
      const res = await ApiService.authenticatedRequest('/insert/ecommerce/chat/rangkuman/perbarui', { method: 'POST' });
      if (!res?.status) onNotify(res?.reason || 'Gagal memulai pembaruan rangkuman');
      else if (res.mulai === false) onNotify(res.alasan || 'Rangkuman belum bisa diperbarui sekarang.');
      else onNotify('AI mulai menyusun rangkuman terbaru. Hasilnya muncul otomatis (beberapa menit).');
      await muat();
    } catch (_e) {
      onNotify('Gagal memulai pembaruan rangkuman');
    } finally {
      setMemulai(false);
    }
  };

  const bukaChat = (p: IPerhatian) => {
    setOpen(false);
    if (!onOpenChat(p.id_ecommerce, p.msg_id)) {
      onSearchBuyer(p.pembeli);
      onNotify('Percakapan ini tidak ada di daftar terbaru; dicarikan lewat nama pembeli.');
    }
  };

  if (loading && !data) return <View style={styles.skeleton} />;
  // Fitur belum tersedia di database tenant / server lama / gagal dimuat: jangan ganggu layar chat.
  if (!data || !data.status || !data.tersedia) return null;

  const hari = data.jendela_hari || 3;
  const belumAda = !data.diperbarui_ts;
  const perlu = data.perlu_tindakan || 0;
  const belum = data.belum_dibalas || 0;
  const narasi = (data.narasi || '').split('\n').filter(Boolean);

  return (
    <>
      <TouchableOpacity style={styles.banner} activeOpacity={0.8} onPress={() => setOpen(true)}>
        <Ionicons name="hardware-chip-outline" size={20} color="#4F46E5" />
        <View style={{ flex: 1 }}>
          <View style={styles.row}>
            <Text style={styles.bannerTitle}>Rangkuman AI · {hari} hari terakhir</Text>
            <BetaBadge small />
          </View>
          <Text style={styles.bannerSub} numberOfLines={1}>
            {belumAda
              ? data.berjalan
                ? 'AI sedang menyusun rangkuman pertama (beberapa menit)...'
                : 'Belum ada rangkuman. Ketuk untuk melihat.'
              : `${data.total || 0} percakapan${data.berjalan ? ' · memperbarui...' : ''}`}
          </Text>
        </View>
        {data.berjalan ? <ActivityIndicator size="small" color="#4F46E5" /> : null}
        {!belumAda && perlu > 0 ? (
          <View style={[styles.pill, { backgroundColor: '#EF4444' }]}>
            <Text style={styles.pillText}>{perlu} perlu tindakan</Text>
          </View>
        ) : null}
        {!belumAda && belum > 0 ? (
          <View style={[styles.pill, { backgroundColor: '#F59E0B' }]}>
            <Text style={styles.pillText}>{belum} belum dibalas</Text>
          </View>
        ) : null}
        {!belumAda && perlu === 0 && belum === 0 ? (
          <View style={[styles.pill, { backgroundColor: '#10B981' }]}>
            <Text style={styles.pillText}>Aman</Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setOpen(false)} />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={styles.sheetHeader}>
              <Ionicons name="hardware-chip-outline" size={22} color="#4F46E5" />
              <View style={{ flex: 1 }}>
                <View style={styles.row}>
                  <Text style={styles.sheetTitle}>Rangkuman AI chat {hari} hari</Text>
                  <BetaBadge />
                </View>
                <Text style={styles.sheetSub}>
                  {data.diperbarui_ts ? `Diperbarui ${waktuRelatif(data.diperbarui_ts)}` : 'Belum pernah diperbarui'}
                  {data.berjalan ? ' · AI sedang memperbarui...' : ''}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.refreshBtn, (memulai || data.berjalan) && { opacity: 0.5 }]}
                disabled={memulai || !!data.berjalan}
                onPress={perbarui}
              >
                {memulai || data.berjalan ? (
                  <ActivityIndicator size="small" color="#4F46E5" />
                ) : (
                  <Ionicons name="refresh" size={16} color="#4F46E5" />
                )}
                <Text style={styles.refreshText}>Perbarui</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={24} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 14, gap: 14 }} showsVerticalScrollIndicator={false}>
              {belumAda ? (
                <Text style={styles.empty}>
                  {data.berjalan
                    ? 'AI sedang membaca chat 3 hari terakhir dan menyusun rangkuman pertama. Butuh beberapa menit; layar ini terisi otomatis.'
                    : 'Rangkuman belum tersedia. Ketuk Perbarui untuk menyusunnya.'}
                </Text>
              ) : (
                <>
                  {narasi.length > 0 && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Yang perlu Anda ketahui</Text>
                      {narasi.map((l, i) => (
                        <View key={i} style={styles.bulletRow}>
                          <Text style={styles.bullet}>•</Text>
                          <Text style={styles.bulletText}>{l.replace(/^-\s*/, '')}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  <View style={styles.chipWrap}>
                    <View style={styles.chip}>
                      <Text style={styles.chipText}>{data.total || 0} percakapan</Text>
                    </View>
                    <View style={[styles.chip, { backgroundColor: '#FEE2E2' }]}>
                      <Text style={[styles.chipText, { color: '#B91C1C' }]}>{perlu} perlu tindakan</Text>
                    </View>
                    <View style={[styles.chip, { backgroundColor: '#FEF3C7' }]}>
                      <Text style={[styles.chipText, { color: '#B45309' }]}>{belum} belum dibalas</Text>
                    </View>
                    {(data.kategori || [])
                      .filter((k) => k.jumlah > 0)
                      .map((k) => (
                        <View key={k.kategori} style={styles.chip}>
                          <Text style={styles.chipText}>
                            {k.label}: {k.jumlah}
                          </Text>
                        </View>
                      ))}
                  </View>

                  <View>
                    <Text style={styles.sectionTitle}>Perlu perhatian ({(data.perhatian || []).length})</Text>
                    {(data.perhatian || []).length === 0 ? (
                      <View style={[styles.card, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                        <Text style={{ color: '#047857', fontSize: 13 }}>Tidak ada komplain atau masalah yang belum selesai.</Text>
                      </View>
                    ) : (
                      (data.perhatian || []).map((p) => {
                        const c = warna(p.tingkat);
                        return (
                          <TouchableOpacity
                            key={`${p.id_ecommerce}:${p.msg_id}`}
                            style={[styles.card, { marginBottom: 8 }]}
                            activeOpacity={0.7}
                            onPress={() => bukaChat(p)}
                          >
                            <View style={styles.rowWrap}>
                              <View style={[styles.tag, { backgroundColor: c.bg }]}>
                                <Text style={[styles.tagText, { color: c.fg }]}>
                                  {p.label} · {p.tingkat}
                                </Text>
                              </View>
                              {p.belum_dibalas ? (
                                <View style={[styles.tag, { backgroundColor: '#FEF3C7' }]}>
                                  <Text style={[styles.tagText, { color: '#B45309' }]}>belum dibalas</Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={styles.itemName}>
                              {p.pembeli || '(tanpa nama)'} <Text style={styles.itemShop}>· {p.toko}</Text>
                            </Text>
                            <Text style={styles.itemText}>{p.ringkas || '-'}</Text>
                            <Text style={styles.itemMeta}>
                              {p.produk ? `${p.produk} · ` : ''}
                              {moment.unix(p.last_ts).format('DD MMM HH:mm')}
                            </Text>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </View>

                  {(data.produk || []).length > 0 && (
                    <View>
                      <Text style={styles.sectionTitle}>Produk yang dikeluhkan</Text>
                      <View style={styles.card}>
                        {(data.produk || []).map((p) => {
                          const c = warna(p.tingkat);
                          return (
                            <View key={p.produk} style={styles.listRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.itemText} numberOfLines={2}>
                                  {p.produk}
                                </Text>
                                <Text style={styles.itemMeta}>{p.kategori.join(', ')}</Text>
                              </View>
                              <View style={[styles.tag, { backgroundColor: c.bg }]}>
                                <Text style={[styles.tagText, { color: c.fg }]}>{p.jumlah}x</Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  {(data.toko || []).length > 0 && (
                    <View>
                      <Text style={styles.sectionTitle}>Per toko</Text>
                      <View style={styles.card}>
                        {(data.toko || []).map((t) => (
                          <View key={t.id_ecommerce} style={styles.listRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemText} numberOfLines={1}>
                                {t.toko}
                              </Text>
                              <Text style={styles.itemMeta}>{t.total} chat</Text>
                            </View>
                            <View style={[styles.tag, { backgroundColor: t.masalah > 0 ? '#FEE2E2' : '#F3F4F6' }]}>
                              <Text style={[styles.tagText, { color: t.masalah > 0 ? '#B91C1C' : '#6B7280' }]}>{t.masalah} masalah</Text>
                            </View>
                            <View style={[styles.tag, { backgroundColor: t.belum_dibalas > 0 ? '#FEF3C7' : '#F3F4F6', marginLeft: 6 }]}>
                              <Text style={[styles.tagText, { color: t.belum_dibalas > 0 ? '#B45309' : '#6B7280' }]}>
                                {t.belum_dibalas} belum dibalas
                              </Text>
                            </View>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}

                  {(data.tertunda || 0) > 0 && (
                    <Text style={styles.footnote}>{data.tertunda} percakapan menunggu giliran dianalisis AI (dilanjutkan pada pembaruan berikutnya).</Text>
                  )}
                  {data.catatan ? (
                    <View style={[styles.card, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                      <Text style={{ color: '#92400E', fontSize: 12 }}>{data.catatan}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.footnote}>
                    Rangkuman disusun otomatis oleh AI dari chat pembeli dan bisa keliru; periksa percakapan aslinya sebelum bertindak. Chat tidak ditandai terbaca oleh AI.
                  </Text>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  skeleton: { height: 44, marginHorizontal: 12, marginTop: 8, borderRadius: 12, backgroundColor: '#EEF2FF' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    backgroundColor: '#EEF2FF',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowWrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  bannerTitle: { fontSize: 12, fontWeight: '700', color: '#4338CA' },
  bannerSub: { fontSize: 11, color: '#4B5563', marginTop: 1 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: '#F9FAFB', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '92%' },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: '#111827' },
  sheetSub: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  refreshText: { fontSize: 12, color: '#4F46E5', fontWeight: '600' },
  empty: { textAlign: 'center', color: '#6B7280', fontSize: 13, paddingVertical: 24 },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', padding: 10 },
  cardTitle: { fontSize: 13, fontWeight: '700', color: '#4338CA', marginBottom: 4 },
  bulletRow: { flexDirection: 'row', gap: 6, marginTop: 2 },
  bullet: { color: '#818CF8', fontSize: 13 },
  bulletText: { flex: 1, color: '#1F2937', fontSize: 13, lineHeight: 18 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  chipText: { fontSize: 11, color: '#374151' },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: '#374151', marginBottom: 6 },
  tag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  tagText: { fontSize: 10, fontWeight: '700' },
  itemName: { fontSize: 13, fontWeight: '700', color: '#111827' },
  itemShop: { fontWeight: '400', color: '#6B7280' },
  itemText: { fontSize: 13, color: '#1F2937', marginTop: 2 },
  itemMeta: { fontSize: 11, color: '#9CA3AF', marginTop: 2 },
  listRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB' },
  footnote: { fontSize: 11, color: '#9CA3AF' },
});
