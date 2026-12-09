import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert, ActivityIndicator, Platform, TextInput, Linking } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import ApiService from '../services/api';
import Settings from './Settings';
import SimpleQRScanner from './SimpleQRScanner';
import QRCodeInput from './QRCodeInput';
import PINLogin from './PINLogin';
import GoogleAuthService from '../services/googleAuth';
import { signInWithEmailAndPassword } from 'firebase/auth';
import AppleAuthService from '../services/appleAuth';
import { auth } from '../config/firebase';
import { useDeveloperMode } from '../context/DeveloperModeContext';
import { useAuth } from '../context/AuthContext';

const SUPPORT_WHATSAPP_NUMBER = '6281291755095';

const getEmailLoginErrorMessage =(code?: string): string => {
  switch (code) {
    case 'auth/invalid-email':
      return 'Format email tidak valid.';
    case 'auth/user-disabled':
      return 'Akun ini telah dinonaktifkan.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Email atau password salah.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Coba lagi beberapa saat.';
    case 'auth/network-request-failed':
      return 'Gagal terhubung ke jaringan. Periksa koneksi internet Anda.';
    case 'auth/operation-not-allowed':
      return 'Login dengan email dan password belum diaktifkan.';
    default:
      return 'Login gagal. Silakan coba lagi.';
  }
};

