import React, { useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import KartuStokValasModal from './KartuStokValasModal';
import {
  EmptyState,
  KeyValue,
  StokValas,
  formatIDR,
  formatNumber,
  num,
  styles,
} from './valasShared';

interface Props {
  stokValas: StokValas[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

// Tab "Stok Valas": GET /get/valas_stok + tombol Kartu Stok per mata uang.
// (Tombol dev "Fix HPP" milik website sengaja tidak dibawa: tool developer.)
export default function StokValasTab({ stokValas, loading, error, onRefresh }: Props) {
  const [kartu, setKartu] = useState<StokValas | null>(null);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />}
      >
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#111827', marginBottom: 10 }}>Stok Valas Saat Ini</Text>
        {error ? <Text style={{ color: '#dc2626', fontSize: 13, marginBottom: 8 }}>{error}</Text> : null}

        {loading && stokValas.length === 0 ? (
          <ActivityIndicator style={{ marginTop: 32 }} color="#f59e0b" />
        ) : stokValas.length === 0 ? (
          <EmptyState text="Tidak ada stok valas" />
        ) : (
          stokValas.map((item) => (
            <View key={item.id} style={styles.rowCard}>
              <View style={styles.rowCardHeader}>
                <Text style={styles.rowCardTitle}>
                  {item.kode_valas} - {item.nama_valas}
                </Text>
              </View>
              <KeyValue label={`Stok (${item.simbol_valas})`} value={formatNumber(num(item.stok))} bold />
              <KeyValue label="HPP Rata-rata (IDR)" value={formatNumber(num(item.hpp_rata_rata))} />
              <KeyValue label="Total Nilai (IDR)" value={formatIDR(num(item.total_nilai_idr))} bold />
              <TouchableOpacity
                style={[styles.periodBtn, { alignSelf: 'flex-start', marginTop: 10 }]}
                onPress={() => setKartu(item)}
              >
                <Ionicons name="time-outline" size={16} color="#b45309" />
                <Text style={styles.periodBtnText}>Kartu Stok</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>

      <KartuStokValasModal
        visible={!!kartu}
        idValas={kartu?.id_valas ?? null}
        kodeValas={kartu?.kode_valas ?? ''}
        namaValas={kartu?.nama_valas ?? ''}
        simbol={kartu?.simbol_valas ?? ''}
        onClose={() => setKartu(null)}
      />
    </View>
  );
}
