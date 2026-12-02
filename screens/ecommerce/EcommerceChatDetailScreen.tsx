import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  Text,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ApiService from '../../services/api';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import moment from 'moment';
import { useChatMessages } from './chat/hooks/useChatMessages';
import { useChatTemplates } from './chat/hooks/useChatTemplates';
import { useWebSocket } from './chat/hooks/useWebSocket';
import { useGlobalChat } from '../../context/ChatContext';
import ChatHeader from './chat/components/ChatHeader';
import ChatMessage from './chat/components/ChatMessage';
import ChatInput from './chat/components/ChatInput';
import OrderListPanel from './chat/components/OrderListPanel';
import OrderDetailSheet from './chat/components/OrderDetailSheet';
import ProductListPanel from './chat/components/ProductListPanel';
import ChatTemplatePanel from './chat/components/ChatTemplatePanel';
import ChatAiSaran from './chat/components/ChatAiSaran';
import {
  IChatBuyer,
  IChatTemplate,
  IWebSocketChatEvent,
  IWebSocketReplyEvent,
} from './chat/types/chat.types';
import { fetchOrders, IOrder } from '../../services/ecommerce/orderService';
import { IProduct } from '../../services/ecommerce/productService';
import { expandShortcuts } from '../../services/ecommerce/chatTemplateService';
import {
  loadingTimeEstimator,
  LoadingEstimate,
  LoadingProgress,
} from '../../services/ecommerce/loadingTimeEstimator';

type ChatDetailRouteParams = {
  msgId: string;
  idEcommerce: number;
  buyer: IChatBuyer;
  platform: string;
  shopName?: string;
};

