import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
  TextInput,
  Alert,
  Image,
  StyleSheet,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import ApiService from '../../../services/api';

interface Modul { module_index: number; requirement: string; wajib: boolean }
interface Alasan { id: number; petunjuk: string; modul: Modul[]; contoh_foto: string[] }
interface Opsi {
  status_shopee: string;
  bisa_tawar_retur_barang: boolean;
  alasan_tidak_bisa_tawar: string;
  bisa_sanggah: boolean;
  alasan_tidak_bisa_sanggah: string;
  alasan_sanggahan: Alasan[];
  solusi_saat_ini?: string;
  batas_kompensasi_penjual?: number | null;
}
interface Foto { uri: string; base64: string }

interface Props {
  returnSn: string;
  idEcommerce: number;
  /** dipanggil setelah aksi berhasil agar daftar retur dimuat ulang */
  onDone: () => void;
}

/**
 * Aksi penjual atas retur Shopee (paritas dengan web ShopeeAksiRetur.tsx): tolak "dana saja" dengan menawarkan
 * retur barang + dana, atau ajukan sanggahan beserta foto bukti. Opsi dibaca live dari Shopee; tombol hanya aktif
 * bila Shopee mengizinkan. Aksi langsung terkirim ke Shopee/pembeli dan tidak mengubah stok/jurnal PlexSeller.
 */
