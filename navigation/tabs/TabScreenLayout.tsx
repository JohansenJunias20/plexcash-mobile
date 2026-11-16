import React from 'react';
import { View } from 'react-native';
import { useTabResetKey, useTabsActions } from './TabsContext';

/**
 * Pembungkus tiap layar drawer (dipasang lewat `screenLayout` di Drawer.Navigator).
 *  - Sentuhan apa pun di dalam layar (termasuk menggulir) dicatat sebagai aktivitas: tab pratinjau menjadi tetap.
 *    `onTouchStart` naik dari anak-anaknya tanpa mengambil alih gestur, jadi tidak mengganggu scroll/ketukan.
 *  - `key` berubah saat tab ditutup/diganti sehingga seluruh layar dibuat ulang dan state lokalnya hilang.
 * Struktur ini sama di HP, tablet portrait, dan landscape (View selalu ada) supaya memutar layar tidak membuat ulang layar.
 */
export const TabScreenLayout: React.FC<{ route: { name: string }; children: React.ReactNode }> = ({ route, children }) => {
  const { markActivity } = useTabsActions();
  const resetKey = useTabResetKey(route.name);
  return (
    <View key={resetKey} style={{ flex: 1 }} collapsable={false} onTouchStart={() => markActivity(route.name)}>
      {children}
    </View>
  );
};
