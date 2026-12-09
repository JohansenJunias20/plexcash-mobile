import { useCallback } from 'react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useAccess } from '../context/AccessContext';
import { captureReturnTarget } from './useReturnToSource';

// Sama dengan CustomDrawerContent: akun admin selalu boleh
const ADMIN_EMAILS = ['johansen.junias17@gmail.com'];

export type KartuStokRowKind = 'pembelian' | 'penjualan' | 'gabungan';

export interface KartuStokTarget {
  /** Teks yang ditampilkan pada sel ID (contoh: "PBL/12") */
  label: string;
  open: () => void;
}

const truthy = (val: any): boolean => {
  if (val === undefined || val === null || val === false || val === 0 || val === '0' || val === '') return false;
  if (typeof val === 'string' && val.toLowerCase() === 'false') return false;
  return !!val;
};

/**
 * Tujuan klik ID pada Kartu Stok (paritas dengan web Kartustok.tsx):
 * Pembelian/BELI -> Rincian Pembelian, Penjualan/JUAL/JUAL.BUNDLING/JUAL.RESEP -> Detail Pesanan (Pesanan V2)
 * untuk pesanan marketplace; penjualan tanpa nomor pesanan/toko (offline, POS) atau akun tanpa izin Pesanan -> Rincian Penjualan,
 * RETUR.ONLINE -> Retur Online (terfilter ke order), STOK.OPNAME -> rincian Stok Opname, PRE.ORDER -> Pre Order.
 * Jenis lain (transfer gudang, produksi, retur beli/jual) tidak punya layar di mobile -> null (teks biasa).
 * Menu yang tidak diizinkan untuk akun ini juga null, sama seperti menu drawer yang disembunyikan.
 */
export function useKartuStokNavigation() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { access, role } = useAccess();
  const a = access as any;
  const isAdminRole = ADMIN_EMAILS.includes((user as any)?.email) || role === 'admin';
  const can = (val: any) => isAdminRole || truthy(val);

  const getTarget = useCallback(
    (row: any, kind: KartuStokRowKind, onBeforeNavigate?: () => void): KartuStokTarget | null => {
      if (!row) return null;
      const go = (fn: () => void) => () => {
        onBeforeNavigate?.();
        fn();
      };

      const openPembelian = (id: any): KartuStokTarget | null => {
        const n = Number(id);
        if (!n || !can(a?.transaksi?.pembelian?.search)) return null;
        return {
          label: `PBL/${n}`,
          open: go(() => {
            // returnTo: tombol kembali di Rincian membawa user kembali ke Kartu Stok (tumpukan layar), bukan ke daftar pencarian
            const returnTo = captureReturnTarget(navigation);
            navigation.navigate('PembelianSearch', { screen: 'PembelianRincian', params: { id: n, returnTo } });
          }),
        };
      };
      const openPenjualan = (id: any): KartuStokTarget | null => {
        const n = Number(id);
        if (!n) return null;
        const onlineId = String(row.online_id || '').trim();
        const idEcommerce = Number(row.id_ecommerce) || 0;
        if (onlineId && idEcommerce && can(a?.ecommerce?.pesanan)) {
          return {
            label: `PJL/${n}`,
            open: go(() => {
              const params = { id: onlineId, id_ecommerce: idEcommerce, source: 'pesanan_v2' };
              // Stack yang sudah punya Detail Pesanan: tumpuk di atasnya (juga agar pesanan yang sedang dibuka tidak
              // tertimpa). Selain itu buka di menu Pesanan V2; returnTo membawa tombol kembali ke Kartu Stok.
              if (navigation.getState?.()?.routeNames?.includes('OrderDetail')) {
                navigation.dispatch(StackActions.push('OrderDetail', params));
              } else {
                const returnTo = captureReturnTarget(navigation);
                navigation.navigate('PesananV2', { screen: 'OrderDetail', params: { ...params, returnTo } });
              }
            }),
          };
        }
        if (!can(a?.transaksi?.penjualan?.search)) return null;
        return {
          label: `PJL/${n}`,
          open: go(() => {
            const returnTo = captureReturnTarget(navigation);
            navigation.navigate('PenjualanSearch', { screen: 'PenjualanRincian', params: { id: n, returnTo } });
          }),
        };
      };

      if (kind === 'pembelian') return openPembelian(row.id_pembelian ?? row.ID_PEMBELIAN);
      if (kind === 'penjualan') return openPenjualan(row.id_penjualan ?? row.ID_PENJUALAN);

      const from = String(row.from || '').toUpperCase().trim().replace(/[\s_\-]+/g, '.');
      switch (from) {
        case 'BELI':
          return openPembelian(row.id_induk);
        case 'JUAL':
        case 'JUAL.BUNDLING':
        case 'JUAL.RESEP':
          return openPenjualan(row.id_induk);
        case 'RETUR.ONLINE':
        case 'RETURN.ONLINE': {
          const orderId = String(row.online_id || row.id_online || row.nama || '').trim();
          if (!orderId || !can(a?.ecommerce?.returonline)) return null;
          return {
            label: String(row.id ?? orderId),
            open: go(() => navigation.navigate('ReturOnline', { search: orderId, ts: Date.now() })),
          };
        }
        case 'STOK.OPNAME': {
          if (!can(a?.transaksi?.stokopname)) return null;
          // Buka langsung rincian stok opname yang diketuk (id_induk = id stok opname, sama dengan ?id= di web);
          // tanpa id hanya membuka daftar. returnTo: tombol kembali di rincian membawa user kembali ke Kartu Stok.
          const opnameId = Number(row.id_induk);
          return {
            label: String(row.id ?? '-'),
            open: go(() => {
              if (opnameId) {
                const returnTo = captureReturnTarget(navigation);
                navigation.navigate('StokOpname', { openId: opnameId, returnTo, ts: Date.now() });
              } else {
                navigation.navigate('StokOpname');
              }
            }),
          };
        }
        case 'PRE.ORDER':
          if (!can(a?.transaksi?.pembelian?.preorder)) return null;
          return {
            label: String(row.id ?? '-'),
            open: go(() => {
              // Buka langsung PO yang diklik (bila id-nya diketahui), bukan hanya daftar Pre Order
              const poId = Number(row.id_induk ?? row.id);
              if (poId) navigation.navigate('PreOrder', { screen: 'PreOrderMain', params: { openPoId: poId } });
              else navigation.navigate('PreOrder');
            }),
          };
        default:
          return null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigation, access, role, user]
  );

  return { getTarget };
}
