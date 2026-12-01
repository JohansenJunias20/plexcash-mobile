/**
 * Filter Riwayat Pembayaran DP Valas (Konversi Valas > Pembayaran DP), dipakai sama persis oleh web dan aplikasi mobile.
 * Fungsi murni (tanpa import): penyaringan terjadi di sisi klien atas data periode yang sudah dimuat.
 * Salinan persis dari Server/helper/FilterDpValas.ts di repo web; harus tetap sama.
 */

export interface DpValasBaris {
    id: number;
    nama_supplier?: string | null;
    kode_valas?: string | null;
    jumlah_valas?: number | string | null;
    total_idr?: number | string | null;
    terpakai?: number | string | null;
    diretur_valas?: number | string | null;
    sisa_valas?: number | string | null;
    keterangan?: string | null;
}

/** Status DP: pemakaian dan sisa valas. */
export type StatusDpValas = "semua" | "ada_sisa" | "sisa_habis" | "belum_terpakai" | "terpakai" | "diretur";

export interface FilterDpValas {
    /** Cari bebas di ID, supplier, mata uang, keterangan (tanpa membedakan huruf besar/kecil) */
    q: string;
    /** Nama supplier persis ("" = semua) */
    supplier: string;
    /** Kode mata uang ("" = semua) */
    valas: string;
    status: StatusDpValas;
    jumlahMin: string;
    jumlahMax: string;
    sisaMin: string;
    sisaMax: string;
    totalMin: string;
    totalMax: string;
}

export const FILTER_DP_VALAS_KOSONG: FilterDpValas = {
    q: "", supplier: "", valas: "", status: "semua",
    jumlahMin: "", jumlahMax: "", sisaMin: "", sisaMax: "", totalMin: "", totalMax: "",
};

export const STATUS_DP_VALAS_OPSI: { value: StatusDpValas; label: string }[] = [
    { value: "semua", label: "Semua status" },
    { value: "ada_sisa", label: "Masih ada sisa" },
    { value: "sisa_habis", label: "Sisa habis" },
    { value: "belum_terpakai", label: "Belum terpakai / diretur" },
    { value: "terpakai", label: "Pernah terpakai (pelunasan)" },
    { value: "diretur", label: "Pernah diretur" },
];

const EPS = 0.0001;

/** Angka dari isian pengguna ("1.090,88" tidak didukung; pakai titik atau koma sebagai desimal). Kosong/tidak valid = null. */
function angka(s: unknown): number | null {
    if (s === null || s === undefined) return null;
    const t = String(s).trim().replace(",", ".");
    if (t === "") return null;
    const n = Number(t);
    return isFinite(n) ? n : null;
}

function num(v: unknown): number {
    const n = Number(v);
    return isFinite(n) ? n : 0;
}

/** Sisa valas efektif: bila server tidak mengirim sisa_valas, dianggap utuh (= jumlah awal). */
export function sisaValasDp(b: DpValasBaris): number {
    return b.sisa_valas !== undefined && b.sisa_valas !== null ? num(b.sisa_valas) : num(b.jumlah_valas);
}

export function adaFilterDpAktif(f: FilterDpValas): boolean {
    return (Object.keys(FILTER_DP_VALAS_KOSONG) as (keyof FilterDpValas)[]).some(k => String(f[k]).trim() !== String(FILTER_DP_VALAS_KOSONG[k]));
}

/** Nilai unik terurut (untuk pilihan supplier / mata uang). */
export function nilaiUnikDp(list: DpValasBaris[], kunci: "nama_supplier" | "kode_valas"): string[] {
    const s = new Set<string>();
    for (const b of list) {
        const v = String(b[kunci] ?? "").trim();
        if (v) s.add(v);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, "id"));
}

function dalamRentang(nilai: number, min: number | null, max: number | null): boolean {
    if (min !== null && nilai < min - EPS) return false;
    if (max !== null && nilai > max + EPS) return false;
    return true;
}

export function filterDpValas<T extends DpValasBaris>(list: T[], f: FilterDpValas): T[] {
    const q = f.q.trim().toLowerCase().replace(/^#/, "");
    const jMin = angka(f.jumlahMin), jMax = angka(f.jumlahMax);
    const sMin = angka(f.sisaMin), sMax = angka(f.sisaMax);
    const tMin = angka(f.totalMin), tMax = angka(f.totalMax);
    return list.filter(b => {
        if (q) {
            const gudang = [String(b.id), b.nama_supplier, b.kode_valas, b.keterangan].map(x => String(x ?? "").toLowerCase()).join("\n");
            if (!gudang.includes(q)) return false;
        }
        if (f.supplier && String(b.nama_supplier ?? "").trim() !== f.supplier) return false;
        if (f.valas && String(b.kode_valas ?? "").trim() !== f.valas) return false;

        const sisa = sisaValasDp(b);
        const terpakai = num(b.terpakai) > EPS;
        const diretur = num(b.diretur_valas) > EPS;
        switch (f.status) {
            case "ada_sisa": if (!(sisa > EPS)) return false; break;
            case "sisa_habis": if (sisa > EPS) return false; break;
            case "belum_terpakai": if (terpakai || diretur) return false; break;
            case "terpakai": if (!terpakai) return false; break;
            case "diretur": if (!diretur) return false; break;
            default: break;
        }
        if (!dalamRentang(num(b.jumlah_valas), jMin, jMax)) return false;
        if (!dalamRentang(sisa, sMin, sMax)) return false;
        if (!dalamRentang(num(b.total_idr), tMin, tMax)) return false;
        return true;
    });
}
