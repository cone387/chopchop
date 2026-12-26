import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import LoginScreen from '../src/screens/LoginScreen';

const mockUseApp = jest.fn();

jest.mock('../src/context/AppContext', () => ({
  useApp: () => mockUseApp(),
}));

jest.mock('../src/services/storage', () => ({
  getDefaultServerUrl: () => 'https://gochopchop.com',
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'dismiss' }),
}));

jest.mock('@expo/vector-icons', () => {
  const { View } = require('react-native');
  return { Ionicons: View };
});

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

jest.mock('../src/theme/theme', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bgPrimary: '#ffffff',
      bgCard: '#ffffff',
      bgInput: '#f3f4f6',
      border: '#e5e7eb',
      divider: '#e5e7eb',
      accent: '#d8131a',
      accentSoft: '#fde8e8',
      onAccent: '#ffffff',
      danger: '#dc2626',
      dangerSoft: '#fee2e2',
      textPrimary: '#111827',
      textSecondary: '#4b5563',
      textMuted: '#9ca3af',
    },
  }),
}));

function makeAppContext(overrides: Record<string, unknown> = {}) {
  return {
    serverUrl: 'https://gochopchop.com',
    legalAgreed: true,
    setLegalAgreed: jest.fn(),
    rememberedEmail: 'cone@gochopchop.com',
    saveRememberedEmail: jest.fn(),
    updateServerUrl: jest.fn().mockResolvedValue(undefined),
    loginWithPassword: jest.fn().mockResolvedValue({ mfaRequired: false }),
    sendLoginOtp: jest.fn().mockResolvedValue({ otpToken: 'otp_1', cooldownSeconds: 60 }),
    verifyLoginOtp: jest.fn().mockResolvedValue(undefined),
    verifyMfa: jest.fn().mockResolvedValue(undefined),
    registerWithEmail: jest.fn().mockResolvedValue({
      verificationMethod: 'otp',
      requiresEmailVerification: true,
      registerToken: 'reg_tok_1',
      cooldownSeconds: 60,
      message: '6 位注册验证码已发送到你的邮箱，10 分钟内有效。',
    }),
    verifyRegisterOtp: jest.fn().mockResolvedValue(undefined),
    forgotPassword: jest.fn().mockResolvedValue({ message: '已发送重置邮件' }),
    loginWithOidc: jest.fn().mockResolvedValue(undefined),
    loginWithCode: jest.fn().mockResolvedValue(undefined),
    error: null,
    clearError: jest.fn(),
    ...overrides,
  };
}

describe('LoginScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('prefills remembered email, wires iOS AutoFill props, and toggles password visibility', () => {
    mockUseApp.mockReturnValue(makeAppContext());
    const { getByPlaceholderText, getByTestId } = render(<LoginScreen />);

    const emailInput = getByPlaceholderText('you@gochopchop.com');
    const passwordInput = getByPlaceholderText('请输入密码');

    expect(emailInput.props.value).toBe('cone@gochopchop.com');
    expect(emailInput.props.textContentType).toBe('username');
    expect(passwordInput.props.textContentType).toBe('password');
    expect(passwordInput.props.secureTextEntry).toBe(true);

    fireEvent.press(getByTestId('toggle-password-visibility'));
    expect(getByPlaceholderText('请输入密码').props.secureTextEntry).toBe(false);

    fireEvent.press(getByTestId('toggle-password-visibility'));
    expect(getByPlaceholderText('请输入密码').props.secureTextEntry).toBe(true);
  });

  test('skips legal modal when already agreed, and persists agreement on confirm when not yet agreed', async () => {
    const loginWithPassword = jest.fn().mockResolvedValue({ mfaRequired: false });
    const setLegalAgreed = jest.fn();
    mockUseApp.mockReturnValue(
      makeAppContext({
        legalAgreed: false,
        setLegalAgreed,
        loginWithPassword,
      })
    );

    const { getByPlaceholderText, getByText, queryByText } = render(<LoginScreen />);
    fireEvent.changeText(getByPlaceholderText('请输入密码'), 'StrongPass123');
    fireEvent.press(getByText('登录'));

    // Modal appears because legalAgreed was false
    expect(queryByText('同意并继续')).not.toBeNull();
    expect(loginWithPassword).not.toHaveBeenCalled();

    fireEvent.press(getByText('同意并继续'));
    await waitFor(() => {
      expect(setLegalAgreed).toHaveBeenCalledWith(true);
      expect(loginWithPassword).toHaveBeenCalledWith('cone@gochopchop.com', 'StrongPass123');
    });
  });

  test('completes in-app 6-digit OTP registration flow without leaving the app', async () => {
    const registerWithEmail = jest.fn().mockResolvedValue({
      verificationMethod: 'otp',
      requiresEmailVerification: true,
      registerToken: 'reg_tok_42',
      cooldownSeconds: 60,
      message: '6 位注册验证码已发送到你的邮箱，10 分钟内有效。',
    });
    const verifyRegisterOtp = jest.fn().mockResolvedValue(undefined);
    mockUseApp.mockReturnValue(
      makeAppContext({
        rememberedEmail: '',
        registerWithEmail,
        verifyRegisterOtp,
      })
    );

    const { getByText, getByPlaceholderText, getByTestId } = render(<LoginScreen />);
    fireEvent.press(getByText('注册账号'));

    const emailInput = getByPlaceholderText('you@gochopchop.com');
    const passwordInput = getByPlaceholderText('请输入至少 8 位密码');
    const codeInput = getByPlaceholderText('6 位数字验证码');

    expect(passwordInput.props.textContentType).toBe('newPassword');
    expect(codeInput.props.textContentType).toBe('oneTimeCode');
    expect(passwordInput.props.secureTextEntry).toBe(true);

    fireEvent.press(getByTestId('toggle-password-visibility'));
    expect(getByPlaceholderText('请输入至少 8 位密码').props.secureTextEntry).toBe(false);

    fireEvent.changeText(emailInput, 'newuser@gochopchop.com');
    fireEvent.changeText(passwordInput, 'StrongPass123');
    fireEvent.press(getByText('获取验证码'));

    await waitFor(() => {
      expect(registerWithEmail).toHaveBeenCalledWith({
        email: 'newuser@gochopchop.com',
        name: undefined,
        password: 'StrongPass123',
      });
    });

    fireEvent.changeText(codeInput, '654321');
    fireEvent.press(getByText('完成注册并登录'));

    await waitFor(() => {
      expect(verifyRegisterOtp).toHaveBeenCalledWith('reg_tok_42', '654321');
    });
  });
});
