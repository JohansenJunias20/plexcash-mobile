import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../../services/api';

interface IVariant {
  id: number | string;
  nama: string;
  sku: string;
  stok: number;
  harga_jual: number;
}

interface IDefaultBarang {
  id: number | string;
  nama: string;
  sku: string;
  harga_jual: number;
  stok: number;
  imageUrl?: string;
  binded?: boolean;
  status_import?: 'waiting' | 'processing' | 'completed' | 'error';
  row_type?: string;
  variantCount?: number;
  tanggal_dibuat?: string | null; // 'YYYY-MM-DD HH:mm:ss' (WIB), produk dibuat di marketplace
}

// 'YYYY-MM-DD HH:mm:ss' -> 'DD/MM/YYYY'; null bila kosong/format tak dikenal
const formatTanggalDibuat = (v?: string | null): string | null => {
  const m = v ? /^(\d{4})-(\d{2})-(\d{2})/.exec(v) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
};

// Riwayat kenaikan harga terakhir (Edit Harga Massal); waktu = ISO UTC dari server
export interface HargaLog { harga_lama: number; harga_baru: number; label: string; waktu: string; user: string | null; status: string }

const tandaHarga = (log?: HargaLog): string | null => {
  if (!log) return null;
  const d = new Date(log.waktu);
  const tgl = isNaN(d.getTime()) ? '' : d.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `↑ ${log.label} · ${tgl}`;
};

// Ringkasan varian yang pernah dinaikkan (untuk kartu induk varian)
export interface HargaParent { total: number; dinaikkan: number; labels: { label: string; jumlah: number }[]; waktu: string; user: string | null }

const tandaHargaInduk = (p?: HargaParent): string | null => {
  if (!p) return null;
  const d = new Date(p.waktu);
  const tgl = isNaN(d.getTime()) ? '' : d.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const label = p.labels.length === 1 ? p.labels[0].label : 'beragam';
  const awal = p.dinaikkan >= p.total ? `semua ${p.total} varian` : `${p.dinaikkan} dari ${p.total} varian`;
  return `↑ ${awal}: ${label} · ${tgl}`;
};

interface ProductCardProps {
  item: IDefaultBarang;
  isSelected: boolean;
  onToggleSelection: (id: number | string) => void;
  idEcommerce?: number;
  hargaLog?: Record<number, HargaLog>;
  hargaParent?: Record<string, HargaParent>;
  refreshKey?: number;
}

