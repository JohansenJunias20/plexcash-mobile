import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import ApiService from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useScreenInsets } from '../hooks/useScreenInsets';

interface Props {
  visible: boolean;
  onClose: () => void;
}

interface Status {
  is_owner: boolean;
  email: string;
  database_name: string;
  grace_days: number;
  tenants: { database_name: string; is_owner: boolean }[];
  protected?: boolean;
}

/**
 * Hapus akun (App Store 5.1.1(v)). Pemilik toko: dijadwalkan dihapus permanen setelah masa tenggang (bisa dibatalkan).
 * Staf: akses ke toko & akun login dihapus sekarang. Konfirmasi dengan mengetik HAPUS.
 */
export default function DeleteAccountModal({ visible, onClose }: Props) {
  const { signOut } = useAuth();
  const insets = useScreenInsets();
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setStatus(null);
    setConfirm('');
    setError(null);
    setLoading(true);
    ApiService.authenticatedRequest('/api/account/deletion/status')
      .then((res) => {
        if (cancelled) return;
        if (res?.status) setStatus(res);
        else setError(res?.reason || 'Gagal memuat informasi akun.');
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message || 'Gagal memuat informasi akun.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const hapus = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await ApiService.authenticatedRequest('/api/account/deletion/request', {
        method: 'POST',
        body: JSON.stringify({ confirm: 'HAPUS' }),
      });
      if (!res?.status) {
        setError(res?.reason || 'Gagal memproses penghapusan akun.');
        return;
      }
      const owner = (res.owner_scheduled || []).length > 0;
      Alert.alert(
        owner ? 'Penghapusan dijadwalkan' : 'Akun dihapus',
        owner
          ? `Akun dan seluruh data toko Anda akan dihapus permanen dalam ${res.grace_days} hari. Login kembali dalam masa itu untuk membatalkan.`
          : 'Akses dan akun Anda telah dihapus.',
        [
          {
            text: 'OK',
            onPress: async () => {
              onClose();
              try {
                await signOut();
              } catch {
                /* diabaikan */
              }
            },
          },
        ],
        { cancelable: false }
      );
    } catch (e: any) {
      setError(e?.message || 'Gagal memproses penghapusan akun.');
    } finally {
      setSending(false);
    }
  };

  const bisaHapus = confirm.trim().toUpperCase() === 'HAPUS' && !!status && !status.protected && !sending;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !sending && onClose()}>
      <ScrollView style={styles.root} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Hapus Akun</Text>
        {loading ? <ActivityIndicator style={{ marginTop: 20 }} color="#EF4444" /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {status ? (
          <>
            <Text style={styles.sub}>{status.email}</Text>
            {status.protected ? (
              <Text style={styles.error}>Akun ini dilindungi dan tidak dapat dihapus lewat aplikasi. Hubungi dukungan PlexSeller bila memang ingin menghapusnya.</Text>
            ) : null}
            {status.tenants && status.tenants.length > 0 ? (
              <View style={styles.box}>
                <Text style={styles.boxTitle}>Toko yang terdampak</Text>
                {status.tenants.map((t) => (
                  <Text key={t.database_name} style={styles.li}>
                    • {t.database_name} — {t.is_owner ? 'Anda pemilik (data dihapus permanen)' : 'Anda staf (hanya akses Anda dihapus)'}
                  </Text>
                ))}
              </View>
            ) : null}
            {status.is_owner ? (
              <View style={styles.box}>
                <Text style={styles.boxTitle}>Anda adalah pemilik toko</Text>
                <Text style={styles.li}>• Seluruh data toko (transaksi, barang, pelanggan, karyawan, laporan, foto wajah karyawan) akan dihapus PERMANEN setelah {status.grace_days} hari.</Text>
                <Text style={styles.li}>• Selama {status.grace_days} hari akses ke toko ditutup untuk Anda dan semua staf. Login kembali untuk membatalkan penghapusan.</Text>
                <Text style={styles.li}>• Sisa saldo langganan hangus dan tidak dapat dikembalikan.</Text>
                <Text style={styles.li}>• Catatan pembayaran langganan disimpan sesuai kewajiban pembukuan.</Text>
              </View>
            ) : (
              <View style={styles.box}>
                <Text style={styles.boxTitle}>Akun staf</Text>
                <Text style={styles.li}>• Akses Anda ke SEMUA toko tempat Anda terdaftar dihapus sekarang. Data toko tidak ikut terhapus.</Text>
                <Text style={styles.li}>• Akun login Anda dihapus bila Anda tidak terdaftar di toko lain.</Text>
              </View>
            )}

            <Text style={styles.label}>Ketik HAPUS untuk mengonfirmasi</Text>
            <TextInput
              style={styles.input}
              value={confirm}
              onChangeText={setConfirm}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="HAPUS"
              placeholderTextColor="#9ca3af"
              editable={!sending}
            />
            <TouchableOpacity style={[styles.deleteBtn, !bisaHapus && { opacity: 0.4 }]} disabled={!bisaHapus} onPress={hapus}>
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.deleteText}>Hapus Akun Saya</Text>}
            </TouchableOpacity>
          </>
        ) : null}

        <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={sending}>
          <Text style={styles.cancelText}>Batal</Text>
        </TouchableOpacity>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  title: { fontSize: 22, fontWeight: '800', color: '#111827' },
  sub: { fontSize: 13, color: '#6b7280', marginTop: 4, marginBottom: 12 },
  error: { color: '#b91c1c', backgroundColor: '#fee2e2', padding: 10, borderRadius: 8, marginTop: 12 },
  box: { backgroundColor: '#fef2f2', borderColor: '#fecaca', borderWidth: 1, borderRadius: 10, padding: 14, marginBottom: 16 },
  boxTitle: { fontWeight: '700', color: '#991b1b', marginBottom: 6 },
  li: { fontSize: 13, color: '#374151', lineHeight: 19, marginTop: 4 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, padding: 12, fontSize: 16, letterSpacing: 2, color: '#111827' },
  deleteBtn: { backgroundColor: '#dc2626', paddingVertical: 14, borderRadius: 10, alignItems: 'center', marginTop: 16 },
  deleteText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  cancelBtn: { alignItems: 'center', paddingVertical: 14, marginTop: 8 },
  cancelText: { color: '#374151', fontWeight: '600' },
});
