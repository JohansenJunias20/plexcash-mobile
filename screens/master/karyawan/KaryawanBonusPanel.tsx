import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Modal, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import { BONUS_TYPES, getBonusTypeDescription, getBonusTypeLabel } from './bonusTypeConfig';

interface BonusRule {
  id: number;
  bonus_type: string;
  bonus_name: string;
  bonus_amount: number;
}

interface EmployeeBonus {
  id: number;
  bonus_rule_id: number;
  bonus_type: string;
  bonus_name: string;
  bonus_amount: number;
}

const rupiah = (v: number | string) =>
  'Rp ' + Math.round(Number(v) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Tab "Bonus": bonus yang berlaku untuk karyawan + pengelolaan daftar Bonus Rules
 * (paritas dengan website > Karyawan > Jadwal & Gaji > Bonus). Bonus Rules berlaku global untuk semua karyawan.
 */
export default function KaryawanBonusPanel({ karyawanId }: { karyawanId: number }) {
  const { begin, isCurrent } = useRequestGuard();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<BonusRule[]>([]);
  const [assigned, setAssigned] = useState<EmployeeBonus[]>([]);

  // Modal tambah/edit rule
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [formType, setFormType] = useState(BONUS_TYPES[0].value);
  const [formName, setFormName] = useState('');
  const [formAmount, setFormAmount] = useState('');

  const load = useCallback(async (silent = false) => {
    const requestId = begin();
    if (!silent) setLoading(true);
    try {
      const [rulesRes, assignedRes] = await Promise.all([
        ApiService.authenticatedRequest('/api/bonus-rules'),
        ApiService.authenticatedRequest(`/api/karyawan/bonuses/${karyawanId}`),
      ]);
      if (!isCurrent(requestId)) return;
      setRules(rulesRes?.status && Array.isArray(rulesRes.data) ? rulesRes.data : []);
      setAssigned(assignedRes?.status && Array.isArray(assignedRes.data) ? assignedRes.data : []);
    } catch (e) {
      if (!isCurrent(requestId)) return;
      console.error('Gagal memuat bonus:', e);
      Alert.alert('Error', 'Gagal memuat data bonus');
    } finally {
      if (isCurrent(requestId)) setLoading(false);
    }
  }, [karyawanId, begin, isCurrent]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => Promise<any>, okMsg: string | null, failMsg: string) => {
    try {
      setBusy(true);
      const res = await fn();
      if (res?.status) {
        if (okMsg) Alert.alert('Sukses', okMsg);
        await load(true);
        return true;
      }
      Alert.alert('Gagal', res?.reason || failMsg);
    } catch (e: any) {
      Alert.alert('Error', e.message || failMsg);
    } finally {
      setBusy(false);
    }
    return false;
  };

  const assign = (ruleId: number) =>
    run(
      () => ApiService.authenticatedRequest('/api/karyawan/bonuses', { method: 'POST', body: JSON.stringify({ karyawan_id: karyawanId, bonus_rule_id: ruleId }) }),
      null,
      'Gagal menambahkan bonus'
    );

  const unassign = (ruleId: number) =>
    run(() => ApiService.authenticatedRequest(`/api/karyawan/bonuses/${karyawanId}/${ruleId}`, { method: 'DELETE' }), null, 'Gagal menghapus bonus');

  const openModal = (rule?: BonusRule) => {
    setEditId(rule ? rule.id : null);
    setFormType(rule ? rule.bonus_type : BONUS_TYPES[0].value);
    setFormName(rule ? rule.bonus_name : '');
    setFormAmount(rule ? String(Math.round(Number(rule.bonus_amount) || 0)) : '');
    setModalOpen(true);
  };

  const saveRule = async () => {
    if (!formName.trim() || !formAmount) {
      Alert.alert('Validasi', 'Lengkapi nama dan jumlah bonus');
      return;
    }
    const body = JSON.stringify({ bonus_type: formType, bonus_name: formName.trim(), bonus_amount: parseFloat(formAmount) });
    const ok = await run(
      () => ApiService.authenticatedRequest(editId ? `/api/bonus-rules/${editId}` : '/api/bonus-rules', { method: editId ? 'PATCH' : 'POST', body }),
      'Bonus rule berhasil disimpan',
      'Gagal menyimpan bonus rule'
    );
    if (ok) setModalOpen(false);
  };

  const deleteRule = (rule: BonusRule) => {
    Alert.alert('Hapus Bonus Rule', `Hapus "${rule.bonus_name}"? Bonus ini berlaku untuk semua karyawan.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: () => run(() => ApiService.authenticatedRequest(`/api/bonus-rules/${rule.id}`, { method: 'DELETE' }), 'Bonus rule berhasil dihapus', 'Gagal menghapus bonus rule'),
      },
    ]);
  };

  if (loading) return <ActivityIndicator style={{ marginTop: 30 }} color="#f59e0b" />;

  const available = rules.filter((r) => !assigned.some((a) => a.bonus_rule_id === r.id));

  return (
    <View>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Bonus Karyawan Ini</Text>
        <Text style={styles.hint}>Ketuk X untuk mencabut bonus dari karyawan.</Text>
        <View style={styles.chips}>
          {assigned.length === 0 ? <Text style={styles.empty}>Belum ada bonus</Text> : null}
          {assigned.map((b) => (
            <View key={b.id} style={[styles.chip, styles.chipOn]}>
              <Text style={styles.chipOnText}>{b.bonus_name} - {rupiah(b.bonus_amount)}</Text>
              <TouchableOpacity disabled={busy} onPress={() => unassign(b.bonus_rule_id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={16} color="#92400e" />
              </TouchableOpacity>
            </View>
          ))}
        </View>

        <Text style={[styles.sub, { marginTop: 16 }]}>Tambah bonus</Text>
        <View style={styles.chips}>
          {available.length === 0 ? <Text style={styles.empty}>{rules.length === 0 ? 'Belum ada Bonus Rule. Buat dulu di bawah.' : 'Semua bonus sudah ditambahkan'}</Text> : null}
          {available.map((r) => (
            <TouchableOpacity key={r.id} disabled={busy} style={[styles.chip, styles.chipOff]} onPress={() => assign(r.id)}>
              <Ionicons name="gift-outline" size={14} color="#4b5563" />
              <Text style={styles.chipOffText}>{r.bonus_name} - {rupiah(r.bonus_amount)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={[styles.card, { marginTop: 12 }]}>
        <View style={styles.headRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Daftar Bonus Rules</Text>
            <Text style={styles.hint}>Jenis bonus yang tersedia (berlaku global).</Text>
          </View>
          <TouchableOpacity style={styles.addBtn} onPress={() => openModal()}>
            <Ionicons name="add" size={16} color="#fff" />
            <Text style={styles.addBtnText}>Tambah</Text>
          </TouchableOpacity>
        </View>

        {rules.length === 0 ? <Text style={[styles.empty, { marginTop: 10 }]}>Belum ada Bonus Rule</Text> : null}
        {rules.map((r) => (
          <View key={r.id} style={styles.ruleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.ruleName}>{r.bonus_name}</Text>
              <Text style={styles.ruleSub}>{getBonusTypeLabel(r.bonus_type)}</Text>
              <Text style={styles.ruleAmount}>{rupiah(r.bonus_amount)}</Text>
            </View>
            <TouchableOpacity style={styles.iconBtn} onPress={() => openModal(r)}>
              <Ionicons name="create-outline" size={18} color="#2563eb" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={() => deleteRule(r)}>
              <Ionicons name="trash-outline" size={18} color="#dc2626" />
            </TouchableOpacity>
          </View>
        ))}
      </View>

      <Modal visible={modalOpen} transparent animationType="fade" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>{editId ? 'Edit Bonus Rule' : 'Tambah Bonus Rule'}</Text>

              <Text style={styles.label}>Tipe Bonus</Text>
              {BONUS_TYPES.map((t) => (
                <TouchableOpacity key={t.value} style={[styles.typeRow, formType === t.value && styles.typeRowActive]} onPress={() => setFormType(t.value)}>
                  <Ionicons name={formType === t.value ? 'radio-button-on' : 'radio-button-off'} size={18} color={formType === t.value ? '#f59e0b' : '#9ca3af'} />
                  <Text style={styles.typeText}>{t.label}</Text>
                </TouchableOpacity>
              ))}
              <Text style={styles.hint}>{getBonusTypeDescription(formType)}</Text>

              <Text style={[styles.label, { marginTop: 12 }]}>Nama Bonus</Text>
              <TextInput style={styles.input} value={formName} onChangeText={setFormName} placeholder="Contoh: Bonus Kehadiran Sempurna" />

              <Text style={[styles.label, { marginTop: 12 }]}>Jumlah Bonus (Rp)</Text>
              <TextInput style={styles.input} value={formAmount} onChangeText={(v) => setFormAmount(v.replace(/[^0-9.]/g, ''))} placeholder="100000" keyboardType="numeric" />

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setModalOpen(false)}>
                  <Text style={styles.cancelText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.saveBtn, busy && { opacity: 0.6 }]} disabled={busy} onPress={saveRule}>
                  {busy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.saveText}>Simpan</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 13, fontWeight: '700', color: '#374151' },
  hint: { fontSize: 11, color: '#6b7280', marginTop: 4 },
  empty: { fontSize: 12, color: '#9ca3af' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16 },
  chipOn: { backgroundColor: '#fef3c7' },
  chipOnText: { fontSize: 12, fontWeight: '600', color: '#92400e' },
  chipOff: { backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#e5e7eb' },
  chipOffText: { fontSize: 12, fontWeight: '600', color: '#4b5563' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#f59e0b', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  addBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  ruleRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingVertical: 10, marginTop: 8 },
  ruleName: { fontSize: 14, fontWeight: '700', color: '#111827' },
  ruleSub: { fontSize: 11, color: '#6b7280', marginTop: 2 },
  ruleAmount: { fontSize: 13, fontWeight: '700', color: '#15803d', marginTop: 2 },
  iconBtn: { padding: 8 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modal: { backgroundColor: '#fff', borderRadius: 14, padding: 18, maxHeight: '90%' },
  modalTitle: { fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 12 },
  label: { fontSize: 12, fontWeight: '700', color: '#374151', marginBottom: 6 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 8 },
  typeRowActive: { backgroundColor: '#fffbeb' },
  typeText: { flex: 1, fontSize: 13, color: '#374151' },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#111827', backgroundColor: '#fff' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 18 },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f3f4f6' },
  cancelText: { fontSize: 13, fontWeight: '600', color: '#4b5563' },
  saveBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 8, backgroundColor: '#f59e0b', minWidth: 80, alignItems: 'center' },
  saveText: { fontSize: 13, fontWeight: '700', color: '#fff' },
});
