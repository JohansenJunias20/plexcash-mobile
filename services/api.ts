// API service for communicating with the Plexcash backend
// Enhanced with persistent device authorization system

// Get API base URL from environment variable
// TEMPORARY FIX: Use computer's IP address for mobile device access
// For Android Emulator: use http://10.0.2.2 (maps to host's localhost)
// For Physical Device: use your computer's IP address (e.g., http://192.168.1.210)
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || "https://app.plexseller.com";
// export const API_BASE_URL = "http://192.168.1.53:3000";// 

// Debug: Log the actual environment variables being used
console.log('[API] Environment Debug:', {
  EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
  API_BASE_URL_ENV: process.env.API_BASE_URL,
  Final_API_BASE_URL: API_BASE_URL,
  FORCED_TO_IP: '192.168.1.53:3000'
});

// For development/testing - set this to true to simulate successful backend responses
const SIMULATE_BACKEND = process.env.EXPO_PUBLIC_SIMULATE_BACKEND === 'true' || process.env.SIMULATE_BACKEND === 'true' || false;

// Debug mode for additional logging
const DEBUG_MODE = process.env.EXPO_PUBLIC_DEBUG_MODE === 'true' || process.env.DEBUG_MODE === 'true' || false;

// Helper function for debug logging
const debugLog = (message: string, data: any = null) => {
  if (DEBUG_MODE) {
    console.log(`[API Debug] ${message}`, data || '');
  }
};

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getTokenAuth, setTokenAuth, clearTokenAuth } from './token';
import { emitAccountPendingDeletion } from './accountDeletionEvents';

// Optional imports with fallbacks
let Device: any = null;
let Constants: any = null;

try {
  Device = require('expo-device');
} catch (error) {
  console.warn('expo-device not available, using fallback device info');
}

try {
  Constants = require('expo-constants');
} catch (error) {
  console.warn('expo-constants not available, using fallback constants');
}

type AuthorizeDeviceResponse = {
  success: boolean;
  user?: { email: string; name?: string };
  token?: string;
  authToken?: string;
  refreshToken?: string;        // NEW: Refresh token for permanent login
  expiresIn?: number;           // NEW: Access token expiry in seconds
  refreshExpiresIn?: number;    // NEW: Refresh token expiry in seconds
  deviceId?: string;
  message?: string;
};

class ApiService {
  private static authErrorHandler: null | (() => void) = null;

  static setAuthErrorHandler(handler: () => void) {
    this.authErrorHandler = handler;
  }

  static getApiBaseUrl() {
    return API_BASE_URL;
  }

