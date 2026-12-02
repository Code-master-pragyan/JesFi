require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const Town = require('./models/Town');
const Shop = require('./models/Shop');
const User = require('./models/User');
const Product = require('./models/Product');

async function seedDatabase() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required in environment to run seeder.');
  }

  if (mongoose.connection.readyState !== 1) {
    console.log('Connecting to MongoDB for database seeding...');
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('MongoDB connected successfully.\n');
  }

  const district = process.env.DISTRICT_NAME || 'Darrang';
  const defaultPasswordHash = await bcrypt.hash('JesFiSeedPass_123!', 12);

  // 1. SEED DISTRICT TOWNS (4 Launch Towns in Darrang District, Assam)
  console.log('1. Seeding District Towns (4 Hubs in Darrang District, Assam)...');
  const townsData = [
    { name: 'Central Town', district, location: { type: 'Point', coordinates: [92.0354, 26.4385] }, serviceRadiusKm: 15 },
    { name: 'North Town', district, location: { type: 'Point', coordinates: [92.1386, 26.5186] }, serviceRadiusKm: 12 },
    { name: 'South Town', district, location: { type: 'Point', coordinates: [91.8906, 26.4342] }, serviceRadiusKm: 12 },
    { name: 'East Town', district, location: { type: 'Point', coordinates: [92.2156, 26.5367] }, serviceRadiusKm: 12 }
  ];

  const townsMap = {};
  for (const t of townsData) {
    const town = await Town.findOneAndUpdate(
      { name: t.name },
      { $set: t },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    townsMap[t.name] = town;
    console.log(`   - Town ready: ${town.name} (${town.district}) [ID: ${town._id}]`);
  }

  // 2. SEED SUPER ADMIN ACCOUNT
  console.log('\n2. Seeding Super Admin Account...');
  const superAdminEmail = (process.env.SUPER_ADMIN_EMAIL || process.env.ADMIN_EMAIL || 'admin@jesfi.local').toLowerCase();
  const superAdminName = process.env.SUPER_ADMIN_NAME || process.env.ADMIN_NAME || 'JesFi Super Admin';
  const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || 'AdminPass_123!';
  const superAdminHash = await bcrypt.hash(superAdminPassword, 12);

  const superAdmin = await User.findOneAndUpdate(
    { email: superAdminEmail },
    {
      $set: {
        name: superAdminName,
        email: superAdminEmail,
        passwordHash: superAdminHash,
        role: 'super_admin',
        isActive: true
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  console.log(`   - Super Admin ready: ${superAdmin.email} [Role: ${superAdmin.role}]`);

  // 3. SEED SHOPS AND SHOP MANAGERS
  console.log('\n3. Seeding Merchant Shops & Shop Managers across Towns...');
  const shopsSeedData = [
    {
      shopName: 'Central Supermarket',
      townName: 'Central Town',
      category: 'Grocery',
      address: 'Shop 12, Commercial Complex, Central Town',
      location: { type: 'Point', coordinates: [92.0360, 26.4390] },
      phone: '+919876540001',
      commissionRate: 10,
      managerEmail: 'manager.central.grocery@jesfi.local',
      managerName: 'Central Grocery Manager'
    },
    {
      shopName: 'City Bakers',
      townName: 'Central Town',
      category: 'Bakery',
      address: 'Shop 4, High Street, Central Town',
      location: { type: 'Point', coordinates: [92.0345, 26.4380] },
      phone: '+919876540002',
      commissionRate: 12,
      managerEmail: 'manager.central.bakery@jesfi.local',
      managerName: 'City Bakers Manager'
    },
    {
      shopName: 'North Town Dairy',
      townName: 'North Town',
      category: 'Dairy',
      address: 'Near Clock Tower, North Town',
      location: { type: 'Point', coordinates: [92.1390, 26.5190] },
      phone: '+919876540003',
      commissionRate: 8,
      managerEmail: 'manager.north.dairy@jesfi.local',
      managerName: 'North Dairy Manager'
    },
    {
      shopName: 'South Fresh Greens',
      townName: 'South Town',
      category: 'Fruits & Vegetables',
      address: 'Market Yard, South Town',
      location: { type: 'Point', coordinates: [91.8910, 26.4350] },
      phone: '+919876540004',
      commissionRate: 10,
      managerEmail: 'manager.south.greens@jesfi.local',
      managerName: 'South Greens Manager'
    },
    {
      shopName: 'East Daily Essentials',
      townName: 'East Town',
      category: 'Daily Essentials',
      address: 'Bazaar Road, East Town',
      location: { type: 'Point', coordinates: [92.2160, 26.5370] },
      phone: '+919876540005',
      commissionRate: 10,
      managerEmail: 'manager.east.essentials@jesfi.local',
      managerName: 'East Essentials Manager'
    }
  ];

  const shopsMap = {};
  for (const s of shopsSeedData) {
    const town = townsMap[s.townName];
    if (!town) continue;

    // Create / Update Shop Manager User
    let manager = await User.findOneAndUpdate(
      { email: s.managerEmail },
      {
        $set: {
          name: s.managerName,
          email: s.managerEmail,
          passwordHash: defaultPasswordHash,
          role: 'shop_manager',
          isActive: true
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Create / Update Shop
    const shop = await Shop.findOneAndUpdate(
      { name: s.shopName, town: town._id },
      {
        $set: {
          name: s.shopName,
          town: town._id,
          category: s.category,
          address: s.address,
          location: s.location,
          phone: s.phone,
          manager: manager._id,
          commissionRate: s.commissionRate,
          isActive: true,
          operatingHours: { opensAt: '08:00', closesAt: '21:00' }
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Link shop back to manager
    manager.shop = shop._id;
    await manager.save();

    shopsMap[s.shopName] = shop;
    console.log(`   - Shop ready: ${shop.name} (${shop.category}) in ${s.townName} -> Manager: ${manager.email}`);
  }

  // 4. SEED TOWN DELIVERY PARTNERS (2 to 3 Riders per town)
  console.log('\n4. Seeding Town Delivery Fleets (2 Riders per Town)...');
  const riderSeedData = [
    // Central Town Riders
    { name: 'Arun Kumar', email: 'rider1.central@jesfi.local', phone: '+919876500001', townName: 'Central Town' },
    { name: 'Vipin Das', email: 'rider2.central@jesfi.local', phone: '+919876500002', townName: 'Central Town' },
    // North Town Riders
    { name: 'Suhail Khan', email: 'rider1.north@jesfi.local', phone: '+919876500003', townName: 'North Town' },
    { name: 'Anas Ali', email: 'rider2.north@jesfi.local', phone: '+919876500004', townName: 'North Town' },
    // South Town Riders
    { name: 'Deepak Raj', email: 'rider1.south@jesfi.local', phone: '+919876500005', townName: 'South Town' },
    { name: 'Manoj Pillai', email: 'rider2.south@jesfi.local', phone: '+919876500006', townName: 'South Town' },
    // East Town Riders
    { name: 'Rahul Varma', email: 'rider1.east@jesfi.local', phone: '+919876500007', townName: 'East Town' },
    { name: 'Faisal K', email: 'rider2.east@jesfi.local', phone: '+919876500008', townName: 'East Town' }
  ];

  for (const r of riderSeedData) {
    const town = townsMap[r.townName];
    if (!town) continue;

    const rider = await User.findOneAndUpdate(
      { email: r.email },
      {
        $set: {
          name: r.name,
          email: r.email,
          phone: r.phone,
          passwordHash: defaultPasswordHash,
          role: 'rider',
          town: town._id,
          isActive: true
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log(`   - Rider ready: ${rider.name} (${rider.email}) -> Stationed in: ${r.townName}`);
  }

  // 5. SEED INITIAL SAMPLE PRODUCTS
  console.log('\n5. Seeding Sample Products Linked to Shops...');
  const centralShop = shopsMap['Central Supermarket'];
  const bakeryShop = shopsMap['City Bakers'];
  const dairyShop = shopsMap['North Town Dairy'];

  const sampleProducts = [
    {
      shop: centralShop._id,
      town: centralShop.town,
      name: 'Fresh Farm Tomatoes',
      category: 'Fruits & Vegetables',
      unit: '1 kg',
      price: 38,
      costPrice: 28,
      originalPrice: 50,
      stock: 80,
      description: 'Locally grown fresh red tomatoes',
      image: 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=500',
      isAvailable: true
    },
    {
      shop: centralShop._id,
      town: centralShop.town,
      name: 'Organic Bananas',
      category: 'Fruits & Vegetables',
      unit: '1 dozen',
      price: 48,
      costPrice: 35,
      originalPrice: 60,
      stock: 60,
      description: 'Sweet organic yellow bananas',
      image: 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=500',
      isAvailable: true
    },
    {
      shop: bakeryShop._id,
      town: bakeryShop.town,
      name: 'Whole Wheat Brown Bread',
      category: 'Bakery',
      unit: '400 g',
      price: 45,
      costPrice: 30,
      originalPrice: 55,
      stock: 40,
      description: 'Freshly baked wholesome brown bread',
      image: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=500',
      isAvailable: true
    },
    {
      shop: dairyShop._id,
      town: dairyShop.town,
      name: 'Fresh Toned Milk',
      category: 'Dairy',
      unit: '500 ml',
      price: 28,
      costPrice: 22,
      originalPrice: 30,
      stock: 120,
      description: 'Pasteurized homogenized toned milk',
      image: 'https://images.unsplash.com/photo-1550583724-b2692b85b150?w=500',
      isAvailable: true
    }
  ];

  for (const p of sampleProducts) {
    const product = await Product.findOneAndUpdate(
      { name: p.name, shop: p.shop },
      { $set: p },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log(`   - Product ready: ${product.name} (₹${product.price}) -> Shop: ${p.shop}`);
  }

  console.log('\n======================================================');
  console.log('  JESFI v2.0 SEEDING COMPLETED SUCCESSFULLY!');
  console.log('  - Towns created: 4');
  console.log('  - Super Admin: 1');
  console.log('  - Shops: 5');
  console.log('  - Shop Managers: 5');
  console.log('  - Town Riders: 8 (2 per town)');
  console.log('  - Sample Products: 4');
  console.log('======================================================\n');

  if (require.main === module) {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  seedDatabase().catch(err => {
    console.error('Seeding error:', err);
    process.exit(1);
  });
}

module.exports = seedDatabase;
