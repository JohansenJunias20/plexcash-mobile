import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

/**
 * Judul & ikon tab per rute drawer. Disalin dari label menu di CustomDrawerContent.tsx (satu sumber kebenaran visual):
 * bila label menu berubah, perbarui di sini juga. Rute yang tidak terdaftar memakai nama rutenya (lihat tabTitle).
 */
type IconName = ComponentProps<typeof Ionicons>['name'];

export const TAB_ROUTES: Record<string, { title: string; icon: IconName }> = {
  'Main': { title: 'Beranda', icon: 'home' as IconName },
  'AIAssist': { title: 'AI Assist', icon: 'sparkles' as IconName },
  'Pesanan': { title: 'Pesanan', icon: 'cart' as IconName },
  'ManageSubscription': { title: 'Langganan', icon: 'card' as IconName },
  'MySubscription': { title: 'Langganan Saya', icon: 'card' as IconName },
  'Dashboard': { title: 'Dashboard', icon: 'speedometer' as IconName },
  'BarangList': { title: 'Barang', icon: 'cube' as IconName },
  'SupplierList': { title: 'Supplier', icon: 'briefcase' as IconName },
  'CustomerList': { title: 'Customer', icon: 'people' as IconName },
  'SatuanList': { title: 'Satuan', icon: 'scale' as IconName },
  'BaganAkunList': { title: 'Bagan Akun', icon: 'calculator' as IconName },
  'UserList': { title: 'User', icon: 'person' as IconName },
  'UploadScreen': { title: 'Upload', icon: 'cloud-upload' as IconName },
  'BundlingList': { title: 'Bundling', icon: 'albums' as IconName },
  'ImportBarang': { title: 'Import', icon: 'download' as IconName },
  'WarehouseList': { title: 'Gudang', icon: 'business' as IconName },
  'KaryawanList': { title: 'Karyawan', icon: 'people-outline' as IconName },
  'PembelianTambah': { title: 'Tambah', icon: 'add-circle' as IconName },
  'PembelianSearch': { title: 'Search', icon: 'search' as IconName },
  'PembelianPelunasan': { title: 'Pelunasan', icon: 'cash' as IconName },
  'PembelianRetur': { title: 'Retur', icon: 'return-down-back' as IconName },
  'PembelianDPBeli': { title: 'DP Beli', icon: 'card' as IconName },
  'PreOrder': { title: 'Pre Order', icon: 'calendar' as IconName },
  'PembelianHutang': { title: 'Hutang', icon: 'wallet' as IconName },
  'PenjualanTambah': { title: 'Tambah', icon: 'add-circle' as IconName },
  'PenjualanSearch': { title: 'Search', icon: 'search' as IconName },
  'PenjualanPelunasan': { title: 'Pelunasan', icon: 'cash' as IconName },
  'PenjualanRetur': { title: 'Retur', icon: 'return-down-back' as IconName },
  'POSKasir': { title: 'POS Kasir', icon: 'print' as IconName },
  'PenjualanPiutang': { title: 'Piutang', icon: 'wallet' as IconName },
  'JurnalTambah': { title: 'Tambah', icon: 'add-circle' as IconName },
  'JurnalSearch': { title: 'Search', icon: 'search' as IconName },
  'JurnalBiaya': { title: 'Biaya', icon: 'cash' as IconName },
  'MutasiAkun': { title: 'Mutasi Akun', icon: 'swap-horizontal' as IconName },
  'KonversiValas': { title: 'Konversi Valas', icon: 'globe-outline' as IconName },
  'StokOpname': { title: 'Stok Opname', icon: 'clipboard' as IconName },
  'PesanBarang': { title: 'Pesan Barang', icon: 'cube' as IconName },
  'Absensi': { title: 'Absensi', icon: 'finger-print-outline' as IconName },
  'BayarGaji': { title: 'Bayar Gaji', icon: 'cash-outline' as IconName },
  'HutangPiutang': { title: 'Hutang & Piutang', icon: 'wallet-outline' as IconName },
  'DiskonScreen': { title: 'Diskon & Promo', icon: 'pricetag-outline' as IconName },
  'IklanShopee': { title: 'Iklan Shopee', icon: 'megaphone-outline' as IconName },
  'FlashSale': { title: 'Flash Sale Shopee', icon: 'flash-outline' as IconName },
  'PesananV2': { title: 'Pesanan V2', icon: 'list-circle' as IconName },
  'EcommerceChat': { title: 'Chat', icon: 'chatbubbles' as IconName },
  'Notifikasi': { title: 'Notifikasi', icon: 'notifications' as IconName },
  'Penarikan': { title: 'Penarikan', icon: 'wallet' as IconName },
  'ReturOnline': { title: 'Retur Online', icon: 'return-up-back' as IconName },
  'BookingOrders': { title: 'Booking Orders', icon: 'airplane' as IconName },
  'Integration': { title: 'Integration', icon: 'git-network' as IconName },
  'Pack': { title: 'Pack', icon: 'cube-outline' as IconName },
  'KesehatanToko': { title: 'Kesehatan Toko', icon: 'heart-half-outline' as IconName },
  'UrutanHarga': { title: 'Urutan Harga Variasi', icon: 'swap-vertical' as IconName },
  'EcommerceToolsProduct': { title: 'Produk', icon: 'pricetag' as IconName },
  'NaikkanProduk': { title: 'Naikkan Produk', icon: 'arrow-up' as IconName },
  'ProsesOtomatis': { title: 'Proses Otomatis', icon: 'cog' as IconName },
  'ScanOut': { title: 'Scan Out', icon: 'scan' as IconName },
  'ScanIn': { title: 'Scan In', icon: 'scan' as IconName },
  'ScanSearch': { title: 'Cari by Scan', icon: 'search-circle' as IconName },
  'Neraca': { title: 'Neraca', icon: 'stats-chart' as IconName },
  'LabaRugi': { title: 'Laba Rugi', icon: 'trending-up' as IconName },
  'LaporanBarang': { title: 'Laporan Barang', icon: 'bar-chart' as IconName },
  'Iklan': { title: 'Iklan', icon: 'megaphone' as IconName },
  'PerangkatList': { title: 'Perangkat WinForms', icon: 'desktop-outline' as IconName },
  'Setting': { title: 'Settings', icon: 'settings' as IconName },
  'WaKontak': { title: 'Kontak WhatsApp', icon: 'logo-whatsapp' as IconName },
  'UpdateLog': { title: 'Log Pembaruan', icon: 'time-outline' as IconName },
};

export function tabTitle(route: string): string {
  return TAB_ROUTES[route]?.title ?? route.replace(/([a-z])([A-Z])/g, '$1 $2');
}

export function tabIcon(route: string): IconName {
  return TAB_ROUTES[route]?.icon ?? 'document-outline';
}
