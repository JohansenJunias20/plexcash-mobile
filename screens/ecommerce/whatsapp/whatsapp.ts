// Tipe + pembantu bersama untuk Chat WhatsApp (Meta Cloud API). API: /api/whatsapp/chat/*
import moment from 'moment';

export interface WaAkun {
  phone_number_id: string;
  display_phone_number: string | null;
  nama_tampilan: string | null;
  status: string;
}

export interface WaPercakapan {
  id: number;
  phone_number_id: string;
  wa_id: string;
  nama: string | null;
  belum_dibaca: number;
  terakhir_pesan_at: string | null;
  terakhir_pesan: string | null;
  bisa_balas: boolean;
  sisa_jendela_detik: number;
}

export interface WaPesan {
  id: number;
  arah: 'masuk' | 'keluar';
  tipe: string;
  isi: string | null;
  punya_media: boolean;
  status: string;
  error: string | null;
  dikirim_oleh: string | null;
  waktu: string;
}

export const waNama = (p: { nama: string | null; wa_id: string }) => p.nama || `+${p.wa_id}`;

export const waWaktu = (t: string | null) => {
  if (!t) return '';
  const m = moment(t);
  return m.isSame(moment(), 'day') ? m.format('HH:mm') : m.format('DD/MM HH:mm');
};

export const waTanda = (p: WaPesan) =>
  p.arah !== 'keluar' ? '' : p.status === 'dibaca' ? '✓✓ dibaca' : p.status === 'sampai' ? '✓✓' : p.status === 'gagal' ? '⚠ gagal' : '✓';

export const waSisa = (detik: number) => {
  const j = Math.floor(detik / 3600);
  const m = Math.floor((detik % 3600) / 60);
  return j > 0 ? `${j} jam ${m} menit` : `${m} menit`;
};
