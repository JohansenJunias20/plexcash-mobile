import React, { useEffect, useRef, useState } from 'react';
import { FlatList, FlatListProps, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useScreenInsets } from '../hooks/useScreenInsets';

export type ScrollToBottomListProps = Pick<
  FlatListProps<any>,
  'onScroll' | 'onLayout' | 'onContentSizeChange' | 'onScrollBeginDrag' | 'scrollEventThrottle'
> & { ref: React.Ref<FlatList<any>> };

/**
 * Tombol melayang "lompat ke paling bawah" untuk daftar panjang. Tombolnya berada di luar `children`
 * supaya tetap di pojok layar walau tabelnya digeser mendatar. Pasang `listProps` pada FlatList-nya.
 */
export default function ScrollToBottomArea({ children }: { children: (listProps: ScrollToBottomListProps) => React.ReactNode }) {
  const insets = useScreenInsets();
  const listRef = useRef<FlatList<any>>(null);
  const size = useRef({ content: 0, view: 0, y: 0 });
  // Baris yang belum digambar tingginya hanya perkiraan: selama lompatan, kejar terus ujung daftar
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [visible, setVisible] = useState(false);

  const stopJump = () => {
    if (jumpTimer.current) clearTimeout(jumpTimer.current);
    jumpTimer.current = null;
  };
  useEffect(() => stopJump, []);

  const update = () => {
    const { content, view, y } = size.current;
    setVisible(view > 0 && content - view - y > 24);
  };

  const jump = () => {
    stopJump();
    jumpTimer.current = setTimeout(stopJump, 1500);
    listRef.current?.scrollToEnd({ animated: false });
  };

  const listProps: ScrollToBottomListProps = {
    ref: listRef,
    scrollEventThrottle: 100,
    onScroll: (e) => {
      size.current.y = e.nativeEvent.contentOffset.y;
      update();
    },
    onLayout: (e) => {
      size.current.view = e.nativeEvent.layout.height;
      update();
    },
    onContentSizeChange: (_w, h) => {
      size.current.content = h;
      if (jumpTimer.current) listRef.current?.scrollToEnd({ animated: false });
      update();
    },
    onScrollBeginDrag: stopJump,
  };

  return (
    <View style={{ flex: 1 }}>
      {children(listProps)}
      {visible && (
        <TouchableOpacity
          style={[styles.button, { bottom: 24 + insets.bottom }]}
          onPress={jump}
          activeOpacity={0.8}
          accessibilityLabel="Gulir ke paling bawah"
        >
          <Ionicons name="arrow-down" size={24} color="#ffffff" />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    right: 20,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
});
