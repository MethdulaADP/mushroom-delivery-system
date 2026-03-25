  import React, { useEffect, useState } from 'react';
  import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Alert,
    TextInput,
  } from 'react-native';
  import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
  import { useNavigation } from '@react-navigation/native';
  import { AuthService } from '../services/AuthService';
  import { auth } from '../config/firebase';
  import { UserSettingsService } from '../services/UserSettingsService';

export default function ProfileScreen() {
    const navigation = useNavigation();
    const [user, setUser] = useState<any>(null);
    const [userData, setUserData] = useState<any>(null);

    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [businessName, setBusinessName] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
      loadUserData();
    }, []);

    const loadUserData = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;

      setUser(currentUser);
      const data = await AuthService.ensureUserData(currentUser);
      setUserData(data);

      setName(data?.name || '');
      setPhone(data?.phone || '');
      setBusinessName(data?.businessName || '');
    };

    const handleSaveProfile = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        Alert.alert('Error', 'Not signed in');
        return;
      }

      try {
        setSaving(true);
        await UserSettingsService.updateUser(currentUser.uid, {
          name: name.trim(),
          phone: phone.trim(),
          businessName: businessName.trim(),
        });
        await loadUserData();
        Alert.alert('Success', 'Profile updated');
      } catch (error: any) {
        Alert.alert('Error', error?.message || 'Failed to update profile');
      } finally {
        setSaving(false);
      }
    };

    const handleLogout = () => {
      Alert.alert('Logout', 'Are you sure you want to logout?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              await AuthService.signOut();
              Alert.alert('Success', 'Logged out successfully');
            } catch (error: any) {
              Alert.alert('Error', error.message);
            }
          },
        },
      ]);
    };

    const getDaysRemaining = () => {
      if (!userData?.subscriptionExpiry) return 0;
      const now = new Date();
      const expiry = userData.subscriptionExpiry;
      const diff = expiry.getTime() - now.getTime();
      return Math.ceil(diff / (1000 * 60 * 60 * 24));
    };

    const subscriptionStatusText = () => {
      if (!userData) return 'Unknown';
      if (userData?.role === 'admin') return 'Admin ✓';
      if (!userData?.subscriptionExpiry) return 'Locked';
      return AuthService.isSubscriptionActive(userData) ? 'Active ✓' : 'Expired';
    };

    return (
      <KeyboardAwareScrollView
        style={styles.container}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 24 }}
        enableOnAndroid={true}
        extraScrollHeight={20}
      >
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Profile & Settings</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{userData?.name?.charAt(0).toUpperCase() || 'A'}</Text>
          </View>
          <Text style={styles.userName}>{userData?.name || 'User'}</Text>
          <Text style={styles.userEmail}>{userData?.email || user?.email}</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{userData?.role?.toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Subscription</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Status:</Text>
              <Text
                style={[
                  styles.infoValue,
                  subscriptionStatusText().includes('Active') || subscriptionStatusText().includes('Admin')
                    ? styles.activeStatus
                    : styles.inactiveStatus,
                ]}
              >
                {subscriptionStatusText()}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Expires:</Text>
              <Text style={styles.infoValue}>
                {userData?.subscriptionExpiry ? userData.subscriptionExpiry.toLocaleDateString() : '-'}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Days Remaining:</Text>
              <Text style={styles.infoValue}>
                {userData?.subscriptionExpiry ? `${getDaysRemaining()} days` : '-'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Profile</Text>
          <View style={styles.infoCard}>
            <Text style={styles.inputLabel}>Owner Name</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Enter your name"
            />

            <Text style={styles.inputLabel}>Phone</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              placeholder="Enter phone number"
              keyboardType="phone-pad"
            />

            <Text style={styles.inputLabel}>Brand / Business Name</Text>
            <TextInput
              style={styles.input}
              value={businessName}
              onChangeText={setBusinessName}
              placeholder="Enter brand/business name"
            />

            <TouchableOpacity
              style={[styles.saveButton, saving ? styles.saveButtonDisabled : null]}
              onPress={handleSaveProfile}
              disabled={saving}
            >
              <Text style={styles.saveButtonText}>{saving ? 'Saving...' : 'Save Profile'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Settings</Text>

          <TouchableOpacity
            style={styles.optionButton}
            onPress={() => navigation.navigate('PrinterSettings' as never)}
          >
            <Text style={styles.optionIcon}>🖨️</Text>
            <Text style={styles.optionText}>Printer Settings</Text>
            <Text style={styles.comingSoonTag}>Open</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.optionButton} onPress={() => navigation.navigate('Reports' as never)}>
            <Text style={styles.optionIcon}>📊</Text>
            <Text style={styles.optionText}>Reports</Text>
            <Text style={styles.comingSoonTag}>Open</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.optionButton} onPress={() => navigation.navigate('About' as never)}>
            <Text style={styles.optionIcon}>ℹ️</Text>
            <Text style={styles.optionText}>About</Text>
            <Text style={styles.comingSoonTag}>Open</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Version 1.0.0 (Phase 2)</Text>
          <Text style={styles.footerText}>© 2025 Mushroom Delivery App</Text>
        </View>
      </KeyboardAwareScrollView>
    );
  }

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: '#f5f5f5',
    },
    header: {
      backgroundColor: '#27ae60',
      padding: 20,
      paddingTop: 50,
    },
    headerTitle: {
      fontSize: 24,
      fontWeight: 'bold',
      color: '#fff',
    },
    card: {
      backgroundColor: '#fff',
      margin: 20,
      padding: 30,
      borderRadius: 12,
      alignItems: 'center',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 4,
      elevation: 3,
    },
    avatar: {
      width: 80,
      height: 80,
      borderRadius: 40,
      backgroundColor: '#27ae60',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 15,
    },
  avatarText: {
    fontSize: 36,
    fontWeight: 'bold',
    color: '#fff',
  },
  userName: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 5,
  },
  userEmail: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 15,
  },
  badge: {
    backgroundColor: '#3498db',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  section: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 12,
  },
  infoCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 12,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  infoLabel: {
    fontSize: 14,
    color: '#7f8c8d',
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
  },
  activeStatus: {
    color: '#27ae60',
  },
  inactiveStatus: {
    color: '#e74c3c',
  },
  inputLabel: {
    fontSize: 12,
    color: '#7f8c8d',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    marginBottom: 12,
    fontSize: 16,
    color: '#000',
  },
  saveButton: {
    backgroundColor: '#27ae60',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  optionButton: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 12,
    marginBottom: 10,
    alignItems: 'center',
  },
  optionIcon: {
    fontSize: 24,
    marginRight: 15,
  },
  optionText: {
    flex: 1,
    fontSize: 16,
    color: '#2c3e50',
  },
  comingSoonTag: {
    fontSize: 12,
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  logoutButton: {
    backgroundColor: '#e74c3c',
    margin: 20,
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  logoutText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  footer: {
    alignItems: 'center',
    padding: 20,
  },
  footerText: {
    fontSize: 12,
    color: '#95a5a6',
    marginBottom: 5,
  },
});
