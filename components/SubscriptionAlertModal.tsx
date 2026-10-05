import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/api';
import { useRequestGuard } from '../hooks/useRequestGuard';
import { navigationRef } from '../navigation/navigationRef';

interface Billing {
  blocked: boolean;
  enforced: boolean;
  deadline_at: string | null;
  days_left: number | null;
  grace_days: number;
  amount_due: number;
}

const PAY_ROUTE = 'MySubscription';
const RECHECK_MS = 20000;

/**
 * Peringatan saldo negatif.
 *  - Batas bayar belum lewat: modal peringatan biasa (bisa ditutup setelah hitung mundur 5 detik).
 *  - Batas bayar lewat (blocked dari server): modal TIDAK bisa ditutup sampai saldo lunas.
 * Di iOS tidak ada tombol/petunjuk pembayaran (App Store 3.1.1); hanya pemberitahuan dan tombol Keluar.
 */
const SubscriptionAlertModal = () => {
  const { isAuthenticated, signOut } = useAuth();
  const { begin, isCurrent, invalidate } = useRequestGuard();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const [canClose, setCanClose] = useState(false);
  const [onPayScreen, setOnPayScreen] = useState(false);
  const openedRef = useRef(false);

  const blocked = !!billing?.blocked;
  const isIOS = Platform.OS === 'ios';

  const checkBalance = useCallback(async () => {
    if (!isAuthenticated) return;
    const requestId = begin(); // abaikan respons lama bila ada pengecekan yang lebih baru
    try {
      const response = await ApiService.get('/get/user/balance');
      if (!isCurrent(requestId)) return;
      if (response && response.status) {
        const b =
          typeof response.balance === 'number'
            ? response.balance
            : typeof response.data?.balance === 'number'
              ? response.data.balance
              : Number(response.data?.balance) || 0;
        setBilling(response.data?.billing || null);
        if (b < 0) {
          if (!openedRef.current) {
            openedRef.current = true;
            setCountdown(5);
            setCanClose(false);
          }
          setModalVisible(true);
        } else {
          openedRef.current = false;
          setModalVisible(false);
        }
      }
    } catch (error) {
      console.error('Error fetching balance for subscription alert:', error);
    }
  }, [isAuthenticated, begin, isCurrent]);

  // Cek saat login/awal, dan setiap aplikasi kembali ke latar depan (mis. setelah membayar)
  useEffect(() => {
    checkBalance();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') checkBalance();
    });
    return () => {
      sub.remove();
      invalidate();
    };
  }, [checkBalance, invalidate]);

  // Saat terkunci, cek berkala agar otomatis terbuka begitu saldo lunas
  useEffect(() => {
    if (!blocked) return;
    const t = setInterval(checkBalance, RECHECK_MS);
    return () => clearInterval(t);
  }, [blocked, checkBalance]);

  // Hitung mundur 5 detik hanya untuk peringatan biasa
  useEffect(() => {
    if (!modalVisible || blocked) return;
    if (countdown > 0) {
      const t = setTimeout(() => setCountdown((p) => p - 1), 1000);
      return () => clearTimeout(t);
    }
    setCanClose(true);
  }, [modalVisible, blocked, countdown]);

  // Pantau layar aktif: saat terkunci di Android, modal disembunyikan di halaman top up supaya bisa membayar
  useEffect(() => {
    const update = () => {
      const name = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;
      setOnPayScreen(name === PAY_ROUTE);
    };
    update();
    const unsub = navigationRef.addListener('state', update);
    return unsub;
  }, []);

  const keluar = async () => {
    try {
      await signOut();
    } catch {
      /* diabaikan */
    }
  };

  const openTopUp = () => {
    if (navigationRef.isReady()) navigationRef.navigate(PAY_ROUTE as never);
  };

  const visible = modalVisible && !(blocked && !isIOS && onPayScreen);
  if (!visible) return null;

  const deadline = billing?.deadline_at ? moment(billing.deadline_at).format('DD MMM YYYY HH:mm') : null;

  const title = blocked ? 'Akses Dikunci' : 'Peringatan Saldo';
  const message = blocked
    ? `Batas pembayaran${deadline ? ` (${deadline})` : ''} telah terlewati dan saldo Anda masih negatif. Layar ini terkunci sampai saldo lunas.`
    : deadline
      ? `Saldo akun Anda negatif. Mohon lunasi sebelum ${deadline}${billing?.days_left != null ? ` (sisa ${billing.days_left} hari)` : ''}. Setelah batas itu lewat, layar akan terkunci sampai saldo lunas.`
      : 'Saldo akun Anda tidak cukup. Langganan Anda dapat ditangguhkan jika saldo tidak mencukupi untuk pembayaran berikutnya.';

  return (
    <Modal
      animationType="fade"
      transparent={true}
      visible={visible}
      onRequestClose={() => {
        if (!blocked && canClose) setModalVisible(false); // terkunci: tombol back tidak menutup
      }}
    >
      <View style={styles.centeredView}>
        <View style={styles.modalView}>
          <View style={styles.iconContainer}>
            <Ionicons name={blocked ? 'lock-closed' : 'warning'} size={48} color="#d32f2f" />
          </View>
          <Text style={styles.modalTitle}>{title}</Text>
          <Text style={styles.modalText}>{message}</Text>

          {blocked ? (
            <>
              {!isIOS && (
                <TouchableOpacity style={[styles.button, styles.buttonActive]} onPress={openTopUp}>
                  <Text style={styles.textStyle}>Top Up Saldo</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={[styles.button, styles.buttonSecondary, !isIOS && { marginTop: 10 }]} onPress={keluar}>
                <Text style={[styles.textStyle, { color: '#333' }]}>Keluar</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={[styles.button, canClose ? styles.buttonActive : styles.buttonDisabled]}
              onPress={() => {
                if (canClose) setModalVisible(false);
              }}
              disabled={!canClose}
            >
              <Text style={styles.textStyle}>{canClose ? 'Mengerti' : `Tunggu ${countdown} detik`}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  centeredView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  modalView: {
    margin: 20,
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 30,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    width: '85%',
    maxWidth: 400,
  },
  iconContainer: {
    marginBottom: 15,
  },
  modalTitle: {
    marginBottom: 15,
    textAlign: 'center',
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
  },
  modalText: {
    marginBottom: 25,
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 24,
    color: '#555',
  },
  button: {
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 30,
    elevation: 2,
    minWidth: 150,
  },
  buttonActive: {
    backgroundColor: '#d32f2f',
  },
  buttonDisabled: {
    backgroundColor: '#9e9e9e',
  },
  buttonSecondary: {
    backgroundColor: '#e5e7eb',
  },
  textStyle: {
    color: 'white',
    fontWeight: 'bold',
    textAlign: 'center',
    fontSize: 16,
  },
});

export default SubscriptionAlertModal;
