import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView, TextInput, Platform, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../services/api';
import { useRequestGuard } from '../hooks/useRequestGuard';

// Jumlah maksimum chip SKU yang ditampilkan sekaligus (sisanya dipersempit lewat kolom cari)
const SKU_SHOW_LIMIT = 60;

interface Props {
    visible: boolean;
    onClose: () => void;
    state: any;
    setters: any;
    onApply: () => void;
    filterCounts: any;
    ecommerceList: any[];
}

export default function PesananV2FilterModal({ visible, onClose, state, setters, onApply, filterCounts, ecommerceList }: Props) {
    const { searchType, sortMethod, dateType, orderTypeFilter, hasPenjualan, platformFilter, filterCetak, filterScan, filterResep, selectedEcommerces, kurirFilters, filterPengiriman, currentTab } = state;
    const { setSearchType, setSortMethod, setDateType, setOrderTypeFilter, setHasPenjualan, setPlatformFilter, setFilterCetak, setFilterScan, setFilterResep, setSelectedEcommerces, setKurirFilters, setFilterPengiriman, setSkuFilter } = setters;
    const { skuFilter, dateStart, dateEnd } = state;

    // Filter SKU: pilihan dikerjakan di draft lokal dan baru berlaku saat "Terapkan Filter"
    const [skuDraft, setSkuDraft] = useState<string[]>([]);
    const [skuQuery, setSkuQuery] = useState('');
    const [skuOptions, setSkuOptions] = useState<string[]>([]);
    const [skuTruncated, setSkuTruncated] = useState(false);
    const [skuLoading, setSkuLoading] = useState(false);
    const { begin, isCurrent } = useRequestGuard();
    const ecommerceKey = (selectedEcommerces || []).join(',');

    // Saat modal dibuka, draft diisi dari filter SKU yang sedang aktif
    useEffect(() => {
        if (visible) {
            setSkuDraft(skuFilter || []);
            setSkuQuery('');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    // Daftar SKU mengikuti tab/tanggal/toko/platform yang sedang dipilih; permintaan lama diabaikan (aturan 35)
    useEffect(() => {
        if (!visible) return;
        const requestId = begin();
        setSkuOptions([]);
        setSkuTruncated(false);
        setSkuLoading(true);
        const qs = new URLSearchParams({
            status: currentTab,
            date_type: dateType,
            date_start: String(dateStart).replace('T', ' '),
            date_end: String(dateEnd).replace('T', ' '),
            ecommerce_ids: ecommerceKey,
            platform: platformFilter || '',
        });
        (async () => {
            try {
                const res: any = await ApiService.authenticatedRequest(`/get/pesanan-v2/sku-options?${qs.toString()}`);
                if (!isCurrent(requestId)) return;
                if (res?.status) {
                    setSkuOptions(res.data || []);
                    setSkuTruncated(!!res.truncated);
                }
            } catch (e) {
                // daftar SKU opsional; biarkan kosong bila gagal
            } finally {
                if (isCurrent(requestId)) setSkuLoading(false);
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, currentTab, dateType, dateStart, dateEnd, ecommerceKey, platformFilter]);

    const skuMatching = skuOptions.filter(s => !skuDraft.includes(s) && s.toLowerCase().includes(skuQuery.trim().toLowerCase()));


    const OptionChip = ({ label, selected, onPress }: { label: string, selected: boolean, onPress: () => void }) => (
        <TouchableOpacity style={[styles.chip, selected && styles.chipSelected]} onPress={onPress}>
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
        </TouchableOpacity>
    );

    return (
        <Modal visible={visible} animationType="slide" transparent>
            <View style={styles.overlay}>
                <View style={styles.container}>
                    <View style={styles.header}>
                        <Text style={styles.headerTitle}>Filter Pesanan</Text>
                        <TouchableOpacity onPress={onClose}>
                            <Ionicons name="close" size={24} color="#6B7280" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView style={styles.content} contentContainerStyle={{ padding: 16 }}>
                        {/* Kategori Pencarian */}
                        <Text style={styles.sectionTitle}>Kategori Pencarian</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Order ID" selected={searchType === 'order_id'} onPress={() => setSearchType('order_id')} />
                            <OptionChip label="No Resi" selected={searchType === 'no_resi'} onPress={() => setSearchType('no_resi')} />
                            <OptionChip label="Username" selected={searchType === 'buyer_username'} onPress={() => setSearchType('buyer_username')} />
                            <OptionChip label="SKU" selected={searchType === 'sku'} onPress={() => setSearchType('sku')} />
                        </View>

                        {/* Sortir */}
                        <Text style={styles.sectionTitle}>Urutkan Berdasarkan</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Terbaru" selected={sortMethod === 'terbaru'} onPress={() => setSortMethod('terbaru')} />
                            <OptionChip label="Terlama" selected={sortMethod === 'terlama'} onPress={() => setSortMethod('terlama')} />
                            <OptionChip label="Deadline" selected={sortMethod === 'deadline'} onPress={() => setSortMethod('deadline')} />
                        </View>

                        {/* Tipe Pesanan */}
                        <Text style={styles.sectionTitle}>Tipe Pesanan</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Semua Tipe" selected={orderTypeFilter === 'semua'} onPress={() => setOrderTypeFilter('semua')} />
                            <OptionChip label="Standard" selected={orderTypeFilter === 'standard'} onPress={() => setOrderTypeFilter('standard')} />
                            <OptionChip label="Standard by Booking" selected={orderTypeFilter === 'standard_booking'} onPress={() => setOrderTypeFilter('standard_booking')} />
                            <OptionChip label="Pengiriman Kilat" selected={orderTypeFilter === 'kilat'} onPress={() => setOrderTypeFilter('kilat')} />
                        </View>

                        {/* Status Pengiriman — sub-filter tab Dikirim (sama seperti web) */}
                        {currentTab === 'DIKIRIM' && (
                            <>
                                <Text style={styles.sectionTitle}>Status Pengiriman</Text>
                                <View style={styles.rowWrap}>
                                    <OptionChip label="Semua" selected={filterPengiriman === 'semua'} onPress={() => setFilterPengiriman('semua')} />
                                    <OptionChip label={`Perjalanan (${filterCounts.pengiriman?.perjalanan || 0})`} selected={filterPengiriman === 'perjalanan'} onPress={() => setFilterPengiriman('perjalanan')} />
                                    <OptionChip label={`Sampai Tujuan (${filterCounts.pengiriman?.sampai || 0})`} selected={filterPengiriman === 'sampai'} onPress={() => setFilterPengiriman('sampai')} />
                                </View>
                            </>
                        )}

                        {/* Status Penjualan */}
                        <Text style={styles.sectionTitle}>Status Penjualan (Dibuat)</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Semua" selected={hasPenjualan === 'semua'} onPress={() => setHasPenjualan('semua')} />
                            <OptionChip label={`Sudah (${filterCounts.penjualan?.sudah || 0})`} selected={hasPenjualan === 'sudah'} onPress={() => setHasPenjualan('sudah')} />
                            <OptionChip label={`Belum (${filterCounts.penjualan?.belum || 0})`} selected={hasPenjualan === 'belum'} onPress={() => setHasPenjualan('belum')} />
                        </View>

                        {/* Status Cetak */}
                        <Text style={styles.sectionTitle}>Status Cetak Label</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Semua" selected={filterCetak === 'semua'} onPress={() => setFilterCetak('semua')} />
                            <OptionChip label={`Sudah (${filterCounts.cetak?.sudah || 0})`} selected={filterCetak === 'sudah'} onPress={() => setFilterCetak('sudah')} />
                            <OptionChip label={`Belum (${filterCounts.cetak?.belum || 0})`} selected={filterCetak === 'belum'} onPress={() => setFilterCetak('belum')} />
                        </View>

                        {/* Status Scan */}
                        <Text style={styles.sectionTitle}>Status Scan Out</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Semua" selected={filterScan === 'semua'} onPress={() => setFilterScan('semua')} />
                            <OptionChip label={`Sudah (${filterCounts.scan?.sudah || 0})`} selected={filterScan === 'sudah'} onPress={() => setFilterScan('sudah')} />
                            <OptionChip label={`Belum (${filterCounts.scan?.belum || 0})`} selected={filterScan === 'belum'} onPress={() => setFilterScan('belum')} />
                        </View>

                        {/* Filter Resep */}
                        <Text style={styles.sectionTitle}>Filter Khusus</Text>
                        <View style={styles.rowWrap}>
                            <OptionChip label="Hanya Order Berresep" selected={filterResep === true} onPress={() => setFilterResep(!filterResep)} />
                        </View>


                        {/* Ekspedisi / Kurir */}
                        {filterCounts.kurir && Object.keys(filterCounts.kurir).length > 0 && (
                            <>
                                <Text style={styles.sectionTitle}>Ekspedisi / Kurir</Text>
                                <View style={styles.rowWrap}>
                                    {Object.keys(filterCounts.kurir).map(kurirName => {
                                        const count = filterCounts.kurir[kurirName] || 0;
                                        const isSelected = kurirFilters?.includes(kurirName) ?? false;
                                        return (
                                            <OptionChip
                                                key={kurirName}
                                                label={`${kurirName} (${count})`}
                                                selected={isSelected}
                                                onPress={() => {
                                                    const newSel = isSelected
                                                        ? kurirFilters.filter((k: string) => k !== kurirName)
                                                        : [...(kurirFilters || []), kurirName];
                                                    setKurirFilters(newSel);
                                                }}
                                            />
                                        );
                                    })}
                                </View>
                            </>
                        )}

                        {/* Toko */}
                        {ecommerceList.length > 0 && (
                            <>
                                <Text style={styles.sectionTitle}>Toko</Text>
                                <View style={styles.rowWrap}>
                                    {ecommerceList.map(ec => (
                                        <OptionChip 
                                            key={ec.id} 
                                            label={`${ec.name} (${filterCounts.toko?.[ec.name] || 0})`} 
                                            selected={selectedEcommerces.includes(ec.id)} 
                                            onPress={() => {
                                                const newSel = selectedEcommerces.includes(ec.id) 
                                                    ? selectedEcommerces.filter((id: number) => id !== ec.id) 
                                                    : [...selectedEcommerces, ec.id];
                                                setSelectedEcommerces(newSel);
                                            }} 
                                        />
                                    ))}
                                </View>
                            </>
                        )}

                        {/* Filter SKU — multi-pilih, cocok persis (OR), sama seperti web */}
                        <Text style={styles.sectionTitle}>Filter SKU{skuDraft.length > 0 ? ` (${skuDraft.length} dipilih)` : ''}</Text>
                        {skuDraft.length > 0 && (
                            <View style={styles.rowWrap}>
                                {skuDraft.map(sku => (
                                    <OptionChip key={`sel-${sku}`} label={`${sku}  ✕`} selected onPress={() => setSkuDraft(skuDraft.filter(s => s !== sku))} />
                                ))}
                            </View>
                        )}
                        <TextInput
                            style={styles.skuInput}
                            placeholder="Cari SKU..."
                            placeholderTextColor="#9CA3AF"
                            value={skuQuery}
                            onChangeText={setSkuQuery}
                            autoCapitalize="none"
                            autoCorrect={false}
                        />
                        {skuLoading ? (
                            <ActivityIndicator color="#D97706" style={{ marginVertical: 8 }} />
                        ) : (
                            <>
                                <View style={styles.rowWrap}>
                                    {skuMatching.length > 0 && (
                                        <TouchableOpacity style={styles.skuActionBtn} onPress={() => setSkuDraft(Array.from(new Set([...skuDraft, ...skuMatching])))}>
                                            <Text style={styles.skuActionText}>{`✓ Pilih semua${skuQuery.trim() ? ' hasil cari' : ''} (${skuMatching.length})`}</Text>
                                        </TouchableOpacity>
                                    )}
                                    {skuDraft.length > 0 && (
                                        <TouchableOpacity style={styles.skuActionBtn} onPress={() => setSkuDraft([])}>
                                            <Text style={styles.skuActionText}>Kosongkan pilihan</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                                {skuMatching.length === 0 ? (
                                    <Text style={styles.skuHint}>{skuOptions.length === 0 ? 'Tidak ada SKU pada tab, tanggal, dan toko ini.' : 'Tidak ada SKU yang cocok.'}</Text>
                                ) : (
                                    <View style={styles.rowWrap}>
                                        {skuMatching.slice(0, SKU_SHOW_LIMIT).map(sku => (
                                            <OptionChip key={sku} label={sku} selected={false} onPress={() => setSkuDraft([...skuDraft, sku])} />
                                        ))}
                                    </View>
                                )}
                                {skuMatching.length > SKU_SHOW_LIMIT && (
                                    <Text style={styles.skuHint}>{`Menampilkan ${SKU_SHOW_LIMIT} dari ${skuMatching.length} SKU. Ketik di kolom cari untuk mempersempit.`}</Text>
                                )}
                                {skuTruncated && (
                                    <Text style={styles.skuHint}>Daftar SKU dibatasi 1000 pertama. Persempit rentang tanggal atau toko untuk melihat SKU lainnya.</Text>
                                )}
                            </>
                        )}

                        <View style={{ height: 40 }} />
                    </ScrollView>

                    <View style={styles.footer}>
                        <TouchableOpacity style={styles.resetBtn} onPress={() => {
                            setSearchType('order_id');
                            setSortMethod('terbaru');
                            setOrderTypeFilter('semua');
                            setHasPenjualan('semua');
                            setFilterCetak('semua');
                            setFilterScan('semua');
                            setFilterPengiriman?.('semua');
                            setFilterResep(false);
                            setSelectedEcommerces([]);
                            setKurirFilters([]);
                            setSkuDraft([]);
                            setSkuQuery('');
                        }}>
                            <Text style={styles.resetBtnText}>Reset</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.applyBtn} onPress={() => { setSkuFilter?.(skuDraft); onApply(); }}>
                            <Text style={styles.applyBtnText}>Terapkan Filter</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    container: { backgroundColor: '#FFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '80%' },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
    headerTitle: { fontSize: 16, fontWeight: '700', color: '#1F2937' },
    content: { flexShrink: 1 },
    sectionTitle: { fontSize: 13, fontWeight: '600', color: '#6B7280', marginTop: 12, marginBottom: 8 },
    rowWrap: { flexDirection: 'row', flexWrap: 'wrap' },
    chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, backgroundColor: '#F3F4F6', marginRight: 8, marginBottom: 8, borderWidth: 1, borderColor: '#E5E7EB' },
    chipSelected: { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' },
    chipText: { fontSize: 13, color: '#4B5563', fontWeight: '500' },
    chipTextSelected: { color: '#B45309', fontWeight: '700' },
    skuInput: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: '#1F2937', marginBottom: 8 },
    skuActionBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#D97706', marginRight: 8, marginBottom: 8 },
    skuActionText: { fontSize: 12, color: '#B45309', fontWeight: '600' },
    skuHint: { fontSize: 12, color: '#9CA3AF', marginBottom: 8 },
    footer: { flexDirection: 'row', padding: 16, borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingBottom: Platform.OS === 'ios' ? 32 : 16 },
    resetBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', marginRight: 8, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB' },
    resetBtnText: { color: '#4B5563', fontWeight: '600' },
    applyBtn: { flex: 2, paddingVertical: 12, alignItems: 'center', borderRadius: 8, backgroundColor: '#D97706' },
    applyBtnText: { color: '#FFF', fontWeight: '600' }
});
