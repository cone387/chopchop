import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { apiClient } from './api';
import { getStoredPushToken, setStoredPushToken } from './storage';

export const REMINDER_CHANNEL_ID = 'persistent-reminders';
export const REMINDER_CATEGORY_ID = 'persistent-reminder-actions';

export const NOTIFICATION_ACTION_ACK = 'REMINDER_ACK';
export const NOTIFICATION_ACTION_SNOOZE_10 = 'REMINDER_SNOOZE_10';
export const NOTIFICATION_ACTION_DONE = 'REMINDER_DONE';

export interface PushRegistrationStatus {
  permissionStatus: string;
  expoPushToken: string | null;
  registeredWithServer: boolean;
  error?: string;
}

export function configureForegroundNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export async function setupNotificationCategoriesAndChannels(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'ChopChop 持续提醒',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#1490FF',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
    });
  }

  await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY_ID, [
    {
      identifier: NOTIFICATION_ACTION_ACK,
      buttonTitle: '知道了',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTION_SNOOZE_10,
      buttonTitle: '延后 10 分钟',
      options: { opensAppToForeground: false },
    },
    {
      identifier: NOTIFICATION_ACTION_DONE,
      buttonTitle: '标记完成',
      options: { opensAppToForeground: false },
    },
  ]);
}

export async function registerForPushNotificationsAsync(): Promise<PushRegistrationStatus> {
  try {
    await setupNotificationCategoriesAndChannels();

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;

    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') {
      return {
        permissionStatus: finalStatus,
        expoPushToken: null,
        registeredWithServer: false,
        error: '系统通知权限未开启，请在系统设置中允许 ChopChop 发送通知。',
      };
    }

    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
      (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;

    const tokenRes = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenRes.data;

    await setStoredPushToken(token);
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    const deviceName = `ChopChop ${Platform.OS === 'ios' ? 'iOS' : 'Android'}`;
    await apiClient.registerDevice({ platform, token, deviceName });

    return {
      permissionStatus: finalStatus,
      expoPushToken: token,
      registeredWithServer: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      permissionStatus: 'error',
      expoPushToken: await getStoredPushToken(),
      registeredWithServer: false,
      error: message,
    };
  }
}

export async function unregisterPushDeviceAsync(): Promise<void> {
  const token = await getStoredPushToken();
  if (!token) return;
  try {
    await apiClient.unregisterDevice(token);
  } catch {
    // ignore network failure during logout
  }
  await setStoredPushToken(null);
}

export async function updateAppBadgeCount(count: number): Promise<void> {
  try {
    await Notifications.setBadgeCountAsync(Math.max(0, count));
  } catch {
    // ignore on unsupported platforms
  }
}

export async function sendTestLocalNotification(): Promise<void> {
  await setupNotificationCategoriesAndChannels();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'ChopChop 持续提醒测试',
      body: '推送与本地提醒通道已就绪，长按通知可体验快捷处理按钮。',
      sound: 'default',
      categoryIdentifier: REMINDER_CATEGORY_ID,
      interruptionLevel: 'timeSensitive',
      data: { test: true },
    },
    trigger: null,
  });
}
