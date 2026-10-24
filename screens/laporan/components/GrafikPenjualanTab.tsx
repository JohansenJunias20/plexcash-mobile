import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Image,
  Platform,
  Alert,
  useWindowDimensions
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '../../../components/AppDateTimePicker';
import moment, { Moment } from 'moment';
import { WebView } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy'; // API lama (writeAsStringAsync dll.) hanya ada di /legacy sejak SDK 54 // Expo standard, usually available in expo bare/managed
import * as Sharing from 'expo-sharing';

import ApiService from '../../../services/api';
import { useRequestGuard } from '../../../hooks/useRequestGuard';
import SearchBarangModal, { BarangItem } from '../../../components/SearchBarangModal';
import SearchBundlingModal, { BundlingItem } from '../../../components/penjualan/SearchBundlingModal';

function getDatesBetween(startDate: Moment, endDate: Moment): string[] {
  let dates: string[] = [];
  let currDate = moment(startDate).startOf('day');
  let lastDate = moment(endDate).startOf('day');
  while (currDate.add(1, 'days').diff(lastDate) < 0) {
    dates.push(currDate.clone().format('YYYY-MM-DD'));
  }
  return [startDate.format('YYYY-MM-DD'), ...dates, endDate.format('YYYY-MM-DD')];
}

function getUniqueValuesByKey(array: any[], key: string): any[] {
  return [...new Set(array.map(item => item[key]))];
}

interface ITopItem {
  key: string;
  nama: string;
  sku: string;
  qty: number;
  isBundling: boolean;
}

interface SelectedBarangItem {
  nama: string;
  id_barang?: number;
  id_bundling?: number;
  sku: string;
}

const CHART_COLORS = [
  '#2563eb',
  '#f97316',
  '#10b981',
  '#e11d48',
  '#8b5cf6',
  '#0891b2',
  '#ca8a04',
  '#db2777',
  '#4b5563',
  '#65a30d',
];

// Batas garis di grafik agar tetap terbaca saat banyak barang dipilih (ringkasan & export CSV tetap lengkap)
const MAX_CHART_SERIES = 20;

// URL foto marketplace: lengkapi protokol dan pakai host CDN Shopee yang bisa dimuat langsung
const cleanImageUrl = (url: string) => {
  let clean = (url || '').trim();
  if (clean.startsWith('//')) clean = 'https:' + clean;
  return clean.replace('cf.shopee.co.id', 'down-id.img.susercontent.com');
};

