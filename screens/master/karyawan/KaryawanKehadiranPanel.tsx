import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Switch } from 'react-native';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

type RuleType = 'minimum_hours' | 'max_checkin_time' | 'min_checkout_time';

interface AttendanceRule {
  id?: number;
  rule_type: RuleType;
  rule_value: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Normalisasi nilai jam dari server ("08:00:00") ke "08:00". */
const toHHmm = (v: string) => (v && v.length >= 5 ? v.slice(0, 5) : v);

/**
 * Tab "Kehadiran": aturan kehadiran per karyawan (paritas dengan website > Karyawan > Jadwal & Gaji > Aturan Kehadiran).
 * Semua aturan yang diaktifkan harus terpenuhi agar hari kerja dihitung valid.
 */
export default function KaryawanKehadiranPanel({ karyawanId, nama }: { karyawanId: number; nama: string }) {
  const { begin, isCurrent } = useRequestGuard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enableMinHours, setEnableMinHours] = useState(false);
  const [enableMaxCheckin, setEnableMaxCheckin] = useState(false);
  const [enableMinCheckout, setEnableMinCheckout] = useState(false);
  const [minHours, setMinHours] = useState('');
  const [maxCheckin, setMaxCheckin] = useState('');
  const [minCheckout, setMinCheckout] = useState('');
  const [hasRules, setHasRules] = useState(false);

  const load = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    try {
      const res = await ApiService.authenticatedRequest(`/api/karyawan/attendance-rules/${karyawanId}`);
      if (!isCurrent(requestId)) return;
      const rules: AttendanceRule[] = res?.status && Array.isArray(res.data) ? res.data : [];
      const find = (t: RuleType) => rules.find((r) => r.rule_type === t);
      const a = find('minimum_hours');
      const b = find('max_checkin_time');
      const c = find('min_checkout_time');
      setEnableMinHours(!!a);
      setEnableMaxCheckin(!!b);
      setEnableMinCheckout(!!c);
      setMinHours(a?.rule_value ?? '');
      setMaxCheckin(b ? toHHmm(b.rule_value) : '');
      setMinCheckout(c ? toHHmm(c.rule_value) : '');
      setHasRules(rules.length > 0);
    } catch (e) {
      if (!isCurrent(requestId)) return;
      console.error('Gagal memuat aturan kehadiran:', e);
      Alert.alert('Error', 'Gagal memuat aturan kehadiran');
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [karyawanId, begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load]);

