import React, { useState, useEffect } from 'react';
import { useScreenInsets } from '../hooks/useScreenInsets';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Switch,
  TextInput,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
// import * as Application from 'expo-application';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ApiService from '../services/api';
import { SCAN_DETAIL_SETTING_KEY } from '../hooks/useScanDetailSetting';
import AppDateTimePicker from '../components/AppDateTimePicker';
import SyncReportsModal from '../components/settings/SyncReportsModal';
import SecurityTab from '../components/settings/SecurityTab';
import NotificationSettingsCard from '../components/settings/NotificationSettingsCard';
// import { useAppUpdate } from '../hooks/useAppUpdate';
// import UpdateModal from '../components/UpdateModal';

interface Props {
  navigation: any;
}

type TabType = 'GENERAL' | 'ONLINE' | 'MARKETPLACE' | 'SECURITY';

type StockSource = 'masterbarang' | 'warehouse' | 'specific_warehouses' | 'both';

// Jeda minimum antar sync manual (sama dengan Setting web: 1 jam), disimpan lokal per perangkat.
// Nama kolom tabel penjualan -> label yang dimengerti pengguna (sama dengan web; kolom tak dikenal tampil apa adanya)
const LABEL_KOLOM_PENJUALAN: Record<string, string> = {
  id: 'ID', tanggal: 'Tanggal', id_customer: 'Customer', id_karyawan: 'Karyawan / Sales', keterangan: 'Keterangan',
  biaya_service: 'Biaya Servis', total: 'Total', bayar: 'Dibayar', bayarkontan: 'Bayar Tunai', kodeBAbayar: 'Akun Pembayaran',
  piutangkontan: 'Piutang', kodeBApiutang: 'Akun Piutang', kodeBApenjualan: 'Akun Penjualan', kodeBAservice: 'Akun Servis',
  service: 'Servis', online_platform: 'Platform Online', online_id: 'No. Pesanan Online', from_import: 'Dari Import',
  tanggal_insert: 'Tanggal Input', invoice_tokped: 'Invoice Tokopedia', id_ecommerce: 'Toko Online', faktur_pajak: 'Faktur Pajak',
  no_invoice: 'No. Invoice', no_penjualan: 'No. Penjualan', tgl_jatuh_tempo: 'Jatuh Tempo', ppn: 'PPN', useppn: 'Pakai PPN',
  id_booking: 'Booking', id_penawaran: 'Penawaran', booking_sn: 'No. Booking', diskon: 'Diskon (Rp)', diskon_persen: 'Diskon (%)',
  kodeBA_diskon: 'Akun Diskon', dealpos_invoice_id: 'ID Invoice DealPOS', dealpos_invoice_number: 'No. Invoice DealPOS',
  no_po: 'No. PO', no_sj: 'No. Surat Jalan',
};
const SYNC_COOLDOWN_MS = 60 * 60 * 1000;
const LAST_SYNC_STOCK_KEY = 'last_syncstock';
const LAST_SYNC_PRICE_KEY = 'last_syncprice';

const DEFAULT_UNBOXING_TEXT = 'WAJIB VIDEO UNBOXING UNTUK KOMPLAIN';
const DEFAULT_AUTO_CHAT_INSTANT =
  'terima kasih kk pesanan instant kk akan diproses secepatnya, mohon ditunggu jangan di cancel';
const DEFAULT_AUTO_CHAT_COMPLETED =
  'Halo Kak {buyer_username}, terima kasih sudah berbelanja di toko kami! Pesanan Kakak ({order_sn}) sudah selesai. Semoga produknya bermanfaat ya kak. Jangan lupa berikan ulasan bintang 5 ⭐⭐⭐⭐⭐. Terima kasih banyak! 🙏';

const pad2 = (n: number) => String(n).padStart(2, '0');
const formatDateTime = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
const isTrue = (v?: string) => v === 'true' || v === '1';

