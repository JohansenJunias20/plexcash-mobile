import ApiService from './api';

/**
 * Kontak WhatsApp (paritas fitur website): pengguna mendaftarkan nomor WA agar asisten WA PlexSeller
 * mengenali nomor itu sebagai milik database ini. Bukti = pengguna MENGIRIM "PLEX 123456" dari nomor itu
 * ke nomor WA PlexSeller (server tidak mengirim apa pun ke nomor pengguna).
 */

export const NOMOR_RM_DEFAULT = '6281291755095';
export const MAKS_NOMOR_DEFAULT = 10;

export type WaKontakStatus = 'aktif' | 'menunggu';
export type WaKontakSumber = 'aplikasi' | 'klaim_wa' | 'impor';

export interface WaKontak {
  id: number;
  nomor: string;
  label: string | null;
  status: WaKontakStatus;
  sumber: WaKontakSumber;
  perlu_ditinjau: number | boolean;
  kode_kadaluarsa: string | null;
  diverifikasi_at: string | null;
  created_at: string | null;
}

export interface WaKontakDaftar {
  status: boolean;
  kontak?: WaKontak[];
  notifikasi?: WaKontak[];
  maks_nomor?: number;
  nomor_tujuan?: string;
  nomor_rm?: string;
  reason?: string;
  kode?: string;
}

export interface WaKontakRingkas {
  status: boolean;
  jumlah_aktif?: number;
  notifikasi?: WaKontak[];
  nomor_rm?: string;
  reason?: string;
  kode?: string;
}

export interface WaKontakKode {
  status: boolean;
  id?: number;
  nomor?: string;
  kode_verifikasi?: string; // mis. 'PLEX 123456'
  kirim_ke?: string;
  berlaku_menit?: number;
  petunjuk?: string;
  reason?: string;
  kode?: string;
}

export interface WaKontakAksi {
  status: boolean;
  reason?: string;
  kode?: string;
}

export const waKontakApi = {
  daftar: (): Promise<WaKontakDaftar> => ApiService.get('/api/wa-kontak'),
  ringkas: (): Promise<WaKontakRingkas> => ApiService.get('/api/wa-kontak/ringkas'),
  tambah: (nomor: string, label: string): Promise<WaKontakKode> => ApiService.post('/api/wa-kontak', { nomor, label }),
  kodeBaru: (id: number): Promise<WaKontakKode> => ApiService.post(`/api/wa-kontak/${id}/kode`, {}),
  ubahLabel: (id: number, label: string): Promise<WaKontakAksi> => ApiService.put(`/api/wa-kontak/${id}`, { label }),
  hapus: (id: number): Promise<WaKontakAksi> => ApiService.delete(`/api/wa-kontak/${id}`, {}),
  tinjau: (id: number, aksi: 'setujui' | 'tolak'): Promise<WaKontakAksi> =>
    ApiService.post(`/api/wa-kontak/${id}/tinjau`, { aksi }),
};

/** Pesan ramah untuk error API (kode dari server). */
export function pesanError(res: { reason?: string; kode?: string } | null | undefined, cadangan: string): string {
  if (res?.kode === 'tabel_belum_ada') {
    return 'Fitur Kontak WhatsApp belum siap di server Anda. Silakan coba lagi nanti atau hubungi kami.';
  }
  if (res?.kode === 'terlalu_sering') {
    return res.reason || 'Terlalu sering meminta kode. Mohon tunggu sebentar lalu coba lagi.';
  }
  return res?.reason || cadangan;
}

/** 6281234567890 -> +62 812-3456-7890 */
export function formatNomor(nomor: string | null | undefined): string {
  const d = String(nomor || '').replace(/\D/g, '');
  if (!d) return '';
  if (!d.startsWith('62')) return `+${d}`;
  const sisa = d.slice(2);
  const bagian = [sisa.slice(0, 3), sisa.slice(3, 7), sisa.slice(7)].filter(Boolean);
  return `+62 ${bagian.join('-')}`;
}

export function urlBukaWhatsApp(kirimKe: string, kode: string): string {
  return `https://wa.me/${String(kirimKe).replace(/\D/g, '')}?text=${encodeURIComponent(kode)}`;
}

export function urlHubungiRm(nomorRm?: string | null): string {
  return `https://wa.me/${String(nomorRm || NOMOR_RM_DEFAULT).replace(/\D/g, '')}`;
}

// Pemberitahuan sederhana antar layar/komponen: layar Kontak WhatsApp memberi tahu gerbang global
// (dialog sambutan + banner) agar menyegarkan ringkasan setelah ada perubahan.
type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribeWaKontakChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function emitWaKontakChanged(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* diabaikan */
    }
  });
}
