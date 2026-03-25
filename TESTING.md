# 🧪 Testing Guide - Mushroom Delivery System

## Quick Start Testing

### 1. Login
- **Email:** admin@mushroom.lk
- **Password:** admin@123

---

## Test Scenarios

### Scenario 1: Basic Master Data Setup (5 minutes)

**Step 1: Create Shops**
1. Navigate to **Shops** tab
2. Tap **+ Add Shop**
3. Add 3 shops:
   - Shop A: Name="Saman Grocery", Phone="0771234567", Address="Colombo"
   - Shop B: Name="Nimal Store", Phone="0777654321", Address="Kandy"
   - Shop C: Name="Kamal Mart", Phone="0779876543", Address="Galle"
4. Verify all shops appear in the list

**Step 2: Create Farmers**
1. Go to **More** → **Master Data** → **Farmers / Suppliers**
2. Tap **+ Add Farmer**
3. Add 2 farmers:
   - Farmer 1: Name="Perera Farm", Phone="0712345678", Location="Nuwara Eliya"
   - Farmer 2: Name="Silva Mushrooms", Phone="0718765432", Location="Matale"
4. Verify farmers in list

**Step 3: Create Products**
1. Go to **More** → **Master Data** → **Products / Mushrooms**
2. Tap **+ Add Product**
3. Add 3 products:
   - Product 1: Name="Oyster Mushroom", Unit="kg", Price="800"
   - Product 2: Name="Button Mushroom", Unit="kg", Price="1200"
   - Product 3: Name="Shiitake Mushroom", Unit="kg", Price="1500"
4. Verify products in list

**Expected Result:** ✅ 3 Shops, 2 Farmers, 3 Products created

---

### Scenario 2: Record Deliveries (10 minutes)

**Test 2A: Single Product Delivery**
1. Go to **Deliveries** tab
2. Tap **+ Add Delivery**
3. Select "Saman Grocery" from horizontal scroll
4. Select "Oyster Mushroom" from grid
5. Use **+** button to set quantity to **5 kg**
6. Keep default price Rs 800
7. **Expected total:** Rs 4,000
8. Tap **Save Delivery**
9. When prompted, tap **No** to skip printing
10. Verify delivery appears in list with status "PENDING"

**Test 2B: Multi-Product Delivery**
1. Tap **+ Add Delivery** again
2. Select "Nimal Store"
3. Select "Button Mushroom" → Set quantity **3 kg** at Rs 1,200
4. Select "Shiitake Mushroom" → Set quantity **2 kg** at Rs 1,500
5. **Expected total:** Rs 6,600 (3×1200 + 2×1500)
6. Add notes: "Morning delivery"
7. Tap **Save Delivery**
8. Skip printing
9. Verify delivery in list

**Test 2C: Custom Pricing**
1. Create delivery for "Kamal Mart"
2. Select "Oyster Mushroom" → 10 kg
3. **Change price** to Rs 750 (discount)
4. **Expected total:** Rs 7,500
5. Save and verify

**Expected Result:** ✅ 3 Deliveries created, all with status PENDING

---

### Scenario 3: Record Payments (10 minutes)

**Test 3A: Full Payment**
1. Go to **Payments** tab
2. Tap **+ Add Payment**
3. Select "Saman Grocery"
4. **Outstanding deliveries should show:** 1 delivery of Rs 4,000
5. Link to the delivery by selecting it
6. Amount auto-fills to Rs 4,000
7. Select payment method: **Cash**
8. Add notes: "Full payment received"
9. Tap **Save Payment**
10. Skip printing
11. **Expected:** Payment saved, delivery status updates to PAID

**Verification:**
- Go to **Deliveries** tab
- Find Saman Grocery delivery
- **Status should show:** PAID (green)
- **Outstanding:** Rs 0.00

**Test 3B: Partial Payment**
1. Go to **Payments** tab
2. Tap **+ Add Payment**
3. Select "Nimal Store"
4. **Outstanding should show:** Rs 6,600
5. Link to the delivery
6. Change amount to **Rs 3,000** (partial)
7. Select method: **Bank Transfer**
8. Tap **Save Payment**
9. **Expected:** Payment saved, delivery status updates to PARTIAL

**Verification:**
- Go to **Deliveries**
- Find Nimal Store delivery
- **Status:** PARTIAL (orange/yellow)
- **Outstanding:** Rs 3,600

**Test 3C: Payment Without Delivery Link**
1. Create payment for "Kamal Mart"
2. **Do NOT link to any delivery**
3. Enter amount: Rs 5,000
4. Method: **Card**
5. Save
6. **Expected:** Payment saved but delivery status unchanged

**Verification:**
- Kamal Mart delivery should still show PENDING
- Payment should appear in Payments list

**Expected Result:** ✅ 3 Payments recorded with correct status updates

---

### Scenario 4: Farmer Supplies (5 minutes)

**Test 4A: Record Supply**
1. Go to **More** → **Inventory** → **Farmer Supplies**
2. Tap **+ Record Supply**
3. Select "Perera Farm" (tap chip)
4. Select "Oyster Mushroom"
5. Quantity: **50**, Unit: **kg**
6. Price per unit: Rs **600**
7. **Expected total:** Rs 30,000
8. Tap **Save**
9. Verify supply in list

**Test 4B: Multiple Supplies**
1. Record another supply:
   - Farmer: Silva Mushrooms
   - Product: Button Mushroom
   - Quantity: 30 kg
   - Price: Rs 900/kg
   - **Total:** Rs 27,000
2. Verify both supplies visible

**Expected Result:** ✅ 2 Supplies recorded

---

### Scenario 5: Dashboard & Reports (5 minutes)

