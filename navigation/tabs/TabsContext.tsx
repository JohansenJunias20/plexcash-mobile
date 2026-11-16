import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StackActions } from '@react-navigation/native';
import { navigationRef } from '../navigationRef';
import { useOrientation } from '../../hooks/useOrientation';
import {
  HOME_ROUTE, TabItem, TabsState, createTabsState, focusRoute, markActivity as markActivityLogic,
  closeTab as closeTabLogic, reconcile,
} from './tabsLogic';

/**
 * Tab menu khusus TABLET LANDSCAPE (mirip "preview tab" VS Code / tab browser). Aturan lengkap ada di tabsLogic.ts.
 * Di HP dan di tablet portrait semua ini tidak aktif: tidak ada strip tab dan layar tidak pernah direset.
 */

interface TabsStateValue {
  enabled: boolean;
  tabs: TabItem[];
  active: string;
}

interface TabsActionsValue {
  /** Dipanggil dari Drawer.Navigator (screenListeners.focus) setiap rute drawer mendapat fokus. */
  onRouteFocus: (route: string) => void;
  /** Tandai bahwa perpindahan menu berikutnya dipilih pengguna dari drawer (bukan tautan dari dalam layar). */
  markMenuNavigation: () => void;
  /** Dipanggil dari sentuhan apa pun di dalam layar: tab pratinjau menjadi tetap. */
  markActivity: (route: string) => void;
  openTab: (route: string) => void;
  closeTab: (route: string) => void;
}

const TabsStateContext = createContext<TabsStateValue>({ enabled: false, tabs: [], active: HOME_ROUTE });
const TabsResetsContext = createContext<Record<string, number>>({});
const TabsActionsContext = createContext<TabsActionsValue>({
  onRouteFocus: () => {}, markMenuNavigation: () => {}, markActivity: () => {}, openTab: () => {}, closeTab: () => {},
});

/** Perpindahan menu yang terjadi dalam jendela ini sesudah dipilih dari drawer/tab dianggap pilihan pengguna. */
const JENDELA_MENU_MS = 1500;

export const useTabsState = () => useContext(TabsStateContext);
export const useTabsActions = () => useContext(TabsActionsContext);
export const useTabResetKey = (route: string) => (useContext(TabsResetsContext)[route] || 0);

/** Cari state navigator di dalam rute drawer bernama `route` (BFS: utamakan tingkat drawer). */
function cariStateRute(route: string): any | null {
  if (!navigationRef.isReady()) return null;
  const antrean: any[] = [navigationRef.getRootState()];
  while (antrean.length) {
    const st = antrean.shift();
    if (!st?.routes) continue;
    for (const r of st.routes) {
      if (r.name === route) return r;
      if (r.state) antrean.push(r.state);
    }
  }
  return null;
}

/** Kembalikan stack di dalam rute drawer ke layar pertamanya (bersama remount, state layar benar-benar bersih). */
function kembalikanStackKeAwal(route: string) {
  try {
    const nested = cariStateRute(route)?.state;
    if (nested?.type === 'stack' && nested.index > 0 && nested.key) {
      navigationRef.dispatch({ ...StackActions.popToTop(), target: nested.key });
    }
  } catch (e) {
    console.log('[Tabs] gagal mengembalikan stack', route, e);
  }
}

export const TabsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isTablet, isLandscape } = useOrientation();
  const enabled = isTablet && isLandscape;

  const [state, setState] = useState<TabsState>(() => createTabsState());
  const stateRef = useRef(state);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const currentRef = useRef<string>(HOME_ROUTE);

  const commit = useCallback((s: TabsState) => {
    stateRef.current = s;
    setState(s);
  }, []);

  // Mode tab baru aktif (mis. tablet diputar ke landscape): daftar tab disamakan dengan rute yang sedang tampil.
  useEffect(() => {
    if (enabled) commit(reconcile(stateRef.current, currentRef.current, Date.now()));
  }, [enabled, commit]);

  const menuNavAtRef = useRef(0);
  const markMenuNavigation = useCallback(() => { menuNavAtRef.current = Date.now(); }, []);

  const onRouteFocus = useCallback((route: string) => {
    currentRef.current = route;
    if (!enabledRef.current) return;
    const now = Date.now();
    const sumber = now - menuNavAtRef.current < JENDELA_MENU_MS ? 'menu' : 'link';
    menuNavAtRef.current = 0; // satu pilihan menu hanya berlaku untuk satu perpindahan
    const r = focusRoute(stateRef.current, route, now, sumber);
    r.toReset.forEach(kembalikanStackKeAwal);
    commit(r.state);
  }, [commit]);

  const markActivity = useCallback((route: string) => {
    if (!enabledRef.current) return;
    const s = markActivityLogic(stateRef.current, route);
    if (s !== stateRef.current) commit(s);
  }, [commit]);

  const openTab = useCallback((route: string) => {
    menuNavAtRef.current = Date.now(); // ketukan pada strip tab = pilihan pengguna
    if (navigationRef.isReady()) (navigationRef as any).navigate(route);
  }, []);

  const closeTab = useCallback((route: string) => {
    const r = closeTabLogic(stateRef.current, route);
    if (r.state === stateRef.current) return;
    // Pindah dulu ke tab tetangga, baru layar yang ditutup direset (tidak terlihat berkedip).
    if (r.next && navigationRef.isReady()) (navigationRef as any).navigate(r.next);
    r.toReset.forEach(kembalikanStackKeAwal);
    commit(r.state);
  }, [commit]);

  const stateValue = useMemo<TabsStateValue>(() => ({ enabled, tabs: state.tabs, active: state.active }), [enabled, state.tabs, state.active]);
  const actions = useMemo<TabsActionsValue>(
    () => ({ onRouteFocus, markMenuNavigation, markActivity, openTab, closeTab }),
    [onRouteFocus, markMenuNavigation, markActivity, openTab, closeTab]
  );

  return (
    <TabsActionsContext.Provider value={actions}>
      <TabsResetsContext.Provider value={state.resets}>
        <TabsStateContext.Provider value={stateValue}>{children}</TabsStateContext.Provider>
      </TabsResetsContext.Provider>
    </TabsActionsContext.Provider>
  );
};
