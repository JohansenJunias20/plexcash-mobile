import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AttachmentUploader from '../../../components/AttachmentUploader';
import { ValasAttachmentType } from './valasShared';

export interface LampiranTarget {
  type: ValasAttachmentType;
  id: number;
  title: string;
}

interface Props {
  target: LampiranTarget | null;
  isGDriveConnected: boolean;
  onClose: () => void;
}

// Lampiran transaksi valas yang sudah tersimpan (dari daftar riwayat): upload langsung tertaut ke transaksi.
export default function LampiranValasModal({ target, isGDriveConnected, onClose }: Props) {
  return (
    <Modal visible={!!target} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            {target?.title || 'Lampiran'}
          </Text>
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={26} color="#374151" />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          {target ? (
            <AttachmentUploader
              key={`${target.type}-${target.id}`}
              transactionType={target.type}
              transactionId={target.id}
              isGDriveConnected={isGDriveConnected}
            />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    gap: 12,
  },
  title: { flex: 1, fontSize: 17, fontWeight: '700', color: '#111827' },
});
