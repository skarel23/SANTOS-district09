const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  isVerified: { type: Boolean, default: false },
  otpCode: { type: String },
  savedItems: {
    type: [
      {
        name: String,
        price: Number,
        imgVar: String
      }
    ],
    default: []
  },
  cart: {
    type: [
      {
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        name: { type: String, required: true },
        price: { type: Number, required: true },
        qty: { type: Number, default: 1, min: 1 },
        size: { type: String, default: 'M' },
        imgVar: { type: String, default: '' }
      }
    ],
    default: []
  },
  checkoutDraft: {
    recipient: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    payment: { type: String, default: 'Cash on Delivery (COD)' }
  }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);