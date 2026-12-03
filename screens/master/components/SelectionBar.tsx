import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface SelectionBarProps {
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  selectingAll: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBind: () => void;
  onMigrate: () => void;
  onEditHarga: () => void;
}

const SelectionBar: React.FC<SelectionBarProps> = ({
  selectedCount,
  totalCount,
  allSelected,
  selectingAll,
  onSelectAll,
  onClearSelection,
  onBind,
  onMigrate,
  onEditHarga,
}) => {
  const isAllSelected = allSelected && selectedCount > 0;

  return (
    <View style={styles.container}>
      <View style={styles.leftSection}>
        <TouchableOpacity onPress={onSelectAll} disabled={selectingAll} style={styles.selectAllButton}>
          {selectingAll ? (
            <ActivityIndicator size="small" color="#fbbf24" />
          ) : (
            <Ionicons
              name={isAllSelected ? 'checkbox' : 'square-outline'}
              size={24}
              color="#fbbf24"
            />
          )}
        </TouchableOpacity>
        <Text style={styles.countText} numberOfLines={1}>
          {selectedCount === 0
            ? `Pilih semua (${totalCount})`
            : isAllSelected
              ? `Semua dipilih (${selectedCount})`
              : `${selectedCount} dipilih`}
        </Text>
        {selectedCount > 0 && (
          <TouchableOpacity onPress={onClearSelection} style={styles.clearButton}>
            <Ionicons name="close-circle" size={20} color="#6b7280" />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.rightSection}>
        <TouchableOpacity
          style={[styles.actionButton, styles.bindButton, selectedCount === 0 && styles.actionButtonDisabled]}
          onPress={onBind}
          disabled={selectedCount === 0}
        >
          <Ionicons name="link-outline" size={18} color="#ffffff" />
          <Text style={styles.actionButtonText}>Bind</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, styles.hargaButton, selectedCount === 0 && styles.actionButtonDisabled]}
          onPress={onEditHarga}
          disabled={selectedCount === 0}
        >
          <Ionicons name="trending-up-outline" size={18} color="#ffffff" />
          <Text style={styles.actionButtonText}>Harga</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, styles.migrateButton, selectedCount === 0 && styles.actionButtonDisabled]}
          onPress={onMigrate}
          disabled={selectedCount === 0}
        >
          <Ionicons name="swap-horizontal-outline" size={18} color="#ffffff" />
          <Text style={styles.actionButtonText}>Migrate</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef3c7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#fbbf24',
  },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    flexShrink: 1,
  },
  selectAllButton: {
    padding: 4,
  },
  countText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
  },
  clearButton: {
    padding: 4,
  },
  rightSection: {
    flexDirection: 'row',
    gap: 6,
    marginLeft: 8,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    minWidth: 60,
    justifyContent: 'center',
  },
  actionButtonDisabled: {
    opacity: 0.4,
  },
  bindButton: {
    backgroundColor: '#3b82f6',
  },
  migrateButton: {
    backgroundColor: '#10b981',
  },
  hargaButton: {
    backgroundColor: '#f97316',
  },
  actionButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#ffffff',
  },
});

export default SelectionBar;

