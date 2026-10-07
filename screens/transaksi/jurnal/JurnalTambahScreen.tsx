import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { API_BASE_URL } from '../../../services/api';
import { getTokenAuth } from '../../../services/token';
import AppDateTimePicker from '../../../components/AppDateTimePicker';
import SearchBaganAkunModal from '../../../components/pembelian/SearchBaganAkunModal';
import AttachmentUploader, { DriveFile } from '../../../components/AttachmentUploader';

interface JurnalRow {
  key: number;
  kodeBA: string;
  keterangan: string;
  debit: string;
  kredit: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

// Format lokal "YYYY-MM-DD HH:mm:ss" (sama dengan yang dikirim Biaya Operasional)
const toServerDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const formatTanggal = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const formatJam = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const toNumber = (v: string) => {
  const n = parseFloat((v || '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
};

const formatRp = (n: number) => `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;

const getErrorMessage = (reason: any, defaultMsg: string): string => {
  if (!reason) return defaultMsg;
  if (typeof reason === 'string') return reason;
  if (typeof reason === 'object') {
    if (typeof reason.message === 'string') return reason.message;
    if (typeof reason.sqlMessage === 'string') return reason.sqlMessage;
    try {
      return JSON.stringify(reason);
    } catch {
      return defaultMsg;
    }
  }
  return String(reason);
};

export default function JurnalTambahScreen() {
  const navigation = useNavigation<any>();
  const keyCounter = useRef(1);
  const savingRef = useRef(false);

  const [tanggal, setTanggal] = useState<Date>(new Date());
  const [pickerMode, setPickerMode] = useState<'date' | 'time' | null>(null);
  const [keterangan, setKeterangan] = useState('');
  const [rows, setRows] = useState<JurnalRow[]>([]);
  const [pickingIndex, setPickingIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [isGDriveConnected, setIsGDriveConnected] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<DriveFile[]>([]);
  // Naik setiap jurnal tersimpan agar AttachmentUploader di-remount (daftar lampiran pending-nya kosong lagi)
  const [uploaderKey, setUploaderKey] = useState(0);

  // Lampiran jurnal disimpan di Google Drive tenant (sama dengan website)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getTokenAuth();
        const res = await fetch(`${API_BASE_URL}/google-drive/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!cancelled) setIsGDriveConnected(!!data.connected);
      } catch (e) {
        console.error('Failed to check Google Drive status:', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalDebit = rows.reduce((a, r) => a + toNumber(r.debit), 0);
  const totalKredit = rows.reduce((a, r) => a + toNumber(r.kredit), 0);
  const isBalanced = Math.abs(totalDebit - totalKredit) < 0.005;

  const updateRow = (index: number, patch: Partial<JurnalRow>) => {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const removeRow = (index: number) => {
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  // Sama seperti website: baris baru otomatis berisi selisih agar debit = kredit
  const addRow = () => {
    const selisih = totalDebit - totalKredit;
    const base: JurnalRow = { key: keyCounter.current++, kodeBA: '', keterangan: '', debit: '', kredit: '' };
    if (Math.abs(selisih) >= 0.005) {
      const nilai = String(Math.round(Math.abs(selisih) * 100) / 100);
      if (selisih > 0) base.kredit = nilai;
      else base.debit = nilai;
    }
    setRows((prev) => [...prev, base]);
  };

  const resetForm = () => {
    setTanggal(new Date());
    setKeterangan('');
    setRows([]);
    setPendingAttachments([]);
    setUploaderKey((k) => k + 1);
  };

  const handleDateChange = (event: any, selected?: Date) => {
    const mode = pickerMode;
    setPickerMode(null);
    if (event?.type === 'dismissed' || !selected || !mode) return;
    const next = new Date(tanggal);
    if (mode === 'date') {
      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }
    setTanggal(next);
  };

  const handleSimpan = async () => {
    if (savingRef.current) return;

    if (rows.length === 0) {
      return Alert.alert('Error', 'Silahkan tambahkan minimal 1 item jurnal');
    }
    const belumLengkap = rows.some(
      (r) => !r.kodeBA || !r.keterangan.trim() || (toNumber(r.debit) === 0 && toNumber(r.kredit) === 0)
    );
    if (belumLengkap) {
      return Alert.alert(
        'Error',
        'Silahkan lengkapi semua item jurnal. Setiap item harus memiliki kode, keterangan, dan nilai debit atau kredit yang tidak nol.'
      );
    }

    // Validasi keseimbangan debit/kredit dilakukan server (ada pengecualian akun tertentu di sana)
    try {
      savingRef.current = true;
      setSaving(true);
      const token = await getTokenAuth();
      if (!token) {
        Alert.alert('Error', 'Session expired. Please login again.');
        return;
      }

      const tgl = toServerDate(tanggal);
      const payload = {
        tanggal: tgl,
        keterangan: keterangan.trim(),
        items: rows.map((r) => ({
          kodeBA: r.kodeBA,
          keterangan: r.keterangan.trim(),
          debit: toNumber(r.debit),
          kredit: toNumber(r.kredit),
          tanggal: tgl,
        })),
      };

      const res = await fetch(`${API_BASE_URL}/jurnal`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.status) {
        // Tautkan lampiran yang diupload sebelum jurnal tersimpan (sama dengan website)
        let lampiranGagal = false;
        if (data.id && pendingAttachments.length > 0) {
          try {
            const linkRes = await fetch(`${API_BASE_URL}/google-drive/link-attachments`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ type: 'jurnal', transaction_id: data.id, files: pendingAttachments }),
            });
            const linkData = await linkRes.json();
            lampiranGagal = !linkData.status;
          } catch {
            lampiranGagal = true;
          }
        }
        Alert.alert(
          'Sukses',
          `Berhasil menambah jurnal${data.id ? ` #${data.id}` : ''}` +
            (lampiranGagal ? '\n\nNamun lampiran gagal ditautkan. Buka Rincian jurnal lalu upload ulang lampirannya.' : '')
        );
        resetForm();
      } else {
        Alert.alert('Error', getErrorMessage(data.reason, 'Gagal menyimpan jurnal'));
      }
    } catch (error) {
      console.error('Save jurnal error:', error);
      Alert.alert('Error', 'Terjadi kesalahan saat menyimpan jurnal');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.hamburgerButton} onPress={() => navigation.dispatch(DrawerActions.openDrawer())}>
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.topHeaderTitle}>Tambah Jurnal</Text>
        <View style={styles.headerRight} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.formLabel}>Tanggal</Text>
            <View style={styles.dateRow}>
              <TouchableOpacity style={[styles.selectorBtn, { flex: 1.4 }]} onPress={() => setPickerMode('date')}>
                <Text style={styles.selectorText}>{formatTanggal(tanggal)}</Text>
                <Ionicons name="calendar-outline" size={18} color="#9ca3af" />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.selectorBtn, { flex: 1 }]} onPress={() => setPickerMode('time')}>
                <Text style={styles.selectorText}>{formatJam(tanggal)}</Text>
                <Ionicons name="time-outline" size={18} color="#9ca3af" />
              </TouchableOpacity>
            </View>

            <Text style={[styles.formLabel, { marginTop: 12 }]}>Keterangan</Text>
            <TextInput
              style={styles.input}
              value={keterangan}
              onChangeText={setKeterangan}
              placeholder="Keterangan jurnal"
            />
          </View>

          {rows.map((row, index) => (
            <View key={row.key} style={styles.card}>
              <View style={styles.rowHeader}>
                <Text style={styles.rowTitle}>Item {index + 1}</Text>
                <TouchableOpacity onPress={() => removeRow(index)} hitSlop={8}>
                  <Ionicons name="trash-outline" size={20} color="#ef4444" />
                </TouchableOpacity>
              </View>

              <Text style={styles.formLabel}>Bagan Akun</Text>
              <TouchableOpacity style={styles.selectorBtn} onPress={() => setPickingIndex(index)}>
                <Text style={row.kodeBA ? styles.selectorText : styles.selectorPlaceholder}>
                  {row.kodeBA ? row.kodeBA : 'Pilih Bagan Akun'}
                </Text>
                <Ionicons name="search" size={18} color="#9ca3af" />
              </TouchableOpacity>

              <Text style={[styles.formLabel, { marginTop: 12 }]}>Keterangan</Text>
              <TextInput
                style={styles.input}
                value={row.keterangan}
                onChangeText={(v) => updateRow(index, { keterangan: v })}
                placeholder="Keterangan item"
              />

              <View style={styles.dateRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.formLabel, { marginTop: 12 }]}>Debit</Text>
                  <TextInput
                    style={styles.input}
                    value={row.debit}
                    onChangeText={(v) => updateRow(index, { debit: v })}
                    placeholder="0"
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.formLabel, { marginTop: 12 }]}>Kredit</Text>
                  <TextInput
                    style={styles.input}
                    value={row.kredit}
                    onChangeText={(v) => updateRow(index, { kredit: v })}
                    placeholder="0"
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
            </View>
          ))}

          <TouchableOpacity style={styles.addBtn} onPress={addRow}>
            <Ionicons name="add-circle-outline" size={22} color="#f59e0b" />
            <Text style={styles.addBtnText}>Tambah Baris</Text>
          </TouchableOpacity>

          <View style={styles.card}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Debit</Text>
              <Text style={[styles.totalValue, rows.length > 0 && (isBalanced ? styles.ok : styles.bad)]}>
                {formatRp(totalDebit)}
              </Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Kredit</Text>
              <Text style={[styles.totalValue, rows.length > 0 && (isBalanced ? styles.ok : styles.bad)]}>
                {formatRp(totalKredit)}
              </Text>
            </View>
            {rows.length > 0 && !isBalanced && (
              <Text style={styles.warnText}>
                Selisih {formatRp(Math.abs(totalDebit - totalKredit))} — debit dan kredit harus sama.
              </Text>
            )}
          </View>

          <View style={styles.card}>
            <AttachmentUploader
              key={uploaderKey}
              transactionType="jurnal"
              transactionId={null}
              isGDriveConnected={isGDriveConnected}
              onPendingFilesChange={setPendingAttachments}
            />
          </View>

          <TouchableOpacity style={[styles.submitBtn, saving && styles.submitBtnDisabled]} onPress={handleSimpan} disabled={saving}>
            {saving ? (
              <ActivityIndicator color="white" />
            ) : (
              <>
                <Ionicons name="save-outline" size={20} color="white" />
                <Text style={styles.submitBtnText}>Simpan</Text>
              </>
            )}
          </TouchableOpacity>
          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {pickerMode && (
        <AppDateTimePicker
          value={tanggal}
          mode={pickerMode}
          is24Hour
          onChange={handleDateChange}
        />
      )}

      <SearchBaganAkunModal
        visible={pickingIndex !== null}
        onClose={() => setPickingIndex(null)}
        onSelect={(item) => {
          if (pickingIndex !== null) {
            const idx = pickingIndex;
            setRows((prev) =>
              prev.map((r, i) =>
                i === idx ? { ...r, kodeBA: item.kode, keterangan: r.keterangan.trim() ? r.keterangan : item.nama } : r
              )
            );
          }
          setPickingIndex(null);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  topHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: 'white',
    borderBottomWidth: 1, borderBottomColor: '#e5e7eb',
  },
  hamburgerButton: { padding: 5 },
  topHeaderTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  headerRight: { width: 38 },
  scrollContainer: { padding: 16 },
  card: {
    backgroundColor: 'white', borderRadius: 12, padding: 16, marginBottom: 12,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05, shadowRadius: 2, elevation: 1,
  },
  formLabel: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  input: {
    backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#e5e7eb',
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, color: '#111827',
  },
  dateRow: { flexDirection: 'row', gap: 8 },
  selectorBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#e5e7eb',
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10,
  },
  selectorText: { fontSize: 14, color: '#111827' },
  selectorPlaceholder: { fontSize: 14, color: '#9ca3af' },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: '#111827' },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: '#fcd34d',
    borderStyle: 'dashed', backgroundColor: '#fffbeb', marginBottom: 12,
  },
  addBtnText: { color: '#b45309', fontSize: 14, fontWeight: '600' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  totalLabel: { fontSize: 14, color: '#4b5563' },
  totalValue: { fontSize: 15, fontWeight: '700', color: '#111827' },
  ok: { color: '#16a34a' },
  bad: { color: '#dc2626' },
  warnText: { marginTop: 6, fontSize: 12, color: '#dc2626' },
  submitBtn: {
    flexDirection: 'row', backgroundColor: '#10b981', paddingVertical: 14,
    borderRadius: 8, justifyContent: 'center', alignItems: 'center', gap: 8,
  },
  submitBtnDisabled: { backgroundColor: '#d1d5db' },
  submitBtnText: { color: 'white', fontSize: 16, fontWeight: '600' },
});
