import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, Text, View } from 'react-native';
import IntervalDatePicker from '../../../components/pembelian/IntervalDatePicker';
import { EmptyState, PeriodBar, ValasRange } from './valasShared';

interface Props<T> {
  range: ValasRange | null;
  data: T[];
  loading: boolean;
  error: string | null;
  onApplyRange: (r: ValasRange) => void;
  onReload: () => void;
  renderItem: (item: T) => React.ReactElement;
  keyExtractor: (item: T) => string;
  emptyText: string;
  footerCount?: (n: number) => string;
  /** Konten tambahan di bawah bilah periode (mis. filter), hanya tampil setelah periode dipilih */
  headerExtra?: React.ReactNode;
}

// Daftar riwayat per periode: bilah periode + pilih tanggal (modal) + daftar kartu dengan tarik-untuk-muat-ulang.
// Sama dengan website: kali pertama dibuka langsung meminta periode.
export default function ValasHistoryView<T>({
  range,
  data,
  loading,
  error,
  onApplyRange,
  onReload,
  renderItem,
  keyExtractor,
  emptyText,
  footerCount,
  headerExtra,
}: Props<T>) {
  const [pickerVisible, setPickerVisible] = useState(false);

  useEffect(() => {
    if (!range) setPickerVisible(true);
    // hanya saat pertama kali tab dibuka
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={data}
        keyExtractor={keyExtractor}
        renderItem={({ item }) => renderItem(item)}
        contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={onReload} enabled={!!range} />}
        ListHeaderComponent={
          <>
            <PeriodBar range={range} onPressChange={() => setPickerVisible(true)} />
            {range ? headerExtra : null}
            {error ? <Text style={{ color: '#dc2626', fontSize: 13, marginBottom: 8 }}>{error}</Text> : null}
          </>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 32 }} color="#f59e0b" />
          ) : range ? (
            <EmptyState text={emptyText} />
          ) : (
            <EmptyState text="Pilih periode untuk menampilkan riwayat" />
          )
        }
        ListFooterComponent={
          range && !loading && data.length > 0 && footerCount ? (
            <Text style={{ textAlign: 'center', color: '#9ca3af', fontSize: 12, marginTop: 4 }}>
              {footerCount(data.length)}
            </Text>
          ) : null
        }
      />
      {loading && data.length > 0 && (
        <ActivityIndicator style={{ position: 'absolute', top: 12, right: 16 }} color="#f59e0b" />
      )}

      <IntervalDatePicker
        visible={pickerVisible}
        onCancel={() => setPickerVisible(false)}
        onOK={(start, end) => {
          setPickerVisible(false);
          onApplyRange({ start, end });
        }}
      />
    </View>
  );
}
