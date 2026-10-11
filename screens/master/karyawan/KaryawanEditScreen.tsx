import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Switch,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import ApiService from '../../../services/api';
import KaryawanWajahPanel from './KaryawanWajahPanel';
import KaryawanBonusPanel from './KaryawanBonusPanel';
import KaryawanKehadiranPanel from './KaryawanKehadiranPanel';
import KaryawanJadwalSalinModal from './KaryawanJadwalSalinModal';
import AbsensiAturanTab from '../../transaksi/absensi/AbsensiAturanTab';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import type { AppStackParamList } from '../../../navigation/RootNavigator';

type Props = NativeStackScreenProps<AppStackParamList, 'KaryawanEdit'>;

interface ScheduleDay {
  masuk: string;
  keluar: string;
}

type TabKey = 'karyawan' | 'gaji' | 'penalty' | 'bonus' | 'jadwal' | 'kehadiran' | 'aturan' | 'pin' | 'wajah';

const TABS: { key: TabKey; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'karyawan', label: 'Data', icon: 'person-outline' },
  { key: 'jadwal', label: 'Jadwal', icon: 'calendar-outline' },
  { key: 'gaji', label: 'Gaji', icon: 'cash-outline' },
  { key: 'penalty', label: 'Denda', icon: 'warning-outline' },
  { key: 'bonus', label: 'Bonus', icon: 'gift-outline' },
  { key: 'kehadiran', label: 'Aturan Kehadiran', icon: 'checkmark-done-outline' },
  { key: 'aturan', label: 'Aturan Pulang', icon: 'exit-outline' },
  { key: 'pin', label: 'PIN', icon: 'lock-closed-outline' },
  { key: 'wajah', label: 'Foto Wajah', icon: 'happy-outline' },
];

const DAYS = ['senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu', 'minggu'] as const;
type DayKey = (typeof DAYS)[number];
const DAY_LABEL: Record<DayKey, string> = { senin: 'Senin', selasa: 'Selasa', rabu: 'Rabu', kamis: 'Kamis', jumat: 'Jumat', sabtu: 'Sabtu', minggu: 'Minggu' };
const DAY_DEFAULT: ScheduleDay = { masuk: '08:00', keluar: '17:00' };
const DAY_OFF: ScheduleDay = { masuk: '', keluar: '' };

// Sama dengan website: Senin-Jumat 08:00-17:00, Sabtu & Minggu libur
const defaultJadwal = (): Record<DayKey, ScheduleDay> => ({
  senin: { ...DAY_DEFAULT },
  selasa: { ...DAY_DEFAULT },
  rabu: { ...DAY_DEFAULT },
  kamis: { ...DAY_DEFAULT },
  jumat: { ...DAY_DEFAULT },
  sabtu: { ...DAY_OFF },
  minggu: { ...DAY_OFF },
});

const toHHmm = (v: any): string => (typeof v === 'string' && v.length >= 5 ? v.slice(0, 5) : '');

