import { Platform, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Inset aman untuk layar/modal full-screen. Jangan pakai <SafeAreaView> native di dalam <Modal>:
 * di iOS ia sering memberi inset 0 sehingga header tertimpa status bar / Dynamic Island.
 * Inset dari provider root dipakai, dengan batas minimum (iOS 47 = notch, Android = tinggi status bar)
 * karena provider kadang melaporkan 0 di dalam Modal.
 */
export function useScreenInsets() {
  const insets = useSafeAreaInsets();
  return {
    top: Math.max(insets.top, Platform.OS === 'ios' ? 47 : StatusBar.currentHeight || 0),
    bottom: insets.bottom,
    left: insets.left,
    right: insets.right,
  };
}
