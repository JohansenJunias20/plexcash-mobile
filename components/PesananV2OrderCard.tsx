import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, Modal, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import { useAccess } from '../context/AccessContext';
import { API_BASE_URL } from '../services/api';
import { getTokenAuth } from '../services/token';
import { showMessage } from 'react-native-flash-message';
import { sendPaymentReminder } from '../services/ecommerce/paymentReminderService';
import { SUPPORTED_CANCEL_PLATFORMS } from '../services/ecommerce/orderService';
import * as Clipboard from 'expo-clipboard';

const C = {
  primary: '#D97706',
  primaryDark: '#B45309',
  primaryLight: '#FFFBEB',
  primaryBorder: '#FDE68A',
};

const getStatusColor = (status: string) => {
    switch ((status || '').toUpperCase()) {
        case 'BELUM DIBAYAR': return '#F59E0B';
        case 'PESANAN BARU': return '#3B82F6';
        case 'DIPROSES': return '#8B5CF6';
        case 'PERJALANAN': return '#06B6D4';
        case 'SAMPAI TUJUAN': return '#10B981';
        case 'SELESAI': return '#059669';
        case 'PEMBATALAN': case 'DIBATALKAN': return '#EF4444';
        case 'PENGIRIMAN GAGAL': return '#DC2626';
        case 'DIRETUR': case 'TELAH DIRETUR': return '#F97316';
        default: return '#6B7280';
    }
};

// Menerjemahkan siapa yang membatalkan pesanan (dari data marketplace) ke label Bahasa Indonesia
const translateCancelBy = (cancelBy?: string | null): string => {
    switch ((cancelBy || '').toLowerCase()) {
        case 'buyer': return 'Pembeli';
        case 'seller': return 'Penjual';
        case 'system': return 'Sistem Marketplace';
        default: return 'Tidak Diketahui';
    }
};

// Menerjemahkan kode/teks alasan pembatalan mentah dari marketplace ke Bahasa Indonesia yang mudah dipahami
const translateCancelReason = (cancelReason?: string | null): string | null => {
    if (!cancelReason) return null;
    const map: Record<string, string> = {
        'OUT_OF_STOCK': 'Stok barang habis',
        'CUSTOMER_REQUEST': 'Permintaan pembeli',
        'UNDELIVERABLE_AREA': 'Area tidak terjangkau kurir',
        'COD_NOT_SUPPORTED': 'COD tidak didukung di area ini',
        'Unpaid Order': 'Pesanan tidak dibayar (kadaluarsa)',
        'Failed Delivery': 'Gagal pengiriman',
        'Package delivery failed': 'Gagal pengiriman',
        'Pengiriman paket gagal': 'Gagal pengiriman',
        'Package lost': 'Paket hilang',
        'Paket hilang': 'Paket hilang',
    };
    return map[cancelReason] || cancelReason;
};

const PLATFORM_LOGO: any = {
    shopee: { bg: '#FFF7ED', color: '#EA580C', border: '#FDBA74' },
    tokopedia: { bg: '#ECFDF5', color: '#059669', border: '#A7F3D0' },
    tiktok: { bg: '#F0F9FF', color: '#0369A1', border: '#7DD3FC' },
    lazada: { bg: '#F5F3FF', color: '#7C3AED', border: '#C4B5FD' },
    blibli: { bg: '#EFF6FF', color: '#2563EB', border: '#93C5FD' },
};

interface Props {
  order: any;
  isSelected?: boolean;
  onToggleSelect?: () => void;
  onPress: () => void;
  isUnpaidTab?: boolean;
  isPesananBaruTab?: boolean;
  isReminded?: boolean;
  onOpenTemplateSetting?: () => void;
  onReminderSuccess?: (orderSn: string) => void;
  onAcceptOrder?: (order: any) => void;
  isAccepting?: boolean;
  scheduledInfo?: { scheduled_at: string; delay_minutes: number; status?: string };
  onCancelSchedule?: (order: any) => void;
  onRejectOrder?: (order: any) => void;
  hideCheckbox?: boolean;
  hideActions?: boolean;
  showItemPrice?: boolean;
  highlightSkus?: string[];
}

