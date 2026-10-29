// Pengurutan resi saat cetak label (Setting "Urutan Label": Sort by SKU / SKU + Pengelompokan Qty). Salinan dari web: Server/view/helper/resiSort.ts
// Fungsi murni agar bisa diuji tanpa browser. Logika kunci sama dengan Pesanan V1
// (getMinSkuFromItems + sortShipLabelDataByGroupedSKUQuantity di Pesanan.tsx).

export type ResiSortMethod = 'NO_SORT' | 'SKU' | 'SKU_QTY_GROUP';

export type ResiSortItem = { sku?: string | null; seller_sku?: string | null; qty?: number | string | null; quantity?: number | string | null };

export type ResiSortSource = { id: string; items?: ResiSortItem[] | null };

export function normalizeResiSortMethod(value: unknown): ResiSortMethod {
    return value === 'SKU' || value === 'SKU_QTY_GROUP' ? value : 'NO_SORT';
}

const skuOf = (it: ResiSortItem | null | undefined): string => String(it?.sku ?? it?.seller_sku ?? '').trim();

/** SKU terkecil secara alfabet (tanpa peduli huruf besar/kecil); '' bila tidak ada SKU. */
export function getMinSku(items?: ResiSortItem[] | null): string {
    if (!Array.isArray(items) || items.length === 0) return '';
    const skus = items.map(it => skuOf(it).toLowerCase()).filter(s => s.length > 0);
    if (skus.length === 0) return '';
    return skus.sort((a, b) => a.localeCompare(b))[0];
}

type Signature = { key: string; uniqueSkuCount: number };

/** Tanda tangan kombinasi SKU + total qty per SKU, sama untuk pesanan dengan isi yang sama. */
export function buildSkuQtySignature(items?: ResiSortItem[] | null): Signature {
    const skuMap = new Map<string, number>();
    if (Array.isArray(items)) {
        for (const it of items) {
            const raw = skuOf(it);
            const sku = raw ? raw.toUpperCase() : 'NO_SKU';
            const qtyNum = Number(it?.qty ?? it?.quantity ?? 1);
            skuMap.set(sku, (skuMap.get(sku) || 0) + (Number.isFinite(qtyNum) ? qtyNum : 1));
        }
    }
    const pairs = Array.from(skuMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    return { key: pairs.map(([sku, qty]) => `${sku}:${qty}`).join('|') || 'NO_ITEMS', uniqueSkuCount: pairs.length };
}

/**
 * Peringkat urutan tiap pesanan (id -> 0..n-1) menurut metode sort.
 * SKU: SKU terkecil, pesanan tanpa SKU di akhir, lalu id agar stabil.
 * SKU_QTY_GROUP: kombinasi SKU yang sama berdekatan; sedikit SKU unik dulu, yang kosong di akhir.
 */
export function buildResiSortRanks(sources: ResiSortSource[], method: ResiSortMethod): Map<string, number> {
    const ranks = new Map<string, number>();
    if (method === 'NO_SORT') return ranks;

    let ordered: ResiSortSource[];
    if (method === 'SKU') {
        const keyed = sources.map(s => ({ s, sku: getMinSku(s.items) }));
        keyed.sort((a, b) => {
            const aEmpty = a.sku === '';
            const bEmpty = b.sku === '';
            if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
            const c = a.sku.localeCompare(b.sku);
            return c !== 0 ? c : a.s.id.localeCompare(b.s.id);
        });
        ordered = keyed.map(k => k.s);
    } else {
        const keyed = sources.map(s => ({ s, sig: buildSkuQtySignature(s.items) }));
        keyed.sort((a, b) => {
            const aEmpty = a.sig.uniqueSkuCount === 0;
            const bEmpty = b.sig.uniqueSkuCount === 0;
            if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
            if (a.sig.uniqueSkuCount !== b.sig.uniqueSkuCount) return a.sig.uniqueSkuCount - b.sig.uniqueSkuCount;
            const c = a.sig.key.localeCompare(b.sig.key);
            return c !== 0 ? c : a.s.id.localeCompare(b.s.id);
        });
        ordered = keyed.map(k => k.s);
    }
    ordered.forEach((s, idx) => { if (!ranks.has(s.id)) ranks.set(s.id, idx); });
    return ranks;
}

/** Urutkan label menurut peringkat; yang tak punya peringkat ditaruh di akhir dengan urutan relatif tetap. */
export function sortLabelsByRank<T extends { order_id: string }>(labels: T[], ranks: Map<string, number>): T[] {
    if (ranks.size === 0) return labels;
    const rankOf = (l: T) => ranks.get(String(l.order_id)) ?? Number.MAX_SAFE_INTEGER;
    return labels
        .map((l, idx) => ({ l, idx, r: rankOf(l) }))
        .sort((a, b) => (a.r - b.r) || (a.idx - b.idx))
        .map(x => x.l);
}
