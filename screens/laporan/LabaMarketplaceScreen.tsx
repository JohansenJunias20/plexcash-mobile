import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import DateTimePicker from '../../components/AppDateTimePicker';
import moment from 'moment';
import ApiService from '../../services/api';
import PinGuard from '../../components/PinGuard';
import { useRequestGuard } from '../../hooks/useRequestGuard';

// Laba Marketplace (sama dengan web /laba_marketplace):
// - Sudah Cair: penarikan sudah dicatat + dana sudah dilepas marketplace (per periode tanggal pesanan)
// - Belum Cair: estimasi dari Shopee/TikTok untuk semua pesanan yang sedang menunggu pencairan
// - Biaya iklan Shopee Ads per toko untuk periode laporan
// Di iPad/landscape tata letaknya mengikuti web (3 kotak sejajar + tabel), di HP ditumpuk.

const rupiah = (n: number | null | undefined) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Number(n || 0));
const num = (v: any) => Number(v || 0);

interface IPlatformCair {
  platform: string;
  omset_cair: number;
  hpp_cair: number;
  total_biaya: number;
  biaya_iklan: number;
  biaya_ekspedisi: number;
  biaya_platform: number;
  jumlah_pesanan: number;
  jumlah_dilepas: number;
  omset_dilepas: number;
  hpp_dilepas: number;
  dana_dilepas: number;
  jumlah_tanpa_hpp: number;
  omset_tanpa_hpp: number;
  biaya_tanpa_hpp: number;
  jumlah_dilepas_tanpa_hpp: number;
  dana_dilepas_tanpa_hpp: number;
}

interface ITokoCair {
  platform: string;
  id_ecommerce: number;
  nama_toko: string;
  omset_cair: number;
  hpp_cair: number;
  total_biaya: number;
  jumlah_dilepas?: number;
  omset_dilepas?: number;
  hpp_dilepas?: number;
  dana_dilepas?: number;
  jumlah_tanpa_hpp?: number;
  omset_tanpa_hpp?: number;
  biaya_tanpa_hpp?: number;
  jumlah_dilepas_tanpa_hpp?: number;
  dana_dilepas_tanpa_hpp?: number;
}

interface IPesananBelumCair {
  id_online: string;
  status: string;
  tanggal_order: number | null;
  omset: number | null;
  estimasi_dana: number;
  hpp: number | null;
  laba: number | null;
  estimasi_cair: number | null;
  estimasi_cair_text: string;
  dikecualikan?: string | null;
  /** true = PERKIRAAN pesanan COD / belum terdaftar di daftar marketplace (bukan data marketplace) */
  perkiraan?: boolean;
  sumber_dana?: 'marketplace' | 'rata2' | null;
}

interface IPesananCod {
  id_online: string;
  status: string;
  payment_method: string | null;
  tanggal_order: number | null;
  omset: number | null;
  hpp: number | null;
  estimasi_dana: number | null;
  laba: number | null;
  /** 'marketplace' = angka asli estimasi Shopee; 'rata2' = perkiraan rata-rata potongan (tidak ada di server lama) */
  sumber_dana?: 'marketplace' | 'rata2' | null;
}

// Hanya ada di server yang sudah diperbarui; aplikasi tetap jalan tanpanya (opsional).
interface IEstimasiCod {
  jumlah_pesanan: number;
  jumlah_cod: number;
  omset: number;
  estimasi_dana: number;
  hpp: number;
  laba: number;
  jumlah_tanpa_hpp: number;
  jumlah_tanpa_estimasi: number;
  rasio_potongan: number | null;
  jumlah_dana_marketplace?: number;
  jumlah_dana_rata2?: number;
  pesanan: IPesananCod[];
}

// Field tambahan dari server yang sudah diperbarui (null/tidak ada di server lama atau mode "semua").
interface IPesananDilepas {
  id_online: string;
  status: string;
  payment_method?: string | null;
  omset: number | null;
  dana: number | null;
  potongan?: number | null;
  hpp: number | null;
  laba: number | null;
  waktu_dilepas?: number | null;
}

interface IDilepasMarketplace {
  jumlah: number;
  omset: number;
  dana: number;
  potongan: number;
  hpp: number;
  laba: number;
  jumlah_tanpa_hpp: number;
  dana_tanpa_hpp: number;
  omset_tanpa_hpp: number;
  pesanan: IPesananDilepas[];
}

interface IReturDilepas {
  jumlah: number;
  dana: number;
  pesanan: IPesananDilepas[];
}

interface IKontrol {
  pesanan_aktif: number;
  tercatat: number;
  dilepas_marketplace: number;
  belum_cair: number;
  cod: number;
  tak_terklasifikasi: { jumlah: number; omset: number; pesanan: { id_online: string; status: string; omset: number | null }[] };
}

interface ITokoBelumCair {
  id_ecommerce: number;
  nama_toko: string;
  platform: string;
  error?: string;
  diambil_pada?: number;
  jumlah_pesanan?: number;
  estimasi_dana?: number;
  hpp?: number;
  laba?: number;
  jumlah_tanpa_hpp?: number;
  estimasi_dana_tanpa_hpp?: number;
  jumlah_dikecualikan?: number;
  estimasi_dana_dikecualikan?: number;
  jumlah_tanpa_tanggal?: number;
  estimasi_dana_tanpa_tanggal?: number;
  pesanan: IPesananBelumCair[];
  estimasi_cod?: IEstimasiCod | null;
  dilepas_marketplace?: IDilepasMarketplace | null;
  retur_dilepas?: IReturDilepas | null;
  kontrol?: IKontrol | null;
  dilepas_error?: string | null;
  dilepas_info?: { dicek?: number; gagal?: number; dilewati?: number } | null;
}

interface IIklanToko {
  id_ecommerce: number;
  nama_toko: string;
  platform: string;
  status: 'ok' | 'belum_integrasi' | 'kedaluwarsa' | 'error' | 'tidak_didukung';
  biaya_iklan: number;
  pesan?: string;
}

const IKLAN_LABEL: Record<string, string> = {
  kedaluwarsa: 'Ads kedaluwarsa',
  belum_integrasi: 'Belum integrasi Ads',
  tidak_didukung: 'Belum didukung',
  error: 'Gagal diambil',
};

const PAGE = 50;

export default function LabaMarketplaceScreen() {
  const navigation = useNavigation();
  return (
    <PinGuard title="Laba Marketplace" onCancel={() => navigation.goBack()}>
      <LabaMarketplaceContent />
    </PinGuard>
  );
}

