const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  orderNumber: { type: String, required: true },
  items: [
    {
      name: String,
      price: Number,
      size: String,
      qty: Number,
      imgVar: String
    }
  ],
  total: { type: Number, required: true },
  shippingAddress: { type: String, required: true },
  contactNumber: { type: String, required: true },
  paymentMethod: { type: String, default: 'Cash on Delivery (COD)' },
  status: { type: String, default: 'PROCESSING' },
  orderDatePH: { type: String }
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);