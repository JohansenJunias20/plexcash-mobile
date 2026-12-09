import * as SecureStore from 'expo-secure-store';
import * as Location from 'expo-location';
import { Platform } from 'react-native';
import ApiService, { API_BASE_URL } from '../../../services/api';

export interface SelfieStatus {
  drive_connected: boolean;
  gemini_configured: boolean;
  lokasi_aktif: number;
  consent_version: string;
  consent_text: string;
  retention_days: number;
}

export interface KaryawanSelfie {
  id: number;
  nama: string;
  jumlah_wajah: number;
  sudah_setuju: number;
  jam_masuk: string | null;
  jam_keluar: string | null;
  /** Absen istirahat (server baru; server lama tidak mengirim field ini). */
  sedang_istirahat?: number;
  istirahat_sejak?: string | null;
  menit_istirahat?: number;
}

export type JenisIstirahat = 'istirahat_keluar' | 'istirahat_masuk';

export interface LokasiAbsen {
  id?: number;
  nama: string;
  latitude: number | string;
  longitude: number | string;
  radius_m: number | string;
  aktif: number | boolean;
}

export interface SelfieLog {
  id: number;
  karyawan_id: number;
  nama: string;
  waktu: string;
  tipe: string | null;
  jenis?: string | null; // istirahat_keluar / istirahat_masuk
  status: 'auto_ok' | 'review' | 'disetujui' | 'ditolak' | 'dibatalkan';
  alasan: string | null;
  skor: number | null;
  jarak_m: number | null;
  platform: string | null;
  ada_foto: number;
  lokasi_nama: string | null;
  diputuskan_oleh: string | null;
}

export const STATUS_LABEL: Record<string, { label: string; bg: string; fg: string }> = {
  auto_ok: { label: 'Lolos otomatis', bg: '#dcfce7', fg: '#15803d' },
  review: { label: 'Perlu review', bg: '#fef3c7', fg: '#b45309' },
  disetujui: { label: 'Disetujui', bg: '#dcfce7', fg: '#15803d' },
  ditolak: { label: 'Ditolak sistem', bg: '#fee2e2', fg: '#b91c1c' },
  dibatalkan: { label: 'Ditolak supervisor', bg: '#e5e7eb', fg: '#374151' },
};

export const ENDPOINT = '/api/absensi-selfie';

/** URL foto (butuh header Authorization saat dimuat oleh <Image>). */
export const wajahFotoUrl = (id: number) => `${API_BASE_URL}${ENDPOINT}/wajah-foto/${id}`;
export const logFotoUrl = (id: number) => `${API_BASE_URL}${ENDPOINT}/log-foto/${id}`;

export async function getAuthHeaders(): Promise<Record<string, string>> {
  return (await ApiService.getAuthHeader()) as Record<string, string>;
}

/** ID perangkat acak per instalasi — hanya untuk jejak audit, bukan autentikasi. */
export async function getDeviceId(): Promise<string> {
  const KEY = 'absensi_device_id';
  try {
    let id = await SecureStore.getItemAsync(KEY);
    if (!id) {
      id = `${Platform.OS}-${Math.random().toString(36).slice(2, 12)}`;
      await SecureStore.setItemAsync(KEY, id);
    }
    return id;
  } catch {
    return `${Platform.OS}-unknown`;
  }
}

export interface Posisi {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  mocked: boolean;
  timestamp: number;
}

/** Ambil lokasi presisi tinggi + penanda lokasi palsu dari OS (Android). */
export async function ambilPosisi(): Promise<Posisi> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') {
    throw new Error('Izin lokasi ditolak. Aktifkan izin lokasi untuk PlexSeller di pengaturan HP.');
  }
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return {
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy ?? null,
    // `mocked` hanya diisi di Android; iOS tidak menyediakannya (selalu false).
    mocked: (pos as any).mocked === true,
    timestamp: pos.timestamp,
  };
}
