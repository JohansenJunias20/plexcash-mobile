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
import ItemTerikatInfo from './ItemTerikatInfo';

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

const translateCancelBy = (cancelBy?: string | null): string => {
  switch ((cancelBy || '').toLowerCase()) {
    case 'buyer': return 'Pembeli';
    case 'seller': return 'Penjual';
    case 'system': return 'Sistem Marketplace';
    default: return 'Tidak Diketahui';
  }
};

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

export interface PesananV2WebOrderCardProps {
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

export default function PesananV2WebOrderCard({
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
}: PesananV2WebOrderCardProps) {
  const { access } = useAccess();
  const [showHpp, setShowHpp] = useState(false);
  const [showAllItems, setShowAllItems] = useState(false);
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
              const currentHpp = Number(item.hpp || item.hargabeli || 0);
              if (currentHpp > 0) return { ...item, hpp: currentHpp };

              let hpp = 0;
              if (item.sku && item.sku !== '-') {
                try {
                  const qs = new URLSearchParams();
                  qs.set('start', '0');
                  qs.set('end', '1');
                  qs.set('sku', item.sku);
                  qs.set('nama', '');
                  const url = `${API_BASE_URL}/get/masterbarang/search?${qs.toString()}`;
                  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
                  const data = await res.json();
                  if (data.status && data.data && data.data.length > 0) {
                    hpp = Number(data.data[0].hargabeli || data.data[0].hpp || 0);
                  }
                } catch (err) {
                  console.warn(`Failed to search masterbarang by SKU (${item.sku}) for hpp:`, err);
                }
              }

              if (hpp === 0 && item.id_online) {
                try {
                  const url = `${API_BASE_URL}/get/masterbarang?id_online=${item.id_online}&id_ecommerce=${order.ecommerce_id}`;
                  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
                  const data = await res.json();
                  if (data.status && data.data && data.data.length > 0) {
                    hpp = Number(data.data[0].hargabeli || data.data[0].hpp || 0);
                  }
                } catch (err) {
                  console.warn(`Failed to fetch masterbarang by online ID (${item.id_online}) for hpp:`, err);
                }
              }

              return { ...item, hpp };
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

  // HPP Calculation
  const allItems = resolvedItems;
  const hasItems = allItems.length > 0;
  const canShowHpp = !!access?.master?.show_hpp && hasItems;

  const itemsWithHpp = allItems.filter((item: any) => Number(item.hpp || item.hargabeli || 0) > 0);
  const hasPartialHpp = itemsWithHpp.length > 0 && itemsWithHpp.length < allItems.length;
  const calcItems = hasPartialHpp ? itemsWithHpp : allItems;

  let totalHpp = 0;
  let totalJual = 0;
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

  const orderItems: any[] = Array.isArray(order.items) ? order.items : [];
  const firstItem = orderItems[0];
  const remainingCount = Math.max(0, orderItems.length - 1);

  const totalQty = order.total_items ?? orderItems.reduce((acc: number, it: any) => acc + Number(it.qty || 1), 0);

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
        platform,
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
      {/* 1. Web-Style Header Bar */}
      <View style={[styles.header, isSelected && styles.headerSelected]}>
        {/* Left colored border strip */}
        <View style={[styles.accentStrip, { backgroundColor: statusColor }]} />

        {/* Header Left: Checkbox + Status + Order Number + Chips */}
        <View style={styles.headerLeft}>
          {!hideCheckbox && (
            <TouchableOpacity style={styles.checkboxContainer} onPress={onToggleSelect}>
              <Ionicons
                name={isSelected ? 'checkbox' : 'square-outline'}
                size={20}
                color={isSelected ? C.primary : '#9CA3AF'}
              />
            </TouchableOpacity>
          )}

          <Text style={[styles.statusText, { color: statusColor }]}>{order.status}</Text>
          <View style={styles.vDivider} />

          <Text style={styles.headerLabel}>Nomor Pesanan: </Text>
          <TouchableOpacity onPress={onPress}>
            <Text style={styles.orderIdText} selectable numberOfLines={1}>
              {order.id_online}
            </Text>
          </TouchableOpacity>

          {/* Booking SN Chip */}
          {order.booking_sn && String(order.booking_sn) !== String(order.id_online) && (
            <View style={styles.bookingChip}>
              <Text style={styles.bookingChipText}>Booking: {order.booking_sn}</Text>
            </View>
          )}

          {/* Dibatalkan Oleh */}
          {order.status === 'DIBATALKAN' && (
            <View style={styles.cancelChip}>
              <Ionicons name="close-circle" size={12} color="#DC2626" style={{ marginRight: 3 }} />
              <Text style={styles.cancelChipText}>
                Dibatalkan oleh: {translateCancelBy(order.cancel_by)}
              </Text>
            </View>
          )}

          {/* Penjualan Status Chip */}
          {order.has_penjualan ? (
            <View style={styles.successChip}>
              <Ionicons name="checkmark-circle-outline" size={12} color="#059669" style={{ marginRight: 3 }} />
              <Text style={styles.successChipText}>Sudah Dibuat</Text>
            </View>
          ) : (
            <View style={styles.warningChip}>
              <Text style={styles.warningChipText}>Belum Dibuat</Text>
            </View>
          )}

          {/* Lunas Status Chip */}
          {order.lunas ? (
            <View style={styles.lunasChip}>
              <Text style={styles.lunasChipText}>Sudah Lunas</Text>
            </View>
          ) : (
            <View style={styles.unpaidChip}>
              <Text style={styles.unpaidChipText}>Belum Lunas</Text>
            </View>
          )}
        </View>

        {/* Header Right: Store Badge + Mini Badges */}
        <View style={styles.headerRight}>
          <View style={[styles.platformBadge, { backgroundColor: platformStyle.bg, borderColor: platformStyle.border }]}>
            <Text style={[styles.platformBadgeText, { color: platformStyle.color }]}>{order.platform}</Text>
          </View>
          <Text style={styles.storeNameText} numberOfLines={1}>
            {order.ecommerce_name}
          </Text>

          {order.packed || !!order.pack_timestamp ? (
            <View style={[styles.miniBadge, { backgroundColor: '#D1FAE5', borderColor: '#A7F3D0' }]}>
              <Text style={[styles.miniBadgeText, { color: '#065F46' }]}>SUDAH PACK</Text>
            </View>
          ) : (
            <View style={[styles.miniBadge, { backgroundColor: '#FEE2E2', borderColor: '#FECACA' }]}>
              <Text style={[styles.miniBadgeText, { color: '#991B1B' }]}>BELUM PACK</Text>
            </View>
          )}

          {order.print || !!order.print_timestamp ? (
            <View style={[styles.miniBadge, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
              <Text style={[styles.miniBadgeText, { color: '#1D4ED8' }]}>SUDAH CETAK</Text>
            </View>
          ) : (
            <View style={[styles.miniBadge, { backgroundColor: '#F3F4F6', borderColor: '#E5E7EB' }]}>
              <Text style={[styles.miniBadgeText, { color: '#4B5563' }]}>BELUM CETAK</Text>
            </View>
          )}
        </View>
      </View>

      {/* 2. Web-Style Multi-Column Grid Body */}
      <TouchableOpacity activeOpacity={0.9} onPress={onPress} style={styles.bodyGrid}>
        {/* Kolom 1: Produk (flex: 3.2) */}
        <View style={styles.colProduct}>
          <Text style={styles.colHeaderTitle}>Produk</Text>
          {firstItem ? (
            <View style={styles.productRow}>
              {firstItem.gambar || firstItem.image_url ? (
                <Image
                  source={{ uri: firstItem.gambar || firstItem.image_url }}
                  style={styles.productThumb}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.productThumbFallback}>
                  <Ionicons name="bag-handle-outline" size={24} color="#9CA3AF" />
                </View>
              )}
              <View style={styles.productInfo}>
                <Text style={styles.productTitle} numberOfLines={2}>
                  {firstItem.nama || firstItem.name || '-'}
                </Text>
                <Text style={styles.productSku} numberOfLines={1}>
                  SKU: {firstItem.sku || '-'}
                </Text>
                <ItemTerikatInfo terikat={firstItem.terikat} skuMarketplace={firstItem.sku} qty={firstItem.qty} />
                {(firstItem.nama_variasi || firstItem.nama_variasi2) && (
                  <Text style={styles.productVariant} numberOfLines={1}>
                    Variasi: {[firstItem.nama_variasi, firstItem.nama_variasi2].filter(Boolean).join(' / ')}
                  </Text>
                )}
                <Text style={styles.productQtyPrice}>
                  Qty: {firstItem.qty} x Rp {Math.round(Number(firstItem.harga_jual || firstItem.price || 0)).toLocaleString('id-ID')}
                </Text>
                {remainingCount > 0 && (
                  <TouchableOpacity
                    style={styles.moreItemsButton}
                    onPress={(e) => {
                      e.stopPropagation();
                      setShowAllItems(true);
                    }}
                  >
                    <Text style={styles.moreItemsText}>+ {remainingCount} produk lainnya</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <Text style={styles.emptyText}>Tidak ada item</Text>
          )}

          {/* Catatan Pembeli */}
          {!!order.reason && order.reason !== '-' && (
            <View style={styles.buyerNoteBox}>
              <Text style={styles.buyerNoteLabel}>Catatan Pembeli:</Text>
              <Text style={styles.buyerNoteText} numberOfLines={2}>
                {order.reason}
              </Text>
            </View>
          )}
        </View>

        {/* Kolom 2: Total Qty (flex: 0.9) */}
        <View style={styles.colQty}>
          <Text style={styles.colHeaderTitle}>Total Qty</Text>
          <Text style={styles.qtyValueText}>{totalQty}</Text>
        </View>

        {/* Kolom 3: Total Harga & HPP (flex: 2) */}
        <View style={styles.colPrice}>
          <Text style={styles.colHeaderTitle}>Total Harga</Text>
          <View style={styles.priceRow}>
            <Text style={styles.priceValueText}>
              Rp {Math.round(Number(order.total_harga || 0)).toLocaleString('id-ID')}
            </Text>
            {canShowHpp && (
              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  handleShowHpp();
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.hppInfoButton}
              >
                <Ionicons name="information-circle-outline" size={16} color="#059669" />
              </TouchableOpacity>
            )}
          </View>

          {/* Payment Method Badge */}
          {!!order.payment_method && (
            <View style={[styles.paymentBadge, order.payment_method === 'COD' && styles.paymentBadgeCod]}>
              <Text style={[styles.paymentBadgeText, order.payment_method === 'COD' && styles.paymentBadgeTextCod]}>
                {order.payment_method}
              </Text>
            </View>
          )}
        </View>

        {/* Kolom 4: Alamat & Pembeli (flex: 2.2) */}
        <View style={styles.colAddress}>
          <Text style={styles.colHeaderTitle}>Alamat / Pembeli</Text>
          <Text style={styles.buyerUsernameText} numberOfLines={1}>
            {order.buyer_username || '-'}
          </Text>
          <Text style={styles.buyerCityText} numberOfLines={2}>
            {order.buyer_city || '-'}
          </Text>
        </View>

        {/* Kolom 5: Tanggal & Catatan (flex: 1.8) */}
        <View style={styles.colDate}>
          <Text style={styles.colHeaderTitle}>Tanggal Pesanan</Text>
          <Text style={styles.dateValueText}>
            {order.tanggal_order ? moment(order.tanggal_order).format('DD-MM-YYYY, HH:mm') : '-'}
          </Text>
          {order.print_timestamp && (
            <Text style={styles.subDateText}>
              Cetak: {moment(order.print_timestamp).format('DD/MM HH:mm')}
              {(() => {
                // Akun pencetak cetakan terakhir (field baru, bisa kosong untuk cetakan lama / server lama)
                const daftar = Array.isArray(order.print_oleh) ? order.print_oleh : [];
                const oleh = String(daftar[daftar.length - 1] || '').split('@')[0];
                return oleh ? ` · ${oleh}` : '';
              })()}
            </Text>
          )}
        </View>

        {/* Kolom 6: Kurir & Resi (flex: 2) */}
        <View style={styles.colCourier}>
          <Text style={styles.colHeaderTitle}>Kurir</Text>
          <Text style={styles.courierNameText} numberOfLines={1}>
            {order.nama_kurir || '-'}
          </Text>

          <Text style={[styles.colHeaderTitle, { marginTop: 6 }]}>Nomor Resi</Text>
          {order.no_resi ? (
            <TouchableOpacity
              activeOpacity={0.7}
              style={styles.resiCopyRow}
              onPress={async (e) => {
                e.stopPropagation();
                await Clipboard.setStringAsync(String(order.no_resi));
                showMessage({ message: 'Nomor resi disalin ke clipboard', type: 'success', duration: 1500 });
              }}
            >
              <Text style={styles.resiText} numberOfLines={1}>
                {order.no_resi}
              </Text>
              <Ionicons name="copy-outline" size={13} color="#2563EB" style={{ marginLeft: 4 }} />
            </TouchableOpacity>
          ) : (
            <Text style={styles.emptyResiText}>-</Text>
          )}
        </View>
      </TouchableOpacity>

      {/* 3. Web-Style Card Footer with Quick Action Buttons */}
      {!hideActions && (
        <View style={styles.footerBar}>
          <View style={styles.footerLeftActions}>
            <TouchableOpacity style={styles.footerBtn} onPress={onPress}>
              <Ionicons name="receipt-outline" size={15} color="#374151" style={{ marginRight: 5 }} />
              <Text style={styles.footerBtnText}>Detail Pesanan</Text>
            </TouchableOpacity>

            {/* Tombol Ingatkan Pembeli (Tab Belum Dibayar) */}
            {isUnpaid && (
              <TouchableOpacity
                style={[styles.footerBtn, styles.footerBtnAmber]}
                onPress={handleSendReminder}
                disabled={isReminded || localReminded || reminderLoading}
              >
                {reminderLoading ? (
                  <ActivityIndicator size="small" color="#FFF" style={{ marginRight: 5 }} />
                ) : (
                  <Ionicons name="notifications-outline" size={15} color="#FFF" style={{ marginRight: 5 }} />
                )}
                <Text style={[styles.footerBtnText, { color: '#FFF' }]}>
                  {(isReminded || localReminded) ? 'Pengingat Terkirim' : 'Ingatkan Pembeli'}
                </Text>
              </TouchableOpacity>
            )}

            {/* Tombol Terima Pesanan (Tab Pesanan Baru) */}
            {isPesananBaru && onAcceptOrder && (
              <TouchableOpacity
                style={[styles.footerBtn, styles.footerBtnGreen]}
                onPress={() => onAcceptOrder(order)}
                disabled={isAccepting}
              >
                {isAccepting ? (
                  <ActivityIndicator size="small" color="#FFF" style={{ marginRight: 5 }} />
                ) : (
                  <Ionicons name="checkmark-circle-outline" size={15} color="#FFF" style={{ marginRight: 5 }} />
                )}
                <Text style={[styles.footerBtnText, { color: '#FFF' }]}>
                  {isAccepting ? 'Memproses...' : 'Terima Pesanan'}
                </Text>
              </TouchableOpacity>
            )}

            {/* Tombol Tolak Pesanan */}
            {isPesananBaru && onRejectOrder && SUPPORTED_CANCEL_PLATFORMS.includes(String(order.platform || '').toUpperCase()) && (
              <TouchableOpacity
                style={[styles.footerBtn, styles.footerBtnRed]}
                onPress={() => onRejectOrder(order)}
                disabled={isAccepting}
              >
                <Ionicons name="close-circle-outline" size={15} color="#DC2626" style={{ marginRight: 5 }} />
                <Text style={[styles.footerBtnText, { color: '#DC2626' }]}>Tolak</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Footer Right: Scan / Pack timestamp info */}
          <View style={styles.footerRightInfo}>
            {order.scanned && (
              <View style={styles.footerTag}>
                <Ionicons name="scan-outline" size={12} color="#059669" style={{ marginRight: 3 }} />
                <Text style={styles.footerTagText}>Scanned</Text>
              </View>
            )}
            {order.packed && (
              <View style={styles.footerTag}>
                <Ionicons name="cube-outline" size={12} color="#2563EB" style={{ marginRight: 3 }} />
                <Text style={styles.footerTagText}>Packed</Text>
              </View>
            )}
          </View>
        </View>
      )}

      {/* 4. Modal: Rincian Seluruh Produk */}
      <Modal visible={showAllItems} transparent={true} animationType="fade" onRequestClose={() => setShowAllItems(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowAllItems(false)}>
          <TouchableOpacity activeOpacity={1} style={styles.allItemsModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Rincian Produk ({orderItems.length})</Text>
              <TouchableOpacity onPress={() => setShowAllItems(false)}>
                <Ionicons name="close" size={22} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              {orderItems.map((item: any, idx: number) => (
                <View key={idx} style={styles.modalItemRow}>
                  {item.gambar || item.image_url ? (
                    <Image source={{ uri: item.gambar || item.image_url }} style={styles.modalItemThumb} />
                  ) : (
                    <View style={styles.modalItemThumbFallback}>
                      <Ionicons name="bag-handle-outline" size={20} color="#9CA3AF" />
                    </View>
                  )}
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.modalItemTitle}>{item.nama || item.name || '-'}</Text>
                    <Text style={styles.modalItemSku}>SKU: {item.sku || '-'}</Text>
                    <ItemTerikatInfo terikat={item.terikat} skuMarketplace={item.sku} qty={item.qty} />
                    {(item.nama_variasi || item.nama_variasi2) && (
                      <Text style={styles.modalItemVariant}>
                        Variasi: {[item.nama_variasi, item.nama_variasi2].filter(Boolean).join(' / ')}
                      </Text>
                    )}
                    <Text style={styles.modalItemPrice}>
                      {item.qty} pcs x Rp {Math.round(Number(item.harga_jual || item.price || 0)).toLocaleString('id-ID')}
                    </Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* 5. Modal: Rincian HPP */}
      <Modal visible={showHpp} transparent={true} animationType="fade" onRequestClose={() => setShowHpp(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowHpp(false)}>
          <TouchableOpacity activeOpacity={1} style={styles.hppModalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Rincian HPP & Keuntungan</Text>
              <TouchableOpacity onPress={() => setShowHpp(false)}>
                <Ionicons name="close" size={22} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              {loadingHpp ? (
                <View style={{ padding: 24, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color="#D97706" />
                  <Text style={{ marginTop: 8, fontSize: 13, color: '#6B7280' }}>Memuat data HPP...</Text>
                </View>
              ) : (
                allItems.map((item: any, idx: number) => {
                  const qty = Number(item.qty || 0);
                  const hppVal = Number(item.hpp || item.hargabeli || 0);
                  const hppTotal = hppVal * qty;
                  return (
                    <View key={idx} style={styles.hppItemRow}>
                      <Text style={styles.hppItemTitle} numberOfLines={2}>
                        {item.nama || item.sku} × {qty}
                      </Text>
                      <Text style={hppVal > 0 ? styles.hppItemValue : styles.hppItemEmpty}>
                        {hppVal > 0 ? `Rp ${hppTotal.toLocaleString('id-ID')}` : 'Rp 0'}
                      </Text>
                    </View>
                  );
                })
              )}
            </ScrollView>

            <View style={styles.hppModalFooter}>
              <View style={styles.hppFooterRow}>
                <Text style={styles.hppFooterLabel}>Total HPP</Text>
                <Text style={styles.hppFooterValue}>Rp {totalHpp.toLocaleString('id-ID')}</Text>
              </View>
              <View style={styles.hppFooterRow}>
                <Text style={styles.hppFooterLabel}>{hasPartialHpp ? 'Est. Untung' : 'Untung'}</Text>
                <Text style={[styles.hppFooterValue, { color: isProfit ? '#10B981' : '#EF4444' }]}>
                  {profitText} {marginText}
                </Text>
              </View>
              {isShopee && (
                <>
                  <View style={styles.hppFooterRow}>
                    <Text style={styles.hppFooterLabel}>
                      {isBiayaAsli ? 'Biaya Shopee' : 'Estimasi Biaya Shopee'}
                    </Text>
                    <Text style={[styles.hppFooterValue, { color: '#EF4444' }]}>
                      - Rp {biayaShopeeFinal.toLocaleString('id-ID')}
                    </Text>
                  </View>
                  <View style={styles.hppFooterRow}>
                    <Text style={styles.hppFooterLabel}>
                      {isBiayaAsli ? 'Untung Bersih' : 'Estimasi Untung Bersih'}
                    </Text>
                    <Text style={[styles.hppFooterValue, { color: isProfitBersih ? '#10B981' : '#EF4444' }]}>
                      {estimasiLabaBersihText}
                    </Text>
                  </View>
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
  card: {
    backgroundColor: '#FFF',
    borderRadius: 8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  cardSelected: {
    borderColor: '#93C5FD',
    backgroundColor: '#F0F7FF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: '#F9FAFB',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    position: 'relative',
  },
  headerSelected: {
    backgroundColor: '#EBF5FF',
  },
  accentStrip: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: 6,
    flex: 1,
  },
  checkboxContainer: {
    marginRight: 4,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '700',
  },
  vDivider: {
    width: 1,
    height: 14,
    backgroundColor: '#D1D5DB',
  },
  headerLabel: {
    fontSize: 12,
    color: '#6B7280',
  },
  orderIdText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
  },
  bookingChip: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  bookingChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  cancelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  cancelChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B91C1C',
  },
  successChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  successChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#059669',
  },
  warningChip: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  warningChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#92400E',
  },
  lunasChip: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  lunasChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  unpaidChip: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  unpaidChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#6B7280',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  platformBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  platformBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  storeNameText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
    maxWidth: 160,
  },
  miniBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  miniBadgeText: {
    fontSize: 9,
    fontWeight: '700',
  },

  // Body Grid
  bodyGrid: {
    flexDirection: 'row',
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 16,
  },
  colHeaderTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  colProduct: {
    flex: 3.2,
    minWidth: 220,
  },
  productRow: {
    flexDirection: 'row',
    gap: 10,
  },
  productThumb: {
    width: 58,
    height: 58,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F3F4F6',
  },
  productThumbFallback: {
    width: 58,
    height: 58,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  productInfo: {
    flex: 1,
  },
  productTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
    lineHeight: 18,
  },
  productSku: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },
  productVariant: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 1,
  },
  productQtyPrice: {
    fontSize: 11,
    color: '#4B5563',
    fontWeight: '500',
    marginTop: 2,
  },
  moreItemsButton: {
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  moreItemsText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2563EB',
  },
  buyerNoteBox: {
    marginTop: 8,
    backgroundColor: '#F9FAFB',
    padding: 6,
    borderRadius: 4,
    borderLeftWidth: 2,
    borderLeftColor: '#F59E0B',
  },
  buyerNoteLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  buyerNoteText: {
    fontSize: 11,
    color: '#4B5563',
    marginTop: 1,
  },

  colQty: {
    flex: 0.9,
    minWidth: 60,
    alignItems: 'center',
  },
  qtyValueText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2937',
    marginTop: 4,
  },

  colPrice: {
    flex: 2,
    minWidth: 140,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  priceValueText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1F2937',
  },
  hppInfoButton: {
    padding: 2,
  },
  paymentBadge: {
    marginTop: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  paymentBadgeCod: {
    backgroundColor: '#FEF3C7',
  },
  paymentBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#4B5563',
  },
  paymentBadgeTextCod: {
    color: '#B45309',
    fontWeight: '700',
  },

  colAddress: {
    flex: 2.2,
    minWidth: 140,
  },
  buyerUsernameText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1F2937',
  },
  buyerCityText: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
    lineHeight: 16,
  },

  colDate: {
    flex: 1.8,
    minWidth: 120,
  },
  dateValueText: {
    fontSize: 11,
    color: '#374151',
    lineHeight: 16,
  },
  subDateText: {
    fontSize: 10,
    color: '#9CA3AF',
    marginTop: 2,
  },

  colCourier: {
    flex: 2,
    minWidth: 130,
  },
  courierNameText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1F2937',
  },
  resiCopyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  resiText: {
    fontSize: 11,
    color: '#2563EB',
    fontWeight: '600',
    fontFamily: 'monospace',
    maxWidth: 120,
  },
  emptyResiText: {
    fontSize: 11,
    color: '#9CA3AF',
  },
  emptyText: {
    fontSize: 11,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },

  // Footer
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: '#FFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  footerLeftActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFF',
  },
  footerBtnAmber: {
    backgroundColor: '#D97706',
    borderColor: '#D97706',
  },
  footerBtnGreen: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  footerBtnRed: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  footerBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  footerRightInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  footerTagText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#4B5563',
  },

  // Modals
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  allItemsModal: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    width: '100%',
    maxWidth: 520,
    maxHeight: '80%',
    overflow: 'hidden',
  },
  hppModalSheet: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    width: '100%',
    maxWidth: 480,
    maxHeight: '80%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111827',
  },
  modalScroll: {
    padding: 16,
  },
  modalItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  modalItemThumb: {
    width: 48,
    height: 48,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  modalItemThumbFallback: {
    width: 48,
    height: 48,
    borderRadius: 6,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalItemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
  },
  modalItemSku: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },
  modalItemVariant: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 1,
  },
  modalItemPrice: {
    fontSize: 11,
    fontWeight: '600',
    color: '#111827',
    marginTop: 2,
  },

  hppItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  hppItemTitle: {
    fontSize: 12,
    color: '#374151',
    flex: 1,
    marginRight: 10,
  },
  hppItemValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#111827',
  },
  hppItemEmpty: {
    fontSize: 12,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },
  hppModalFooter: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
  },
  hppFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  hppFooterLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B5563',
  },
  hppFooterValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
});