function LabaMarketplaceContent() {
  const navigation = useNavigation();
  const { width, height } = useWindowDimensions();
  // iPad / tablet landscape: tampil seperti web.
  const wide = width >= 900 || (width > height && width >= 700);

  const [dateStart, setDateStart] = useState(moment().startOf('month').toDate());
  const [dateEnd, setDateEnd] = useState(moment().endOf('month').toDate());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [activeShortcut, setActiveShortcut] = useState<string | null>('this_month');

  const [loadingCair, setLoadingCair] = useState(false);
  const [platformCair, setPlatformCair] = useState<IPlatformCair[]>([]);
  const [tokoCair, setTokoCair] = useState<ITokoCair[]>([]);
  const [loadingBelum, setLoadingBelum] = useState(false);
  const [belumCair, setBelumCair] = useState<ITokoBelumCair[]>([]);
  const [loadingIklan, setLoadingIklan] = useState(false);
  const [iklan, setIklan] = useState<IIklanToko[]>([]);
  // Isi saldo iklan yang sudah dipotong dari penghasilan, per id_ecommerce.
  const [loadingIsiSaldo, setLoadingIsiSaldo] = useState(false);
  const [isiSaldo, setIsiSaldo] = useState<Map<number, number>>(new Map());
  const [isiSaldoGagal, setIsiSaldoGagal] = useState<string[]>([]);
  const [filterToko, setFilterToko] = useState<number | null>(null);
  // "periode" = pesanan yang dibuat pada rentang tanggal laporan; "semua" = semua yang sedang pending.
  const [modeBelum, setModeBelum] = useState<'periode' | 'semua'>('periode');
  const [limit, setLimit] = useState(PAGE);
  const [showTak, setShowTak] = useState(false);

  // Penjaga respons usang terpisah untuk tiap permintaan.
  const cairGuard = useRequestGuard();
  const belumGuard = useRequestGuard();
  const iklanGuard = useRequestGuard();

  const shortcuts = [
    { id: 'this_month', label: 'Bulan Ini', range: () => [moment().startOf('month'), moment().endOf('month')] },
    { id: 'last_month', label: 'Bulan Lalu', range: () => [moment().subtract(1, 'month').startOf('month'), moment().subtract(1, 'month').endOf('month')] },
    { id: '30d', label: '30 Hari', range: () => [moment().subtract(30, 'days'), moment()] },
    { id: '7d', label: '7 Hari', range: () => [moment().subtract(7, 'days'), moment()] },
  ];

  // Dicicil per 1000 pesanan karena detail dana harus ditanyakan ke Shopee. Server lama (tanpa endpoint) cukup dilewati.
  const fetchIsiSaldo = useCallback(async (id: number, data: IIklanToko[], start: string, end: string) => {
    const toko = data.filter(t => t.platform === 'SHOPEE' && t.status === 'ok' && num(t.biaya_iklan) > 0);
    if (!toko.length) return;
    setLoadingIsiSaldo(true);
    for (const t of toko) {
      try {
        let total = 0;
        for (let offset: number | null = 0; offset != null;) {
          const res: any = await ApiService.get(`/get/laporan/labamarketplace/isisaldoiklan?start=${start}&end=${end}&id_ecommerce=${t.id_ecommerce}&offset=${offset}`);
          if (!iklanGuard.isCurrent(id)) return;
          if (!res?.status) throw new Error(res?.message);
          total += num(res.data.isi_saldo);
          offset = res.data.berikutnya;
        }
        setIsiSaldo(prev => new Map(prev).set(t.id_ecommerce, total));
      } catch (e) {
        if (!iklanGuard.isCurrent(id)) return;
        console.error('Error fetching isi saldo iklan:', e);
        setIsiSaldoGagal(prev => [...prev, t.nama_toko]);
      }
    }
    setLoadingIsiSaldo(false);
  }, [iklanGuard]);

  const fetchCairDanIklan = useCallback(async () => {
    const start = moment(dateStart).format('YYYY-MM-DD');
    const end = moment(dateEnd).format('YYYY-MM-DD');

    const cairId = cairGuard.begin();
    const iklanId = iklanGuard.begin();
    setLoadingCair(true);
    setLoadingIklan(true);
    setIklan([]);
    setIsiSaldo(new Map());
    setIsiSaldoGagal([]);
    setLoadingIsiSaldo(false);
    setPlatformCair([]);
    setTokoCair([]);

    ApiService.get(`/get/laporan/labamarketplace/iklan?start=${start}&end=${end}`)
      .then((res: any) => {
        if (!iklanGuard.isCurrent(iklanId)) return;
        const data: IIklanToko[] = res?.status && Array.isArray(res.data) ? res.data : [];
        setIklan(data);
        fetchIsiSaldo(iklanId, data, start, end);
      })
      .catch((e: any) => {
        if (!iklanGuard.isCurrent(iklanId)) return;
        console.error('Error fetching biaya iklan:', e);
        setIklan([]);
      })
      .finally(() => {
        if (iklanGuard.isCurrent(iklanId)) setLoadingIklan(false);
      });

    try {
      const res: any = await ApiService.get(`/get/laporan/labamarketplace?start=${start}&end=${end}`);
      if (!cairGuard.isCurrent(cairId)) return;
      setPlatformCair(res?.status && Array.isArray(res.data) ? res.data.map((d: any) => ({
        platform: d.platform,
        omset_cair: num(d.omset_cair),
        hpp_cair: num(d.hpp_cair),
        total_biaya: num(d.total_biaya),
        biaya_iklan: num(d.biaya_iklan),
        biaya_ekspedisi: num(d.biaya_ekspedisi),
        biaya_platform: num(d.biaya_platform),
        jumlah_pesanan: num(d.jumlah_pesanan),
        jumlah_dilepas: num(d.jumlah_dilepas),
        omset_dilepas: num(d.omset_dilepas),
        hpp_dilepas: num(d.hpp_dilepas),
        dana_dilepas: num(d.dana_dilepas),
        jumlah_tanpa_hpp: num(d.jumlah_tanpa_hpp),
        omset_tanpa_hpp: num(d.omset_tanpa_hpp),
        biaya_tanpa_hpp: num(d.biaya_tanpa_hpp),
        jumlah_dilepas_tanpa_hpp: num(d.jumlah_dilepas_tanpa_hpp),
        dana_dilepas_tanpa_hpp: num(d.dana_dilepas_tanpa_hpp),
      })) : []);
      setTokoCair(res?.status && Array.isArray(res.per_toko) ? res.per_toko : []);
    } catch (e) {
      if (!cairGuard.isCurrent(cairId)) return;
      console.error('Error fetching laba marketplace:', e);
      setPlatformCair([]);
      setTokoCair([]);
    } finally {
      if (cairGuard.isCurrent(cairId)) setLoadingCair(false);
    }
  }, [dateStart, dateEnd, cairGuard, iklanGuard, fetchIsiSaldo]);

  const fetchBelumCair = useCallback(async (refresh = false) => {
    const id = belumGuard.begin();
    setLoadingBelum(true);
    // Pindah periode/mode: kosongkan data lama (Muat ulang tetap menampilkan data sebelumnya sampai hasil baru tiba).
    if (!refresh) { setBelumCair([]); setShowTak(false); }
    try {
      const q: string[] = [];
      if (refresh) q.push('refresh=1');
      if (modeBelum === 'periode') {
        q.push(`start=${moment(dateStart).format('YYYY-MM-DD')}`, `end=${moment(dateEnd).format('YYYY-MM-DD')}`);
      }
      const res: any = await ApiService.get(`/get/laporan/labamarketplace/belumcair?${q.join('&')}`);
      if (!belumGuard.isCurrent(id)) return;
      setBelumCair(res?.status && Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      if (!belumGuard.isCurrent(id)) return;
      console.error('Error fetching belum cair:', e);
      setBelumCair([]);
    } finally {
      if (belumGuard.isCurrent(id)) setLoadingBelum(false);
    }
  }, [belumGuard, modeBelum, dateStart, dateEnd]);

  useEffect(() => {
    fetchCairDanIklan();
  }, [fetchCairDanIklan]);

  useEffect(() => {
    fetchBelumCair();
  }, [fetchBelumCair]);

  // ---- Perhitungan (sama dengan web) ----
  const iklanInfo = useMemo(() => {
    const ok = iklan.filter(t => t.status === 'ok');
    return {
      total: ok.reduce((a, t) => a + num(t.biaya_iklan), 0),
      platformApi: new Set(ok.map(t => t.platform)),
      peringatan: iklan.filter(t => t.status !== 'ok'),
    };
  }, [iklan]);

  const cair = useMemo(() => {
    const sum = (f: (b: IPlatformCair) => number) => platformCair.reduce((a, b) => a + f(b), 0);
    const omset = sum(b => b.omset_cair + b.omset_dilepas);
    const hpp = sum(b => b.hpp_cair + b.hpp_dilepas);
    const dana = sum(b => b.omset_cair + b.total_biaya + b.dana_dilepas);
    const biayaLain = sum(b => Math.abs(b.biaya_ekspedisi) + Math.abs(b.biaya_platform));
    // Biaya iklan TIDAK dikurangi dari laba sudah cair; dikurangi sekali di total akhir.
    const iklanTercatat = sum(b => (iklanInfo.platformApi.has(b.platform) ? 0 : Math.abs(b.biaya_iklan)));
    // Pesanan tanpa HPP (HPP 0/tanpa rincian) tetap masuk omset & dana, tetapi dikeluarkan dari LABA
    // (laba = dana - HPP; dana pesanan tanpa HPP dibuang agar tidak dihitung sebagai laba 100%).
    // Tanda: total_biaya negatif (dana = omset + total_biaya), jadi dana tanpa HPP = omset_tanpa_hpp + biaya_tanpa_hpp.
    const danaTanpaHpp = sum(b => b.omset_tanpa_hpp + b.biaya_tanpa_hpp + b.dana_dilepas_tanpa_hpp);
    const tanpaHpp = sum(b => b.jumlah_tanpa_hpp + b.jumlah_dilepas_tanpa_hpp);
    return {
      omset, hpp, dana, biayaLain, danaTanpaHpp, tanpaHpp,
      potongan: omset - dana,
      biayaIklan: iklanInfo.total + iklanTercatat,
      iklanTercatat,
      pesanan: sum(b => b.jumlah_pesanan + b.jumlah_dilepas),
      belumDicatat: sum(b => b.jumlah_dilepas),
      danaBelumDicatat: sum(b => b.dana_dilepas),
      laba: dana - danaTanpaHpp - hpp - biayaLain,
    };
  }, [platformCair, iklanInfo]);

  const belum = useMemo(() => {
    const ok = belumCair.filter(t => !t.error);
    return {
      dana: ok.reduce((a, t) => a + num(t.estimasi_dana), 0),
      hpp: ok.reduce((a, t) => a + num(t.hpp), 0),
      laba: ok.reduce((a, t) => a + num(t.laba), 0),
      pesanan: ok.reduce((a, t) => a + num(t.jumlah_pesanan), 0),
      tanpaHpp: ok.reduce((a, t) => a + num(t.jumlah_tanpa_hpp), 0),
      danaTanpaHpp: ok.reduce((a, t) => a + num(t.estimasi_dana_tanpa_hpp), 0),
      dikecualikan: ok.reduce((a, t) => a + num(t.jumlah_dikecualikan), 0),
      danaDikecualikan: ok.reduce((a, t) => a + num(t.estimasi_dana_dikecualikan), 0),
      tanpaTanggal: ok.reduce((a, t) => a + num(t.jumlah_tanpa_tanggal), 0),
      danaTanpaTanggal: ok.reduce((a, t) => a + num(t.estimasi_dana_tanpa_tanggal), 0),
      gagal: belumCair.filter(t => t.error),
      diambil: ok.reduce((a, t) => Math.max(a, num(t.diambil_pada)), 0),
    };
  }, [belumCair]);

  // Perkiraan COD / pesanan berjalan yang tidak ada di daftar marketplace (dipisah dari angka marketplace)
  const cod = useMemo(() => {
    const list = belumCair.filter(t => !t.error && t.estimasi_cod).map(t => t.estimasi_cod as IEstimasiCod);
    const omsetBerdana = list.reduce((a, c) => a + c.pesanan.filter(p => p.estimasi_dana != null).reduce((s, p) => s + num(p.omset), 0), 0);
    const dana = list.reduce((a, c) => a + num(c.estimasi_dana), 0);
    return {
      ada: list.length > 0,
      pesanan: list.reduce((a, c) => a + num(c.jumlah_pesanan), 0),
      jumlahCod: list.reduce((a, c) => a + num(c.jumlah_cod), 0),
      omset: list.reduce((a, c) => a + num(c.omset), 0),
      dana,
      hpp: list.reduce((a, c) => a + num(c.hpp), 0),
      laba: list.reduce((a, c) => a + num(c.laba), 0),
      tanpaHpp: list.reduce((a, c) => a + num(c.jumlah_tanpa_hpp), 0),
      tanpaEstimasi: list.reduce((a, c) => a + num(c.jumlah_tanpa_estimasi), 0),
      // Pesanan yang dananya angka asli Shopee vs perkiraan rata-rata (server lama tidak mengirim hitungan ini).
      danaMarketplace: list.reduce((a, c) => a + num(c.jumlah_dana_marketplace), 0),
      danaRata2: list.reduce((a, c) => a + num(c.jumlah_dana_rata2), 0),
      potonganPersen: omsetBerdana > 0 ? (1 - dana / omsetBerdana) * 100 : null,
    };
  }, [belumCair]);

  // Pesanan yang sudah dilepas marketplace tetapi belum tercatat di Penarikan (hanya mode periode; null di mode "semua")
  const dilepas = useMemo(() => {
    const ok = belumCair.filter(t => !t.error);
    const dl = ok.filter(t => t.dilepas_marketplace).map(t => t.dilepas_marketplace as IDilepasMarketplace);
    const rt = ok.filter(t => t.retur_dilepas).map(t => t.retur_dilepas as IReturDilepas);
    const kt = ok.filter(t => t.kontrol).map(t => t.kontrol as IKontrol);
    const s = (xs: any[], f: (x: any) => number) => xs.reduce((a, x) => a + f(x), 0);
    return {
      ada: dl.length > 0 || rt.length > 0 || kt.length > 0,
      jumlah: s(dl, x => num(x.jumlah)),
      omset: s(dl, x => num(x.omset)),
      dana: s(dl, x => num(x.dana)),
      potongan: s(dl, x => num(x.potongan)),
      hpp: s(dl, x => num(x.hpp)),
      laba: s(dl, x => num(x.laba)),
      tanpaHpp: s(dl, x => num(x.jumlah_tanpa_hpp)),
      danaTanpaHpp: s(dl, x => num(x.dana_tanpa_hpp)),
      returJumlah: s(rt, x => num(x.jumlah)),
      returDana: s(rt, x => num(x.dana)),
      kontrol: kt.length === 0 ? null : {
        aktif: s(kt, x => num(x.pesanan_aktif)),
        tercatat: s(kt, x => num(x.tercatat)),
        dilepas: s(kt, x => num(x.dilepas_marketplace)),
        belumCair: s(kt, x => num(x.belum_cair)),
        cod: s(kt, x => num(x.cod)),
        tak: s(kt, x => num(x.tak_terklasifikasi?.jumlah)),
        takOmset: s(kt, x => num(x.tak_terklasifikasi?.omset)),
      },
      takList: ok.flatMap(t => (t.kontrol?.tak_terklasifikasi?.pesanan || []).map(p => ({ ...p, nama_toko: t.nama_toko }))),
      errors: ok.filter(t => t.dilepas_error).map(t => ({ id: t.id_ecommerce, nama: t.nama_toko, pesan: String(t.dilepas_error) })),
    };
  }, [belumCair]);

  const tokoRows = useMemo(() => {
    const map = new Map<number, any>();
    const get = (id: number, nama: string, platform: string) => {
      if (!map.has(id)) map.set(id, { id, nama, platform, omset: 0, potongan: 0, hpp: 0, labaCair: 0, belumDicatat: 0, danaBelum: null, labaBelum: null, tanpaHpp: 0, tanpaHppCair: 0, labaDilepas: 0, jumlahDilepas: 0, returDana: 0, iklan: null, iklanStatus: null });
      return map.get(id);
    };
    for (const t of tokoCair) {
      const r = get(t.id_ecommerce, t.nama_toko, t.platform);
      r.omset = num(t.omset_cair) + num(t.omset_dilepas);
      const dana = num(t.omset_cair) + num(t.total_biaya) + num(t.dana_dilepas);
      r.potongan = r.omset - dana;
      r.hpp = num(t.hpp_cair) + num(t.hpp_dilepas);
      // pesanan tanpa HPP dikeluarkan dari laba (omset & dana tetap)
      r.labaCair = dana - (num(t.omset_tanpa_hpp) + num(t.biaya_tanpa_hpp) + num(t.dana_dilepas_tanpa_hpp)) - r.hpp;
      r.tanpaHppCair = num(t.jumlah_tanpa_hpp) + num(t.jumlah_dilepas_tanpa_hpp);
      r.belumDicatat = num(t.jumlah_dilepas);
    }
    for (const t of belumCair) {
      if (t.error) continue;
      const r = get(t.id_ecommerce, t.nama_toko, t.platform);
      r.danaBelum = num(t.estimasi_dana);
      r.labaBelum = num(t.laba);
      r.tanpaHpp = num(t.jumlah_tanpa_hpp);
      r.labaCod = t.estimasi_cod ? num(t.estimasi_cod.laba) : null;
      r.labaDilepas = t.dilepas_marketplace ? num(t.dilepas_marketplace.laba) : 0;
      r.jumlahDilepas = t.dilepas_marketplace ? num(t.dilepas_marketplace.jumlah) : 0;
      r.returDana = t.retur_dilepas ? num(t.retur_dilepas.dana) : 0;
    }
    for (const t of iklan) {
      const r = get(t.id_ecommerce, t.nama_toko, t.platform);
      r.iklanStatus = t.status;
      r.iklan = t.status === 'ok' ? num(t.biaya_iklan) : null;
    }
    return Array.from(map.values()).map(r => ({ ...r, isiSaldo: num(isiSaldo.get(r.id)), total: r.labaCair + num(r.labaDilepas) + num(r.returDana) + num(r.labaBelum) + num(r.labaCod) - num(r.iklan) + num(isiSaldo.get(r.id)) }));
  }, [tokoCair, belumCair, iklan, isiSaldo]);

  // Pesanan menunggu pencairan (data marketplace) + pesanan COD / belum terdaftar (perkiraan, ditandai)
  const pesananRows = useMemo(() => belumCair
    .filter(t => filterToko == null || t.id_ecommerce === filterToko)
    .flatMap(t => [
      ...t.pesanan.map(p => ({ ...p, nama_toko: t.nama_toko, perkiraan: false })),
      ...((t.estimasi_cod?.pesanan || []).map((p): IPesananBelumCair & { nama_toko: string } => ({
        id_online: p.id_online,
        status: `${p.payment_method === 'COD' ? 'COD' : 'Belum terdaftar'} - ${p.status} (${p.sumber_dana === 'marketplace' ? 'estimasi Shopee' : 'perkiraan'})`,
        tanggal_order: p.tanggal_order,
        omset: p.omset,
        estimasi_dana: num(p.estimasi_dana),
        hpp: p.hpp,
        laba: p.laba,
        estimasi_cair: null,
        estimasi_cair_text: 'Setelah dibayar pembeli',
        dikecualikan: null,
        perkiraan: true,
        sumber_dana: p.sumber_dana ?? null,
        nama_toko: t.nama_toko,
      }))),
    ])
    .sort((a, b) => b.estimasi_dana - a.estimasi_dana),
  [belumCair, filterToko]);

  useEffect(() => { setLimit(PAGE); }, [filterToko, belumCair]);

  // ---- Render bantuan ----
  const labaColor = (v: number | null) => (v == null ? '#6b7280' : v >= 0 ? '#16a34a' : '#dc2626');

  const Row = ({ label, value, color, strong }: { label: string; value: string; color?: string; strong?: boolean }) => (
    <View style={styles.sumRow}>
      <Text style={[styles.sumLabel, strong && styles.sumLabelStrong]}>{label}</Text>
      <Text style={[styles.sumValue, strong && styles.sumValueStrong, color ? { color } : null]}>{value}</Text>
    </View>
  );

  const pickShortcut = (s: typeof shortcuts[0]) => {
    const [a, b] = s.range();
    setActiveShortcut(s.id);
    setDateStart(a.toDate());
    setDateEnd(b.toDate());
  };

  // Tanda hitung di antara kartu, agar terlihat kartu mana dijumlahkan ke Total Akhir.
  const tandaHitung = (tanda: string) => (
    <View style={styles.opCircle}><Text style={styles.opText}>{tanda}</Text></View>
  );

  const kartuCair = (
    <View style={[styles.card, wide && styles.cardWide]}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>Sudah Cair ({moment(dateStart).format('DD MMM')} - {moment(dateEnd).format('DD MMM YYYY')})</Text>
        {loadingCair && <ActivityIndicator size="small" color="#f97316" />}
      </View>
      <Row label={`Omset (${cair.pesanan} pesanan)`} value={rupiah(cair.omset)} />
      <Row label="Potongan marketplace" value={rupiah(-cair.potongan)} color="#dc2626" />
      <Row label="Dana diterima" value={rupiah(cair.dana)} />
      <Row label="HPP" value={rupiah(-cair.hpp)} color="#dc2626" />
      <Row label="Biaya lain (ekspedisi, platform)" value={rupiah(-cair.biayaLain)} color="#dc2626" />
      <Row label="Laba sudah cair (sebelum iklan)" value={rupiah(cair.laba)} strong color={labaColor(cair.laba)} />
      {cair.tanpaHpp > 0 && (
        <Text style={styles.warnText}>
          {cair.tanpaHpp} pesanan tanpa HPP tidak dihitung ke laba (dana {rupiah(cair.danaTanpaHpp)}).
        </Text>
      )}
      {cair.belumDicatat > 0 && (
        <Text style={styles.warnText}>
          Termasuk {cair.belumDicatat} pesanan (dana {rupiah(cair.danaBelumDicatat)}) yang sudah dilepas marketplace tetapi belum dicatat di menu Penarikan.
        </Text>
      )}
    </View>
  );

  const kartuBelum = (
    <View style={[styles.card, wide && styles.cardWide]}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{modeBelum === 'periode' ? `Belum Cair (pesanan ${moment(dateStart).format('DD MMM')} - ${moment(dateEnd).format('DD MMM YYYY')})` : 'Belum Cair (semua yang pending)'}</Text>
        <TouchableOpacity style={styles.refreshBtn} disabled={loadingBelum} onPress={() => fetchBelumCair(true)}>
          {loadingBelum ? <ActivityIndicator size="small" color="#f97316" /> : <Ionicons name="refresh" size={16} color="#374151" />}
          <Text style={styles.refreshText}>Muat ulang</Text>
        </TouchableOpacity>
      </View>
      <Row label={`Estimasi dana akan cair (${belum.pesanan} pesanan)`} value={rupiah(belum.dana)} />
      <Row label="HPP (pesanan yang HPP-nya ada)" value={rupiah(-belum.hpp)} color="#dc2626" />
      <Row label="Estimasi laba belum cair" value={rupiah(belum.laba)} strong color={labaColor(belum.laba)} />
      {belum.tanpaHpp > 0 && (
        <Text style={styles.warnText}>
          {belum.tanpaHpp} pesanan (estimasi dana {rupiah(belum.danaTanpaHpp)}) belum punya HPP di PlexSeller, jadi tidak dihitung ke laba.
        </Text>
      )}
      {belum.dikecualikan > 0 && (
        <Text style={styles.warnText}>
          {belum.dikecualikan} pesanan (estimasi dana {rupiah(belum.danaDikecualikan)}) sudah batal/diretur atau sedang proses pengembalian, jadi tidak dihitung.
        </Text>
      )}
      {modeBelum === 'periode' && belum.tanpaTanggal > 0 && (
        <Text style={styles.warnText}>
          {belum.tanpaTanggal} pesanan pending (estimasi dana {rupiah(belum.danaTanpaTanggal)}) tanggal pesanannya tidak diketahui, jadi tidak masuk periode ini.
        </Text>
      )}
      <View style={styles.modeRow}>
        {([['periode', 'Pesanan periode ini'], ['semua', 'Semua yang pending']] as const).map(([v, label]) => (
          <TouchableOpacity key={v} style={[styles.chip, modeBelum === v && styles.chipActive]} onPress={() => setModeBelum(v)}>
            <Text style={[styles.chipText, modeBelum === v && styles.chipTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.mutedText}>
        {modeBelum === 'periode' ? 'Pesanan yang dibuat pada periode laporan dan dananya belum cair.' : 'Semua pesanan yang sedang menunggu pencairan, tidak mengikuti filter tanggal.'} Hanya Shopee & TikTok.
        {belum.diambil ? ` Diambil ${moment(belum.diambil).format('HH:mm')}.` : ''}
      </Text>
    </View>
  );

  const kartuDilepas = dilepas.ada ? (
    <View style={[styles.card, wide && styles.cardWide]}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>Sudah dilepas marketplace (belum tercatat di Penarikan)</Text>
        {loadingBelum && <ActivityIndicator size="small" color="#f97316" />}
      </View>
      <Row label={`Omset (${dilepas.jumlah} pesanan)`} value={rupiah(dilepas.omset)} />
      <Row label="Potongan marketplace" value={rupiah(-dilepas.potongan)} color="#dc2626" />
      <Row label="Dana bersih dari marketplace" value={rupiah(dilepas.dana)} />
      <Row label="HPP (pesanan yang HPP-nya ada)" value={rupiah(-dilepas.hpp)} color="#dc2626" />
      <Row label="Laba sudah dilepas" value={rupiah(dilepas.laba)} strong color={labaColor(dilepas.laba)} />
      {dilepas.returJumlah > 0 && (
        <Row label={`Retur/refund yang sudah dilepas (${dilepas.returJumlah} pesanan)`} value={rupiah(dilepas.returDana)} color={labaColor(dilepas.returDana)} />
      )}
      {dilepas.tanpaHpp > 0 && (
        <Text style={styles.warnText}>
          {dilepas.tanpaHpp} pesanan tanpa HPP tidak dihitung ke laba (dana {rupiah(dilepas.danaTanpaHpp)}).
        </Text>
      )}
      <Text style={styles.mutedText}>
        Pesanan aktif yang dananya sudah dilepas marketplace tetapi belum tercatat di menu Penarikan. Angka diambil langsung dari marketplace (dana bersih asli, bisa negatif), bukan perkiraan.
      </Text>
    </View>
  ) : null;

  const kartuCod = (
    <View style={[styles.card, wide && styles.cardWide]}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{modeBelum === 'periode' ? 'Perkiraan COD / Belum Terdaftar' : 'Perkiraan COD / Belum Terdaftar (30 hari terakhir)'}</Text>
      </View>
      <Row label={`Pesanan berjalan (${cod.pesanan}${cod.jumlahCod !== cod.pesanan ? `, ${cod.jumlahCod} COD` : ''})`} value={rupiah(cod.omset)} />
      <Row label={cod.danaMarketplace > 0 ? 'Estimasi dana (angka Shopee; sisanya perkiraan rata-rata potongan)' : 'Perkiraan dana (omset - rata-rata potongan toko)'} value={rupiah(cod.dana)} />
      <Row label="HPP (pesanan yang HPP-nya ada)" value={rupiah(-cod.hpp)} color="#dc2626" />
      <Row label="Perkiraan laba COD" value={rupiah(cod.laba)} strong color={labaColor(cod.laba)} />
      <Text style={styles.warnText}>
        {cod.danaMarketplace > 0
          ? `Pesanan COD / belum terdaftar di daftar pencairan: ${cod.danaMarketplace} pesanan memakai estimasi penghasilan dari Shopee sendiri (sudah termasuk komisi, biaya layanan/gratis ongkir, afiliasi, voucher penjual, dan pajak; sama seperti di Seller Center), ${cod.danaRata2} pesanan memakai perkiraan rata-rata potongan toko (30 hari terakhir) karena Shopee tidak memberi angkanya (mis. TikTok).`
          : 'Ini PERKIRAAN, bukan data marketplace: pesanan COD tidak masuk daftar dana akan cair, sehingga dihitung terpisah.'}
        {cod.potonganPersen != null ? ` Potongan efektif ${cod.potonganPersen.toFixed(1)}% dari omset. Angka final baru pasti setelah pembeli membayar dan dana cair; bisa bergeser bila ada pembatalan, retur, atau penyesuaian ongkir.` : ''}
      </Text>
      {cod.tanpaEstimasi > 0 && (
        <Text style={styles.warnText}>{cod.tanpaEstimasi} pesanan tidak bisa diperkirakan (toko belum punya riwayat pesanan cair atau omset tidak diketahui), tidak dihitung.</Text>
      )}
      {cod.tanpaHpp > 0 && (
        <Text style={styles.warnText}>{cod.tanpaHpp} pesanan belum punya HPP di PlexSeller, jadi tidak dihitung ke laba.</Text>
      )}
      {!cod.ada && <Text style={styles.mutedText}>Belum ada data (menunggu data marketplace atau server belum diperbarui).</Text>}
    </View>
  );

  // Isi saldo dari penghasilan sudah terpotong di dana tiap pesanan, padahal hanya pindah ke saldo iklan: ditambahkan kembali.
  const isiSaldoTotal = Array.from(isiSaldo.values()).reduce((a, b) => a + b, 0);
  const totalLaba = cair.laba + dilepas.laba + dilepas.returDana + belum.laba + cod.laba - cair.biayaIklan + isiSaldoTotal;
  const totalMemuat = loadingCair || loadingBelum || loadingIklan || loadingIsiSaldo;
  const kartuTotal = (
    <View style={[styles.card, styles.cardTotal, wide && { marginHorizontal: 6 }]}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>TOTAL AKHIR (Total Perkiraan)</Text>
        {totalMemuat && <ActivityIndicator size="small" color="#f97316" />}
      </View>
      {totalMemuat && <Text style={styles.warnText}>Masih memuat, angka belum lengkap.</Text>}
      <Row label="Laba sudah cair (sebelum iklan)" value={rupiah(cair.laba)} />
      {dilepas.ada && <Row label="+ Laba sudah dilepas marketplace" value={rupiah(dilepas.laba)} />}
      {dilepas.ada && dilepas.returJumlah > 0 && <Row label="+ Retur/refund yang sudah dilepas" value={rupiah(dilepas.returDana)} color={labaColor(dilepas.returDana)} />}
      <Row label="+ Estimasi laba belum cair" value={rupiah(belum.laba)} />
      <Row label="+ Perkiraan laba COD / belum terdaftar" value={rupiah(cod.laba)} />
      <Row label={`− Biaya iklan (Shopee Ads${cair.iklanTercatat > 0 ? ' + iklan tercatat' : ''})`} value={rupiah(-cair.biayaIklan)} color="#dc2626" />
      {(isiSaldoTotal > 0 || loadingIsiSaldo) && <Row label={`+ Isi saldo iklan yang sudah dipotong dari penghasilan (tanpa PPN)${loadingIsiSaldo ? ' (menghitung...)' : ''}`} value={rupiah(isiSaldoTotal)} color="#16a34a" />}
      {isiSaldoGagal.length > 0 && <Row label={`Isi saldo iklan gagal dihitung: ${isiSaldoGagal.join(', ')}`} value="-" color="#b45309" />}
      <View style={styles.totalBox}>
        <Text style={styles.totalLabel}>Total laba bersih</Text>
        <Text style={[styles.totalValue, { color: labaColor(totalLaba) }]} numberOfLines={1} adjustsFontSizeToFit>{rupiah(totalLaba)}</Text>
      </View>
      <Text style={styles.mutedText}>Estimasi bisa berubah bila ada pembatalan, retur, atau penyesuaian dari marketplace. Perkiraan COD memakai estimasi Shopee bila ada, selain itu rata-rata potongan; keduanya bukan angka final.</Text>
    </View>
  );

  const iklanSel = (r: any) => (r.iklan != null
    ? <Text style={[styles.td, styles.tdNum, { color: '#dc2626' }]}>{rupiah(-r.iklan)}</Text>
    : <Text style={[styles.td, styles.tdNum, styles.tdWarn]}>{r.iklanStatus ? IKLAN_LABEL[r.iklanStatus] || '-' : '-'}</Text>);

  const tabelToko = wide ? (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View>
        <View style={[styles.tr, styles.trHead]}>
          {['Toko', 'Omset Cair', 'Potongan Cair', 'HPP Cair', 'Laba Cair', 'Biaya Iklan', 'Isi Saldo dari Penghasilan', 'Belum Dicatat', 'Laba Dilepas MP', 'Retur Dilepas', 'Est. Dana Belum Cair', 'Est. Laba Belum Cair', 'Perkiraan Laba COD', 'Tanpa HPP', 'Total Laba Bersih'].map((h, i) => (
            <Text key={h} style={[styles.th, i === 0 ? styles.colToko : styles.colNum]}>{h}</Text>
          ))}
        </View>
        {tokoRows.map(r => (
          <View key={r.id} style={styles.tr}>
            <View style={styles.colToko}>
              <Text style={[styles.td, { fontWeight: '700' }]} numberOfLines={1}>{r.nama}</Text>
              <Text style={styles.tdSub}>{r.platform}</Text>
            </View>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{rupiah(r.omset)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{rupiah(r.potongan)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{rupiah(r.hpp)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(r.labaCair), fontWeight: '700' }]}>{rupiah(r.labaCair)}</Text>
            <View style={styles.colNum}>{iklanSel(r)}</View>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{r.isiSaldo > 0 ? rupiah(r.isiSaldo) : '-'}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{r.belumDicatat}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(r.labaDilepas) }]}>{r.jumlahDilepas > 0 ? `${rupiah(r.labaDilepas)} (${r.jumlahDilepas})` : '-'}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(r.returDana) }]}>{r.returDana ? rupiah(r.returDana) : '-'}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{r.danaBelum == null ? '-' : rupiah(r.danaBelum)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(r.labaBelum), fontWeight: '700' }]}>{r.labaBelum == null ? '-' : rupiah(r.labaBelum)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(r.labaCod ?? null), fontWeight: '700' }]}>{r.labaCod == null ? '-' : rupiah(r.labaCod)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{r.tanpaHpp + r.tanpaHppCair}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(r.total), fontWeight: '800' }]}>{rupiah(r.total)}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  ) : (
    <View>
      {tokoRows.map(r => (
        <View key={r.id} style={styles.tokoCard}>
          <View style={styles.cardHead}>
            <Text style={styles.tokoName} numberOfLines={1}>{r.nama}</Text>
            <Text style={styles.tdSub}>{r.platform}</Text>
          </View>
          <Row label="Laba cair" value={rupiah(r.labaCair)} color={labaColor(r.labaCair)} />
          <Row label="Biaya iklan" value={r.iklan != null ? rupiah(-r.iklan) : (r.iklanStatus ? IKLAN_LABEL[r.iklanStatus] || '-' : '-')} color={r.iklan != null ? '#dc2626' : '#b45309'} />
          {r.isiSaldo > 0 && <Row label="Isi saldo iklan dari penghasilan" value={rupiah(r.isiSaldo)} color="#16a34a" />}
          {(r.jumlahDilepas > 0 || r.returDana !== 0) && (
            <Row label={`Dilepas marketplace (${r.jumlahDilepas} pesanan)`} value={rupiah(r.labaDilepas + r.returDana)} color={labaColor(r.labaDilepas + r.returDana)} />
          )}
          <Row label="Est. laba belum cair" value={r.labaBelum == null ? '-' : rupiah(r.labaBelum)} color={labaColor(r.labaBelum)} />
          <Row label="Perkiraan laba COD" value={r.labaCod == null ? '-' : rupiah(r.labaCod)} color={labaColor(r.labaCod ?? null)} />
          <Row label="Total laba bersih" value={rupiah(r.total)} strong color={labaColor(r.total)} />
          <Text style={styles.mutedText}>
            Omset cair {rupiah(r.omset)} · potongan {rupiah(r.potongan)} · HPP {rupiah(r.hpp)}
            {r.danaBelum != null ? ` · est. dana belum cair ${rupiah(r.danaBelum)}` : ''}
            {r.belumDicatat > 0 ? ` · ${r.belumDicatat} belum dicatat Penarikan` : ''}
            {r.tanpaHpp + r.tanpaHppCair > 0 ? ` · ${r.tanpaHpp + r.tanpaHppCair} tanpa HPP` : ''}
          </Text>
        </View>
      ))}
    </View>
  );

  const catatan = (p: any) => (p.perkiraan
    ? `${p.sumber_dana === 'marketplace' ? 'Estimasi dana dari Shopee (COD / belum di daftar pencairan)' : 'Perkiraan rata-rata potongan (COD / belum terdaftar di marketplace)'}${p.hpp == null ? '; HPP belum ada, tidak dihitung ke laba' : ''}`
    : p.dikecualikan ? `Tidak dihitung: ${p.dikecualikan}` : p.hpp == null ? 'HPP belum ada, tidak dihitung ke laba' : '');
  const perkiraan = (p: any) => (p.estimasi_cair ? moment.unix(p.estimasi_cair).format('DD MMM YYYY') : (p.estimasi_cair_text || 'Setelah pesanan selesai'));
  const tampil = pesananRows.slice(0, limit);

  const tabelPesanan = wide ? (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View>
        <View style={[styles.tr, styles.trHead]}>
          {['Toko', 'No. Pesanan', 'Tanggal', 'Status Dana', 'Omset', 'Est. Dana Cair', 'HPP', 'Est. Laba', 'Catatan', 'Perkiraan Cair'].map((h, i) => (
            <Text key={h} style={[styles.th, [0, 1, 3, 8].includes(i) ? styles.colText : styles.colNum]}>{h}</Text>
          ))}
        </View>
        {tampil.map(p => (
          <View key={`${p.nama_toko}-${p.id_online}`} style={styles.tr}>
            <Text style={[styles.td, styles.colText]} numberOfLines={1}>{p.nama_toko}</Text>
            <Text style={[styles.td, styles.colText]} numberOfLines={1}>{p.id_online}</Text>
            <Text style={[styles.td, styles.colNum]}>{p.tanggal_order ? moment.unix(p.tanggal_order).format('DD MMM HH:mm') : '-'}</Text>
            <Text style={[styles.td, styles.colText]} numberOfLines={2}>{p.status}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum]}>{p.omset == null ? '-' : rupiah(p.omset)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { fontWeight: '700' }]}>{rupiah(p.estimasi_dana)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, p.hpp == null && styles.tdWarn]}>{p.hpp == null ? 'HPP belum ada' : rupiah(p.hpp)}</Text>
            <Text style={[styles.td, styles.tdNum, styles.colNum, { color: labaColor(p.laba), fontWeight: '700' }]}>{p.laba == null ? '-' : rupiah(p.laba)}</Text>
            <Text style={[styles.td, styles.colText, styles.tdWarn]} numberOfLines={2}>{catatan(p)}</Text>
            <Text style={[styles.td, styles.colNum]}>{perkiraan(p)}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  ) : (
    <View>
      {tampil.map(p => (
        <View key={`${p.nama_toko}-${p.id_online}`} style={styles.orderCard}>
          <View style={styles.cardHead}>
            <Text style={styles.orderNo}>{p.id_online}</Text>
            <Text style={[styles.orderDana]}>{rupiah(p.estimasi_dana)}</Text>
          </View>
          <Text style={styles.tdSub}>{p.nama_toko} · {p.status}</Text>
          <Text style={styles.tdSub}>
            HPP {p.hpp == null ? 'belum ada' : rupiah(p.hpp)} · Est. laba{' '}
            <Text style={{ color: labaColor(p.laba), fontWeight: '700' }}>{p.laba == null ? '-' : rupiah(p.laba)}</Text>
            {' '}· Cair {perkiraan(p)}
          </Text>
          {!!catatan(p) && <Text style={styles.warnText}>{catatan(p)}</Text>}
        </View>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#1f2937" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Laba Marketplace</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 32 }}>
        {/* Filter periode */}
        <View style={styles.card}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {shortcuts.map(s => (
              <TouchableOpacity key={s.id} style={[styles.chip, activeShortcut === s.id && styles.chipActive]} onPress={() => pickShortcut(s)}>
                <Text style={[styles.chipText, activeShortcut === s.id && styles.chipTextActive]}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <View style={styles.dateRow}>
            <TouchableOpacity onPress={() => setShowStartPicker(true)} style={styles.dateBtn}>
              <Ionicons name="calendar-outline" size={18} color="#4b5563" />
              <Text style={styles.dateText}>{moment(dateStart).format('DD MMM YYYY')}</Text>
            </TouchableOpacity>
            <Text style={styles.dateDivider}>-</Text>
            <TouchableOpacity onPress={() => setShowEndPicker(true)} style={styles.dateBtn}>
              <Ionicons name="calendar-outline" size={18} color="#4b5563" />
              <Text style={styles.dateText}>{moment(dateEnd).format('DD MMM YYYY')}</Text>
            </TouchableOpacity>
          </View>
          {showStartPicker && (
            <DateTimePicker value={dateStart} mode="date" display="default" onChange={(e: any, d?: Date) => {
              setShowStartPicker(false);
              if (e?.type !== 'dismissed' && d) { setDateStart(d); setActiveShortcut(null); }
            }} />
          )}
          {showEndPicker && (
            <DateTimePicker value={dateEnd} mode="date" display="default" onChange={(e: any, d?: Date) => {
              setShowEndPicker(false);
              if (e?.type !== 'dismissed' && d) { setDateEnd(d); setActiveShortcut(null); }
            }} />
          )}
        </View>

        {/* Ringkasan */}
        <View style={wide ? styles.rowWide : undefined}>
          {[kartuCair, kartuDilepas, kartuBelum, kartuCod].filter(Boolean).map((kartu, i) => (
            <View key={i} style={wide ? styles.kolomWide : undefined}>
              {i > 0 && tandaHitung('+')}
              {kartu}
            </View>
          ))}
        </View>
        {tandaHitung('=')}
        {kartuTotal}

        {iklanInfo.peringatan.length > 0 && (
          <View style={styles.alert}>
            <Ionicons name="warning" size={16} color="#b45309" />
            <Text style={styles.alertText}>
              Biaya iklan belum termasuk untuk: {iklanInfo.peringatan.map(t => `${t.nama_toko} (${t.pesan || t.status})`).join('; ')}. Laba bersih toko tersebut bisa lebih kecil dari yang tampil.
            </Text>
          </View>
        )}
        {belum.gagal.map(t => (
          <View key={t.id_ecommerce} style={styles.alert}>
            <Ionicons name="warning" size={16} color="#b45309" />
            <Text style={styles.alertText}>{t.nama_toko}: estimasi belum cair gagal diambil ({t.error}).</Text>
          </View>
        ))}

        {dilepas.errors.map(e => (
          <View key={`dl-${e.id}`} style={styles.alert}>
            <Ionicons name="warning" size={16} color="#b45309" />
            <Text style={styles.alertText}>{e.nama}: pesanan yang sudah dilepas marketplace tidak lengkap diambil ({e.pesan}). Laba toko ini bisa kurang dari sebenarnya.</Text>
          </View>
        ))}
        {dilepas.kontrol && (
          <View style={[styles.alert, dilepas.kontrol.tak > 0 ? styles.alertDanger : styles.alertInfo, { flexDirection: 'column' }]}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Ionicons name={dilepas.kontrol.tak > 0 ? 'alert-circle' : 'checkmark-circle'} size={16} color={dilepas.kontrol.tak > 0 ? '#b91c1c' : '#1d4ed8'} />
              <Text style={[styles.alertText, { color: dilepas.kontrol.tak > 0 ? '#991b1b' : '#1e40af' }]}>
                Kontrol: {dilepas.kontrol.aktif} pesanan aktif = {dilepas.kontrol.tercatat} tercatat + {dilepas.kontrol.dilepas} dilepas + {dilepas.kontrol.belumCair} belum cair + {dilepas.kontrol.cod} COD + {dilepas.kontrol.tak} tak terklasifikasi
              </Text>
            </View>
            {dilepas.kontrol.tak > 0 && (
              <>
                <Text style={[styles.alertText, { color: '#991b1b', marginTop: 4 }]}>
                  {dilepas.kontrol.tak} pesanan (omset {rupiah(dilepas.kontrol.takOmset)}) belum bisa digolongkan dan TIDAK masuk laba. Periksa pesanan ini.
                </Text>
                <TouchableOpacity onPress={() => setShowTak(v => !v)} style={{ marginTop: 4 }}>
                  <Text style={styles.linkText}>{showTak ? 'Sembunyikan daftar' : 'Lihat daftar'}</Text>
                </TouchableOpacity>
                {showTak && dilepas.takList.slice(0, 100).map(p => (
                  <Text key={`${p.nama_toko}-${p.id_online}`} style={styles.takRow}>
                    {p.id_online} · {p.nama_toko} · {p.status} · {p.omset == null ? '-' : rupiah(p.omset)}
                  </Text>
                ))}
                {showTak && dilepas.takList.length > 100 && <Text style={styles.takRow}>... dan {dilepas.takList.length - 100} lainnya</Text>}
              </>
            )}
          </View>
        )}

        {/* Per toko */}
        <View style={styles.card}>
          <Text style={[styles.cardTitle, { marginBottom: 8 }]}>Rincian Per Toko</Text>
          {tokoRows.length === 0 && !loadingCair && <Text style={styles.mutedText}>Belum ada data.</Text>}
          {tabelToko}
          <Text style={styles.mutedText}>Biaya ekspedisi dan platform hanya tercatat per platform, jadi tidak ikut di laba per toko (sudah termasuk di ringkasan atas).</Text>
        </View>

        {/* Pesanan belum cair */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>Pesanan Belum Cair</Text>
            <Text style={styles.mutedText}>{pesananRows.length} pesanan</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
            <TouchableOpacity style={[styles.chip, filterToko == null && styles.chipActive]} onPress={() => setFilterToko(null)}>
              <Text style={[styles.chipText, filterToko == null && styles.chipTextActive]}>Semua toko</Text>
            </TouchableOpacity>
            {belumCair.map(t => (
              <TouchableOpacity key={t.id_ecommerce} style={[styles.chip, filterToko === t.id_ecommerce && styles.chipActive]} onPress={() => setFilterToko(t.id_ecommerce)}>
                <Text style={[styles.chipText, filterToko === t.id_ecommerce && styles.chipTextActive]}>{t.nama_toko}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          {loadingBelum && pesananRows.length === 0 && <ActivityIndicator style={{ marginVertical: 16 }} color="#f97316" />}
          {!loadingBelum && pesananRows.length === 0 && <Text style={styles.mutedText}>Tidak ada pesanan yang menunggu pencairan.</Text>}
          {tabelPesanan}
          {pesananRows.length > limit && (
            <TouchableOpacity style={styles.moreBtn} onPress={() => setLimit(l => l + PAGE)}>
              <Text style={styles.moreText}>Tampilkan {Math.min(PAGE, pesananRows.length - limit)} lagi</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  kolomWide: { flex: 1, minWidth: 340, flexDirection: 'row' },
  cardTotal: { borderWidth: 2, borderColor: '#f97316' },
  totalBox: { alignItems: 'center', backgroundColor: '#fff7ed', borderRadius: 10, paddingVertical: 12, paddingHorizontal: 8, marginTop: 8 },
  totalLabel: { fontSize: 14, fontWeight: '700', color: '#111827' },
  totalValue: { fontSize: 28, fontWeight: '800' },
  opCircle: { alignSelf: 'center', width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: '#f97316', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  opText: { color: '#f97316', fontSize: 20, fontWeight: '800', lineHeight: 22 },
  container: { flex: 1, backgroundColor: '#f4f6f9' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e7eb' },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  content: { flex: 1, padding: 12 },
  card: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', padding: 14, marginBottom: 12 },
  cardWide: { flex: 1, minWidth: 300, marginHorizontal: 6 },
  rowWide: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', marginHorizontal: -6 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#111827', flexShrink: 1 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 4, gap: 12 },
  sumLabel: { fontSize: 13, color: '#6b7280', flexShrink: 1 },
  sumLabelStrong: { fontSize: 14, fontWeight: '700', color: '#111827' },
  sumValue: { fontSize: 13.5, fontWeight: '600', color: '#111827' },
  sumValueStrong: { fontSize: 17, fontWeight: '800' },
  warnText: { fontSize: 12, color: '#b45309', marginTop: 6 },
  mutedText: { fontSize: 11.5, color: '#6b7280', marginTop: 6 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  refreshText: { fontSize: 12, fontWeight: '600', color: '#374151' },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#d1d5db', backgroundColor: '#fff' },
  chipActive: { backgroundColor: '#fff4ec', borderColor: '#f97316' },
  chipText: { fontSize: 12.5, color: '#374151', fontWeight: '600' },
  chipTextActive: { color: '#ea580c' },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 8 },
  dateBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  dateText: { fontSize: 13.5, color: '#111827' },
  dateDivider: { fontSize: 16, color: '#6b7280' },
  alert: { flexDirection: 'row', gap: 6, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 8, padding: 10, marginBottom: 12 },
  alertDanger: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
  alertInfo: { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' },
  linkText: { fontSize: 12.5, fontWeight: '700', color: '#b91c1c', textDecorationLine: 'underline' },
  takRow: { fontSize: 11.5, color: '#7f1d1d', marginTop: 3 },
  alertText: { flex: 1, fontSize: 12.5, color: '#92400e' },
  tr: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#f0f1f3', paddingVertical: 8 },
  trHead: { backgroundColor: '#f9fafb', borderBottomColor: '#e5e7eb' },
  th: { fontSize: 11, fontWeight: '700', color: '#374151', textTransform: 'uppercase', paddingHorizontal: 6 },
  td: { fontSize: 12.5, color: '#111827', paddingHorizontal: 6 },
  tdNum: { textAlign: 'right' },
  tdSub: { fontSize: 11.5, color: '#6b7280', paddingHorizontal: 6, marginTop: 2 },
  tdWarn: { color: '#b45309', fontStyle: 'italic', fontSize: 11.5 },
  colToko: { width: 170 },
  colNum: { width: 130 },
  colText: { width: 170 },
  tokoCard: { borderTopWidth: 1, borderTopColor: '#f0f1f3', paddingVertical: 10 },
  tokoName: { fontSize: 14, fontWeight: '700', color: '#111827', flexShrink: 1 },
  orderCard: { borderTopWidth: 1, borderTopColor: '#f0f1f3', paddingVertical: 8 },
  orderNo: { fontSize: 13, fontWeight: '700', color: '#111827' },
  orderDana: { fontSize: 13.5, fontWeight: '700', color: '#111827' },
  modeRow: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  moreBtn: { alignSelf: 'center', marginTop: 10, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#d1d5db' },
  moreText: { fontSize: 13, fontWeight: '600', color: '#374151' },
});
