import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { showMessage } from 'react-native-flash-message';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';

/**
 * Balas Otomatis Chat dengan AI (BETA) — paritas dengan tab "Balas Otomatis AI" di website (menu Chat).
 * Endpoint: GET /get/ecommerce/chat/ai-reply, POST /update/ecommerce/chat/ai-reply,
 * POST /insert/ecommerce/chat/ai-reply/test.
 */

interface IShopCfg {
  id: number;
  name: string;
  platform: string;
  enabled: boolean;
  aturan: string;
  /** Saran balasan AI di layar chat (bawaan aktif). */
  saran?: boolean;
}

interface Props {
  visible: boolean;
  onClose: () => void;
}

export const BetaBadge = ({ small }: { small?: boolean }) => (
  <View style={[styles.beta, small && styles.betaSmall]}>
    <Text style={[styles.betaText, small && styles.betaTextSmall]}>BETA</Text>
  </View>
);

export default function ChatAutoReplyAIModal({ visible, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [available, setAvailable] = useState(true);
  const [saranAvailable, setSaranAvailable] = useState(false);
  const [model, setModel] = useState('');
  const [globalAturan, setGlobalAturan] = useState('');
  const [shops, setShops] = useState<IShopCfg[]>([]);
  const [dirty, setDirty] = useState(false);
  const [testMsg, setTestMsg] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ reply: string | null; dibalas: boolean; catatan?: string } | null>(null);
  // Alasan aturan ditolak pemeriksa SOP (daftar masalah terlalu panjang untuk toast).
  const [saveError, setSaveError] = useState<string | null>(null);

  // Anti respons usang (AGENTS.md #35)
  const loadGuard = useRequestGuard();
  const testGuard = useRequestGuard();

  const load = useCallback(async () => {
    const requestId = loadGuard.begin();
    setLoading(true);
    try {
      const res = await ApiService.authenticatedRequest('/get/ecommerce/chat/ai-reply', { method: 'GET' });
      if (!loadGuard.isCurrent(requestId)) return;
      if (!res?.status) {
        showMessage({ message: res?.reason || 'Gagal memuat pengaturan', type: 'danger' });
        return;
      }
      setAvailable(res.available !== false);
      setSaranAvailable(!!res.saran_available);
      setModel(res.model || '');
      setGlobalAturan(res.global_aturan || '');
      setShops(res.shops || []);
      setDirty(false);
    } catch (e: any) {
      if (loadGuard.isCurrent(requestId)) showMessage({ message: e?.message || 'Gagal memuat pengaturan', type: 'danger' });
    } finally {
      if (loadGuard.isCurrent(requestId)) setLoading(false);
    }
  }, [loadGuard]);

  useEffect(() => {
    if (visible) {
      setTestResult(null);
      load();
    } else {
      loadGuard.invalidate();
      testGuard.invalidate();
    }
  }, [visible, load, loadGuard, testGuard]);

  const anyActive = shops.some((s) => s.enabled);

  const updateShop = (id: number, patch: Partial<IShopCfg>) => {
    setShops((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    setDirty(true);
  };

  const save = async () => {
    setSaveError(null);
    setSaving(true);
    try {
      const res = await ApiService.authenticatedRequest('/update/ecommerce/chat/ai-reply', {
        method: 'POST',
        body: JSON.stringify({
          global_aturan: globalAturan,
          shops: shops.map((s) => ({
            id_ecommerce: s.id,
            enabled: s.enabled,
            aturan: s.aturan,
            ...(saranAvailable ? { saran: !!s.saran } : {}),
          })),
        }),
      });
      if (res?.status) {
        setDirty(false);
        showMessage({ message: 'Pengaturan Balas Otomatis AI disimpan', type: 'success' });
      } else if (res?.masalah) {
        setSaveError(res.reason);
        showMessage({ message: 'Aturan tidak disimpan: ada bagian yang tidak sesuai SOP', type: 'danger' });
      } else {
        showMessage({ message: 'Gagal menyimpan', description: res?.reason, type: 'danger' });
      }
    } catch (e: any) {
      showMessage({ message: e?.message || 'Gagal menyimpan', type: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    const requestId = testGuard.begin();
    setTesting(true);
    setTestResult(null);
    try {
      const res = await ApiService.authenticatedRequest('/insert/ecommerce/chat/ai-reply/test', {
        method: 'POST',
        body: JSON.stringify({
          aturan: globalAturan || shops.find((s) => s.enabled && s.aturan)?.aturan || '',
          pesan: testMsg,
        }),
      });
      if (!testGuard.isCurrent(requestId)) return;
      if (res?.status) setTestResult({ reply: res.reply, dibalas: !!res.dibalas, catatan: res.catatan });
      else if (res?.masalah) setSaveError(res.reason);
      else showMessage({ message: res?.reason || 'Uji gagal', type: 'danger' });
    } catch (e: any) {
      if (testGuard.isCurrent(requestId)) showMessage({ message: e?.message || 'AI tidak dapat dihubungi', type: 'danger' });
    } finally {
      if (testGuard.isCurrent(requestId)) setTesting(false);
    }
  };

  const canTest = !testing && !!testMsg.trim() && !!(globalAturan.trim() || shops.some((s) => s.enabled && s.aturan.trim()));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <Ionicons name="hardware-chip-outline" size={22} color="#4F46E5" />
              <Text style={styles.headerTitle}>Balas Otomatis AI</Text>
              <BetaBadge />
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={24} color="#6B7280" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color="#4F46E5" />
            </View>
          ) : (
            <ScrollView style={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <View style={styles.infoBox}>
                <Text style={styles.infoText}>
                  Setiap ada chat baru, AI ({model || 'Gemma'}, gratis di komputer sendiri) membaca aturan Anda lalu membalas
                  pembeli. Jika pertanyaan tidak bisa dijawab dari aturan, atau soal komplain/refund/pembatalan, AI tidak
                  membalas dan chat dibiarkan untuk admin. AI berhenti bila admin sudah membalas (maks 5 balasan per
                  pembeli per hari). Fitur ini masih Beta — pantau balasannya.
                  {saranAvailable
                    ? '\n\nSaran balasan (bawaan aktif): saat Anda membuka chat yang belum dibalas, AI menyiapkan draf jawaban di atas kotak ketik, termasuk rekomendasi variasi dari produk yang dikirim pembeli. Ketuk saran untuk memasukkannya ke kotak ketik; Anda tetap yang mengirim.'
                    : ''}
                </Text>
              </View>

              {!available ? (
                <View style={styles.warnBox}>
                  <Text style={styles.warnText}>Fitur ini belum tersedia di database Anda (menunggu pembaruan sistem).</Text>
                </View>
              ) : (
                <>
                  <Text style={styles.label}>Aktifkan per toko</Text>
                  <View style={styles.card}>
                    {shops.length === 0 && <Text style={styles.muted}>Belum ada toko yang tersambung.</Text>}
                    {shops.map((s) => (
                      <View key={s.id} style={styles.shopRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.shopName} numberOfLines={1}>{s.name}</Text>
                          <Text style={styles.muted}>{s.platform}</Text>
                        </View>
                        {saranAvailable && (
                          <View style={styles.switchCol}>
                            <Text style={styles.switchLabel}>Saran</Text>
                            <Switch
                              value={!!s.saran}
                              onValueChange={(v) => updateShop(s.id, { saran: v })}
                              trackColor={{ true: '#818CF8', false: '#D1D5DB' }}
                              thumbColor={s.saran ? '#4F46E5' : '#F3F4F6'}
                            />
                          </View>
                        )}
                        <View style={styles.switchCol}>
                          <Text style={styles.switchLabel}>Otomatis</Text>
                          <Switch
                            value={s.enabled}
                            onValueChange={(v) => updateShop(s.id, { enabled: v })}
                            trackColor={{ true: '#818CF8', false: '#D1D5DB' }}
                            thumbColor={s.enabled ? '#4F46E5' : '#F3F4F6'}
                          />
                        </View>
                      </View>
                    ))}
                  </View>

                  {anyActive ? (
                    <>
                      <Text style={styles.label}>Aturan umum (semua toko yang aktif)</Text>
                      <TextInput
                        style={styles.rules}
                        multiline
                        textAlignVertical="top"
                        value={globalAturan}
                        maxLength={6000}
                        onChangeText={(t) => { setGlobalAturan(t); setDirty(true); }}
                        placeholder={'Contoh:\n- Jam operasional 08.00-17.00 WIB.\n- Semua barang ready stock.\n- Pesanan sebelum jam 15.00 dikirim hari itu juga.\n- Jangan membahas nego harga/refund; serahkan ke admin.'}
                        placeholderTextColor="#9CA3AF"
                      />
                      <Text style={styles.muted}>{globalAturan.length}/6000 karakter. Aturan khusus per toko tersedia di website.</Text>

                      <Text style={[styles.label, { marginTop: 14 }]}>Coba aturan (tidak mengirim ke pembeli)</Text>
                      <View style={styles.testRow}>
                        <TextInput
                          style={styles.testInput}
                          value={testMsg}
                          onChangeText={setTestMsg}
                          placeholder='Contoh: "kak ini ready stock?"'
                          placeholderTextColor="#9CA3AF"
                        />
                        <TouchableOpacity style={[styles.testBtn, !canTest && styles.btnDisabled]} disabled={!canTest} onPress={runTest}>
                          {testing ? <ActivityIndicator size="small" color="#4F46E5" /> : <Text style={styles.testBtnText}>Coba</Text>}
                        </TouchableOpacity>
                      </View>
                      {testResult && (
                        testResult.dibalas ? (
                          <View style={styles.replyBox}><Text style={styles.replyText}>{testResult.reply}</Text></View>
                        ) : (
                          <View style={styles.warnBox}><Text style={styles.warnText}>{testResult.catatan || 'AI memilih tidak membalas (diserahkan ke admin).'}</Text></View>
                        )
                      )}
                    </>
                  ) : (
                    <View style={styles.warnBox}>
                      <Text style={styles.warnText}>Aktifkan minimal satu toko untuk mulai menulis aturan.</Text>
                    </View>
                  )}

                  {!!saveError && (
                    <TouchableOpacity activeOpacity={0.8} onPress={() => setSaveError(null)} style={styles.errBox}>
                      <Text style={styles.errText}>{saveError}</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity style={[styles.saveBtn, (!dirty || saving) && styles.btnDisabled]} disabled={!dirty || saving} onPress={save}>
                    {saving ? <ActivityIndicator color="#FFF" /> : <Text style={styles.saveBtnText}>Simpan</Text>}
                  </TouchableOpacity>
                </>
              )}
              <View style={{ height: 24 }} />
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    minHeight: 420,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#111827' },
  center: { paddingVertical: 60, alignItems: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 12 },
  infoBox: { backgroundColor: '#EEF2FF', borderRadius: 10, padding: 10, marginBottom: 12 },
  infoText: { fontSize: 12, color: '#3730A3', lineHeight: 17 },
  warnBox: { backgroundColor: '#FFFBEB', borderRadius: 10, padding: 10, marginTop: 8 },
  warnText: { fontSize: 12, color: '#92400E' },
  errBox: { backgroundColor: '#FEF2F2', borderRadius: 10, padding: 10, marginTop: 8, borderWidth: 1, borderColor: '#FECACA' },
  errText: { fontSize: 12, color: '#991B1B' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6, marginTop: 4 },
  card: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, paddingHorizontal: 12 },
  shopRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB' },
  shopName: { fontSize: 14, color: '#111827', fontWeight: '500' },
  switchCol: { alignItems: 'center', marginLeft: 6 },
  switchLabel: { fontSize: 10, color: '#6B7280' },
  muted: { fontSize: 11, color: '#6B7280', paddingVertical: 4 },
  rules: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    padding: 10,
    minHeight: 150,
    fontSize: 13,
    color: '#111827',
  },
  testRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  testInput: { flex: 1, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, color: '#111827' },
  testBtn: { borderWidth: 1, borderColor: '#4F46E5', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 9, minWidth: 64, alignItems: 'center' },
  testBtnText: { color: '#4F46E5', fontWeight: '600' },
  replyBox: { backgroundColor: '#F9FAFB', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, padding: 10, marginTop: 8 },
  replyText: { fontSize: 13, color: '#111827' },
  saveBtn: { backgroundColor: '#4F46E5', borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 16 },
  saveBtnText: { color: '#FFF', fontWeight: '700', fontSize: 15 },
  btnDisabled: { opacity: 0.45 },
  beta: { backgroundColor: '#F59E0B', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  betaSmall: { paddingHorizontal: 3, paddingVertical: 1, borderRadius: 4 },
  betaText: { color: '#FFF', fontWeight: '800', fontSize: 10, letterSpacing: 0.5 },
  betaTextSmall: { fontSize: 7 },
});
