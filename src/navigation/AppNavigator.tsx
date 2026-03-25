import React from 'react';
import { Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DashboardScreen,
  ShopsScreen,
  DeliveriesScreen,
  PaymentsScreen,
  MoreScreen,
  ProfileScreen,
  FarmersScreen,
  ProductsScreen,
  FarmerSuppliesScreen,
  OutstandingScreen,
  ReportsScreen,
  RecentDaysReportScreen,
  DailyReportDetailScreen,
  PrinterSettingsScreen,
  AboutScreen,
  ReturnStoreScreen,
  FarmerReturnAdjustmentScreen,
} from '../screens';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

// More Stack Navigator
function MoreStackNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="MoreMain" component={MoreScreen} />
      <Stack.Screen name="Profile" component={ProfileScreen} />
      <Stack.Screen name="Farmers" component={FarmersScreen} />
      <Stack.Screen name="Products" component={ProductsScreen} />
      <Stack.Screen name="FarmerSupplies" component={FarmerSuppliesScreen} />
      <Stack.Screen name="Outstanding" component={OutstandingScreen} />
      <Stack.Screen name="Reports" component={ReportsScreen} />
      <Stack.Screen name="RecentDaysReport" component={RecentDaysReportScreen} />
      <Stack.Screen name="DailyReportDetail" component={DailyReportDetailScreen} />
      <Stack.Screen name="ReturnStore" component={ReturnStoreScreen} />
      <Stack.Screen name="FarmerReturnAdjustment" component={FarmerReturnAdjustmentScreen} />
      <Stack.Screen name="PrinterSettings" component={PrinterSettingsScreen} />
      <Stack.Screen name="About" component={AboutScreen} />
    </Stack.Navigator>
  );
}

export default function AppNavigator() {
  const insets = useSafeAreaInsets();

  // Base sizes keep the existing visual design, while the safe-area inset
  // ensures the tab bar is moved above the Android system navigation/gesture area.
  const TAB_BAR_BASE_HEIGHT = 60;
  const TAB_BAR_BASE_PADDING_TOP = 8;
  const TAB_BAR_BASE_PADDING_BOTTOM = 8;

  return (
    <NavigationContainer>
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#27ae60',
          tabBarInactiveTintColor: '#95a5a6',
          tabBarStyle: {
            height: TAB_BAR_BASE_HEIGHT + insets.bottom,
            paddingTop: TAB_BAR_BASE_PADDING_TOP,
            paddingBottom: TAB_BAR_BASE_PADDING_BOTTOM + insets.bottom,
          },
          tabBarLabelStyle: {
            fontSize: 12,
            fontWeight: '600',
          },
        }}
      >
        <Tab.Screen
          name="Home"
          component={DashboardScreen}
          options={{
            tabBarLabel: 'Home',
            tabBarIcon: ({ color, focused }) => (
              <Text style={{ fontSize: 24, color }}>{focused ? '🏠' : '🏠'}</Text>
            ),
          }}
        />
        <Tab.Screen
          name="Shops"
          component={ShopsScreen}
          options={{
            tabBarLabel: 'Shops',
            tabBarIcon: ({ color, focused }) => (
              <Text style={{ fontSize: 24, color }}>{focused ? '🏪' : '🏪'}</Text>
            ),
          }}
        />
        <Tab.Screen
          name="Deliveries"
          component={DeliveriesScreen}
          options={{
            tabBarLabel: 'Deliveries',
            tabBarIcon: ({ color, focused }) => (
              <Text style={{ fontSize: 24, color }}>{focused ? '📦' : '📦'}</Text>
            ),
          }}
        />
        <Tab.Screen
          name="Payments"
          component={PaymentsScreen}
          options={{
            tabBarLabel: 'Payments',
            tabBarIcon: ({ color, focused }) => (
              <Text style={{ fontSize: 24, color }}>{focused ? '💰' : '💰'}</Text>
            ),
          }}
        />
        <Tab.Screen
          name="More"
          component={MoreStackNavigator}
          options={{
            tabBarLabel: 'More',
            tabBarIcon: ({ color, focused }) => (
              <Text style={{ fontSize: 24, color }}>{focused ? '⚙️' : '⚙️'}</Text>
            ),
          }}
          listeners={({ navigation }) => ({
            tabPress: (e) => {
              // Always bring users back to the More menu so they can access all options
              // (Reports, Outstanding, etc.) and don't get stuck on the last visited screen.
              e.preventDefault();
              (navigation as any).navigate('More', { screen: 'MoreMain' });
            },
          })}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
