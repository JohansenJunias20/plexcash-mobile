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
  
  const [openBarang, setOpenBarang] = useState(false);
  const [openBundling, setOpenBundling] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Data states
  const [dataEcer, setDataEcer] = useState<any[]>([]);
  const [dataBundling, setDataBundling] = useState<any[]>([]);
  const [dataOfflineEcer, setDataOfflineEcer] = useState<any[]>([]);
  const [dataOfflineBundling, setDataOfflineBundling] = useState<any[]>([]);
  
  // Chart processed data
  const [chartDataAll, setChartDataAll] = useState<{ [id_ecommerce: number]: number[] }>({});
  const [chartDataSingle, setChartDataSingle] = useState<{ [sku: string]: number[] }>({});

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

  useEffect(() => {
    if (!startDate || !endDate) return;

    var xaxis = getDatesBetween(moment(startDate), moment(endDate));
    var combinedData = [...dataEcer, ...dataOfflineEcer];
    var combinedBundling = [...dataBundling, ...dataOfflineBundling];

    if (selectedBarangs.length > 0) {
      // Specific item(s) view (1 atau banyak barang):
      // Tab SEMUA (currentEcommerce === 0) menjumlahkan penjualan semua toko + offline per SKU.
      // Tab toko tertentu memfilter berdasarkan id_ecommerce toko tersebut.
      if (currentEcommerce !== null) {
        const matchStore = (idEcom: any) =>
          currentEcommerce === 0 || Number(idEcom) === Number(currentEcommerce);

        const sku_unique_ecer = getUniqueValuesByKey(combinedData, "sku").filter(Boolean);
        const sku_unique_bundling = getUniqueValuesByKey(combinedBundling, "sku").filter(Boolean);

        const final: { [sku: string]: number[] } = {};

        sku_unique_ecer.forEach((sku: string) => {
          final[sku] = xaxis.map((tanggal) =>
            combinedData
              .filter((dt) => dt.tanggal == tanggal && matchStore(dt.id_ecommerce) && dt.sku == sku)
              .reduce((acc, dt) => acc + (Number(dt.tot_qty) || 0), 0)
          );
        });

        sku_unique_bundling.forEach((sku: string) => {
          const seriesKey = Object.prototype.hasOwnProperty.call(final, sku) ? `bundling:${sku}` : sku;
          final[seriesKey] = xaxis.map((tanggal) =>
            combinedBundling
              .filter((bd) => bd.tanggal == tanggal && matchStore(bd.id_ecommerce) && bd.sku == sku)
              .reduce((acc, bd) => acc + ((Number(bd.tot_qty) || 0) * (Number(bd.qty_required) || 1)), 0)
          );
        });

        setChartDataAll({});
        setChartDataSingle(final);
      }
    } else {
      // All items grouped by Ecommerce
      var finalAll = xaxis.reduce((a, b) => {
        if (!a[0]) a[0] = [];
        // Mode semua barang: satu tanggal punya banyak baris (satu per barang), jadi dijumlahkan semua
        var find_offline_qty = combinedData
          .filter(dt => dt.tanggal == b && dt.id_ecommerce == 0)
          .reduce((acc, dt) => acc + (Number(dt.tot_qty) || 0), 0);
        var finds2_offline = combinedBundling.filter(dt => dt.tanggal == b && dt.id_ecommerce == 0);

        a[0].push(find_offline_qty);
        var len_offline = a[0].length;
        if (finds2_offline.length) {
          a[0][len_offline - 1] += finds2_offline.reduce((acc, bd) => {
            if (bd.children) return acc + bd.children.reduce((childAcc: any, child: any) => childAcc + (bd.tot_qty * child.qty_required), 0);
            return acc + (bd.tot_qty * (bd.qty_required || 0));
          }, 0);
        }

        for (let i = 0; i < ecommerceList.length; i++) {
          const elist = ecommerceList[i];
          var find_qty = combinedData
            .filter(dt => dt.tanggal == b && dt.id_ecommerce == elist.id)
            .reduce((acc, dt) => acc + (Number(dt.tot_qty) || 0), 0);
          var finds2 = combinedBundling.filter(dt => dt.tanggal == b && dt.id_ecommerce == elist.id);

          if (!a[elist.id]) a[elist.id] = [];
          a[elist.id].push(find_qty);
          
          var len = a[elist.id].length;
          if (finds2.length) {
            a[elist.id][len - 1] += finds2.reduce((acc, bd) => acc + (bd.tot_qty * (bd.qty_required || 1)), 0);
          }
        }
        return a;
      }, {} as { [id_ecommerce: number]: number[] });

      setChartDataAll(finalAll);
      setChartDataSingle({});
    }
  }, [currentEcommerce, dataEcer, dataBundling, dataOfflineEcer, dataOfflineBundling, startDate, endDate, selectedBarangs, ecommerceList]);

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

  // Foto produk (berdasarkan SKU) menyusul; abaikan bila peringkat sudah berganti
  useEffect(() => {
    const requestId = imageGuard.begin();
    setTopImages({});
    const skus = topItems.map((t) => t.sku).filter(Boolean);
    if (skus.length === 0) return;
    ApiService.post('/get/product/images', { skus })
      .then((imgRes: any) => {
        if (!imageGuard.isCurrent(requestId)) return;
        if (imgRes && imgRes.status && imgRes.data) setTopImages(imgRes.data);
      })
      .catch(() => {
        // tanpa foto tetap tampil
      });
  }, [topItems, imageGuard]);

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

  const resolveSingleSeriesLabel = (seriesKey: string) => {
    const isExplicitBundling = seriesKey.startsWith('bundling:');
    const rawSku = isExplicitBundling ? seriesKey.slice('bundling:'.length) : seriesKey;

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
      return selectedBarangs.length > 1 ? `[Bundling] ${bundlingMatch.nama}` : bundlingMatch.nama;
    }

    const selectedMatch = selectedBarangs.find((b) => b.sku == rawSku);
    if (selectedMatch?.nama) {
      return selectedMatch.id_bundling && selectedBarangs.length > 1
        ? `[Bundling] ${selectedMatch.nama}`
        : selectedMatch.nama;
    }

    return rawSku;
  };

  const handleExportCsv = async () => {
    try {
      setIsLoading(true);
      const xaxis = getDatesBetween(moment(startDate), moment(endDate));
      let csvContent = 'Data Penjualan\nTanggal,';
      
      const isSpecificItems = selectedBarangs.length > 0;
      const dataToIterate = isSpecificItems ? chartDataSingle : chartDataAll;
      const seriesKeys = Object.keys(dataToIterate);
      
      // Header row
      seriesKeys.forEach((key, idx) => {
        let label = key;
        if (!isSpecificItems) {
          const id_ecom = parseInt(key);
          label = id_ecom === 0 ? "Offline" : (ecommerceList.find(e => e.id === id_ecom)?.name || `ID ${id_ecom}`);
        } else {
          label = resolveSingleSeriesLabel(key);
        }
        csvContent += `"${label.replace(/"/g, '""')}"${idx === seriesKeys.length - 1 ? '' : ','}`;
      });
      csvContent += '\n';

      // Data rows
      xaxis.forEach((date, i) => {
        csvContent += `${date},`;
        seriesKeys.forEach((key, idx) => {
          const val = dataToIterate[key as any][i] || 0;
          csvContent += `${val}${idx === seriesKeys.length - 1 ? '' : ','}`;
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
    let datasets: any[] = [];
    
    if (Object.keys(chartDataAll).length > 0) {
      datasets = Object.entries(chartDataAll)
        .filter(([id_ecommerce, values]) => values.some(v => v !== 0) && (currentEcommerce === 0 || currentEcommerce === parseInt(id_ecommerce)))
        .map(([id_ecommerce, values], idx) => {
          const id_ecom = parseInt(id_ecommerce);
          const label = id_ecom === 0 ? "Offline" : (ecommerceList.find(el => el.id == id_ecom)?.name || `ID ${id_ecom}`);
          const color = CHART_COLORS[idx % CHART_COLORS.length];
          return {
            label,
            data: values,
            fill: false,
            borderColor: color,
            backgroundColor: color,
            tension: 0.1
          };
      });
    } else if (Object.keys(chartDataSingle).length > 0) {
      datasets = Object.entries(chartDataSingle)
        .filter(([sku, values]) => values.some(v => v !== 0))
        .map(([sku, values], idx) => {
          const name = resolveSingleSeriesLabel(sku);
          const color = CHART_COLORS[idx % CHART_COLORS.length];
          return {
            label: name.substring(0, 45),
            data: values,
            fill: false,
            borderColor: color,
            backgroundColor: color,
            tension: 0.1
          };
      });
    }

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
  chartContainer: { height: 320, backgroundColor: 'white', position: 'relative' },
  topCard: { backgroundColor: 'white', margin: 12, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: '#e5e7eb' },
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