export default function PesananV2OrderCard({
  order,
  isSelected = false,
  onToggleSelect,
  onPress,
  isUnpaidTab = false,
  isPesananBaruTab = false,
  isReminded = false,
  onOpenTemplateSetting,
  onReminderSuccess,
  onAcceptOrder,
  isAccepting = false,
  scheduledInfo,
  onCancelSchedule,
  onRejectOrder,
  hideCheckbox = false,
  hideActions = false,
  showItemPrice = false,
  highlightSkus,
}: Props) {
  const { access } = useAccess();
  const [showHpp, setShowHpp] = useState(false);
  const [resolvedItems, setResolvedItems] = useState<any[]>(order.items || []);
  const [loadingHpp, setLoadingHpp] = useState(false);
  const [biayaShopee, setBiayaShopee] = useState<{
    commission_fee: number;
    service_fee: number;
    seller_order_processing_fee: number;
  } | null>(null);
  const [biayaShopeeChecked, setBiayaShopeeChecked] = useState(false);
  const [reminderLoading, setReminderLoading] = useState(false);
  const [localReminded, setLocalReminded] = useState(isReminded);

  useEffect(() => {
    setLocalReminded(isReminded);
  }, [isReminded]);

  useEffect(() => {
    setResolvedItems(order.items || []);
  }, [order.items]);

  const handleShowHpp = async () => {
    setShowHpp(true);

    const isShopeeOrder = (order.platform || '').toLowerCase() === 'shopee';
    // Check if we need to resolve HPP (i.e. if any item has HPP = 0 or undefined)
    const itemsToResolve = (order.items || []).filter((item: any) => !item.hpp || Number(item.hpp) === 0);
    const needsHppResolve = itemsToResolve.length > 0;
    const needsBiayaFetch = isShopeeOrder && !biayaShopeeChecked;

    if (!needsHppResolve && !needsBiayaFetch) {
      setResolvedItems(order.items || []);
      return;
    }

    setLoadingHpp(true);
    try {
      const token = await getTokenAuth();
      if (!token) return;

      // Rincian biaya asli (komisi, biaya layanan, biaya proses pesanan) dari Shopee.
      // Tersedia begitu pesanan sudah dibayar, tidak perlu menunggu status selesai.
      const biayaPromise = needsBiayaFetch
        ? (async () => {
            try {
              const url = `${API_BASE_URL}/get/ecommerce/order/biaya?id=${order.id_online}&id_ecommerce=${order.ecommerce_id}`;
              const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
              const data = await res.json();
              if (data.status && data.data) {
                setBiayaShopee({
                  commission_fee: Number(data.data.commission_fee || 0),
                  service_fee: Number(data.data.service_fee || 0),
                  seller_order_processing_fee: Number(data.data.seller_order_processing_fee || 0),
                });
              }
            } catch (err) {
              console.warn('Failed to fetch biaya shopee:', err);
            } finally {
              setBiayaShopeeChecked(true);
            }
          })()
        : Promise.resolve();

      const hppPromise = needsHppResolve
        ? Promise.all(
        (order.items || []).map(async (item: any) => {
          // If already has hpp, use it
          const currentHpp = Number(item.hpp || item.hargabeli || 0);
          if (currentHpp > 0) {
            return {
              ...item,
              hpp: currentHpp
            };
          }

          let hpp = 0;

          // 1. Try search by SKU first
          if (item.sku && item.sku !== '-') {
            try {
              const qs = new URLSearchParams();
              qs.set('start', '0');
              qs.set('end', '1');
              qs.set('sku', item.sku);
              qs.set('nama', '');

              const url = `${API_BASE_URL}/get/masterbarang/search?${qs.toString()}`;
              const res = await fetch(url, {
                headers: { Authorization: `Bearer ${token}` }
              });
              const data = await res.json();
              if (data.status && data.data && data.data.length > 0) {
                hpp = Number(data.data[0].hargabeli || data.data[0].hpp || 0);
              }
            } catch (err) {
              console.warn(`Failed to search masterbarang by SKU (${item.sku}) for hpp:`, err);
            }
          }

          // 2. Try by online ID if still 0
          if (hpp === 0 && item.id_online) {
            try {
              const url = `${API_BASE_URL}/get/masterbarang?id_online=${item.id_online}&id_ecommerce=${order.ecommerce_id}`;
              const res = await fetch(url, {
                headers: { Authorization: `Bearer ${token}` }
              });
              const data = await res.json();
              if (data.status && data.data && data.data.length > 0) {
                hpp = Number(data.data[0].hargabeli || data.data[0].hpp || 0);
              }
            } catch (err) {
              console.warn(`Failed to fetch masterbarang by online ID (${item.id_online}) for hpp:`, err);
            }
          }

          // 3. Try bundling if still 0
          if (hpp === 0 && item.id_online) {
            try {
              const url = `${API_BASE_URL}/get/bundling?id_online=${item.id_online}&id_ecommerce=${order.ecommerce_id}`;
              const res = await fetch(url, {
                headers: { Authorization: `Bearer ${token}` }
              });
              const data = await res.json();
              if (data.status && data.data && data.data.length > 0) {
                hpp = Number(data.data[0].hargabeli || data.data[0].hpp || 0);
              }
            } catch (err) {
              console.warn(`Failed to fetch bundling by online ID (${item.id_online}) for hpp:`, err);
            }
          }

          return {
            ...item,
            hpp: hpp
          };
        })
      )
        : Promise.resolve(order.items || []);

      const [updatedItems] = await Promise.all([hppPromise, biayaPromise]);

      setResolvedItems(updatedItems);
    } catch (error) {
      console.warn('Error resolving HPP:', error);
      setResolvedItems(order.items || []);
    } finally {
      setLoadingHpp(false);
    }
  };

  const statusColor = getStatusColor(order.status);
  const platformKey = (order.platform || '').toLowerCase();
  const platformStyle = PLATFORM_LOGO[platformKey] || { bg: '#F3F4F6', color: '#4B5563', border: '#E5E7EB' };

  // HPP Logic
  const allItems = resolvedItems;
  const hasItems = allItems.length > 0;
  const canShowHpp = !!access?.master?.show_hpp && hasItems;

  const itemsWithHpp = allItems.filter((item: any) => Number(item.hpp || item.hargabeli || 0) > 0);
  const hasPartialHpp = itemsWithHpp.length > 0 && itemsWithHpp.length < allItems.length;
  const hasNoHpp = itemsWithHpp.length === 0;

  let totalHpp = 0;
  let totalJual = 0;

  const calcItems = hasPartialHpp ? itemsWithHpp : allItems;
  calcItems.forEach((item: any) => {
    const qty = Number(item.qty || 0);
    const itemHpp = Number(item.hpp || item.hargabeli || 0);
    const itemJual = Number(item.harga_jual || item.price || item.harga || 0);
    totalHpp += itemHpp * qty;
    totalJual += itemJual * qty;
  });

  const selisih = totalJual - totalHpp;
  const marginPct = totalHpp > 0 ? (selisih / totalHpp) * 100 : 100;
  const isProfit = selisih >= 0;

  const profitText = isProfit ? `+ Rp ${selisih.toLocaleString('id-ID')}` : `- Rp ${Math.abs(selisih).toLocaleString('id-ID')}`;
  const marginText = isProfit ? `(+ ${parseFloat(marginPct.toFixed(1))}%)` : `(${parseFloat(marginPct.toFixed(1))}%)`;

  // Biaya Shopee: kalau pesanan sudah dibayar, Shopee sudah punya rincian biaya ASLI
  // (komisi + biaya layanan + biaya proses pesanan) lewat get_escrow_detail meskipun
  // pesanan belum selesai/sampai tujuan. Kalau data itu belum bisa diambil (mis. pesanan
  // belum dibayar/dibatalkan, atau baru belum sempat di-fetch), fallback ke estimasi
  // umum Shopee (20% dari harga jual + Rp1.250 biaya proses pesanan).
  const isShopee = platformKey === 'shopee';
  const biayaShopeeAsli = biayaShopee
    ? biayaShopee.commission_fee + biayaShopee.service_fee + biayaShopee.seller_order_processing_fee
    : null;
  const isBiayaAsli = biayaShopeeAsli !== null;
  const biayaShopeeFinal = isShopee ? (biayaShopeeAsli ?? (totalJual * 0.2 + 1250)) : 0;
  const estimasiLabaBersih = selisih - biayaShopeeFinal;
  const isProfitBersih = estimasiLabaBersih >= 0;
  const estimasiLabaBersihText = isProfitBersih
    ? `+ Rp ${estimasiLabaBersih.toLocaleString('id-ID')}`
    : `- Rp ${Math.abs(estimasiLabaBersih).toLocaleString('id-ID')}`;

  const isUnpaid = isUnpaidTab || (order.status || '').toUpperCase() === 'BELUM DIBAYAR';
  const isPesananBaru = isPesananBaruTab || (order.status || '').toUpperCase() === 'PESANAN BARU';

  const highlightSkuSet = new Set(
    (highlightSkus || []).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)
  );
  const rawOrderItems: any[] = Array.isArray(order.items) ? order.items : [];
  const orderedCardItems =
    showItemPrice && highlightSkuSet.size > 0
      ? [
          ...rawOrderItems.filter((it) => highlightSkuSet.has(String(it?.sku || '').trim().toLowerCase())),
          ...rawOrderItems.filter((it) => !highlightSkuSet.has(String(it?.sku || '').trim().toLowerCase())),
        ]
      : rawOrderItems;
  const maxVisibleItems = showItemPrice ? 3 : 2;

  const handleSendReminder = async () => {
    if (isReminded || localReminded || reminderLoading) return;

    const platform = (order.platform || '').toUpperCase();
    if (platform === 'TIKTOK') {
      showMessage({
        message: 'Platform Belum Mendukung',
        description: 'Platform TikTok belum menyediakan API Seller Chat untuk mengirim pesan langsung ke pembeli.',
        type: 'warning',
      });
      return;
    }

    const orderSn = order.id_online || order.order_sn || order.booking_sn || '';
    if (!orderSn) {
      showMessage({
        message: 'Nomor Pesanan Tidak Valid',
        description: 'Nomor pesanan tidak ditemukan untuk pesanan ini.',
        type: 'danger',
      });
      return;
    }

    setReminderLoading(true);
    try {
      const res = await sendPaymentReminder({
        order_id: order.id ?? order.order_id ?? 0,
        order_sn: orderSn,
        buyer_id: order.buyer_id ?? '',
        buyer_username: order.buyer_username || '',
        id_ecommerce: Number(order.ecommerce_id || order.id_ecommerce || 0),
        shop_id: String(order.shop_id || order.id_toko || ''),
        platform: platform,
        custom_message: '',
      });

      if (res.status || res.success) {
        setLocalReminded(true);
        onReminderSuccess?.(orderSn);
        showMessage({
          message: 'Pengingat Terkirim',
          description: res.message || 'Pesan pengingat pembayaran berhasil dikirim ke pembeli!',
          type: 'success',
        });
      } else {
        showMessage({
          message: 'Gagal Mengirim Pengingat',
          description: res.reason || 'Terjadi kesalahan saat mengirim pengingat pembayaran',
          type: 'danger',
        });
      }
    } catch (error: any) {
      showMessage({
        message: 'Error',
        description: error?.message || 'Gagal mengirim pengingat pembayaran',
        type: 'danger',
      });
    } finally {
      setReminderLoading(false);
    }
  };

  return (
    <View style={[styles.card, isSelected && styles.cardSelected]}>
      {/* Header */}
      <View style={styles.header}>
        {!hideCheckbox && (
          <TouchableOpacity style={styles.checkboxContainer} onPress={onToggleSelect}>
            <Ionicons
              name={isSelected ? "checkbox" : "square-outline"}
              size={22}
              color={isSelected ? C.primary : "#D1D5DB"}
            />
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.headerContent} onPress={onPress}>
          <View style={styles.rowBetween}>
            <View style={styles.platformBadgeContainer}>
              <View style={[styles.platformBadge, { backgroundColor: platformStyle.bg, borderColor: platformStyle.border }]}>
                 <Text style={[styles.platformText, { color: platformStyle.color }]}>{order.platform}</Text>
              </View>
              {/* Standard by Booking = booking Shopee yang sudah punya nomor pesanan (id_online beda dari kode booking); selain itu Kilat murni */}
              {order.isBookingOrder && (
                  order.booking_sn && order.id_online && String(order.id_online) !== String(order.booking_sn) ? (
                    <View style={[styles.platformBadge, { backgroundColor: '#DBEAFE', borderColor: '#93C5FD', marginLeft: 6 }]}>
                        <Text style={[styles.platformText, { color: '#1D4ED8' }]}>STD BY BOOKING</Text>
                    </View>
                  ) : (
                    <View style={[styles.platformBadge, { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5', marginLeft: 6 }]}>
                        <Text style={[styles.platformText, { color: '#DC2626' }]}>KILAT</Text>
                    </View>
                  )
              )}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {order.packed || !!order.pack_timestamp ? (
                  <View style={[styles.miniBadge, { backgroundColor: '#D1FAE5' }]}><Text style={[styles.miniBadgeText, { color: '#065F46' }]}>SUDAH PACK</Text></View>
              ) : (
                  <View style={[styles.miniBadge, { backgroundColor: '#FEE2E2' }]}><Text style={[styles.miniBadgeText, { color: '#991B1B' }]}>BELUM PACK</Text></View>
              )}
              <Text style={[styles.statusText, { color: statusColor }]}>{order.status}</Text>
            </View>
          </View>
          <Text style={styles.ecommerceName}>{order.ecommerce_name}</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity onPress={onPress} style={styles.body}>
        {/* IDs */}
        <View style={styles.row}>
          <Ionicons name="receipt-outline" size={14} color="#6B7280" />
          <Text style={styles.idText} selectable> {order.id_online}</Text>
        </View>

        {/* Kurir & Resi */}
        <View style={styles.row}>
          <Ionicons name="cube-outline" size={14} color="#6B7280" />
          <Text style={styles.infoText}> {order.nama_kurir || '-'}</Text>
          {!!order.no_resi && (
            <TouchableOpacity
              activeOpacity={0.6}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
              style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}
              onPress={async () => {
                await Clipboard.setStringAsync(String(order.no_resi));
                showMessage({ message: 'Nomor resi disalin', type: 'success', duration: 1500 });
              }}
            >
              <Text style={styles.infoText} numberOfLines={1}> • {order.no_resi}</Text>
              <Ionicons name="copy-outline" size={14} color="#6B7280" style={{ marginLeft: 4 }} />
            </TouchableOpacity>
          )}
        </View>

        {/* Metode Pembayaran */}
        {!!order.payment_method && (
          <View style={styles.row}>
            <Ionicons name="cash-outline" size={14} color={order.payment_method === 'COD' ? '#D97706' : '#6B7280'} />
            <Text style={[styles.infoText, order.payment_method === 'COD' && styles.codText]}> {order.payment_method}</Text>
          </View>
        )}

        {/* User */}
        <View style={styles.row}>
          <Ionicons name="person-outline" size={14} color="#6B7280" />
          <Text style={styles.infoText}> {order.buyer_username || '-'} {order.buyer_city ? `• ${order.buyer_city}` : ''}</Text>
        </View>

        {/* Date */}
        <View style={styles.row}>
          <Ionicons name="time-outline" size={14} color="#6B7280" />
          <Text style={styles.infoText}> {order.tanggal_order ? moment(order.tanggal_order).format('DD/MM/YYYY HH:mm') : '-'}</Text>
        </View>

        {/* Dibatalkan oleh — agar penjual tahu apakah pembatalan dari pembeli, penjual, atau sistem marketplace */}
        {order.status === 'DIBATALKAN' && (
          <View style={styles.row}>
            <Ionicons name="close-circle-outline" size={14} color="#B91C1C" />
            <Text style={[styles.infoText, { color: '#B91C1C', fontWeight: '600' }]}>
              {' '}Dibatalkan oleh: {translateCancelBy(order.cancel_by)}
              {translateCancelReason(order.cancel_reason) ? ` (${translateCancelReason(order.cancel_reason)})` : ''}
            </Text>
          </View>
        )}

        {/* Print Date */}
        {(order.print_timestamp || order.print) && (
          <View style={styles.row}>
            <Ionicons name="print-outline" size={14} color="#6B7280" />
            <Text style={styles.infoText}>
              {' '}
              {order.print_timestamp 
                ? moment(order.print_timestamp).format('DD/MM/YYYY HH:mm')
                : 'Sudah Dicetak (Tanggal tidak tersedia)'}
              {(() => {
                // Akun pencetak cetakan terakhir (field baru, bisa kosong untuk cetakan lama / server lama)
                const daftar = Array.isArray(order.print_oleh) ? order.print_oleh : [];
                const oleh = String(daftar[daftar.length - 1] || '').split('@')[0];
                return oleh ? ` · oleh ${oleh}` : '';
              })()}
            </Text>
          </View>
        )}

        {/* Items Summary */}
        <View style={styles.itemsBox}>
            {orderedCardItems.slice(0, maxVisibleItems).map((item: any, idx: number) => {
                if (!showItemPrice) {
                    return (
                        <Text key={idx} style={styles.itemText} numberOfLines={1}>
                            {item.qty}x {item.sku || '-'} - {item.nama}
                        </Text>
                    );
                }
                const isHighlighted = highlightSkuSet.has(String(item?.sku || '').trim().toLowerCase());
                const unitPrice = Math.round(Number(item.harga_jual ?? item.price ?? 0));
                return (
                    <View key={idx} style={styles.itemPriceRow}>
                        <Text
                            style={[
                                styles.itemText,
                                { flex: 1, marginBottom: 0, marginRight: 8 },
                                isHighlighted && { color: '#1D4ED8', fontWeight: '600' },
                            ]}
                            numberOfLines={1}
                        >
                            {item.qty}x {item.sku || '-'} - {item.nama}
                        </Text>
                        <Text style={[styles.itemPriceText, isHighlighted && { color: '#1D4ED8' }]}>
                            @ Rp {unitPrice.toLocaleString('id-ID')}
                        </Text>
                    </View>
                );
            })}
            {orderedCardItems.length > maxVisibleItems && (
                <Text style={styles.itemMoreText}>+ {orderedCardItems.length - maxVisibleItems} produk lainnya</Text>
            )}
        </View>

        {/* Footer info (Badges & Total) */}
        <View style={styles.footer}>
            <View style={styles.badgesRow}>
                {order.has_penjualan && <View style={[styles.miniBadge, { backgroundColor: '#D1FAE5' }]}><Text style={[styles.miniBadgeText, { color: '#065F46' }]}>DIBUAT</Text></View>}
                {(order.print || !!order.print_timestamp) && <View style={[styles.miniBadge, { backgroundColor: '#E0E7FF' }]}><Text style={[styles.miniBadgeText, { color: '#3730A3' }]}>PRINTED</Text></View>}
                {order.scanned || !!order.scan_timestamp ? (
                    <View style={[styles.miniBadge, { backgroundColor: '#D1FAE5' }]}><Text style={[styles.miniBadgeText, { color: '#065F46' }]}>SUDAH SCAN</Text></View>
                ) : (
                    <View style={[styles.miniBadge, { backgroundColor: '#FEE2E2' }]}><Text style={[styles.miniBadgeText, { color: '#991B1B' }]}>BELUM SCAN</Text></View>
                )}
                {(order.has_retur || order.retur || order.isReturned) && (
                    <View style={[styles.miniBadge, { backgroundColor: '#FFEDD5' }]}><Text style={[styles.miniBadgeText, { color: '#C2410C' }]}>{order.retur_status === 'pending' ? 'RETUR MENUNGGU' : order.retur_status === 'rejected' ? 'RETUR DITOLAK' : 'SUDAH RETUR'}</Text></View>
                )}
                {scheduledInfo && scheduledInfo.status === 'PENDING' && (
                    <View style={[styles.miniBadge, { backgroundColor: '#E0F2FE', borderColor: '#BAE6FD', borderWidth: 1 }]}>
                        <Text style={[styles.miniBadgeText, { color: '#0369A1' }]}>
                            ⏱️ TERJADWAL PK {moment(scheduledInfo.scheduled_at).format('HH:mm')}
                        </Text>
                    </View>
                )}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.totalText}>Rp {(order.total_harga || 0).toLocaleString('id-ID')}</Text>
                {canShowHpp && (
                    <TouchableOpacity 
                        onPress={handleShowHpp} 
                        style={{ marginLeft: 8 }}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                        <Ionicons name="bar-chart" size={18} color="#10B981" />
                    </TouchableOpacity>
                )}
            </View>
        </View>
      </TouchableOpacity>

      {/* Payment Reminder Action Bar */}
      {!hideActions && isUnpaid && (
        <View style={styles.reminderBar}>
          <TouchableOpacity
            style={[
              styles.reminderButton,
              (isReminded || localReminded) && styles.reminderButtonSuccess,
              (reminderLoading || isReminded || localReminded) && styles.reminderButtonDisabled,
            ]}
            onPress={handleSendReminder}
            disabled={reminderLoading || isReminded || localReminded}
            activeOpacity={0.8}
          >
            {reminderLoading ? (
              <ActivityIndicator size="small" color="#FFF" style={styles.reminderIcon} />
            ) : (isReminded || localReminded) ? (
              <Ionicons name="checkmark-circle" size={16} color="#FFF" style={styles.reminderIcon} />
            ) : (
              <Ionicons name="notifications" size={16} color="#FFF" style={styles.reminderIcon} />
            )}
            <Text style={styles.reminderButtonText}>
              {reminderLoading
                ? 'Mengirim...'
                : (isReminded || localReminded)
                ? 'Pengingat Terkirim'
                : 'Ingatkan Pembayaran'}
            </Text>
          </TouchableOpacity>

          {onOpenTemplateSetting && (
            <TouchableOpacity
              style={styles.settingTemplateButton}
              onPress={onOpenTemplateSetting}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="settings-outline" size={18} color="#D97706" />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Terima Pesanan Action Bar */}
      {!hideActions && isPesananBaru && onAcceptOrder && (
        <View style={[styles.acceptOrderBar, scheduledInfo?.status === 'PENDING' && { backgroundColor: '#F0F9FF', borderTopColor: '#BAE6FD' }]}>
          {scheduledInfo?.status === 'PENDING' ? (
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="time-outline" size={16} color="#0284C7" style={{ marginRight: 4 }} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0369A1' }}>
                    Diterima pk {moment(scheduledInfo.scheduled_at).format('HH:mm')}
                  </Text>
                </View>
                <Text style={{ fontSize: 10, color: '#64748B' }}>
                  ({scheduledInfo.delay_minutes}m lagi otomatis)
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {onCancelSchedule && (
                  <TouchableOpacity
                    style={[styles.acceptOrderButton, { backgroundColor: '#EF4444', flex: 0, paddingHorizontal: 10, paddingVertical: 6 }]}
                    onPress={() => onCancelSchedule(order)}
                  >
                    <Text style={[styles.acceptOrderButtonText, { fontSize: 11 }]}>Batal</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.acceptOrderButton, { backgroundColor: '#0284C7', flex: 0, paddingHorizontal: 10, paddingVertical: 6 }]}
                  onPress={() => onAcceptOrder(order)}
                  disabled={isAccepting}
                >
                  <Text style={[styles.acceptOrderButtonText, { fontSize: 11 }]}>
                    {isAccepting ? '...' : 'Terima Skrg'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={[
                styles.acceptOrderButton,
                isAccepting && styles.acceptOrderButtonDisabled,
              ]}
              onPress={() => onAcceptOrder(order)}
              disabled={isAccepting}
              activeOpacity={0.8}
            >
              {isAccepting ? (
                <ActivityIndicator size="small" color="#FFF" style={styles.actionIcon} />
              ) : (
                <Ionicons name="checkmark-circle-outline" size={18} color="#FFF" style={styles.actionIcon} />
              )}
              <Text style={styles.acceptOrderButtonText}>
                {isAccepting ? 'Memproses...' : 'Terima Pesanan'}
              </Text>
            </TouchableOpacity>
          )}
          {/* Tolak Pesanan — hanya Shopee/TikTok (sama dengan web); alasan dipilih di modal */}
          {onRejectOrder && scheduledInfo?.status !== 'PENDING' && SUPPORTED_CANCEL_PLATFORMS.includes(String(order.platform || order.from || '').toUpperCase()) && (
            <TouchableOpacity
              style={styles.rejectOrderButton}
              onPress={() => onRejectOrder(order)}
              disabled={isAccepting}
              activeOpacity={0.8}
            >
              <Ionicons name="close-circle-outline" size={16} color="#DC2626" style={{ marginRight: 4 }} />
              <Text style={styles.rejectOrderButtonText}>Tolak</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* HPP Modal */}
      <Modal visible={showHpp} transparent={true} animationType="fade" onRequestClose={() => setShowHpp(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowHpp(false)}>
          <TouchableOpacity activeOpacity={1} style={styles.bottomSheet}>
            <View style={styles.bsHeader}>
              <Text style={styles.bsTitle}>Rincian HPP</Text>
              <TouchableOpacity onPress={() => setShowHpp(false)}>
                <Ionicons name="close" size={24} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.bsContent} showsVerticalScrollIndicator={false}>
              {loadingHpp ? (
                <View style={{ padding: 20, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color="#D97706" />
                  <Text style={{ marginTop: 8, fontSize: 13, color: '#6B7280' }}>Memuat HPP...</Text>
                </View>
              ) : (
                allItems.map((item: any, idx: number) => {
                  const qty = Number(item.qty || 0);
                  const hppVal = Number(item.hpp || item.hargabeli || 0);
                  const hppTotal = hppVal * qty;
                  return (
                    <View key={idx} style={styles.itemRow}>
                      <Text style={styles.itemName} numberOfLines={2}>{item.nama || item.sku} × {qty}</Text>
                      {hppVal > 0 ? (
                        <Text style={styles.itemHpp}>Rp {hppTotal.toLocaleString('id-ID')}</Text>
                      ) : (
                        <Text style={styles.itemHppEmpty}>Rp 0</Text>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
            <View style={styles.bsFooter}>
              {loadingHpp ? (
                <View style={{ paddingVertical: 10, alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' }}>Menghitung...</Text>
                </View>
              ) : (
                <>
                  <View style={styles.bsFooterRow}>
                    <Text style={styles.bsFooterLabel}>Total HPP</Text>
                    <Text style={styles.bsFooterValue}>Rp {totalHpp.toLocaleString('id-ID')}</Text>
                  </View>
                  <View style={styles.bsFooterRow}>
                    <Text style={styles.bsFooterLabel}>{hasPartialHpp ? 'Est. Untung' : 'Untung'}</Text>
                    <Text style={[styles.bsFooterValue, { color: isProfit ? '#10B981' : '#EF4444' }]}>
                      {profitText} {marginText}
                    </Text>
                  </View>
                  {hasPartialHpp && (
                    <Text style={styles.warningText}>* sebagian HPP belum diisi.</Text>
                  )}
                  {isShopee && (
                    <>
                      <View style={styles.bsFooterRow}>
                        <Text style={styles.bsFooterLabel}>{isBiayaAsli ? 'Biaya Shopee' : 'Estimasi Biaya Shopee'}</Text>
                        <Text style={[styles.bsFooterValue, { color: '#EF4444' }]}>
                          - Rp {biayaShopeeFinal.toLocaleString('id-ID')}
                        </Text>
                      </View>
                      <View style={styles.bsFooterRow}>
                        <Text style={styles.bsFooterLabel}>{isBiayaAsli ? 'Untung Bersih' : 'Estimasi Untung Bersih'}</Text>
                        <Text style={[styles.bsFooterValue, { color: isProfitBersih ? '#10B981' : '#EF4444' }]}>
                          {estimasiLabaBersihText}
                        </Text>
                      </View>
                      {isBiayaAsli ? (
                        <Text style={styles.warningText}>* biaya asli dari Shopee (komisi + layanan + proses pesanan).</Text>
                      ) : (
                        <Text style={styles.warningText}>* rincian biaya asli belum tersedia, dipakai estimasi (20% + Rp1.250/pesanan).</Text>
                      )}
                    </>
                  )}
                </>
              )}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFF', borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: '#E5E7EB', overflow: 'hidden' },
  cardSelected: { borderColor: C.primary, backgroundColor: C.primaryLight },
  header: { flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  checkboxContainer: { paddingRight: 12 },
  headerContent: { flex: 1 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  platformBadgeContainer: { flexDirection: 'row', alignItems: 'center' },
  platformBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, borderWidth: 1 },
  platformText: { fontSize: 10, fontWeight: '700' },
  statusText: { fontSize: 12, fontWeight: '700' },
  ecommerceName: { fontSize: 13, color: '#4B5563', fontWeight: '500' },
  body: { padding: 12 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  idText: { fontSize: 13, fontWeight: '600', color: '#1F2937' },
  infoText: { fontSize: 13, color: '#4B5563' },
  codText: { color: '#D97706', fontWeight: '700' },
  itemsBox: { backgroundColor: '#F9FAFB', padding: 8, borderRadius: 6, marginTop: 4, marginBottom: 8 },
  itemText: { fontSize: 12, color: '#374151', marginBottom: 2 },
  itemPriceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 },
  itemPriceText: { fontSize: 12, fontWeight: '700', color: '#111827' },
  itemMoreText: { fontSize: 11, color: '#6B7280', fontStyle: 'italic', marginTop: 2 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  badgesRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1, marginRight: 8 },
  miniBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  miniBadgeText: { fontSize: 9, fontWeight: '700' },
  totalText: { fontSize: 14, fontWeight: '700', color: '#111827' },
  // Bottom Sheet / Modal styles
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  bottomSheet: { backgroundColor: '#FFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '80%', paddingBottom: 20 },
  bsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  bsTitle: { fontSize: 16, fontWeight: '700', color: '#111827' },
  bsContent: { padding: 16 },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#F9FAFB' },
  itemName: { fontSize: 13, color: '#374151', flex: 1, marginRight: 12, lineHeight: 18 },
  itemHpp: { fontSize: 13, fontWeight: '600', color: '#1F2937' },
  itemHppEmpty: { fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' },
  bsFooter: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E5E7EB', backgroundColor: '#F9FAFB' },
  bsFooterRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  bsFooterLabel: { fontSize: 14, fontWeight: '600', color: '#4B5563' },
  bsFooterValue: { fontSize: 14, fontWeight: '700', color: '#111827' },
  warningText: { fontSize: 12, color: '#D97706', fontStyle: 'italic', marginTop: 4, textAlign: 'center' },
  reminderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFBEB',
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
    gap: 8,
  },
  reminderButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F59E0B',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  reminderButtonSuccess: {
    backgroundColor: '#10B981',
    shadowColor: '#10B981',
  },
  reminderButtonDisabled: {
    opacity: 0.9,
  },
  reminderIcon: {
    marginRight: 6,
  },
  reminderButtonText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  settingTemplateButton: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptOrderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#ECFDF5',
    borderTopWidth: 1,
    borderTopColor: '#A7F3D0',
    gap: 8,
  },
  acceptOrderButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10B981',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 8,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  acceptOrderButtonDisabled: {
    opacity: 0.7,
  },
  actionIcon: {
    marginRight: 6,
  },
  acceptOrderButtonText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  rejectOrderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  rejectOrderButtonText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '700',
  },
});
