import axios, { AxiosError, AxiosRequestConfig } from 'axios';
import { Platform } from 'react-native';
import { storage } from '../utils/storage';
import { syncBiometricSessionTokens } from '../utils/biometrics';
// Mock DB — loaded only when EXPO_PUBLIC_MOCK_API === 'true'
import { handleMockRequest } from './mockDb';

export interface ApiError {
  code: string;
  message: string;
  details: any;
}

// Environment variables — read EXPO_PUBLIC_API_BASE_URL or EXPO_PUBLIC_API_URL
const BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  process.env.EXPO_PUBLIC_API_URL ||
  'https://api.karamstay.in/api/v1';
// Mock mode is strictly opt-in: it only turns on when EXPO_PUBLIC_MOCK_API is explicitly
// 'true' (e.g. via local apps/mobile/.env). Production builds always hit BASE_URL.
const USE_MOCK = process.env.EXPO_PUBLIC_MOCK_API === 'true';

// Base Axios instance
export const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// A separate instance without polyfills to prevent infinite recursion
const rawClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Helper to set headers on rawClient too
export const syncAuthHeaders = (token: string | null) => {
  if (token) {
    apiClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    rawClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  } else {
    delete apiClient.defaults.headers.common['Authorization'];
    delete rawClient.defaults.headers.common['Authorization'];
  }
};