const ProductCard: React.FC<ProductCardProps> = React.memo(({
  item,
  isSelected,
  onToggleSelection,
  idEcommerce,
  hargaLog,
  hargaParent,
  refreshKey,
}) => {
  const [variantExpanded, setVariantExpanded] = useState(false);
  const [variantLog, setVariantLog] = useState<Record<number, HargaLog>>({});
  const [variants, setVariants] = useState<IVariant[]>([]);
  const [variantLoading, setVariantLoading] = useState(false);

  // row_type === 'VAR_PARENT' is set by server for variant parents.
  // Also check id prefix 'v-' as fallback (legacy format).
  const isVarParent = item.row_type === 'VAR_PARENT' || String(item.id).startsWith('v-');
  const hasVariant = isVarParent && (item.variantCount ?? 0) > 0;

  // Setelah Edit Harga Massal, daftar varian yang di-cache harus dimuat ulang agar harga barunya tampil.
  useEffect(() => {
    setVariants([]);
    setVariantLog({});
    setVariantExpanded(false);
  }, [refreshKey]);

  const handleToggleVariant = useCallback(async (e: any) => {
    // Prevent card selection when tapping variant badge
    if (!variantExpanded && variants.length === 0) {
      setVariantLoading(true);
      try {
        // item.id format for VAR_PARENT is 'v-123', extract numeric ID
        const numericId = String(item.id).replace('v-', '');
        const response = await ApiService.get(`/get/import_barang/variants?parent_id=${numericId}`);
        if (response.data && Array.isArray(response.data)) {
          // Deduplicate by id — JOINs in the query can produce duplicate rows
          const seen = new Set<string>();
          const unique = response.data.filter((v: any) => {
            const key = String(v.id);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          setVariants(unique);
          if (idEcommerce) {
            const ids = unique.map((v: any) => v.id).filter((n: any) => Number.isFinite(Number(n))).slice(0, 500);
            if (ids.length) {
              try {
                const lg = await ApiService.get(`/import/harga-massal/riwayat?id_ecommerce=${idEcommerce}&ids=${ids.join(',')}`);
                const peta: Record<number, HargaLog> = {};
                (lg?.data || []).forEach((x: any) => { peta[x.import_id] = x; });
                setVariantLog(peta);
              } catch { /* penanda saja */ }
            }
          }
        }
      } catch (err) {
        console.error('Failed to load variants:', err);
      } finally {
        setVariantLoading(false);
      }
    }
    setVariantExpanded(prev => !prev);
  }, [variantExpanded, variants.length, item.id, idEcommerce]);

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(price);
  };

  const getStatusIcon = (status?: string) => {
    switch (status) {
      case 'bound':
        return <Ionicons name="checkmark-circle" size={20} color="#10b981" />;
      case 'pending':
        return <Ionicons name="time" size={20} color="#fbbf24" />;
      case 'waiting':
        return <Ionicons name="hourglass" size={20} color="#6b7280" />;
      case 'processing':
        return <Ionicons name="sync" size={20} color="#3b82f6" />;
      case 'completed':
        return <Ionicons name="checkmark-done" size={20} color="#10b981" />;
      case 'error':
        return <Ionicons name="alert-circle" size={20} color="#ef4444" />;
      default:
        return <Ionicons name="ellipse-outline" size={20} color="#9ca3af" />;
    }
  };

  const getStatusText = (status?: string) => {
    switch (status) {
      case 'bound':
        return 'Terikat';
      case 'unbound':
        return 'Belum Terikat';
      case 'pending':
        return 'Menunggu';
      case 'waiting':
        return 'Menunggu';
      case 'processing':
        return 'Diproses';
      case 'completed':
        return 'Selesai';
      case 'error':
        return 'Error';
      default:
        return '-';
    }
  };

  return (
    <TouchableOpacity
      style={[styles.card, isSelected && styles.cardSelected]}
      onPress={() => onToggleSelection(item.id)}
      activeOpacity={0.7}
    >
      <View style={styles.cardContent}>
        {/* Checkbox */}
        <TouchableOpacity
          style={styles.checkbox}
          onPress={() => onToggleSelection(item.id)}
        >
          <Ionicons
            name={isSelected ? 'checkbox' : 'square-outline'}
            size={24}
            color={isSelected ? '#fbbf24' : '#9ca3af'}
          />
        </TouchableOpacity>

        {/* Product Image */}
        <View style={styles.imageContainer}>
          {item.imageUrl ? (
            <Image
              source={{ uri: item.imageUrl }}
              style={styles.image}
              resizeMode="cover"
            />
          ) : (
            <View style={styles.imagePlaceholder}>
              <Ionicons name="image-outline" size={32} color="#9ca3af" />
            </View>
          )}
        </View>

        {/* Product Info */}
        <View style={styles.infoContainer}>
          <Text style={styles.productName} numberOfLines={2}>
            {item.nama}
          </Text>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>SKU:</Text>
            <Text style={styles.detailValue}>{item.sku || '-'}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Stok:</Text>
            <Text style={styles.detailValue}>{item.stok || 0}</Text>
          </View>

          {formatTanggalDibuat(item.tanggal_dibuat) && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Dibuat:</Text>
              <Text style={styles.detailValue}>{formatTanggalDibuat(item.tanggal_dibuat)}</Text>
            </View>
          )}

          <View style={styles.priceRow}>
            <Text style={styles.price}>{formatPrice(item.harga_jual || 0)}</Text>
            {tandaHarga(hargaLog?.[Number(item.id)]) && <Text style={styles.hargaTanda}>{tandaHarga(hargaLog?.[Number(item.id)])}</Text>}
            {isVarParent && tandaHargaInduk(hargaParent?.[String(item.id)]) && <Text style={styles.hargaTanda}>{tandaHargaInduk(hargaParent?.[String(item.id)])}</Text>}
            {item.binded ? getStatusIcon('bound') : getStatusIcon('unbound')}
          </View>

          {/* Variant Badge */}
          {hasVariant && (
            <TouchableOpacity
              style={styles.variantBadge}
              onPress={handleToggleVariant}
              activeOpacity={0.7}
            >
              <Ionicons
                name="layers-outline"
                size={13}
                color="#2563eb"
              />
              <Text style={styles.variantBadgeText}>
                {item.variantCount} Varian
              </Text>
              {variantLoading ? (
                <ActivityIndicator size="small" color="#2563eb" style={{ marginLeft: 4 }} />
              ) : (
                <Ionicons
                  name={variantExpanded ? 'chevron-up' : 'chevron-down'}
                  size={12}
                  color="#2563eb"
                />
              )}
            </TouchableOpacity>
          )}

          {item.status_import && (
            <View style={styles.statusRow}>
              {getStatusIcon(item.status_import)}
              <Text style={styles.statusText}>{getStatusText(item.status_import)}</Text>
            </View>
          )}
        </View>
      </View>

      {/* Variant Expanded List */}
      {hasVariant && variantExpanded && (
        <View style={styles.variantContainer}>
          {variantLoading ? (
            <ActivityIndicator size="small" color="#2563eb" style={{ padding: 8 }} />
          ) : variants.length === 0 ? (
            <Text style={styles.variantEmptyText}>Tidak ada data varian</Text>
          ) : (
            variants.map((v, idx) => (
              <View
                key={String(v.id)}
                style={[
                  styles.variantItem,
                  idx < variants.length - 1 && styles.variantItemBorder,
                ]}
              >
                <View style={styles.variantRow}>
                  <Text style={styles.variantName} numberOfLines={1}>{v.nama}</Text>
                  <Text style={styles.variantStock}>Stok: {v.stok ?? 0}</Text>
                </View>
                <View style={styles.variantRow}>
                  <Text style={styles.variantSku}>SKU: {v.sku || '-'}</Text>
                  <Text style={styles.variantPrice}>{formatPrice(v.harga_jual || 0)}</Text>
                </View>
                <View style={styles.variantRow}>
                  <Text style={styles.hargaTanda}>{tandaHarga(variantLog[Number(v.id)]) || ''}</Text>
                </View>
              </View>
            ))
          )}
        </View>
      )}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginVertical: 6,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  cardSelected: {
    borderColor: '#fbbf24',
    backgroundColor: '#fef3c7',
  },
  cardContent: {
    flexDirection: 'row',
    gap: 12,
  },
  checkbox: {
    padding: 4,
  },
  imageContainer: {
    width: 60,
    height: 60,
    borderRadius: 8,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imagePlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoContainer: {
    flex: 1,
    gap: 4,
  },
  productName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 4,
  },
  detailRow: {
    flexDirection: 'row',
    gap: 6,
  },
  detailLabel: {
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 12,
    color: '#1f2937',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  price: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fbbf24',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  statusText: {
    fontSize: 11,
    color: '#6b7280',
  },
  variantBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  variantBadgeText: {
    fontSize: 11,
    color: '#2563eb',
    fontWeight: '600',
  },
  variantContainer: {
    marginTop: 10,
    marginHorizontal: 4,
    backgroundColor: '#f0f4ff',
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  variantItem: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  variantItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#c7d2fe',
  },
  variantRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  variantName: {
    fontSize: 12,
    color: '#1e40af',
    fontWeight: '600',
    flex: 1,
    marginRight: 8,
  },
  variantSku: {
    fontSize: 11,
    color: '#6b7280',
    flex: 1,
  },
  variantStock: {
    fontSize: 11,
    color: '#374151',
    fontWeight: '500',
  },
  hargaTanda: {
    fontSize: 10,
    color: '#2e7d32',
    marginLeft: 8,
  },
  variantPrice: {
    fontSize: 11,
    color: '#fbbf24',
    fontWeight: '700',
  },
  variantEmptyText: {
    fontSize: 12,
    color: '#6b7280',
    padding: 10,
    textAlign: 'center',
  },
});

export default ProductCard;

