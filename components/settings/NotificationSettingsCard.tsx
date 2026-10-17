import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Switch, StyleSheet, ActivityIndicator, Alert, Linking, TouchableOpacity } from 'react-native';
import * as Notifications from 'expo-notifications';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';

type Key = 'order' | 'chat';

/**
 * Pengaturan notifikasi push per perangkat: Pesanan dan Chat bisa diaktifkan terpisah.
 * Disimpan langsung di server saat toggle diubah (bukan lewat tombol Simpan layar Setting),
 * karena server yang memutuskan perangkat mana yang dikirimi push.
 */
const NotificationSettingsCard = () => {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [values, setValues] = useState<Record<Key, boolean>>({ order: true, chat: true });
  const [saving, setSaving] = useState<Record<Key, boolean>>({ order: false, chat: false });
  const [permissionDenied, setPermissionDenied] = useState(false);
  const { begin, isCurrent } = useRequestGuard();

  const load = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    setLoadFailed(false);
    try {
      const [res, perm] = await Promise.all([
        ApiService.getNotificationSettings(),
        Notifications.getPermissionsAsync().catch(() => null),
      ]);
      if (!isCurrent(requestId)) return;
      setValues({ order: res.order, chat: res.chat });
      setLoadFailed(!res.success);
      setPermissionDenied(!!perm && perm.status !== 'granted');
    } catch {
      if (isCurrent(requestId)) setLoadFailed(true);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (key: Key, next: boolean) => {
    const previous = values[key];
    setValues((v) => ({ ...v, [key]: next }));
    setSaving((s) => ({ ...s, [key]: true }));
    const res = await ApiService.updateNotificationSettings({ [key]: next });
    setSaving((s) => ({ ...s, [key]: false }));
    if (!res.success) {
      // Kembalikan ke nilai sebelumnya hanya bila belum diubah lagi oleh toggle yang lebih baru
      setValues((v) => (v[key] === next ? { ...v, [key]: previous } : v));
      Alert.alert('Gagal', res.message || 'Pengaturan notifikasi belum berhasil disimpan.');
    }
  };

  const rows: { key: Key; label: string; hint: string }[] = [
    { key: 'order', label: 'Notifikasi Pesanan', hint: 'Pesanan baru masuk dari marketplace atau POS.' },
    { key: 'chat', label: 'Notifikasi Chat', hint: 'Pesan chat baru dari pembeli.' },
  ];

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Notifikasi</Text>
      <Text style={styles.hint}>Berlaku untuk perangkat ini saja.</Text>

      {permissionDenied && (
        <TouchableOpacity style={styles.warn} onPress={() => Linking.openSettings()}>
          <Text style={styles.warnText}>
            Izin notifikasi dimatikan di pengaturan HP. Ketuk untuk membuka pengaturan sistem.
          </Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <ActivityIndicator color="#f59e0b" style={{ marginVertical: 12 }} />
      ) : (
        <>
          {loadFailed && (
            <TouchableOpacity onPress={load}>
              <Text style={styles.warnText}>Pengaturan belum berhasil dimuat. Ketuk untuk coba lagi.</Text>
            </TouchableOpacity>
          )}
          {rows.map((r) => (
            <View key={r.key} style={styles.row}>
              <View style={styles.left}>
                <Text style={styles.label}>{r.label}</Text>
                <Text style={styles.hint}>{r.hint}</Text>
              </View>
              <Switch
                value={values[r.key]}
                disabled={saving[r.key] || loadFailed}
                onValueChange={(next) => toggle(r.key, next)}
                trackColor={{ false: '#ddd', true: '#f59e0b' }}
              />
            </View>
          ))}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { backgroundColor: 'white', borderRadius: 12, padding: 16, marginBottom: 12 },
  cardTitle: { fontSize: 16, fontWeight: 'bold', color: '#333', marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  left: { flex: 1, paddingRight: 12 },
  label: { fontSize: 14, color: '#333', fontWeight: '500' },
  hint: { fontSize: 12, color: '#999', marginTop: 2 },
  warn: { backgroundColor: '#fef3c7', borderRadius: 8, padding: 10, marginTop: 8 },
  warnText: { fontSize: 12, color: '#b45309', marginTop: 4 },
});

export default NotificationSettingsCard;
