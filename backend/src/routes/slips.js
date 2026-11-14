const router = require('express').Router();
const mongoose = require('mongoose');
const ShoppingSlip = require('../models/ShoppingSlip');
const Order = require('../models/Order');
const Product = require('../models/Product');
const { auth, allow } = require('../middleware');
const io = () => require('../socket').getIO();

// Customer uploads or submits a shopping slip
router.post('/', auth, allow('customer'), async (req, res) => {
  try {
    const { imageUrl, notes, deliveryAddress } = req.body;
    if (!imageUrl) return res.status(400).json({ message: 'Slip image URL is required' });
    if (!deliveryAddress || !deliveryAddress.address || !Number.isFinite(deliveryAddress.lat) || !Number.isFinite(deliveryAddress.lng)) {
      return res.status(400).json({ message: 'Valid delivery address and GPS coordinates are required' });
    }

    const slip = await ShoppingSlip.create({
      customer: req.user._id,
      customerName: req.user.name,
      phone: req.user.phone,
      imageUrl,
      notes: notes || '',
      deliveryAddress,
      status: 'submitted'
    });

    io().emit('slips:changed', { slipId: slip._id, event: 'submitted' });
    res.status(201).json(slip);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to submit shopping slip' });
  }
});

// Customer gets their own shopping slips
router.get('/mine', auth, allow('customer'), async (req, res) => {
  try {
    const slips = await ShoppingSlip.find({ customer: req.user._id }).sort({ createdAt: -1 });
    res.json(slips);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin lists all slips (with optional status filter)
router.get('/', auth, allow('super_admin'), async (req, res) => {
  try {
    const filter = req.query.status ? { status: req.query.status } : {};
    const slips = await ShoppingSlip.find(filter).sort({ createdAt: -1 }).populate('customer', 'name phone email');
    res.json(slips);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Admin sends an itemized quotation for the slip
router.patch('/:id/quote', auth, allow('super_admin'), async (req, res) => {
  try {
    const { quotedItems, operatorNotes } = req.body;
    if (!Array.isArray(quotedItems) || !quotedItems.length) {
      return res.status(400).json({ message: 'At least one quoted product item is required' });
    }

    const slip = await ShoppingSlip.findById(req.params.id);
    if (!slip) return res.status(404).json({ message: 'Shopping slip not found' });

    let subtotal = 0;
    const items = [];
    for (const item of quotedItems) {
      const price = Number(item.price);
      const qty = Number(item.quantity) || 1;
      if (!item.name || isNaN(price) || price < 0) {
        return res.status(400).json({ message: 'Each item must have a valid name and price' });
      }
      subtotal += price * qty;
      items.push({
        product: item.product || null,
        name: item.name,
        price,
        quantity: qty,
        unit: item.unit || '1 unit'
      });
    }

    const deliveryFee = subtotal >= 799 ? 0 : 35;
    slip.quotedItems = items;
    slip.subtotal = subtotal;
    slip.deliveryFee = deliveryFee;
    slip.totalQuotedAmount = subtotal + deliveryFee;
    slip.operatorNotes = operatorNotes || '';
    slip.status = 'quoted';

    await slip.save();
    io().emit('slips:changed', { slipId: slip._id, event: 'quoted' });
    res.json(slip);
  } catch (err) {
    res.status(500).json({ message: err.message || 'Failed to submit quotation' });
  }
});

// Customer accepts the quotation -> Converts to live Order
router.post('/:id/accept', auth, allow('customer'), async (req, res) => {
  const session = await mongoose.startSession();
  try {
    let orderCreated;
    await session.withTransaction(async () => {
      const slip = await ShoppingSlip.findOne({ _id: req.params.id, customer: req.user._id }).session(session);
      if (!slip) throw new Error('Shopping slip not found');
      if (slip.status !== 'quoted') throw new Error('Slip is not in a ready quotation status');

      const orderItems = slip.quotedItems.map(item => ({
        product: item.product || null,
        name: item.name,
        price: item.price,
        quantity: item.quantity
      }));

      const [newOrder] = await Order.create([{
        customer: req.user._id,
        customerName: req.user.name,
        phone: req.user.phone,
        address: slip.deliveryAddress.address,
        deliveryLocation: {
          lat: slip.deliveryAddress.lat,
          lng: slip.deliveryAddress.lng
        },
        instructions: slip.notes ? `Shopping slip order. Note: ${slip.notes}` : 'Shopping slip order',
        items: orderItems,
        subtotal: slip.subtotal,
        deliveryFee: slip.deliveryFee,
        totalAmount: slip.totalQuotedAmount,
        paymentMethod: req.body.paymentMethod || 'Cash on Delivery',
        status: 'placed',
        statusHistory: [{ status: 'placed' }]
      }], { session });

      slip.status = 'converted';
      slip.orderId = newOrder._id;
      await slip.save({ session });
      orderCreated = newOrder;
    });

    io().emit('slips:changed', { slipId: req.params.id, event: 'converted' });
    io().emit('orders:changed', { orderId: orderCreated._id });
    res.json({ message: 'Quotation accepted and order placed successfully', order: orderCreated });
  } catch (err) {
    res.status(400).json({ message: err.message || 'Failed to accept quotation' });
  } finally {
    await session.endSession();
  }
});

// Customer rejects the quotation
router.patch('/:id/reject', auth, allow('customer'), async (req, res) => {
  try {
    const slip = await ShoppingSlip.findOne({ _id: req.params.id, customer: req.user._id });
    if (!slip) return res.status(404).json({ message: 'Shopping slip not found' });
    slip.status = 'rejected';
    await slip.save();
    io().emit('slips:changed', { slipId: slip._id, event: 'rejected' });
    res.json({ message: 'Quotation rejected', slip });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;

