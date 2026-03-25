import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';

export default function MoreScreen() {
  const navigation = useNavigation();

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>More</Text>
      </View>

      {/* Master Data */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Master Data</Text>
        
        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('Farmers' as never)}
        >
          <Text style={styles.optionIcon}>👨‍🌾</Text>
          <Text style={styles.optionText}>Farmers / Suppliers</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('Products' as never)}
        >
          <Text style={styles.optionIcon}>🍄</Text>
          <Text style={styles.optionText}>Products / Mushrooms</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Inventory */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Inventory</Text>
        
        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('FarmerSupplies' as never)}
        >
          <Text style={styles.optionIcon}>📥</Text>
          <Text style={styles.optionText}>Farmer Supplies</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Returns Management */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Returns Management</Text>
        
        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('ReturnStore' as never)}
        >
          <Text style={styles.optionIcon}>📦</Text>
          <Text style={styles.optionText}>Return Store</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('FarmerReturnAdjustment' as never)}
        >
          <Text style={styles.optionIcon}>🧑‍🌾</Text>
          <Text style={styles.optionText}>Farmer Return Settlement</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Reports */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Reports</Text>
        
        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('Outstanding' as never)}
        >
          <Text style={styles.optionIcon}>⚠️</Text>
          <Text style={styles.optionText}>Outstanding Balance</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('Reports' as never)}
        >
          <Text style={styles.optionIcon}>📊</Text>
          <Text style={styles.optionText}>Reports & Analytics</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
      </View>

      {/* Settings */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Settings</Text>
        
        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('Profile' as never)}
        >
          <Text style={styles.optionIcon}>👤</Text>
          <Text style={styles.optionText}>Profile & Account</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('PrinterSettings' as never)}
        >
          <Text style={styles.optionIcon}>🖨️</Text>
          <Text style={styles.optionText}>Printer Settings</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.optionButton}
          onPress={() => navigation.navigate('About' as never)}
        >
          <Text style={styles.optionIcon}>ℹ️</Text>
          <Text style={styles.optionText}>About</Text>
          <Text style={styles.arrow}>›</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Version 1.0.0 (Phase 6)</Text>
        <Text style={styles.footerText}>© 2025 Mushroom Delivery App</Text>
      </View>
    </ScrollView>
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
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 12,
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
  arrow: {
    fontSize: 24,
    color: '#bdc3c7',
  },
  comingSoonTag: {
    fontSize: 12,
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  footer: {
    alignItems: 'center',
    padding: 40,
  },
  footerText: {
    fontSize: 12,
    color: '#95a5a6',
    marginBottom: 5,
  },
});