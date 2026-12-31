const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { auth } = require('../middleware');
const Wishlist = require('../models/Wishlist');
const Product = require('../models/Product');

/**
 * Stage 3.3.8 — Customer Wishlist Routes
 * All endpoints require customer authentication.
 * Compound unique index enforces one entry per (customer, product).
 * Sensitive merchant fields (costPrice) are strictly excluded from all outputs.
 */

/**
 * GET /api/wishlist
 * Fetches all saved wishlist products for the authenticated customer.
 */
router.get('/', auth, async (req, res) => {
  try {
    const items = await Wishlist.find({ customer: req.user._id })
      .sort({ createdAt: -1 })
      .populate({
        path: 'product',
        match: { catalogSource: { $ne: 'shopping_slip_internal' } },
        select: '-costPrice -wholesalePrice -catalogSource -searchMeta',
        populate: {
          path: 'shop',
          select: 'name address phone category location isActive isAcceptingOrders'
        }
      })
      .populate('shop', 'name address phone category location isActive isAcceptingOrders')
      .populate('town', 'name district state')
      .lean();

    // Filter out items where the underlying product was deleted
    const validItems = items.filter(item => item.product && item.product._id);

    // Format clean response
    const formatted = validItems.map(item => ({
      _id: item._id,
      productId: item.product._id,
      product: item.product,
      shop: item.shop || item.product.shop || null,
      town: item.town || item.product.town || null,
      createdAt: item.createdAt
    }));

    res.json(formatted);
  } catch (err) {
    console.error('Failed to fetch wishlist:', err);
    res.status(500).json({ message: 'Failed to fetch wishlist', error: err.message });
  }
});

/**
 * POST /api/wishlist
 * Adds a product to the authenticated customer's wishlist.
 * Idempotent: If already in wishlist, returns the existing record without error.
 */
router.post('/', auth, async (req, res) => {
  try {
    const { productId } = req.body;

    if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({ message: 'Valid productId is required' });
    }

    // Verify product existence and block internal Shopping Slip provenance products
    const product = await Product.findById(productId).select('-costPrice -wholesalePrice -searchMeta');
    if (!product || product.catalogSource === 'shopping_slip_internal') {
      return res.status(404).json({ message: 'Product not found' });
    }

    // Check if already in wishlist
    let item = await Wishlist.findOne({
      customer: req.user._id,
      product: product._id
    });

    if (item) {
      return res.status(200).json({
        message: 'Product already in wishlist',
        isAlreadySaved: true,
        wishlist: item
      });
    }

    // Create wishlist record
    item = await Wishlist.create({
      customer: req.user._id,
      product: product._id,
      shop: product.shop,
      town: product.town
    });

    await item.populate({
      path: 'product',
      select: '-costPrice -wholesalePrice -catalogSource',
      populate: {
        path: 'shop',
        select: 'name address phone category location isActive isAcceptingOrders'
      }
    });

    const cleanProduct = item.product && typeof item.product.toObject === 'function'
      ? item.product.toObject()
      : (item.product ? { ...item.product } : null);
    if (cleanProduct) {
      delete cleanProduct.catalogSource;
      delete cleanProduct.wholesalePrice;
      delete cleanProduct.costPrice;
    }

    res.status(201).json({
      message: 'Product added to wishlist',
      wishlist: {
        _id: item._id,
        productId: product._id,
        product: cleanProduct,
        shop: item.shop,
        town: item.town,
        createdAt: item.createdAt
      }
    });
  } catch (err) {
    // Handle duplicate key error from MongoDB unique index gracefully
    if (err.code === 11000) {
      const existing = await Wishlist.findOne({
        customer: req.user._id,
        product: req.body.productId
      });
      return res.status(200).json({
        message: 'Product already in wishlist',
        isAlreadySaved: true,
        wishlist: existing
      });
    }
    console.error('Failed to add product to wishlist:', err);
    res.status(500).json({ message: 'Failed to add product to wishlist', error: err.message });
  }
});

/**
 * DELETE /api/wishlist/:productId
 * Removes a product from the authenticated customer's wishlist.
 */
router.delete('/:productId', auth, async (req, res) => {
  try {
    const { productId } = req.params;

    if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({ message: 'Valid productId is required' });
    }

    const deleted = await Wishlist.findOneAndDelete({
      customer: req.user._id,
      product: productId
    });

    if (!deleted) {
      return res.status(404).json({ message: 'Product not found in your wishlist' });
    }

    res.json({
      message: 'Product removed from wishlist',
      productId
    });
  } catch (err) {
    console.error('Failed to remove product from wishlist:', err);
    res.status(500).json({ message: 'Failed to remove product from wishlist', error: err.message });
  }
});

/**
 * GET /api/wishlist/check/:productId
 * Checks if a specific product is currently saved in the customer's wishlist.
 */
router.get('/check/:productId', auth, async (req, res) => {
  try {
    const { productId } = req.params;

    if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
      return res.json({ isSaved: false });
    }

    const exists = await Wishlist.exists({
      customer: req.user._id,
      product: productId
    });

    res.json({ isSaved: Boolean(exists) });
  } catch (err) {
    res.status(500).json({ message: 'Failed to check wishlist status', error: err.message });
  }
});

module.exports = router;
