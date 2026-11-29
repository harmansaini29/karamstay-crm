import React, { useState, useEffect, useRef } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useAuth } from '../features/auth/AuthContext';
import { useTheme } from '../theme/ThemeProvider';

// Import navigators and screens
import { LoginScreen } from '../features/auth/LoginScreen';
import { OtpScreen } from '../features/auth/OtpScreen';
import { ConsentGateScreen } from '../features/auth/ConsentGateScreen';
import { PrivacyPolicyScreen, TermsOfServiceScreen } from '../features/auth/StaticWebDocs';
import { PrivacyDataScreen } from '../features/settings/PrivacyDataScreen';
import { StaffTabNavigator } from './StaffTabNavigator';
import { ManagerTabNavigator } from './ManagerTabNavigator';
import { TenantTabNavigator } from './TenantTabNavigator';
import { CloudFlythroughTransition } from '../components/CloudFlythroughTransition';

const Stack = createNativeStackNavigator();

export const RootNavigator: React.FC = () => {
  const { isAuthenticated, isLoading, role, hasAcceptedConsent, user } = useAuth();
  const { colors } = useTheme();

  const [showCloudTransition, setShowCloudTransition] = useState(false);
  const prevAuthRef = useRef(isAuthenticated);

  useEffect(() => {
    // Detect successful login transition (false -> true)
    if (!prevAuthRef.current && isAuthenticated) {
      setShowCloudTransition(true);
    }
    prevAuthRef.current = isAuthenticated;
  }, [isAuthenticated]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!isAuthenticated ? (
            // Auth stack
            <>
              <Stack.Screen name="Login" component={LoginScreen} />
              <Stack.Screen name="Otp" component={OtpScreen} />
              <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
              <Stack.Screen name="TermsOfService" component={TermsOfServiceScreen} />
            </>
          ) : (
            // App stack based on resolved user role & DPDP consent gate status
            <>
              {role === 'tenant' && !hasAcceptedConsent ? (
                <>
                  <Stack.Screen name="ConsentGate" component={ConsentGateScreen} />
                  <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
                  <Stack.Screen name="TermsOfService" component={TermsOfServiceScreen} />
                </>
              ) : (
                <>
                  {role === 'tenant' ? (
                    <Stack.Screen name="TenantApp" component={TenantTabNavigator} />
                  ) : role === 'manager' ? (
                    <Stack.Screen name="ManagerApp" component={ManagerTabNavigator} />
                  ) : role === 'staff' ? (
                    // Staff portal: scoped access via StaffTabNavigator;
                    // MoreHome.isOwner guard hides admin-only menu items
                    <Stack.Screen name="StaffApp" component={StaffTabNavigator} />
                  ) : (
                    <Stack.Screen name="StaffApp" component={StaffTabNavigator} />
                  )}
                  {/* Shared screens accessible inside the app */}
                  <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
                  <Stack.Screen name="TermsOfService" component={TermsOfServiceScreen} />
                  <Stack.Screen name="PrivacyData" component={PrivacyDataScreen} />
                </>
              )}
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>

      {/* ── 3D Cloud Flythrough Transition Overlay upon Successful Login ──── */}
      <CloudFlythroughTransition
        visible={showCloudTransition}
        onComplete={() => setShowCloudTransition(false)}
        welcomeName={user?.name ? `Welcome, ${user.name}` : 'Welcome to KaramStay'}
        roleTitle={role ? `${role.toUpperCase()} PORTAL • SECURED SESSION` : 'SECURED SESSION • ENTERING PORTAL'}
      />
    </View>
  );
};
