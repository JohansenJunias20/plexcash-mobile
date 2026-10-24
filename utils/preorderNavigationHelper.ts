import moment from 'moment';

const ADMIN_EMAILS = ['johansen.junias17@gmail.com', 'josoft.josoft@gmail.com'];

export interface PendingPreOrderRow {
  id: number;
  tanggal_po: string | null;
  tanggal_perkiraan_sampai: string | null;
  supplier_nama: string | null;
  notes: string | null;
  qty: number;
  harga: number;
  satuan: string;
}

export interface PreOrderFilterState {
  dateFrom: string;
  dateTo: string;
  status: 'all' | 'pending' | 'converted' | 'merged';
  supplierId: number | null;
  ekspedisiId: number | null;
}

export interface PreOrderNavArgs {
  routeName: 'PreOrder';
  params: {
    screen: 'PreOrderMain';
    params?: { openPoId: number };
  };
}

const isTruthyPermission = (val: any): boolean => {
  if (val === undefined || val === null || val === false || val === 0 || val === '0' || val === '') return false;
  if (typeof val === 'string' && val.toLowerCase() === 'false') return false;
  return !!val;
};

export function canAccessPreOrderMenu(access: any, role?: string | null, email?: string | null): boolean {
  if (email && ADMIN_EMAILS.includes(email)) return true;
  if (role === 'admin') return true;
  return isTruthyPermission(access?.transaksi?.pembelian?.preorder);
}

export function buildPreOrderNavArgs(poId: number | null | undefined, canOpenPreOrder: boolean): PreOrderNavArgs | null {
  if (!canOpenPreOrder) return null;
  const n = Number(poId);
  if (Number.isInteger(n) && n > 0) {
    return {
      routeName: 'PreOrder',
      params: { screen: 'PreOrderMain', params: { openPoId: n } },
    };
  }
  return {
    routeName: 'PreOrder',
    params: { screen: 'PreOrderMain' },
  };
}

export function extractPendingPreOrderRows(rawData: any[] | null | undefined): PendingPreOrderRow[] {
  const pending: PendingPreOrderRow[] = [];
  if (!Array.isArray(rawData)) return pending;

  rawData.forEach((po: any) => {
    if (!po || po.id_pembelian || po.merged_into_id) return;
    const items = Array.isArray(po.items) ? po.items : [];
    items.forEach((it: any) => {
      pending.push({
        id: Number(po.id) || 0,
        tanggal_po: po.tanggal_po ?? null,
        tanggal_perkiraan_sampai: po.tanggal_perkiraan_sampai ?? null,
        supplier_nama: po.supplier_nama ?? null,
        notes: po.notes ?? null,
        qty: Number(it?.qty) || 0,
        harga: Number(it?.harga) || 0,
        satuan: it?.satuan || '',
      });
    });
  });

  return pending;
}

export function widenFiltersForTargetPreOrder<T extends PreOrderFilterState>(
  filters: T,
  targetPo: {
    tanggal_po?: string | null;
    id_supplier?: number | null;
    id_pembelian?: number | null;
    merged_into_id?: number | null;
    ekspedisi_ids?: number[] | null;
  } | null | undefined
): T {
  if (!targetPo) return filters;

  let dateFrom = filters.dateFrom;
  let dateTo = filters.dateTo;

  if (targetPo.tanggal_po) {
    const poMoment = moment(targetPo.tanggal_po);
    if (poMoment.isValid()) {
      const poDateStr = poMoment.format('YYYY-MM-DD');
      if (dateFrom && poMoment.isBefore(moment(dateFrom).startOf('day'))) {
        dateFrom = poDateStr;
      }
      if (dateTo && poMoment.isAfter(moment(dateTo).endOf('day'))) {
        dateTo = poDateStr;
      }
    }
  }

  let poStatus: 'pending' | 'converted' | 'merged' = targetPo.id_pembelian ? 'converted' : 'pending';
  if (!targetPo.id_pembelian && targetPo.merged_into_id) {
    poStatus = 'merged';
  }
  const status = filters.status !== 'all' && filters.status !== poStatus ? 'all' : filters.status;

  const supplierId =
    filters.supplierId !== null && filters.supplierId !== targetPo.id_supplier ? null : filters.supplierId;

  const ekspIds = Array.isArray(targetPo.ekspedisi_ids) ? targetPo.ekspedisi_ids : [];
  const ekspedisiId =
    filters.ekspedisiId !== null && !ekspIds.includes(filters.ekspedisiId) ? null : filters.ekspedisiId;

  if (
    dateFrom === filters.dateFrom &&
    dateTo === filters.dateTo &&
    status === filters.status &&
    supplierId === filters.supplierId &&
    ekspedisiId === filters.ekspedisiId
  ) {
    return filters;
  }

  return {
    ...filters,
    dateFrom,
    dateTo,
    status,
    supplierId,
    ekspedisiId,
  };
}
