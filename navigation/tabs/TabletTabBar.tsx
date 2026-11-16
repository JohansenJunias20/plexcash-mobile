import React, { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { HOME_ROUTE } from './tabsLogic';
import { useTabsActions, useTabsState } from './TabsContext';
import { tabIcon, tabTitle } from './tabRoutes';

const AMBER = '#f59e0b';

/** Strip tab di atas konten (hanya tablet landscape). Tab miring = pratinjau (belum ada aktivitas). */
const TabStrip: React.FC = () => {
  const { tabs, active } = useTabsState();
  const { openTab, closeTab } = useTabsActions();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);

  // Tab baru muncul di ujung kanan: pastikan terlihat.
  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(t);
  }, [tabs.length]);

  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
        {tabs.map(tab => {
          const isActive = tab.route === active;
          const home = tab.route === HOME_ROUTE;
          return (
            <TouchableOpacity
              key={tab.route}
              activeOpacity={0.7}
              onPress={() => openTab(tab.route)}
              style={[styles.tab, isActive && styles.tabActive]}
            >
              <Ionicons name={tabIcon(tab.route)} size={15} color={isActive ? '#b45309' : '#6B7280'} />
              <Text numberOfLines={1} style={[styles.title, isActive && styles.titleActive, !tab.pinned && styles.titlePreview]}>
                {tabTitle(tab.route)}
              </Text>
              {!home && (
                <TouchableOpacity onPress={() => closeTab(tab.route)} hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }} style={styles.close}>
                  <Ionicons name="close" size={15} color={isActive ? '#92400e' : '#9CA3AF'} />
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

/**
 * Membungkus Drawer.Navigator. Saat mode tab aktif, strip tab diletakkan di atas dan konten di bawahnya diberi inset atas 0
 * (status bar/notch sudah ditutupi strip), supaya header layar tidak memberi jarak ganda.
 */
const ShellInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { enabled } = useTabsState();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.shell}>
      {enabled ? <TabStrip /> : null}
      <SafeAreaInsetsContext.Provider value={enabled ? { ...insets, top: 0 } : insets}>
        <View style={styles.content}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
};

export const TabletShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SafeAreaProvider>
    <ShellInner>{children}</ShellInner>
  </SafeAreaProvider>
);

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: '#F3F4F6' },
  content: { flex: 1 },
  bar: { backgroundColor: '#E5E7EB', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#D1D5DB' },
  row: { alignItems: 'flex-end', paddingHorizontal: 6 },
  tab: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 12, maxWidth: 200,
    borderTopWidth: 2, borderTopColor: 'transparent', backgroundColor: '#D1D5DB',
    borderTopLeftRadius: 8, borderTopRightRadius: 8, marginRight: 3,
  },
  tabActive: { backgroundColor: '#FFFFFF', borderTopColor: AMBER },
  title: { fontSize: 13, fontWeight: '600', color: '#4B5563', flexShrink: 1 },
  titleActive: { color: '#111827' },
  titlePreview: { fontStyle: 'italic', fontWeight: '500' },
  close: { marginLeft: 2, padding: 1 },
});