export default function GrafikPenjualanTab() {
  const [startDate, setStartDate] = useState(moment().subtract(7, 'days').toDate());
  const [endDate, setEndDate] = useState(moment().toDate());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  
  const [selectedBarangs, setSelectedBarangs] = useState<SelectedBarangItem[]>([]);
  const [ecommerceList, setEcommerceList] = useState<{ id: number; name: string }[]>([]);
  const [currentEcommerce, setCurrentEcommerce] = useState<number>(0);
  const [showPerStore, setShowPerStore] = useState<boolean>(false);
  
  const [openBarang, setOpenBarang] = useState(false);
  const [openBundling, setOpenBundling] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Data states
  const [dataEcer, setDataEcer] = useState<any[]>([]);
  const [dataBundling, setDataBundling] = useState<any[]>([]);
  const [dataOfflineEcer, setDataOfflineEcer] = useState<any[]>([]);
  const [dataOfflineBundling, setDataOfflineBundling] = useState<any[]>([]);

  const [topImages, setTopImages] = useState<Record<string, string>>({}); // sku -> url foto

  const webViewRef = useRef<WebView>(null);
  const { width: screenWidth } = useWindowDimensions();
  const chartHeight = Math.round(Math.min(380, Math.max(260, screenWidth * 0.9)));
  const fetchGuard = useRequestGuard();
  const imageGuard = useRequestGuard();
  const ecommerceGuard = useRequestGuard();

  useEffect(() => {
    const requestId = ecommerceGuard.begin();
    ApiService.get("/get/ecommerce").then(response => {
      if (!ecommerceGuard.isCurrent(requestId)) return;
      if (response && response.status && response.data) {
        setEcommerceList(response.data.filter((rd: any) => rd.status == "APPROVED"));
      }
    }).catch(console.error);
  }, [ecommerceGuard]);

  const fetchData = async () => {
    if (!startDate || !endDate) return;

    // Ganti tanggal/barang saat permintaan lama berjalan: hasil lama diabaikan & data lama dikosongkan
    const requestId = fetchGuard.begin();
    setIsLoading(true);
    setDataEcer([]);
    setDataBundling([]);
    setDataOfflineEcer([]);
    setDataOfflineBundling([]);
    try {
      const startStr = moment(startDate).startOf('day').format("YYYY-MM-DD HH:mm:ss");
      const endStr = moment(endDate).endOf('day').format("YYYY-MM-DD HH:mm:ss");
      const idBarang = selectedBarangs.map(b => b.id_barang).filter(Boolean).join(',') || 0;
      const idBundling = selectedBarangs.map(b => b.id_bundling).filter(Boolean).join(',') || 0;

      const url = `/get/detailpenjualanonline?id_barang=${idBarang}&id_bundling=${idBundling}&startDate=${startStr}&endDate=${endStr}`;
      const response = await ApiService.get(url);
      if (!fetchGuard.isCurrent(requestId)) return;

      if (response && response.status) {
        setDataEcer(response.data || []);
        setDataBundling(response.data2 || []);
        setDataOfflineEcer(response.data_offline || []);
        setDataOfflineBundling(response.data2_offline || []);
      }
    } catch (error) {
      if (!fetchGuard.isCurrent(requestId)) return;
      console.error(error);
    } finally {
      if (fetchGuard.isCurrent(requestId)) setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [startDate, endDate, selectedBarangs]);

  const resolveStoreLabel = (idEcom: number) => {
    if (idEcom === 0) return 'Offline';
    return ecommerceList.find((el) => el.id == idEcom)?.name || `Toko #${idEcom}`;
  };

  const resolveSingleSeriesLabel = (seriesKey: string, forceBundling?: boolean) => {
    const isExplicitBundling = forceBundling ?? seriesKey.startsWith('bundling:');
    const rawSku = seriesKey.startsWith('bundling:') ? seriesKey.slice('bundling:'.length) : seriesKey;

    if (!isExplicitBundling) {
      const ecerMatch =
        dataEcer.find((d) => d.sku == rawSku) ||
        dataOfflineEcer.find((d) => d.sku == rawSku);
      if (ecerMatch?.nama) return ecerMatch.nama;
    }

    const bundlingMatch =
      dataBundling.find((d) => d.sku == rawSku) ||
      dataOfflineBundling.find((d) => d.sku == rawSku);
    if (bundlingMatch?.nama) {
      return (selectedBarangs.length > 1 || forceBundling) ? `[Bundling] ${bundlingMatch.nama}` : bundlingMatch.nama;
    }

    const selectedMatch = selectedBarangs.find((b) => b.sku == rawSku);
    if (selectedMatch?.nama) {
      return selectedMatch.id_bundling && selectedBarangs.length > 1
        ? `[Bundling] ${selectedMatch.nama}`
        : selectedMatch.nama;
    }

    return rawSku;
  };

  const activeDatasets = useMemo<{ label: string; data: number[] }[]>(() => {
    if (!startDate || !endDate) return [];

    const xaxis = getDatesBetween(moment(startDate), moment(endDate));
    const combinedData = [...dataEcer, ...dataOfflineEcer];
    const combinedBundling = [...dataBundling, ...dataOfflineBundling];

    const calcBundlingQty = (bd: any, expandAllChildren: boolean): number => {
      if (expandAllChildren && Array.isArray(bd.children) && bd.children.length > 0) {
        return bd.children.reduce(
          (childAcc: number, child: any) =>
            childAcc + ((Number(bd.tot_qty) || 0) * (Number(child.qty_required) || 0)),
          0
        );
      }
      return (Number(bd.tot_qty) || 0) * (Number(bd.qty_required) || 1);
    };

    const allStoreIds = Array.from(
      new Set<number>([
        0,
        ...ecommerceList.map((e) => Number(e.id)),
        ...combinedData.map((d) => Number(d.id_ecommerce)).filter((n) => !Number.isNaN(n)),
        ...combinedBundling.map((d) => Number(d.id_ecommerce)).filter((n) => !Number.isNaN(n)),
      ])
    );

    const selectedCount = selectedBarangs.length;

    // 1. Mode "Semua Barang" (selectedCount === 0)
    if (selectedCount === 0) {
      if (currentEcommerce === 0 && !showPerStore) {
        const combinedTotals = xaxis.map((tanggal) => {
          const ecerQty = combinedData
            .filter((dt) => dt.tanggal == tanggal)
            .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0);
          const bundlingQty = combinedBundling
            .filter((bd) => bd.tanggal == tanggal)
            .reduce((sum, bd) => sum + calcBundlingQty(bd, Number(bd.id_ecommerce) === 0), 0);
          return ecerQty + bundlingQty;
        });
        return combinedTotals.some((v) => v !== 0)
          ? [{ label: 'Total Semua Toko', data: combinedTotals }]
          : [];
      }

      return allStoreIds
        .filter((storeId) => currentEcommerce === 0 || storeId === currentEcommerce)
        .map((storeId) => {
          const values = xaxis.map((tanggal) => {
            const ecerQty = combinedData
              .filter((dt) => dt.tanggal == tanggal && Number(dt.id_ecommerce) === storeId)
              .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0);
            const bundlingQty = combinedBundling
              .filter((bd) => bd.tanggal == tanggal && Number(bd.id_ecommerce) === storeId)
              .reduce((sum, bd) => sum + calcBundlingQty(bd, storeId === 0), 0);
            return ecerQty + bundlingQty;
          });
          return { label: resolveStoreLabel(storeId), data: values };
        })
        .filter((ds) => ds.data.some((v) => v !== 0));
    }

    // 2. Mode 1 Barang di tab SEMUA dengan "Tampilkan per Toko" AKTIF
    if (selectedCount === 1 && currentEcommerce === 0 && showPerStore) {
      return allStoreIds
        .map((storeId) => {
          const values = xaxis.map((tanggal) => {
            const ecerQty = combinedData
              .filter((dt) => dt.tanggal == tanggal && Number(dt.id_ecommerce) === storeId)
              .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0);
            const bundlingQty = combinedBundling
              .filter((bd) => bd.tanggal == tanggal && Number(bd.id_ecommerce) === storeId)
              .reduce((sum, bd) => sum + calcBundlingQty(bd, false), 0);
            return ecerQty + bundlingQty;
          });
          return { label: resolveStoreLabel(storeId), data: values };
        })
        .filter((ds) => ds.data.some((v) => v !== 0));
    }

    const skuUniqueEcer = getUniqueValuesByKey(combinedData, 'sku').filter(Boolean);
    const skuUniqueBundling = getUniqueValuesByKey(combinedBundling, 'sku').filter(Boolean);

    // 3. Mode Multi-Barang (selectedCount >= 2) di tab SEMUA dengan "Tampilkan per Toko" AKTIF
    if (selectedCount >= 2 && currentEcommerce === 0 && showPerStore) {
      const multiStoreDatasets: { label: string; data: number[] }[] = [];

      skuUniqueEcer.forEach((sku: string) => {
        const itemLabel = resolveSingleSeriesLabel(sku, false);
        const shortItem = itemLabel.length > 26 ? `${itemLabel.substring(0, 26)}…` : itemLabel;
        allStoreIds.forEach((storeId) => {
          const values = xaxis.map((tanggal) =>
            combinedData
              .filter((dt) => dt.tanggal == tanggal && Number(dt.id_ecommerce) === storeId && dt.sku == sku)
              .reduce((sum, dt) => sum + (Number(dt.tot_qty) || 0), 0)
          );
          if (values.some((v) => v !== 0)) {
            multiStoreDatasets.push({
              label: `${shortItem} (${resolveStoreLabel(storeId)})`,
              data: values,
            });
          }
        });
      });

      skuUniqueBundling.forEach((sku: string) => {
        const itemLabel = resolveSingleSeriesLabel(sku, true);
        const shortItem = itemLabel.length > 26 ? `${itemLabel.substring(0, 26)}…` : itemLabel;
        allStoreIds.forEach((storeId) => {
          const values = xaxis.map((tanggal) =>
            combinedBundling
              .filter((bd) => bd.tanggal == tanggal && Number(bd.id_ecommerce) === storeId && bd.sku == sku)
              .reduce((sum, bd) => sum + calcBundlingQty(bd, false), 0)
          );
          if (values.some((v) => v !== 0)) {
            multiStoreDatasets.push({
              label: `${shortItem} (${resolveStoreLabel(storeId)})`,
              data: values,
            });
          }
        });
      });

      return multiStoreDatasets;
    }

    // 4. Default: Garis digabung per SKU (tab SEMUA dengan showPerStore=false, atau tab toko tertentu)
    const matchStore = (idEcom: any) =>
      currentEcommerce === 0 || Number(idEcom) === Number(currentEcommerce);

    const finalBySku: { [sku: string]: number[] } = {};
    skuUniqueEcer.forEach((sku: string) => {
      finalBySku[sku] = xaxis.map((tanggal) =>
        combinedData
          .filter((dt) => dt.tanggal == tanggal && matchStore(dt.id_ecommerce) && dt.sku == sku)
          .reduce((acc, dt) => acc + (Number(dt.tot_qty) || 0), 0)
      );
    });

    skuUniqueBundling.forEach((sku: string) => {
      const seriesKey = Object.prototype.hasOwnProperty.call(finalBySku, sku) ? `bundling:${sku}` : sku;
      finalBySku[seriesKey] = xaxis.map((tanggal) =>
        combinedBundling
          .filter((bd) => bd.tanggal == tanggal && matchStore(bd.id_ecommerce) && bd.sku == sku)
          .reduce((acc, bd) => acc + calcBundlingQty(bd, false), 0)
      );
    });

    return Object.entries(finalBySku)
      .filter(([, values]) => values.some((v) => v !== 0))
      .map(([skuKey, values]) => ({
        label: resolveSingleSeriesLabel(skuKey).substring(0, 45),
        data: values,
      }));
  }, [currentEcommerce, showPerStore, dataEcer, dataBundling, dataOfflineEcer, dataOfflineBundling, startDate, endDate, selectedBarangs, ecommerceList]);

  // Grafik hanya menampilkan MAX_CHART_SERIES garis dengan total qty terbesar
  const chartDatasets = useMemo(() => {
    if (activeDatasets.length <= MAX_CHART_SERIES) return activeDatasets;
    const sum = (ds: { data: number[] }) => ds.data.reduce((acc, v) => acc + (Number(v) || 0), 0);
    return [...activeDatasets].sort((a, b) => sum(b) - sum(a)).slice(0, MAX_CHART_SERIES);
  }, [activeDatasets]);
  const isChartTrimmed = activeDatasets.length > chartDatasets.length;

  // Top 10 barang terlaris (berdasarkan qty terjual). Hanya untuk mode "Semua Barang"; mengikuti
  // tab toko (SEMUA = semua marketplace + offline) dan rentang tanggal. Barang bundling dihitung terpisah
  // sebagai satu barang (jumlah paket), sama seperti Laba Rugi.
  const topItems = useMemo<ITopItem[]>(() => {
    if (selectedBarangs.length > 0) return [];
    const match = (r: any) => currentEcommerce === 0 || r.id_ecommerce == currentEcommerce;
    const agg = new Map<string, ITopItem>();
    const add = (rows: any[], isBundling: boolean) => {
      rows.filter(match).forEach((r) => {
        const qty = Number(r.tot_qty) || 0;
        if (qty <= 0) return;
        const key = `${isBundling ? 'b' : 'e'}:${r.sku || r.nama}`;
        const cur = agg.get(key);
        if (cur) cur.qty += qty;
        else agg.set(key, { key, nama: r.nama || r.sku || '(Tanpa nama)', sku: r.sku || '', qty, isBundling });
      });
    };
    add([...dataEcer, ...dataOfflineEcer], false);
    add([...dataBundling, ...dataOfflineBundling], true);
    return Array.from(agg.values()).sort((x, y) => y.qty - x.qty).slice(0, 10);
  }, [selectedBarangs, currentEcommerce, dataEcer, dataBundling, dataOfflineEcer, dataOfflineBundling]);

  // Ringkasan Total Qty Terjual untuk masing-masing barang yang dipilih user (termasuk yang 0 terjual)
  const selectedItemsTotals = useMemo(() => {
    if (selectedBarangs.length === 0) {
      return { items: [] as any[], grandTotalQty: 0 };
    }
    const combinedEcer = [...dataEcer, ...dataOfflineEcer];
    const combinedBundling = [...dataBundling, ...dataOfflineBundling];
    const matchEcom = (idEcom: any) =>
      currentEcommerce === 0 || Number(idEcom) === Number(currentEcommerce);

    const items = selectedBarangs.map((item, idx) => {
      const storeQtyMap = new Map<number, number>();
      const addStoreQty = (idEcom: number, qty: number) => {
        if (qty <= 0) return;
        storeQtyMap.set(idEcom, (storeQtyMap.get(idEcom) || 0) + qty);
      };

      let ecerQty = 0;
      let bundlingQty = 0;
      const isBundlingItem = Boolean(item.id_bundling && !item.id_barang);

      if (isBundlingItem) {
        for (const bd of combinedBundling) {
          if (!matchEcom(bd.id_ecommerce)) continue;
          const matched =
            bd.id != null && item.id_bundling != null
              ? Number(bd.id) === Number(item.id_bundling)
              : bd.sku == item.sku;
          if (!matched) continue;
          const q = Number(bd.tot_qty) || 0;
          bundlingQty += q;
          addStoreQty(Number(bd.id_ecommerce) || 0, q);
        }
      } else {
        for (const dt of combinedEcer) {
          if (!matchEcom(dt.id_ecommerce)) continue;
          const matched =
            dt.id != null && item.id_barang != null
              ? Number(dt.id) === Number(item.id_barang)
              : Boolean(item.sku && dt.sku == item.sku);
          if (!matched) continue;
          const q = Number(dt.tot_qty) || 0;
          ecerQty += q;
          addStoreQty(Number(dt.id_ecommerce) || 0, q);
        }

        for (const bd of combinedBundling) {
          if (!matchEcom(bd.id_ecommerce)) continue;
          if (Array.isArray(bd.children) && bd.children.length > 0) {
            if (!item.sku) continue;
            for (const child of bd.children) {
              if (child.sku == item.sku) {
                const q = (Number(bd.tot_qty) || 0) * (Number(child.qty_required) || 1);
                bundlingQty += q;
                addStoreQty(Number(bd.id_ecommerce) || 0, q);
              }
            }
          } else if (!Array.isArray(bd.children) && selectedBarangs.length === 1) {
            const q = (Number(bd.tot_qty) || 0) * (Number(bd.qty_required) || 1);
            bundlingQty += q;
            addStoreQty(Number(bd.id_ecommerce) || 0, q);
          }
        }
      }

      const totalQty = ecerQty + bundlingQty;
      const perStore = Array.from(storeQtyMap.entries())
        .filter(([, q]) => q > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([id_ecommerce, qty]) => ({
          id_ecommerce,
          storeName: resolveStoreLabel(id_ecommerce),
          qty,
        }));

      return {
        key: `${isBundlingItem ? 'b' : 'e'}:${item.id_barang || item.id_bundling || item.sku}-${idx}`,
        nama: item.nama,
        sku: item.sku || '',
        isBundlingItem,
        ecerQty,
        bundlingQty,
        totalQty,
        perStore,
      };
    });

    items.sort((a, b) => b.totalQty - a.totalQty);
    const grandTotalQty = items.reduce((sum, it) => sum + it.totalQty, 0);
    return { items, grandTotalQty };
  }, [selectedBarangs, currentEcommerce, ecommerceList, dataEcer, dataOfflineEcer, dataBundling, dataOfflineBundling]);

  // Foto produk (berdasarkan SKU) menyusul; abaikan bila daftar sudah berganti
  useEffect(() => {
    const requestId = imageGuard.begin();
    setTopImages({});
    const sourceList = selectedBarangs.length > 0 ? selectedItemsTotals.items : topItems;
    const skus = Array.from(new Set(sourceList.map((t: any) => t.sku).filter(Boolean)));
    if (skus.length === 0) return;
    ApiService.post('/get/product/images', { skus })
      .then((imgRes: any) => {
        if (!imageGuard.isCurrent(requestId)) return;
        if (imgRes && imgRes.status && imgRes.data) setTopImages(imgRes.data);
      })
      .catch(() => {
        // tanpa foto tetap tampil
      });
  }, [selectedBarangs.length, selectedItemsTotals.items, topItems, imageGuard]);

  const currentEcommerceName = currentEcommerce === 0
    ? 'Semua toko + offline'
    : (ecommerceList.find((e) => e.id === currentEcommerce)?.name || `Toko #${currentEcommerce}`);

  const onStartChange = (event: any, selectedDate?: Date) => {
    setShowStartPicker(false);
    if (selectedDate) setStartDate(selectedDate);
  };

  const onEndChange = (event: any, selectedDate?: Date) => {
    setShowEndPicker(false);
    if (selectedDate) setEndDate(selectedDate);
  };

  const handleRemoveSelectedItem = (idxToRemove: number) => {
    setSelectedBarangs((prev) => prev.filter((_, idx) => idx !== idxToRemove));
  };

  const handleExportCsv = async () => {
    try {
      setIsLoading(true);
      const xaxis = getDatesBetween(moment(startDate), moment(endDate));
      let csvContent = 'Data Penjualan\nTanggal,';

      // Header row
      activeDatasets.forEach((ds, idx) => {
        csvContent += `"${ds.label.replace(/"/g, '""')}"${idx === activeDatasets.length - 1 ? '' : ','}`;
      });
      csvContent += '\n';

      // Data rows
      xaxis.forEach((date, i) => {
        csvContent += `${date},`;
        activeDatasets.forEach((ds, idx) => {
          const val = ds.data[i] || 0;
          csvContent += `${val}${idx === activeDatasets.length - 1 ? '' : ','}`;
        });
        csvContent += '\n';
      });

      const fileUri = `${FileSystem.documentDirectory}LaporanBarang_${moment().format('YYYYMMDD')}.csv`;
      await FileSystem.writeAsStringAsync(fileUri, csvContent, { encoding: FileSystem.EncodingType.UTF8 });
      
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/csv',
          dialogTitle: 'Export Laporan Barang',
          UTI: 'public.comma-separated-values-text',
        });
      } else {
        Alert.alert('Info', 'Fitur share tidak didukung di perangkat ini');
      }
    } catch (error) {
      console.error('Error export:', error);
      Alert.alert('Gagal', 'Terjadi kesalahan saat export CSV');
    } finally {
      setIsLoading(false);
    }
  };

  // Build Chart HTML
  const generateChartHtml = () => {
    const xaxis = getDatesBetween(moment(startDate), moment(endDate));
    const datasets = chartDatasets.map((ds, idx) => {
      const color = CHART_COLORS[idx % CHART_COLORS.length];
      return {
        label: ds.label,
        data: ds.data,
        fill: false,
        borderColor: color,
        backgroundColor: color,
        tension: 0.1,
      };
    });

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0">
        <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
        <style>
          body { margin: 0; padding: 10px; background-color: #fff; font-family: sans-serif; }
          #chartContainer { position: relative; height: 95vh; width: 100vw; }
        </style>
      </head>
      <body>
        <div id="chartContainer">
          <canvas id="myChart"></canvas>
        </div>
        <script>
          const ctx = document.getElementById('myChart').getContext('2d');
          const data = {
            labels: ${JSON.stringify(xaxis)},
            datasets: ${JSON.stringify(datasets)}
          };
          new Chart(ctx, {
            type: 'line',
            data: data,
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { position: 'top', labels: { boxWidth: 12 } }
              },
              scales: {
                y: { beginAtZero: true, ticks: { precision: 0 } },
                x: { ticks: { maxRotation: 45, minRotation: 45 } }
              }
            }
          });
        </script>
      </body>
      </html>
    `;
    return htmlContent;
  };

  return (
    <View style={styles.container}>
      {/* Date Filters */}
      <View style={styles.headerFilters}>
        <View style={styles.dateRow}>
          <TouchableOpacity onPress={() => setShowStartPicker(true)} style={styles.dateBtn}>
            <Ionicons name="calendar-outline" size={16} color="#4b5563" />
            <Text style={styles.dateText}>{moment(startDate).format('DD MMM YYYY')}</Text>
          </TouchableOpacity>
          <Text style={styles.dateDivider}>-</Text>
          <TouchableOpacity onPress={() => setShowEndPicker(true)} style={styles.dateBtn}>
            <Ionicons name="calendar-outline" size={16} color="#4b5563" />
            <Text style={styles.dateText}>{moment(endDate).format('DD MMM YYYY')}</Text>
          </TouchableOpacity>
        </View>

        {showStartPicker && (
          <DateTimePicker value={startDate} mode="date" display="default" onChange={onStartChange} />
        )}
        {showEndPicker && (
          <DateTimePicker value={endDate} mode="date" display="default" onChange={onEndChange} />
        )}

        {/* Item Selection */}
        <View style={styles.itemSearchRow}>
          <TouchableOpacity
            style={styles.selectedItemBox}
            activeOpacity={0.75}
            onPress={() => setOpenBarang(true)}
          >
            <Text style={styles.selectedItemText} numberOfLines={1}>
              {selectedBarangs.length === 0
                ? 'Semua Barang (Pilih Spesifik)'
                : selectedBarangs.length === 1
                ? selectedBarangs[0].nama
                : `${selectedBarangs.length} Barang Dipilih`}
            </Text>
            {selectedBarangs.length > 0 && (
              <TouchableOpacity onPress={() => setSelectedBarangs([])} style={{ padding: 4 }}>
                <Ionicons name="close-circle" size={18} color="#9ca3af" />
              </TouchableOpacity>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.searchBtn} onPress={() => setOpenBarang(true)}>
            <Ionicons name="search" size={20} color="white" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.searchBtn, { backgroundColor: '#8b5cf6' }]} onPress={() => setOpenBundling(true)}>
            <Ionicons name="layers" size={20} color="white" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.searchBtn, { backgroundColor: '#10b981' }]} onPress={handleExportCsv}>
            <Ionicons name="download" size={20} color="white" />
          </TouchableOpacity>
        </View>

        {selectedBarangs.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.selectedChipsScroll}
            contentContainerStyle={styles.selectedChipsContainer}
          >
            {selectedBarangs.map((item, idx) => (
              <View
                key={`${item.id_barang || item.id_bundling || item.sku}-${idx}`}
                style={[
                  styles.selectedChip,
                  item.id_bundling ? styles.selectedChipBundling : null,
                ]}
              >
                <Text
                  style={[
                    styles.selectedChipText,
                    item.id_bundling ? styles.selectedChipTextBundling : null,
                  ]}
                  numberOfLines={1}
                >
                  {item.id_bundling ? `[Bundling] ${item.nama}` : item.nama}
                </Text>
                <TouchableOpacity
                  onPress={() => handleRemoveSelectedItem(idx)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons
                    name="close-circle"
                    size={16}
                    color={item.id_bundling ? '#7c3aed' : '#2563eb'}
                  />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Ecommerce Tabs */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.ecomTabs}>
          <TouchableOpacity 
            style={[styles.ecomTab, currentEcommerce === 0 && styles.ecomTabActive]}
            onPress={() => setCurrentEcommerce(0)}
          >
            <Text style={[styles.ecomTabText, currentEcommerce === 0 && styles.ecomTabTextActive]}>SEMUA</Text>
          </TouchableOpacity>
          {ecommerceList.map(ecom => (
            <TouchableOpacity 
              key={ecom.id}
              style={[styles.ecomTab, currentEcommerce === ecom.id && styles.ecomTabActive]}
              onPress={() => setCurrentEcommerce(ecom.id)}
            >
              <Text style={[styles.ecomTabText, currentEcommerce === ecom.id && styles.ecomTabTextActive]}>
                {ecom.name.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {currentEcommerce === 0 && (
          <View style={styles.perStoreBar}>
            <Text style={styles.perStoreHint}>
              {showPerStore ? 'Garis dipecah per toko' : 'Garis digabung semua toko'}
            </Text>
            <TouchableOpacity
              style={[
                styles.perStoreToggleBtn,
                showPerStore && styles.perStoreToggleBtnActive,
              ]}
              activeOpacity={0.75}
              onPress={() => setShowPerStore((prev) => !prev)}
            >
              <Ionicons
                name={showPerStore ? 'checkmark-circle' : 'storefront-outline'}
                size={15}
                color={showPerStore ? '#ffffff' : '#2563eb'}
              />
              <Text
                style={[
                  styles.perStoreToggleText,
                  showPerStore && styles.perStoreToggleTextActive,
                ]}
              >
                Tampilkan per Toko
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* Chart View */}
        <View style={[styles.chartContainer, { height: chartHeight }]}>
          {isLoading && (
            <View style={styles.loaderOverlay}>
              <ActivityIndicator size="large" color="#3b82f6" />
            </View>
          )}
          <WebView
            ref={webViewRef}
            source={{ html: generateChartHtml() }}
            style={styles.webview}
            javaScriptEnabled={true}
            scalesPageToFit={true}
            scrollEnabled={false}
            nestedScrollEnabled
          />
        </View>

        {isChartTrimmed && (
          <Text style={styles.chartTrimNote}>
            Grafik menampilkan {MAX_CHART_SERIES} teratas dari {activeDatasets.length} (berdasarkan total qty). Daftar lengkap ada di bawah.
          </Text>
        )}

        {/* Ringkasan Total Qty Terjual per Barang Terpilih */}
        {selectedBarangs.length > 0 && !isLoading && (
          <View style={styles.topCard}>
            <View style={styles.summaryHeaderRow}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.topTitle}>
                  Total Qty Terjual ({selectedItemsTotals.items.length} Barang)
                </Text>
                <Text style={styles.topSubtitle}>
                  {currentEcommerceName} · {moment(startDate).format('DD MMM YYYY')} - {moment(endDate).format('DD MMM YYYY')}
                </Text>
              </View>
              <View style={styles.grandTotalBadge}>
                <Text style={styles.grandTotalBadgeText}>
                  Total: {selectedItemsTotals.grandTotalQty.toLocaleString('id-ID')} pcs
                </Text>
              </View>
            </View>

            {selectedItemsTotals.items.map((item: any, i: number) => {
              const maxQty = selectedItemsTotals.items[0]?.totalQty || 0;
              const barPct = maxQty > 0 && item.totalQty > 0
                ? Math.max(2, (item.totalQty / maxQty) * 100)
                : 0;
              return (
                <View key={item.key} style={styles.topRow}>
                  <View style={styles.topRowMain}>
                    <Text style={styles.topRank}>{i + 1}</Text>
                    <View style={styles.topThumb}>
                      {item.sku && topImages[item.sku] ? (
                        <Image source={{ uri: cleanImageUrl(topImages[item.sku]) }} style={styles.topThumbImg} resizeMode="cover" />
                      ) : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.topName} numberOfLines={2}>
                        {item.isBundlingItem ? `[Bundling] ${item.nama}` : item.nama}
                      </Text>
                      {item.sku ? <Text style={styles.topSku}>SKU: {item.sku}</Text> : null}
                      {!item.isBundlingItem && item.bundlingQty > 0 && (
                        <Text style={styles.bundlingSplitNote}>
                          Ecer: {item.ecerQty.toLocaleString('id-ID')} + Bundling: {item.bundlingQty.toLocaleString('id-ID')}
                        </Text>
                      )}
                      {currentEcommerce === 0 && showPerStore && item.perStore.length > 0 && (
                        <View style={styles.perStorePillsRow}>
                          {item.perStore.map((st: any) => (
                            <View key={st.id_ecommerce} style={styles.perStorePill}>
                              <Text style={styles.perStorePillText}>
                                {st.storeName}: {st.qty.toLocaleString('id-ID')}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.topQty,
                        item.totalQty === 0 && { color: '#9ca3af' },
                      ]}
                    >
                      {item.totalQty.toLocaleString('id-ID')} {item.isBundlingItem ? 'paket' : 'pcs'}
                    </Text>
                  </View>
                  <View style={styles.topBarTrack}>
                    <View style={[styles.topBarFill, { width: `${barPct}%` }]} />
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* Top 10 barang terlaris (mengikuti tab toko & tanggal; hanya mode Semua Barang) */}
        {selectedBarangs.length === 0 && !isLoading && topItems.length > 0 && (
          <View style={styles.topCard}>
            <Text style={styles.topTitle}>Top 10 Barang Terlaris</Text>
            <Text style={styles.topSubtitle}>
              {currentEcommerceName} · {moment(startDate).format('DD MMM YYYY')} - {moment(endDate).format('DD MMM YYYY')}
            </Text>
            {topItems.map((t, i) => (
              <View key={t.key} style={styles.topRow}>
                <View style={styles.topRowMain}>
                  <Text style={styles.topRank}>{i + 1}</Text>
                  <View style={styles.topThumb}>
                    {t.sku && topImages[t.sku] ? (
                      <Image source={{ uri: cleanImageUrl(topImages[t.sku]) }} style={styles.topThumbImg} resizeMode="cover" />
                    ) : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.topName} numberOfLines={2}>
                      {t.nama}
                      {t.isBundling ? ' (Bundling)' : ''}
                    </Text>
                    {t.sku ? <Text style={styles.topSku}>SKU: {t.sku}</Text> : null}
                  </View>
                  <Text style={styles.topQty}>{t.qty.toLocaleString('id-ID')} pcs</Text>
                </View>
                <View style={styles.topBarTrack}>
                  <View
                    style={[
                      styles.topBarFill,
                      { width: `${topItems[0].qty > 0 ? Math.max(2, (t.qty / topItems[0].qty) * 100) : 0}%` },
                    ]}
                  />
                </View>
              </View>
            ))}
            <Text style={styles.topHint}>
              Diurutkan dari qty terjual terbanyak. Pesanan dibatalkan tidak dihitung. Barang bundling dihitung sebagai satu barang (jumlah paket).
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Modals */}
      <SearchBarangModal 
        visible={openBarang}
        onClose={() => setOpenBarang(false)}
        initialSelectedItems={selectedBarangs
          .filter((b) => Boolean(b.id_barang))
          .map((b) => ({
            id: b.id_barang as number,
            nama: b.nama,
            sku: b.sku,
          }))}
        onSelect={(items) => {
          if (items.length > 0) {
            setSelectedBarangs((prev) => [
              ...prev.filter((b) => Boolean(b.id_bundling)),
              ...items.map((item) => ({
                nama: item.nama,
                id_barang: item.id,
                sku: item.sku,
              })),
            ]);
          }
          setOpenBarang(false);
        }}
        multiSelect={true}
      />
      
      <SearchBundlingModal
        visible={openBundling}
        onClose={() => setOpenBundling(false)}
        exceptions={selectedBarangs
          .map((b) => b.id_bundling)
          .filter((id): id is number => Boolean(id))}
        onSelect={(items) => {
          if (items.length > 0) {
            setSelectedBarangs((prev) => {
              const existingBundlingIds = new Set(prev.map((b) => b.id_bundling).filter(Boolean));
              const newBundlings = items
                .filter((it) => !existingBundlingIds.has(it.id))
                .map((item) => ({
                  nama: item.nama,
                  id_bundling: item.id,
                  sku: item.sku,
                }));
              return [...prev, ...newBundlings];
            });
          }
          setOpenBundling(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  headerFilters: { padding: 12, backgroundColor: 'white', borderBottomWidth: 1, borderColor: '#e5e7eb' },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  dateBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#d1d5db', borderRadius: 6, paddingVertical: 8 },
  dateText: { marginLeft: 6, fontSize: 13, color: '#374151' },
  dateDivider: { marginHorizontal: 8, color: '#9ca3af', fontWeight: 'bold' },
  itemSearchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  selectedItemBox: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f3f4f6', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8 },
  selectedItemText: { flex: 1, fontSize: 13, color: '#374151' },
  selectedChipsScroll: { marginTop: 8 },
  selectedChipsContainer: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 4 },
  selectedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 220 },
  selectedChipBundling: { backgroundColor: '#f5f3ff', borderColor: '#ddd6fe' },
  selectedChipText: { fontSize: 12, color: '#1d4ed8', fontWeight: '500', flexShrink: 1 },
  selectedChipTextBundling: { color: '#6d28d9' },
  searchBtn: { backgroundColor: '#3b82f6', width: 40, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  ecomTabs: { backgroundColor: 'white', borderBottomWidth: 1, borderColor: '#e5e7eb', paddingHorizontal: 8 },
  ecomTab: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 2, borderColor: 'transparent' },
  ecomTabActive: { borderColor: '#3b82f6' },
  ecomTabText: { fontSize: 12, fontWeight: 'bold', color: '#6b7280' },
  ecomTabTextActive: { color: '#3b82f6' },
  perStoreBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#ffffff', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#e5e7eb' },
  perStoreHint: { fontSize: 12, color: '#6b7280' },
  perStoreToggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: '#2563eb', backgroundColor: '#ffffff' },
  perStoreToggleBtnActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  perStoreToggleText: { fontSize: 12, fontWeight: '600', color: '#2563eb' },
  perStoreToggleTextActive: { color: '#ffffff' },
  chartContainer: { height: 320, backgroundColor: 'white', position: 'relative' },
  chartTrimNote: { fontSize: 11, color: '#1d4ed8', backgroundColor: '#eff6ff', paddingHorizontal: 12, paddingVertical: 6 },
  topCard: { backgroundColor: 'white', margin: 12, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb' },
  summaryHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 },
  grandTotalBadge: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  grandTotalBadgeText: { fontSize: 12, fontWeight: '700', color: '#1d4ed8' },
  bundlingSplitNote: { fontSize: 10, color: '#7c3aed', fontWeight: '500', marginTop: 2 },
  perStorePillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  perStorePill: { backgroundColor: '#f3f4f6', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 },
  perStorePillText: { fontSize: 10, color: '#4b5563', fontWeight: '600' },
  topTitle: { fontWeight: 'bold', fontSize: 15, color: '#1f2937' },
  topSubtitle: { fontSize: 11, color: '#6b7280', marginTop: 2, marginBottom: 6 },
  topRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f3f4f6' },
  topRowMain: { flexDirection: 'row', alignItems: 'center' },
  topRank: { width: 22, fontSize: 13, color: '#9ca3af', fontWeight: '600' },
  topThumb: { width: 40, height: 40, borderRadius: 6, backgroundColor: '#f3f4f6', overflow: 'hidden', marginRight: 8 },
  topThumbImg: { width: 40, height: 40 },
  topName: { fontSize: 14, fontWeight: '600', color: '#374151' },
  topSku: { fontSize: 10, color: '#9ca3af', marginTop: 1 },
  topQty: { fontSize: 14, fontWeight: 'bold', color: '#111827', marginLeft: 8 },
  topBarTrack: { height: 6, borderRadius: 3, backgroundColor: '#e5e7eb', marginTop: 4, marginLeft: 22 + 48 },
  topBarFill: { height: 6, borderRadius: 3, backgroundColor: '#2563eb' },
  topHint: { fontSize: 11, color: '#6b7280', marginTop: 8 },
  loaderOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.7)', zIndex: 10, alignItems: 'center', justifyContent: 'center' },
  webview: { flex: 1, opacity: 0.99, overflow: 'hidden' }
});
