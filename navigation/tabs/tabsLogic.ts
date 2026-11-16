/**
 * Logika murni tab menu tablet landscape (mirip "preview tab" VS Code / tab browser).
 *
 * Aturan:
 *  - Beranda ('Main') selalu ada, tetap, dan tidak bisa ditutup.
 *  - Membuka menu baru membuka tab PRATINJAU (belum tetap). Bila pengguna melakukan aktivitas di dalamnya
 *    (sentuhan apa pun, termasuk menggulir) tab menjadi TETAP.
 *  - Berpindah ke tab/menu lain dari tab pratinjau yang belum ada aktivitasnya: tab itu hilang dan state layarnya direset.
 *  - Maksimal MAX_TABS tab; bila lebih, tab tetap yang paling lama tidak dipakai ditutup (selain Beranda dan tab tujuan).
 *
 * Fungsi di sini tidak punya efek samping: efek (navigasi, reset layar) dikerjakan pemanggil dari daftar `toReset`.
 */

export const HOME_ROUTE = 'Main';
export const MAX_TABS = 8;

export interface TabItem {
  route: string;
  pinned: boolean;
  lastUsed: number;
}

export interface TabsState {
  tabs: TabItem[];
  active: string;
  /** Penghitung reset per rute: dipakai sebagai key agar layar dibuat ulang (state lokal hilang). */
  resets: Record<string, number>;
}

export interface TabsResult {
  state: TabsState;
  /** Rute yang tabnya dihapus dan layarnya harus direset. */
  toReset: string[];
  /** Hanya untuk closeTab: rute yang harus difokuskan karena tab aktif ditutup. */
  next?: string;
}

export function createTabsState(active: string = HOME_ROUTE, now: number = 0): TabsState {
  const tabs: TabItem[] = [{ route: HOME_ROUTE, pinned: true, lastUsed: now }];
  if (active !== HOME_ROUTE) tabs.push({ route: active, pinned: true, lastUsed: now });
  return { tabs, active, resets: {} };
}

function withReset(state: TabsState, routes: string[]): TabsState {
  if (routes.length === 0) return state;
  const resets = { ...state.resets };
  for (const r of routes) resets[r] = (resets[r] || 0) + 1;
  return { ...state, resets };
}

/**
 * Asal perpindahan menu:
 *  - 'menu': pengguna memilih dari drawer atau mengetuk tab. Tab pratinjau yang ditinggalkan tanpa aktivitas hilang.
 *  - 'link': layar mengarahkan sendiri ke menu lain (mis. tombol "buka DP Beli"). Tab asal TETAP ada (dijadikan tetap,
 *    termasuk bila pratinjau) dan menu tujuan terbuka otomatis sebagai tab baru.
 */
export type FocusSource = 'menu' | 'link';

/** Rute `route` mendapat fokus (dibuka dari drawer, dari tab, atau lewat navigasi program). */
export function focusRoute(state: TabsState, route: string, now: number, source: FocusSource = 'menu'): TabsResult {
  if (route === state.active && state.tabs.some(t => t.route === route)) {
    return { state: { ...state, tabs: state.tabs.map(t => (t.route === route ? { ...t, lastUsed: now } : t)) }, toReset: [] };
  }
  const toReset: string[] = [];
  let tabs = state.tabs;

  const prev = tabs.find(t => t.route === state.active);
  if (prev && !prev.pinned && prev.route !== HOME_ROUTE && prev.route !== route) {
    if (source === 'link') {
      // Diarahkan dari layar ini ke menu lain: layar asal tidak boleh hilang.
      tabs = tabs.map(t => (t.route === prev.route ? { ...t, pinned: true } : t));
    } else {
      // Meninggalkan tab pratinjau yang belum ada aktivitasnya: hilang.
      tabs = tabs.filter(t => t.route !== prev.route);
      toReset.push(prev.route);
    }
  }

  if (tabs.some(t => t.route === route)) {
    tabs = tabs.map(t => (t.route === route ? { ...t, lastUsed: now } : t));
  } else {
    tabs = [...tabs, { route, pinned: route === HOME_ROUTE, lastUsed: now }];
  }

  while (tabs.length > MAX_TABS) {
    const kandidat = tabs.filter(t => t.route !== HOME_ROUTE && t.route !== route);
    if (kandidat.length === 0) break;
    const tertua = kandidat.reduce((a, b) => (b.lastUsed < a.lastUsed ? b : a));
    tabs = tabs.filter(t => t.route !== tertua.route);
    toReset.push(tertua.route);
  }

  return { state: withReset({ ...state, tabs, active: route }, toReset), toReset };
}

/** Ada aktivitas di layar `route`: tab pratinjau menjadi tetap. Tidak mengubah state bila sudah tetap. */
export function markActivity(state: TabsState, route: string): TabsState {
  const tab = state.tabs.find(t => t.route === route);
  if (!tab || tab.pinned) return state;
  return { ...state, tabs: state.tabs.map(t => (t.route === route ? { ...t, pinned: true } : t)) };
}

/** Tutup tab. Beranda tidak bisa ditutup. Bila tab aktif ditutup, `next` = tetangga kiri (atau kanan, atau Beranda). */
export function closeTab(state: TabsState, route: string): TabsResult {
  if (route === HOME_ROUTE) return { state, toReset: [] };
  const idx = state.tabs.findIndex(t => t.route === route);
  if (idx < 0) return { state, toReset: [] };
  const tabs = state.tabs.filter(t => t.route !== route);
  const next = state.active === route ? (tabs[idx - 1] || tabs[idx] || tabs[0]).route : undefined;
  const baru = withReset({ ...state, tabs, active: next ?? state.active }, [route]);
  return { state: baru, toReset: [route], next };
}

/** Samakan dengan rute yang sedang tampil (mis. saat mode tab baru aktif setelah memutar tablet). */
export function reconcile(state: TabsState, current: string, now: number): TabsState {
  let tabs = state.tabs;
  if (!tabs.some(t => t.route === HOME_ROUTE)) tabs = [{ route: HOME_ROUTE, pinned: true, lastUsed: now }, ...tabs];
  if (!tabs.some(t => t.route === current)) tabs = [...tabs, { route: current, pinned: true, lastUsed: now }];
  return { ...state, tabs, active: current };
}
