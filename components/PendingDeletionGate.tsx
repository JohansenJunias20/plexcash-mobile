import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import moment from 'moment';
import ApiService from '../services/api';
import { useAuth } from '../context/AuthContext';
import { reloadApp } from '../services/versionCheck';
import {
  PendingDeletionInfo,
  clearAccountPendingDeletion,
  subscribeAccountPendingDeletion,
} from '../services/accountDeletionEvents';

/**
 * Dialog yang muncul bila toko sedang dalam masa tenggang penghapusan akun (server membalas 403 ACCOUNT_PENDING_DELETION).
 * Pemilik dapat membatalkan penghapusan; staf hanya bisa keluar.
 */
export default function PendingDeletionGate(): React.JSX.Element | null {
  const { signOut } = useAuth();
  const [info, setInfo] = useState<PendingDeletionInfo | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeAccountPendingDeletion(setInfo), []);

  if (!info) return null;

  const keluar = async () => {
    clearAccountPendingDeletion();
    setInfo(null);
    try {
      await signOut();
    } catch {
      /* diabaikan */
    }
  };

  const batalkan = async () => {
    setBusy(true);
    try {
      const res = await ApiService.authenticatedRequest('/api/account/deletion/cancel', { method: 'POST' });
      if (res?.status) {
        clearAccountPendingDeletion();
        setInfo(null);
        Alert.alert('Penghapusan dibatalkan', 'Akun Anda aktif kembali.');
        try {
          await reloadApp();
        } catch {
          /* layar akan memuat ulang data saat dibuka lagi */
        }
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal membatalkan penghapusan akun.');
      }
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Gagal membatalkan penghapusan akun.');
    } finally {
      setBusy(false);
    }
  };

  const tanggal = moment(info.purge_at).format('DD MMMM YYYY');

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.bg}>
        <View style={styles.card}>
          <Text style={styles.title}>{info.is_owner ? 'Akun dijadwalkan untuk dihapus' : 'Toko dijadwalkan untuk dihapus'}</Text>
          <Text style={styles.body}>
            {info.is_owner
              ? `Seluruh data toko Anda akan dihapus permanen pada ${tanggal}. Sampai saat itu akses ke akun ditutup. Batalkan penghapusan jika ini tidak disengaja.`
              : `Pemilik toko ini telah meminta penghapusan akun. Data toko akan dihapus permanen pada ${tanggal} dan akses ditutup sampai saat itu.`}
          </Text>
          {info.is_owner ? (
            <TouchableOpacity style={[styles.btn, styles.primary]} onPress={batalkan} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Batalkan Penghapusan</Text>}
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[styles.btn, styles.secondary]} onPress={keluar} disabled={busy}>
            <Text style={styles.secondaryText}>Keluar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 420 },
  title: { fontSize: 17, fontWeight: '700', color: '#111827', marginBottom: 8 },
  body: { fontSize: 14, color: '#374151', lineHeight: 20, marginBottom: 16 },
  btn: { paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 8 },
  primary: { backgroundColor: '#f59e0b' },
  primaryText: { color: '#fff', fontWeight: '700' },
  secondary: { backgroundColor: '#e5e7eb' },
  secondaryText: { color: '#374151', fontWeight: '700' },
});
