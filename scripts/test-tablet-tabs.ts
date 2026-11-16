/**
 * Uji unit logika tab menu tablet landscape (navigation/tabs/tabsLogic.ts).
 *
 * CARA PAKAI (dari folder plexseller-mobile):
 *   node -r sucrase/register/ts scripts/test-tablet-tabs.ts
 */
import {
  HOME_ROUTE, MAX_TABS, createTabsState, focusRoute, markActivity, closeTab, reconcile, TabsState,
} from '../navigation/tabs/tabsLogic';

let pass = 0;
const failures: string[] = [];
function eq(name: string, actual: any, expected: any) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { pass++; return; }
  failures.push(`${name}: diharapkan ${JSON.stringify(expected)}, dapat ${JSON.stringify(actual)}`);
}
const rutes = (s: TabsState) => s.tabs.map(t => t.route);
const tetap = (s: TabsState) => s.tabs.filter(t => t.pinned).map(t => t.route);
let t = 0;
const tick = () => ++t;

// ── 1. awal ───────────────────────────────────────────────────────────────────────────────────────
let s = createTabsState();
eq('awal: hanya Beranda, tetap, aktif', [rutes(s), tetap(s), s.active], [['Main'], ['Main'], 'Main']);
eq('awal dengan rute aktif selain Beranda menjadi tab tetap (tidak hilang saat tablet diputar)', rutes(createTabsState('Dashboard')), ['Main', 'Dashboard']);
eq('  ... dan tetap', tetap(createTabsState('Dashboard')), ['Main', 'Dashboard']);

// ── 2. pratinjau ──────────────────────────────────────────────────────────────────────────────────
let r = focusRoute(s, 'BarangList', tick());
s = r.state;
eq('buka menu: tab pratinjau (belum tetap)', [rutes(s), tetap(s), s.active], [['Main', 'BarangList'], ['Main'], 'BarangList']);
eq('belum ada yang direset', r.toReset, []);

r = focusRoute(s, 'SupplierList', tick());
s = r.state;
eq('pindah dari pratinjau tanpa aktivitas: tab lama hilang & direset', [rutes(s), r.toReset, s.resets.BarangList], [['Main', 'SupplierList'], ['BarangList'], 1]);

// ── 3. aktivitas -> tetap ─────────────────────────────────────────────────────────────────────────
s = markActivity(s, 'SupplierList');
eq('aktivitas membuat tab menjadi tetap', tetap(s), ['Main', 'SupplierList']);
const sama = markActivity(s, 'SupplierList');
eq('aktivitas berulang tidak mengubah objek state (tanpa render ulang)', sama === s, true);
eq('aktivitas pada rute yang tidak ada diabaikan', markActivity(s, 'XYZ') === s, true);

r = focusRoute(s, 'CustomerList', tick());
s = r.state;
eq('pindah dari tab tetap: tab lama tetap ada, tidak direset', [rutes(s), r.toReset], [['Main', 'SupplierList', 'CustomerList'], []]);

// ── 4. kembali ke tab yang sudah ada ──────────────────────────────────────────────────────────────
r = focusRoute(s, 'SupplierList', tick());
s = r.state;
eq('pratinjau Customer hilang saat pindah ke tab tetap Supplier', [rutes(s), r.toReset, s.active], [['Main', 'SupplierList'], ['CustomerList'], 'SupplierList']);

// ── 5. Beranda ────────────────────────────────────────────────────────────────────────────────────
r = focusRoute(s, 'Main', tick());
s = r.state;
eq('pindah ke Beranda: Supplier (tetap) tidak hilang', [rutes(s), r.toReset], [['Main', 'SupplierList'], []]);
r = focusRoute(s, 'Dashboard', tick());
s = r.state;
r = focusRoute(s, 'Main', tick());
eq('pratinjau Dashboard hilang saat kembali ke Beranda', [rutes(r.state), r.toReset], [['Main', 'SupplierList'], ['Dashboard']]);
s = r.state;
eq('Beranda tidak pernah dihapus/direset', s.resets.Main, undefined);