  // getFirebaseUser removed since persistent tokens are used instead
  /**
   * Get comprehensive device information
   */
  static async getDeviceInfo() {
    try {
      const deviceId = await this.getOrCreateDeviceId();

      // Get device info with fallbacks
      let deviceName = 'Unknown Device';
      let model = 'Unknown';
      let brand = 'Unknown';
      let osVersion = 'Unknown';
      let appVersion = '1.0.0';

      if (Device) {
        deviceName = Device.deviceName || `${Device.brand || ''} ${Device.modelName || ''}`.trim() || 'Unknown Device';
        model = Device.modelName || 'Unknown';
        brand = Device.brand || 'Unknown';
        osVersion = Device.osVersion || (Platform as any).Version?.toString() || 'Unknown';
      } else {
        // Fallback when expo-device is not available
        osVersion = (Platform as any).Version?.toString() || 'Unknown';
        deviceName = `${Platform.OS} Device`;
      }

      if (Constants) {
        appVersion = Constants.expoConfig?.version || Constants.manifest?.version || '1.0.0';
      }

      return {
        deviceId: deviceId,
        deviceName: deviceName,
        platform: Platform.OS,
        osVersion: osVersion,
        model: model,
        brand: brand,
        appVersion: appVersion,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      console.error('Error getting device info:', error);
      return {
        deviceId: await this.getOrCreateDeviceId(),
        deviceName: `${Platform.OS} Device`,
        platform: Platform.OS,
        osVersion: (Platform as any).Version?.toString() || 'Unknown',
        model: 'Unknown',
        brand: 'Unknown',
        appVersion: '1.0.0',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Get or create a unique device identifier
   */
  static async getOrCreateDeviceId() {
    try {
      let deviceId = await AsyncStorage.getItem('deviceId');

      if (!deviceId) {
        // Generate a unique device ID
        deviceId = `${Platform.OS}-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
        await AsyncStorage.setItem('deviceId', deviceId);
      }

      return deviceId;
    } catch (error) {
      console.error('Error managing device ID:', error);
      return `${Platform.OS}-${Date.now()}-fallback`;
    }
  }

  /**
   * Authorize device using QR code data (NEW - replaces authenticateWithQRCode)
   * This calls the new /auth/authorize-device endpoint for persistent authentication
   */
  static async authorizeDevice(qrCodeData: string): Promise<AuthorizeDeviceResponse> {
    try {
      console.log('Authorizing device with QR code:', qrCodeData.substring(0, 50) + '...');
      debugLog('API Base URL:', API_BASE_URL);
      debugLog('Simulate Backend:', SIMULATE_BACKEND);

      // Log QR data for debugging - backend expects milliseconds timestamp
      let processedQrData = qrCodeData;
      try {
        const parts = qrCodeData.split(':');
        if (parts.length >= 3 && parts[0] === 'plexcash-auth') {
          const timestamp = parseInt(parts[2]);
          const currentTime = Date.now();

          // Log timestamp format for debugging
          console.log('QR timestamp format check:', {
            timestamp,
            length: timestamp.toString().length,
            isMilliseconds: timestamp.toString().length === 13,
            isSeconds: timestamp.toString().length === 10
          });

          // Backend expects milliseconds - no conversion needed if QR already contains milliseconds
          processedQrData = qrCodeData; // Use original QR data as-is

          // Log the time difference for debugging
          const timeDiff = currentTime - timestamp;
          console.log('Time difference check:', {
            currentTime,
            qrTimestamp: timestamp,
            diff: timeDiff,
            diffSeconds: Math.round(timeDiff / 1000),
            diffMinutes: Math.round(timeDiff / 60000)
          });
        }
      } catch (timestampError) {
        console.warn('Failed to process QR timestamp, using original data:', timestampError);
      }

      const deviceInfo = await this.getDeviceInfo();
      debugLog('Device Info:', deviceInfo);

      const response = await fetch(`${API_BASE_URL}/auth/authorize-device`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          qrData: processedQrData,
          deviceInfo: deviceInfo
        })
      });

      const resultText = await response.text();
      let result: any;
      try { result = JSON.parse(resultText); } catch { result = { success: false, message: resultText }; }
      debugLog('Authorize Device Response:', result);

      if (response.ok && result.success) {
        return {
          success: true,
          user: result.user,
          token: result.token,
          refreshToken: result.refreshToken,        // NEW: Store refresh token
          expiresIn: result.expiresIn,             // NEW: Store access token expiry
          refreshExpiresIn: result.refreshExpiresIn, // NEW: Store refresh token expiry
          message: result.message,
          deviceId: result.deviceId,
        };
      } else {
        return {
          success: false,
          message: result.message || 'QR code authentication failed'
        };
      }
    } catch (error: any) {
      console.error('QR code authentication error1:', error?.message || error);
      console.error('Full error:', error);
      return {
        success: false,
        message: 'Network error. Please check your connection and try again.'
      };
    }
  }

  /**
   * Authorize device using PIN code (NEW - similar to QR authorization)
   * This calls the /auth/authorize-pin endpoint for persistent authentication
   */
  static async authorizePIN(email: string, pinCode: string): Promise<AuthorizeDeviceResponse> {
    try {
      console.log('🔐 [AuthPIN] Authorizing device with PIN code for email:', email);
      console.log('🔐 [AuthPIN] API Base URL:', API_BASE_URL);
      console.log('🔐 [AuthPIN] Simulate Backend:', SIMULATE_BACKEND);

      const deviceInfo = await this.getDeviceInfo();
      console.log('🔐 [AuthPIN] Device Info:', deviceInfo);

      const url = `${API_BASE_URL}/auth/authorize-pin`;
      console.log('🔐 [AuthPIN] Calling URL:', url);

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: email,
          pinCode: pinCode,
          deviceInfo: deviceInfo
        })
      });

      console.log('🔐 [AuthPIN] Response status:', response.status);

      const resultText = await response.text();
      console.log('🔐 [AuthPIN] Response text:', resultText);

      let result: any;
      try {
        result = JSON.parse(resultText);
      } catch (parseError) {
        console.error('🔐 [AuthPIN] JSON parse error:', parseError);
        result = { success: false, message: resultText };
      }

      console.log('🔐 [AuthPIN] Parsed result:', result);

      if (response.ok && result.success) {
        console.log('✅ [AuthPIN] Authorization successful!');
        return {
          success: true,
          user: result.user,
          token: result.token,
          refreshToken: result.refreshToken,        // NEW: Store refresh token
          expiresIn: result.expiresIn,             // NEW: Store access token expiry
          refreshExpiresIn: result.refreshExpiresIn, // NEW: Store refresh token expiry
          message: result.message,
          deviceId: result.deviceId,
        };
      } else {
        console.error('❌ [AuthPIN] Authorization failed:', result.message);
        return {
          success: false,
          message: result.message || 'PIN code authentication failed'
        };
      }
    } catch (error: any) {
      console.error('❌ [AuthPIN] Network error:', error);
      console.error('❌ [AuthPIN] Error details:', {
        message: error?.message,
        name: error?.name,
        stack: error?.stack
      });
      return {
        success: false,
        message: `Network error: ${error?.message || 'Please check your connection and try again.'}`
      };
    }
  }

  /**
   * Store device authentication tokens securely
   */
  static async storeDeviceTokens(authData: {
    authToken?: string;
    token?: string;
    refreshToken?: string;
    expiresIn?: number;           // NEW: Access token expiry in seconds
    refreshExpiresIn?: number;    // NEW: Refresh token expiry in seconds
    deviceId?: string;
    user: { email: string };
    authMethod?: 'device' | 'firebase'
  }) {
    try {
      const token = authData.authToken || authData.token || '';
      const authMethod = authData.authMethod || 'device'; // Default to 'device' for backward compatibility

      // Calculate token expiry timestamps
      const now = Date.now();
      const tokenExpiry = authData.expiresIn ? now + (authData.expiresIn * 1000) : now + (10 * 365 * 24 * 3600 * 1000); // Default 10 years for permanent auth
      const refreshTokenExpiry = authData.refreshExpiresIn ? now + (authData.refreshExpiresIn * 1000) : now + (10 * 365 * 24 * 3600 * 1000); // Default 10 years

      // Store in AsyncStorage (for device auth system)
      await AsyncStorage.setItem('authToken', token);
      await AsyncStorage.setItem('refreshToken', authData.refreshToken || '');
      await AsyncStorage.setItem('tokenExpiry', tokenExpiry.toString());           // NEW: Store expiry timestamp
      await AsyncStorage.setItem('refreshTokenExpiry', refreshTokenExpiry.toString()); // NEW: Store refresh expiry timestamp
      await AsyncStorage.setItem('deviceId', authData.deviceId || await this.getOrCreateDeviceId());
      await AsyncStorage.setItem('userEmail', authData.user.email);

      // Only set isDeviceAuthorized for QR code device auth, NOT for Firebase auth
      if (authMethod === 'device') {
        await AsyncStorage.setItem('isDeviceAuthorized', 'true');
        await AsyncStorage.setItem('authMethod', 'device');
      } else {
        // For Firebase auth, don't set isDeviceAuthorized to prevent validateDeviceAuth from being called
        await AsyncStorage.setItem('isDeviceAuthorized', 'false');
        await AsyncStorage.setItem('authMethod', 'firebase');
      }

      // ALSO store in SecureStore (for screens like Barang that expect it there)
      const { setTokenAuth } = require('./token');
      await setTokenAuth(token);

      console.log(`🔐 [STORE] Tokens stored in both AsyncStorage and SecureStore (authMethod: ${authMethod})`);
      console.log(`🔐 [STORE] Token expiry: ${new Date(tokenExpiry).toISOString()}`);
      console.log(`🔐 [STORE] Refresh token expiry: ${new Date(refreshTokenExpiry).toISOString()}`);
    } catch (error) {
      console.error('❌ [STORE] Error storing device tokens:', error);
      throw error;
    }
  }

  /**
   * Validate device authentication and refresh tokens if needed
   */
  static async validateDeviceAuth(): Promise<AuthorizeDeviceResponse & { user: { email: string } }> {
    try {
      console.log('🔍 [VALIDATE] Starting device validation');
      console.log('🔍 [VALIDATE] API_BASE_URL:', API_BASE_URL);

      const authToken = await AsyncStorage.getItem('authToken');
      const refreshToken = await AsyncStorage.getItem('refreshToken');
      const deviceId = await AsyncStorage.getItem('deviceId');
      const isAuthorized = await AsyncStorage.getItem('isDeviceAuthorized');

      console.log('🔍 [VALIDATE] Storage data:', {
        hasAuthToken: !!authToken,
        hasDeviceId: !!deviceId,
        isAuthorized,
        deviceId: deviceId,
        authTokenPreview: authToken ? authToken.substring(0, 50) + '...' : null
      });

      if (!authToken || !deviceId || isAuthorized !== 'true') {
        console.log('❌ [VALIDATE] Device not authorized - missing required data');
        return { success: false, message: 'Device not authorized' } as any;
      }

      if (SIMULATE_BACKEND) {
        return {
          success: true,
          user: {
            email: (await AsyncStorage.getItem('userEmail')) || 'test@plexseller.com'
          },
          message: 'Device validation successful (simulated)'
        } as any;
      }

      console.log('🌐 [VALIDATE] Making request to:', `${API_BASE_URL}/auth/validate-device`);
      console.log('🌐 [VALIDATE] Request payload:', {
        hasAuthToken: !!authToken,
        hasRefreshToken: !!refreshToken,
        deviceId: deviceId
      });

      // Dipanggil saat startup dan ditunggu sebelum layar loading hilang. Tanpa timeout, saat offline
      // (mode pesawat / sinyal buruk) fetch bisa menggantung lama dan app tertahan di splash/loading.
      // Abort -> masuk catch -> sesi tetap dipertahankan dari penyimpanan lokal.
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      let response: Response;
      try {
        response = await fetch(`${API_BASE_URL}/auth/validate-device`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            authToken: authToken,
            refreshToken: refreshToken,
            deviceId: deviceId
          }),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeoutId);
      }

      console.log('📡 [VALIDATE] Response status:', response.status);
      console.log('📡 [VALIDATE] Response statusText:', response.statusText);
      console.log('📡 [VALIDATE] Response ok:', response.ok);
      console.log('📡 [VALIDATE] Response headers:', Object.fromEntries(response.headers.entries()));

      let data: any;
      const responseText = await response.text();
      console.log('📡 [VALIDATE] Raw response length:', responseText.length);
      console.log('📡 [VALIDATE] Raw response (full):', responseText);

      try {
        data = JSON.parse(responseText);
        console.log('📡 [VALIDATE] Parsed JSON response:', JSON.stringify(data, null, 2));
      } catch (e) {
        console.log('❌ [VALIDATE] Failed to parse JSON response, error:', e);
        console.log('❌ [VALIDATE] Response was not valid JSON, treating as error');
        data = { success: false, message: `Invalid response format: ${responseText}` };
      }

      if (response.ok && data.success) {
        console.log('✅ [VALIDATE] Device validation successful');
        if (data.authToken && data.authToken !== authToken) {
          // Update token in both storage systems
          await AsyncStorage.setItem('authToken', data.authToken);
          const { setTokenAuth } = require('./token');
          await setTokenAuth(data.authToken);

          // NEW: Update token expiry timestamp when token is refreshed
          if (data.expiresIn) {
            const newExpiry = Date.now() + (data.expiresIn * 1000);
            await AsyncStorage.setItem('tokenExpiry', newExpiry.toString());
            console.log('🔄 [VALIDATE] Token expiry updated:', new Date(newExpiry).toISOString());
          }

          console.log('🔄 [VALIDATE] Auth token refreshed in both storage systems');
        }

        return data;
      } else {
        console.log('❌ [VALIDATE] Device validation failed');
        console.log('❌ [VALIDATE] Response status:', response.status);
        console.log('❌ [VALIDATE] Error message:', data.message);
        console.log('⚠️ [VALIDATE] Ignoring validation failure, maintaining session as requested');

        // Removed await this.clearDeviceAuth();

        return {
          success: false,
          message: data.message || 'Device validation failed'
        } as any;
      }
    } catch (error) {
      console.log('💥 [VALIDATE] Network/Exception error occurred');
      console.log('💥 [VALIDATE] Error type:', typeof error);
      console.log('💥 [VALIDATE] Error name:', (error as any)?.name);
      console.log('💥 [VALIDATE] Error message:', (error as any)?.message);
      console.log('💥 [VALIDATE] Error stack:', (error as any)?.stack);
      console.log('💥 [VALIDATE] Full error object:', JSON.stringify(error, Object.getOwnPropertyNames(error)));
      console.log('⚠️ [VALIDATE] Ignoring network error, maintaining session');

      // Removed await this.clearDeviceAuth();

      return {
        success: false,
        message: `Network error during device validation: ${(error as any)?.message || 'Unknown error'}`
      } as any;
    }
  }

  /**
   * Clear device authentication data
   */
  static async clearDeviceAuth() {
    try {
      console.log('🧹 [CLEAR] Clearing device authentication data from both storage systems');

      // Clear from AsyncStorage
      await AsyncStorage.multiRemove([
        'authToken',
        'refreshToken',
        'tokenExpiry',
        'refreshTokenExpiry',
        'isDeviceAuthorized',
        'userEmail',
        'authMethod',
        'isAuthenticated'
      ]);

      // ALSO clear from SecureStore
      const { clearTokenAuth } = require('./token');
      await clearTokenAuth();

      console.log('🧹 [CLEAR] Device authentication data cleared from both AsyncStorage and SecureStore');
    } catch (error) {
      console.error('❌ [CLEAR] Error clearing device auth:', error);
    }
  }

  /**
   * Check if device is authorized
   */
  static async isDeviceAuthorized() {
    try {
      const isAuthorized = await AsyncStorage.getItem('isDeviceAuthorized');
      const authToken = await AsyncStorage.getItem('authToken');
      return isAuthorized === 'true' && !!authToken;
    } catch (error) {
      console.error('Error checking device authorization:', error);
      return false;
    }
  }

  /**
   * Exchange Firebase ID token for backend authentication
   * This matches the /auth/login/token endpoint used by the web app
   */
  static async exchangeFirebaseToken(firebaseToken: string) {
    try {
      if (SIMULATE_BACKEND || (API_BASE_URL || '').includes('your-backend-url.com')) {
        console.log('Simulating backend token exchange (development mode)');
        return {
          status: true,
          message: 'Development mode - backend simulation'
        };
      }

      console.log('Calling /auth/login/token endpoint...');
      // Tanpa timeout, server yang lambat/menggantung membuat layar loading login tidak pernah selesai
      // dan user tidak dapat respons apa pun. Abort -> masuk catch -> AuthContext menampilkan error.
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      let response: Response;
      try {
        response = await fetch(`${API_BASE_URL}/auth/login/token?source=login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            token: firebaseToken,
            fromMobile: true  // Request long-lived persistent JWT from backend
          }),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeoutId);
      }

      console.log('Backend response status:', response.status);
      const result = await response.json();
      console.log('Backend response:', result);
      return result;
    } catch (error) {
      console.error('Token exchange failed:', error);

      if (SIMULATE_BACKEND || (API_BASE_URL || '').includes('your-backend-url.com')) {
        console.log('Backend not configured, simulating success for development');
        return {
          status: true,
          message: 'Development mode - backend not configured'
        };
      }

      throw new Error('Failed to authenticate with backend');
    }
  }

  /**
   * Wait for Firebase auth to initialize and return the current user.
   * Firebase restores auth session asynchronously after app restarts, so
   * auth.currentUser can be null for a few seconds even if the user is logged in.
   * This waits up to `timeoutMs` ms for the user to be available.
   */
  static async waitForFirebaseUser(timeoutMs: number = 10000): Promise<any> {
    const { auth } = require('../config/firebase');
    const { onAuthStateChanged } = require('firebase/auth');

    // If already available, return immediately
    if (auth.currentUser) {
      return auth.currentUser;
    }

    return new Promise((resolve) => {
      let resolved = false;
      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          unsubscribe();
          console.log('⏰ [FIREBASE-WAIT] Timed out waiting for Firebase user');
          resolve(null);
        }
      }, timeoutMs);

      const unsubscribe = onAuthStateChanged(auth, (user: any) => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timer);
          unsubscribe();
          console.log('✅ [FIREBASE-WAIT] Firebase user resolved:', user ? user.email : 'null');
          resolve(user);
        }
      });
    });
  }

  /**
   * Build Authorization header preferring device token; fallback to Firebase ID token
   * Backend now supports both Firebase ID tokens and custom JWTs in Authorization header
   */
  static async getAuthHeader(): Promise<{ Authorization: string }> {
    console.log('🔑 [AUTH-HEADER] Building auth header...');

    const authMethod = await AsyncStorage.getItem('authMethod');

    // For Firebase (email login), the backend already returns a long-lived persistent JWT (valid for 365 days).
    // We should NOT override it with short-lived Firebase ID tokens.
    // Both 'firebase' and 'device' auth methods rely on the persistent authToken in SecureStore/AsyncStorage.

    // Prefer device token stored via QR authorization
    let deviceToken = await getTokenAuth();

    if (!deviceToken) {
      console.log('🔑 [AUTH-HEADER] Not found in SecureStore, trying AsyncStorage fallback...');
      deviceToken = await AsyncStorage.getItem('authToken');
      if (deviceToken) {
        console.log('🔑 [AUTH-HEADER] Found token in AsyncStorage, syncing to SecureStore...');
        try {
          const { setTokenAuth } = require('./token');
          await setTokenAuth(deviceToken);
        } catch (e) {
          console.error('🔑 [AUTH-HEADER] Failed to sync token to SecureStore:', e);
        }
      }
    }

    if (deviceToken) {
      console.log('🔑 [AUTH-HEADER] Using device token');
      console.log('🔑 [AUTH-HEADER] Token (first 50 chars):', deviceToken.substring(0, 50) + '...');
      return { Authorization: `Bearer ${deviceToken}` };
    }

    console.log('🔑 [AUTH-HEADER] No device token, trying Firebase user...');

    // Fallback to Firebase user token
    try {
      const { auth } = require('../config/firebase');
      const user = auth.currentUser as any;
      if (user) {
        console.log('🔑 [AUTH-HEADER] Firebase user found, getting ID token...');
        const idToken = await user.getIdToken();
        console.log('🔑 [AUTH-HEADER] Using Firebase ID token');
        console.log('🔑 [AUTH-HEADER] Token (first 50 chars):', idToken.substring(0, 50) + '...');
        return { Authorization: `Bearer ${idToken}` };
      }
      console.log('🔑 [AUTH-HEADER] No Firebase user found');
    } catch (error) {
      console.log('🔑 [AUTH-HEADER] Error getting Firebase token:', error);
    }

    console.log('❌ [AUTH-HEADER] No authentication available!');
    throw new Error('Not authenticated: no device token and no Firebase user');
  }

  /**
   * Make authenticated API calls using device token or Firebase token
   * @param endpoint - API endpoint to call
   * @param options - Fetch options
   * @param retryCount - Internal retry counter (default: 0)
   */
  static async authenticatedRequest(endpoint: string, options: any = {}, retryCount: number = 0): Promise<any> {
    try {
      console.log(`🌐 [AUTH-REQ] Making authenticated request to: ${endpoint}`);

      // Task 3: Check if token is about to expire and refresh proactively
      const tokenExpiry = await AsyncStorage.getItem('tokenExpiry');
      const authMethod = await AsyncStorage.getItem('authMethod');

      if (tokenExpiry && (authMethod === 'device' || authMethod === 'pin')) {
        const expiryTime = parseInt(tokenExpiry);
        const now = Date.now();
        const fiveMinutes = 5 * 60 * 1000; // 5 minutes buffer

        // If token expires within 5 minutes, refresh it now
        if (now >= expiryTime - fiveMinutes) {
          console.log('⏰ [AUTH-REQ] Token expiring soon, refreshing proactively...');
          console.log(`⏰ [AUTH-REQ] Token expires at: ${new Date(expiryTime).toISOString()}`);
          console.log(`⏰ [AUTH-REQ] Current time: ${new Date(now).toISOString()}`);

          try {
            const refreshResult = await this.validateDeviceAuth();
            if (refreshResult.success) {
              console.log('✅ [AUTH-REQ] Token refreshed successfully before API call');
            } else {
              console.log('⚠️ [AUTH-REQ] Token refresh failed, continuing with existing token');
            }
          } catch (refreshError) {
            console.error('❌ [AUTH-REQ] Error during token refresh:', refreshError);
            console.log('⚠️ [AUTH-REQ] Continuing with existing token despite refresh error');
          }
        } else {
          const timeUntilExpiry = expiryTime - now;
          const minutesUntilExpiry = Math.floor(timeUntilExpiry / 60000);
          console.log(`⏰ [AUTH-REQ] Token valid for ${minutesUntilExpiry} more minutes`);
        }
      }

      const authHeader = await this.getAuthHeader();
      console.log(`🌐 [AUTH-REQ] Auth header obtained:`, authHeader ? 'YES' : 'NO');

      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...authHeader,
          ...(options.headers || {}),
        },
      });

      console.log(`🌐 [AUTH-REQ] Response status for ${endpoint}: ${response.status}`);

      // Toko sedang dalam masa tenggang penghapusan akun: jangan coba refresh token / logout otomatis,
      // tampilkan dialog pembatalan (PendingDeletionGate).
      if (response.status === 403 && !endpoint.startsWith('/api/account/deletion')) {
        try {
          const peek = await response.clone().json();
          if (peek?.code === 'ACCOUNT_PENDING_DELETION') {
            emitAccountPendingDeletion({ purge_at: peek.purge_at, is_owner: !!peek.is_owner, reason: peek.reason || '' });
            return peek;
          }
        } catch {
          /* bukan JSON: lanjutkan alur 403 biasa */
        }
      }

      // Task 4: Handle 401 and 403 errors with token refresh and retry
      if (response.status === 401 || (response.status === 403 && retryCount === 0)) {
        console.log(`❌ [AUTH-REQ] Status ${response.status} for endpoint: ${endpoint} (retryCount: ${retryCount})`);

        // Only retry once to avoid infinite loops
        if (retryCount === 0) {
          const authMethod = await AsyncStorage.getItem('authMethod');

          // Attempt refresh for device/PIN auth
          if (authMethod === 'device' || authMethod === 'pin') {
            console.log('🔄 [AUTH-REQ] Attempting token refresh after 401/403 error...');

            try {
              const refreshResult = await this.validateDeviceAuth();

              if (refreshResult.success) {
                console.log('✅ [AUTH-REQ] Token refreshed successfully, retrying request...');
                // Retry the request with the new token
                return this.authenticatedRequest(endpoint, options, retryCount + 1);
              } else {
                console.log('❌ [AUTH-REQ] Token refresh failed:', refreshResult.message);
              }
            } catch (refreshError) {
              console.error('❌ [AUTH-REQ] Error during token refresh:', refreshError);
            }
          } else if (authMethod === 'firebase') {
            console.log('🔄 [AUTH-REQ] Attempting Firebase token refresh after 401/403 error...');
            try {
              // Firebase restores auth session asynchronously after app restarts.
              // auth.currentUser can be null for a few seconds — we must WAIT for it.
              console.log('⏳ [AUTH-REQ] Waiting for Firebase to restore auth session (up to 10s)...');
              const user = await this.waitForFirebaseUser(10000);
              if (user) {
                console.log('🔄 [AUTH-REQ] Firebase user available:', user.email, '— forcing token refresh...');
                const newFirebaseToken = await user.getIdToken(true); // force refresh
                console.log('🔄 [AUTH-REQ] Exchanging new Firebase token with backend...');
                const backendResponse = await this.exchangeFirebaseToken(newFirebaseToken);

                if (backendResponse.status) {
                  const tokenToStore = backendResponse.persistentToken || backendResponse.token || newFirebaseToken;
                  console.log('✅ [AUTH-REQ] Token refreshed successfully, saving...');

                  await this.storeDeviceTokens({
                    authToken: tokenToStore,
                    token: tokenToStore,
                    deviceId: await this.getOrCreateDeviceId(),
                    user: { email: user.email || '' },
                    authMethod: 'firebase'
                  });

                  console.log('✅ [AUTH-REQ] Retrying request with refreshed token...');
                  return this.authenticatedRequest(endpoint, options, retryCount + 1);
                } else {
                  console.log('❌ [AUTH-REQ] Backend exchange failed:', backendResponse.message);
                }
              } else {
                console.log('❌ [AUTH-REQ] Firebase user still null after waiting — session may truly be expired');
              }
            } catch (refreshError) {
              console.error('❌ [AUTH-REQ] Error during Firebase token refresh:', refreshError);
            }
          } else {
            console.log(`❌ [AUTH-REQ] Unknown auth method (${authMethod}), no auto-refresh mechanism.`);
          }
        } else {
          console.log('❌ [AUTH-REQ] Already retried once, not retrying again');
        }

        if (response.status === 403) {
          throw new Error('Forbidden');
        }

        // If we reach here, refresh failed or not applicable
        console.log(`❌ [AUTH-REQ] Token refresh failed or not applicable. IGNORING expired token and keeping user logged in.`);

        // REMOVED automatic logout
        // try { await clearTokenAuth(); } catch { }
        // if (this.authErrorHandler) this.authErrorHandler();

        // We still throw Unauthorized so the specific API call fails and can be caught by UI
        // But the user remains authenticated in the app
        throw new Error('Unauthorized');
      }

      console.log(`✅ [AUTH-REQ] Request successful for ${endpoint}`);

      // Try to parse as JSON first, fallback to text if parsing fails
      const responseText = await response.text();
      try {
        const jsonData = JSON.parse(responseText);
        return jsonData;
      } catch (parseError) {
        // If JSON parsing fails, return as text
        console.log(`⚠️ [AUTH-REQ] Response is not JSON for ${endpoint}, returning as text`);
        return responseText;
      }
    } catch (error: any) {
      if (error.message === 'Forbidden') {
        console.log(`⚠️ [AUTH-REQ] Request forbidden (403) for ${endpoint}`);
      } else {
        console.error(`💥 [AUTH-REQ] Request failed for ${endpoint}:`, error);
      }
      throw error;
    }
  }

  static async checkAuthStatus() {
    try {
      return await this.authenticatedRequest('/auth/status');
    } catch (error: any) {
      return { status: false, error: error.message };
    }
  }

  static async authenticateWithQRCode(qrCodeData: string) {
    console.warn('authenticateWithQRCode is deprecated. Use authorizeDevice instead.');
    return this.authorizeDevice(qrCodeData);
  }

  /**
   * Get the current database name for the authenticated user
   */
  static async getCurrentDatabase(): Promise<{ status: boolean; data?: string; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/get/database_name');
      return response;
    } catch (error) {
      console.error('Error fetching current database:', error);
      return { status: false, reason: 'Failed to fetch current database' };
    }
  }

  /**
   * Get list of all databases (admin only)
   */
  static async getDatabaseList(): Promise<{ status: boolean; data?: string[]; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/get/database/list');
      return response;
    } catch (error: any) {
      if (error.message !== 'Forbidden') {
        console.error('Error fetching database list:', error);
      }
      return { status: false, reason: 'Failed to fetch database list' };
    }
  }

  /**
   * Set the current database (admin only)
   */
  static async setDatabase(databaseName: string): Promise<{ status: boolean; data?: string; token?: string; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/set/database', {
        method: 'POST',
        body: JSON.stringify({ database_name: databaseName })
      });
      return response;
    } catch (error) {
      console.error('Error setting database:', error);
      return { status: false, reason: 'Failed to set database' };
    }
  }

  /**
   * Generic GET request
   */
  static async get(endpoint: string): Promise<any> {
    return this.authenticatedRequest(endpoint, { method: 'GET' });
  }

  /**
   * Generic POST request
   */
  static async post(endpoint: string, body: any): Promise<any> {
    return this.authenticatedRequest(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Upload file using FormData (multipart/form-data)
   */
  static async uploadFile(endpoint: string, formData: FormData): Promise<any> {
    try {
      console.log(`🌐 [AUTH-REQ] Uploading file to: ${endpoint}`);
      const authHeader = await this.getAuthHeader();

      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: {
          ...authHeader,
          // Do NOT set Content-Type header manually when using FormData
          // The browser/fetch will automatically set it with the correct boundary
        },
        body: formData,
      });

      console.log(`🌐 [AUTH-REQ] Upload response status: ${response.status}`);

      if (response.status === 401 || response.status === 403) {
        throw new Error('Unauthorized');
      }

      const responseText = await response.text();
      try {
        return JSON.parse(responseText);
      } catch (e) {
        return responseText;
      }
    } catch (error) {
      console.error(`💥 [AUTH-REQ] Upload failed for ${endpoint}:`, error);
      throw error;
    }
  }

  /**
   * Generic PATCH request
   */
  static async patch(endpoint: string, body: any): Promise<any> {
    return this.authenticatedRequest(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  /**
   * Generic PUT request
   */
  static async put(endpoint: string, body: any): Promise<any> {
    return this.authenticatedRequest(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  }

  /**
   * Generic DELETE request
   */
  static async delete(endpoint: string, body: any): Promise<any> {
    return this.authenticatedRequest(endpoint, {
      method: 'DELETE',
      body: JSON.stringify(body),
    });
  }

  /**
   * Get user access permissions
   */
  static async getUserAccess(): Promise<{ status: boolean; access?: any; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/mobile/user/access');
      return response;
    } catch (error) {
      console.error('Error fetching user access:', error);
      return { status: false, reason: 'Failed to fetch user access' };
    }
  }

  // =====================================================
  // RETUR PENJUALAN PIN MANAGEMENT
  // =====================================================

  /**
   * Generate a new PIN for sales return authorization (admin only)
   */
  static async generateReturPenjualanPIN(email: string): Promise<{
    status: boolean;
    pin?: string;
    message?: string;
    reason?: string
  }> {
    try {
      const response = await this.authenticatedRequest('/user/retur-penjualan/pin/generate', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      return response;
    } catch (error) {
      console.error('Error generating retur penjualan PIN:', error);
      return { status: false, reason: 'Failed to generate PIN' };
    }
  }

  /**
   * Validate PIN for sales return
   */
  static async validateReturPenjualanPIN(pin: string): Promise<{
    status: boolean;
    message?: string;
    reason?: string
  }> {
    try {
      const response = await this.authenticatedRequest('/user/retur-penjualan/pin/validate', {
        method: 'POST',
        body: JSON.stringify({ pin }),
      });
      return response;
    } catch (error) {
      console.error('Error validating retur penjualan PIN:', error);
      return { status: false, reason: 'Failed to validate PIN' };
    }
  }

  /**
   * Get PIN for a user (admin only)
   */
  static async getReturPenjualanPIN(email: string): Promise<{
    status: boolean;
    pin?: string;
    pin_created_at?: string;
    requires_pin?: boolean;
    reason?: string
  }> {
    try {
      const response = await this.authenticatedRequest(`/user/retur-penjualan/pin?email=${encodeURIComponent(email)}`);
      return response;
    } catch (error) {
      console.error('Error getting retur penjualan PIN:', error);
      return { status: false, reason: 'Failed to get PIN' };
    }
  }

  /**
   * Update PIN requirement setting for a user
   */
  static async updateReturPenjualanPINRequirement(email: string, requires_pin: boolean): Promise<{
    status: boolean;
    message?: string;
    reason?: string
  }> {
    try {
      const response = await this.authenticatedRequest('/user/retur-penjualan/pin/requirement', {
        method: 'POST',
        body: JSON.stringify({ email, requires_pin }),
      });
      return response;
    } catch (error) {
      console.error('Error updating retur penjualan PIN requirement:', error);
      return { status: false, reason: 'Failed to update PIN requirement' };
    }
  }

  // =====================================================
  // POS KASIR PIN MANAGEMENT
  // =====================================================

  /**
   * Check if POS Kasir PIN is required for current user
   */
  static async checkPosKasirPINRequirement(email: string): Promise<{
    status: boolean;
    has_pin?: boolean;
    reason?: string
  }> {
    try {
      const response = await this.authenticatedRequest(`/user/pos-kasir/pin?email=${encodeURIComponent(email)}`);
      // check if pos_kasir_pin is truthy or if there is any other indicator
      return {
        status: response.status,
        has_pin: !!response.pos_kasir_pin || !!response.pin || response.has_pin === true,
        reason: response.reason
      };
    } catch (error) {
      console.error('Error checking POS Kasir PIN requirement:', error);
      return { status: false, reason: 'Failed to check PIN requirement' };
    }
  }

  /**
   * Validate PIN for POS Kasir
   */
  static async validatePosKasirPIN(pin: string): Promise<{
    status: boolean;
    message?: string;
    reason?: string
  }> {
    try {
      const response = await this.authenticatedRequest('/user/pos-kasir/pin/validate', {
        method: 'POST',
        body: JSON.stringify({ pin }),
      });
      return response;
    } catch (error) {
      console.error('Error validating POS Kasir PIN:', error);
      return { status: false, reason: 'Failed to validate PIN' };
    }
  }

  // =====================================================
  // SUBSCRIPTION MANAGEMENT (Admin/Developer only)
  // =====================================================

  /**
   * Get balance info for all tenant databases in a single batch request
   */
  static async getDatabaseBalances(): Promise<{
    status: boolean;
    data?: Record<
      string,
      {
        balance: number;
        history_balance: number;
        last_checked_at: string | null;
        closure?: {
          id: number;
          database_name: string;
          state: 'warning' | 'locked';
          blocked: boolean;
          grace_days: number;
          notified_at: string;
          deadline_at: string;
          seconds_left: number;
          hours_left: number;
          days_left: number;
          recipient_emails: string | null;
          email_sent: boolean;
          email_error: string | null;
        } | null;
      }
    >;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/database/balances');
      return response;
    } catch (error) {
      console.error('Error fetching database balances:', error);
      return { status: false, reason: 'Failed to fetch database balances' };
    }
  }

  /**
   * Send 3-day closure warning email + in-app notice to selected databases (developer only)
   */
  static async sendSubscriptionClosureWarning(
    databases: string[],
    graceDays = 3
  ): Promise<{
    status: boolean;
    message?: string;
    data?: Array<{
      database_name: string;
      success: boolean;
      email_sent: boolean;
      recipients: string[];
      deadline_at: string | null;
      message: string;
    }>;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/admin/subscription/closure-warning', {
        method: 'POST',
        body: JSON.stringify({ databases, grace_days: graceDays }),
      });
      return response;
    } catch (error) {
      console.error('API sendSubscriptionClosureWarning Error:', error);
      return { status: false, reason: (error as Error).message };
    }
  }

  /**
   * Cancel 3-day closure warning or unlock locked databases manually (developer only)
   */
  static async unlockSubscriptionClosure(
    databases: string[]
  ): Promise<{
    status: boolean;
    message?: string;
    data?: { unlocked: string[]; not_found: string[] };
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/admin/subscription/closure-unlock', {
        method: 'POST',
        body: JSON.stringify({ databases }),
      });
      return response;
    } catch (error) {
      console.error('API unlockSubscriptionClosure Error:', error);
      return { status: false, reason: (error as Error).message };
    }
  }

  /**
   * Set balance and history balance for a tenant database (developer only)
   */
  static async setDatabaseBalance(databaseName: string, targetBalance: number): Promise<{ status: boolean; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/admin/balance/adjust', {
        method: 'POST',
        body: JSON.stringify({
          store: databaseName,
          target_balance: targetBalance,
          description: "Sync / Edit dari mobile app"
        }),
      });

      return {
        status: response.status,
        reason: response.reason || response.message,
      };
    } catch (error) {
      console.error('API setDatabaseBalance Error:', error);
      return { status: false, reason: (error as Error).message };
    }
  }

  /**
   * Sync balance history to match the current actual balance (adds adjustment transaction)
   */
  static async syncDatabaseHistory(databaseName: string): Promise<{ status: boolean; message?: string; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/admin/balance/sync-history', {
        method: 'POST',
        body: JSON.stringify({ database_name: databaseName }),
      });
      return {
        status: response.status,
        message: response.message,
        reason: response.reason || response.message,
      };
    } catch (error) {
      console.error('API syncDatabaseHistory Error:', error);
      return { status: false, reason: (error as Error).message };
    }
  }

  /**
   * Get subscription pricing settings for all databases
   */
  static async getSubscriptionPrices(): Promise<{
    status: boolean;
    data?: { database_name: string; price: number; fee_type: 'fixed' | 'progressive' }[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/subscription/prices');
      return response;
    } catch (error) {
      console.error('Error fetching subscription prices:', error);
      return { status: false, reason: 'Failed to fetch subscription prices' };
    }
  }

  /**
   * Change the fee type (fixed or progressive) for a tenant database
   */
  static async setSubscriptionFeeType(
    database_name: string,
    fee_type: 'fixed' | 'progressive'
  ): Promise<{ status: boolean; message?: string; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/admin/subscription/fee-type', {
        method: 'POST',
        body: JSON.stringify({ database_name, fee_type }),
      });
      return response;
    } catch (error) {
      console.error('Error setting subscription fee type:', error);
      return { status: false, reason: 'Failed to set fee type' };
    }
  }

  /**
   * Save the flat (fixed) subscription price for a tenant store
   */
  static async setSubscriptionPrice(
    store: string,
    price: number
  ): Promise<{ status: boolean; message?: string; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/admin/subscription/price', {
        method: 'POST',
        body: JSON.stringify({ store, price }),
      });
      return response;
    } catch (error) {
      console.error('Error setting subscription price:', error);
      return { status: false, reason: 'Failed to set subscription price' };
    }
  }

  /**
   * Get progressive billing tier rules for a specific database
   */
  static async getProgressiveRules(database_name: string): Promise<{
    status: boolean;
    data?: { id: number; database_name: string; min_orders: number; max_orders: number | null; price: number }[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(
        `/admin/subscription/progressive-rules/${encodeURIComponent(database_name)}`
      );
      return response;
    } catch (error) {
      console.error('Error fetching progressive rules:', error);
      return { status: false, reason: 'Failed to fetch progressive rules' };
    }
  }

  /**
   * Add a new progressive billing tier rule
   */
  static async addProgressiveRule(payload: {
    database_name: string;
    min_orders: number;
    max_orders: number | null;
    price: number;
  }): Promise<{ status: boolean; message?: string; data?: any; reason?: string }> {
    try {
      const response = await this.authenticatedRequest('/admin/subscription/progressive-rules', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return response;
    } catch (error) {
      console.error('Error adding progressive rule:', error);
      return { status: false, reason: 'Failed to add progressive rule' };
    }
  }

  /**
   * Delete a progressive billing tier rule by ID
   */
  static async deleteProgressiveRule(id: number): Promise<{ status: boolean; message?: string; reason?: string }> {
    try {
      const response = await this.authenticatedRequest(
        `/admin/subscription/progressive-rules/${id}`,
        { method: 'DELETE' }
      );
      return response;
    } catch (error) {
      console.error('Error deleting progressive rule:', error);
      return { status: false, reason: 'Failed to delete progressive rule' };
    }
  }

  // =====================================================
  // USER BALANCE & TOPUP (semua user yang login)
  // =====================================================

  /**
   * Get current user's balance + auto-verifies any PENDING Xendit top-ups
   */
  static async getUserBalance(): Promise<{
    status: boolean;
    data?: { balance: number; last_topup?: string };
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/user/balance');
      return response;
    } catch (error) {
      console.error('Error fetching user balance:', error);
      return { status: false, reason: 'Failed to fetch balance' };
    }
  }

  /**
   * Get transaction history for the current user's database
   * Returns up to 100 most recent transactions (top-up, billing, adjustment, etc.)
   */
  static async getUserTransactions(): Promise<{
    status: boolean;
    data?: {
      id: number;
      type: string;
      amount: number;
      description: string;
      final_balance: number;
      created_at: string;
      date: string;
      status: string;
      payment_method: string | null;
      payment_id: string | null;
    }[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/user/transactions');
      return response;
    } catch (error) {
      console.error('Error fetching user transactions:', error);
      return { status: false, reason: 'Failed to fetch transactions' };
    }
  }

  /**
   * Create a Xendit payment invoice for balance top-up
   * Returns a payment_url to open in browser/WebView
   */
  static async createTopUp(amount: number): Promise<{
    status: boolean;
    data?: { payment_url: string; amount: number };
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/user/topup', {
        method: 'POST',
        body: JSON.stringify({ amount }),
      });
      return response;
    } catch (error) {
      console.error('Error creating top-up:', error);
      return { status: false, reason: 'Failed to create top-up payment' };
    }
  }

  /**
   * Verify a pending Xendit top-up by UUID (fallback if webhook/redirect failed)
   */
  static async verifyTopUp(uuid: string): Promise<{
    status: boolean;
    message?: string;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/user/topup/verify', {
        method: 'POST',
        body: JSON.stringify({ uuid }),
      });
      return response;
    } catch (error) {
      console.error('Error verifying top-up:', error);
      return { status: false, reason: 'Failed to verify top-up' };
    }
  }

  /**
   * Get current database's subscription price and fee type
   */
  static async getMySubscriptionPrice(): Promise<{
    status: boolean;
    data?: { price: number; fee_type: 'fixed' | 'progressive' };
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/subscription/price');
      return response;
    } catch (error) {
      console.error('Error fetching subscription price:', error);
      return { status: false, reason: 'Failed to fetch subscription price' };
    }
  }

  /**
   * Get progressive billing calculation for current billing period
   */
  static async getProgressiveCalculation(): Promise<{
    status: boolean;
    data?: {
      order_count: number;
      applicable_tier: { min_orders: number; max_orders: number | null; price: number } | null;
      total_fee: number;
    };
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/subscription/progressive-calculation');
      return response;
    } catch (error) {
      console.error('Error fetching progressive calculation:', error);
      return { status: false, reason: 'Failed to fetch progressive calculation' };
    }
  }

  // =====================================================
  // HUTANG (ACCOUNTS PAYABLE) ENDPOINTS
  // =====================================================

  /**
   * Get suppliers with active debt
   */
  static async getHutangSuppliers(): Promise<{
    status: boolean;
    data?: Array<{
      id_supplier: number;
      nama_supplier: string;
      total_sisa_hutang: number | string;
    }>;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/get/hutang/suppliers');
      return response;
    } catch (error) {
      console.error('Error fetching suppliers with debt:', error);
      return { status: false, reason: 'Failed to fetch suppliers with debt' };
    }
  }

  /**
   * Get paginated and filtered purchase debts
   */
  static async getHutangList(params: {
    status?: 'all' | 'lunas' | 'belum_lunas';
    dateStart?: string;
    dateEnd?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortOrder?: 'ASC' | 'DESC';
    id_supplier?: number;
  }): Promise<{
    status: boolean;
    data?: any[];
    pagination?: {
      totalRows: number;
      totalPages: number;
    };
    reason?: string;
  }> {
    try {
      const queryParts: string[] = [];
      if (params.status) queryParts.push(`status=${encodeURIComponent(params.status)}`);
      if (params.dateStart) queryParts.push(`dateStart=${encodeURIComponent(params.dateStart)}`);
      if (params.dateEnd) queryParts.push(`dateEnd=${encodeURIComponent(params.dateEnd)}`);
      if (params.page) queryParts.push(`page=${params.page}`);
      if (params.pageSize) queryParts.push(`pageSize=${params.pageSize}`);
      if (params.sortBy) queryParts.push(`sortBy=${encodeURIComponent(params.sortBy)}`);
      if (params.sortOrder) queryParts.push(`sortOrder=${encodeURIComponent(params.sortOrder)}`);
      if (params.id_supplier !== undefined && params.id_supplier !== null) {
        queryParts.push(`id_supplier=${params.id_supplier}`);
      }

      const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
      const response = await this.authenticatedRequest(`/get/hutang${queryString}`);
      return response;
    } catch (error) {
      console.error('Error fetching hutang list:', error);
      return { status: false, reason: 'Failed to fetch hutang list' };
    }
  }

  /**
   * Get payment history for a specific purchase invoice
   */
  static async getDetailPelunasanHutang(pembelianId: number): Promise<{
    status: boolean;
    data?: Array<{
      tanggal: string;
      kodeBA: string | null;
      keterangan: string | null;
      saldo: number | string;
    }>;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/detailpelunasanhutang/join/pelunasanhutang/${pembelianId}`);
      return response;
    } catch (error) {
      console.error('Error fetching detail pelunasan hutang:', error);
      return { status: false, reason: 'Failed to fetch detail pelunasan hutang' };
    }
  }

  /**
   * Update due date for purchase invoice
   */
  static async updateJatuhTempo(pembelianId: number, tgl_jatuh_tempo: string): Promise<{
    status: boolean;
    message?: string;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/update/pembelian/${pembelianId}/jatuh_tempo`, {
        method: 'PATCH',
        body: JSON.stringify({ tgl_jatuh_tempo }),
      });
      return response;
    } catch (error) {
      console.error('Error updating due date:', error);
      return { status: false, reason: 'Failed to update due date' };
    }
  }

  /**
   * Bulk settle selected debts for a supplier
   */
  static async lunasiHutangTerpilih(id_pembelian: number[], id_supplier: number): Promise<{
    status: boolean;
    message?: string;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/post/hutang/lunasi-terpilih', {
        method: 'POST',
        body: JSON.stringify({ id_pembelian, id_supplier }),
      });
      return response;
    } catch (error) {
      console.error('Error settling selected debts:', error);
      return { status: false, reason: 'Failed to settle selected debts' };
    }
  }

  // =====================================================
  // PELUNASAN PEMBELIAN (AP SETTLEMENT) ENDPOINTS
  // =====================================================

  /**
   * Generic table search endpoint used by search modals
   */
  static async searchTable(body: { table: string; shows?: any[]; fields?: string[]; query?: string }): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/search/table', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      return response;
    } catch (error) {
      console.error('Error in searchTable:', error);
      return { status: false, reason: 'Failed table search' };
    }
  }

  /**
   * Get single Pelunasan Hutang record by ID
   */
  static async getPelunasanHutangById(id: string | number): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/pelunasanhutang/condition/and/id:equal:${id}`);
      return response;
    } catch (error) {
      console.error('Error fetching pelunasan hutang by id:', error);
      return { status: false, reason: 'Failed to fetch pelunasan hutang' };
    }
  }

  /**
   * Get Supplier info by ID
   */
  static async getSupplierById(id: number): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/supplier/condition/and/id:equal:${id}`);
      return response;
    } catch (error) {
      console.error('Error fetching supplier by id:', error);
      return { status: false, reason: 'Failed to fetch supplier' };
    }
  }

  /**
   * Get Detail Pelunasan Hutang line items by pelunasan ID
   */
  static async getDetailPelunasanHutangById(id_pelunasan: string | number): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/detailpelunasanhutang/condition/and/id_pelunasan:equal:${id_pelunasan}`);
      return response;
    } catch (error) {
      console.error('Error fetching detail pelunasan hutang by id_pelunasan:', error);
      return { status: false, reason: 'Failed to fetch detail pelunasan hutang' };
    }
  }

  /**
   * Get Pembelian records by multi-IDs (comma separated)
   */
  static async getPembelianByIds(ids: string): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/pembelian/by-ids/${ids}`);
      return response;
    } catch (error) {
      console.error('Error fetching pembelian by ids:', error);
      return { status: false, reason: 'Failed to fetch pembelian list' };
    }
  }

  /**
   * Get single Pembelian record by ID
   */
  static async getPembelianById(id: number | string): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/pembelian/condition/and/id:equal:${id}`);
      return response;
    } catch (error) {
      console.error('Error fetching pembelian by id:', error);
      return { status: false, reason: 'Failed to fetch pembelian' };
    }
  }

  /**
   * Get Retur Pembelian items by supplier ID
   */
  static async getReturPembelianBySupplier(supplierId: number): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/returpembelian/join/pembelian/${supplierId}`);
      return response;
    } catch (error) {
      console.error('Error fetching retur pembelian by supplier:', error);
      return { status: false, reason: 'Failed to fetch retur pembelian' };
    }
  }

  /**
   * Get DP Beli sisa (remaining DP balance) items by supplier ID
   */
  static async getDPBeliSisaBySupplier(supplierId: number): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/dpbeli/sisa/${supplierId}`);
      return response;
    } catch (error) {
      console.error('Error fetching DP Beli sisa by supplier:', error);
      return { status: false, reason: 'Failed to fetch DP Beli sisa' };
    }
  }

  /**
   * Get Pelunasan Pembelian records within date interval
   */
  static async getPelunasanPembelianInterval(dateStart: string, dateEnd: string): Promise<{
    status: boolean;
    data?: any[];
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest(`/get/pelunasanpembelian/interval/${dateStart}/${dateEnd}`);
      return response;
    } catch (error) {
      console.error('Error fetching pelunasan pembelian interval:', error);
      return { status: false, reason: 'Failed to fetch pelunasan list' };
    }
  }

  /**
   * Save new Pelunasan Hutang (POST /pelunasan/hutang)
   */
  static async createPelunasanHutang(payload: any): Promise<{
    status: boolean;
    id?: number | string;
    reason?: string;
  }> {
    try {
      const formattedItems = (payload.items || []).map((item: any) => ({
        idPembelian: item.idPembelian || item.id_pembelian || 0,
        idRetur: item.idRetur || item.id_retur || 0,
        idDP: item.idDP || item.id_dp || 0,
        total: item.total ?? item.totalhutang ?? "0",
        bayar: item.bayar ?? item.saldo ?? "0",
        ...(item.source_type ? { source_type: item.source_type } : {}),
      }));

      const formattedPayload = {
        tanggal: payload.tanggal,
        id_supplier: payload.id_supplier || payload.idSupplier || 0,
        keterangan: payload.keterangan || "",
        kodeBA: payload.kodeBA || payload.kode_baganAkun || "",
        items: formattedItems,
      };

      const response = await this.authenticatedRequest('/pelunasan/hutang', {
        method: 'POST',
        body: JSON.stringify(formattedPayload),
      });
      return response;
    } catch (error) {
      console.error('Error creating pelunasan hutang:', error);
      return { status: false, reason: 'Failed to save pelunasan' };
    }
  }

  /**
   * Update existing Pelunasan Hutang (PATCH /pelunasan/hutang)
   */
  static async updatePelunasanHutang(payload: any): Promise<{
    status: boolean;
    reason?: string;
  }> {
    try {
      const formattedItems = (payload.items || []).map((item: any) => ({
        idPembelian: item.idPembelian || item.id_pembelian || 0,
        idRetur: item.idRetur || item.id_retur || 0,
        idDP: item.idDP || item.id_dp || 0,
        total: item.total ?? item.totalhutang ?? "0",
        bayar: item.bayar ?? item.saldo ?? "0",
        ...(item.source_type ? { source_type: item.source_type } : {}),
      }));

      const formattedPayload = {
        id: payload.id,
        tanggal: payload.tanggal,
        id_supplier: payload.id_supplier || payload.idSupplier || 0,
        keterangan: payload.keterangan || "",
        kodeBA: payload.kodeBA || payload.kode_baganAkun || "",
        items: formattedItems,
      };

      const response = await this.authenticatedRequest('/pelunasan/hutang', {
        method: 'PATCH',
        body: JSON.stringify(formattedPayload),
      });
      return response;
    } catch (error) {
      console.error('Error updating pelunasan hutang:', error);
      return { status: false, reason: 'Failed to update pelunasan' };
    }
  }

  /**
   * Delete Pelunasan Hutang (DELETE /pelunasanpembelian)
   */
  static async deletePelunasanHutang(id: string): Promise<{
    status: boolean;
    reason?: string;
  }> {
    try {
      const response = await this.authenticatedRequest('/pelunasanpembelian', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      return response;
    } catch (error) {
      console.error('Error deleting pelunasan hutang:', error);
      return { status: false, reason: 'Failed to delete pelunasan' };
    }
  }

  // =====================================================
  // PIUTANG (ACCOUNTS RECEIVABLE) ENDPOINTS
  // =====================================================

  /**
   * Get customers with outstanding receivables (filtered by sale date range)
   */
  static async getPiutangCustomers(dateStart: string, dateEnd: string): Promise<{
    status: boolean;
    data?: Array<{
      id_customer: number;
      nama_cust: string | null;
      total_piutang: number | string;
      total_sisa_piutang: number | string;
    }>;
    reason?: string;
  }> {
    try {
      const qs = `dateStart=${encodeURIComponent(dateStart)}&dateEnd=${encodeURIComponent(dateEnd)}`;
      return await this.authenticatedRequest(`/get/piutang/customers?${qs}`);
    } catch (error) {
      console.error('Error fetching customers with piutang:', error);
      return { status: false, reason: 'Failed to fetch customers with piutang' };
    }
  }

  /**
   * Get paginated and filtered sales receivables
   */
  static async getPiutangList(params: {
    tipe?: 'all' | 'online' | 'offline';
    status?: 'all' | 'lunas' | 'belum_lunas';
    dateStart?: string;
    dateEnd?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortOrder?: 'ASC' | 'DESC';
    id_customer?: number;
  }): Promise<{
    status: boolean;
    data?: any[];
    pagination?: { page?: number; pageSize?: number; totalRows: number; totalPages: number };
    reason?: string;
  }> {
    try {
      const qs = this.buildPiutangQuery(params);
      return await this.authenticatedRequest(`/get/piutang${qs}`);
    } catch (error) {
      console.error('Error fetching piutang list:', error);
      return { status: false, reason: 'Failed to fetch piutang list' };
    }
  }

  /**
   * Get summary totals (all rows matching the filter, not just the current page)
   */
  static async getPiutangSummary(params: {
    tipe?: 'all' | 'online' | 'offline';
    status?: 'all' | 'lunas' | 'belum_lunas';
    dateStart?: string;
    dateEnd?: string;
    id_customer?: number;
  }): Promise<{
    status: boolean;
    data?: {
      totalPiutangBelumLunas: number | string | null;
      countJatuhTempo: number | string | null;
      totalTerbayar: number | string | null;
    };
    reason?: string;
  }> {
    try {
      const qs = this.buildPiutangQuery(params);
      return await this.authenticatedRequest(`/get/piutang/summary${qs}`);
    } catch (error) {
      console.error('Error fetching piutang summary:', error);
      return { status: false, reason: 'Failed to fetch piutang summary' };
    }
  }

  private static buildPiutangQuery(params: Record<string, any>): string {
    const parts: string[] = [];
    Object.keys(params).forEach((key) => {
      const value = params[key];
      if (value === undefined || value === null || value === '') return;
      parts.push(`${key}=${encodeURIComponent(String(value))}`);
    });
    return parts.length > 0 ? `?${parts.join('&')}` : '';
  }

  /**
   * Get payment history for a specific sales invoice
   */
  static async getDetailPelunasanPiutang(penjualanId: number): Promise<{
    status: boolean;
    data?: Array<{
      tanggal: string;
      kodeBA: string | null;
      keterangan: string | null;
      saldo: number | string;
    }>;
    reason?: string;
  }> {
    try {
      return await this.authenticatedRequest(`/get/detailpelunasanpiutang/join/pelunasanpiutang/${penjualanId}`);
    } catch (error) {
      console.error('Error fetching detail pelunasan piutang:', error);
      return { status: false, reason: 'Failed to fetch detail pelunasan piutang' };
    }
  }

  /**
   * Update due date for a sales invoice (backend route is POST, unlike pembelian's PATCH)
   */
  static async updateJatuhTempoPenjualan(penjualanId: number, tgl_jatuh_tempo: string): Promise<{
    status: boolean;
    message?: string;
    reason?: string;
  }> {
    try {
      return await this.authenticatedRequest(`/update/penjualan/${penjualanId}/jatuh_tempo`, {
        method: 'POST',
        body: JSON.stringify({ tgl_jatuh_tempo }),
      });
    } catch (error) {
      console.error('Error updating penjualan due date:', error);
      return { status: false, reason: 'Failed to update due date' };
    }
  }

  /**
   * Validate selected receivables before bulk settlement ("Lunasi Terpilih")
   */
  static async lunasiPiutangTerpilih(id_penjualan: number[]): Promise<{
    status: boolean;
    total_piutang?: number;
    message?: string;
    reason?: string;
  }> {
    try {
      return await this.authenticatedRequest('/post/piutang/lunasi-terpilih', {
        method: 'POST',
        body: JSON.stringify({ id_penjualan }),
      });
    } catch (error) {
      console.error('Error settling selected piutang:', error);
      return { status: false, reason: 'Failed to settle selected piutang' };
    }
  }

  // =====================================================
  // PELUNASAN PENJUALAN (AR SETTLEMENT) ENDPOINTS
  // =====================================================

  static async getCustomerById(id: number | string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/customer/condition/and/id:equal:${id}`);
    } catch (error) {
      console.error('Error fetching customer by id:', error);
      return { status: false, reason: 'Failed to fetch customer' };
    }
  }

  static async getPenjualanByIds(ids: string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/penjualan/by-ids/${ids}`);
    } catch (error) {
      console.error('Error fetching penjualan by ids:', error);
      return { status: false, reason: 'Failed to fetch penjualan list' };
    }
  }

  static async getPenjualanById(id: number | string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/penjualan/condition/and/id:equal:${id}`);
    } catch (error) {
      console.error('Error fetching penjualan by id:', error);
      return { status: false, reason: 'Failed to fetch penjualan' };
    }
  }

  static async getPenjualanByCustomer(customerId: number | string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/penjualan/condition/and/id_customer:equal:${customerId}`);
    } catch (error) {
      console.error('Error fetching penjualan by customer:', error);
      return { status: false, reason: 'Failed to fetch penjualan' };
    }
  }

  static async getReturPenjualanById(id: number | string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/returpenjualan/condition/and/id:equal:${id}`);
    } catch (error) {
      console.error('Error fetching retur penjualan by id:', error);
      return { status: false, reason: 'Failed to fetch retur penjualan' };
    }
  }

  static async getReturPenjualanByCustomer(customerId: number | string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/returpenjualan/join/penjualan/${customerId}`);
    } catch (error) {
      console.error('Error fetching retur penjualan by customer:', error);
      return { status: false, reason: 'Failed to fetch retur penjualan' };
    }
  }

  static async getDPJualSisaByCustomer(customerId: number | string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/dpjual/sisa/${customerId}`);
    } catch (error) {
      console.error('Error fetching DP Jual sisa by customer:', error);
      return { status: false, reason: 'Failed to fetch DP Jual sisa' };
    }
  }

  static async getPelunasanPiutangById(id: string | number): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/pelunasanpiutang/condition/and/id:equal:${id}`);
    } catch (error) {
      console.error('Error fetching pelunasan piutang by id:', error);
      return { status: false, reason: 'Failed to fetch pelunasan piutang' };
    }
  }

  static async getDetailPelunasanPiutangById(id_pelunasan: string | number): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/detailpelunasanpiutang/condition/and/id_pelunasan:equal:${id_pelunasan}`);
    } catch (error) {
      console.error('Error fetching detail pelunasan piutang by id_pelunasan:', error);
      return { status: false, reason: 'Failed to fetch detail pelunasan piutang' };
    }
  }

  static async getPelunasanPenjualanInterval(dateStart: string, dateEnd: string): Promise<{ status: boolean; data?: any[]; reason?: string }> {
    try {
      return await this.authenticatedRequest(`/get/pelunasanpenjualan/interval/${dateStart}/${dateEnd}`);
    } catch (error) {
      console.error('Error fetching pelunasan penjualan interval:', error);
      return { status: false, reason: 'Failed to fetch pelunasan list' };
    }
  }

  /**
   * Save new Pelunasan Piutang (POST /pelunasan/piutang).
   * Payload sengaja TIDAK memakai field `penjualan[]`/`fromMobile` karena itu memicu jalur
   * pelunasanPiutangMobile (khusus invoice marketplace) yang tidak mendukung retur/DP/jurnal.
   */
  static async createPelunasanPiutang(payload: any): Promise<{ status: boolean; id?: number | string; reason?: any }> {
    try {
      return await this.authenticatedRequest('/pelunasan/piutang', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (error) {
      console.error('Error creating pelunasan piutang:', error);
      return { status: false, reason: 'Failed to save pelunasan' };
    }
  }

  static async updatePelunasanPiutang(payload: any): Promise<{ status: boolean; reason?: any }> {
    try {
      return await this.authenticatedRequest('/pelunasan/piutang', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    } catch (error) {
      console.error('Error updating pelunasan piutang:', error);
      return { status: false, reason: 'Failed to update pelunasan' };
    }
  }

  static async deletePelunasanPiutang(id: string): Promise<{ status: boolean; reason?: any }> {
    try {
      return await this.authenticatedRequest('/pelunasanpenjualan', {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
    } catch (error) {
      console.error('Error deleting pelunasan piutang:', error);
      return { status: false, reason: 'Failed to delete pelunasan' };
    }
  }

  /**
   * Update FCM push notification token for this device
   */
  static async updateFcmToken(fcmToken: string): Promise<{ success: boolean; message?: string }> {
    try {
      const deviceId = await this.getOrCreateDeviceId();
      console.log('📱 [API] Updating FCM token for device:', deviceId);

      const response = await this.authenticatedRequest('/api/device/fcm-token', {
        method: 'POST',
        body: JSON.stringify({
          deviceId,
          fcmToken,
        }),
      });

      return {
        success: response?.status === true || response?.success === true,
        message: response?.message || response?.reason,
      };
    } catch (error: any) {
      console.error('❌ [API] Failed to update FCM token:', error);
      return { success: false, message: error?.message };
    }
  }

  /**
   * Ambil pengaturan notifikasi push perangkat ini (Pesanan & Chat). Default keduanya aktif.
   */
  static async getNotificationSettings(): Promise<{ success: boolean; order: boolean; chat: boolean; message?: string }> {
    try {
      const deviceId = await this.getOrCreateDeviceId();
      const response = await this.authenticatedRequest('/api/device/notification-settings/get', {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      });
      if (response?.status !== true) {
        return { success: false, order: true, chat: true, message: response?.reason };
      }
      return {
        success: true,
        order: response.settings?.order !== false,
        chat: response.settings?.chat !== false,
      };
    } catch (error: any) {
      return { success: false, order: true, chat: true, message: error?.message };
    }
  }

  /**
   * Simpan pengaturan notifikasi push perangkat ini. Hanya field yang dikirim yang diubah.
   */
  static async updateNotificationSettings(
    patch: { order?: boolean; chat?: boolean }
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const deviceId = await this.getOrCreateDeviceId();
      const response = await this.authenticatedRequest('/api/device/notification-settings', {
        method: 'POST',
        body: JSON.stringify({ deviceId, ...patch }),
      });
      return { success: response?.status === true, message: response?.reason || response?.message };
    } catch (error: any) {
      return { success: false, message: error?.message };
    }
  }
}

export default ApiService;



