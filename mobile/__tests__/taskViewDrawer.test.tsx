import React from 'react';
import { AccessibilityInfo, Animated, AppState } from 'react-native';
import { render, act } from '@testing-library/react-native';
import TaskViewDrawer, { type TaskViewDrawerHandle } from '../src/components/TaskViewDrawer';

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return { LinearGradient: View };
});

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
}));

jest.mock('@expo/vector-icons', () => {
  const { View } = require('react-native');
  return { Ionicons: View };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('../src/theme/theme', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bgCard: '#fff',
      bgSecondary: '#f3f4f6',
      border: '#e5e7eb',
      divider: '#e5e7eb',
      overlay: 'rgba(0,0,0,0.4)',
      accent: '#d8131a',
      accentSoft: '#fde8e8',
      textPrimary: '#111827',
      textSecondary: '#4b5563',
      textMuted: '#9ca3af',
      success: '#10b981',
      warning: '#f59e0b',
    },
  }),
}));

describe('TaskViewDrawer gesture state machine', () => {
  let timingSpy: jest.SpyInstance;
  let rafSpy: jest.SpyInstance;
  let reduceMotionSpy: jest.SpyInstance;

  beforeEach(() => {
    reduceMotionSpy = jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(false);
    rafSpy = jest
      .spyOn(global, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });
    timingSpy = jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
      start: (cb?: (result: { finished: boolean }) => void) => {
        if (typeof config.toValue === 'number') {
          (value as Animated.Value).setValue(config.toValue);
        }
        cb?.({ finished: true });
      },
      stop: jest.fn(),
      reset: jest.fn(),
    }));
  });

  afterEach(() => {
    timingSpy.mockRestore();
    rafSpy.mockRestore();
    reduceMotionSpy.mockRestore();
    jest.restoreAllMocks();
  });

  async function renderDrawer(overrides: Partial<React.ComponentProps<typeof TaskViewDrawer>> = {}) {
    const ref = React.createRef<TaskViewDrawerHandle>();
    const onOpen = jest.fn();
    const onClose = jest.fn();
    const onSelect = jest.fn();
    const props: React.ComponentProps<typeof TaskViewDrawer> = {
      visible: false,
      selection: 'today',
      tasks: [],
      totalDone: 0,
      views: [],
      projects: [],
      groups: [],
      user: { id: 'u1', name: 'Tester' },
      wsConnected: true,
      isOffline: false,
      pendingSyncCount: 0,
      onSelect,
      onOpen,
      onClose,
      ...overrides,
    };
    const utils = render(<TaskViewDrawer ref={ref} {...props} />);
    await act(async () => {
      await Promise.resolve();
    });
    return { ...utils, ref, props, onOpen, onClose, onSelect };
  }

  test('opens on drag past threshold and unmounts cleanly on short cancelled drag', async () => {
    const { ref, queryByText, onOpen, rerender, props } = await renderDrawer();

    // Initially unmounted
    expect(queryByText('智能视图')).toBeNull();

    // Short drag below threshold mounts temporarily then unmounts on release
    act(() => {
      ref.current?.updateOpenDrag(24);
    });
    expect(queryByText('智能视图')).not.toBeNull();
    expect(ref.current?.isDraggingOpen()).toBe(true);

    act(() => {
      ref.current?.finishOpenDrag(24, 0.05);
    });
    expect(onOpen).not.toHaveBeenCalled();
    expect(ref.current?.isDraggingOpen()).toBe(false);
    expect(queryByText('智能视图')).toBeNull();

    // Full drag (including same-tick fast flick) stays mounted and notifies parent
    act(() => {
      ref.current?.updateOpenDrag(140);
      ref.current?.finishOpenDrag(140, 0.6);
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(queryByText('智能视图')).not.toBeNull();
    rerender(<TaskViewDrawer ref={ref} {...props} visible={true} />);
    expect(queryByText('智能视图')).not.toBeNull();
  });

  test('does not deadlock when visible flips true externally mid-drag (iOS ScrollView bounce race)', async () => {
    const { ref, queryByText, onOpen, rerender, props } = await renderDrawer();

    // 1. User begins right-swipe drag
    act(() => {
      ref.current?.updateOpenDrag(16);
    });
    expect(queryByText('智能视图')).not.toBeNull();

    // 2. Externally (e.g. iOS ScrollView overscroll) visible becomes true mid-drag
    rerender(<TaskViewDrawer ref={ref} {...props} visible={true} />);

    // 3. Native ScrollView cancels JS responder -> finishOpenDrag called with small dx=16, vx=0
    act(() => {
      ref.current?.finishOpenDrag(16, 0);
    });
    expect(ref.current?.isDraggingOpen()).toBe(false);
    // Drawer stays mounted and open (not closed off-screen while visible=true)
    expect(queryByText('智能视图')).not.toBeNull();

    // 4. Close drawer and verify subsequent drag-open still works cleanly
    rerender(<TaskViewDrawer ref={ref} {...props} visible={false} />);
    expect(queryByText('智能视图')).toBeNull();

    act(() => {
      ref.current?.updateOpenDrag(120);
      ref.current?.finishOpenDrag(120, 0.5);
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(queryByText('智能视图')).not.toBeNull();
    rerender(<TaskViewDrawer ref={ref} {...props} visible={true} />);
    expect(queryByText('智能视图')).not.toBeNull();
  });

  test('recovers cleanly via cancelOpenDrag or AppState background without sticking drag state', async () => {
    let appStateHandler: ((state: string) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateHandler = handler as (state: string) => void;
      return { remove: jest.fn() };
    });

    const { ref, queryByText, onOpen } = await renderDrawer();

    // Simulate interrupted drag where release/terminate never fired, then AppState goes inactive
    act(() => {
      ref.current?.updateOpenDrag(40);
    });
    expect(ref.current?.isDraggingOpen()).toBe(true);
    expect(queryByText('智能视图')).not.toBeNull();

    act(() => {
      appStateHandler?.('inactive');
    });
    expect(ref.current?.isDraggingOpen()).toBe(false);
    expect(queryByText('智能视图')).toBeNull();

    // Subsequent drag works normally
    act(() => {
      ref.current?.updateOpenDrag(130);
      ref.current?.finishOpenDrag(130, 0.5);
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(queryByText('智能视图')).not.toBeNull();
  });
});