// ── 6. tutup tab ──────────────────────────────────────────────────────────────────────────────────
s = createTabsState();
for (const rt of ['A', 'B', 'C']) { s = focusRoute(s, rt, tick()).state; s = markActivity(s, rt); }
eq('siap: Main A B C semua tetap', [rutes(s), s.active], [['Main', 'A', 'B', 'C'], 'C']);
let c = closeTab(s, 'B');
eq('tutup tab non-aktif: aktif tetap, B direset', [rutes(c.state), c.state.active, c.next, c.toReset, c.state.resets.B], [['Main', 'A', 'C'], 'C', undefined, ['B'], 1]);
c = closeTab(s, 'C');
eq('tutup tab aktif: pindah ke tetangga kiri', [rutes(c.state), c.state.active, c.next], [['Main', 'A', 'B'], 'B', 'B']);
let satu = createTabsState();
satu = focusRoute(satu, 'A', tick()).state;
satu = markActivity(satu, 'A');
c = closeTab(satu, 'A');
eq('tutup satu-satunya tab selain Beranda: kembali ke Beranda', [rutes(c.state), c.next], [['Main'], 'Main']);
eq('Beranda tidak bisa ditutup', closeTab(s, 'Main').state === s, true);
eq('menutup tab yang tidak ada tidak berbuat apa-apa', closeTab(s, 'ZZZ').state === s, true);

// ── 7. batas tab ──────────────────────────────────────────────────────────────────────────────────
s = createTabsState();
for (let i = 1; i <= MAX_TABS - 1; i++) { s = focusRoute(s, `T${i}`, tick()).state; s = markActivity(s, `T${i}`); }
eq(`tepat ${MAX_TABS} tab (Beranda + ${MAX_TABS - 1})`, s.tabs.length, MAX_TABS);
r = focusRoute(s, 'BARU', tick());
eq('tab ke-9: tab tetap paling lama tidak dipakai (T1) ditutup, Beranda aman', [r.state.tabs.length, rutes(r.state).includes('T1'), rutes(r.state).includes('Main'), r.toReset], [MAX_TABS, false, true, ['T1']]);
// T1 dipakai lagi -> T2 jadi yang tertua
s = focusRoute(s, 'T1', tick()).state;
r = focusRoute(s, 'BARU', tick());
eq('LRU memperhitungkan penggunaan terakhir (T2 ditutup)', [rutes(r.state).includes('T1'), rutes(r.state).includes('T2')], [true, false]);

// ── 8. pratinjau yang ditinggalkan + batas tidak menutup tab tujuan ───────────────────────────────
s = createTabsState();
for (let i = 1; i <= MAX_TABS - 1; i++) { s = focusRoute(s, `T${i}`, tick()).state; s = markActivity(s, `T${i}`); }
r = focusRoute(s, 'P', tick());
s = r.state;
r = focusRoute(s, 'Q', tick());
eq('pratinjau P ditinggalkan: P hilang dulu sehingga tidak ada tab tetap yang ikut ditutup lagi', [rutes(r.state).includes('P'), r.toReset.includes('P'), r.state.tabs.length], [false, true, MAX_TABS]);

// ── 9. reconcile (tablet diputar ke landscape) ────────────────────────────────────────────────────
s = createTabsState('A');
const rc = reconcile(s, 'B', tick());
eq('reconcile menambah rute saat ini sebagai tab tetap dan menjadikannya aktif', [rutes(rc), rc.active, tetap(rc)], [['Main', 'A', 'B'], 'B', ['Main', 'A', 'B']]);
eq('reconcile tidak menduplikasi bila rute sudah ada', rutes(reconcile(rc, 'A', tick())), ['Main', 'A', 'B']);

