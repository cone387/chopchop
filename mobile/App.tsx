import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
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
import TrashModal from './src/components/TrashModal';
import WelcomeGuideModal from './src/components/WelcomeGuideModal';
import TaskViewDrawer from './src/components/TaskViewDrawer';
import ErrorBoundary from './src/components/ErrorBoundary';

configureForegroundNotifications();

const Tab = createBottomTabNavigator();

function AnimatedTabIcon({
  name,
  focused,
  color,
  size,
}: {
  name: keyof typeof Ionicons.glyphMap;
  focused: boolean;
  color: string;
  size: number;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const didMount = useRef(false);

  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    if (!focused) {
      scale.setValue(1);
      return;
    }
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.86, duration: 70, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 200, useNativeDriver: true }),
    ]).start();
  }, [focused, scale]);

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Ionicons name={name} size={size} color={color} />
    </Animated.View>
  );
}

function MainTabs() {
  const { colors, isDark } = useTheme();
  const {
    activeReminderCount,
    error,
    clearError,
    drawerOpen,
    setDrawerOpen,
    drawerDragRef,
    trashOpen,
    setTrashOpen,
    selection,
    setSelection,
    tasks,
    totalDone,
    views,
    projects,
    groups,
    user,
    wsConnected,
    isOffline,
    pendingSyncCount,
    uiPrefs,
  } = useApp();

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
          screenListeners={{
            tabPress: () => {
              void Haptics.selectionAsync();
            },
          }}
          screenOptions={({ route }) => ({
            headerShown: false,
            tabBarActiveTintColor: colors.accent,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle:
              Platform.OS === 'ios'
                ? {
                    position: 'absolute',
                    backgroundColor: 'transparent',
                    borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                    elevation: 0,
                  }
                : {
                    backgroundColor: colors.tabBarBg,
                    borderTopColor: colors.border,
                  },
            tabBarBackground:
              Platform.OS === 'ios'
                ? () => (
                    <BlurView
                      intensity={isDark ? 68 : 78}
                      tint={isDark ? 'dark' : 'light'}
                      style={StyleSheet.absoluteFill}
                    />
                  )
                : undefined,
            tabBarIcon: ({ focused, color, size }) => {
              let iconName: keyof typeof Ionicons.glyphMap = 'checkbox-outline';
              if (route.name === 'Tasks') iconName = focused ? 'checkbox' : 'checkbox-outline';
              else if (route.name === 'Organize') iconName = focused ? 'folder' : 'folder-outline';
              else if (route.name === 'Stats') iconName = focused ? 'bar-chart' : 'bar-chart-outline';
              else if (route.name === 'Settings') iconName = focused ? 'settings' : 'settings-outline';
              return <AnimatedTabIcon name={iconName} focused={focused} color={color} size={size} />;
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

        <TaskViewDrawer
          ref={drawerDragRef}
          visible={drawerOpen}
          selection={selection}
          tasks={tasks}
          totalDone={totalDone}
          views={views}
          projects={projects}
          groups={groups}
          user={user}
          wsConnected={wsConnected}
          isOffline={isOffline}
          pendingSyncCount={pendingSyncCount}
          flattenDefaultGroup={uiPrefs.flattenDefaultGroup}
          onSelect={sel => setSelection(sel)}
          onOpen={() => setDrawerOpen(true)}
          onOpenTrash={() => setTrashOpen(true)}
          onClose={() => setDrawerOpen(false)}
        />
        <TrashModal visible={trashOpen} onClose={() => setTrashOpen(false)} />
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
      <StatusBar style={!ready ? 'light' : isDark ? 'light' : 'dark'} />
      {!ready ? (
        <LinearGradient
          colors={['#EA1C24', '#C20C0C']}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={styles.splash}
        >
          <View style={styles.splashBrand}>
            <View style={styles.splashEmblem}>
              <View style={styles.splashSlash} />
              <View style={styles.splashSlash} />
            </View>
            <Text style={styles.splashTitle}>ChopChop</Text>
            <Text style={styles.splashTagline}>一个接一个，麻溜搞定</Text>
          </View>
          <View style={styles.splashFoot}>
            <ActivityIndicator size="small" color="rgba(255,255,255,0.9)" />
            <Text style={styles.splashText}>正在连接…</Text>
          </View>
        </LinearGradient>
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
    paddingHorizontal: 32,
  },
  splashBrand: {
    alignItems: 'center',
    gap: 10,
  },
  splashEmblem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    height: 64,
    marginBottom: 8,
  },
  splashSlash: {
    width: 11,
    height: 56,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    transform: [{ skewX: '-22deg' }],
  },
  splashTitle: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: '#FFFFFF',
  },
  splashTagline: {
    fontSize: 14,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.82)',
    letterSpacing: 0.4,
  },
  splashFoot: {
    position: 'absolute',
    bottom: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  splashText: {
    fontSize: 13,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.86)',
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
