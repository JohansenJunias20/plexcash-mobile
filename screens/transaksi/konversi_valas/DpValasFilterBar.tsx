import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  DpValasBaris,
  FilterDpValas,
  FILTER_DP_VALAS_KOSONG,
  STATUS_DP_VALAS_OPSI,
  adaFilterDpAktif,
  nilaiUnikDp,
} from '../../../utils/filterDpValas';

interface Props {
  /** Semua baris periode yang sedang dimuat (sumber pilihan supplier & mata uang) */
  data: DpValasBaris[];
  filter: FilterDpValas;
  onChange: (f: FilterDpValas) => void;
  /** Jumlah baris setelah disaring */
  tampil: number;
}

// Filter Riwayat Pembayaran DP Valas: cari bebas + panel (status, mata uang, supplier, rentang jumlah/sisa/total). Sama dengan website.
export default function DpValasFilterBar({ data, filter, onChange, tampil }: Props) {
  const [terbuka, setTerbuka] = useState(false);
  const set = (patch: Partial<FilterDpValas>) => onChange({ ...filter, ...patch });
  const aktif = adaFilterDpAktif(filter);
  const supplier = nilaiUnikDp(data, 'nama_supplier');
  const valas = nilaiUnikDp(data, 'kode_valas');

  const Chip = ({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) => (
    <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress}>
      <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );

  const Rentang = ({ label, kMin, kMax }: { label: string; kMin: keyof FilterDpValas; kMax: keyof FilterDpValas }) => (
    <View style={s.rentangRow}>
      <Text style={s.rentangLabel}>{label}</Text>
      <TextInput
        style={s.rentangInput}
        value={String(filter[kMin])}
        onChangeText={(v) => set({ [kMin]: v } as Partial<FilterDpValas>)}
        placeholder="min"
        keyboardType="decimal-pad"
      />
      <Text style={s.rentangStrip}>–</Text>
      <TextInput
        style={s.rentangInput}
        value={String(filter[kMax])}
        onChangeText={(v) => set({ [kMax]: v } as Partial<FilterDpValas>)}
        placeholder="maks"
        keyboardType="decimal-pad"
      />
    </View>
  );

  return (
    <View style={s.box}>
      <View style={s.barisCari}>
        <View style={s.cariWrap}>
          <Ionicons name="search" size={16} color="#9ca3af" />
          <TextInput
            style={s.cariInput}
            value={filter.q}
            onChangeText={(v) => set({ q: v })}
            placeholder="Cari ID / supplier / keterangan"
            returnKeyType="search"
          />
          {filter.q ? (
            <TouchableOpacity onPress={() => set({ q: '' })}>
              <Ionicons name="close-circle" size={16} color="#9ca3af" />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity style={[s.tombolFilter, (terbuka || aktif) && s.tombolFilterOn]} onPress={() => setTerbuka(!terbuka)}>
          <Ionicons name="options-outline" size={16} color={terbuka || aktif ? '#fff' : '#374151'} />
          <Text style={[s.tombolFilterText, (terbuka || aktif) && { color: '#fff' }]}>Filter</Text>
        </TouchableOpacity>
      </View>

      {terbuka && (
        <View style={s.panel}>
          <Text style={s.judul}>Status</Text>
          <View style={s.chipWrap}>
            {STATUS_DP_VALAS_OPSI.map((o) => (
              <Chip key={o.value} label={o.label} on={filter.status === o.value} onPress={() => set({ status: o.value })} />
            ))}
          </View>

          <Text style={s.judul}>Mata uang</Text>
          <View style={s.chipWrap}>
            <Chip label="Semua" on={filter.valas === ''} onPress={() => set({ valas: '' })} />
            {valas.map((v) => (
              <Chip key={v} label={v} on={filter.valas === v} onPress={() => set({ valas: filter.valas === v ? '' : v })} />
            ))}
          </View>

          <Text style={s.judul}>Supplier</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Chip label="Semua" on={filter.supplier === ''} onPress={() => set({ supplier: '' })} />
              {supplier.map((n) => (
                <Chip key={n} label={n} on={filter.supplier === n} onPress={() => set({ supplier: filter.supplier === n ? '' : n })} />
              ))}
            </View>
          </ScrollView>

          <Text style={s.judul}>Rentang angka</Text>
          <Rentang label="Jumlah awal" kMin="jumlahMin" kMax="jumlahMax" />
          <Rentang label="Sisa tersedia" kMin="sisaMin" kMax="sisaMax" />
          <Rentang label="Total awal (Rp)" kMin="totalMin" kMax="totalMax" />
        </View>
      )}

      <View style={s.ringkas}>
        <Text style={s.ringkasText}>Menampilkan {tampil} dari {data.length} DP</Text>
        {aktif ? (
          <TouchableOpacity onPress={() => onChange(FILTER_DP_VALAS_KOSONG)}>
            <Text style={s.reset}>Reset filter</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  box: { marginBottom: 10 },
  barisCari: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cariWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, paddingHorizontal: 10, height: 40 },
  cariInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  tombolFilter: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 10, paddingHorizontal: 12, height: 40 },
  tombolFilterOn: { backgroundColor: '#f59e0b', borderColor: '#f59e0b' },
  tombolFilterText: { fontSize: 14, fontWeight: '600', color: '#374151' },
  panel: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, padding: 12, marginTop: 8 },
  judul: { fontSize: 12, fontWeight: '700', color: '#6b7280', marginTop: 8, marginBottom: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#d1d5db', backgroundColor: '#f9fafb', maxWidth: 220 },
  chipOn: { backgroundColor: '#fef3c7', borderColor: '#f59e0b' },
  chipText: { fontSize: 13, color: '#374151' },
  chipTextOn: { color: '#92400e', fontWeight: '700' },
  rentangRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  rentangLabel: { width: 112, fontSize: 13, color: '#374151' },
  rentangInput: { flex: 1, borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, paddingHorizontal: 8, height: 36, fontSize: 13, backgroundColor: '#fff' },
  rentangStrip: { color: '#9ca3af' },
  ringkas: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  ringkasText: { fontSize: 12, color: '#6b7280' },
  reset: { fontSize: 13, fontWeight: '700', color: '#dc2626' },
});
