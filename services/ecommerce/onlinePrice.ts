import ApiService from '../api';

/**
 * Harga produk Shopee di layar Online: harga normal, harga diskon toko (harga coret), dan harga Flash Sale.
 * Satu varian / produk bisa ikut Diskon dan Flash Sale sekaligus, jadi ketiganya diatur terpisah.
 */

export interface FlashInfo {
  /** ID sesi flash sale di Shopee. */
  id: number;
  price: number;
  stock_allocated: number;
  start_time?: number;
  end_time?: number;
}

export interface DiscountInfo {
  /** ID promo diskon di Shopee. */
  id: number;
  name?: string;
  price: number;
  purchase_limit: number;
  start_time?: number;
  end_time?: number;
}

export type BoundInfo =
  | {
      type: 'masterbarang';
      id: number;
      nama: string;
      sku?: string;
      /** Harga Jual Online (masterbarang.hargajual2). */
      hargajual2: number | null;
      /** null bila user tidak berizin show_hpp. */
      hpp: number | null;
      /** Harga di marketplace = Harga Jual Online + markup/biaya (pengaturan harga marketplace). */
      expected_price: number | null;
    }
  | { type: 'bundling'; id: number; nama: string; sku?: string; hpp: number | null }
  | null;

export interface SaveResult {
  error?: string;
  warning?: string;
}

/** Markup dari HPP dalam persen: (harga - HPP) / HPP * 100. null bila HPP tidak diketahui / tidak boleh dilihat. */
export const markupPct = (price: number | null | undefined, hpp: number | null | undefined): number | null => {
  const p = Number(price);
  const h = Number(hpp);
  if (!(h > 0) || !(p > 0)) return null;
  return ((p - h) / h) * 100;
};

export const fmtMarkup = (m: number): string => `${m >= 0 ? '+' : '-'}${Math.abs(m).toFixed(1).replace('.', ',')}%`;

const reasonText = (v: any, fallback: string): string => (typeof v === 'string' && v ? v : fallback);

/** Ubah harga Flash Sale satu varian / produk pada sesi yang sedang berjalan. */
export async function saveFlashPrice(p: {
  idEcommerce: number;
  flash: FlashInfo;
  itemId: number;
  modelId: number;
  isVariant: boolean;
  price: number;
}): Promise<SaveResult> {
  const res = await ApiService.post(`/api/flash-sale/${p.flash.id}/update-items`, {
    id_ecommerce: p.idEcommerce,
    items: [
      {
        // Varian: item_id berisi model_id dan parent_id berisi item induk (kontrak endpoint flash sale yang sudah ada)
        item_id: p.isVariant ? p.modelId : p.itemId,
        isVariant: p.isVariant,
        parent_id: p.isVariant ? p.itemId : undefined,
        flash_price: p.price,
        stock_allocated: p.flash.stock_allocated,
      },
    ],
  });
  const failed = Array.isArray(res?.failure_list) && res.failure_list.length > 0;
  if (!res?.status || failed) {
    const why = res?.reason || res?.failure_list?.[0]?.failed_reason || res?.failure_list?.[0]?.reason || res?.message;
    return { error: reasonText(why, 'Shopee menolak perubahan harga flash sale.') };
  }
  return {};
}

/** Ubah harga diskon (harga coret) satu varian / produk pada promo toko yang sedang berjalan. */
export async function saveDiscountPrice(p: {
  idEcommerce: number;
  discount: DiscountInfo;
  itemId: number;
  modelId: number;
  isVariant: boolean;
  price: number;
}): Promise<SaveResult> {
  const res = await ApiService.post('/update/live_promo_price', {
    discount_id: p.discount.id,
    id_ecommerce: p.idEcommerce,
    items: [
      {
        item_id: p.itemId,
        model_id: p.isVariant ? p.modelId : 0,
        harga_promo: p.price,
        purchase_limit: p.discount.purchase_limit || 0,
      },
    ],
  });
  if (!(res?.success || res?.status)) {
    return { error: reasonText(res?.message || res?.reason, 'Gagal menyimpan harga diskon.') };
  }
  return {};
}

/** Ubah Harga Jual Online barang di Master Barang lalu sinkronkan harga ke marketplace (butuh Sync Price menyala). */
export async function saveMasterOnlinePrice(masterId: number, price: number): Promise<SaveResult> {
  const res = await ApiService.patch('/masterbarang', {
    id: { key: 'id', value: masterId },
    data: [{ hargajual2: price }],
  });
  if (!res?.status) {
    return { error: reasonText(res?.reason, 'Gagal menyimpan Harga Jual Online.') };
  }
  const sync = await ApiService.post('/ecommerce/sync/price', [{ id_barang: masterId }]);
  if (!sync?.status) {
    // Harga master sudah tersimpan; hanya sinkron ke marketplace yang gagal
    return {
      warning: `Harga Jual Online tersimpan, tetapi sinkron ke marketplace gagal: ${reasonText(sync?.reason, 'coba lagi nanti')}`,
    };
  }
  return {};
}

/** Ubah harga normal langsung di Shopee untuk varian yang belum terhubung ke Master Barang. */
export async function saveShopeeDirectPrice(p: {
  shopId: string;
  itemId: number;
  modelId: number;
  price: number;
}): Promise<SaveResult> {
  const res = await ApiService.post('/update/shopee/mass_price', {
    shop_id: p.shopId,
    items: [{ item_id: p.itemId, model_id: p.modelId || undefined, new_price: p.price }],
  });
  if (!res?.success || (Array.isArray(res.errors) && res.errors.length > 0)) {
    return { error: reasonText(res?.errors?.[0] || res?.message, 'Shopee menolak perubahan harga.') };
  }
  return {};
}
