const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  price: { type: Number, required: true },
  category: { type: String, required: true, default: 'accessory' },
  stock: { type: Number, required: true, default: 10, min: 0 },
  imgVar: { type: String, default: 'var(--img-prod-1)' }
}, { timestamps: true });

module.exports = mongoose.model('Product', productSchema);