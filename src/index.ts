import express from "express";
import cors from "cors";

import authRouter from "./routes/auth/auth.routes";
import productRouter from "./routes/produk/produk.routes";
import karyawanRoutes from "./routes/karyawan/karyawan.routes";
import groomingRoutes from "./routes/grooming/grooming.routes";
import petsRoutes from "./routes/pets/pets.routes";
import bookingRoutes from "./routes/booking/booking.routes";
import paymentRoutes from "./routes/payment/payment.routes";
import categoryRoutes from "./routes/category/category.routes";
import usersRoutes from "./routes/users/users.routes";
import orderRoutes from "./routes/order/order.routes";
import { db } from "./config/db";
import { sql } from "drizzle-orm";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello World");
});


app.get("/test-db", async (req, res) => {
  try {
    await db.execute(sql`SELECT 1`);

    return res.status(200).json({
      success: true,
      message: "Database connected successfully",
    });
  } catch (error: any) {
    console.error("DATABASE ERROR DETAIL:", {
      message: error.message,
      causeMessage: error.cause?.message,
      causeCode: error.cause?.code,
      stack: error.cause?.stack,
    });

    return res.status(500).json({
      success: false,
      message: "Database connection failed",
      error: error.cause?.message || error.message,
      code: error.cause?.code || null,
    });
  }
});


app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", usersRoutes);
app.use("/api/v1/products", productRouter);
app.use("/api/v1/karyawan", karyawanRoutes);
app.use("/api/v1/grooming", groomingRoutes);
app.use("/api/v1/pets", petsRoutes);
app.use("/api/v1/booking", bookingRoutes);
app.use("/api/v1/payment", paymentRoutes);
app.use("/api/v1/categories", categoryRoutes);
app.use("/api/v1/orders", orderRoutes);

export default app;
