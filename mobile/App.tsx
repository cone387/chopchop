import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { ThemeProvider, useTheme } from './src/theme/theme';
import { AppProvider, useApp } from './src/context/AppContext';
import { configureForegroundNotifications } from './src/services/notifications';
import LoginScreen from './src/screens/LoginScreen';
import TasksScreen from './src/screens/TasksScreen';
import ProjectsScreen from './src/screens/ProjectsScreen';
import StatsScreen from './src/screens/StatsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ReminderModal from './src/components/ReminderModal';
import SyncIssuesModal from './src/components/SyncIssuesModal';
import WelcomeGuideModal from './src/components/WelcomeGuideModal';
import ErrorBoundary from './src/components/ErrorBoundary';

configureForegroundNotifications();

const Tab = createBottomTabNavigator();

function MainTabs() {
  const { colors, isDark } = useTheme();
  const { activeReminderCount, error, clearError } = useApp();

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.accent,
      background: colors.bgPrimary,
      card: colors.tabBarBg,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.danger,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <View style={styles.root}>
        {error ? (
          <Pressable
            style={[styles.errorBanner, { backgroundColor: colors.danger }]}
            onPress={clearError}
          >
            <Text style={styles.errorBannerText} numberOfLines={2}>
              {error}（点击关闭）
            </Text>
          </Pressable>
        ) : null}

        <Tab.Navigator
          screenOptions={({ route }) => ({
            headerShown: false,
            tabBarActiveTintColor: colors.accent,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle: {
              backgroundColor: colors.tabBarBg,
              borderTopColor: colors.border,
            },
            tabBarIcon: ({ focused, color, size }) => {
              let iconName: keyof typeof Ionicons.glyphMap = 'checkbox-outline';
              if (route.name === 'Tasks') iconName = focused ? 'checkbox' : 'checkbox-outline';
              else if (route.name === 'Organize') iconName = focused ? 'folder' : 'folder-outline';
              else if (route.name === 'Stats') iconName = focused ? 'bar-chart' : 'bar-chart-outline';
              else if (route.name === 'Settings') iconName = focused ? 'settings' : 'settings-outline';
              return <Ionicons name={iconName} size={size} color={color} />;
            },
          })}
        >
          <Tab.Screen
            name="Tasks"
            component={TasksScreen}
            options={{
              tabBarLabel: '任务',
              tabBarBadge: activeReminderCount > 0 ? activeReminderCount : undefined,
            }}
          />
          <Tab.Screen name="Organize" options={{ tabBarLabel: '整理' }}>
            {({ navigation }) => (
              <ProjectsScreen onNavigateToTasks={() => navigation.navigate('Tasks')} />
            )}
          </Tab.Screen>
          <Tab.Screen name="Stats" component={StatsScreen} options={{ tabBarLabel: '统计' }} />
          <Tab.Screen name="Settings" component={SettingsScreen} options={{ tabBarLabel: '设置' }} />
        </Tab.Navigator>

        <ReminderModal />
        <SyncIssuesModal />
        <WelcomeGuideModal />
      </View>
    </NavigationContainer>
  );
}

function RootRouter() {
  const { ready, authenticated } = useApp();
  const { colors, isDark } = useTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {!ready ? (
        <View style={[styles.splash, { backgroundColor: colors.bgPrimary }]}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={[styles.splashText, { color: colors.textSecondary }]}>正在连接 ChopChop…</Text>
        </View>
      ) : authenticated ? (
        <MainTabs />
      ) : (
        <LoginScreen />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppProvider>
            <RootRouter />
          </AppProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  splashText: {
    fontSize: 14,
  },
  errorBanner: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  errorBannerText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
