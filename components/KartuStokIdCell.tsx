import React from 'react';
import { Text, StyleProp, TextStyle } from 'react-native';
import type { KartuStokTarget } from '../hooks/useKartuStokNavigation';

interface Props {
  text: string;
  target: KartuStokTarget | null;
  style?: StyleProp<TextStyle>;
}

// Sel ID Kartu Stok: biru bergaris bawah + bisa diketuk bila punya tujuan menu, selain itu teks biasa
export default function KartuStokIdCell({ text, target, style }: Props) {
  if (!target) return <Text style={style}>{text}</Text>;
  return (
    <Text
      style={[style, { color: '#2563eb', textDecorationLine: 'underline', fontWeight: '600' }]}
      onPress={target.open}
      suppressHighlighting={false}
    >
      {text}
    </Text>
  );
}
