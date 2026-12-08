
import express from "express";
import cors from "cors";

import authRouter from "./routes/auth/auth.routes";
import productRouter from "./routes/produk/produk.routes";
import karyawanRoutes from "./routes/karyawan/karyawan.routes";
import groomingRoutes from "./routes/grooming/grooming.routes";
import petsRoutes from "./routes/pets/pets.routes";
import bookingRoutes from "./routes/booking/booking.routes";
<<<<<<< HEAD
=======
import paymentRoutes from "./routes/payment/payment.routes";
import categoryRoutes from "./routes/category/category.routes";
import usersRoutes from "./routes/users/users.routes";
import orderRoutes from "./routes/order/order.routes";
>>>>>>> 671a0bd89f04b68a552377078360641724b19478

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

// ROUTES
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", usersRoutes);
app.use("/api/v1/products", productRouter);
app.use("/api/v1/karyawan", karyawanRoutes);
app.use("/api/v1/grooming", groomingRoutes);
app.use("/api/v1/pets", petsRoutes);
app.use("/api/v1/booking", bookingRoutes);
<<<<<<< HEAD
=======
app.use("/api/v1/payment", paymentRoutes);
app.use("/api/v1/categories", categoryRoutes);
app.use("/api/v1/orders", orderRoutes);
>>>>>>> 671a0bd89f04b68a552377078360641724b19478

app.get("/", (req, res) => {
  res.send("Hello World");
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
