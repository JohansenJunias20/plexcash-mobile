import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { io, Socket } from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ApiService from '../services/api';
import { useAuth } from './AuthContext';

// NOTE: bukan wss://ws-1706.plexseller.com:99 — domain itu diproxy ke service webhook/printer
// (ps_webhook-koi-1), bukan ke server utama yang punya room `orders:${database_name}`.
const WEBSOCKET_URL = 'wss://app.plexseller.com';
const STORAGE_KEY = 'orderAlarmEnabled';

export interface INewOrderEvent {
  id_ecommerce: number;
  order_id: string;
  platform: string;
  buyer: string;
  total: string;
  items: string[];
  nama_kurir?: string | null;
}

interface OrderAlarmContextProps {
  enabled: boolean;
  setEnabled: (value: boolean) => void;
  activeOrder: INewOrderEvent | null;
  dismiss: () => void;
}

const OrderAlarmContext = createContext<OrderAlarmContextProps | undefined>(undefined);

export const OrderAlarmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [enabled, setEnabledState] = useState(false);
  const [activeOrder, setActiveOrder] = useState<INewOrderEvent | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const databaseNameRef = useRef<string | null>(null);
  const { isAuthenticated } = useAuth();

  // Load persisted toggle (default OFF — must be explicitly enabled by user)
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((value) => {
      if (value !== null) setEnabledState(value === 'true');
    });
  }, []);

  const setEnabled = useCallback((value: boolean) => {
    setEnabledState(value);
    AsyncStorage.setItem(STORAGE_KEY, value ? 'true' : 'false');
  }, []);

  const dismiss = useCallback(() => {
    setActiveOrder(null);
  }, []);

  // Join room tenant. Pakai database_name hasil cache bila ada (reconnect setelah server restart
  // langsung subscribe tanpa menunggu REST yang saat itu sering masih gagal/lambat), lalu retry
  // resolve database_name sampai berhasil — kalau gagal sekali, socket "terhubung tapi tidak
  // subscribe" dan alarm tidak pernah bunyi sampai app dibuka ulang.
  // `cancelled` = true saat efek koneksi dibersihkan (logout/ganti akun) supaya hasil lama tidak
  // men-subscribe socket yang sudah tidak dipakai.
  const subscribeToOrders = useCallback(async (socket: Socket, cancelled: () => boolean) => {
    if (databaseNameRef.current && socket.connected) {
      socket.emit('orders:subscribe', { database_name: databaseNameRef.current });
      return;
    }
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        const result = await ApiService.getCurrentDatabase();
        if (cancelled() || !socket.connected) return;
        if (result.status && result.data) {
          databaseNameRef.current = result.data;
          socket.emit('orders:subscribe', { database_name: result.data });
          return;
        }
      } catch (err) {
        console.error('❌ [OrderAlarmContext] Failed to resolve database_name:', err);
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(2000 * attempt, 10000)));
      if (cancelled() || !socket.connected) return;
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      databaseNameRef.current = null;
      return;
    }

    let isCancelled = false;
    const cancelled = () => isCancelled;

    console.log('🔌 [OrderAlarmContext] Connecting to WebSocket...', WEBSOCKET_URL);
    const socket = io(WEBSOCKET_URL, {
      transports: ['websocket'],
      reconnection: true,
      // Jangan pernah menyerah: server web sering restart saat deploy (beberapa detik 502), dan
      // dulu `reconnectionAttempts: 5` membuat klien berhenti mencoba permanen sampai app dibuka ulang.
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });

    socket.on('connect', () => {
      console.log('✅ [OrderAlarmContext] Connected to WebSocket');
      // Re-subscribe on every (re)connect — server does not persist room membership across reconnects
      subscribeToOrders(socket, cancelled);
    });

    // Android/iOS sering mematikan koneksi socket saat app di background. Begitu app kembali ke
    // foreground: sambungkan ulang kalau terputus, kalau masih tersambung subscribe ulang
    // (idempotent di server) untuk jaga-jaga room hilang tanpa disadari.
    const appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state !== 'active') return;
      if (!socket.connected) {
        socket.connect();
      } else {
        subscribeToOrders(socket, cancelled);
      }
    });

    // Server hanya broadcast 'new_order_instant' SETELAH kurir dikonfirmasi instan/sameday
    // di background (retry + fallback fetch API marketplace — data kurir sering belum tersedia
    // persis saat order baru masuk). Jangan filter ulang di sini pakai nama_kurir dari payload,
    // karena field itu boleh jadi belum terisi di saat broadcast pertama 'new_order' (non-alarm).
    socket.on('new_order_instant', (event: INewOrderEvent) => {
      console.log('🔔 [OrderAlarmContext] New instant order confirmed:', event);
      setActiveOrder(event);
    });

    socket.on('connect_error', (err) => {
      console.error('❌ [OrderAlarmContext] Connection error:', err.message);
    });

    socket.on('disconnect', (reason) => {
      console.log('❌ [OrderAlarmContext] Disconnected from WebSocket:', reason);
    });

    socketRef.current = socket;

    return () => {
      isCancelled = true;
      appStateSub.remove();
      if (databaseNameRef.current) {
        socket.emit('orders:unsubscribe', { database_name: databaseNameRef.current });
      }
      databaseNameRef.current = null;
      socket.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, subscribeToOrders]);

  return (
    <OrderAlarmContext.Provider
      value={{
        enabled,
        setEnabled,
        // Toggle is enforced here too (not just at trigger time) so a disabled toggle
        // never surfaces an alarm even if an event slips in right as it's switched off.
        activeOrder: enabled ? activeOrder : null,
        dismiss,
      }}
    >
      {children}
    </OrderAlarmContext.Provider>
  );
};

export const useOrderAlarm = () => {
  const context = useContext(OrderAlarmContext);
  if (context === undefined) {
    throw new Error('useOrderAlarm must be used within an OrderAlarmProvider');
  }
  return context;
};
