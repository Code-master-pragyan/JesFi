require('dotenv').config();
const mongoose = require('mongoose'), bcrypt = require('bcryptjs');
const User = require('./models/User'), Product = require('./models/Product');
(async () => {
    await mongoose.connect(process.env.MONGODB_URI);
    for (const [role, name, email, password] of [
        ['admin', process.env.ADMIN_NAME, process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD],
        ['rider', process.env.RIDER_NAME, process.env.RIDER_EMAIL, process.env.RIDER_PASSWORD]
    ]) {
        if (!email || !password || password.startsWith('ChangeMe_')) throw new Error(`Set a strong ${role.toUpperCase()} email/password in .env before seeding`);
        await User.updateOne({ email: email.toLowerCase() }, { $setOnInsert: { name, email, passwordHash: await bcrypt.hash(password, 12), role } }, { upsert: true });
    }
    if (await Product.countDocuments() === 0) await Product.insertMany([
        { name: 'Fresh Tomatoes', category: 'Fruits & Vegetables', unit: '1 kg', price: 38, originalPrice: 55, stock: 65, description: 'Fresh farm tomatoes', image: 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=500' },
        { name: 'Bananas', category: 'Fruits & Vegetables', unit: '1 dozen', price: 49, originalPrice: 65, stock: 45, description: 'Fresh bananas', image: 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=500' },
        { name: 'Milk', category: 'Dairy & Bakery', unit: '500 ml', price: 27, originalPrice: 28, stock: 120, description: 'Toned milk', image: 'https://images.unsplash.com/photo-1550583724-b2692b85b150?w=500' },
        { name: 'Whole Wheat Bread', category: 'Dairy & Bakery', unit: '400 g', price: 45, originalPrice: 50, stock: 40, description: 'Fresh bread', image: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=500' }
    ]);
    console.log('Seed complete. Admin and rider accounts created; sample products added if catalog was empty.');
    await mongoose.disconnect();
})().catch(e => { console.error(e); process.exit(1) });
