require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const User = require('./models/User');
const Order = require('./models/Order');
const Product = require('./models/Product');
const productRoutes = require('./routes/productRoutes');

const app = express();
app.use(cors());
app.use(express.json());

// Auto-detect whether server.js is inside SANTOS/ or its parent folder
const staticDir = fs.existsSync(path.join(__dirname, 'SANTOS'))
  ? path.join(__dirname, 'SANTOS')
  : __dirname;
app.use(express.static(staticDir));

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@district09.com').trim().toLowerCase();

function isAdminEmail(email) {
  return String(email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

function formatCheckoutDraft(draft = {}) {
  return {
    recipient: draft.recipient || '',
    phone: draft.phone || '',
    address: draft.address || '',
    payment: draft.payment || 'Cash on Delivery (COD)'
  };
}

const CATALOG_PRODUCTS = [
  { name: 'Core Logo Hoodie', price: 5690, category: 'hoodie', stock: 10, imgVar: 'var(--img-prod-1)' },
  { name: 'Urban Rebellion Tee', price: 3090, category: 'tee', stock: 10, imgVar: 'var(--img-prod-2)' },
  { name: 'Cargo Utility Pants', price: 5050, category: 'pants', stock: 10, imgVar: 'var(--img-prod-3)' },
  { name: 'District 09 Cap', price: 2190, category: 'accessory', stock: 10, imgVar: 'var(--img-prod-4)' },
  { name: 'Vanguard Zip Hoodie', price: 6290, category: 'hoodie', stock: 10, imgVar: 'var(--img-prod-5)' },
  { name: 'Heavyweight Boxy Tee', price: 3350, category: 'tee', stock: 10, imgVar: 'var(--img-prod-6)' },
  { name: 'Distressed Denim Trousers', price: 7350, category: 'pants', stock: 10, imgVar: 'var(--img-prod-7)' },
  { name: 'Tactical Crossbody Bag', price: 4090, category: 'accessory', stock: 10, imgVar: 'var(--img-prod-8)' },
  { name: 'Rings', price: 2490, category: 'accessory', stock: 10, imgVar: 'var(--img-prod-9)' },
  { name: 'Earrings', price: 1890, category: 'accessory', stock: 10, imgVar: "url('earrings.jpg')" }
];

const OLD_TEST_NAMES = ['Boxy Tee', 'Cargo Pants', 'Core Hoodie'];

async function syncCatalogProducts() {
  await Product.deleteMany({ name: { $in: OLD_TEST_NAMES } });

  for (const item of CATALOG_PRODUCTS) {
    const existing = await Product.findOne({ name: item.name });
    if (!existing) {
      await Product.create(item);
    }
  }
}

mongoose.connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('Connected to MongoDB (district09)');
    await syncCatalogProducts();
  })
  .catch((err) => console.error('MongoDB connection error:', err));

function getPhilippineTimestamp() {
  return new Date().toLocaleString('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).replace(',', '') + ' PHT';
}

function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ message: 'Unauthorized' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.id;
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
}

async function requireAdmin(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ message: 'Unauthorized' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('email');
    if (!user || !isAdminEmail(user.email)) {
      return res.status(403).json({ message: 'Admin access required.' });
    }
    req.userId = decoded.id;
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
}

async function adminOnlyMiddleware(req, res, next) {
  if (req.method === 'GET') return next();
  return requireAdmin(req, res, next);
}

app.use('/api/products', adminOnlyMiddleware, productRoutes);

