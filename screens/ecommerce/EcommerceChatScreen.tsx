import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Alert,
  ScrollView,
} from 'react-native';
import ApiService from '../../services/api';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect, DrawerActions } from '@react-navigation/native';
import { useChatList } from './chat/hooks/useChatList';
import { useWebSocket } from './chat/hooks/useWebSocket';
import ChatListItem from './chat/components/ChatListItem';
import ChatRangkumanAI from './chat/components/ChatRangkumanAI';
import { showMessage } from 'react-native-flash-message';
import {
  IChatList,
  PlatformFilter,
  ReadStatusFilter,
  ReplyStatusFilter,
  isChatReplied,
  IWebSocketChatEvent,
  IWebSocketReplyEvent,
} from './chat/types/chat.types';
import UnpaidTemplateModal from '../../components/ecommerce/UnpaidTemplateModal';
import ChatAutoReplyAIModal, { BetaBadge } from '../../components/ecommerce/ChatAutoReplyAIModal';

export default function EcommerceChatScreen() {
  const navigation = useNavigation();
  const [templateModalVisible, setTemplateModalVisible] = useState<boolean>(false);
  const [aiReplyModalVisible, setAiReplyModalVisible] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('ALL');
  const [readStatusFilter, setReadStatusFilter] = useState<ReadStatusFilter>('ALL');
  const [replyStatusFilter, setReplyStatusFilter] = useState<ReplyStatusFilter>('ALL');
  const [selectedShopId, setSelectedShopId] = useState<number | 'ALL'>('ALL');
  const [shops, setShops] = useState<{ id: number; name: string }[]>([]);

  // Use custom hooks
  const { chats, rawChats, loading, error, refreshing, filters, setFilters, refresh } = useChatList();

  // Fetch shops list for Toko filter
  useEffect(() => {
    ApiService.authenticatedRequest('/get/ecommerce?shop_id_tiktok=1')
      .then((res) => {
        if (res?.status && Array.isArray(res.data)) {
          const list = res.data
            .filter((s: any) => s.status === 'APPROVED' || s.name || s.shop_name)
            .map((s: any) => ({
              id: Number(s.id),
              name: s.name || s.shop_name || s.domain || `Toko #${s.id}`,
            }));
          setShops(list);
        }
      })
      .catch(() => {});
  }, []);

  // WebSocket for real-time updates
  const handleChatReceived = (event: IWebSocketChatEvent) => {
    console.log('💬 New chat received, refreshing list...', event);
    refresh();
  };

  const handleReplyReceived = (event: IWebSocketReplyEvent) => {
    console.log('💬 New reply received, refreshing list...', event);
    refresh();
  };

  const { connected } = useWebSocket(handleChatReceived, handleReplyReceived);

  // Refresh chat list when screen comes into focus
  useFocusEffect(
    React.useCallback(() => {
      console.log('📱 [EcommerceChatScreen] Screen focused, refreshing chat list...');
      refresh();
    }, [refresh])
  );

  // Debounce search query to prevent keyboard from hiding on every keystroke
  // Search will only trigger 500ms after user stops typing
  useEffect(() => {
    console.log('⌨️ [EcommerceChatScreen] Search query changed:', searchQuery);
    const timer = setTimeout(() => {
      console.log('🔍 [EcommerceChatScreen] Debounced search query triggered:', searchQuery);
      setDebouncedSearchQuery(searchQuery);
    }, 500); // 500ms delay

    // Cleanup timer on every searchQuery change
    return () => {
      console.log('🧹 [EcommerceChatScreen] Cleaning up timer for:', searchQuery);
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Update filters when debounced search or filter changes
  // This prevents re-render on every keystroke
  useEffect(() => {
    console.log('🎯 [EcommerceChatScreen] Updating filters:', {
      platform: platformFilter,
      readStatus: readStatusFilter,
      replyStatus: replyStatusFilter,
      searchQuery: debouncedSearchQuery,
      selectedShopId: selectedShopId,
    });
    setFilters({
      platform: platformFilter,
      readStatus: readStatusFilter,
      replyStatus: replyStatusFilter,
      searchQuery: debouncedSearchQuery,
      selectedShopId: selectedShopId,
    });
  }, [debouncedSearchQuery, platformFilter, readStatusFilter, replyStatusFilter, selectedShopId, setFilters]);

  // Handle chat item press
  const handleChatPress = (chat: IChatList) => {
    // Navigate to chat detail screen
    (navigation as any).navigate('EcommerceChatDetail', {
      msgId: chat.msg_id,
      idEcommerce: chat.id_ecommerce,
      buyer: chat.buyer,
      platform: chat.platform,
      shopName: chat.shop_name || chat.toko_name || chat.name_ecommerce || chat.name,
    });
  };

  // Render filter buttons
  const renderFilterButtons = () => (
    <View style={styles.filterContainer}>
      {/* Shop / Toko filters */}
      {shops.length > 0 && (
        <View style={styles.filterRow}>
          <Text style={styles.filterLabel}>Toko:</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            nestedScrollEnabled={true}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.filterScrollContent}
          >
            <TouchableOpacity
              style={[
                styles.filterButton,
                selectedShopId === 'ALL' && styles.filterButtonActive,
              ]}
              onPress={() => setSelectedShopId('ALL')}
            >
              <Text
                style={[
                  styles.filterButtonText,
                  selectedShopId === 'ALL' && styles.filterButtonTextActive,
                ]}
              >
                Semua Toko
              </Text>
            </TouchableOpacity>

            {shops.map((shop) => (
              <TouchableOpacity
                key={shop.id}
                style={[
                  styles.filterButton,
                  selectedShopId === shop.id && styles.filterButtonActive,
                ]}
                onPress={() => setSelectedShopId((prev) => (prev === shop.id ? 'ALL' : shop.id))}
              >
                <Text
                  style={[
                    styles.filterButtonText,
                    selectedShopId === shop.id && styles.filterButtonTextActive,
                  ]}
                >
                  {shop.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Platform filters */}
      <View style={styles.filterRow}>
        <Text style={styles.filterLabel}>Platform:</Text>
        <View style={styles.filterButtons}>
          {(['ALL', 'SHOPEE', 'LAZADA', 'TIKTOK'] as PlatformFilter[]).map(
            (platform) => (
              <TouchableOpacity
                key={platform}
                style={[
                  styles.filterButton,
                  platformFilter === platform && styles.filterButtonActive,
                ]}
                onPress={() => setPlatformFilter((prev) => (prev === platform ? 'ALL' : platform))}
              >
                <Text
                  style={[
                    styles.filterButtonText,
                    platformFilter === platform && styles.filterButtonTextActive,
                  ]}
                >
                  {platform}
                </Text>
              </TouchableOpacity>
            )
          )}
        </View>
      </View>

      {/* Read status filters */}
      <View style={styles.filterRow}>
        <Text style={styles.filterLabel}>Status:</Text>
        <View style={styles.filterButtons}>
          {(['ALL', 'UNREAD', 'READ'] as ReadStatusFilter[]).map((status) => (
            <TouchableOpacity
              key={status}
              style={[
                styles.filterButton,
                readStatusFilter === status && styles.filterButtonActive,
              ]}
              onPress={() => setReadStatusFilter((prev) => (prev === status ? 'ALL' : status))}
            >
              <Text
                style={[
                  styles.filterButtonText,
                  readStatusFilter === status && styles.filterButtonTextActive,
                ]}
              >
                {status}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>
  );

  // Render empty state
  const renderEmpty = () => {
    if (loading) return null;

    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="chatbubbles-outline" size={64} color="#D1D5DB" />
        <Text style={styles.emptyTitle}>No chats found</Text>
        <Text style={styles.emptySubtitle}>
          {searchQuery || platformFilter !== 'ALL' || readStatusFilter !== 'ALL' || selectedShopId !== 'ALL'
            ? 'Try adjusting your filters'
            : 'Your customer chats will appear here'}
        </Text>
      </View>
    );
  };

  // Show error
  if (error && !refreshing) {
    return (
      <View style={styles.errorContainer}>
        <Ionicons name="alert-circle-outline" size={64} color="#EF4444" />
        <Text style={styles.errorTitle}>Error Loading Chats</Text>
        <Text style={styles.errorMessage}>{error}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={refresh}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Calculate counts for Reply Status Tabs
  const baseChatsForCounts = (rawChats || []).filter((chat) => {
    if (platformFilter !== 'ALL' && chat.platform?.toUpperCase() !== platformFilter) return false;
    if (selectedShopId !== 'ALL') {
      const targetShopId = Number(selectedShopId);
      const matchShop =
        Number(chat.id_ecommerce) === targetShopId ||
        Number((chat as any).shop_id) === targetShopId ||
        Number((chat as any).id_shop) === targetShopId;
      if (!matchShop) return false;
    }
    return true;
  });

  const totalAll = baseChatsForCounts.length;
  const totalUnreplied = baseChatsForCounts.filter((c) => !isChatReplied(c)).length;
  const totalReplied = baseChatsForCounts.filter((c) => isChatReplied(c)).length;

  return (
    <SafeAreaView style={styles.container}>
      {/* Header with Hamburger Menu */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.hamburgerButton}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={28} color="#f59e0b" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Ecommerce Chat</Text>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerIconButton}
            onPress={() => setAiReplyModalVisible(true)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="hardware-chip-outline" size={22} color="#4F46E5" />
            <View style={{ position: 'absolute', top: -4, right: -8 }}>
              <BetaBadge small />
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerIconButton}
            onPress={() => setTemplateModalVisible(true)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="notifications-outline" size={22} color="#f59e0b" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Rangkuman AI chat 3 hari terakhir (disusun di server, hanya dibaca di sini) */}
      <ChatRangkumanAI
        onOpenChat={(idEcommerce, msgId) => {
          const chat = rawChats.find(
            (c: IChatList) => String(c.msg_id) === String(msgId) && Number(c.id_ecommerce) === Number(idEcommerce)
          );
          if (!chat) return false;
          handleChatPress(chat);
          return true;
        }}
        onSearchBuyer={(name) => setSearchQuery(name)}
        onNotify={(message) => showMessage({ message, type: 'info', duration: 3500 })}
      />

      {/* Search bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color="#9CA3AF" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by buyer name..."
          placeholderTextColor="#9CA3AF"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Ionicons name="close-circle" size={20} color="#9CA3AF" />
          </TouchableOpacity>
        )}
      </View>

      {/* Reply Status Tabs (Segmented Control: Semua / Belum Dibalas / Sudah Dibalas) */}
      <View style={styles.replyTabsContainer}>
        {/* Tab Semua */}
        <TouchableOpacity
          style={[
            styles.replyTab,
            replyStatusFilter === 'ALL' && styles.replyTabAllActive,
          ]}
          onPress={() => setReplyStatusFilter('ALL')}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.replyTabText,
              replyStatusFilter === 'ALL' && styles.replyTabTextActive,
            ]}
          >
            Semua
          </Text>
          <View
            style={[
              styles.replyTabBadge,
              replyStatusFilter === 'ALL'
                ? styles.replyTabBadgeAllActive
                : styles.replyTabBadgeAllInactive,
            ]}
          >
            <Text
              style={[
                styles.replyTabBadgeText,
                replyStatusFilter === 'ALL'
                  ? styles.replyTabBadgeTextAllActive
                  : styles.replyTabBadgeTextAllInactive,
              ]}
            >
              {totalAll}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Tab Belum Dibalas */}
        <TouchableOpacity
          style={[
            styles.replyTab,
            replyStatusFilter === 'UNREPLIED' && styles.replyTabUnrepliedActive,
          ]}
          onPress={() => setReplyStatusFilter('UNREPLIED')}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.replyTabText,
              replyStatusFilter === 'UNREPLIED' && styles.replyTabTextActive,
            ]}
          >
            Belum Dibalas
          </Text>
          <View
            style={[
              styles.replyTabBadge,
              replyStatusFilter === 'UNREPLIED'
                ? styles.replyTabBadgeUnrepliedActive
                : styles.replyTabBadgeUnrepliedInactive,
            ]}
          >
            <Text
              style={[
                styles.replyTabBadgeText,
                replyStatusFilter === 'UNREPLIED'
                  ? styles.replyTabBadgeTextUnrepliedActive
                  : styles.replyTabBadgeTextUnrepliedInactive,
              ]}
            >
              {totalUnreplied}
            </Text>
          </View>
        </TouchableOpacity>

        {/* Tab Sudah Dibalas */}
        <TouchableOpacity
          style={[
            styles.replyTab,
            replyStatusFilter === 'REPLIED' && styles.replyTabRepliedActive,
          ]}
          onPress={() => setReplyStatusFilter('REPLIED')}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.replyTabText,
              replyStatusFilter === 'REPLIED' && styles.replyTabTextActive,
            ]}
          >
            Sudah Dibalas
          </Text>
          <View
            style={[
              styles.replyTabBadge,
              replyStatusFilter === 'REPLIED'
                ? styles.replyTabBadgeRepliedActive
                : styles.replyTabBadgeRepliedInactive,
            ]}
          >
            <Text
              style={[
                styles.replyTabBadgeText,
                replyStatusFilter === 'REPLIED'
                  ? styles.replyTabBadgeTextRepliedActive
                  : styles.replyTabBadgeTextRepliedInactive,
              ]}
            >
              {totalReplied}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Filters (Rendered fixed outside FlatList to prevent unmounting scroll views) */}
      {renderFilterButtons()}

      {/* WebSocket status */}
      <View style={styles.statusBar}>
        <View style={styles.statusIndicator}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: connected ? '#10B981' : '#EF4444' },
            ]}
          />
          <Text style={styles.statusText}>
            {connected ? 'Connected' : 'Disconnected'}
          </Text>
        </View>
        <Text style={styles.chatCount}>
          {chats.length} {chats.length === 1 ? 'chat' : 'chats'}
        </Text>
      </View>

      {/* Chat list container with overlay loading */}
      <View style={{ flex: 1 }}>
        {loading && !refreshing && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color="#f59e0b" />
            <Text style={styles.loadingText}>Loading chats...</Text>
          </View>
        )}

        <FlatList
          data={chats}
          keyExtractor={(item) => item.msg_id}
          renderItem={({ item }) => (
            <ChatListItem chat={item} onPress={handleChatPress} />
          )}
          ListEmptyComponent={renderEmpty}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={['#f59e0b']}
              tintColor="#f59e0b"
            />
          }
          contentContainerStyle={chats.length === 0 ? styles.emptyList : undefined}
        />
      </View>

      {/* Unpaid Template Settings Modal */}
      <UnpaidTemplateModal
        visible={templateModalVisible}
        onClose={() => setTemplateModalVisible(false)}
      />

      {/* Balas Otomatis AI (Beta) */}
      <ChatAutoReplyAIModal
        visible={aiReplyModalVisible}
        onClose={() => setAiReplyModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb'
  },
  hamburgerButton: { padding: 5 },
  headerTitle: { fontSize: 18, fontWeight: '600', color: '#111827', flex: 1, textAlign: 'center' },
  headerRight: { minWidth: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 },
  headerIconButton: { padding: 4 },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#6B7280',
    fontWeight: '600',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    margin: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
    color: '#111827',
  },
  filterContainer: {
    backgroundColor: 'white',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  filterRow: {
    marginBottom: 8,
  },
  filterLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 6,
  },
  filterButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterScrollContent: {
    flexDirection: 'row',
    gap: 6,
    paddingRight: 12,
  },
  filterButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  filterButtonActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#f59e0b',
  },
  filterButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  filterButtonTextActive: {
    color: '#f59e0b',
  },
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  statusIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12,
    color: '#6B7280',
  },
  chatCount: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  emptyList: {
    flexGrow: 1,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#374151',
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#9CA3AF',
    marginTop: 8,
    textAlign: 'center',
    paddingHorizontal: 40,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#F9FAFB',
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#374151',
    marginTop: 16,
  },
  errorMessage: {
    fontSize: 14,
    color: '#9CA3AF',
    marginTop: 8,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 20,
    backgroundColor: '#f59e0b',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
  replyTabsContainer: {
    flexDirection: 'row',
    backgroundColor: 'white',
    paddingHorizontal: 12,
    paddingTop: 2,
    paddingBottom: 8,
    gap: 8,
  },
  replyTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    gap: 5,
  },
  replyTabAllActive: {
    backgroundColor: '#2563eb', // Primary Blue
  },
  replyTabUnrepliedActive: {
    backgroundColor: '#ea580c', // Dark Orange
  },
  replyTabRepliedActive: {
    backgroundColor: '#16a34a', // Green
  },
  replyTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  replyTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  replyTabBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 10,
    minWidth: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyTabBadgeAllInactive: {
    backgroundColor: '#E5E7EB',
  },
  replyTabBadgeAllActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  replyTabBadgeUnrepliedInactive: {
    backgroundColor: '#fed7aa', // Light Orange badge
  },
  replyTabBadgeUnrepliedActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  replyTabBadgeRepliedInactive: {
    backgroundColor: '#bbf7d0', // Light Green badge
  },
  replyTabBadgeRepliedActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  replyTabBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  replyTabBadgeTextAllInactive: {
    color: '#374151',
  },
  replyTabBadgeTextAllActive: {
    color: '#FFFFFF',
  },
  replyTabBadgeTextUnrepliedInactive: {
    color: '#9a3412', // Dark Orange text
  },
  replyTabBadgeTextUnrepliedActive: {
    color: '#FFFFFF',
  },
  replyTabBadgeTextRepliedInactive: {
    color: '#166534', // Dark Green text
  },
  replyTabBadgeTextRepliedActive: {
    color: '#FFFFFF',
  },
});