const LoginScreen = (): React.JSX.Element => {
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showQRScanner, setShowQRScanner] = useState(false);
  const [showQRInput, setShowQRInput] = useState(false);
  const [showPINLogin, setShowPINLogin] = useState(false);
  const [isAppleAuthAvailable, setIsAppleAuthAvailable] = useState(Platform.OS === 'ios');
  const { isDeveloperMode, toggleDeveloperMode } = useDeveloperMode();
  const { authError, clearAuthError } = useAuth();

  useEffect(() => {
    if (!authError) return;
    // Selalu tampilkan juga sebagai teks di layar: setelah token exchange, layar login baru ter-mount
    // ulang (dari layar loading) dan iOS bisa membuang Alert yang dipanggil tepat saat transisi itu.
    setInlineError(authError);
    const timer = setTimeout(() => {
      Alert.alert('Login Gagal', authError, [{ text: 'OK', onPress: clearAuthError }]);
    }, 400);
    return () => clearTimeout(timer);
  }, [authError]);

  useEffect(() => {
    if (Platform.OS === 'ios') {
      AppleAuthService.isAvailable()
        .then((available) => setIsAppleAuthAvailable(available))
        .catch(() => setIsAppleAuthAvailable(false));
    }
  }, []);

  const handleQRCodeLogin = () => {
    Alert.alert(
      'Metode Autentikasi',
      'Pilih metode login dari aplikasi web:',
      [
        { text: '📷 Pindai QR Kamera', onPress: () => setShowQRScanner(true) },
        { text: '🔢 Login Kode PIN Web', onPress: () => setShowPINLogin(true) },
        { text: '⌨️ Input QR Manual', onPress: () => setShowQRInput(true) },
        { text: 'Batal', style: 'cancel' }
      ]
    );
  };
  const handlePINLogin = () => setShowPINLogin(true);

  // Bantuan login lewat WhatsApp CS. Pesan terisi otomatis (email yang diketik + pesan error di layar)
  // supaya CS langsung tahu masalahnya tanpa bertanya ulang.
  const handleContactSupport = async () => {
    const lines = ['Halo CS Plex Seller, saya tidak bisa login di aplikasi mobile.'];
    const typedEmail = email.trim();
    if (typedEmail) lines.push(`Email: ${typedEmail}`);
    if (inlineError) lines.push(`Pesan di layar: ${inlineError}`);
    lines.push(`Perangkat: ${Platform.OS === 'ios' ? 'iPhone/iPad' : 'Android'}`);
    const url = `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
    try {
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert(
        'Hubungi CS',
        `WhatsApp tidak dapat dibuka. Silakan hubungi CS Plex Seller di nomor +${SUPPORT_WHATSAPP_NUMBER}.`,
        [{ text: 'OK' }]
      );
    }
  };

  const handleAppleLogin = async () => {
    setIsLoading(true);
    setInlineError(null);
    clearAuthError();
    try {
      await ApiService.clearDeviceAuth();
      console.log('Starting Apple Sign-In...');

      const result = await AppleAuthService.signInWithApple();

      if (result.success) {
        console.log('Apple Sign-In successful!');
        // ✅ DO NOT show Alert here - it blocks navigation!
        // AuthContext's onAuthStateChanged listener will automatically:
        // 1. Get Firebase ID token
        // 2. Exchange token with backend (/auth/login/token)
        // 3. Store device tokens in AsyncStorage & SecureStore
        // 4. Set isAuthenticated = true -> RootNavigator automatically switches to MainScreen
        // Showing an Alert here creates a race condition that prevents navigation.
        console.log('✅ Apple Login successful! Waiting for AuthContext to navigate to MainScreen...');
      } else if (result.cancelled) {
        console.log('Apple Sign-In cancelled by user');
      } else {
        Alert.alert('Authentication Failed', result.error || 'Apple Sign-In failed', [{ text: 'OK' }]);
      }
    } catch (error: any) {
      console.error('Apple Sign-In error:', error);
      Alert.alert('Error', error.message || 'An unexpected error occurred during Apple Sign-In', [{ text: 'OK' }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailLogin = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      Alert.alert('Login', 'Email dan password wajib diisi.', [{ text: 'OK' }]);
      return;
    }

    setIsLoading(true);
    setInlineError(null);
    clearAuthError();
    try {
      // Layar login hanya tampil saat user belum terautentikasi, jadi sisa token/authMethod dari sesi
      // sebelumnya sudah basi. Kalau dibiarkan, AuthContext menganggap "sesi masih ada" saat backend
      // menolak/gagal dan kembali ke layar login tanpa pesan apa pun.
      await ApiService.clearDeviceAuth();
      // AuthContext's onAuthStateChanged listener handles the backend token exchange and navigation.
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (error: any) {
      console.error('Email Sign-In error:', error?.code);
      const message = getEmailLoginErrorMessage(error?.code);
      setInlineError(message);
      Alert.alert('Login Gagal', message, [{ text: 'OK' }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setIsLoading(true);
    setInlineError(null);
    clearAuthError();
    try {
      await ApiService.clearDeviceAuth();
      console.log('Starting Google Sign-In...');

      const result = await GoogleAuthService.signInWithGoogle();

      if (result.success) {
        console.log('Google Sign-In successful!');
        console.log('Email:', result.email);

        // The new flow already handles everything:
        // 1. OAuth with Google
        // 2. Backend creates Firebase custom token
        // 3. Mobile signs in with custom token
        // 4. Mobile gets ID token
        // 5. Mobile exchanges ID token with backend
        // All done! AuthContext will handle navigation automatically

        // ✅ DO NOT show Alert here - it blocks navigation!
        // The AuthContext's onAuthStateChanged listener will:
        // 1. Set isAuthenticated = true
        // 2. RootNavigator will automatically switch to MainScreen
        // Showing an Alert here creates a race condition that prevents navigation

        console.log('✅ Login successful! Waiting for AuthContext to navigate to MainScreen...');
      } else if (result.cancelled) {
        // User cancelled, no need to show error
        console.log('Google Sign-In cancelled by user');
      } else if (result.needsConfiguration) {
        Alert.alert('Configuration Required', result.error || 'Google Sign-In needs to be configured', [{ text: 'OK' }]);
      } else {
        const errorMsg = result.error || 'Google Sign-In failed';
        setInlineError(errorMsg);
        if (!('handledByAuthContext' in result && result.handledByAuthContext)) {
          const lowerError = errorMsg.toLowerCase();
          if (lowerError.includes('oauth') || lowerError.includes('policy') || lowerError.includes('blocked')) {
            Alert.alert(
              'Google OAuth Configuration Required',
              'This error occurs because the redirect URI is not configured in Google Cloud Console.\n\n' +
              'Check the console logs for the redirect URI and follow the instructions in FIX_GOOGLE_OAUTH_ERROR.md',
              [{ text: 'OK' }]
            );
          } else {
            setTimeout(() => {
              Alert.alert('Login Gagal', errorMsg, [{ text: 'OK' }]);
            }, 300);
          }
        }
      }
    } catch (error: any) {
      console.error('Google Sign-In error:', error);
      const errorMsg = error.message || '';

      // Provide helpful error messages
      if (errorMsg.includes('redirect_uri_mismatch')) {
        Alert.alert(
          'Redirect URI Mismatch',
          'The redirect URI is not configured in Google Cloud Console. Check the console logs for the correct URI.',
          [{ text: 'OK' }]
        );
      } else if (errorMsg.includes('invalid_client')) {
        Alert.alert(
          'Invalid Client ID',
          'The Google Client ID is not configured correctly. Please check services/googleAuth.ts',
          [{ text: 'OK' }]
        );
      } else {
        Alert.alert('Error', errorMsg || 'An unexpected error occurred', [{ text: 'OK' }]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleCloseSettings = () => setShowSettings(false);
  const handleClosePINLogin = () => setShowPINLogin(false);

  if (showQRScanner) {
    return <SimpleQRScanner onScanSuccess={() => setShowQRScanner(false)} onCancel={() => setShowQRScanner(false)} />;
  }

  if (showQRInput) {
    return <QRCodeInput onScanSuccess={() => setShowQRInput(false)} onCancel={() => setShowQRInput(false)} />;
  }

  if (showPINLogin) {
    return <PINLogin onCancel={handleClosePINLogin} />;
  }

  if (showSettings) {
    return <Settings onClose={handleCloseSettings} />;
  }

  // PIN Login disabled for Google Play Store compliance
  // if (showPINLogin) {
  //   return <PINLogin onCancel={handleClosePINLogin} />;
  // }

  return (
    <View style={styles.container}>
      <LinearGradient colors={['#fbbf24', '#f59e0b', '#d97706']} style={styles.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
        <StatusBar style="light" />
        <ScrollView
          contentContainerStyle={styles.scrollContainer}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          automaticallyAdjustKeyboardInsets
        >
          <View style={styles.formContainer}>
            {/* Branding Section */}
            <View style={styles.brandingContainer}>
              <View style={styles.logoContainer}>
                <View style={styles.logoPlaceholder}>
                  <Text style={styles.logoText}>P</Text>
                </View>
                <View style={styles.brandTextContainer}>
                  <Text style={styles.brandTitle}>Plex Seller</Text>
                </View>
              </View>
              <Text style={styles.subtitle}>
                <Text style={styles.highlightText}>ERP</Text> gratis untuk <Text style={styles.highlightText}>E-Commerce</Text> Indonesia
              </Text>
            </View>

            {/* Features Section */}
            <View style={styles.featuresContainer}>
              <View style={styles.featureItem}>
                <Text style={styles.bulletPoint}>•</Text>
                <Text style={styles.featureText}>Integrasi dengan semua marketplace</Text>
              </View>
              <View style={styles.featureItem}>
                <Text style={styles.bulletPoint}>•</Text>
                <Text style={styles.featureText}>Manajemen inventaris</Text>
              </View>
              <View style={styles.featureItem}>
                <Text style={styles.bulletPoint}>•</Text>
                <Text style={styles.featureText}>Laporan akutansi</Text>
              </View>
              <View style={styles.featureItem}>
                <Text style={styles.bulletPoint}>•</Text>
                <Text style={styles.featureText}>Transaksi barang</Text>
              </View>
            </View>

            {/* Login Options Section */}
            <View style={styles.loginFormContainer}>
              <Text style={[styles.loginTitle, Platform.OS === 'ios' && styles.loginTitleIos]}>Choose Login Method</Text>
              {Platform.OS === 'ios' && (
                <View style={styles.existingCustomerNotice}>
                  <Ionicons name="information-circle-outline" size={18} color="#92400E" style={styles.existingCustomerIcon} />
                  <Text style={styles.existingCustomerText}>
                    Aplikasi ini hanya untuk pelanggan yang sudah punya akun.
                  </Text>
                </View>
              )}

              {isLoading ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color="#f59e0b" />
                  <Text style={styles.loadingText}>Authenticating...</Text>
                </View>
              ) : (
                <>
                  {/* QR Code Login Button */}
                  <TouchableOpacity
                    style={styles.qrButton}
                    onPress={handleQRCodeLogin}
                    activeOpacity={0.8}
                  >
                    <View style={styles.buttonContent}>
                      <Ionicons name="qr-code" size={28} color="white" style={styles.buttonIcon} />
                      <View style={styles.buttonTextContainer}>
                        <Text style={styles.primaryButtonText}>Login with QR Code</Text>
                        <Text style={styles.buttonSubtext}>Scan QR from web app</Text>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {/* PIN Login Button - DISABLED FOR GOOGLE PLAY STORE COMPLIANCE
                      Google Play requires reviewers to access all features without needing
                      credentials from another device/platform (web app). The PIN login flow
                      requires users to generate a PIN from the web app first, which violates
                      this policy. The feature remains in the codebase for potential future use
                      in direct distribution or enterprise builds.
                  */}
                  {/* <TouchableOpacity
                    style={styles.pinButton}
                    onPress={handlePINLogin}
                    activeOpacity={0.8}
                  >
                    <View style={styles.buttonContent}>
                      <Ionicons name="keypad" size={28} color="white" style={styles.buttonIcon} />
                      <View style={styles.buttonTextContainer}>
                        <Text style={styles.primaryButtonText}>Login with PIN Code</Text>
                        <Text style={styles.buttonSubtext}>Enter PIN from web app</Text>
                      </View>
                    </View>
                  </TouchableOpacity> */}

                  {/* Google Login Button */}
                  <TouchableOpacity
                    style={[styles.googleButton, isAppleAuthAvailable && styles.buttonWithSubsequent]}
                    onPress={handleGoogleLogin}
                    activeOpacity={0.8}
                  >
                    <View style={styles.buttonContent}>
                      <Ionicons name="logo-google" size={28} color="#4285F4" style={styles.buttonIcon} />
                      <View style={styles.buttonTextContainer}>
                        <Text style={styles.googleButtonText}>Login with Google Account</Text>
                        <Text style={styles.googleButtonSubtext}>Use your Google credentials</Text>
                      </View>
                    </View>
                  </TouchableOpacity>

                  {/* Apple Sign-In Button (iOS only) */}
                  {isAppleAuthAvailable && (
                    <AppleAuthentication.AppleAuthenticationButton
                      buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                      buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                      cornerRadius={16}
                      style={styles.appleButton}
                      onPress={handleAppleLogin}
                    />
                  )}

                  {/* Email & Password Login */}
                  <View style={styles.dividerContainer}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>atau masuk dengan email</Text>
                    <View style={styles.dividerLine} />
                  </View>

                  <TextInput
                    style={styles.input}
                    placeholder="Email"
                    placeholderTextColor="#9CA3AF"
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="username"
                    returnKeyType="next"
                  />
                  <View style={styles.passwordContainer}>
                    <TextInput
                      style={[styles.input, styles.passwordInput]}
                      placeholder="Password"
                      placeholderTextColor="#9CA3AF"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="password"
                      textContentType="password"
                      returnKeyType="go"
                      onSubmitEditing={handleEmailLogin}
                    />
                    <TouchableOpacity
                      style={styles.passwordToggle}
                      onPress={() => setShowPassword((v) => !v)}
                      accessibilityLabel={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      <Ionicons name={showPassword ? 'eye-off' : 'eye'} size={22} color="#6B7280" />
                    </TouchableOpacity>
                  </View>

                  {inlineError && <Text style={styles.inlineErrorText}>{inlineError}</Text>}

                  <TouchableOpacity style={styles.emailLoginButton} onPress={handleEmailLogin} activeOpacity={0.8}>
                    <Text style={styles.emailLoginButtonText}>Masuk</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.supportButton}
                    onPress={handleContactSupport}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Hubungi CS lewat WhatsApp"
                  >
                    <Ionicons name="logo-whatsapp" size={22} color="#128C7E" style={styles.supportIcon} />
                    <View style={styles.supportTextContainer}>
                      <Text style={styles.supportTitle}>Tidak bisa login? Hubungi CS</Text>
                      <Text style={styles.supportSubtext}>Chat WhatsApp, kami bantu</Text>
                    </View>
                  </TouchableOpacity>
                </>
              )}

              <Text style={styles.footer}>© {new Date().getFullYear()} Plex Seller. All rights reserved.</Text>
            </View>
          </View>
        </ScrollView>

        {/* Developer Mode Toggle Button - Long press (1s) or double-tap to toggle */}
        <TouchableOpacity
          style={[
            styles.devModeButton,
            !isDeveloperMode && styles.devModeButtonHidden
          ]}
          onPress={async () => {
            // Single tap to disable when in dev mode
            if (isDeveloperMode) {
              await toggleDeveloperMode();
              Alert.alert(
                'Developer Mode',
                'Developer mode has been disabled',
                [{ text: 'OK' }]
              );
            }
          }}
          onLongPress={async () => {
            await toggleDeveloperMode();
            Alert.alert(
              'Developer Mode',
              isDeveloperMode ? 'Developer mode has been disabled' : 'Developer mode has been enabled',
              [{ text: 'OK' }]
            );
          }}
          delayLongPress={1000}
          activeOpacity={0.8}
        >
          <Ionicons
            name={isDeveloperMode ? 'bug' : 'bug-outline'}
            size={isDeveloperMode ? 24 : 16}
            color="white"
          />
          {isDeveloperMode && <View style={styles.devModeIndicator} />}
        </TouchableOpacity>
      </LinearGradient>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  gradient: {
    flex: 1
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 40,
    paddingBottom: 120
  },
  formContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10
  } as any,
  brandingContainer: {
    alignItems: 'center',
    marginBottom: 24
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12
  },
  logoPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#f59e0b',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    shadowColor: '#f59e0b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6
  },
  logoText: {
    color: 'white',
    fontSize: 20,
    fontWeight: 'bold'
  },
  brandTextContainer: {
    flex: 1
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1F2937'
  },
  subtitle: {
    fontSize: 16,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 24
  },
  highlightText: {
    color: '#d97706',
    fontStyle: 'italic'
  },
  featuresContainer: {
    backgroundColor: '#fffbeb',
    borderRadius: 12,
    padding: 16,
    marginBottom: 32
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 8
  },
  bulletPoint: {
    color: '#d97706',
    fontSize: 16,
    marginRight: 8,
    marginTop: 2
  },
  featureText: {
    flex: 1,
    color: '#374151',
    fontSize: 14,
    lineHeight: 20
  },
  loginFormContainer: {
    alignItems: 'center',
    width: '100%'
  },
  loginTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1F2937',
    marginBottom: 32
  },
  loginTitleIos: {
    marginBottom: 12,
  },
  existingCustomerNotice: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 20,
  },
  existingCustomerIcon: {
    marginRight: 8,
  },
  existingCustomerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: '#92400E',
    fontWeight: '500',
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#6B7280',
    fontWeight: '500',
  },
  qrButton: {
    width: '100%',
    backgroundColor: '#6366F1',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6
  } as any,
  pinButton: {
    width: '100%',
    backgroundColor: '#10b981',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#10b981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6
  } as any,
  googleButton: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    marginBottom: 32,
    borderWidth: 2,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3
  } as any,
  appleButton: {
    width: '100%',
    height: 60,
    marginBottom: 32,
  } as any,
  buttonWithSubsequent: {
    marginBottom: 16,
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5E7EB',
  },
  dividerText: {
    marginHorizontal: 12,
    fontSize: 13,
    color: '#6B7280',
  },
  input: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#E5E7EB',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#1F2937',
    marginBottom: 12,
  },
  passwordContainer: {
    width: '100%',
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 48,
  },
  passwordToggle: {
    position: 'absolute',
    right: 16,
    top: 0,
    bottom: 12,
    justifyContent: 'center',
  },
  inlineErrorText: {
    width: '100%',
    color: '#DC2626',
    fontSize: 14,
    marginBottom: 12,
    textAlign: 'center',
  },
  emailLoginButton: {
    width: '100%',
    backgroundColor: '#d97706',
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 16,
  },
  emailLoginButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  supportButton: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 16,
  },
  supportIcon: {
    marginRight: 12,
  },
  supportTextContainer: {
    flex: 1,
  },
  supportTitle: {
    color: '#065F46',
    fontSize: 15,
    fontWeight: '700',
  },
  supportSubtext: {
    color: '#047857',
    fontSize: 12,
    marginTop: 2,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonIcon: {
    marginRight: 12,
  },
  buttonTextContainer: {
    flex: 1,
    alignItems: 'flex-start',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  buttonSubtext: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 13,
    fontWeight: '400',
  },
  googleButtonText: {
    color: '#1F2937',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  googleButtonSubtext: {
    color: '#6B7280',
    fontSize: 13,
    fontWeight: '400',
  },
  footer: {
    fontSize: 12,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 8,
  },
  devModeButton: {
    position: 'absolute',
    top: 50,
    right: 20,
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  devModeButtonHidden: {
    opacity: 0.1,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    shadowOpacity: 0,
    elevation: 0,
  },
  devModeIndicator: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: 'white',
  },
});

export default LoginScreen;