const Settingscreen = ({ navigation }: Props): JSX.Element => {
  const insets = useScreenInsets();
  const [activeTab, setActiveTab] = useState<TabType>('GENERAL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Use app update hook
  // const {
  //   showUpdateModal,
  //   versionInfo,
  //   isUpdating,
  //   isChecking,
  //   handleUpdate,
  //   handleSkip,
  //   handleLater,
  //   checkNow,
  // } = useAppUpdate();

  // General Settings
  const [pkp, setPkp] = useState(false);
  const [columnPj, setColumnPj] = useState<{ [key: string]: boolean }>({});
  const [showPkpWarning, setShowPkpWarning] = useState(false);
  const [safetyDays, setSafetyDays] = useState('15');
  const [posHideVariants, setPosHideVariants] = useState(false);
  // Hanya true bila /get/settings berhasil dimuat; mencegah Simpan menimpa pengaturan dengan nilai default.
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // Printer Settings
  const [namaToko, setNamaToko] = useState('');
  const [motoToko, setMotoToko] = useState('');
  const [alamatToko, setAlamatToko] = useState('');
  const [noTelpToko, setNoTelpToko] = useState('');
  const [footerToko, setFooterToko] = useState('');
  const [noRek, setNoRek] = useState('');
  const [pemilikRek, setPemilikRek] = useState('');
  const [namaBank, setNamaBank] = useState('');
  const [namaPemilik, setNamaPemilik] = useState('');
  const [printerWidth, setPrinterWidth] = useState('');
  const [printerHeight, setPrinterHeight] = useState('');
  // null = belum pernah disimpan (default web bergantung pada akun), jangan ditulis kecuali user mengubahnya.
  const [suratJalan4Copy, setSuratJalan4Copy] = useState<boolean | null>(null);

  // Online Settings
  const [syncPriceEnabled, setSyncPriceEnabled] = useState(false);
  const [syncStockEnabled, setSyncStockEnabled] = useState(false);
  const [penerbitanPenjualan, setPenerbitanPenjualan] = useState<'PESANAN_BARU' | 'DIKIRIM' | 'BELUM DIBAYAR' | null>(null);
  const [pengirimanGagal, setPengirimanGagal] = useState<'OTOMATIS' | 'MANUAL'>('OTOMATIS');
  const [pembatalan, setPembatalan] = useState<{ [platform: string]: 'OTOMATIS' | 'MANUAL' }>({
    SHOPEE: 'OTOMATIS',
    LAZADA: 'OTOMATIS',
    TOKOPEDIA: 'OTOMATIS',
    TIKTOK: 'OTOMATIS',
  });
  const [autoAcceptEnabled, setAutoAcceptEnabled] = useState(false);
  const [autoAcceptPlatforms, setAutoAcceptPlatforms] = useState<{ [platform: string]: boolean }>({
    SHOPEE: false,
    LAZADA: false,
    TOKOPEDIA: false,
    TIKTOK: false,
    BLIBLI: false,
  });
  const [descriptionTemplate, setDescriptionTemplate] = useState('');
  const [censoredSkus, setCensoredSkus] = useState<string[]>([]);
  const [inputSku, setInputSku] = useState('');
  const [shippingLabelSort, setShippingLabelSort] = useState<'NO_SORT' | 'SKU' | 'SKU_QTY_GROUP'>('NO_SORT');
  const [tampilDetailScan, setTampilDetailScan] = useState(false);
  const [shippingLabelMix, setShippingLabelMix] = useState<'SEPARATED' | 'MIXED'>('SEPARATED');
  const [shopeeLast4Digits, setShopeeLast4Digits] = useState(false);
  const [limitPrintResiOnce, setLimitPrintResiOnce] = useState(false);
  const [wajibPenjualanCetakResi, setWajibPenjualanCetakResi] = useState(false);
  const [resiFullProductName, setResiFullProductName] = useState(false);
  const [resiAddressMode, setResiAddressMode] = useState<'text' | 'image'>('image');
  const [resiUnboxingText, setResiUnboxingText] = useState(DEFAULT_UNBOXING_TEXT);
  const [syncSaldoHistShopee, setSyncSaldoHistShopee] = useState<Date | null>(null);
  const [saldoPickerMode, setSaldoPickerMode] = useState<'date' | 'time' | null>(null);
  const [stockSource, setStockSource] = useState<StockSource>('masterbarang');
  const [stockPriority, setStockPriority] = useState<'masterbarang' | 'warehouse'>('masterbarang');
  const [stockWarehouseIds, setStockWarehouseIds] = useState<number[]>([]);
  const [warehouses, setWarehouses] = useState<{ id: number; name: string; type?: string }[]>([]);
  const [pricingProfitPct, setPricingProfitPct] = useState('');
  const [pricingMinProfit, setPricingMinProfit] = useState('');
  const [pricingMaxProfit, setPricingMaxProfit] = useState('');
  const [pricingRoas, setPricingRoas] = useState('');
  const [syncingAction, setSyncingAction] = useState<string | null>(null);
  const [showSyncReports, setShowSyncReports] = useState(false);

  // Marketplace Settings
  const [autoChatInstantEnabled, setAutoChatInstantEnabled] = useState(true);
  const [autoChatInstantTemplate, setAutoChatInstantTemplate] = useState(DEFAULT_AUTO_CHAT_INSTANT);
  const [autoChatCompletedEnabled, setAutoChatCompletedEnabled] = useState(false);
  const [autoChatCompletedTemplate, setAutoChatCompletedTemplate] = useState(DEFAULT_AUTO_CHAT_COMPLETED);
  const [autoProcessBookings, setAutoProcessBookings] = useState(false);
  const [applyingPricing, setApplyingPricing] = useState(false);
  const [marketplacePricingEnabled, setMarketplacePricingEnabled] = useState(false);
  const [basePriceSource, setBasePriceSource] = useState<'hpp' | 'hargajual2'>('hargajual2');
  const [marketplaceFeeStrategies, setMarketplaceFeeStrategies] = useState<{
    marketplace: string;
    percentage_fee: number;
    fixed_fee: number;
  }[]>([
    { marketplace: 'SHOPEE', percentage_fee: 0, fixed_fee: 0 },
    { marketplace: 'TOKOPEDIA', percentage_fee: 0, fixed_fee: 0 },
    { marketplace: 'LAZADA', percentage_fee: 0, fixed_fee: 0 },
    { marketplace: 'TIKTOK', percentage_fee: 0, fixed_fee: 0 },
  ]);
  const [tiktokCategories, setTiktokCategories] = useState<{ id: string; name: string }[]>([]);
  const [selectedTiktokCategories, setSelectedTiktokCategories] = useState<string[]>([]);

  // Expanded sections
  const [expandedSections, setExpandedSections] = useState<{ [key: string]: boolean }>({});

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const result = await ApiService.get('/get/settings');

      if (result.status && Array.isArray(result.data)) {
        const settings = result.data;

        // Load PKP
        const pkpSetting = settings.find((s: any) => s.setting === 'pkp');
        if (pkpSetting) setPkp(pkpSetting.value === '1');

        // Load Printer Settings
        setNamaToko(settings.find((s: any) => s.setting === 'printer:nama_toko')?.value || '');
        setMotoToko(settings.find((s: any) => s.setting === 'printer:moto_toko')?.value || '');
        setAlamatToko(settings.find((s: any) => s.setting === 'printer:alamat_toko')?.value || '');
        setNoTelpToko(settings.find((s: any) => s.setting === 'printer:no_telp_toko')?.value || '');
        setFooterToko(settings.find((s: any) => s.setting === 'printer:footer_toko')?.value || '');
        setNoRek(settings.find((s: any) => s.setting === 'printer:no_rek')?.value || '');
        setPemilikRek(settings.find((s: any) => s.setting === 'printer:pemilik_rek')?.value || '');
        setNamaBank(settings.find((s: any) => s.setting === 'printer:nama_bank')?.value || '');
        setNamaPemilik(settings.find((s: any) => s.setting === 'printer:pemilik_toko')?.value || '');

        // Load Online Settings
        setSyncPriceEnabled(settings.find((s: any) => s.setting === 'sync_price')?.value === 'true');
        setSyncStockEnabled(settings.find((s: any) => s.setting === 'sync_stock')?.value === 'true');
        setPenerbitanPenjualan(settings.find((s: any) => s.setting === 'penerbitan_penjualan')?.value || null);
        setPengirimanGagal(settings.find((s: any) => s.setting === 'pengirimangagal_mode')?.value || 'OTOMATIS');
        setShippingLabelSort(settings.find((s: any) => s.setting === 'shipping_label_sort_method')?.value || 'NO_SORT');
        const tampilDetailScanValue = settings.find((s: any) => s.setting === SCAN_DETAIL_SETTING_KEY)?.value;
        setTampilDetailScan(tampilDetailScanValue === '1' || tampilDetailScanValue === 'true');

        const val = (key: string): string | undefined => settings.find((s: any) => s.setting === key)?.value;

        // General (tambahan paritas web)
        setSafetyDays(val('safety_days') || '15');
        setPosHideVariants(val('pos_hide_variants') === '1');
        setPrinterWidth(val('printer:width') || '');
        setPrinterHeight(val('printer:height') || '');
        const sj4 = val('printer:surat_jalan_4_copy');
        setSuratJalan4Copy(sj4 === undefined || sj4 === null ? null : isTrue(sj4));

        // Resi & pencetakan
        const mix = val('shipping_label_marketplace_mix');
        setShippingLabelMix(mix === 'MIXED' ? 'MIXED' : 'SEPARATED');
        setShopeeLast4Digits(isTrue(val('shopee_last_4_digits_resi_A6')));
        setLimitPrintResiOnce(isTrue(val('limit_print_resi_once')));
        setWajibPenjualanCetakResi(isTrue(val('wajib_penjualan_sebelum_cetak_resi')));
        setResiFullProductName(val('resi_full_product_name') === 'true');
        setResiAddressMode(val('resi_address_display_mode') === 'text' ? 'text' : 'image');
        setResiUnboxingText(val('resi_unboxing_text') || DEFAULT_UNBOXING_TEXT);

        // Sumber stok marketplace
        const src = val('marketplace_stock_source');
        if (src) setStockSource(src as StockSource);
        const prio = val('marketplace_stock_priority');
        if (prio) setStockPriority(prio as 'masterbarang' | 'warehouse');
        const whIds = val('marketplace_stock_warehouses');
        if (whIds) {
          try {
            const parsed = JSON.parse(whIds);
            if (Array.isArray(parsed)) setStockWarehouseIds(parsed.map(Number));
          } catch (e) {
            setStockWarehouseIds([]);
          }
        }

        // Auto pricing (berbasis HPP)
        setPricingProfitPct(val('pricing_profit_percentage') || '');
        setPricingMinProfit(val('pricing_min_profit') || '');
        setPricingMaxProfit(val('pricing_max_profit') || '');
        setPricingRoas(val('pricing_roas') || '');

        // Sync saldo history Shopee
        const saldoShopee = val('sync_saldohistory_shopee');
        if (saldoShopee) {
          const parsedDate = new Date(saldoShopee.replace(' ', 'T'));
          setSyncSaldoHistShopee(isNaN(parsedDate.getTime()) ? null : parsedDate);
        } else {
          setSyncSaldoHistShopee(null);
        }

        // Marketplace: auto chat & booking
        const chatInstantEnabled = val('auto_chat_instant_enabled');
        if (chatInstantEnabled !== undefined) setAutoChatInstantEnabled(chatInstantEnabled !== '0');
        const chatInstantTemplate = val('auto_chat_instant_template');
        if (chatInstantTemplate !== undefined && chatInstantTemplate !== null) setAutoChatInstantTemplate(chatInstantTemplate);
        setAutoChatCompletedEnabled(val('auto_chat_completed_enabled') === '1');
        const chatCompletedTemplate = val('auto_chat_completed_template');
        if (chatCompletedTemplate && chatCompletedTemplate.trim() !== '') setAutoChatCompletedTemplate(chatCompletedTemplate);
        setAutoProcessBookings(val('auto_process_bookings') === '1');

        setSettingsLoaded(true);

        // Load Auto Accept
        setAutoAcceptEnabled(settings.find((s: any) => s.setting === 'auto_accept_enabled')?.value === 'true');
        const autoAcceptSettings = settings.filter((s: any) => s.setting.startsWith('auto_accept:'));
        const newAutoAccept = { ...autoAcceptPlatforms };
        autoAcceptSettings.forEach((s: any) => {
          const platform = s.setting.split(':')[1].toUpperCase();
          newAutoAccept[platform] = s.value === 'true';
        });
        setAutoAcceptPlatforms(newAutoAccept);

        // Load Pembatalan
        const pembatalanSettings = settings.filter((s: any) => s.setting.startsWith('pembatalan:'));
        const newPembatalan = { ...pembatalan };
        pembatalanSettings.forEach((s: any) => {
          const platform = s.setting.split(':')[1].toUpperCase();
          newPembatalan[platform] = s.value as 'OTOMATIS' | 'MANUAL';
        });
        setPembatalan(newPembatalan);

        // Load Description Template
        setDescriptionTemplate(settings.find((s: any) => s.setting === 'description_template')?.value || '');

        // Load Censored SKUs
        const censoredSkusSetting = settings.find((s: any) => s.setting === 'shipping_censor_skus');
        if (censoredSkusSetting?.value) {
          try {
            const parsed = JSON.parse(censoredSkusSetting.value);
            if (Array.isArray(parsed)) {
              setCensoredSkus(parsed);
            }
          } catch (e) {
            console.error('Error parsing censored SKUs:', e);
          }
        }

        // Load Marketplace Pricing
        setMarketplacePricingEnabled(settings.find((s: any) => s.setting === 'marketplace_pricing_enabled')?.value === 'true');
        setBasePriceSource(settings.find((s: any) => s.setting === 'marketplace_pricing_base_price')?.value || 'hargajual2');
        
        const feeStrategies = settings.find((s: any) => s.setting === 'marketplace_fee_strategies');
        if (feeStrategies?.value) {
          try {
            const parsed = JSON.parse(feeStrategies.value);
            if (Array.isArray(parsed)) {
              setMarketplaceFeeStrategies(parsed);
            }
          } catch (e) {
            console.error('Error parsing fee strategies:', e);
          }
        }

        // Load TikTok Categories
        const tiktokCategoriesSetting = settings.find((s: any) => s.setting === 'tiktok_default_categories');
        if (tiktokCategoriesSetting?.value) {
          try {
            const parsed = JSON.parse(tiktokCategoriesSetting.value);
            if (Array.isArray(parsed)) {
              setSelectedTiktokCategories(parsed);
            }
          } catch (e) {
            console.error('Error parsing TikTok categories:', e);
          }
        }

        // Load Kolom Penjualan
        const pjResult = await ApiService.get('/get/penjualan/columns');
        if (pjResult.status && Array.isArray(pjResult.data)) {
          const columns: { [key: string]: boolean } = {};
          pjResult.data.forEach((col: string) => {
            const setting = settings.find((s: any) => s.setting === `column:penjualan:${col}`);
            columns[col] = setting?.value === '1';
          });
          // Add special columns
          columns['no_po'] = settings.find((s: any) => s.setting === 'column:penjualan:no_po')?.value === '1';
          columns['no_sj'] = settings.find((s: any) => s.setting === 'column:penjualan:no_sj')?.value === '1';
          setColumnPj(columns);
        }
      }

      // Load TikTok categories list
      try {
        const tiktokResult = await ApiService.get('/get/tiktok/categories');
        if (tiktokResult.status && Array.isArray(tiktokResult.data)) {
          setTiktokCategories(tiktokResult.data);
        }
      } catch (e) {
        console.error('Error loading TikTok categories:', e);
      }

      // Load daftar gudang (untuk Sumber Stok Marketplace)
      try {
        const whResult = await ApiService.get('/get/warehouse');
        if (whResult?.status && Array.isArray(whResult.data)) {
          setWarehouses(
            whResult.data.map((w: any) => ({ id: Number(w.id), name: w.nama || w.name, type: w.type }))
          );
        }
      } catch (e) {
        console.error('Error loading warehouses:', e);
      }

    } catch (error) {
      console.error('Error loading settings:', error);
      Alert.alert('Error', 'Pengaturan gagal dimuat');
    } finally {
      setLoading(false);
    }
  };

  /** Kumpulan pengaturan penetapan harga marketplace (dipakai Simpan umum dan "Simpan & Terapkan"). */
  const buildPricingStrategySettings = () => ({
    marketplace_pricing_enabled: marketplacePricingEnabled ? 'true' : 'false',
    marketplace_pricing_base_price: basePriceSource,
    marketplace_fee_strategies: JSON.stringify(marketplaceFeeStrategies),
  });

  const saveSettings = async () => {
    if (!settingsLoaded) {
      Alert.alert('Error', 'Pengaturan belum berhasil dimuat. Tutup layar ini lalu buka lagi sebelum menyimpan.');
      return;
    }
    try {
      setSaving(true);

      const settingsData: any = {};

      // General Settings
      settingsData.pkp = pkp;
      Object.entries(columnPj).forEach(([key, value]) => {
        settingsData[`column:penjualan:${key}`] = value;
      });

      // Printer Settings
      settingsData['printer:nama_toko'] = namaToko;
      settingsData['printer:moto_toko'] = motoToko;
      settingsData['printer:alamat_toko'] = alamatToko;
      settingsData['printer:no_telp_toko'] = noTelpToko;
      settingsData['printer:footer_toko'] = footerToko;
      settingsData['printer:no_rek'] = noRek;
      settingsData['printer:pemilik_rek'] = pemilikRek;
      settingsData['printer:nama_bank'] = namaBank;
      settingsData['printer:pemilik_bank'] = pemilikRek;
      settingsData['printer:pemilik_toko'] = namaPemilik;

      // Online Settings
      settingsData.sync_price = syncPriceEnabled ? 'true' : 'false';
      settingsData.sync_stock = syncStockEnabled ? 'true' : 'false';
      settingsData.penerbitan_penjualan = penerbitanPenjualan;
      settingsData.pengirimangagal_mode = pengirimanGagal;
      settingsData.shipping_label_sort_method = shippingLabelSort;
      settingsData[SCAN_DETAIL_SETTING_KEY] = tampilDetailScan ? '1' : '0';
      settingsData.auto_accept_enabled = autoAcceptEnabled ? 'true' : 'false';
      settingsData.description_template = descriptionTemplate;
      settingsData.shipping_censor_skus = JSON.stringify(censoredSkus);

      Object.entries(pembatalan).forEach(([platform, mode]) => {
        settingsData[`pembatalan:${platform}`] = mode;
      });

      Object.entries(autoAcceptPlatforms).forEach(([platform, enabled]) => {
        settingsData[`auto_accept:${platform}`] = enabled ? 'true' : 'false';
      });

      // Marketplace Settings
      Object.assign(settingsData, buildPricingStrategySettings());
      settingsData.tiktok_default_categories = JSON.stringify(selectedTiktokCategories);

      // General (tambahan paritas web)
      settingsData.safety_days = safetyDays;
      settingsData.pos_hide_variants = posHideVariants ? '1' : '0';
      settingsData['printer:width'] = printerWidth;
      settingsData['printer:height'] = printerHeight;
      if (suratJalan4Copy !== null) settingsData['printer:surat_jalan_4_copy'] = suratJalan4Copy ? '1' : '0';

      // Resi & pencetakan
      settingsData.shipping_label_marketplace_mix = shippingLabelMix;
      settingsData.shopee_last_4_digits_resi_A6 = shopeeLast4Digits ? 'true' : 'false';
      settingsData.limit_print_resi_once = limitPrintResiOnce ? 'true' : 'false';
      settingsData.wajib_penjualan_sebelum_cetak_resi = wajibPenjualanCetakResi ? 'true' : 'false';
      settingsData.resi_full_product_name = resiFullProductName ? 'true' : 'false';
      settingsData.resi_address_display_mode = resiAddressMode;
      settingsData.resi_unboxing_text = resiUnboxingText;

      // Sumber stok marketplace
      settingsData.marketplace_stock_source = stockSource;
      settingsData.marketplace_stock_priority = stockPriority;
      if (stockSource === 'specific_warehouses' || stockSource === 'both') {
        settingsData.marketplace_stock_warehouses = JSON.stringify(stockWarehouseIds);
      }

      // Auto pricing (berbasis HPP)
      settingsData.pricing_profit_percentage = pricingProfitPct;
      settingsData.pricing_min_profit = pricingMinProfit;
      settingsData.pricing_max_profit = pricingMaxProfit;
      settingsData.pricing_roas = pricingRoas;

      // Sync saldo history Shopee (undefined = tidak diubah, sama seperti web)
      if (syncSaldoHistShopee) settingsData.sync_saldohistory_shopee = formatDateTime(syncSaldoHistShopee);

      // Auto chat & booking
      settingsData.auto_chat_instant_enabled = autoChatInstantEnabled ? '1' : '0';
      settingsData.auto_chat_instant_template = autoChatInstantTemplate;
      settingsData.auto_chat_completed_enabled = autoChatCompletedEnabled ? '1' : '0';
      settingsData.auto_chat_completed_template = autoChatCompletedTemplate;
      settingsData.auto_process_bookings = autoProcessBookings ? '1' : '0';

      const result = await ApiService.post('/settings', settingsData);

      if (result?.status) {
        Alert.alert('Sukses', 'Pengaturan berhasil disimpan!');
      } else {
        Alert.alert('Error', result?.reason || 'Gagal menyimpan pengaturan');
      }
    } catch (error) {
      console.error('Error saving settings:', error);
      Alert.alert('Error', 'Gagal menyimpan pengaturan');
    } finally {
      setSaving(false);
    }
  };

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const addCensoredSku = () => {
    const sku = inputSku.trim().toUpperCase();
    if (sku && !censoredSkus.includes(sku)) {
      setCensoredSkus([...censoredSkus, sku]);
      setInputSku('');
    }
  };

  const removeCensoredSku = (sku: string) => {
    setCensoredSkus(censoredSkus.filter((s) => s !== sku));
  };

  const toggleTiktokCategory = (categoryId: string) => {
    if (selectedTiktokCategories.includes(categoryId)) {
      setSelectedTiktokCategories(selectedTiktokCategories.filter((id) => id !== categoryId));
    } else {
      setSelectedTiktokCategories([...selectedTiktokCategories, categoryId]);
    }
  };

  const toggleStockWarehouse = (id: number) => {
    setStockWarehouseIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };

  /**
   * Sync manual ke marketplace (paritas "Manual Sync Actions" di web). Jeda 1 jam antar sync
   * dicatat lokal per perangkat, sama seperti web yang memakai localStorage.
   */
  const runManualSync = (
    action: string,
    title: string,
    cooldownKey: string,
    request: () => Promise<any>,
    successMessage: string
  ) => {
    Alert.alert(title, 'Proses berjalan di latar belakang dan menyinkronkan ke semua marketplace. Lanjutkan?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Sinkron',
        onPress: async () => {
          if (syncingAction) return;
          try {
            const last = Number(await AsyncStorage.getItem(cooldownKey)) || 0;
            const remaining = last + SYNC_COOLDOWN_MS - Date.now();
            if (remaining > 0) {
              const mins = Math.floor(remaining / 60000);
              const secs = Math.floor((remaining % 60000) / 1000);
              Alert.alert('Mohon Tunggu', `Sinkron berikutnya bisa dijalankan ${mins}:${pad2(secs)} lagi.`);
              return;
            }
            setSyncingAction(action);
            const result = await request();
            if (result?.status) {
              await AsyncStorage.setItem(cooldownKey, String(Date.now()));
              Alert.alert('Sukses', result.message || successMessage);
            } else {
              Alert.alert('Error', result?.reason || result?.message || `Gagal memulai ${title.toLowerCase()}`);
            }
          } catch (error) {
            Alert.alert('Error', `Gagal terhubung ke server saat memulai ${title.toLowerCase()}`);
          } finally {
            setSyncingAction(null);
          }
        },
      },
    ]);
  };

  const handleSyncStock = () =>
    runManualSync(
      'stock',
      'Sinkron Stok',
      LAST_SYNC_STOCK_KEY,
      () => ApiService.get('/get/ecommerce/stock/sync'),
      'Sinkron stok dimulai. Lihat progresnya di Laporan Sinkron.'
    );

  const handleSyncStockBundling = () =>
    runManualSync(
      'stock_bundling',
      'Sinkron Stok Bundling',
      LAST_SYNC_STOCK_KEY,
      () => ApiService.post('/get/ecommerce/stock/sync/chunked', { type: 'bundling' }),
      'Sinkron stok bundling dimulai di latar belakang.'
    );

  const handleSyncPrice = () =>
    runManualSync(
      'price',
      'Sinkron Harga',
      LAST_SYNC_PRICE_KEY,
      () => ApiService.get('/get/ecommerce/price/sync'),
      'Sinkron harga sedang berjalan di latar belakang.'
    );

  const handleSyncPriceBundling = () =>
    runManualSync(
      'price_bundling',
      'Sinkron Harga Bundling',
      LAST_SYNC_PRICE_KEY,
      () => ApiService.get('/get/ecommerce/price/sync/bundling'),
      'Sinkron harga bundling dimulai di latar belakang.'
    );

  /** Paritas "Save & Apply Pricing Strategies" di web: simpan strategi lalu sync harga ke semua marketplace. */
  const applyPricingStrategies = async () => {
    if (applyingPricing) return;
    setApplyingPricing(true);
    let saved = false;
    try {
      const saveResult = await ApiService.post('/settings', buildPricingStrategySettings());
      if (!saveResult?.status) throw new Error(saveResult?.reason || 'Gagal menyimpan strategi harga marketplace');
      saved = true;
      if (!marketplacePricingEnabled) {
        Alert.alert('Sukses', 'Pengaturan harga marketplace disimpan.');
        return;
      }
      const syncResult = await ApiService.get('/get/ecommerce/price/sync');
      if (!syncResult?.status) throw new Error(syncResult?.reason || 'Gagal menyinkronkan harga ke marketplace');
      Alert.alert('Sukses', 'Strategi harga disimpan dan sinkron harga ke marketplace dimulai.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Terjadi kesalahan';
      Alert.alert(
        saved ? 'Tersimpan, sinkron gagal' : 'Error',
        saved ? `Strategi harga sudah tersimpan, tetapi sinkron harga gagal:\n\n${message}\n\nCoba Sinkron Harga dari tab Online.` : message
      );
    } finally {
      setApplyingPricing(false);
    }
  };

  const onSaldoPickerChange = (_event: any, selected?: Date) => {
    const mode = saldoPickerMode;
    setSaldoPickerMode(null);
    if (!selected) return;
    if (mode === 'date') {
      const base = syncSaldoHistShopee || new Date();
      const next = new Date(selected);
      next.setHours(base.getHours(), base.getMinutes(), 0, 0);
      setSyncSaldoHistShopee(next);
      // Lanjut pilih jam setelah tanggal (picker Android tidak mendukung mode datetime)
      setTimeout(() => setSaldoPickerMode('time'), 300);
    } else if (mode === 'time') {
      const base = syncSaldoHistShopee || new Date();
      const next = new Date(base);
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
      setSyncSaldoHistShopee(next);
    }
  };

  const renderTabButton = (tab: TabType, label: string, icon: string) => (
    <TouchableOpacity
      style={[styles.tabButton, activeTab === tab && styles.tabButtonActive]}
      onPress={() => setActiveTab(tab)}
    >
      <Ionicons name={icon as any} size={20} color={activeTab === tab ? '#f59e0b' : '#999'} />
      <Text style={[styles.tabButtonText, activeTab === tab && styles.tabButtonTextActive]}>{label}</Text>
    </TouchableOpacity>
  );

  const renderGeneralTab = () => (
    <ScrollView style={styles.tabContent} showsVerticalScrollIndicator={false}>
      {/* Notifikasi push per perangkat (Pesanan & Chat), tersimpan langsung saat toggle diubah */}
      <NotificationSettingsCard />

      {/* App Version & Update - Temporarily disabled */}
      {/* <View style={styles.card}>
        <Text style={styles.cardTitle}>Versi Aplikasi</Text>
        <View style={styles.versionContainer}>
          <View style={styles.versionRow}>
            <Text style={styles.versionLabel}>Versi Saat Ini:</Text>
            <Text style={styles.versionValue}>{Application.nativeApplicationVersion || '1.0.0'}</Text>
          </View>
          <View style={styles.versionRow}>
            <Text style={styles.versionLabel}>No. Build:</Text>
            <Text style={styles.versionValue}>{Application.nativeBuildVersion || '1'}</Text>
          </View>
        </View>
        <TouchableOpacity 
          style={[styles.checkUpdateButton, isChecking && styles.checkUpdateButtonDisabled]} 
          onPress={checkNow}
          disabled={isChecking}
        >
          {isChecking ? (
            <>
              <ActivityIndicator size="small" color="#fff" />
              <Text style={styles.checkUpdateButtonText}>Memeriksa...</Text>
            </>
          ) : (
            <>
              <Ionicons name="cloud-download-outline" size={20} color="#fff" />
              <Text style={styles.checkUpdateButtonText}>Cek Pembaruan</Text>
            </>
          )}
        </TouchableOpacity>
      </View> */}

      {/* PKP Setting */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>PKP (Pengusaha Kena Pajak)</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Aktifkan PKP</Text>
            <Text style={styles.settingHint}>Usaha sudah terdaftar sebagai Pengusaha Kena Pajak (memungut PPN). Setelah aktif, tidak bisa dimatikan lagi.</Text>
          </View>
          <Switch
            value={pkp}
            onValueChange={(value) => {
              if (value && !pkp) {
                Alert.alert(
                  'Aktifkan PKP',
                  'Setelah diaktifkan, PKP tidak bisa dimatikan lagi. Lanjutkan?',
                  [
                    { text: 'Batal', style: 'cancel' },
                    { text: 'Aktifkan', onPress: () => setPkp(true) },
                  ]
                );
              } else if (!value && pkp) {
                Alert.alert('Peringatan', 'PKP yang sudah aktif tidak bisa dimatikan');
              }
            }}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
      </View>

      {/* Stock Forecast */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Stok Pengaman (Stock Forecast)</Text>
        <Text style={styles.settingHint}>
          Atur berapa hari rata-rata penjualan yang dijadikan Stok Pengaman (Buffer). Nilai ini memengaruhi rekomendasi
          jumlah pesanan pada menu Stock Forecast.
        </Text>
        <TextInput
          style={[styles.input, { marginTop: 12, marginBottom: 0 }]}
          placeholder="Buffer Stok Pengaman (Hari)"
          placeholderTextColor="#999"
          value={safetyDays}
          onChangeText={(t) => setSafetyDays(t.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
        />
      </View>

      {/* Sembunyikan Variant di POS Kasir */}
      <View style={styles.card}>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.cardTitle}>Sembunyikan Varian di POS Kasir</Text>
            <Text style={styles.settingHint}>
              Jika aktif, daftar produk di POS Kasir hanya menampilkan produk tanpa varian dan bundling. Varian dari Master
              Barang disembunyikan. Berlaku di semua perangkat.
            </Text>
          </View>
          <Switch
            value={posHideVariants}
            onValueChange={setPosHideVariants}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
      </View>

      {/* Kolom Penjualan */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('kolom_penjualan')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Kolom Penjualan</Text>
          <Ionicons
            name={expandedSections['kolom_penjualan'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['kolom_penjualan'] && (
        <View style={styles.expandedCard}>
          {Object.entries(columnPj).map(([key, value]) => (
            <View key={key} style={styles.settingRow}>
              <Text style={styles.settingLabel}>{LABEL_KOLOM_PENJUALAN[key] || key}</Text>
              <Switch
                value={value}
                onValueChange={(newValue) => setColumnPj({ ...columnPj, [key]: newValue })}
                trackColor={{ false: '#ddd', true: '#f59e0b' }}
              />
            </View>
          ))}
        </View>
      )}

      {/* Printer Settings */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('printer')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Printer & Struk</Text>
          <Ionicons
            name={expandedSections['printer'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['printer'] && (
        <View style={styles.expandedCard}>
          <TextInput
            style={styles.input}
            placeholder="Nama Toko"
            placeholderTextColor="#999"
            value={namaToko}
            onChangeText={setNamaToko}
          />
          <TextInput
            style={styles.input}
            placeholder="Slogan Toko"
            placeholderTextColor="#999"
            value={motoToko}
            onChangeText={setMotoToko}
          />
          <TextInput
            style={styles.input}
            placeholder="Nama Pemilik"
            placeholderTextColor="#999"
            value={namaPemilik}
            onChangeText={setNamaPemilik}
          />
          <TextInput
            style={styles.input}
            placeholder="Alamat Toko"
            placeholderTextColor="#999"
            value={alamatToko}
            onChangeText={setAlamatToko}
          />
          <TextInput
            style={styles.input}
            placeholder="No. Telepon"
            placeholderTextColor="#999"
            value={noTelpToko}
            onChangeText={setNoTelpToko}
          />
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Footer Struk"
            placeholderTextColor="#999"
            value={footerToko}
            onChangeText={setFooterToko}
            multiline
            numberOfLines={3}
          />
          <TextInput
            style={styles.input}
            placeholder="No. Rekening"
            placeholderTextColor="#999"
            value={noRek}
            onChangeText={setNoRek}
          />
          <TextInput
            style={styles.input}
            placeholder="Atas Nama Rekening"
            placeholderTextColor="#999"
            value={pemilikRek}
            onChangeText={setPemilikRek}
          />
          <TextInput
            style={styles.input}
            placeholder="Nama Bank"
            placeholderTextColor="#999"
            value={namaBank}
            onChangeText={setNamaBank}
          />
          <View style={styles.feeInputRow}>
            <View style={styles.feeInputContainer}>
              <Text style={styles.feeLabel}>Lebar kertas (mm)</Text>
              <TextInput
                style={styles.feeInput}
                placeholder="Lebar"
                placeholderTextColor="#999"
                value={printerWidth}
                onChangeText={setPrinterWidth}
                keyboardType="numeric"
              />
            </View>
            <View style={styles.feeInputContainer}>
              <Text style={styles.feeLabel}>Tinggi kertas (mm)</Text>
              <TextInput
                style={styles.feeInput}
                placeholder="Tinggi"
                placeholderTextColor="#999"
                value={printerHeight}
                onChangeText={setPrinterHeight}
                keyboardType="numeric"
              />
            </View>
          </View>
          <View style={[styles.settingRow, { marginTop: 8 }]}>
            <View style={styles.settingLeft}>
              <Text style={styles.settingLabel}>Cetak Surat Jalan 4 Rangkap (2 Lembar A4)</Text>
              <Text style={styles.settingHint}>
                Jika aktif, Surat Jalan dicetak 4 rangkap (2 lembar A4). Jika nonaktif (bawaan), hanya 1 rangkap di kertas 1/2 A4.
              </Text>
            </View>
            <Switch
              value={suratJalan4Copy === true}
              onValueChange={setSuratJalan4Copy}
              trackColor={{ false: '#ddd', true: '#f59e0b' }}
            />
          </View>
        </View>
      )}
    </ScrollView>
  );

  const renderOnlineTab = () => (
    <ScrollView style={styles.tabContent} showsVerticalScrollIndicator={false}>
      {/* Sync Settings */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Sinkron Otomatis</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Sinkron Harga Otomatis</Text>
            <Text style={styles.settingHint}>Kirim perubahan harga ke marketplace secara otomatis</Text>
          </View>
          <Switch
            value={syncPriceEnabled}
            onValueChange={setSyncPriceEnabled}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Sinkron Stok Otomatis</Text>
            <Text style={styles.settingHint}>Kirim perubahan stok ke marketplace secara otomatis</Text>
          </View>
          <Switch
            value={syncStockEnabled}
            onValueChange={setSyncStockEnabled}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <Text style={[styles.platformLabel, { marginTop: 12 }]}>Sinkron Manual</Text>
        {[
          { key: 'stock', label: 'Sinkron Stok Sekarang', onPress: handleSyncStock },
          { key: 'stock_bundling', label: 'Sinkron Stok Bundling', onPress: handleSyncStockBundling },
          { key: 'price', label: 'Sinkron Harga Sekarang', onPress: handleSyncPrice },
          { key: 'price_bundling', label: 'Sinkron Harga Bundling', onPress: handleSyncPriceBundling },
        ].map((action) => (
          <TouchableOpacity
            key={action.key}
            style={[styles.syncButton, syncingAction !== null && styles.syncButtonDisabled]}
            onPress={action.onPress}
            disabled={syncingAction !== null}
          >
            {syncingAction === action.key ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="sync" size={20} color="#fff" />
            )}
            <Text style={styles.syncButtonText}>{action.label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity style={styles.outlineButton} onPress={() => setShowSyncReports(true)}>
          <Ionicons name="document-text-outline" size={20} color="#d97706" />
          <Text style={styles.outlineButtonText}>Lihat Laporan Sinkron</Text>
        </TouchableOpacity>
      </View>

      {/* Sumber Stok Marketplace */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Sumber Stok Marketplace</Text>
        <Text style={styles.settingHint}>Pilih sumber data stok yang digunakan untuk sinkronisasi stok ke marketplace.</Text>
        <View style={styles.radioGroup}>
          {[
            { value: 'masterbarang', label: 'Master Barang' },
            { value: 'warehouse', label: 'Total Semua Gudang' },
            { value: 'specific_warehouses', label: 'Gudang Tertentu' },
            { value: 'both', label: 'Master Barang + Gudang' },
          ].map((option) => (
            <TouchableOpacity
              key={option.value}
              style={styles.radioOption}
              onPress={() => setStockSource(option.value as StockSource)}
            >
              <View style={styles.radio}>{stockSource === option.value && <View style={styles.radioSelected} />}</View>
              <Text style={styles.radioLabel}>{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {(stockSource === 'specific_warehouses' || stockSource === 'both') && (
          <View style={{ marginTop: 8 }}>
            <Text style={styles.platformLabel}>Pilih Gudang</Text>
            {warehouses.length === 0 ? (
              <Text style={styles.settingHint}>Tidak ada gudang tersedia</Text>
            ) : (
              warehouses.map((wh) => (
                <TouchableOpacity key={wh.id} style={styles.categoryItem} onPress={() => toggleStockWarehouse(wh.id)}>
                  <Text style={styles.categoryText}>
                    {wh.name} {wh.type ? `(${wh.type})` : ''}
                  </Text>
                  <Ionicons
                    name={stockWarehouseIds.includes(wh.id) ? 'checkbox' : 'square-outline'}
                    size={24}
                    color={stockWarehouseIds.includes(wh.id) ? '#f59e0b' : '#999'}
                  />
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
        {stockSource === 'both' && (
          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>Mode Gabungan Aktif</Text>
            <Text style={styles.infoText}>
              Stok marketplace = stok Master Barang + stok Gudang (semua gudang dijumlahkan).
            </Text>
            <Text style={[styles.infoTitle, { marginTop: 8 }]}>Prioritas Pengurangan Stok (saat pesanan masuk)</Text>
            <Text style={styles.infoText}>
              Jika stok sumber prioritas tidak cukup, pesanan akan gagal — tidak dicampur antar sumber.
            </Text>
            {[
              { value: 'masterbarang', label: 'Kurangi Master Barang terlebih dahulu' },
              { value: 'warehouse', label: 'Kurangi Gudang terlebih dahulu' },
            ].map((option) => (
              <TouchableOpacity
                key={option.value}
                style={styles.radioOption}
                onPress={() => setStockPriority(option.value as 'masterbarang' | 'warehouse')}
              >
                <View style={styles.radio}>{stockPriority === option.value && <View style={styles.radioSelected} />}</View>
                <Text style={styles.radioLabel}>{option.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {/* Auto Pricing Formula */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Rumus Harga Otomatis (dari HPP)</Text>
        <Text style={styles.settingHint}>
          Pembentukan harga jual dinamis berdasarkan HPP. P = (HPP + Profit + 1.250) / (0.78 - AdFraction). Kosongkan jika
          tidak dipakai.
        </Text>
        <View style={{ marginTop: 12 }}>
          <TextInput
            style={styles.input}
            placeholder="% Profit (contoh: 10 untuk 10%)"
            placeholderTextColor="#999"
            value={pricingProfitPct}
            onChangeText={setPricingProfitPct}
            keyboardType="numeric"
          />
          <TextInput
            style={styles.input}
            placeholder="Profit Minimal (Rp)"
            placeholderTextColor="#999"
            value={pricingMinProfit}
            onChangeText={setPricingMinProfit}
            keyboardType="numeric"
          />
          <TextInput
            style={styles.input}
            placeholder="Profit Maksimal (Rp) - opsional"
            placeholderTextColor="#999"
            value={pricingMaxProfit}
            onChangeText={setPricingMaxProfit}
            keyboardType="numeric"
          />
          <TextInput
            style={[styles.input, { marginBottom: 0 }]}
            placeholder="ROAS"
            placeholderTextColor="#999"
            value={pricingRoas}
            onChangeText={setPricingRoas}
            keyboardType="numeric"
          />
        </View>
      </View>

      {/* Sync Saldo History Shopee */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Ambil Riwayat Saldo Shopee Mulai Tanggal</Text>
        <View style={styles.inputRow}>
          <TouchableOpacity
            style={[styles.input, styles.flexInput, { justifyContent: 'center' }]}
            onPress={() => setSaldoPickerMode('date')}
          >
            <Text style={{ color: syncSaldoHistShopee ? '#333' : '#999', fontSize: 14 }}>
              {syncSaldoHistShopee ? formatDateTime(syncSaldoHistShopee) : 'Pilih tanggal & jam'}
            </Text>
          </TouchableOpacity>
          {syncSaldoHistShopee && (
            <TouchableOpacity style={styles.addButton} onPress={() => setSyncSaldoHistShopee(null)}>
              <Ionicons name="close" size={24} color="#fff" />
            </TouchableOpacity>
          )}
        </View>
        {saldoPickerMode && (
          <AppDateTimePicker
            value={syncSaldoHistShopee || new Date()}
            mode={saldoPickerMode}
            is24Hour
            onChange={onSaldoPickerChange}
          />
        )}
      </View>

      {/* Detail Barang Scan Out & Packing */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Scan Out & Packing</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Tampilkan Detail Barang</Text>
            <Text style={styles.settingHint}>
              Setelah scan, tampilkan gambar, nama, varian, SKU, dan qty barang dalam ukuran besar agar tidak salah packing
            </Text>
          </View>
          <Switch
            value={tampilDetailScan}
            onValueChange={setTampilDetailScan}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
      </View>

      {/* Shipping Label Sort */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Urutan Cetak Resi</Text>
        <Text style={styles.settingHint}>Urutan resi saat dicetak sekaligus banyak</Text>
        <View style={styles.radioGroup}>
          {[
            { value: 'NO_SORT', label: 'Tanpa Urutan (sesuai urutan asli)' },
            { value: 'SKU', label: 'Per SKU (urut abjad)' },
            { value: 'SKU_QTY_GROUP', label: 'Per SKU + Jumlah' },
          ].map((option) => (
            <TouchableOpacity
              key={option.value}
              style={styles.radioOption}
              onPress={() => setShippingLabelSort(option.value as any)}
            >
              <View style={styles.radio}>
                {shippingLabelSort === option.value && <View style={styles.radioSelected} />}
              </View>
              <Text style={styles.radioLabel}>{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Urutan Marketplace pada Label */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Urutan Marketplace</Text>
        <Text style={styles.settingHint}>
          Pisah per marketplace (TikTok sendiri, Shopee sendiri) atau campur semua bersama.
        </Text>
        <View style={styles.radioGroup}>
          {[
            { value: 'SEPARATED', label: 'Pisah' },
            { value: 'MIXED', label: 'Campur' },
          ].map((option) => (
            <TouchableOpacity
              key={option.value}
              style={styles.radioOption}
              onPress={() => setShippingLabelMix(option.value as 'SEPARATED' | 'MIXED')}
            >
              <View style={styles.radio}>{shippingLabelMix === option.value && <View style={styles.radioSelected} />}</View>
              <Text style={styles.radioLabel}>{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Pengaturan Resi & Pencetakan */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Pengaturan Resi & Pencetakan</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Cetak 4 Digit Terakhir Resi Shopee</Text>
            <Text style={styles.settingHint}>
              Tampilkan 4 digit terakhir nomor resi Shopee berukuran besar di tengah label A6 agar mudah terbaca di rekaman CCTV.
            </Text>
          </View>
          <Switch
            value={shopeeLast4Digits}
            onValueChange={setShopeeLast4Digits}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Batasi Cetak Resi 1x</Text>
            <Text style={styles.settingHint}>
              Resi hanya bisa dicetak 1 kali per pesanan. Pesanan yang sudah dicetak tidak bisa dicetak ulang.
            </Text>
          </View>
          <Switch
            value={limitPrintResiOnce}
            onValueChange={setLimitPrintResiOnce}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Wajib Buat Penjualan Sebelum Cetak Resi</Text>
            <Text style={styles.settingHint}>
              Resi di menu Pesanan hanya bisa dicetak untuk pesanan yang sudah dibuatkan penjualan. Bawaan: nonaktif.
            </Text>
          </View>
          <Switch
            value={wajibPenjualanCetakResi}
            onValueChange={setWajibPenjualanCetakResi}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Nama Produk Lengkap di Resi A6 (TikTok & Shopee)</Text>
            <Text style={styles.settingHint}>
              Nama produk ditampilkan penuh (1 baris penuh, Variant/SKU di bawahnya). Cocok untuk nama produk yang sangat
              panjang.
            </Text>
          </View>
          <Switch
            value={resiFullProductName}
            onValueChange={setResiFullProductName}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>

        <Text style={[styles.settingLabel, { marginTop: 12 }]}>Tampilan Alamat Penerima pada Resi Shopee</Text>
        <Text style={styles.settingHint}>
          "Teks (Disensor)" mencetak alamat sebagai teks dari Shopee (sebagian tersamar). "Gambar dari Shopee" mencetak
          gambar alamat asli dari Shopee, tetap dapat tersamar sebagian karena kebijakan Shopee.
        </Text>
        <View style={styles.radioGroup}>
          {[
            { value: 'text', label: 'Teks (Disensor)' },
            { value: 'image', label: 'Gambar dari Shopee' },
          ].map((option) => (
            <TouchableOpacity
              key={option.value}
              style={styles.radioOption}
              onPress={() => setResiAddressMode(option.value as 'text' | 'image')}
            >
              <View style={styles.radio}>{resiAddressMode === option.value && <View style={styles.radioSelected} />}</View>
              <Text style={styles.radioLabel}>{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={[styles.settingLabel, { marginTop: 12 }]}>Teks Header Resi A6 (Unboxing)</Text>
        <Text style={styles.settingHint}>
          Muncul di bagian atas label pengiriman A6. Maksimal 70 karakter ({resiUnboxingText.length}/70).
        </Text>
        <TextInput
          style={[styles.input, { marginTop: 8, marginBottom: 8 }]}
          placeholder={DEFAULT_UNBOXING_TEXT}
          placeholderTextColor="#999"
          value={resiUnboxingText}
          onChangeText={(t) => setResiUnboxingText(t.slice(0, 70))}
          maxLength={70}
        />
        {resiUnboxingText !== DEFAULT_UNBOXING_TEXT && (
          <TouchableOpacity onPress={() => setResiUnboxingText(DEFAULT_UNBOXING_TEXT)}>
            <Text style={styles.linkText}>Reset ke teks bawaan</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Penerbitan Penjualan */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Penerbitan Penjualan</Text>
        <Text style={styles.settingHint}>Kapan penjualan dari marketplace dicatat ke sistem?</Text>
        <View style={styles.radioGroup}>
          {[
            { value: 'PESANAN_BARU', label: 'Pesanan Baru' },
            { value: 'DIKIRIM', label: 'Dikirim' },
            { value: 'BELUM DIBAYAR', label: 'Belum Dibayar' },
          ].map((option) => (
            <TouchableOpacity
              key={option.value}
              style={styles.radioOption}
              onPress={() => setPenerbitanPenjualan(option.value as any)}
            >
              <View style={styles.radio}>
                {penerbitanPenjualan === option.value && <View style={styles.radioSelected} />}
              </View>
              <Text style={styles.radioLabel}>{option.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Pengiriman Gagal */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Otomasi Pengiriman Gagal</Text>
        <View style={styles.radioGroup}>
          {['OTOMATIS', 'MANUAL'].map((option) => (
            <TouchableOpacity
              key={option}
              style={styles.radioOption}
              onPress={() => setPengirimanGagal(option as any)}
            >
              <View style={styles.radio}>
                {pengirimanGagal === option && <View style={styles.radioSelected} />}
              </View>
              <Text style={styles.radioLabel}>{option}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Pembatalan */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('pembatalan')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Otomasi Pembatalan</Text>
          <Ionicons
            name={expandedSections['pembatalan'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['pembatalan'] && (
        <View style={styles.expandedCard}>
          {Object.entries(pembatalan).map(([platform, mode]) => (
            <View key={platform} style={styles.platformSetting}>
              <Text style={styles.platformLabel}>{platform}</Text>
              <View style={styles.radioGroup}>
                {['OTOMATIS', 'MANUAL'].map((option) => (
                  <TouchableOpacity
                    key={option}
                    style={styles.radioOption}
                    onPress={() => setPembatalan({ ...pembatalan, [platform]: option as any })}
                  >
                    <View style={styles.radio}>
                      {mode === option && <View style={styles.radioSelected} />}
                    </View>
                    <Text style={styles.radioLabel}>{option}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Auto Accept */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('auto_accept')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Terima Pesanan Otomatis</Text>
          <Ionicons
            name={expandedSections['auto_accept'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['auto_accept'] && (
        <View style={styles.expandedCard}>
          <View style={styles.settingRow}>
            <Text style={styles.settingLabel}>Aktifkan Terima Otomatis</Text>
            <Switch
              value={autoAcceptEnabled}
              onValueChange={setAutoAcceptEnabled}
              trackColor={{ false: '#ddd', true: '#f59e0b' }}
            />
          </View>
          {Object.entries(autoAcceptPlatforms).map(([platform, enabled]) => (
            <View key={platform} style={styles.settingRow}>
              <Text style={styles.settingLabel}>{platform}</Text>
              <Switch
                value={enabled}
                onValueChange={(value) =>
                  setAutoAcceptPlatforms({ ...autoAcceptPlatforms, [platform]: value })
                }
                trackColor={{ false: '#ddd', true: '#f59e0b' }}
                disabled={!autoAcceptEnabled}
              />
            </View>
          ))}
        </View>
      )}

      {/* Description Template */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('description')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Template Deskripsi Upload Produk</Text>
          <Ionicons
            name={expandedSections['description'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['description'] && (
        <View style={styles.expandedCard}>
          <Text style={styles.settingHint}>Dipakai sebagai deskripsi awal saat upload produk. Tulis {'{sku}'} untuk menyisipkan SKU.</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Tulis template deskripsi..."
            placeholderTextColor="#999"
            value={descriptionTemplate}
            onChangeText={setDescriptionTemplate}
            multiline
            numberOfLines={4}
          />
        </View>
      )}

      {/* Censored SKUs */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('censored_skus')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Sensor Nama Produk di Resi (per SKU)</Text>
          <Ionicons
            name={expandedSections['censored_skus'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['censored_skus'] && (
        <View style={styles.expandedCard}>
          <Text style={styles.settingHint}>Nama produk dengan SKU ini disembunyikan di resi, agar kurir tidak bisa melihatnya</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, styles.flexInput]}
              placeholder="Masukkan SKU..."
              placeholderTextColor="#999"
              value={inputSku}
              onChangeText={setInputSku}
            />
            <TouchableOpacity style={styles.addButton} onPress={addCensoredSku}>
              <Ionicons name="add" size={24} color="#fff" />
            </TouchableOpacity>
          </View>
          <View style={styles.chipContainer}>
            {censoredSkus.map((sku) => (
              <View key={sku} style={styles.chip}>
                <Text style={styles.chipText}>{sku}</Text>
                <TouchableOpacity onPress={() => removeCensoredSku(sku)}>
                  <Ionicons name="close-circle" size={20} color="#666" />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );

  const renderMarketplaceTab = () => (
    <ScrollView style={styles.tabContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {/* Auto-Chat Pesanan Instant & Sameday (Shopee) */}
      <View style={styles.card}>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.cardTitle}>⚡ Auto-Chat Pesanan Instant & Sameday (Shopee)</Text>
            <Text style={styles.settingHint}>
              Kirim pesan otomatis ke pembeli saat pesanan baru masuk dengan kurir SPX Instant, Instant Prioritas, atau
              Sameday agar pembeli tidak membatalkan pesanan.
            </Text>
          </View>
          <Switch
            value={autoChatInstantEnabled}
            onValueChange={setAutoChatInstantEnabled}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <Text style={[styles.settingLabel, { marginTop: 8, marginBottom: 6 }]}>Template Pesan</Text>
        <TextInput
          style={[styles.input, styles.textArea, !autoChatInstantEnabled && styles.inputDisabled]}
          value={autoChatInstantTemplate}
          onChangeText={setAutoChatInstantTemplate}
          placeholder={DEFAULT_AUTO_CHAT_INSTANT}
          placeholderTextColor="#999"
          editable={autoChatInstantEnabled}
          multiline
        />
        <Text style={styles.settingHint}>
          Variabel: {'{buyer_username}'} (nama pembeli), {'{order_sn}'} (nomor pesanan), {'{kurir}'} (nama kurir).
        </Text>
      </View>

      {/* Auto-Chat Pesanan Selesai (Shopee) */}
      <View style={styles.card}>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.cardTitle}>🎉 Auto-Chat Pesanan Selesai (Shopee)</Text>
            <Text style={styles.settingHint}>
              Kirim pesan terima kasih & permintaan ulasan otomatis ke pembeli saat pesanan Shopee selesai. Hanya aktif
              untuk toko Shopee yang sudah diintegrasikan Seller Chat-nya.
            </Text>
          </View>
          <Switch
            value={autoChatCompletedEnabled}
            onValueChange={setAutoChatCompletedEnabled}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
        <Text style={[styles.settingLabel, { marginTop: 8, marginBottom: 6 }]}>Template Pesan</Text>
        <TextInput
          style={[styles.input, styles.textArea, !autoChatCompletedEnabled && styles.inputDisabled]}
          value={autoChatCompletedTemplate}
          onChangeText={setAutoChatCompletedTemplate}
          placeholder={DEFAULT_AUTO_CHAT_COMPLETED}
          placeholderTextColor="#999"
          editable={autoChatCompletedEnabled}
          multiline
        />
        <Text style={styles.settingHint}>
          Variabel: {'{buyer_username}'} (nama pembeli), {'{order_sn}'} (nomor pesanan).
        </Text>
      </View>

      {/* Marketplace Pricing */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Harga Khusus per Marketplace</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.settingLabel}>Aktifkan Harga Khusus</Text>
            <Text style={styles.settingHint}>Harga jual berbeda untuk tiap marketplace</Text>
          </View>
          <Switch
            value={marketplacePricingEnabled}
            onValueChange={setMarketplacePricingEnabled}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
      </View>

      {marketplacePricingEnabled && (
        <>
          {/* Base Price Source */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Harga Dasar</Text>
            <View style={styles.radioGroup}>
              {[
                { value: 'hpp', label: 'HPP (Harga Modal)' },
                { value: 'hargajual2', label: 'Harga Jual Online' },
              ].map((option) => (
                <TouchableOpacity
                  key={option.value}
                  style={styles.radioOption}
                  onPress={() => setBasePriceSource(option.value as any)}
                >
                  <View style={styles.radio}>
                    {basePriceSource === option.value && <View style={styles.radioSelected} />}
                  </View>
                  <Text style={styles.radioLabel}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Marketplace Fees */}
          <TouchableOpacity style={styles.card} onPress={() => toggleSection('marketplace_fees')}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Biaya Marketplace</Text>
              <Ionicons
                name={expandedSections['marketplace_fees'] ? 'chevron-up' : 'chevron-down'}
                size={24}
                color="#666"
              />
            </View>
          </TouchableOpacity>
          {expandedSections['marketplace_fees'] && (
            <View style={styles.expandedCard}>
              {marketplaceFeeStrategies.map((strategy, index) => (
                <View key={strategy.marketplace} style={styles.feeStrategy}>
                  <Text style={styles.platformLabel}>{strategy.marketplace}</Text>
                  <View style={styles.feeInputRow}>
                    <View style={styles.feeInputContainer}>
                      <Text style={styles.feeLabel}>Biaya Persen (%)</Text>
                      <TextInput
                        style={styles.feeInput}
                        placeholder="0"
                        placeholderTextColor="#999"
                        value={strategy.percentage_fee.toString()}
                        onChangeText={(text) => {
                          const newStrategies = [...marketplaceFeeStrategies];
                          newStrategies[index].percentage_fee = parseFloat(text) || 0;
                          setMarketplaceFeeStrategies(newStrategies);
                        }}
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={styles.feeInputContainer}>
                      <Text style={styles.feeLabel}>Biaya Tetap (Rp)</Text>
                      <TextInput
                        style={styles.feeInput}
                        placeholder="0"
                        placeholderTextColor="#999"
                        value={strategy.fixed_fee.toString()}
                        onChangeText={(text) => {
                          const newStrategies = [...marketplaceFeeStrategies];
                          newStrategies[index].fixed_fee = parseFloat(text) || 0;
                          setMarketplaceFeeStrategies(newStrategies);
                        }}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>
                </View>
              ))}
            </View>
          )}

          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>Contoh Perhitungan Biaya</Text>
            <Text style={styles.infoText}>
              Total biaya = (Harga × Jumlah × Biaya persen) + (Biaya tetap × Jumlah). Contoh 2 unit @ Rp 50.000 dengan 2,5% +
              Rp 2.000/unit: ((50.000 × 2) × 2,5%) + (2.000 × 2) = Rp 2.500 + Rp 4.000 = Rp 6.500
            </Text>
          </View>
        </>
      )}

      {!marketplacePricingEnabled && (
        <View style={styles.infoBox}>
          <Text style={styles.infoTitle}>Mode Harga Biasa</Text>
          <Text style={styles.infoText}>
            Semua marketplace (SHOPEE, TOKOPEDIA, LAZADA, TIKTOK) memakai Harga Jual Online biasa tanpa penyesuaian.
          </Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.syncButton, { marginTop: 0, marginBottom: 12 }, applyingPricing && styles.syncButtonDisabled]}
        onPress={applyPricingStrategies}
        disabled={applyingPricing}
      >
        {applyingPricing ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="pricetag" size={20} color="#fff" />}
        <Text style={styles.syncButtonText}>
          {marketplacePricingEnabled ? 'Simpan & Terapkan Strategi Harga' : 'Simpan Pengaturan Harga'}
        </Text>
      </TouchableOpacity>
      {marketplacePricingEnabled && (
        <Text style={[styles.settingHint, { marginBottom: 12 }]}>
          Menyimpan strategi harga lalu otomatis memperbarui harga semua produk di marketplace yang terhubung.
        </Text>
      )}

      {/* TikTok Categories */}
      <TouchableOpacity style={styles.card} onPress={() => toggleSection('tiktok_categories')}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Kategori Bawaan TikTok Shop</Text>
          <Ionicons
            name={expandedSections['tiktok_categories'] ? 'chevron-up' : 'chevron-down'}
            size={24}
            color="#666"
          />
        </View>
      </TouchableOpacity>
      {expandedSections['tiktok_categories'] && (
        <View style={styles.expandedCard}>
          <Text style={styles.settingHint}>Kategori ini otomatis terpilih saat upload produk ke TikTok Shop</Text>
          <ScrollView style={styles.categoryList} nestedScrollEnabled>
            {tiktokCategories.map((category) => (
              <TouchableOpacity
                key={category.id}
                style={styles.categoryItem}
                onPress={() => toggleTiktokCategory(category.id)}
              >
                <Text style={styles.categoryText}>{category.name}</Text>
                {selectedTiktokCategories.includes(category.id) && (
                  <Ionicons name="checkmark-circle" size={24} color="#f59e0b" />
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Auto Process Bookings */}
      <View style={styles.card}>
        <View style={styles.settingRow}>
          <View style={styles.settingLeft}>
            <Text style={styles.cardTitle}>Proses Otomatis Pesanan Booking</Text>
            <Text style={styles.settingHint}>
              {autoProcessBookings
                ? 'Pesanan booking akan diproses otomatis oleh sistem.'
                : 'Pesanan booking dilewati (perlu diproses manual).'}
            </Text>
          </View>
          <Switch
            value={autoProcessBookings}
            onValueChange={setAutoProcessBookings}
            trackColor={{ false: '#ddd', true: '#f59e0b' }}
          />
        </View>
      </View>
    </ScrollView>
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#f59e0b" />
        <Text style={styles.loadingText}>Memuat pengaturan...</Text>
      </View>
    );
  }

  return (
    <LinearGradient colors={['#fbbf24', '#f59e0b', '#d97706']} style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: Math.max(50, insets.top + 3) }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="white" />
        </TouchableOpacity>
        <Text style={styles.headerText}>Pengaturan</Text>
        {activeTab === 'SECURITY' ? (
          // Tab Keamanan menyimpan sendiri (PIN & toggle), tombol simpan umum tidak berlaku
          <View style={styles.saveButton}>
            <View style={{ width: 24, height: 24 }} />
          </View>
        ) : (
          <TouchableOpacity style={styles.saveButton} onPress={saveSettings} disabled={saving}>
            {saving ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Ionicons name="checkmark" size={24} color="white" />
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        {renderTabButton('GENERAL', 'Umum', 'settings-outline')}
        {renderTabButton('ONLINE', 'Online', 'cloud-outline')}
        {renderTabButton('MARKETPLACE', 'Marketplace', 'storefront-outline')}
        {renderTabButton('SECURITY', 'Keamanan', 'shield-checkmark-outline')}
      </View>

      {/* Tab Content */}
      <View style={styles.contentContainer}>
        {activeTab === 'GENERAL' && renderGeneralTab()}
        {activeTab === 'ONLINE' && renderOnlineTab()}
        {activeTab === 'MARKETPLACE' && renderMarketplaceTab()}
        {activeTab === 'SECURITY' && <SecurityTab />}
      </View>

      <SyncReportsModal visible={showSyncReports} onClose={() => setShowSyncReports(false)} />

      {/* Update Modal */}
      {/* <UpdateModal
        visible={showUpdateModal}
        versionInfo={versionInfo}
        onUpdate={handleUpdate}
        onSkip={handleSkip}
        onLater={handleLater}
        isUpdating={isUpdating}
      /> */}

      {/* PKP Warning Modal */}
      <Modal visible={showPkpWarning} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Ionicons name="warning" size={48} color="#f59e0b" />
            <Text style={styles.modalTitle}>Peringatan</Text>
            <Text style={styles.modalText}>PKP yang sudah aktif tidak bisa dimatikan.</Text>
            <TouchableOpacity style={styles.modalButton} onPress={() => setShowPkpWarning(false)}>
              <Text style={styles.modalButtonText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 10, fontSize: 16, color: '#666' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 50,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  backButton: { padding: 10 },
  headerText: { color: 'white', fontSize: 20, fontWeight: 'bold' },
  saveButton: { padding: 10 },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: 'white',
    marginHorizontal: 20,
    borderRadius: 12,
    padding: 4,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 8,
    gap: 2,
  },
  tabButtonActive: { backgroundColor: '#FEF3C7' },
  tabButtonText: { fontSize: 11, color: '#999', fontWeight: '600' },
  tabButtonTextActive: { color: '#f59e0b' },
  contentContainer: { flex: 1, marginTop: 20 },
  tabContent: { flex: 1, paddingHorizontal: 20 },
  card: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: 'bold', color: '#333', marginBottom: 8 },
  expandedCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    marginTop: -8,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  settingLeft: { flex: 1 },
  settingLabel: { fontSize: 14, color: '#333', fontWeight: '500' },
  settingHint: { fontSize: 12, color: '#999', marginTop: 2 },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    fontSize: 14,
    color: '#333',
  },
  textArea: { height: 80, textAlignVertical: 'top' },
  radioGroup: { marginTop: 8 },
  radioOption: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#f59e0b',
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioSelected: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#f59e0b' },
  radioLabel: { fontSize: 14, color: '#333' },
  platformSetting: { marginBottom: 16 },
  platformLabel: { fontSize: 14, fontWeight: 'bold', color: '#333', marginBottom: 8 },
  syncButton: {
    backgroundColor: '#f59e0b',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
    gap: 8,
  },
  syncButtonText: { color: 'white', fontWeight: '600', fontSize: 14 },
  syncButtonDisabled: { opacity: 0.5 },
  outlineButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 8,
    marginTop: 8,
    gap: 8,
    borderWidth: 1,
    borderColor: '#f59e0b',
  },
  outlineButtonText: { color: '#d97706', fontWeight: '600', fontSize: 14 },
  inputDisabled: { opacity: 0.5 },
  linkText: { color: '#d97706', fontSize: 13, fontWeight: '600' },
  infoBox: { backgroundColor: '#eff6ff', borderRadius: 8, padding: 12, marginTop: 12, marginBottom: 12, borderWidth: 1, borderColor: '#bfdbfe' },
  infoTitle: { fontSize: 13, fontWeight: 'bold', color: '#1e40af' },
  infoText: { fontSize: 12, color: '#3b82f6', marginTop: 4 },
  inputRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  flexInput: { flex: 1, marginBottom: 0 },
  addButton: {
    backgroundColor: '#f59e0b',
    width: 48,
    height: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 6,
  },
  chipText: { fontSize: 12, color: '#333' },
  feeStrategy: { marginBottom: 16 },
  feeInputRow: { flexDirection: 'row', gap: 12 },
  feeInputContainer: { flex: 1 },
  feeLabel: { fontSize: 12, color: '#666', marginBottom: 4 },
  feeInput: { backgroundColor: '#f5f5f5', borderRadius: 8, padding: 10, fontSize: 14, color: '#333' },
  categoryList: { maxHeight: 300 },
  categoryItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  categoryText: { fontSize: 14, color: '#333', flex: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    width: '80%',
  },
  modalTitle: { fontSize: 18, fontWeight: 'bold', marginTop: 12, marginBottom: 8 },
  modalText: { fontSize: 14, color: '#666', textAlign: 'center', marginBottom: 20 },
  modalButton: {
    backgroundColor: '#f59e0b',
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 8,
  },
  modalButtonText: { color: 'white', fontWeight: '600', fontSize: 14 },
  versionContainer: {
    backgroundColor: '#f9fafb',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  versionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  versionLabel: {
    fontSize: 13,
    color: '#6b7280',
    fontWeight: '500',
  },
  versionValue: {
    fontSize: 13,
    color: '#1f2937',
    fontWeight: '600',
  },
  checkUpdateButton: {
    backgroundColor: '#10b981',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    gap: 8,
  },
  checkUpdateButtonDisabled: {
    backgroundColor: '#9ca3af',
  },
  checkUpdateButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default Settingscreen;