// Add request interceptor to insert access token
apiClient.interceptors.request.use(
  async (config) => {
    const token = await storage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle token refresh
let isRefreshing = false;
let refreshSubscribers: {
  resolve: (token: string) => void;
  reject: (error: any) => void;
}[] = [];

const onRefreshed = (token: string) => {
  refreshSubscribers.forEach((sub) => sub.resolve(token));
  refreshSubscribers = [];
};

const onRefreshFailed = (err: any) => {
  refreshSubscribers.forEach((sub) => sub.reject(err));
  refreshSubscribers = [];
};

const addRefreshSubscriber = (
  resolve: (token: string) => void,
  reject: (error: any) => void
) => {
  refreshSubscribers.push({ resolve, reject });
};

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    if (USE_MOCK) return Promise.reject(error); // Skip refresh loops in mock mode

    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };
    const reqUrl = originalRequest?.url || '';
    const isAuthEndpoint =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/refresh') ||
      reqUrl.includes('/auth/otp') ||
      reqUrl.includes('/auth/logout');

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          addRefreshSubscriber(
            (token: string) => {
              if (originalRequest.headers) {
                originalRequest.headers.Authorization = `Bearer ${token}`;
              }
              resolve(apiClient(originalRequest));
            },
            (err: any) => {
              reject(err);
            }
          );
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = await storage.getItem('refresh_token');
        if (!refreshToken) {
          isRefreshing = false;
          onRefreshFailed(error);
          await storage.deleteItem('access_token');
          await storage.deleteItem('refresh_token');
          syncAuthHeaders(null);
          return Promise.reject(error);
        }

        const response = await rawClient.post('/auth/refresh', { refresh_token: refreshToken });
        const { access_token, refresh_token: newRefreshToken } = response.data;

        await storage.setItem('access_token', access_token);
        await storage.setItem('refresh_token', newRefreshToken);
        syncAuthHeaders(access_token);
        await syncBiometricSessionTokens(access_token, newRefreshToken);

        isRefreshing = false;
        onRefreshed(access_token);

        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${access_token}`;
        }
        return apiClient(originalRequest);
      } catch (refreshError) {
        isRefreshing = false;
        onRefreshFailed(refreshError);
        await storage.deleteItem('access_token');
        await storage.deleteItem('refresh_token');
        syncAuthHeaders(null);
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);

const FIELD_LABELS: Record<string, string> = {
  email: 'Email address',
  password: 'Password',
  phone: 'Phone number',
  code: 'OTP verification code',
  name: 'Name',
  first_name: 'First name',
  last_name: 'Last name',
  address: 'Address',
  monthly_rent: 'Monthly rent',
  security_deposit: 'Security deposit',
  paperwork_fee: 'Paperwork fee',
  token_amount: 'Token amount',
  billing_day: 'Billing day',
  start_date: 'Start date',
  move_out_date: 'Move-out date',
  tenant_id: 'Tenant',
  property_id: 'Property',
  unit_id: 'Unit',
  tenancy_id: 'Tenancy',
  due_date: 'Due date',
  expense_date: 'Expense date',
  billing_period: 'Billing period',
  amount: 'Amount',
  category: 'Category',
  unit_no: 'Unit number',
  unit_type: 'Unit type',
  property_type: 'Property type',
};

function humanizeFieldName(rawField: string): string {
  const leaf = rawField.split('.').pop() || rawField;
  if (FIELD_LABELS[leaf]) return FIELD_LABELS[leaf];
  return leaf
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

// Helper to normalize backend error responses into clear, user-friendly notifications
export const parseApiError = (error: any): ApiError => {
  const reqUrl = String(error?.config?.url || '');
  const isAuthLogin = reqUrl.includes('/auth/login');
  const isOtpVerify = reqUrl.includes('/auth/otp/verify');
  const isAuthRoute = reqUrl.includes('/auth/');

  if (error?.response) {
    const status = error.response.status;
    const data = error.response.data;

    let rawMessage = '';
    if (typeof data?.detail === 'string') {
      rawMessage = data.detail;
    } else if (Array.isArray(data?.detail) && data.detail.length > 0) {
      rawMessage = data.detail
        .map((d: any) => {
          const locParts = Array.isArray(d.loc)
            ? d.loc.filter((l: any) => l !== 'body' && l !== 'query' && l !== 'path')
            : [];
          const field = locParts.length > 0 ? humanizeFieldName(String(locParts[locParts.length - 1])) : '';
          const msgText = String(d.msg || 'Invalid value').replace(/^Value error,\s*/i, '');
          return field ? `${field}: ${msgText}` : msgText;
        })
        .join(' | ');
    } else if (typeof data?.message === 'string') {
      rawMessage = data.message;
    } else if (typeof data?.error === 'string') {
      rawMessage = data.error;
    } else if (typeof error.message === 'string') {
      rawMessage = error.message;
    }

    if (status === 401) {
      const msg = isAuthLogin
        ? 'Wrong email or password. Please check your credentials and try again.'
        : isOtpVerify
        ? 'Wrong or expired OTP code. Please check the 6-digit code and try again.'
        : rawMessage && !/unauthorized|credentials/i.test(rawMessage)
        ? rawMessage
        : 'Your session has expired. Please sign in again to continue.';
      return {
        code: data?.code || 'UNAUTHORIZED',
        message: msg,
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 403) {
      return {
        code: data?.code || 'FORBIDDEN',
        message:
          rawMessage && rawMessage !== 'Forbidden'
            ? rawMessage
            : 'You do not have permission to access or perform this action.',
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 404) {
      const isGenericNotFound =
        !rawMessage ||
        rawMessage.trim().toLowerCase() === 'not found' ||
        /not implemented|coming soon/i.test(rawMessage);
      return {
        code: data?.code || 'NOT_FOUND',
        message: isGenericNotFound
          ? 'This section or feature is currently under construction. Please check back later.'
          : rawMessage,
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 409) {
      return {
        code: data?.code || 'CONFLICT',
        message:
          rawMessage ||
          'This entry conflicts with an existing record. Please check the details and try again.',
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 422) {
      const cleanValidation =
        rawMessage && rawMessage !== 'Unprocessable Entity'
          ? `Please check the unfilled or invalid fields: ${rawMessage}`
          : 'Some required fields or agreements are missing or invalid. Please check your entries and try again.';
      return {
        code: data?.code || 'VALIDATION_ERROR',
        message: cleanValidation,
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 429) {
      const lower = rawMessage.toLowerCase();
      const isDailyOtp = lower.includes('5 otp') || lower.includes('daily') || lower.includes('per day');
      return {
        code: data?.code || 'RATE_LIMITED',
        message: isDailyOtp
          ? 'Daily OTP limit reached (max 5 OTPs per day). Please wait until tomorrow or use Biometrics / Phone PIN to sign in.'
          : 'Too many attempts. Please wait for some time and try again.',
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 501) {
      return {
        code: data?.code || 'UNDER_CONSTRUCTION',
        message: 'This feature is currently under construction. Please try again later.',
        details: data?.details || data?.detail || null,
      };
    }

    if (status === 502 || status === 503 || status === 504) {
      return {
        code: 'MAINTENANCE',
        message: isAuthRoute
          ? 'Sorry, you are unable to log in right now because the app is under maintenance. Please wait a short while and try again.'
          : 'The app is temporarily under maintenance. Please wait a short while and try again.',
        details: data?.details || data?.detail || null,
      };
    }

    if (status >= 500) {
      return {
        code: data?.code || 'SERVER_ERROR',
        message:
          rawMessage && !/internal server error/i.test(rawMessage)
            ? rawMessage
            : 'Something went wrong on our server. Please wait a moment and try again.',
        details: data?.details || data?.detail || null,
      };
    }

    return {
      code: data?.code || 'HTTP_ERROR',
      message: rawMessage || 'Something went wrong. Please check and try again.',
      details: data?.details || data?.detail || null,
    };
  }

  if (error?.code === 'ECONNABORTED' || /timeout/i.test(String(error?.message || ''))) {
    return {
      code: 'TIMEOUT_ERROR',
      message: 'Request timed out. Please wait a moment and try again.',
      details: null,
    };
  }

  if (error?.request) {
    const isWebLocalhost =
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      (window.location?.hostname === 'localhost' || window.location?.hostname === '127.0.0.1');
    const pointsToLiveApi = BASE_URL.includes('api.karamstay.in');

    if (isWebLocalhost && pointsToLiveApi) {
      return {
        code: 'CORS_OR_NETWORK_ERROR',
        message:
          'Local browser (localhost) cannot connect directly to api.karamstay.in due to CORS security. Point EXPO_PUBLIC_API_BASE_URL to http://localhost:8000/api/v1 for local testing, or open https://app.karamstay.in.',
        details: null,
      };
    }

    return {
      code: 'NETWORK_ERROR',
      message: 'Unable to connect to the server. Please check your internet connection and try again.',
      details: null,
    };
  }

  return {
    code: error?.code || 'UNKNOWN_ERROR',
    message: error?.message || 'An unexpected error occurred. Please try again.',
    details: null,
  };
};

/**
 * Normalizes any storage or download URL (S3, backend stream, or local dev fallback)
 * into a fully resolvable absolute URL for React Native WebBrowser and Image components.
 */
export const resolveStorageUrl = (url?: string | null): string => {
  if (!url) return '';
  const baseURL = (apiClient.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');
  if (url.includes('s3.local.karamstay.internal')) {
    const parts = url.split('s3.local.karamstay.internal/');
    if (parts.length > 1) {
      const pathWithQuery = parts[1];
      const slashIdx = pathWithQuery.indexOf('/');
      const keyAndQuery = slashIdx !== -1 ? pathWithQuery.slice(slashIdx + 1) : pathWithQuery;
      const cleanKey = keyAndQuery.split('?')[0];
      return `${apiClient.defaults.baseURL}/storage/file?key=${encodeURIComponent(cleanKey)}`;
    }
  }
  if (url.startsWith('/')) {
    return `${baseURL}${url}`;
  }
  return url;
};

// Mock mode request interceptor
apiClient.interceptors.request.use((config) => {
  if (USE_MOCK) {
    // In mock mode, intercept all calls and route to the isolated mock router.
    config.adapter = (async (cfg: any) => {
      try {
        const res = await handleMockRequest(cfg);
        return {
          data: res.data,
          status: res.status,
          statusText: 'OK',
          headers: {},
          config: cfg,
        };
      } catch (err: any) {
        throw new AxiosError(err.message, undefined, cfg, undefined, {
          data: { code: 'INTERNAL_ERROR', message: err.message },
          status: 500,
          statusText: 'Internal Error',
          headers: {},
          config: cfg,
        } as any);
      }
    }) as any;
  }
  return config;
});

