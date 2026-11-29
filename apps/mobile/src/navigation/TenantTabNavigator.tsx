import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useTheme } from '../theme/ThemeProvider';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';

// Import Screens
import { TenantHomeScreen } from '../features/tenant-home/TenantHomeScreen';
import { TenantPaymentsScreen } from '../features/tenant-home/TenantPaymentsScreen';
import { TenantDocumentsScreen } from '../features/tenant-home/TenantDocumentsScreen';
import { TenantComplaintsScreen } from '../features/tenant-home/TenantComplaintsScreen';
import { TenantProfileScreen } from '../features/tenant-home/TenantProfileScreen';
import { TenantAgreementGate } from '../features/tenant-home/TenantAgreementGate';
import { TenantAgreementForm } from '../features/tenants/TenantAgreementForm';

const Tab = createBottomTabNavigator();
const HomeStack = createNativeStackNavigator();
const DocumentsStack = createNativeStackNavigator();

// Home tab wrapped in a small stack for the agreement onboarding gate.
// On first login the gate fires, checks for a pending agreement, and either
// routes the tenant straight to the form or lets them through to Home.
const HomeStackNavigator = () => (
  <HomeStack.Navigator screenOptions={{ headerShown: false }}>
    {/* 'AgreementGate' fires first and replaces to TenantDashboard or TenantAgreementFormScreen */}
    <HomeStack.Screen name="AgreementGate" component={TenantAgreementGate} />
    {/* Renamed from 'Home' → 'TenantDashboard' to avoid duplicate name with parent Tab.Screen 'Home' */}
    <HomeStack.Screen name="TenantDashboard" component={TenantHomeScreen} />
    <HomeStack.Screen name="TenantAgreementFormScreen" component={TenantAgreementForm} />
  </HomeStack.Navigator>
);

const DocumentsStackNavigator = () => (
  <DocumentsStack.Navigator screenOptions={{ headerShown: false }}>
    <DocumentsStack.Screen name="DocumentsList" component={TenantDocumentsScreen} />
    <DocumentsStack.Screen name="TenantAgreementFormScreen" component={TenantAgreementForm} />
  </DocumentsStack.Navigator>
);


export const TenantTabNavigator: React.FC = () => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const tabMaxWidth = 720;
  const horizontalMargin = isTablet ? Math.max((width - tabMaxWidth) / 2, 24) : 0;

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: ({ color, size }) => {
          let iconName = 'home';
          if (route.name === 'Home') iconName = 'home';
          else if (route.name === 'Payments') iconName = 'card';
          else if (route.name === 'Documents') iconName = 'document-text';
          else if (route.name === 'Complaints') iconName = 'construct';
          else if (route.name === 'Profile') iconName = 'person';

          return <Ionicons name={iconName as any} size={size} color={color} />;
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          position: 'absolute',
          left: horizontalMargin,
          right: horizontalMargin,
          bottom: isTablet ? 16 : 0,
          backgroundColor: Platform.OS === 'ios' ? 'transparent' : colors.surface,
          borderRadius: isTablet ? 24 : 0,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          borderTopWidth: 0,
          ...Platform.select({
            web: {
              boxShadow: '0 -5px 15px rgba(0, 0, 0, 0.15)',
            },
            default: {
              elevation: 15,
              shadowColor: '#000',
              shadowOpacity: 0.15,
              shadowRadius: 15,
              shadowOffset: { width: 0, height: -5 },
            },
          }),
          height: 64 + Math.max(insets.bottom, 10),
          paddingBottom: Math.max(insets.bottom, 10),
          paddingTop: 8,
        },
        tabBarBackground: () =>
          Platform.OS === 'ios' ? (
            <View style={{ flex: 1, borderRadius: isTablet ? 24 : 0, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', backgroundColor: colors.surface + 'CC' }}>
              <BlurView tint="default" intensity={80} style={StyleSheet.absoluteFill} />
            </View>
          ) : undefined,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '500',
        },
      })}
    >
      {/* Home tab uses the agreement gate stack as its component */}
      <Tab.Screen name="Home" component={HomeStackNavigator} />
      <Tab.Screen name="Payments" component={TenantPaymentsScreen} />
      <Tab.Screen name="Documents" component={DocumentsStackNavigator} />
      <Tab.Screen name="Complaints" component={TenantComplaintsScreen} />
      <Tab.Screen name="Profile" component={TenantProfileScreen} />

    </Tab.Navigator>
  );
};