export default function ShopeeAksiRetur({ returnSn, idEcommerce, onDone }: Props) {
  const [opsi, setOpsi] = useState<Opsi | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState('');
  const [sibuk, setSibuk] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [alasanId, setAlasanId] = useState<number | null>(null);
  const [foto, setFoto] = useState<{ [modul: number]: Foto[] }>({});
  const [email, setEmail] = useState('');
  const [teks, setTeks] = useState('');
  const [progres, setProgres] = useState('');

  // Anti respons usang (AGENTS #35): pindah retur/toko saat memuat tidak boleh menampilkan opsi retur sebelumnya.
  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setGalat('');
    setOpsi(null);
    ApiService.post('/returonline/shopee/opsi', { return_sn: returnSn, id_ecommerce: idEcommerce })
      .then((res: any) => {
        if (batal) return;
        if (res?.status) setOpsi(res.data);
        else setGalat(String(res?.reason || 'Gagal memuat opsi Shopee'));
      })
      .catch((e: any) => { if (!batal) setGalat(String(e?.message || 'Gagal memuat opsi Shopee')); })
      .finally(() => { if (!batal) setMemuat(false); });
    return () => { batal = true; };
  }, [returnSn, idEcommerce]);

  const tawar = () => {
    Alert.alert(
      'Tolak dana saja?',
      'Pembeli akan ditawari mengembalikan barang beserta dananya. Penawaran langsung dikirim lewat Shopee dan tidak bisa ditarik dari sini.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Kirim penawaran',
          style: 'destructive',
          onPress: async () => {
            setSibuk(true);
            try {
              const res: any = await ApiService.post('/returonline/shopee/tawar', { return_sn: returnSn, id_ecommerce: idEcommerce });
              if (res?.status) { Alert.alert('Terkirim', res.message || 'Penawaran dikirim'); onDone(); }
              else Alert.alert('Gagal', String(res?.reason || 'Gagal mengirim penawaran'));
            } catch (e: any) {
              Alert.alert('Gagal', String(e?.message || e));
            } finally { setSibuk(false); }
          },
        },
      ],
    );
  };

  const alasanDipilih = opsi?.alasan_sanggahan.find(a => a.id === alasanId) || null;

  const pilihFoto = async (modul: number) => {
    const izin = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!izin.granted) { Alert.alert('Izin ditolak', 'Izin galeri dibutuhkan untuk melampirkan foto bukti.'); return; }
    const hasil = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.7,
      base64: true,
    });
    if (hasil.canceled || !hasil.assets?.length) return;
    const baru: Foto[] = hasil.assets.filter(a => !!a.base64).map(a => ({ uri: a.uri, base64: `data:${a.mimeType || 'image/jpeg'};base64,${a.base64}` }));
    setFoto(prev => ({ ...prev, [modul]: [...(prev[modul] || []), ...baru] }));
  };

  const kirimSanggahan = async () => {
    if (!alasanDipilih) { Alert.alert('Pilih alasan', 'Pilih alasan sanggahan dulu.'); return; }
    const kurang = alasanDipilih.modul.find(m => m.wajib && !(foto[m.module_index]?.length));
    if (kurang) { Alert.alert('Foto wajib', kurang.requirement); return; }
    Alert.alert('Kirim sanggahan ke Shopee?', 'Sanggahan langsung dikirim dan akan ditinjau Shopee.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Kirim',
        style: 'destructive',
        onPress: async () => {
          setSibuk(true);
          try {
            const image_list: { module_index: number; image_url: string[] }[] = [];
            for (const m of alasanDipilih.modul) {
              const daftar = foto[m.module_index] || [];
              const urls: string[] = [];
              for (let i = 0; i < daftar.length; i++) {
                setProgres(`Mengunggah foto ${m.module_index}.${i + 1} dari ${daftar.length}...`);
                const up: any = await ApiService.post('/returonline/shopee/bukti', { return_sn: returnSn, id_ecommerce: idEcommerce, image_base64: daftar[i].base64 });
                if (!up?.status) throw new Error(`Unggah foto gagal: ${up?.reason || ''}`);
                urls.push(up.url);
              }
              if (urls.length) image_list.push({ module_index: m.module_index, image_url: urls });
            }
            setProgres('Mengirim sanggahan...');
            const res: any = await ApiService.post('/returonline/shopee/sanggah', {
              return_sn: returnSn, id_ecommerce: idEcommerce, email: email.trim(), dispute_reason_id: alasanDipilih.id, dispute_text_reason: teks, image_list,
            });
            if (res?.status) { setDialog(false); Alert.alert('Terkirim', res.message || 'Sanggahan dikirim'); onDone(); }
            else Alert.alert('Gagal', String(res?.reason || 'Gagal mengirim sanggahan'));
          } catch (e: any) {
            Alert.alert('Gagal', String(e?.message || e));
          } finally { setSibuk(false); setProgres(''); }
        },
      },
    ]);
  };

  return (
    <View style={s.kotak}>
      <Text style={s.judul}>TINDAKAN DI SHOPEE</Text>
      <Text style={s.deskripsi}>Aksi ini langsung dikirim ke Shopee/pembeli, tidak mengubah stok & jurnal PlexSeller.</Text>
      {memuat && <ActivityIndicator color="#EE4D2D" style={{ marginVertical: 8 }} />}
      {!memuat && !!galat && <Text style={s.galat}>{galat}</Text>}
      {!memuat && opsi && (
        <>
          <Text style={s.status}>
            Status di Shopee: <Text style={{ fontWeight: '700' }}>{opsi.status_shopee || '-'}</Text>
            {opsi.solusi_saat_ini === 'REFUND' ? ' · pembeli minta dana saja' : opsi.solusi_saat_ini === 'RETURN_REFUND' ? ' · retur barang + dana' : ''}
          </Text>
          <TouchableOpacity
            style={[s.tombol, { backgroundColor: '#d97706' }, (sibuk || !opsi.bisa_tawar_retur_barang) && s.tombolMati]}
            disabled={sibuk || !opsi.bisa_tawar_retur_barang}
            onPress={tawar}
          >
            <Ionicons name="return-down-back" size={18} color="#fff" style={{ marginRight: 6 }} />
            <Text style={s.tombolTeks}>TOLAK DANA SAJA · MINTA RETUR BARANG + DANA</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.tombol, { backgroundColor: '#dc2626' }, (sibuk || !opsi.bisa_sanggah) && s.tombolMati]}
            disabled={sibuk || !opsi.bisa_sanggah}
            onPress={() => { setAlasanId(opsi.alasan_sanggahan[0]?.id ?? null); setFoto({}); setDialog(true); }}
          >
            <Ionicons name="hammer-outline" size={18} color="#fff" style={{ marginRight: 6 }} />
            <Text style={s.tombolTeks}>AJUKAN SANGGAHAN KE SHOPEE</Text>
          </TouchableOpacity>
          {!opsi.bisa_tawar_retur_barang && <Text style={s.catatan}>Tawar retur barang: {opsi.alasan_tidak_bisa_tawar}</Text>}
          {!opsi.bisa_sanggah && <Text style={s.catatan}>Sanggahan: {opsi.alasan_tidak_bisa_sanggah}</Text>}
          {!!opsi.batas_kompensasi_penjual && (
            <Text style={s.catatan}>
              Permintaan kompensasi penjual (lewat Seller Centre) sampai {new Date(opsi.batas_kompensasi_penjual * 1000).toLocaleString('id-ID')}.
            </Text>
          )}
        </>
      )}

      <Modal visible={dialog} animationType="slide" transparent onRequestClose={() => !sibuk && setDialog(false)}>
        <View style={s.overlay}>
          <View style={s.sheet}>
            <View style={s.sheetHeader}>
              <Text style={s.sheetJudul}>Ajukan sanggahan ke Shopee</Text>
              <TouchableOpacity disabled={sibuk} onPress={() => setDialog(false)}>
                <Ionicons name="close" size={24} color="#1f2937" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
              <Text style={s.label}>Alasan sanggahan</Text>
              {opsi?.alasan_sanggahan.map(a => (
                <TouchableOpacity key={a.id} style={s.radioBaris} onPress={() => { setAlasanId(a.id); setFoto({}); }}>
                  <Ionicons name={alasanId === a.id ? 'radio-button-on' : 'radio-button-off'} size={20} color="#dc2626" />
                  <Text style={s.radioTeks}>{a.modul.map(m => m.requirement).join(' + ') || a.petunjuk}</Text>
                </TouchableOpacity>
              ))}
              {alasanDipilih && (
                <View style={{ marginTop: 12 }}>
                  <Text style={s.catatan}>{alasanDipilih.petunjuk}</Text>
                  {alasanDipilih.modul.map(m => (
                    <View key={m.module_index} style={{ marginTop: 12 }}>
                      <Text style={s.label}>{m.requirement}{m.wajib ? ' *' : ' (opsional)'}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                        {(foto[m.module_index] || []).map((f, i) => (
                          <TouchableOpacity
                            key={i}
                            onPress={() => setFoto(prev => ({ ...prev, [m.module_index]: (prev[m.module_index] || []).filter((_, k) => k !== i) }))}
                            style={s.thumb}
                          >
                            <Image source={{ uri: f.uri }} style={{ width: '100%', height: '100%' }} />
                            <View style={s.thumbHapus}><Ionicons name="close" size={14} color="#fff" /></View>
                          </TouchableOpacity>
                        ))}
                        <TouchableOpacity style={[s.thumb, s.thumbTambah]} onPress={() => pilihFoto(m.module_index)} disabled={sibuk}>
                          <Ionicons name="add" size={28} color="#6b7280" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {alasanDipilih.contoh_foto.length > 0 && (
                    <TouchableOpacity onPress={() => Linking.openURL(alasanDipilih.contoh_foto[0])}>
                      <Text style={[s.catatan, { color: '#2563eb', marginTop: 8 }]}>Lihat contoh foto dari Shopee</Text>
                    </TouchableOpacity>
                  )}
                  <Text style={[s.label, { marginTop: 14 }]}>Email (kosong = email akun Anda)</Text>
                  <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
                  <Text style={[s.label, { marginTop: 10 }]}>Penjelasan (opsional)</Text>
                  <TextInput style={[s.input, { height: 80, textAlignVertical: 'top' }]} value={teks} onChangeText={setTeks} multiline maxLength={500} />
                </View>
              )}
              {!!progres && <Text style={[s.catatan, { color: '#2563eb', marginTop: 12 }]}>{progres}</Text>}
            </ScrollView>
            <View style={s.sheetFooter}>
              <TouchableOpacity disabled={sibuk} onPress={() => setDialog(false)} style={[s.tombolFooter, { backgroundColor: '#e5e7eb' }]}>
                <Text style={{ fontWeight: '700', color: '#374151' }}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={sibuk || !alasanDipilih}
                onPress={kirimSanggahan}
                style={[s.tombolFooter, { backgroundColor: '#dc2626' }, (sibuk || !alasanDipilih) && s.tombolMati]}
              >
                {sibuk ? <ActivityIndicator color="#fff" /> : <Text style={{ fontWeight: '700', color: '#fff' }}>Kirim sanggahan</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  kotak: { borderWidth: 1.5, borderColor: '#fdba74', backgroundColor: '#fff7ed', borderRadius: 10, padding: 14, marginBottom: 12 },
  judul: { fontSize: 13, fontWeight: '800', color: '#EE4D2D', marginBottom: 4 },
  deskripsi: { fontSize: 11, color: '#6b7280', marginBottom: 10 },
  galat: { color: '#dc2626', fontSize: 12 },
  status: { fontSize: 12, color: '#374151', marginBottom: 10 },
  tombol: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingVertical: 11, paddingHorizontal: 8, marginBottom: 8 },
  tombolMati: { opacity: 0.4 },
  tombolTeks: { color: '#fff', fontWeight: '700', fontSize: 12, flexShrink: 1, textAlign: 'center' },
  catatan: { fontSize: 11, color: '#6b7280', marginTop: 2 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '92%' },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  sheetJudul: { fontSize: 16, fontWeight: '700', color: '#111827' },
  sheetFooter: { flexDirection: 'row', gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  tombolFooter: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingVertical: 12 },
  label: { fontSize: 13, fontWeight: '600', color: '#111827', marginBottom: 4 },
  radioBaris: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  radioTeks: { flex: 1, marginLeft: 8, fontSize: 13, color: '#374151' },
  thumb: { width: 76, height: 76, borderRadius: 8, marginRight: 8, marginBottom: 8, overflow: 'hidden', backgroundColor: '#e5e7eb' },
  thumbTambah: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: '#9ca3af' },
  thumbHapus: { position: 'absolute', top: 2, right: 2, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 10, padding: 2 },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, color: '#111827' },
});
