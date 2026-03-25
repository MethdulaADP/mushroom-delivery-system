import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect } from '@react-navigation/native';
import { FarmerService } from '../services/FarmerService';
import { Farmer } from '../types';
import { useAuth } from '../context/AuthContext';
import { refreshBus } from '../services/RefreshBus';

export default function FarmersScreen() {
  const { user } = useAuth();
  const userId = user?.uid;

  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingFarmer, setEditingFarmer] = useState<Farmer | null>(null);
  
  // Form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useFocusEffect(
    React.useCallback(() => {
      if (!userId) return;
      loadFarmers();
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'farmers', 'dashboard'].includes(evt.topic)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadFarmers();
      }, 200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const loadFarmers = async () => {
    try {
      setLoading(true);
      if (!userId) return;
      const data = await FarmerService.getAll(userId);
      setFarmers(data);
    } catch (error: any) {
      Alert.alert('Error', error.message);
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = () => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setEditingFarmer(null);
    setName('');
    setPhone('');
    setNotes('');
    setModalVisible(true);
  };

  const openEditModal = (farmer: Farmer) => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setEditingFarmer(farmer);
    setName(farmer.name);
    setPhone(farmer.phone);
    setNotes(farmer.notes || '');
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    if (!name.trim() || !phone.trim()) {
      Alert.alert('Error', 'Please enter farmer name and phone number');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    try {
      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
      if (editingFarmer) {
        await FarmerService.update(userId, editingFarmer.id!, {
          name: name.trim(),
          phone: phone.trim(),
          notes: notes.trim() || undefined,
        });
        Alert.alert('Success', 'Farmer updated successfully');
      } else {
        await FarmerService.add(userId, {
          name: name.trim(),
          phone: phone.trim(),
          notes: notes.trim() || undefined,
        });
        Alert.alert('Success', 'Farmer added successfully');
      }
      setModalVisible(false);
      loadFarmers();
      submittingRef.current = false;
      setIsSubmitting(false);
    } catch (error: any) {
      Alert.alert('Error', error.message);
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = (farmer: Farmer) => {
    Alert.alert(
      'Delete Farmer',
      `Are you sure you want to delete "${farmer.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (!userId) {
                Alert.alert('Error', 'Not signed in');
                return;
              }
              await FarmerService.delete(userId, farmer.id!);
              Alert.alert('Success', 'Farmer deleted successfully');
              loadFarmers();
            } catch (error: any) {
              Alert.alert('Error', error.message);
            }
          },
        },
      ]
    );
  };

  const renderFarmerItem = ({ item }: { item: Farmer }) => (
    <TouchableOpacity
      style={styles.farmerCard}
      onLongPress={() => handleDelete(item)}
    >
      <View style={styles.farmerHeader}>
        <Text style={styles.farmerName}>👨‍🌾 {item.name}</Text>
        <TouchableOpacity
          style={styles.editButton}
          onPress={() => openEditModal(item)}
        >
          <Text style={styles.editButtonText}>Edit</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.farmerPhone}>📞 {item.phone}</Text>
      {item.notes && <Text style={styles.farmerNotes}>📝 {item.notes}</Text>}
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>👨‍🌾 Farmers</Text>
        <Text style={styles.headerSubtitle}>
          {farmers.length} {farmers.length === 1 ? 'Supplier' : 'Suppliers'}
        </Text>
      </View>

      {/* Farmer List */}
      <FlatList
        data={farmers}
        keyExtractor={item => item.id || ''}
        renderItem={renderFarmerItem}
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No farmers yet</Text>
            <Text style={styles.emptySubtext}>
              Tap the + button to add your first supplier
            </Text>
          </View>
        }
      />

      {/* Add Button */}
      <TouchableOpacity style={styles.addButton} onPress={openAddModal}>
        <Text style={styles.addButtonText}>+</Text>
      </TouchableOpacity>

      {/* Add/Edit Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <KeyboardAwareScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24 }}
              enableOnAndroid={true}
              extraScrollHeight={20}
            >
              <Text style={styles.modalTitle}>
                {editingFarmer ? 'Edit Farmer' : 'Add New Farmer'}
              </Text>

              <Text style={styles.label}>Farmer Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter farmer name"
                value={name}
                onChangeText={setName}
              />

              <Text style={styles.label}>Phone Number *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter phone number"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
              />

              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Enter notes"
                value={notes}
                onChangeText={setNotes}
                multiline
                numberOfLines={3}
              />

              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelButton]}
                  onPress={() => setModalVisible(false)}
                  disabled={isSubmitting}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalButton, styles.saveButton]}
                  onPress={handleSave}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>Save</Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
  headerSubtitle: {
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
    marginTop: 5,
  },
  listContainer: {
    padding: 15,
  },
  farmerCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 12,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  farmerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  farmerName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    flex: 1,
  },
  editButton: {
    backgroundColor: '#3498db',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  editButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  farmerPhone: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  farmerNotes: {
    fontSize: 14,
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  emptyContainer: {
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    fontSize: 18,
    color: '#95a5a6',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#bdc3c7',
  },
  addButton: {
    position: 'absolute',
    bottom: 80,
    right: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#27ae60',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  addButtonText: {
    fontSize: 32,
    color: '#fff',
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '70%',
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: '#000',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  modalButton: {
    flex: 1,
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#ecf0f1',
  },
  cancelButtonText: {
    color: '#7f8c8d',
    fontSize: 16,
    fontWeight: '600',
  },
  saveButton: {
    backgroundColor: '#27ae60',
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