// ==========================================
// ADMIN STORE MANAGEMENT ROUTES
// ==========================================
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  try {
    const [products, orders, users] = await Promise.all([
      Product.find().sort({ _id: 1 }),
      Order.find().populate('userId', 'name email').sort({ createdAt: -1 }),
      User.find().select('-password -otpCode').sort({ _id: -1 })
    ]);

    const customers = users.filter(u => !isAdminEmail(u.email)).map(u => {
      const uOrders = orders.filter(o => o.userId && String(o.userId._id) === String(u._id));
      return {
        _id: u._id,
        name: u.name,
        email: u.email,
        orderCount: uOrders.length,
        joinedAt: u.createdAt || u._id.getTimestamp()
      };
    });

    const formattedOrders = orders.map(o => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      customerName: (o.userId && o.userId.name) || 'Guest Customer',
      customerEmail: (o.userId && o.userId.email) || '',
      items: o.items || [],
      total: o.total,
      shippingAddress: o.shippingAddress,
      contactNumber: o.contactNumber,
      paymentMethod: o.paymentMethod,
      status: o.status || 'PLACED',
      orderDatePH: o.orderDatePH,
      createdAt: o.createdAt
    }));

    res.json({
      products,
      orders: formattedOrders,
      customers
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.put('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
  try {
    const nextStatus = String(req.body.status || '').toUpperCase();
    const allowed = ['PLACED', 'PROCESSING', 'CANCELLED'];
    if (!allowed.includes(nextStatus)) {
      return res.status(400).json({ message: 'Invalid order status.' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: 'Order not found.' });

    const prevStatus = String(order.status || 'PLACED').toUpperCase();

    if (prevStatus !== 'CANCELLED' && nextStatus === 'CANCELLED' && Array.isArray(order.items)) {
      for (const item of order.items) {
        await Product.updateOne({ name: item.name }, { $inc: { stock: item.qty } });
      }
    }

    if (prevStatus === 'CANCELLED' && nextStatus !== 'CANCELLED' && Array.isArray(order.items)) {
      for (const item of order.items) {
        await Product.updateOne({ name: item.name }, { $inc: { stock: -item.qty } });
      }
    }

    order.status = nextStatus;
    await order.save();
    res.json(order);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ==========================================
// AUTHENTICATION ROUTES
// ==========================================
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!password || password.length > 8) {
      return res.status(400).json({ message: 'Password must be 8 characters or fewer.' });
    }

    const existing = await User.findOne({ email });

    if (existing && existing.isVerified) {
      return res.status(400).json({ message: 'Email already registered.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();

    let user;
    if (existing && !existing.isVerified) {
      existing.name = name;
      existing.password = hashedPassword;
      existing.otpCode = otpCode;
      existing.savedItems = [];
      existing.cart = [];
      existing.checkoutDraft = formatCheckoutDraft();
      user = await existing.save();
    } else {
      user = await User.create({
        name,
        email,
        password: hashedPassword,
        otpCode,
        savedItems: [],
        cart: [],
        checkoutDraft: formatCheckoutDraft()
      });
    }

    console.log('\n[DISTRICT 09 OTP] Verification code for ' + email + ': ' + otpCode + '\n');

    res.status(201).json({
      message: 'Verification code: ' + otpCode,
      email: user.email,
      demoOtp: otpCode
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/auth/verify', async (req, res) => {
  try {
    const { email, code } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'Account not found.' });

    if (user.otpCode !== code) {
      return res.status(400).json({ message: 'Invalid verification code.' });
    }

    user.isVerified = true;
    user.otpCode = null;
    user.savedItems = [];
    user.cart = [];
    user.checkoutDraft = formatCheckoutDraft(user.checkoutDraft);
    await user.save();

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        name: user.name,
        email: user.email,
        isAdmin: isAdminEmail(user.email),
        savedItems: [],
        cart: [],
        checkoutDraft: formatCheckoutDraft(user.checkoutDraft)
      }
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid email or password.' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid email or password.' });

    if (!user.isVerified) {
      return res.status(403).json({
        needsVerification: true,
        email: user.email,
        message: 'Please verify your email first.'
      });
    }

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    const orders = await Order.find({ userId: user._id }).sort({ createdAt: -1 });

    res.json({
      token,
      user: {
        name: user.name,
        email: user.email,
        isAdmin: isAdminEmail(user.email),
        savedItems: user.savedItems || [],
        cart: user.cart || [],
        checkoutDraft: formatCheckoutDraft(user.checkoutDraft)
      },
      orders
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.get('/api/auth/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const orders = await Order.find({ userId: user._id }).sort({ createdAt: -1 });
    res.json({
      user: {
        name: user.name,
        email: user.email,
        isAdmin: isAdminEmail(user.email),
        savedItems: user.savedItems || [],
        cart: user.cart || [],
        checkoutDraft: formatCheckoutDraft(user.checkoutDraft)
      },
      orders
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: 'No account found with that email.' });
    }

    const resetCode = Math.floor(100000 + Math.random() * 900000).toString();
    user.otpCode = resetCode;
    await user.save();

    console.log('\n[DISTRICT 09 RESET] Password reset code for ' + email + ': ' + resetCode + '\n');
    res.json({ message: 'Reset code: ' + resetCode, demoOtp: resetCode });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/auth/verify-reset-code', async (req, res) => {
  try {
    const { email, code } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'Account not found.' });

    if (!user.otpCode || user.otpCode !== code) {
      return res.status(400).json({ message: 'Invalid or expired reset code.' });
    }

    res.json({ message: 'Code verified. Enter your new password.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;

    if (!newPassword || newPassword.length > 8) {
      return res.status(400).json({ message: 'Password must be 8 characters or fewer.' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: 'Account not found.' });
    }

    if (!user.otpCode || user.otpCode !== code) {
      return res.status(400).json({ message: 'Invalid or expired reset code.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.otpCode = null;
    user.isVerified = true;
    await user.save();

    res.json({ message: 'Password updated! Please sign in.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.put('/api/user/profile', authMiddleware, async (req, res) => {
  try {
    const { name, email } = req.body;
    const user = await User.findByIdAndUpdate(
      req.userId,
      { name, email },
      { new: true }
    );
    res.json({ name: user.name, email: user.email, isAdmin: isAdminEmail(user.email) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.delete('/api/user/account', authMiddleware, async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.userId);
    if (!user) {
      return res.status(404).json({ message: 'Account not found.' });
    }

    await Order.deleteMany({ userId: req.userId });
    res.json({ message: 'Your account has been deleted. Thank you for shopping with DISTRICT 09.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.put('/api/user/saved', authMiddleware, async (req, res) => {
  try {
    const { savedItems } = req.body;
    const user = await User.findByIdAndUpdate(
      req.userId,
      { savedItems },
      { new: true }
    );
    res.json({ savedItems: user.savedItems });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.put('/api/user/cart', authMiddleware, async (req, res) => {
  try {
    const updateData = {};

    if (Array.isArray(req.body.cart)) {
      updateData.cart = req.body.cart;
    }

    if (req.body.checkoutDraft && typeof req.body.checkoutDraft === 'object') {
      const { recipient, phone, address, payment } = req.body.checkoutDraft;
      if (recipient !== undefined) updateData['checkoutDraft.recipient'] = String(recipient);
      if (phone !== undefined) updateData['checkoutDraft.phone'] = String(phone);
      if (address !== undefined) updateData['checkoutDraft.address'] = String(address);
      if (payment !== undefined) updateData['checkoutDraft.payment'] = String(payment);
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: updateData },
      { new: true }
    );

    if (!user) return res.status(404).json({ message: 'User not found.' });

    res.json({
      cart: user.cart || [],
      checkoutDraft: formatCheckoutDraft(user.checkoutDraft)
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.get('/api/orders', authMiddleware, async (req, res) => {
  try {
    const orders = await Order.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post('/api/orders', authMiddleware, async (req, res) => {
  try {
    const { items, total, recipient, shippingAddress, contactNumber, paymentMethod } = req.body;

    if (!shippingAddress || !contactNumber) {
      return res.status(400).json({ message: 'Shipping address and contact number are required.' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Your bag is empty.' });
    }

    for (const item of items) {
      const product = await Product.findOne({ name: item.name });
      if (!product) {
        return res.status(404).json({ message: item.name + ' is no longer available.' });
      }
      if (product.stock < item.qty) {
        return res.status(400).json({
          message: product.stock === 0
            ? item.name + ' is SOLD OUT.'
            : 'Only ' + product.stock + ' left in stock for ' + item.name + '.'
        });
      }
    }

    for (const item of items) {
      await Product.updateOne(
        { name: item.name },
        { $inc: { stock: -item.qty } }
      );
    }

    const orderNumber = '#D09-' + Math.floor(8500 + Math.random() * 1400);
    const resolvedPayment = paymentMethod || 'Cash on Delivery (COD)';

    const order = await Order.create({
      userId: req.userId,
      orderNumber,
      items,
      total,
      shippingAddress,
      contactNumber,
      paymentMethod: resolvedPayment,
      status: 'PLACED',
      orderDatePH: getPhilippineTimestamp()
    });

    const userUpdate = {
      cart: [],
      'checkoutDraft.phone': String(contactNumber),
      'checkoutDraft.address': String(shippingAddress),
      'checkoutDraft.payment': String(resolvedPayment)
    };
    if (recipient !== undefined) {
      userUpdate['checkoutDraft.recipient'] = String(recipient);
    }

    await User.findByIdAndUpdate(req.userId, { $set: userUpdate });

    res.status(201).json(order);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.put('/api/orders/:id', authMiddleware, async (req, res) => {
  try {
    const { status } = req.body;
    const updatedOrder = await Order.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { status },
      { new: true }
    );

    if (!updatedOrder) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    res.json(updatedOrder);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.delete('/api/orders/:id', authMiddleware, async (req, res) => {
  try {
    const deletedOrder = await Order.findOneAndDelete({
      _id: req.params.id,
      userId: req.userId
    });

    if (!deletedOrder) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    if (Array.isArray(deletedOrder.items) && deletedOrder.status !== 'CANCELLED') {
      for (const item of deletedOrder.items) {
        await Product.updateOne(
          { name: item.name },
          { $inc: { stock: item.qty } }
        );
      }
    }

    res.json({ message: 'Order cancelled successfully.', id: deletedOrder._id });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log('DISTRICT 09 server running on http://localhost:' + PORT));