**Test 5A: Dashboard Stats**
1. Go to **Dashboard** (Home) tab
2. **Verify stats:**
   - Today's Deliveries: **3**
   - Today's Collection: **Rs 8,000** (4,000 + 3,000 + 5,000 = 12,000)
   - Outstanding: **Rs 6,100** (0 + 3,600 + 7,500 - 5,000 = 6,100)
   - Total Shops: **3**
3. **Pull down to refresh** → Stats should update
4. Scroll down to see Recent Deliveries
5. Scroll down to see Recent Payments

**Test 5B: Outstanding Balance**
1. Go to **More** → **Reports** → **Outstanding Balance**
2. **Should show 2 shops:**
   - Kamal Mart: Rs 2,500 outstanding (7,500 - 5,000)
   - Nimal Store: Rs 3,600 outstanding
3. Verify sorting (highest first)
4. Check progress bars

**Test 5C: Analytics Report**
1. Go to **More** → **Reports** → **Reports & Analytics**
2. **Verify sections:**
   - Delivery Statistics (Total: 3, Today: 3)
   - Collection Statistics (Today: Rs 12,000)
   - Outstanding Balance (Rs 6,100)
   - Supply Statistics (Today: 2 supplies)
   - Master Data (3 Shops, 2 Farmers, 3 Products)
3. Pull down to refresh

**Expected Result:** ✅ All stats accurate

---

### Scenario 6: Edit & Delete (5 minutes)

**Test 6A: Edit Delivery**
1. Go to Deliveries
2. Tap on "Kamal Mart" delivery
3. Edit modal should open
4. Change quantity from 10 to **12 kg**
5. **New total:** Rs 9,000
6. Save
7. Verify updated total and outstanding

**Test 6B: Delete Payment**
1. Go to Payments
2. **Long press** on the "Kamal Mart Rs 5,000" payment
3. Confirm deletion
4. **Expected:** 
   - Payment removed
   - Kamal Mart delivery outstanding returns to Rs 9,000
   - Delivery status returns to PENDING

**Test 6C: Delete Delivery**
1. Go to Deliveries
2. **Long press** on any delivery
3. Confirm deletion
4. Verify delivery removed

**Expected Result:** ✅ Edit and delete work correctly

---

### Scenario 7: Print Preview (3 minutes)

**Test 7A: Delivery Bill Preview**
1. Create a new delivery for any shop
2. When prompted after saving, tap **"Print Bill"**
3. Since no printer connected, should show:
   - "Printer not connected" alert
   - Option to see **Preview**
4. Tap **Preview**
5. **Verify bill format:**
   - Header: "MUSHROOM DELIVERY BILL"
   - Shop name and details
   - Item list with quantities and prices
   - Total amount
   - Payment status

**Test 7B: Payment Receipt Preview**
1. Create a new payment
2. After saving, tap **"Print Receipt"**
3. Tap **Preview**
4. **Verify receipt format:**
   - Header: "PAYMENT RECEIPT"
   - Shop name
   - Amount paid
   - Payment method
   - Thank you message

**Test 7C: Printer Settings**
1. Go to **More** → **Settings** → **Printer Settings**
2. Enter printer name: "Test Printer"
3. Tap **Connect Printer**
4. Should show "Connected" status
5. Tap **Test Print**
6. Should show test print alert

**Expected Result:** ✅ Print preview works, settings functional

---

## Data Integrity Checks

### Check 1: Payment Cannot Exceed Outstanding
1. Create delivery for Rs 10,000
2. Try to create payment for Rs 15,000
3. **Expected:** Should allow (business decision - overpayment for future credit)

### Check 2: Status Transitions
1. Create delivery (Status: PENDING)
2. Pay 50% (Status: PARTIAL)
3. Pay remaining 50% (Status: PAID)
4. Delete one payment (Status: PARTIAL)
5. Delete other payment (Status: PENDING)
6. **Expected:** Correct status at each step

### Check 3: Outstanding Calculations
1. Delivery A: Rs 10,000
2. Payment 1: Rs 3,000 → Outstanding: Rs 7,000
3. Payment 2: Rs 7,000 → Outstanding: Rs 0
4. Delete Payment 2 → Outstanding: Rs 7,000
5. **Expected:** Math is always correct

---

## Performance Tests

### Test 1: Large Data Set
1. Create 20+ shops
2. Create 50+ deliveries
3. Create 30+ payments
4. **Verify:**
   - Dashboard loads quickly
   - Lists scroll smoothly
   - Pull-to-refresh works
   - No lag or crashes

### Test 2: Rapid Operations
1. Create 5 deliveries quickly (tap, select, save)
2. Create 5 payments quickly
3. **Verify:** No data loss, all saved correctly

---

## Edge Cases

### Edge 1: Empty States
1. Fresh install (no data)
2. **Verify:**
   - Dashboard shows zeros
   - Empty state messages on all lists
   - No crashes

### Edge 2: Missing Data
1. Create delivery
2. Delete the shop from Shops screen
3. **Expected:** Delivery still shows (with shopName stored)

### Edge 3: Network Issues
1. Turn off internet
2. Try to create delivery
3. **Expected:** Error message, graceful failure

---

## Success Criteria

All tests should pass with:
- ✅ No crashes
- ✅ Correct calculations
- ✅ Status updates work
- ✅ Data persists after app restart
- ✅ UI is responsive
- ✅ Errors are user-friendly

---

## Regression Testing Checklist

After any code changes, run:
- [ ] Create delivery
- [ ] Create payment
- [ ] Check dashboard stats
- [ ] Delete and verify cascade
- [ ] Pull-to-refresh
- [ ] Navigate all screens

**Time estimate:** ~5 minutes

---

**Last updated:** 2025 | Version 1.0.0