  const simpan = async () => {
    const rules: AttendanceRule[] = [];
    if (enableMinHours) {
      if (!minHours || parseFloat(minHours) <= 0) {
        Alert.alert('Validasi', 'Minimum jam kerja harus diisi dengan nilai > 0');
        return;
      }
      rules.push({ rule_type: 'minimum_hours', rule_value: minHours });
    }
    if (enableMaxCheckin) {
      if (!TIME_RE.test(maxCheckin)) {
        Alert.alert('Validasi', 'Maksimal waktu check-in harus diisi (format HH:mm, contoh 08:30)');
        return;
      }
      rules.push({ rule_type: 'max_checkin_time', rule_value: maxCheckin });
    }
    if (enableMinCheckout) {
      if (!TIME_RE.test(minCheckout)) {
        Alert.alert('Validasi', 'Minimal waktu check-out harus diisi (format HH:mm, contoh 17:00)');
        return;
      }
      rules.push({ rule_type: 'min_checkout_time', rule_value: minCheckout });
    }

    try {
      setSaving(true);
      const res = await ApiService.authenticatedRequest('/api/karyawan/attendance-rules', {
        method: 'POST',
        body: JSON.stringify({ karyawan_id: karyawanId, rules }),
      });
      if (res?.status) {
        setHasRules(rules.length > 0);
        Alert.alert('Sukses', 'Aturan kehadiran berhasil disimpan');
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan aturan kehadiran');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const hapusSemua = () => {
    Alert.alert('Hapus Semua Aturan', `Hapus SEMUA aturan kehadiran untuk ${nama}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus Semua',
        style: 'destructive',
        onPress: async () => {
          try {
            setSaving(true);
            const res = await ApiService.authenticatedRequest(`/api/karyawan/attendance-rules/${karyawanId}`, { method: 'DELETE' });
            if (res?.status) {
              Alert.alert('Sukses', 'Semua aturan kehadiran berhasil dihapus');
              load();
            } else {
              Alert.alert('Gagal', res?.reason || 'Gagal menghapus aturan kehadiran');
            }
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Terjadi kesalahan saat menghapus');
          } finally {
            setSaving(false);
          }
        },
      },
    ]);
  };

  if (loading) return <ActivityIndicator style={{ marginTop: 30 }} color="#f59e0b" />;

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Aturan Kehadiran</Text>
      <Text style={styles.hint}>
        Pilih aturan yang ingin diterapkan. Semua aturan yang diaktifkan harus dipenuhi agar hari kerja dihitung valid.
        Absen wajah yang tidak sesuai aturan tidak langsung tercatat, tetapi masuk antrean review supervisor.
      </Text>

      <View style={styles.rule}>
        <View style={styles.ruleHead}>
          <Text style={styles.ruleTitle}>Minimum Jam Kerja</Text>
          <Switch value={enableMinHours} onValueChange={setEnableMinHours} trackColor={{ true: '#fde68a' }} thumbColor={enableMinHours ? '#f59e0b' : '#f4f3f4'} />
        </View>
        {enableMinHours ? (
          <>
            <TextInput style={styles.input} value={minHours} onChangeText={(v) => setMinHours(v.replace(',', '.').replace(/[^0-9.]/g, ''))} placeholder="8" keyboardType="decimal-pad" />
            <Text style={styles.hint}>Contoh: 8 (untuk 8 jam kerja per hari)</Text>
          </>
        ) : null}
      </View>

      <View style={styles.rule}>
        <View style={styles.ruleHead}>
          <Text style={styles.ruleTitle}>Maksimal Waktu Check-In</Text>
          <Switch value={enableMaxCheckin} onValueChange={setEnableMaxCheckin} trackColor={{ true: '#fde68a' }} thumbColor={enableMaxCheckin ? '#f59e0b' : '#f4f3f4'} />
        </View>
        {enableMaxCheckin ? (
          <>
            <TextInput style={styles.input} value={maxCheckin} onChangeText={setMaxCheckin} placeholder="08:30" keyboardType="numbers-and-punctuation" maxLength={5} />
            <Text style={styles.hint}>Jika karyawan check-in setelah waktu ini (HH:mm), hari tersebut tidak dihitung</Text>
          </>
        ) : null}
      </View>

      <View style={styles.rule}>
        <View style={styles.ruleHead}>
          <Text style={styles.ruleTitle}>Minimal Waktu Check-Out</Text>
          <Switch value={enableMinCheckout} onValueChange={setEnableMinCheckout} trackColor={{ true: '#fde68a' }} thumbColor={enableMinCheckout ? '#f59e0b' : '#f4f3f4'} />
        </View>
        {enableMinCheckout ? (
          <>
            <TextInput style={styles.input} value={minCheckout} onChangeText={setMinCheckout} placeholder="17:00" keyboardType="numbers-and-punctuation" maxLength={5} />
            <Text style={styles.hint}>Jika karyawan check-out sebelum waktu ini (HH:mm), hari tersebut tidak dihitung</Text>
          </>
        ) : null}
      </View>

      <TouchableOpacity style={[styles.submitBtn, saving && styles.disabled]} disabled={saving} onPress={simpan}>
        {saving ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.submitText}>Simpan Aturan Kehadiran</Text>}
      </TouchableOpacity>
      {hasRules ? (
        <TouchableOpacity style={[styles.deleteBtn, saving && styles.disabled]} disabled={saving} onPress={hapusSemua}>
          <Text style={styles.deleteText}>Hapus Semua Aturan</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 6 },
  hint: { fontSize: 11, color: '#6b7280', marginTop: 4 },
  rule: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, padding: 12, marginTop: 12 },
  ruleHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ruleTitle: { fontSize: 14, fontWeight: '700', color: '#111827', flex: 1 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#111827', backgroundColor: '#fff', marginTop: 10 },
  submitBtn: { backgroundColor: '#f59e0b', borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 16 },
  submitText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  deleteBtn: { borderWidth: 1, borderColor: '#dc2626', borderRadius: 8, paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  deleteText: { color: '#dc2626', fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