// ── 10. fokus berulang ke rute yang sama ──────────────────────────────────────────────────────────
s = createTabsState();
s = focusRoute(s, 'A', tick()).state;
const ulang = focusRoute(s, 'A', tick());
eq('fokus ulang ke rute aktif: tidak ada reset, tab pratinjau tetap pratinjau', [ulang.toReset, tetap(ulang.state)], [[], ['Main']]);

// ── 11. tautan dari dalam layar ke menu lain ('link'): tab asal tetap ada, tab tujuan terbuka otomatis ──
s = createTabsState();
s = focusRoute(s, 'PembelianTambah', tick()).state; // pratinjau, belum ada aktivitas tercatat
r = focusRoute(s, 'PembelianDPBeli', tick(), 'link');
eq('tautan: tab asal (bahkan pratinjau) tetap ada dan menjadi tetap, tidak direset', [rutes(r.state), tetap(r.state), r.toReset], [['Main', 'PembelianTambah', 'PembelianDPBeli'], ['Main', 'PembelianTambah'], []]);
eq('tautan: tab tujuan aktif, berstatus pratinjau', [r.state.active, r.state.tabs.find(x => x.route === 'PembelianDPBeli')!.pinned], ['PembelianDPBeli', false]);
eq('tautan: tidak ada penghitung reset untuk tab asal', r.state.resets.PembelianTambah, undefined);
// kembali ke tab asal lewat strip (menu): tab DP Beli pratinjau yang belum disentuh hilang, Pembelian tetap
r = focusRoute(r.state, 'PembelianTambah', tick(), 'menu');
eq('kembali ke asal lewat tab: pratinjau tujuan hilang, tab asal tetap', [rutes(r.state), r.toReset], [['Main', 'PembelianTambah'], ['PembelianDPBeli']]);
// tautan ke menu yang sudah terbuka: hanya berpindah
let t2 = createTabsState();
t2 = focusRoute(t2, 'A', tick()).state; t2 = markActivity(t2, 'A');
t2 = focusRoute(t2, 'B', tick()).state; t2 = markActivity(t2, 'B');
const lk = focusRoute(t2, 'A', tick(), 'link');
eq('tautan ke tab yang sudah ada: tidak menambah tab, tidak ada yang hilang', [rutes(lk.state), lk.toReset, lk.state.active], [['Main', 'A', 'B'], [], 'A']);
// tautan beruntun: A -> B -> C semuanya tetap
let t3 = createTabsState();
t3 = focusRoute(t3, 'A', tick()).state;
t3 = focusRoute(t3, 'B', tick(), 'link').state;
t3 = focusRoute(t3, 'C', tick(), 'link').state;
eq('tautan beruntun: A dan B tetap ada, C pratinjau aktif', [rutes(t3), tetap(t3)], [['Main', 'A', 'B', 'C'], ['Main', 'A', 'B']]);
// tautan dari Beranda
let t4 = focusRoute(createTabsState(), 'Dashboard', tick(), 'link').state;
eq('tautan dari Beranda: Beranda tetap, tujuan pratinjau', [rutes(t4), tetap(t4)], [['Main', 'Dashboard'], ['Main']]);
// batas tab tetap berlaku untuk tautan
let t5 = createTabsState();
for (let i = 1; i <= MAX_TABS - 1; i++) { t5 = focusRoute(t5, `T${i}`, tick()).state; t5 = markActivity(t5, `T${i}`); }
const lk5 = focusRoute(t5, 'BARU', tick(), 'link');
eq('tautan saat penuh: tab tetap paling lama (T1) ditutup, jumlah tetap batas', [lk5.state.tabs.length, lk5.toReset], [MAX_TABS, ['T1']]);

console.log(`\n${pass} lulus${failures.length ? `, ${failures.length} GAGAL` : ''}`);
failures.forEach(f => console.log('  ✗', f));
process.exit(failures.length ? 1 : 0);