export default function EcommerceChatDetailScreen() {
  const route = useRoute<RouteProp<{ params: ChatDetailRouteParams }, 'params'>>();
  const navigation = useNavigation();
  const flatListRef = useRef<FlatList>(null);
  const { setCurrentActiveChatMsgId } = useGlobalChat();

  const { msgId, idEcommerce, buyer, platform, shopName } = route.params;
  const [resolvedShopName, setResolvedShopName] = useState<string | undefined>(shopName);

  useEffect(() => {
    if (!resolvedShopName && idEcommerce) {
      ApiService.authenticatedRequest('/get/ecommerce?shop_id_tiktok=1')
        .then((res) => {
          if (res?.status && Array.isArray(res.data)) {
            const found = res.data.find((s: any) => Number(s.id) === Number(idEcommerce));
            if (found) {
              setResolvedShopName(found.name || found.shop_name);
            }
          }
        })
        .catch(() => {});
    }
  }, [idEcommerce, resolvedShopName]);

  // Use custom hooks - pass buyer.id for Shopee send message
  const { messages, loading, error, sendMessage, sendImage, sendVideo, sendProduct, refresh } =
    useChatMessages(msgId, idEcommerce, buyer?.id ? String(buyer.id) : undefined);

  // Template list state & hook
  const {
    groups: templateGroups,
    templates: chatTemplates,
    ungrouped: ungroupedTemplates,
    loading: loadingTemplates,
    refresh: refreshTemplates,
  } = useChatTemplates();

  const [showTemplatePanel, setShowTemplatePanel] = useState(false);
  const [insertedText, setInsertedText] = useState<string | null>(null);

  // Track if this is initial load to prevent auto-scroll loop
  const isInitialLoadRef = useRef(true);
  const previousMessageCountRef = useRef(0);

  // Order list state
  const [showOrderList, setShowOrderList] = useState(false);
  const [orderListData, setOrderListData] = useState<IOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [cancelOrderFetch, setCancelOrderFetch] = useState(false);

  // Product list state (data fetching/pagination is handled inside ProductListPanel)
  const [showProductList, setShowProductList] = useState(false);
  const [sendingProductId, setSendingProductId] = useState<string | null>(null);
  const sendingProductRef = useRef(false);

  // Loading time estimation state
  const [loadingEstimate, setLoadingEstimate] = useState<LoadingEstimate | null>(null);
  const [loadingProgress, setLoadingProgress] = useState<LoadingProgress | null>(null);
  const loadingStartTimeRef = useRef<number>(0);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Order detail sheet state
  const [selectedOrder, setSelectedOrder] = useState<IOrder | null>(null);
  const [showOrderDetail, setShowOrderDetail] = useState(false);

  // WebSocket for real-time updates
  const handleChatReceived = (event: IWebSocketChatEvent) => {
    // Only refresh if this is the current chat
    if (event.msg_id === msgId) {
      console.log('💬 New message in current chat, refreshing...', event);
      refresh();
    }
  };

  const handleReplyReceived = (event: IWebSocketReplyEvent) => {
    // Only refresh if this is the current chat
    if (event.msg_id === msgId) {
      console.log('💬 New reply in current chat, refreshing...', event);
      refresh();
    }
  };

  useWebSocket(handleChatReceived, handleReplyReceived);

  // Initialize loading time estimator
  useEffect(() => {
    loadingTimeEstimator.initialize();
  }, []);

  // Fetch messages on mount
  useEffect(() => {
    refresh();
    setCurrentActiveChatMsgId(msgId);
    
    return () => {
      setCurrentActiveChatMsgId(null);
    };
  }, [msgId, idEcommerce, setCurrentActiveChatMsgId]);

  // Auto-scroll to bottom ONLY when:
  // 1. Initial load (first time opening chat)
  // 2. New message received (message count increased)
  // NOT when user manually scrolls up
  useEffect(() => {
    if (messages.length > 0 && flatListRef.current) {
      // Check if this is initial load or new message
      const isNewMessage = messages.length > previousMessageCountRef.current;

      if (isInitialLoadRef.current || isNewMessage) {
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: !isInitialLoadRef.current });
        }, 100);

        // Mark initial load as complete
        isInitialLoadRef.current = false;
      }

      // Update previous message count
      previousMessageCountRef.current = messages.length;
    }
  }, [messages]);

  // Handle back button - navigate back to chat list
  const handleBack = () => {
    // Navigate back to EcommerceChatMain screen instead of using goBack()
    // This ensures we always go to the chat list, not the main screen
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      (navigation as any).navigate('EcommerceChatMain');
    }
  };

  // Handle send text
  const handleSendText = async (text: string) => {
    const finalContent = expandShortcuts(text, chatTemplates);
    await sendMessage(finalContent);
    // Auto-scroll to bottom after sending
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  // Handle send image
  const handleSendImage = async (imageUri: string) => {
    await sendImage(imageUri);
    // Auto-scroll to bottom after sending
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  // Handle send video
  const handleSendVideo = async (videoUri: string) => {
    const { localOnly } = await sendVideo(videoUri);
    if (localOnly) {
      Alert.alert(
        'Video tersimpan',
        'Marketplace ini belum mendukung pengiriman video lewat chat, jadi video hanya tersimpan di server dan belum diterima pembeli.'
      );
    } else {
      Alert.alert(
        'Video terkirim',
        'Video tersimpan sebagai bukti. Karena aturan Shopee, pembeli menerima thumbnail video dan pesan keterangan (bukan file video).'
      );
    }
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  // Handle toggle order list
  const handleToggleOrderList = async () => {
    if (!showOrderList) {
      setShowProductList(false);
      setShowTemplatePanel(false);
      // Show panel first, then fetch orders
      setShowOrderList(true);
      // Fetch orders (loading indicator will be visible)
      await handleFetchOrders();
    } else {
      // Close panel
      setShowOrderList(false);
    }
  };

  // Handle toggle template list
  const handleToggleTemplateList = () => {
    if (!showTemplatePanel) {
      setShowOrderList(false);
      setShowProductList(false);
      setShowTemplatePanel(true);
    } else {
      setShowTemplatePanel(false);
    }
  };

  // Handle select template
  const handleSelectTemplate = async (template: IChatTemplate, autoSend?: boolean) => {
    setShowTemplatePanel(false);
    if (autoSend) {
      await handleSendText(template.content);
    } else {
      setInsertedText(template.content);
    }
  };

  // Start progress tracking
  const startProgressTracking = (estimate: LoadingEstimate) => {
    loadingStartTimeRef.current = Date.now();
    setLoadingEstimate(estimate);

    // Update progress every 500ms
    progressIntervalRef.current = setInterval(() => {
      const progress = loadingTimeEstimator.calculateProgress(
        loadingStartTimeRef.current,
        estimate
      );
      setLoadingProgress(progress);
    }, 500);
  };

  // Stop progress tracking
  const stopProgressTracking = () => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
    setLoadingProgress(null);
  };

  // Handle fetch orders
  const handleFetchOrders = async () => {
    setLoadingOrders(true);
    setCancelOrderFetch(false);

    // Mode cepat (database lokal) biasanya selesai dalam beberapa detik; estimasi tetap kecil, bukan rata-rata riwayat
    // (riwayat bersama dengan layar lain sempat menampilkan "~391 detik").
    const estimate: LoadingEstimate = { estimatedSeconds: 4, estimatedRange: { min: 1, max: 12 }, confidence: 'low' };
    startProgressTracking(estimate);

    try {
      console.log('📦 [ChatDetail] Fetching orders for idEcommerce:', idEcommerce);
      console.log('⏱️ [ChatDetail] Estimated loading time:', {
        seconds: estimate.estimatedSeconds,
        range: `${estimate.estimatedRange.min}-${estimate.estimatedRange.max}s`,
        confidence: estimate.confidence,
      });

      // Get date range (last 30 days)
      const endDate = moment().unix();
      const startDate = moment().subtract(30, 'days').unix();

      // Hanya order pembeli ini (server: mode cepat_chat), bukan seluruh order toko 30 hari
      const result = await fetchOrders(idEcommerce, startDate, endDate, {
        id: buyer?.id ? String(buyer.id) : undefined,
        name: buyer?.name,
      });

      // Calculate actual loading time
      const loadingDuration = Date.now() - loadingStartTimeRef.current;

      // Check if user cancelled the fetch
      if (cancelOrderFetch) {
        console.log('⚠️ [ChatDetail] Order fetch cancelled by user');
        setOrderListData([]);
        stopProgressTracking();
        return;
      }

      if (result.status && result.data) {
        console.log('✅ [ChatDetail] Orders fetched:', result.data.length);
        console.log('⏱️ [ChatDetail] Actual loading time:', (loadingDuration / 1000).toFixed(1), 'seconds');

        // Durasi chat sengaja TIDAK dicatat ke riwayat estimasi bersama (mencemari estimasi layar lain)

        // Debug: Log first order to see structure
        if (result.data.length > 0) {
          console.log('📦 [ChatDetail] First order structure:', JSON.stringify(result.data[0], null, 2));

          // Check items/products structure
          const firstOrder = result.data[0];
          const items = firstOrder.items || firstOrder.products || [];
          if (items.length > 0) {
            console.log('📦 [ChatDetail] First item structure:', JSON.stringify(items[0], null, 2));
          }
        }

        // Show ALL orders (same as web version)
        setOrderListData(result.data);
      } else {
        console.log('⚠️ [ChatDetail] No orders found');
        setOrderListData([]);
      }
    } catch (error) {
      console.error('❌ [ChatDetail] Error fetching orders:', error);
      setOrderListData([]);
    } finally {
      stopProgressTracking();
      setLoadingOrders(false);
    }
  };

  // Handle cancel order loading
  const handleCancelOrderLoading = () => {
    console.log('🚫 [ChatDetail] Cancelling order fetch...');
    setCancelOrderFetch(true);
    stopProgressTracking();
    setLoadingOrders(false);
    setShowOrderList(false);
  };

  // Handle order press - navigate directly to OrderDetail screen
  const handleOrderPress = (order: IOrder) => {
    const orderId = order.invoice || order.order_number || order.id || order.booking_sn || '';
    console.log('📦 [ChatDetail] Order pressed, navigating to OrderDetail screen:', orderId, 'id_ecommerce:', order.id_ecommerce || idEcommerce);

    if (orderId) {
      (navigation as any).navigate('OrderDetail', {
        id: orderId,
        id_ecommerce: order.id_ecommerce || idEcommerce,
        booking_sn: order.booking_sn || undefined,
      });
    } else {
      setSelectedOrder(order);
      setShowOrderDetail(true);
    }
  };

  // Handle close order detail sheet
  const handleCloseOrderDetail = () => {
    setShowOrderDetail(false);
    setSelectedOrder(null);
  };

  // Handle accept order
  const handleAcceptOrder = (order: IOrder) => {
    // Show ActionSheet/Alert to choose between Pickup and Dropoff
    Alert.alert(
      'Terima Pesanan',
      'Pilih metode pengiriman:',
      [
        {
          text: 'Pickup',
          onPress: () => processAcceptOrder(order, 'pickup'),
        },
        {
          text: 'Dropoff',
          onPress: () => processAcceptOrder(order, 'dropoff'),
        },
        {
          text: 'Batal',
          style: 'cancel',
        },
      ]
    );
  };

  const processAcceptOrder = async (order: IOrder, method_ship: 'pickup' | 'dropoff') => {
    try {
      setLoadingOrders(true);

      const isBookingOrder = order.platform === 'SHOPEE' && order.booking_sn ? true : false;

      let response;
      if (isBookingOrder) {
        // Build payload for booking order
        const bookingBody = [{
          id_ecommerce: order.id_ecommerce || idEcommerce,
          order_id: String(order.booking_sn),
          method_ship
        }];

        response = await ApiService.authenticatedRequest("/ecommerce/shopee/ship_booking", {
          method: "POST",
          body: JSON.stringify(bookingBody)
        });
      } else {
        // Build payload for standard order
        const itemIds = order.items ? order.items.map((i: any) => i.itemId_blibli).filter(Boolean) : undefined;
        // In mobile, we don't have item_pack_id easily accessible from IOrder, 
        // but the backend accepts it as optional

        const standardBody = [{
          id_ecommerce: order.id_ecommerce || idEcommerce,
          order_id: order.id,
          package_id: order.package_id,
          method_ship,
          item_id_blibli: itemIds,
        }];

        response = await ApiService.authenticatedRequest("/ecommerce/order/accept", {
          method: "POST",
          body: JSON.stringify(standardBody)
        });
      }

      console.log('📦 [ChatDetail] Accept Order Response:', response);

      if (response && response.status) {
        const dataResult = response.data;
        // The endpoint usually returns an array of results matching the input array
        const res = Array.isArray(dataResult) ? dataResult[0] : dataResult;

        if (res?.status === "rejected") {
          Alert.alert("Gagal Terima Pesanan", res.reason || "Terjadi kesalahan");
        } else if (res?.value || res?.status === "fulfilled") {
          Alert.alert("Sukses", "Pesanan berhasil diterima");
          // Refresh orders list
          handleFetchOrders();
        } else if (res && res.value === false) {
          Alert.alert("Gagal", "Gagal proses, silahkan coba lagi beberapa saat");
        } else {
          // Maybe the structure is directly { status: true, data: ... } with no array
          Alert.alert("Sukses", "Pesanan berhasil diterima");
          handleFetchOrders();
        }
      } else {
        Alert.alert("Gagal", response?.reason || response?.message || "Terjadi kesalahan pada server");
      }
    } catch (error: any) {
      console.error('❌ [ChatDetail] Error accepting order:', error);
      Alert.alert("Error", error?.message || "Terjadi kesalahan. Silahkan coba lagi.");
    } finally {
      if (!cancelOrderFetch) {
        setLoadingOrders(false);
      }
    }
  };

  // ============================================
  // PRODUCT LIST FUNCTIONS
  // ============================================

  // Toggle product list panel (data fetching/pagination handled inside ProductListPanel)
  const handleToggleProductList = () => {
    console.log('📦 [ChatDetail] Toggle product list, current state:', showProductList);

    if (!showProductList) {
      setShowOrderList(false);
      setShowTemplatePanel(false);
      setShowProductList(true);
    } else {
      setShowProductList(false);
    }
  };

  // Handle product press - send product message
  const handleProductPress = async (product: IProduct) => {
    // Cegah kirim ganda: pengiriman + muat ulang pesan butuh beberapa detik, tap berikutnya diabaikan sampai selesai
    if (sendingProductRef.current) return;
    console.log('📦 [ChatDetail] Product selected:', {
      id: product.id,
      product_id: product.product_id,
      nama: product.nama,
    });

    // Use product_id if available, otherwise use id
    const productId = product.product_id || product.id.toString();

    sendingProductRef.current = true;
    setSendingProductId(productId);
    try {
      await sendProduct(productId);
      console.log('✅ [ChatDetail] Product message sent, panel will close');
    } finally {
      sendingProductRef.current = false;
      setSendingProductId(null);
    }

    // Close product panel
    setShowProductList(false);
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  // Render empty state
  const renderEmpty = () => {
    if (loading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#f59e0b" />
          <Text style={styles.loadingText}>Memuat pesan...</Text>
        </View>
      );
    }

    return (
      <View style={styles.centerContainer}>
        <Ionicons name="chatbubbles-outline" size={48} color="#D1D5DB" style={{ marginBottom: 8 }} />
        <Text style={styles.emptyText}>Belum ada pesan</Text>
        <Text style={styles.emptySubtext}>Mulai percakapan dengan pembeli ini!</Text>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <View style={styles.innerContainer}>
        {/* Header */}
        <ChatHeader buyer={buyer} platform={platform} shopName={resolvedShopName || shopName} onBack={handleBack} />

        {/* Messages */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item, index) => `${item.id}-${index}`}
          renderItem={({ item }) => (
            <ChatMessage message={item} isCurrentUser={item.from === 'seller'} />
          )}
          ListEmptyComponent={renderEmpty}
          contentContainerStyle={
            messages.length === 0 ? styles.emptyList : styles.messagesList
          }
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        />

        {/* Order List Panel */}
        <OrderListPanel
          visible={showOrderList}
          orders={orderListData}
          buyer={buyer}
          loading={loadingOrders}
          loadingProgress={loadingProgress}
          onClose={() => setShowOrderList(false)}
          onOrderPress={handleOrderPress}
          onAcceptOrder={handleAcceptOrder}
          onCancelLoading={handleCancelOrderLoading}
        />

        {/* Product List Panel */}
        <ProductListPanel
          visible={showProductList}
          idEcommerce={idEcommerce}
          onClose={() => setShowProductList(false)}
          onProductPress={handleProductPress}
          sendingProductId={sendingProductId}
        />

        {/* Chat Template Panel */}
        <ChatTemplatePanel
          visible={showTemplatePanel}
          groups={templateGroups}
          templates={chatTemplates}
          ungrouped={ungroupedTemplates}
          loading={loadingTemplates}
          onClose={() => setShowTemplatePanel(false)}
          onSelectTemplate={handleSelectTemplate}
          onRefresh={refreshTemplates}
        />

        {/* Saran balasan AI (draf; admin yang mengirim) */}
        <ChatAiSaran
          idEcommerce={idEcommerce}
          msgId={msgId}
          lastBuyerKey={(() => {
            const last: any = messages[messages.length - 1];
            return last && last.from !== 'seller' ? `${messages.length}:${last.id}:${last.timestamp}` : null;
          })()}
          onPick={(text) => setInsertedText(text)}
        />

        {/* Input */}
        <ChatInput
          onSendText={handleSendText}
          onSendImage={handleSendImage}
          onSendVideo={handleSendVideo}
          onToggleOrderList={handleToggleOrderList}
          onToggleProductList={handleToggleProductList}
          onToggleTemplateList={handleToggleTemplateList}
          templates={chatTemplates}
          insertedText={insertedText}
          onClearInsertedText={() => setInsertedText(null)}
          disabled={loading}
        />
      </View>

      {/* Order Detail Sheet */}
      <OrderDetailSheet
        visible={showOrderDetail}
        order={selectedOrder}
        onClose={handleCloseOrderDetail}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  innerContainer: {
    flex: 1,
  },
  messagesList: {
    paddingVertical: 8,
  },
  emptyList: {
    flexGrow: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#6B7280',
  },
  errorText: {
    fontSize: 16,
    color: '#EF4444',
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#374151',
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9CA3AF',
    marginTop: 8,
  },
});

