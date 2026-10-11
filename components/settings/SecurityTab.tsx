import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import ApiService from '../../services/api';
import { useRequestGuard } from '../../hooks/useRequestGuard';

/**
 * Tab Keamanan (paritas dengan tab "Keamanan" di Setting web):
 * PIN Keamanan Laporan Keuangan + toggle Password PDF Resi.
 * "Tampilan PDF Resi" (tab browser / aplikasi / QZ Tray) khusus web, tidak ditampilkan di mobile.
 */
const SecurityTab = (): JSX.Element => {
  const [loading, setLoading] = useState(true);
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [showChange, setShowChange] = useState(false);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pdfPasswordEnabled, setPdfPasswordEnabled] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const { begin, isCurrent, invalidate } = useRequestGuard();

  const load = useCallback(async () => {
    const requestId = begin();
    setLoading(true);
    try {
      const [status, settings] = await Promise.all([
        ApiService.get('/get/pin/status'),
        ApiService.get('/get/settings'),
      ]);
      if (!isCurrent(requestId)) return;
      if (status?.status) setHasPin(status.hasPin === true);
      if (settings?.status && Array.isArray(settings.data)) {
        setPdfPasswordEnabled(
          settings.data.find((s: any) => s.setting === 'resi_pdf_password_enabled')?.value === 'true'
        );
      }
    } catch (e) {
      console.error('Gagal memuat pengaturan keamanan', e);
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [begin, isCurrent]);

  useEffect(() => {
    load();
    return () => invalidate();
  }, [load, invalidate]);

  const handleSetPin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (pin.length < 4 || pin.length > 6) {
      setErrorMsg('PIN harus berupa 4 - 6 digit angka');
      return;
    }
    if (pin !== confirmPin) {
      setErrorMsg('Konfirmasi PIN tidak cocok');
      return;
    }
    setSubmitting(true);
    try {
      const data = await ApiService.post('/get/pin/set', { pin });
      if (!data?.status) {
        setErrorMsg(data?.reason || 'Gagal menyimpan PIN');
        return;
      }
      setSuccessMsg('PIN berhasil disimpan.');
      setPin('');
      setConfirmPin('');
      setHasPin(true);
      setShowChange(false);
    } catch (e) {
      setErrorMsg('Terjadi kesalahan sistem saat menyimpan PIN');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSendingReset(true);
    try {
      const data = await ApiService.post('/get/pin/forgot', {});
      if (!data?.status) {
        setErrorMsg(data?.reason || 'Gagal mengirim email reset PIN');
        return;
      }
      setSuccessMsg(data.message || 'Link reset PIN telah dikirim ke email admin/owner toko Anda.');
    } catch (e) {
      setErrorMsg('Terjadi kesalahan saat mengirim permintaan reset PIN');
    } finally {
      setSendingReset(false);
    }
  };

  const handleTogglePdfPassword = async (checked: boolean) => {
    setSavingToggle(true);
    try {
      const data = await ApiService.post('/settings', { resi_pdf_password_enabled: checked ? 'true' : 'false' });
      if (data?.status) {
        setPdfPasswordEnabled(checked);
      } else {
        setErrorMsg(data?.reason || 'Gagal menyimpan pengaturan password PDF resi');
      }
    } catch (e) {
      setErrorMsg('Gagal menyimpan pengaturan password PDF resi');
    } finally {
      setSavingToggle(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#f59e0b" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.tabContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={styles.cardTitle}>PIN Keamanan Laporan Keuangan</Text>
        <Text style={styles.hint}>
          PIN ini melindungi akses ke menu Laba Rugi, Neraca, Neraca Saldo, dan (opsional) password PDF resi di menu
          Pesanan. Gunakan "Lupa PIN" kalau perlu reset.
        </Text>

        {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
        {successMsg && <Text style={styles.successText}>{successMsg}</Text>}

        {hasPin && !showChange ? (
          <View style={{ marginTop: 12 }}>
            <Text style={styles.pinSet}>✓ PIN sudah diatur</Text>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.outlineButton} onPress={() => setShowChange(true)}>
                <Text style={styles.outlineButtonText}>Ubah PIN</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineButton} onPress={handleForgotPin} disabled={sendingReset}>
                <Text style={styles.outlineButtonText}>{sendingReset ? 'Mengirim...' : 'Lupa PIN? Reset via Email'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ marginTop: 12 }}>
            {hasPin && <Text style={styles.subTitle}>Ubah PIN Keamanan</Text>}
            <TextInput
              style={styles.input}
              placeholder="PIN Baru (4-6 digit)"
              placeholderTextColor="#999"
              value={pin}
              onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
            />
            <TextInput
              style={styles.input}
              placeholder="Konfirmasi PIN"
              placeholderTextColor="#999"
              value={confirmPin}
              onChangeText={(t) => setConfirmPin(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
            />
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.primaryButton} onPress={handleSetPin} disabled={submitting}>
                {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.primaryButtonText}>Simpan PIN</Text>}
              </TouchableOpacity>
              {hasPin && (
                <TouchableOpacity
                  style={styles.outlineButton}
                  onPress={() => {
                    setShowChange(false);
                    setPin('');
                    setConfirmPin('');
                    setErrorMsg(null);
                  }}
                >
                  <Text style={styles.outlineButtonText}>Batal</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.cardTitle}>Password PDF Resi</Text>
            <Text style={styles.hint}>
              Kalau diaktifkan, PDF resi yang diunduh dari menu Pesanan otomatis dipasangi password pakai PIN Keamanan.
              Default: nonaktif.{!hasPin ? ' Atur PIN Keamanan dulu di atas.' : ''}
            </Text>
          </View>
          <Switch
            value={pdfPasswordEnabled}
            onValueChange={handleTogglePdfPassword}
            disabled={!hasPin || savingToggle}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  tabContent: { flex: 1, paddingHorizontal: 20 },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 16, marginBottom: 12 },
  cardTitle: { fontSize: 16, fontWeight: 'bold', color: '#333', marginBottom: 4 },
  subTitle: { fontSize: 14, fontWeight: 'bold', color: '#333', marginBottom: 8 },
  hint: { fontSize: 12, color: '#999', marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  errorText: { color: '#dc2626', fontSize: 13, marginTop: 10 },
  successText: { color: '#15803d', fontSize: 13, marginTop: 10 },
  pinSet: { color: '#15803d', fontWeight: '600', fontSize: 14 },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    fontSize: 14,
    color: '#333',
  },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  primaryButton: {
    backgroundColor: '#f59e0b',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
    minWidth: 110,
    alignItems: 'center',
  },
  primaryButtonText: { color: 'white', fontWeight: '600', fontSize: 14 },
  outlineButton: {
    borderWidth: 1,
    borderColor: '#f59e0b',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  outlineButtonText: { color: '#d97706', fontWeight: '600', fontSize: 13 },
});

export default SecurityTab;
