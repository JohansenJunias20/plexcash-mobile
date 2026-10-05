/**
 * Event ringan: server membalas 403 dengan code ACCOUNT_PENDING_DELETION bila toko sedang dalam masa tenggang
 * penghapusan akun. ApiService memancarkan event ini; PendingDeletionGate (di App.tsx) menampilkan dialog
 * untuk membatalkan penghapusan (pemilik) atau keluar (staf).
 */
export interface PendingDeletionInfo {
  purge_at: string;
  is_owner: boolean;
  reason: string;
}

type Listener = (info: PendingDeletionInfo) => void;

const listeners = new Set<Listener>();
let last: PendingDeletionInfo | null = null;

export function emitAccountPendingDeletion(info: PendingDeletionInfo) {
  last = info;
  listeners.forEach((l) => l(info));
}

export function subscribeAccountPendingDeletion(l: Listener): () => void {
  listeners.add(l);
  if (last) l(last);
  return () => {
    listeners.delete(l);
  };
}

export function clearAccountPendingDeletion() {
  last = null;
}
