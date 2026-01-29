import mongoose from "mongoose";

const ProductSchema = new mongoose.Schema(
  {
    id: { type: String, index: true, unique: true },
    title: String,
    brand: String,
    categoryId: String,
    price: Number,
    priceFormatted: String,
    link: String,
    images: [String],
    merchantName: String,
    merchantIds: [String],
    lastNotifiedPrice: Number,
    createdTime: Date,
    fetchedAt: Date,
    raw: mongoose.Schema.Types.Mixed
  },
  { timestamps: true }
);

export const Product = mongoose.model("Product", ProductSchema);
