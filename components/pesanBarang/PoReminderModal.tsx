import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, Modal, Platform, ScrollView, TouchableOpacity, TextInput, Switch, ActivityIndicator, Alert, FlatList,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import ApiService from '../../services/api';
import AppDateTimePicker from '../AppDateTimePicker';
import { useScreenInsets } from '../../hooks/useScreenInsets';

/**
 * Reminder PO via Email (menu Pesan Barang), sama dengan dialog web PoReminderDialog:
 * pengaturan per tenant di server, email dikirim service server. Layar ini hanya mengatur, pratinjau, dan "Kirim sekarang".
 * Semua permintaan dijaga dari respons usang (aturan 35).
 */

interface BarangRef { id: number; sku: string; nama: string }
interface PoReminderForm {
  enabled: boolean;
  recipients: string[];
  interval_weeks: number;
  weekday: number;
  send_hour: number;
  send_minute: number;
  scope: { kategori: string[]; supplier: string[]; merk: string[]; status: string[] };
  exclude: { barang: BarangRef[]; kategori: string[]; supplier: string[] };
  columns: string[];
  /** Opsional: bagian "Stok menipis" di PDF. Server lama tanpa field ini = nonaktif. */
  low_stock?: { enabled: boolean; below: number | '' };
}

const WEEKDAYS = [
  { value: 1, label: 'Sen' }, { value: 2, label: 'Sel' }, { value: 3, label: 'Rab' }, { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' }, { value: 6, label: 'Sab' }, { value: 0, label: 'Min' },
];
const STATUS_OPTIONS = ['Terlambat', 'Order Sekarang', 'Siapkan PO'];
const COLUMN_OPTIONS = [
  { key: 'gambar', label: 'Gambar' }, { key: 'sku', label: 'SKU' }, { key: 'nama', label: 'Nama' },
  { key: 'kategori', label: 'Kategori' }, { key: 'merk', label: 'Merk' }, { key: 'supplier', label: 'Supplier' },
  { key: 'stok', label: 'Stok' }, { key: 'po_pending', label: 'PO pending' }, { key: 'terjual_30d', label: 'Terjual 30 hari' },
  { key: 'lead_time', label: 'Lead time' }, { key: 'cukup_untuk', label: 'Cukup untuk (hari)' }, { key: 'qty_po', label: 'Qty PO' },
  { key: 'nilai', label: 'Nilai (harga beli x qty)' }, { key: 'catatan', label: 'Catatan' },
];

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
const isValidEmail = (s: string) => EMAIL_RE.test(String(s || '').trim().toLowerCase());
const parseRecipients = (list: string[]) => {
  const out: string[] = [];
  for (const r of list) for (const part of String(r || '').split(/[\s,;]+/)) {
    const e = part.trim().toLowerCase();
    if (e && !out.includes(e)) out.push(e);
  }
  return out;
};
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const pad2 = (n: number) => String(n).padStart(2, '0');
const formatWib = (ms: number | null | undefined) => {
  if (ms === null || ms === undefined || !isFinite(Number(ms))) return '-';
  const d = new Date(Number(ms) + 7 * 3600 * 1000);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} WIB`;
};

function validateForm(f: PoReminderForm): string | null {
  const rec = parseRecipients(f.recipients);
  if (rec.length > 10) return 'Maksimal 10 penerima';
  const bad = rec.find((r) => !isValidEmail(r));
  if (bad) return `Alamat email tidak valid: ${bad}`;
  if (f.enabled && rec.length === 0) return 'Isi minimal satu penerima email';
  if (!f.columns.length) return 'Pilih minimal satu kolom';
  if (f.scope.status.length === 0) return 'Pilih minimal satu status';
  if (f.low_stock?.enabled) {
    const b = Number(f.low_stock.below);
    if (f.low_stock.below === '' || !Number.isInteger(b) || b < 1 || b > 100000) return 'Batas stok menipis harus angka bulat 1 sampai 100000';
  }
  return null;
}

/** Pilihan banyak dari daftar (kategori/supplier/merk) dengan pencarian, dibuka sebagai modal. */
function MultiPick({ label, options, value, onChange, disabled }: {
  label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const insets = useScreenInsets();
  const shown = options.filter((o) => o.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <View style={{ marginBottom: 10 }}>
      <View style={styles.rowBetween}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <TouchableOpacity disabled={disabled} onPress={() => { setQ(''); setOpen(true); }}>
          <Text style={[styles.link, disabled && { color: '#9CA3AF' }]}>{value.length ? 'Ubah' : 'Pilih'}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.chipWrap}>
        {value.length === 0 ? <Text style={styles.muted}>Semua</Text> : value.map((v) => (
          <TouchableOpacity key={v} style={styles.chipOn} disabled={disabled} onPress={() => onChange(value.filter((x) => x !== v))}>
            <Text style={styles.chipOnText}>{v}  ×</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={[styles.full, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{label}</Text>
            <TouchableOpacity onPress={() => setOpen(false)} hitSlop={8}><Text style={styles.link}>Selesai</Text></TouchableOpacity>
          </View>
          <TextInput style={styles.input} placeholder="Cari…" value={q} onChangeText={setQ} />
          <FlatList
            data={shown}
            keyExtractor={(o) => o}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.pickRow} onPress={() => onChange(toggle(value, item))}>
                <Ionicons name={value.includes(item) ? 'checkbox' : 'square-outline'} size={20} color="#4F46E5" />
                <Text style={styles.pickText}>{item}</Text>
              </TouchableOpacity>
            )}
            ListEmptyComponent={<Text style={[styles.muted, { padding: 16 }]}>Tidak ada pilihan</Text>}
          />
        </View>
      </Modal>
    </View>
  );
}

export default function PoReminderModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useScreenInsets();
  const [form, setForm] = useState<PoReminderForm | null>(null);
  const [state, setState] = useState<any>({});
  const [log, setLog] = useState<any[]>([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [options, setOptions] = useState({ kategori: [] as string[], supplier: [] as string[], merk: [] as string[] });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'send' | 'preview'>('');
  const [emailInput, setEmailInput] = useState('');
  const [showTime, setShowTime] = useState(false);
  const [barangQ, setBarangQ] = useState('');
  const [barangOptions, setBarangOptions] = useState<BarangRef[]>([]);
  const [barangLoading, setBarangLoading] = useState(false);
  // pdf_base64: email kini berupa lampiran PDF (server baru); iOS bisa menampilkannya, Android memakai html daftar kartu
  const [preview, setPreview] = useState<{ html: string; count: number; bytes: number; truncated: boolean; pdf_base64?: string | null } | null>(null);

  const loadId = useRef(0);
  const searchId = useRef(0);
  const actionId = useRef(0);
  const searchTimer = useRef<any>(null);

  useEffect(() => {
    if (!visible) { loadId.current++; searchId.current++; actionId.current++; return; }
    const id = ++loadId.current;
    setLoading(true);
    setForm(null);
    Promise.all([ApiService.get('/get/po-reminder/settings'), ApiService.get('/get/po-reminder/options')])
      .then(([s, o]) => {
        if (id !== loadId.current) return;
        if (s?.status) {
          setForm(s.data.settings);
          setState(s.data.state || {});
          setLog(s.data.log || []);
          setTableMissing(!!s.data.table_missing);
        } else Alert.alert('Gagal', s?.reason || 'Gagal memuat pengaturan');
        if (o?.status) setOptions({ kategori: o.data.kategori || [], supplier: o.data.supplier || [], merk: o.data.merk || [] });
      })
      .catch((e) => { if (id === loadId.current) Alert.alert('Gagal', String(e?.message || e)); })
      .finally(() => { if (id === loadId.current) setLoading(false); });
  }, [visible]);

  const cariBarang = (q: string) => {
    setBarangQ(q);
    clearTimeout(searchTimer.current);
    const term = q.trim();
    if (term.length < 2) { searchId.current++; setBarangOptions([]); setBarangLoading(false); return; }
    searchTimer.current = setTimeout(() => {
      const id = ++searchId.current;
      setBarangLoading(true);
      ApiService.get(`/get/po-reminder/search-barang?q=${encodeURIComponent(term)}`)
        .then((r) => { if (id === searchId.current) setBarangOptions(r?.status ? r.data : []); })
        .catch(() => { if (id === searchId.current) setBarangOptions([]); })
        .finally(() => { if (id === searchId.current) setBarangLoading(false); });
    }, 300);
  };

  const run = async (kind: 'save' | 'send' | 'preview') => {
    if (!form) return;
    const err = validateForm(form);
    if (err) { Alert.alert('Periksa isian', err); return; }
    const id = ++actionId.current;
    setBusy(kind);
    try {
      const payload = { ...form, recipients: parseRecipients(form.recipients) };
      if (kind === 'save') {
        const j = await ApiService.post('/post/po-reminder/settings', { settings: payload });
        if (id !== actionId.current) return;
        if (!j?.status) Alert.alert('Gagal', j?.reason || 'Gagal menyimpan');
        else { setForm(j.data.settings); setState(j.data.state || {}); Alert.alert('Tersimpan', 'Pengaturan Reminder PO disimpan.'); }
      } else if (kind === 'preview') {
        const j = await ApiService.post('/post/po-reminder/preview', { settings: payload });
        if (id !== actionId.current) return;
        if (!j?.status) Alert.alert('Gagal', j?.reason || 'Gagal membuat pratinjau');
        else setPreview(j.data);
      } else {
        const j = await ApiService.post('/post/po-reminder/send-now', { settings: payload });
        if (id !== actionId.current) return;
        if (!j?.status) Alert.alert('Gagal', j?.reason || 'Gagal mengirim');
        else {
          setState(j.data.state || {});
          Alert.alert('Terkirim', `Email uji terkirim ke ${(j.data.recipients || []).join(', ')} (${j.data.count} barang).`);
          ApiService.get('/get/po-reminder/settings').then((s) => { if (id === actionId.current && s?.status) setLog(s.data.log || []); }).catch(() => {});
        }
      }
    } catch (e: any) {
      if (id === actionId.current) Alert.alert('Gagal', String(e?.message || e));
    } finally {
      if (id === actionId.current) setBusy('');
    }
  };

  const disabled = !!busy || tableMissing;
  const set = (patch: Partial<PoReminderForm>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const tambahEmail = () => {
    if (!form) return;
    const baru = parseRecipients([...form.recipients, emailInput]);
    set({ recipients: baru });
    setEmailInput('');
  };
  const lastLine = state?.last_status
    ? `${state.last_status === 'terkirim' ? 'Terkirim' : 'Gagal'} (${state.last_trigger === 'manual' ? 'manual' : 'terjadwal'}) ${formatWib(state.last_attempt_at)}${state.last_item_count != null ? `, ${state.last_item_count} barang` : ''}${state.last_error ? `: ${state.last_error}` : ''}`
    : 'Belum pernah dikirim';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.full, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} hitSlop={8}><Ionicons name="close" size={24} color="#374151" /></TouchableOpacity>
          <Text style={styles.headerTitle}>Reminder PO via Email</Text>
          <View style={{ width: 24 }} />
        </View>

        {loading || !form ? (
          <View style={{ padding: 40, alignItems: 'center' }}>{loading ? <ActivityIndicator color="#4F46E5" /> : <Text style={styles.muted}>Pengaturan tidak tersedia</Text>}</View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + 120 }} keyboardShouldPersistTaps="handled">
            {tableMissing && (
              <View style={styles.warn}><Text style={styles.warnText}>Fitur ini belum aktif di database Anda (menunggu migrasi). Pengaturan belum bisa disimpan.</Text></View>
            )}

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{form.enabled ? 'Reminder aktif' : 'Reminder nonaktif'}</Text>
                <Switch value={form.enabled} disabled={disabled} onValueChange={(v) => set({ enabled: v })} trackColor={{ true: '#4F46E5' }} />
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Penerima email (maks. 10)</Text>
              <View style={styles.chipWrap}>
                {form.recipients.map((r) => (
                  <TouchableOpacity key={r} disabled={disabled} style={[styles.chipOn, !isValidEmail(r) && styles.chipBad]} onPress={() => set({ recipients: form.recipients.filter((x) => x !== r) })}>
                    <Text style={[styles.chipOnText, !isValidEmail(r) && { color: '#B91C1C' }]}>{r}  ×</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.row}>
                <TextInput style={[styles.input, { flex: 1, marginHorizontal: 0 }]} editable={!disabled} placeholder="email@contoh.com" autoCapitalize="none" keyboardType="email-address"
                  value={emailInput} onChangeText={setEmailInput} onSubmitEditing={tambahEmail} />
                <TouchableOpacity style={styles.addBtn} disabled={disabled || !emailInput.trim()} onPress={tambahEmail}>
                  <Text style={styles.addBtnText}>Tambah</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Jadwal (WIB)</Text>
              <Text style={styles.fieldLabel}>Setiap</Text>
              <View style={styles.chipWrap}>
                {[1, 2, 3, 4].map((n) => (
                  <TouchableOpacity key={n} disabled={disabled} style={[styles.chip, form.interval_weeks === n && styles.chipOn]} onPress={() => set({ interval_weeks: n })}>
                    <Text style={[styles.chipText, form.interval_weeks === n && styles.chipOnText]}>{n} minggu</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Hari</Text>
              <View style={styles.chipWrap}>
                {WEEKDAYS.map((d) => (
                  <TouchableOpacity key={d.value} disabled={disabled} style={[styles.chip, form.weekday === d.value && styles.chipOn]} onPress={() => set({ weekday: d.value })}>
                    <Text style={[styles.chipText, form.weekday === d.value && styles.chipOnText]}>{d.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Jam</Text>
              <TouchableOpacity disabled={disabled} style={styles.timeBtn} onPress={() => setShowTime(true)}>
                <Ionicons name="time-outline" size={18} color="#4B5563" />
                <Text style={styles.timeText}>{pad2(form.send_hour)}:{pad2(form.send_minute)}</Text>
              </TouchableOpacity>
              {showTime && (
                <AppDateTimePicker
                  value={new Date(2000, 0, 1, form.send_hour, form.send_minute)}
                  mode="time"
                  onChange={(e: any, d?: Date) => {
                    setShowTime(false);
                    if (e?.type !== 'dismissed' && d) set({ send_hour: d.getHours(), send_minute: d.getMinutes() });
                  }}
                />
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Barang yang dimasukkan</Text>
              <Text style={[styles.muted, { marginBottom: 8 }]}>Kosong = semua. Email selalu memuat SEMUA barang yang masih perlu di-PO saat itu, termasuk yang sudah dikirim minggu lalu.</Text>
              <MultiPick label="Kategori" options={options.kategori} value={form.scope.kategori} disabled={disabled} onChange={(v) => set({ scope: { ...form.scope, kategori: v } })} />
              <MultiPick label="Supplier" options={options.supplier} value={form.scope.supplier} disabled={disabled} onChange={(v) => set({ scope: { ...form.scope, supplier: v } })} />
              <MultiPick label="Merk" options={options.merk} value={form.scope.merk} disabled={disabled} onChange={(v) => set({ scope: { ...form.scope, merk: v } })} />
              <Text style={styles.fieldLabel}>Status</Text>
              <View style={styles.chipWrap}>
                {STATUS_OPTIONS.map((s) => (
                  <TouchableOpacity key={s} disabled={disabled} style={[styles.chip, form.scope.status.includes(s) && styles.chipOn]} onPress={() => set({ scope: { ...form.scope, status: toggle(form.scope.status, s) } })}>
                    <Text style={[styles.chipText, form.scope.status.includes(s) && styles.chipOnText]}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Dikecualikan (exclude)</Text>
              <Text style={styles.fieldLabel}>Barang tertentu</Text>
              <View style={styles.chipWrap}>
                {form.exclude.barang.map((b) => (
                  <TouchableOpacity key={b.id} disabled={disabled} style={styles.chipOn} onPress={() => set({ exclude: { ...form.exclude, barang: form.exclude.barang.filter((x) => x.id !== b.id) } })}>
                    <Text style={styles.chipOnText} numberOfLines={1}>{b.sku ? `${b.sku} · ` : ''}{b.nama}  ×</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput style={[styles.input, { marginHorizontal: 0 }]} editable={!disabled} placeholder="Cari nama / SKU (min. 2 huruf)" value={barangQ} onChangeText={cariBarang} />
              {barangLoading && <ActivityIndicator style={{ marginVertical: 6 }} color="#4F46E5" />}
              {barangOptions.slice(0, 20).map((b) => {
                const sudah = form.exclude.barang.some((x) => x.id === b.id);
                return (
                  <TouchableOpacity key={b.id} disabled={disabled || sudah} style={styles.pickRow}
                    onPress={() => set({ exclude: { ...form.exclude, barang: [...form.exclude.barang, b] } })}>
                    <Ionicons name={sudah ? 'checkmark-circle' : 'add-circle-outline'} size={20} color="#4F46E5" />
                    <Text style={styles.pickText} numberOfLines={2}>{b.sku ? `${b.sku} · ` : ''}{b.nama}</Text>
                  </TouchableOpacity>
                );
              })}
              <View style={{ height: 8 }} />
              <MultiPick label="Kategori yang dikecualikan" options={options.kategori} value={form.exclude.kategori} disabled={disabled} onChange={(v) => set({ exclude: { ...form.exclude, kategori: v } })} />
              <MultiPick label="Supplier yang dikecualikan" options={options.supplier} value={form.exclude.supplier} disabled={disabled} onChange={(v) => set({ exclude: { ...form.exclude, supplier: v } })} />
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Tampilkan di email</Text>
              <View style={styles.chipWrap}>
                {COLUMN_OPTIONS.map((c) => (
                  <TouchableOpacity key={c.key} disabled={disabled} style={[styles.chip, form.columns.includes(c.key) && styles.chipOn]} onPress={() => set({ columns: toggle(form.columns, c.key) })}>
                    <Text style={[styles.chipText, form.columns.includes(c.key) && styles.chipOnText]}>{c.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { flex: 1 }]}>Stok menipis (opsional)</Text>
                <Switch value={!!form.low_stock?.enabled} disabled={disabled} trackColor={{ true: '#4F46E5' }}
                  onValueChange={(v) => set({ low_stock: { enabled: v, below: form.low_stock?.below || 5 } })} />
              </View>
              <Text style={styles.muted}>Tampilkan barang yang stoknya di bawah batas tertentu di PDF email. Dimatikan = bagian ini tidak ada di PDF.</Text>
              {form.low_stock?.enabled && (
                <>
                  <Text style={styles.fieldLabel}>Stok kurang dari (pcs)</Text>
                  <TextInput style={[styles.input, { marginHorizontal: 0 }]} editable={!disabled} keyboardType="number-pad" maxLength={6}
                    value={String(form.low_stock.below)}
                    onChangeText={(t) => { const d = t.replace(/\D/g, ''); set({ low_stock: { enabled: true, below: d === '' ? '' : Number(d) } }); }} />
                  <Text style={styles.muted}>Muncul sebagai bagian terakhir di PDF: barang yang terjual dalam 30 hari terakhir dan stoknya kurang dari batas ini, stok terkecil dulu (maks. 300). Cakupan & pengecualian di atas tetap berlaku.</Text>
                </>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Terakhir dikirim</Text>
              <Text style={styles.body}>{lastLine}</Text>
              {log.slice(0, 5).map((l: any) => (
                <Text key={l.id} style={[styles.muted, l.status === 'gagal' && { color: '#B91C1C' }]}>
                  {formatWib(l.sent_at)} · {l.trigger_type === 'manual' ? 'manual' : 'terjadwal'} · {l.status}{l.item_count != null ? ` · ${l.item_count} barang` : ''}{l.error ? ` · ${l.error}` : ''}
                </Text>
              ))}
            </View>
          </ScrollView>
        )}

        {!!form && !loading && (
          <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>
            <TouchableOpacity style={styles.btnOutline} disabled={!!busy} onPress={() => run('preview')}>
              <Text style={styles.btnOutlineText}>{busy === 'preview' ? 'Memuat…' : 'Pratinjau'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.btnOutline} disabled={disabled}
              onPress={() => Alert.alert('Kirim sekarang?', 'Email uji dikirim ke semua penerima dengan pengaturan di layar ini.', [
                { text: 'Batal', style: 'cancel' }, { text: 'Kirim', onPress: () => run('send') },
              ])}>
              <Text style={styles.btnOutlineText}>{busy === 'send' ? 'Mengirim…' : 'Kirim sekarang'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btnPrimary, disabled && { opacity: 0.6 }]} disabled={disabled} onPress={() => run('save')}>
              <Text style={styles.btnPrimaryText}>{busy === 'save' ? 'Menyimpan…' : 'Simpan'}</Text>
            </TouchableOpacity>
          </View>
        )}

        <Modal visible={!!preview} animationType="slide" onRequestClose={() => setPreview(null)}>
          <View style={[styles.full, { paddingTop: insets.top }]}>
            <View style={styles.header}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                Pratinjau{preview ? ` · ${preview.count} barang · ${preview.pdf_base64 ? 'PDF ' : ''}${Math.round(preview.bytes / 1024)} KB${preview.truncated ? ' (dipotong)' : ''}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setPreview(null)} hitSlop={8}><Ionicons name="close" size={24} color="#374151" /></TouchableOpacity>
            </View>
            {preview && (
              <WebView originWhitelist={['*']} javaScriptEnabled={false} style={{ flex: 1 }}
                source={Platform.OS === 'ios' && preview.pdf_base64 ? { uri: `data:application/pdf;base64,${preview.pdf_base64}` } : { html: preview.html }} />
            )}
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#111827', flexShrink: 1 },
  card: { backgroundColor: '#FFF', borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', padding: 12, marginBottom: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#111827', marginBottom: 8 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: '#374151', marginTop: 6, marginBottom: 6 },
  muted: { fontSize: 12, color: '#6B7280' },
  body: { fontSize: 13, color: '#111827', marginBottom: 4 },
  link: { fontSize: 13, fontWeight: '700', color: '#4F46E5' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: '#D1D5DB', backgroundColor: '#FFF' },
  chipText: { fontSize: 12.5, color: '#374151', fontWeight: '600' },
  chipOn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: '#4F46E5', backgroundColor: '#EEF2FF', maxWidth: '100%' },
  chipOnText: { fontSize: 12.5, color: '#3730A3', fontWeight: '600' },
  chipBad: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  input: { borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, backgroundColor: '#FFF', marginHorizontal: 12, marginVertical: 8 },
  addBtn: { backgroundColor: '#4F46E5', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  addBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  timeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  timeText: { fontSize: 15, fontWeight: '700', color: '#111827' },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F3F4F6', backgroundColor: '#FFF' },
  pickText: { fontSize: 13.5, color: '#111827', flex: 1 },
  warn: { backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8, padding: 10, marginBottom: 12 },
  warnText: { fontSize: 12.5, color: '#92400E' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10, backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  btnOutline: { flex: 1, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  btnOutlineText: { fontSize: 13, fontWeight: '700', color: '#374151' },
  btnPrimary: { flex: 1, backgroundColor: '#4F46E5', borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  btnPrimaryText: { fontSize: 13, fontWeight: '700', color: '#FFF' },
});
