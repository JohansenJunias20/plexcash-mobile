export interface Item {
  id: number;
  nama: string;
  sku: string;
  kategori: string;
  merk: string;
  satuan: string;
  stok: number;
  hargajual: number;
  hargajual2: number;
  jumlah_online: number;
  sync_stock: boolean;
  terjual?: number;
}

