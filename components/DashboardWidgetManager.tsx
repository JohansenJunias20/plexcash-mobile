import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, Platform, StatusBar, TouchableOpacity, ScrollView, Switch, TextInput, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { CatalogItem, LayoutItem, defaultConfigFor } from '../services/dashboardWidgets';

interface Props {
  visible: boolean;
  catalog: CatalogItem[];
  layout: LayoutItem[];
  persisted: boolean;
  onClose: () => void;
  onSave: (items: LayoutItem[]) => Promise<{ ok: boolean; reason?: string }>;
}

/**
 * Pasang / lepas / urutkan widget dashboard dan atur pengaturan tiap widget.
 * Widget yang tidak tersedia di mobile (platforms tanpa 'mobile') tidak ditampilkan, tetapi tetap
 * dipertahankan di layout yang disimpan supaya susunan di web tidak hilang.
 */
export default function DashboardWidgetManager({ visible, catalog, layout, persisted, onClose, onSave }: Props) {
  const [items, setItems] = useState<LayoutItem[]>(layout);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setItems(layout.map((l) => ({ id: l.id, config: { ...l.config } })));
      setErr(null);
    }
  }, [visible]);

  const byId = (id: string) => catalog.find((c) => c.id === id);
  const onMobile = (id: string) => !!byId(id)?.platforms.includes('mobile');
  const active = items.filter((i) => onMobile(i.id));
  const available = catalog.filter((c) => c.platforms.includes('mobile') && !items.some((i) => i.id === c.id));

  const add = (def: CatalogItem) => setItems((prev) => [...prev, { id: def.id, config: defaultConfigFor(def) }]);
  const remove = (id: string) => setItems((prev) => prev.filter((i) => i.id !== id));
  const move = (id: string, dir: -1 | 1) =>
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      let j = idx + dir;
      // lompati widget khusus web agar tidak "menghalangi" pergeseran
      while (j >= 0 && j < prev.length && !onMobile(prev[j].id)) j += dir;
      if (idx < 0 || j < 0 || j >= prev.length) return prev;
      const next = prev.slice();
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
  const setCfg = (id: string, key: string, value: any) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, config: { ...i.config, [key]: value } } : i)));

  const save = async () => {
    setSaving(true);
    setErr(null);
    const r = await onSave(items);
    setSaving(false);
    if (!r.ok) setErr(r.reason || 'Gagal menyimpan');
  };

  // SafeAreaView native sering memberi inset 0 di dalam <Modal> iOS, sehingga header (tombol Simpan) tertimpa status bar & tak bisa diketuk.
  // Pakai inset dari provider root + fallback minimum supaya header selalu berada di bawah status bar.
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === 'ios' ? 47 : StatusBar.currentHeight || 0);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={saving ? undefined : onClose}>
      <View style={[styles.container, { paddingTop: topInset, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} disabled={saving} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={26} color="#4B5563" />
          </TouchableOpacity>
          <Text style={styles.title}>Atur Widget</Text>
          <TouchableOpacity onPress={save} disabled={saving} style={styles.saveBtn}>
            {saving ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.saveText}>Simpan</Text>}
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {!persisted && (
            <View style={styles.warn}>
              <Text style={styles.warnText}>Penyimpanan susunan belum tersedia di database ini, perubahan tidak akan tersimpan sampai migrasi dijalankan.</Text>
            </View>
          )}
          {err && (
            <View style={[styles.warn, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}>
              <Text style={[styles.warnText, { color: '#991B1B' }]}>{err}</Text>
            </View>
          )}

          <Text style={styles.section}>TERPASANG ({active.length})</Text>
          {active.length === 0 && <Text style={styles.empty}>Belum ada widget terpasang.</Text>}
          {active.map((it, idx) => {
            const def = byId(it.id)!;
            return (
              <View key={it.id} style={styles.card}>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{def.title}</Text>
                    <Text style={styles.cardDesc}>{def.description}</Text>
                  </View>
                  <TouchableOpacity disabled={idx === 0} onPress={() => move(it.id, -1)} style={styles.iconBtn}>
                    <Ionicons name="arrow-up" size={20} color={idx === 0 ? '#D1D5DB' : '#374151'} />
                  </TouchableOpacity>
                  <TouchableOpacity disabled={idx === active.length - 1} onPress={() => move(it.id, 1)} style={styles.iconBtn}>
                    <Ionicons name="arrow-down" size={20} color={idx === active.length - 1 ? '#D1D5DB' : '#374151'} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => remove(it.id)} style={styles.iconBtn}>
                    <Ionicons name="remove-circle-outline" size={22} color="#DC2626" />
                  </TouchableOpacity>
                </View>

                {(def.settings || []).map((s) => {
                  const val = it.config[s.key] ?? s.default;
                  if (s.type === 'boolean') {
                    return (
                      <View key={s.key} style={styles.settingRow}>
                        <Text style={styles.settingLabel}>{s.label}</Text>
                        <Switch value={!!val} onValueChange={(v) => setCfg(it.id, s.key, v)} trackColor={{ true: '#FCD34D', false: '#E5E7EB' }} thumbColor={val ? '#D97706' : '#F9FAFB'} />
                      </View>
                    );
                  }
                  if (s.type === 'number') {
                    return (
                      <View key={s.key} style={styles.settingRow}>
                        <Text style={styles.settingLabel}>{s.label}</Text>
                        <TextInput
                          style={styles.numInput}
                          keyboardType="numeric"
                          value={String(val)}
                          onChangeText={(t) => {
                            const n = Number(t.replace(/[^0-9-]/g, ''));
                            setCfg(it.id, s.key, t === '' || !Number.isFinite(n) ? s.default : n);
                          }}
                        />
                      </View>
                    );
                  }
                  return (
                    <View key={s.key} style={{ marginTop: 10 }}>
                      <Text style={styles.settingLabel}>{s.label}</Text>
                      <View style={styles.chips}>
                        {(s.options || []).map((o) => {
                          const sel = String(o.value) === String(val);
                          return (
                            <TouchableOpacity key={String(o.value)} onPress={() => setCfg(it.id, s.key, o.value)} style={[styles.chip, sel && styles.chipSel]}>
                              <Text style={[styles.chipText, sel && styles.chipTextSel]}>{o.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>
            );
          })}

          <Text style={[styles.section, { marginTop: 24 }]}>TERSEDIA ({available.length})</Text>
          {available.length === 0 && <Text style={styles.empty}>Semua widget sudah terpasang.</Text>}
          {available.map((def) => (
            <View key={def.id} style={[styles.card, { backgroundColor: '#F9FAFB' }]}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{def.title}</Text>
                  <Text style={styles.cardDesc}>{def.description}</Text>
                </View>
                <TouchableOpacity onPress={() => add(def)} style={styles.addBtn}>
                  <Ionicons name="add-circle-outline" size={18} color="#B45309" />
                  <Text style={styles.addText}>Pasang</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  title: { fontSize: 18, fontWeight: '700', color: '#1F2937' },
  saveBtn: { backgroundColor: '#D97706', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, minWidth: 80, alignItems: 'center' },
  saveText: { color: '#FFF', fontWeight: '700' },
  section: { fontSize: 12, fontWeight: '800', color: '#6B7280', letterSpacing: 0.5, marginBottom: 8 },
  empty: { color: '#9CA3AF', fontSize: 13, paddingVertical: 8 },
  card: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, padding: 12, marginBottom: 10, backgroundColor: '#FFF' },
  row: { flexDirection: 'row', alignItems: 'center' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#111827' },
  cardDesc: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  iconBtn: { padding: 6 },
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 12 },
  settingLabel: { flex: 1, fontSize: 13, color: '#374151' },
  numInput: { borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, minWidth: 100, textAlign: 'right', color: '#111827' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipSel: { backgroundColor: '#FEF3C7', borderColor: '#D97706' },
  chipText: { fontSize: 12, color: '#4B5563' },
  chipTextSel: { color: '#92400E', fontWeight: '700' },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6 },
  addText: { color: '#B45309', fontWeight: '700', fontSize: 13 },
  warn: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  warnText: { color: '#92400E', fontSize: 12 },
});
