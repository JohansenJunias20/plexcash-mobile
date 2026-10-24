/**
 * Pengujian unit navigasi Pre Order Pending Modal di aplikasi mobile.
 */
import {
  canAccessPreOrderMenu,
  buildPreOrderNavArgs,
  extractPendingPreOrderRows,
  widenFiltersForTargetPreOrder,
  PreOrderFilterState,
} from '../utils/preorderNavigationHelper';

let pass = 0;
const failures: string[] = [];

function eq(name: string, actual: any, expected: any) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    pass++;
    return;
  }
  failures.push(`${name}: diharapkan ${JSON.stringify(expected)}, dapat ${JSON.stringify(actual)}`);
}

eq('mobile izin false -> ditolak', canAccessPreOrderMenu({ transaksi: { pembelian: { preorder: false } } }, 'user', 'staff@toko.com'), false);
eq('mobile izin string false -> ditolak', canAccessPreOrderMenu({ transaksi: { pembelian: { preorder: 'false' } } }, 'user', 'staff@toko.com'), false);
eq('mobile role admin -> diizinkan', canAccessPreOrderMenu({}, 'admin', 'owner@toko.com'), true);
eq('mobile izin true -> diizinkan', canAccessPreOrderMenu({ transaksi: { pembelian: { preorder: true } } }, 'user', 'staff@toko.com'), true);

eq('nav tanpa izin -> null', buildPreOrderNavArgs(88, false), null);
eq('nav ke PO spesifik -> PreOrderMain openPoId 88', buildPreOrderNavArgs(88, true), {
  routeName: 'PreOrder',
  params: { screen: 'PreOrderMain', params: { openPoId: 88 } },
});
eq('nav ke menu Pre Order umum -> PreOrderMain tanpa openPoId', buildPreOrderNavArgs(undefined, true), {
  routeName: 'PreOrder',
  params: { screen: 'PreOrderMain' },
});
eq('nav dengan poId 0 jatuh ke menu Pre Order umum', buildPreOrderNavArgs(0, true), {
  routeName: 'PreOrder',
  params: { screen: 'PreOrderMain' },
});

const pending = extractPendingPreOrderRows([
  { id: 1, tanggal_po: '2026-06-01', tanggal_perkiraan_sampai: '2026-06-15', supplier_nama: 'Sup 1', notes: 'Catatan', id_pembelian: null, merged_into_id: null, items: [{ qty: '5', harga: '25000', satuan: 'pcs' }] },
  { id: 2, tanggal_po: '2026-06-02', tanggal_perkiraan_sampai: null, supplier_nama: 'Sup 2', notes: null, id_pembelian: 12, merged_into_id: null, items: [{ qty: 3, harga: 10000, satuan: 'pcs' }] },
]);
eq('mobile extractPendingPreOrderRows menyaring PO sudah jadi pembelian', pending.length, 1);
eq('mobile extractPendingPreOrderRows id 1', pending[0]?.id, 1);

const baseFilters: PreOrderFilterState = {
  dateFrom: '2026-08-24',
  dateTo: '2026-12-24',
  status: 'all',
  supplierId: null,
  ekspedisiId: null,
};
const widened = widenFiltersForTargetPreOrder(baseFilters, {
  tanggal_po: '2026-04-02',
  id_supplier: 9,
  id_pembelian: null,
  merged_into_id: null,
  ekspedisi_ids: [],
});
eq('mobile widenFiltersForTargetPreOrder memperlebar dateFrom', widened.dateFrom, '2026-04-02');

if (failures.length > 0) {
  console.error(`GAGAL (${failures.length}):`, failures);
  process.exit(1);
}
console.log(`LULUS MOBILE: semua ${pass} pengujian sesuai harapan.`);
