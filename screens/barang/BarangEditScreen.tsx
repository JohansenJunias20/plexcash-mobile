import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { AppStackParamList } from '../../navigation/RootNavigator';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import ApiService, { API_BASE_URL } from '../../services/api';
import { getTokenAuth } from '../../services/token';
import { useAuth } from '../../context/AuthContext';

interface ItemForm {
  id?: number;
  sku: string;
  nama: string;
  merk: string;
  kategori: string;
  satuan: string;
  minstok: number;
  berat: number;
  hargajual: number;
  hargajual2: number;
  sync_stock: boolean;
}

type Route = RouteProp<AppStackParamList, 'BarangEdit'>;

type Nav = NativeStackNavigationProp<AppStackParamList, 'BarangEdit'>;

export default function BarangEditScreen(): JSX.Element {
  const navigation = useNavigation<Nav>();
  const route = useRoute<Route>();
  const id = route.params?.id;
  // Salin Produk: formulir produk BARU terisi dari produk lain (stok/HPP/harga beli tidak ikut disalin)
  const copyFromId = id ? undefined : route.params?.copyFromId;
  const [copyDari, setCopyDari] = useState<string>('');

  const [loading, setLoading] = useState(!!id || !!copyFromId);
  const [saving, setSaving] = useState(false);
  // Harga Jual Online hanya boleh diubah pada barang yang sudah ada bila Sync Price menyala (sama seperti Master Barang di website).
  // false hanya bila setting terbaca dan tidak aktif; gagal memuat setting tidak memblokir pengisian harga.
  const [syncPriceOff, setSyncPriceOff] = useState(false);
  const [form, setForm] = useState<ItemForm>({
    sku: '', nama: '', merk: '', kategori: '', satuan: '', minstok: 0, berat: 0, hargajual: 0, hargajual2: 0, sync_stock: false,
  });

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const token = await getTokenAuth();
        if (!token) { Alert.alert('Session expired', 'Please login'); return; }
        const res = await fetch(`${API_BASE_URL}/get/masterbarang/condition/and/id:equal:${id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.status && data.data?.[0]) {
          const it = data.data[0];
          setForm({
            id: it.id,
            sku: it.sku || '',
            nama: it.nama || '',
            merk: it.merk || '',
            kategori: it.kategori || '',
            satuan: it.satuan || '',
            minstok: Number(it.minstok) || 0,
            berat: Number(it.berat) || 0,
            hargajual: Number(it.hargajual) || 0,
            hargajual2: Number(it.hargajual2) || 0,
            sync_stock: Boolean(it.sync_stock),
          });
        } else {
          Alert.alert('Error', data.reason || 'Failed to load item');
        }
      } catch (e) {
        Alert.alert('Error', 'Network error');
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  // Salin Produk: muat produk sumber, kosongkan id, dan usulkan SKU baru yang belum dipakai
  useEffect(() => {
    if (!copyFromId) return;
    let cancelled = false; // anti respons usang
    (async () => {
      try {
        const token = await getTokenAuth();
        if (!token) { Alert.alert('Session expired', 'Please login'); return; }
        const headers = { Authorization: `Bearer ${token}` };
        const res = await fetch(`${API_BASE_URL}/get/masterbarang/condition/and/id:equal:${copyFromId}`, { headers });
        const data = await res.json();
        if (cancelled) return;
        if (!(data.status && data.data?.[0])) {
          Alert.alert('Error', data.reason || 'Produk sumber tidak ditemukan');
          return;
        }
        const it = data.data[0];
        const skuAsal = String(it.sku || '').trim();
        // Cari SKU kosong: <sku>-2, -3, ... (maks 20 percobaan); bila SKU asal kosong, biarkan kosong
        let skuBaru = '';
        if (skuAsal) {
          const dasar = skuAsal.replace(/-\d+$/, '');
          for (let n = 2; n <= 21; n++) {
            const calon = `${dasar}-${n}`;
            const cek = await fetch(`${API_BASE_URL}/get/masterbarang/condition/and/sku:equal:${encodeURIComponent(calon)}`, { headers });
            const j = await cek.json();
            if (cancelled) return;
            if (!(j.status && j.data?.length)) { skuBaru = calon; break; }
          }
        }
        setCopyDari(String(it.nama || skuAsal || `#${copyFromId}`));
        setForm({
          sku: skuBaru,
          nama: it.nama || '',
          merk: it.merk || '',
          kategori: it.kategori || '',
          satuan: it.satuan || '',
          minstok: Number(it.minstok) || 0,
          berat: Number(it.berat) || 0,
          hargajual: Number(it.hargajual) || 0,
          hargajual2: Number(it.hargajual2) || 0,
          sync_stock: Boolean(it.sync_stock),
        });
      } catch (e) {
        if (!cancelled) Alert.alert('Error', 'Network error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [copyFromId]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await ApiService.get('/get/settings');
        if (cancelled) return;
        if (res?.status && Array.isArray(res.data)) {
          setSyncPriceOff(res.data.find((s: any) => s.setting === 'sync_price')?.value !== 'true');
        }
      } catch (e) {
        // abaikan: harga tidak diblokir bila setting tidak bisa dimuat
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  const lockOnlinePrice = !!id && syncPriceOff;

  const save = async () => {
    try {
      setSaving(true);
      const token = await getTokenAuth();
      if (!token) { Alert.alert('Session expired', 'Please login'); return; }
      if (id) {
        const res = await fetch(`${API_BASE_URL}/masterbarang`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ id: { key: 'id', value: id }, data: [{
            sku: form.sku, nama: form.nama, merk: form.merk, kategori: form.kategori, satuan: form.satuan,
            minstok: form.minstok, berat: form.berat, hargajual: form.hargajual, sync_stock: form.sync_stock,
            ...(lockOnlinePrice ? {} : { hargajual2: form.hargajual2 }),
          }]})
        });
        const json = await res.json();
        if (!json.status) throw new Error(json.reason || 'Update failed');
        Alert.alert('Success', 'Saved');
        if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.navigate('BarangList');
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/masterbarang`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ data: [{
            stok_online: 0, nama: form.nama, merk: form.merk, satuan: form.satuan, kategori: form.kategori,
            hargajual: form.hargajual, hargajual2: form.hargajual2, hargabeli: 0, stok: 0, minstok: form.minstok,
            pesan: false, berat: form.berat, sku: form.sku, barcode: '', hpp: 0,
          }]})
        });
        const json = await res.json();
        if (!json.status) throw new Error(json.reason || 'Create failed');
        Alert.alert('Success', 'Created');
        
        let newId = json.id || json.insertId || (json.data && json.data.id) || (json.data && json.data[0] && json.data[0].id);
        if (!newId && form.sku) {
          try {
            const resCheck = await fetch(`${API_BASE_URL}/get/masterbarang/condition/and/sku:equal:${form.sku}`, {
              headers: { Authorization: `Bearer ${token}` }
            });
            const jsonCheck = await resCheck.json();
            if (jsonCheck.status && jsonCheck.data?.[0]) {
              newId = jsonCheck.data[0].id;
            }
          } catch(e) {}
        }

        const returnTo = (route.params as any)?.returnTo;
        if (returnTo) {
          navigation.navigate({
            name: returnTo,
            params: { newBarang: { ...form, id: newId || 0 } },
            merge: true,
          } as any);
        } else if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.navigate('BarangList');
        }
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 12 }}>
      {copyDari ? (
        <View style={styles.copyNote}>
          <Text style={styles.copyNoteTitle}>Salinan dari: {copyDari}</Text>
          <Text style={styles.copyNoteBody}>
            SKU sudah diusulkan otomatis. Ubah nama/merek/SKU sesuai produk baru. Stok, HPP, dan harga beli dimulai dari 0 (tidak disalin).
          </Text>
        </View>
      ) : null}
      <Text style={styles.label}>SKU</Text>
      <TextInput style={styles.input} value={form.sku} onChangeText={(v) => setForm(s => ({ ...s, sku: v }))} />
      <Text style={styles.label}>Nama</Text>
      <TextInput style={styles.input} value={form.nama} onChangeText={(v) => setForm(s => ({ ...s, nama: v }))} />
      <Text style={styles.label}>Merk</Text>
      <TextInput style={styles.input} value={form.merk} onChangeText={(v) => setForm(s => ({ ...s, merk: v }))} />
      <Text style={styles.label}>Kategori</Text>
      <TextInput style={styles.input} value={form.kategori} onChangeText={(v) => setForm(s => ({ ...s, kategori: v }))} />
      <Text style={styles.label}>Satuan</Text>
      <TextInput style={styles.input} value={form.satuan} onChangeText={(v) => setForm(s => ({ ...s, satuan: v }))} />

      <Text style={styles.label}>Min Stok</Text>
      <TextInput style={styles.input} keyboardType="numeric" value={String(form.minstok)} onChangeText={(v) => setForm(s => ({ ...s, minstok: Number(v) || 0 }))} />

      <Text style={styles.label}>Berat (gram)</Text>
      <TextInput style={styles.input} keyboardType="numeric" value={String(form.berat)} onChangeText={(v) => setForm(s => ({ ...s, berat: Math.max(0, Math.round(Number(v) || 0)) }))} />

      <Text style={styles.label}>Harga Jual Offline</Text>
      <TextInput style={styles.input} keyboardType="numeric" value={String(form.hargajual)} onChangeText={(v) => setForm(s => ({ ...s, hargajual: Number(v) || 0 }))} />
      <Text style={styles.label}>Harga Jual Online</Text>
      <TextInput
        style={[styles.input, lockOnlinePrice && styles.inputLocked]}
        keyboardType="numeric"
        value={String(form.hargajual2)}
        editable={!lockOnlinePrice}
        onChangeText={(v) => setForm(s => ({ ...s, hargajual2: Number(v) || 0 }))}
      />
      {lockOnlinePrice ? (
        <View style={styles.lockNote}>
          <Text style={styles.lockNoteTitle}>Harga Jual Online dikunci</Text>
          <Text style={styles.lockNoteBody}>
            Sinkronisasi harga belum aktif, jadi harga ke marketplace tidak akan terkirim. Buka Pengaturan, aktifkan "Sync Price", lalu simpan. Setelah itu kolom ini bisa diubah.
          </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Settingscreen')}>
            <Text style={styles.lockNoteLink}>Buka Pengaturan ›</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={{ height: 12 }} />
      <TouchableOpacity style={styles.save} onPress={save} disabled={saving}>
        <Text style={{ color: 'white', fontWeight: '600' }}>{saving ? 'Saving...' : 'Save'}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: 12, marginBottom: 4, color: '#374151', fontWeight: '600' },
  input: { borderColor: '#E5E7EB', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, height: 42 },
  inputLocked: { backgroundColor: '#F3F4F6', color: '#9CA3AF' },
  copyNote: { backgroundColor: '#EFF6FF', borderColor: '#3B82F6', borderWidth: 1, borderRadius: 8, padding: 10 },
  copyNoteTitle: { color: '#1D4ED8', fontWeight: '700', marginBottom: 2 },
  copyNoteBody: { color: '#374151', fontSize: 13, lineHeight: 18 },
  lockNote: { backgroundColor: '#FFFBEB', borderColor: '#F59E0B', borderWidth: 1, borderRadius: 8, padding: 10, marginTop: 8 },
  lockNoteTitle: { color: '#B45309', fontWeight: '700', marginBottom: 2 },
  lockNoteBody: { color: '#374151', fontSize: 13, lineHeight: 18 },
  lockNoteLink: { color: '#D97706', fontWeight: '600', marginTop: 6 },
  save: { backgroundColor: '#10b981', alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 10, marginTop: 16 },
});

