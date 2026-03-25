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
import { ProductService } from '../services/ProductService';
import { Product } from '../types';
import { useAuth } from '../context/AuthContext';
import { refreshBus } from '../services/RefreshBus';

export default function ProductsScreen() {
  const { user } = useAuth();
  const userId = user?.uid;

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  
  // Form state
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<'kg' | 'box' | 'packet'>('kg');
  const [defaultPrice, setDefaultPrice] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useFocusEffect(
    React.useCallback(() => {
      if (!userId) return;
      loadProducts();
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'products', 'dashboard'].includes(evt.topic)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadProducts();
      }, 200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const loadProducts = async () => {
    try {
      setLoading(true);
      if (!userId) return;
      const data = await ProductService.getAll(userId);
      setProducts(data);
    } catch (error: any) {
      Alert.alert('Error', error.message);
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = () => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setEditingProduct(null);
    setName('');
    setUnit('kg');
    setDefaultPrice('');
    setModalVisible(true);
  };

  const openEditModal = (product: Product) => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setEditingProduct(product);
    setName(product.name);
    setUnit(product.unit);
    setDefaultPrice(product.defaultPrice.toString());
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    if (!name.trim()) {
      Alert.alert('Error', 'Please enter product name');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    const price = parseFloat(defaultPrice);
    if (isNaN(price) || price <= 0) {
      Alert.alert('Error', 'Please enter a valid price');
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
      if (editingProduct) {
        await ProductService.update(userId, editingProduct.id!, {
          name: name.trim(),
          unit,
          defaultPrice: price,
        });
        Alert.alert('Success', 'Product updated successfully');
      } else {
        await ProductService.add(userId, {
          name: name.trim(),
          unit,
          defaultPrice: price,
        });
        Alert.alert('Success', 'Product added successfully');
      }
      setModalVisible(false);
      loadProducts();
      submittingRef.current = false;
      setIsSubmitting(false);
    } catch (error: any) {
      Alert.alert('Error', error.message);
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = (product: Product) => {
    Alert.alert(
      'Delete Product',
      `Are you sure you want to delete "${product.name}"?`,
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
              await ProductService.delete(userId, product.id!);
              Alert.alert('Success', 'Product deleted successfully');
              loadProducts();
            } catch (error: any) {
              Alert.alert('Error', error.message);
            }
          },
        },
      ]
    );
  };

  const renderProductItem = ({ item }: { item: Product }) => (
    <TouchableOpacity
      style={styles.productCard}
      onLongPress={() => handleDelete(item)}
    >
      <View style={styles.productHeader}>
        <Text style={styles.productName}>🍄 {item.name}</Text>
        <TouchableOpacity
          style={styles.editButton}
          onPress={() => openEditModal(item)}
        >
          <Text style={styles.editButtonText}>Edit</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.productDetails}>
        <Text style={styles.productUnit}>Unit: {item.unit}</Text>
        <Text style={styles.productPrice}>Rs {item.defaultPrice}</Text>
      </View>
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
        <Text style={styles.headerTitle}>🍄 Products</Text>
        <Text style={styles.headerSubtitle}>
          {products.length} {products.length === 1 ? 'Product' : 'Products'}
        </Text>
      </View>

      {/* Product List */}
      <FlatList
        data={products}
        keyExtractor={item => item.id || ''}
        renderItem={renderProductItem}
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No products yet</Text>
            <Text style={styles.emptySubtext}>
              Tap the + button to add your first mushroom product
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
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </Text>

              <Text style={styles.label}>Product Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g., Button Mushroom, Oyster Mushroom"
                value={name}
                onChangeText={setName}
              />

              <Text style={styles.label}>Unit *</Text>
              <View style={styles.unitSelector}>
                {(['kg', 'box', 'packet'] as const).map(u => (
                  <TouchableOpacity
                    key={u}
                    style={[
                      styles.unitButton,
                      unit === u && styles.unitButtonActive,
                    ]}
                    onPress={() => setUnit(u)}
                  >
                    <Text
                      style={[
                        styles.unitButtonText,
                        unit === u && styles.unitButtonTextActive,
                      ]}
                    >
                      {u}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Default Price (Rs) *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter price"
                value={defaultPrice}
                onChangeText={setDefaultPrice}
                keyboardType="numeric"
              />

              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelButton, isSubmitting && { opacity: 0.6 }]}
                  onPress={() => setModalVisible(false)}
                  disabled={isSubmitting}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalButton, styles.saveButton, isSubmitting && { opacity: 0.6 }]}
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
  productCard: {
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
  productHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  productName: {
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
  productDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  productUnit: {
    fontSize: 14,
    color: '#7f8c8d',
  },
  productPrice: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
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
    textAlign: 'center',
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
  unitSelector: {
    flexDirection: 'row',
    gap: 10,
  },
  unitButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    alignItems: 'center',
  },
  unitButtonActive: {
    backgroundColor: '#27ae60',
    borderColor: '#27ae60',
  },
  unitButtonText: {
    fontSize: 16,
    color: '#7f8c8d',
  },
  unitButtonTextActive: {
    color: '#fff',
    fontWeight: 'bold',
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