export default function KaryawanEditScreen({ route, navigation }: Props): React.JSX.Element {
  const id = route.params?.id;
  const isNew = !id;
  const { begin, isCurrent } = useRequestGuard();

  const [activeTab, setActiveTab] = useState<TabKey>(route.params?.tab && TABS.some((t) => t.key === route.params?.tab) ? (route.params.tab as TabKey) : 'karyawan');
  const [salinOpen, setSalinOpen] = useState(false);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);

  // Karyawan form
  const [nama, setNama] = useState('');
  const [idAbsensi, setIdAbsensi] = useState('');
  const [deviceUserId, setDeviceUserId] = useState('');
  const [kodeBAgaji, setKodeBAgaji] = useState('');
  const [kodeBApiutang, setKodeBApiutang] = useState('');

  // Gaji form
  const [gajiHarian, setGajiHarian] = useState('');
  const [gajiBulanan, setGajiBulanan] = useState('');

  // Penalty form
  const [penaltyPerMenit, setPenaltyPerMenit] = useState('0');
  const [maxPenaltyAmount, setMaxPenaltyAmount] = useState('');
  const [maxPenaltyMinutes, setMaxPenaltyMinutes] = useState('');

  // PIN form
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  // Schedule form
  const [isExempt, setIsExempt] = useState(false);
  const [jadwal, setJadwal] = useState<Record<DayKey, ScheduleDay>>(defaultJadwal);
  const [hasJadwal, setHasJadwal] = useState(false);
  const [hasPenalty, setHasPenalty] = useState(false);
  const setHari = (d: DayKey, v: ScheduleDay) => setJadwal((j) => ({ ...j, [d]: v }));

  useEffect(() => {
    navigation.setOptions({
      title: isNew ? 'Tambah Karyawan' : 'Edit Karyawan',
    });
  }, [isNew, navigation]);

  useEffect(() => {
    if (!id) return;

    const loadData = async () => {
      const requestId = begin();
      try {
        setLoading(true);
        const res = await ApiService.authenticatedRequest(`/api/karyawan/complete/${id}`);
        if (!isCurrent(requestId)) return;
        if (res?.status && res.data) {
          const { karyawan, salary, penalty, schedule } = res.data;

          // Karyawan
          if (karyawan) {
            setNama(karyawan.nama || '');
            setIdAbsensi(karyawan.id_absensi !== null && karyawan.id_absensi !== undefined ? String(karyawan.id_absensi) : '');
            setDeviceUserId(karyawan.device_user_id || '');
            setKodeBAgaji(karyawan.kodeBAgaji || '');
            setKodeBApiutang(karyawan.kodeBApiutang || '');
          }

          // Salary
          if (salary) {
            setGajiHarian(salary.gaji_harian ? String(salary.gaji_harian) : '');
            setGajiBulanan(salary.gaji_bulanan ? String(salary.gaji_bulanan) : '');
          }

          // Penalty
          setHasPenalty(!!penalty);
          if (penalty) {
            setPenaltyPerMenit(penalty.penalty_per_minute !== undefined && penalty.penalty_per_minute !== null ? String(penalty.penalty_per_minute) : '0');
            setMaxPenaltyAmount(penalty.max_penalty_amount ? String(penalty.max_penalty_amount) : '');
            setMaxPenaltyMinutes(penalty.max_penalty_minutes ? String(penalty.max_penalty_minutes) : '');
          }

          // Schedule: hari tanpa jam = Libur (harus tampil kosong, bukan jam bawaan)
          setHasJadwal(!!schedule);
          if (schedule) {
            setIsExempt(Boolean(schedule.is_exempt));
            const next = {} as Record<DayKey, ScheduleDay>;
            DAYS.forEach((d) => {
              next[d] = { masuk: toHHmm(schedule[`${d}_masuk`]), keluar: toHHmm(schedule[`${d}_keluar`]) };
            });
            setJadwal(next);
          }
        }
      } catch (err) {
        if (!isCurrent(requestId)) return;
        console.error('Error loading employee complete data:', err);
        Alert.alert('Error', 'Gagal memuat detail karyawan');
      } finally {
        if (isCurrent(requestId)) setLoading(false);
      }
    };

    loadData();
  }, [id, begin, isCurrent]);

  // Save new or edit basic employee
  const handleSaveKaryawan = async () => {
    if (!nama.trim()) {
      Alert.alert('Validasi', 'Nama karyawan wajib diisi');
      return;
    }

    try {
      setSaving(true);
      if (isNew) {
        const res = await ApiService.authenticatedRequest('/karyawan', {
          method: 'POST',
          body: JSON.stringify({
            data: [
              {
                nama: nama.trim(),
                id_absensi: idAbsensi ? parseInt(idAbsensi, 10) : null,
                device_user_id: deviceUserId.trim() || null,
              },
            ],
          }),
        });

        if (res?.status) {
          Alert.alert('Sukses', 'Karyawan berhasil ditambahkan');
          navigation.goBack();
        } else {
          Alert.alert('Gagal', res?.reason || 'Gagal menambahkan karyawan');
        }
      } else {
        const res = await ApiService.authenticatedRequest('/karyawan', {
          method: 'PATCH',
          body: JSON.stringify({
            id: { key: 'id', value: id },
            data: [
              {
                nama: nama.trim(),
                id_absensi: idAbsensi ? parseInt(idAbsensi, 10) : null,
                device_user_id: deviceUserId.trim() || null,
              },
            ],
          }),
        });

        if (res?.status) {
          Alert.alert('Sukses', 'Data karyawan berhasil diperbarui');
        } else {
          Alert.alert('Gagal', res?.reason || 'Gagal menyimpan perubahan');
        }
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  // Save Salary
  const handleSaveSalary = async () => {
    if (!id) return;
    try {
      setSaving(true);
      const res = await ApiService.authenticatedRequest('/api/karyawan/salary', {
        method: 'POST',
        body: JSON.stringify({
          karyawan_id: id,
          gaji_harian: gajiHarian ? parseFloat(gajiHarian) : null,
          gaji_bulanan: gajiBulanan ? parseFloat(gajiBulanan) : null,
        }),
      });

      if (res?.status) {
        Alert.alert('Sukses', 'Data gaji berhasil disimpan');
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan gaji');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  // Save Penalty
  const handleSavePenalty = async () => {
    if (!id) return;
    try {
      setSaving(true);
      const res = await ApiService.authenticatedRequest('/api/karyawan/penalty', {
        method: 'POST',
        body: JSON.stringify({
          karyawan_id: id,
          penalty_per_minute: parseFloat(penaltyPerMenit) || 0,
          max_penalty_amount: maxPenaltyAmount ? parseFloat(maxPenaltyAmount) : null,
          max_penalty_minutes: maxPenaltyMinutes ? parseInt(maxPenaltyMinutes, 10) : null,
        }),
      });

      if (res?.status) {
        setHasPenalty(true);
        Alert.alert('Sukses', 'Pengaturan penalty berhasil disimpan');
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan penalty');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  // Isi jadwal untuk API (hari Libur = null)
  const jadwalPayload = () => {
    const p: Record<string, any> = { is_exempt: isExempt };
    DAYS.forEach((d) => {
      p[`${d}_masuk`] = jadwal[d].masuk.trim() || null;
      p[`${d}_keluar`] = jadwal[d].keluar.trim() || null;
    });
    return p;
  };

  const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;
  const validateJadwal = (): boolean => {
    for (const d of DAYS) {
      const { masuk, keluar } = jadwal[d];
      if (!masuk.trim() && !keluar.trim()) continue; // Libur
      if (!TIME_RE.test(masuk.trim()) || !TIME_RE.test(keluar.trim())) {
        Alert.alert('Validasi', `Jam ${DAY_LABEL[d]} harus diisi lengkap dengan format HH:mm (contoh 08:00), atau tandai Libur`);
        return false;
      }
    }
    return true;
  };

  // Save Schedule
  const handleSaveSchedule = async () => {
    if (!id) return;
    if (!validateJadwal()) return;
    try {
      setSaving(true);
      const res = await ApiService.authenticatedRequest('/api/karyawan/schedule', {
        method: 'POST',
        body: JSON.stringify({ karyawan_id: id, ...jadwalPayload() }),
      });

      if (res?.status) {
        setHasJadwal(true);
        Alert.alert('Sukses', 'Jadwal kerja berhasil disimpan');
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan jadwal kerja');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  const confirmHapus = (judul: string, pesan: string, endpoint: string, onDone: () => void) => {
    Alert.alert(judul, pesan, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            setSaving(true);
            const res = await ApiService.authenticatedRequest(endpoint, { method: 'DELETE' });
            if (res?.status) {
              onDone();
              Alert.alert('Sukses', `${judul} berhasil`);
            } else {
              Alert.alert('Gagal', res?.reason || 'Gagal menghapus');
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

  const handleDeleteSchedule = () =>
    confirmHapus('Hapus Jadwal', 'Hapus jadwal kerja karyawan ini?', `/api/karyawan/schedule/${id}`, () => {
      setHasJadwal(false);
      setIsExempt(false);
      setJadwal(defaultJadwal());
    });

  const handleDeletePenalty = () =>
    confirmHapus('Hapus Pengaturan Denda', 'Hapus pengaturan denda keterlambatan karyawan ini?', `/api/karyawan/penalty/${id}`, () => {
      setHasPenalty(false);
      setPenaltyPerMenit('0');
      setMaxPenaltyAmount('');
      setMaxPenaltyMinutes('');
    });

  // Save PIN
  const handleSavePin = async () => {
    if (!id) return;
    if (!newPin || newPin.length !== 6) {
      Alert.alert('Validasi', 'PIN harus 6 digit angka');
      return;
    }
    if (!/^\d{6}$/.test(newPin)) {
      Alert.alert('Validasi', 'PIN hanya boleh berisi angka');
      return;
    }
    if (newPin !== confirmPin) {
      Alert.alert('Validasi', 'Konfirmasi PIN tidak cocok');
      return;
    }

    try {
      setSaving(true);
      const res = await ApiService.authenticatedRequest('/api/karyawan/pin/set', {
        method: 'POST',
        body: JSON.stringify({
          id_karyawan: id,
          pin: newPin,
        }),
      });

      if (res?.status) {
        Alert.alert('Sukses', 'PIN berhasil disimpan');
        setNewPin('');
        setConfirmPin('');
      } else {
        Alert.alert('Gagal', res?.reason || 'Gagal menyimpan PIN');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Terjadi kesalahan saat menyimpan');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f59e0b" />
        <Text style={styles.loadingText}>Memuat data karyawan...</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Tabs (Only shown when editing existing employee) */}
      {!isNew && (
        <View style={styles.tabBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabScroll}>
            {TABS.map((t) => (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabItem, activeTab === t.key && styles.tabItemActive]}
                onPress={() => setActiveTab(t.key)}
              >
                <Ionicons name={t.icon} size={16} color={activeTab === t.key ? '#f59e0b' : '#6b7280'} />
                <Text style={[styles.tabText, activeTab === t.key && styles.tabTextActive]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <KeyboardAvoidingView
        behavior={Platform.select({ ios: 'padding', android: undefined })}
        style={{ flex: 1 }}
      >
        {!isNew && activeTab === 'aturan' ? (
          <AbsensiAturanTab />
        ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {/* TAB 1: Karyawan Basic Data */}
          {(isNew || activeTab === 'karyawan') && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Informasi Karyawan</Text>

              <View style={styles.formGroup}>
                <Text style={styles.label}>
                  Nama Karyawan <Text style={styles.required}>*</Text>
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Masukkan nama lengkap"
                  value={nama}
                  onChangeText={setNama}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>ID Absensi</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: 1, 2, 3"
                  value={idAbsensi}
                  onChangeText={setIdAbsensi}
                  keyboardType="numeric"
                />
                <Text style={styles.hint}>
                  ID untuk mesin fingerprint (P207, dll). Opsional.
                </Text>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Device User ID (Fingerprint)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: USR001"
                  value={deviceUserId}
                  onChangeText={setDeviceUserId}
                />
                <Text style={styles.hint}>
                  User ID di mesin fingerprint (enrollment number). Wajib diisi untuk fitur absensi fingerprint.
                </Text>
              </View>

              {!isNew && (
                <>
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>Kode BA Gaji</Text>
                    <TextInput style={[styles.input, styles.inputReadonly]} value={kodeBAgaji} editable={false} placeholder="-" />
                    <Text style={styles.hint}>Kode ini dibuat otomatis oleh PlexSeller dan tidak dapat diubah.</Text>
                  </View>

                  <View style={styles.formGroup}>
                    <Text style={styles.label}>Kode BA Piutang</Text>
                    <TextInput style={[styles.input, styles.inputReadonly]} value={kodeBApiutang} editable={false} placeholder="-" />
                    <Text style={styles.hint}>Kode ini dibuat otomatis oleh PlexSeller dan tidak dapat diubah.</Text>
                  </View>
                </>
              )}

              <TouchableOpacity
                style={[styles.submitBtn, saving && styles.btnDisabled]}
                disabled={saving}
                onPress={handleSaveKaryawan}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>
                    {isNew ? 'Tambah Karyawan' : 'Simpan Perubahan'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* TAB 2: Gaji */}
          {!isNew && activeTab === 'gaji' && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Pengaturan Gaji</Text>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Gaji Harian (Rp)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: 100000"
                  value={gajiHarian}
                  onChangeText={setGajiHarian}
                  keyboardType="numeric"
                />
                <Text style={styles.hint}>
                  Digunakan untuk perhitungan gaji harian berdasarkan absensi hadir
                </Text>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Gaji Bulanan (Rp)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: 3000000"
                  value={gajiBulanan}
                  onChangeText={setGajiBulanan}
                  keyboardType="numeric"
                />
                <Text style={styles.hint}>
                  Gaji pokok per bulan untuk karyawan bulanan
                </Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, saving && styles.btnDisabled]}
                disabled={saving}
                onPress={handleSaveSalary}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>Simpan Data Gaji</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* TAB 3: Denda / Penalty */}
          {!isNew && activeTab === 'penalty' && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Pengaturan Denda Keterlambatan</Text>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Denda per Menit (Rp)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="1000"
                  value={penaltyPerMenit}
                  onChangeText={setPenaltyPerMenit}
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Maksimal Denda per Hari (Rp)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="50000"
                  value={maxPenaltyAmount}
                  onChangeText={setMaxPenaltyAmount}
                  keyboardType="numeric"
                />
                <Text style={styles.hint}>Kosongkan jika tidak ada batas maksimal</Text>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Maksimal Menit Denda (Menit)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="60"
                  value={maxPenaltyMinutes}
                  onChangeText={setMaxPenaltyMinutes}
                  keyboardType="numeric"
                />
                <Text style={styles.hint}>Batas toleransi menit yang dihitung denda</Text>
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, saving && styles.btnDisabled]}
                disabled={saving}
                onPress={handleSavePenalty}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>Simpan Pengaturan Denda</Text>
                )}
              </TouchableOpacity>
              {hasPenalty ? (
                <TouchableOpacity style={[styles.deleteBtn, saving && styles.btnDisabled]} disabled={saving} onPress={handleDeletePenalty}>
                  <Text style={styles.deleteBtnText}>Hapus Pengaturan Denda</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}

          {/* TAB: Jadwal Kerja */}
          {!isNew && activeTab === 'jadwal' && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Jadwal Jam Kerja Karyawan</Text>

              {/* Exempt Switch */}
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchLabel}>Bebas dari jadwal (tidak wajib absen)</Text>
                  <Text style={styles.hint}>
                    Karyawan tidak dikenakan denda keterlambatan jika diaktifkan
                  </Text>
                </View>
                <Switch
                  value={isExempt}
                  onValueChange={setIsExempt}
                  trackColor={{ false: '#d1d5db', true: '#fde68a' }}
                  thumbColor={isExempt ? '#f59e0b' : '#f4f3f4'}
                />
              </View>

              <View style={styles.divider} />

              {/* Days Schedule */}
              {DAYS.map((d) => {
                const hari = jadwal[d];
                const libur = !hari.masuk && !hari.keluar;
                return (
                  <View key={d} style={styles.dayRow}>
                    <View style={{ width: 78 }}>
                      <Text style={styles.dayName}>{DAY_LABEL[d]}</Text>
                      <TouchableOpacity
                        style={styles.liburToggle}
                        onPress={() => setHari(d, libur ? { ...DAY_DEFAULT } : { ...DAY_OFF })}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Ionicons name={libur ? 'checkbox' : 'square-outline'} size={16} color={libur ? '#f59e0b' : '#9ca3af'} />
                        <Text style={styles.liburText}>Libur</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.timeInputs}>
                      <TextInput
                        style={[styles.timeInput, libur && styles.timeInputOff]}
                        placeholder="08:00"
                        value={hari.masuk}
                        editable={!libur}
                        keyboardType="numbers-and-punctuation"
                        maxLength={5}
                        onChangeText={(val) => setHari(d, { ...hari, masuk: val })}
                      />
                      <Text style={styles.timeSeparator}>-</Text>
                      <TextInput
                        style={[styles.timeInput, libur && styles.timeInputOff]}
                        placeholder="17:00"
                        value={hari.keluar}
                        editable={!libur}
                        keyboardType="numbers-and-punctuation"
                        maxLength={5}
                        onChangeText={(val) => setHari(d, { ...hari, keluar: val })}
                      />
                    </View>
                  </View>
                );
              })}

              <TouchableOpacity
                style={[styles.submitBtn, saving && styles.btnDisabled]}
                disabled={saving}
                onPress={handleSaveSchedule}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>Simpan Jadwal Kerja</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.outlineBtn, saving && styles.btnDisabled]}
                disabled={saving}
                onPress={() => {
                  if (validateJadwal()) setSalinOpen(true);
                }}
              >
                <Text style={styles.outlineBtnText}>Terapkan ke Karyawan Lain</Text>
              </TouchableOpacity>
              {hasJadwal ? (
                <TouchableOpacity style={[styles.deleteBtn, saving && styles.btnDisabled]} disabled={saving} onPress={handleDeleteSchedule}>
                  <Text style={styles.deleteBtnText}>Hapus Jadwal</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}

          {/* TAB 5: PIN */}
          {!isNew && activeTab === 'pin' && (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Atur PIN Karyawan</Text>

              <View style={styles.formGroup}>
                <Text style={styles.label}>PIN Baru (6 Digit Angka)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Contoh: 123456"
                  value={newPin}
                  onChangeText={setNewPin}
                  keyboardType="numeric"
                  maxLength={6}
                  secureTextEntry
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Konfirmasi PIN</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ulangi 6 digit PIN"
                  value={confirmPin}
                  onChangeText={setConfirmPin}
                  keyboardType="numeric"
                  maxLength={6}
                  secureTextEntry
                />
              </View>

              <TouchableOpacity
                style={[styles.submitBtn, saving && styles.btnDisabled]}
                disabled={saving}
                onPress={handleSavePin}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>Simpan PIN</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
          {/* TAB: Foto Wajah (absensi selfie) */}
          {!isNew && activeTab === 'wajah' && <KaryawanWajahPanel karyawanId={Number(id)} nama={nama} />}
          {/* TAB: Bonus */}
          {!isNew && activeTab === 'bonus' && <KaryawanBonusPanel karyawanId={Number(id)} />}
          {/* TAB: Aturan Kehadiran */}
          {!isNew && activeTab === 'kehadiran' && <KaryawanKehadiranPanel karyawanId={Number(id)} nama={nama} />}
        </ScrollView>
        )}
      </KeyboardAvoidingView>

      {!isNew ? (
        <KaryawanJadwalSalinModal
          visible={salinOpen}
          sourceId={Number(id)}
          payload={jadwalPayload()}
          onClose={() => setSalinOpen(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, fontSize: 14, color: '#4b5563' },
  tabBar: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  tabScroll: { paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
    gap: 4,
  },
  tabItemActive: { backgroundColor: '#fef3c7' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#6b7280' },
  tabTextActive: { color: '#b45309' },
  scrollContent: { padding: 14, paddingBottom: 60 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 14 },
  formGroup: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  required: { color: '#ef4444' },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#111827',
    backgroundColor: '#fff',
  },
  inputReadonly: { backgroundColor: '#f3f4f6', color: '#6b7280' },
  hint: { fontSize: 11, color: '#6b7280', marginTop: 4 },
  outlineBtn: {
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 10,
  },
  outlineBtnText: { color: '#b45309', fontSize: 14, fontWeight: '700' },
  deleteBtn: {
    borderWidth: 1,
    borderColor: '#dc2626',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 10,
  },
  deleteBtnText: { color: '#dc2626', fontSize: 14, fontWeight: '700' },
  liburToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  liburText: { fontSize: 11, color: '#6b7280' },
  timeInputOff: { backgroundColor: '#f3f4f6', color: '#9ca3af' },
  submitBtn: {
    backgroundColor: '#f59e0b',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 10,
  },
  btnDisabled: { opacity: 0.6 },
  submitBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  switchLabel: { fontSize: 14, fontWeight: '600', color: '#111827' },
  divider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 12 },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  dayName: { fontSize: 14, fontWeight: '600', color: '#374151', width: 70 },
  timeInputs: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timeInput: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 13,
    width: 76,
    textAlign: 'center',
    backgroundColor: '#fff',
  },
  timeSeparator: { fontSize: 14, color: '#6b7280' },
});
