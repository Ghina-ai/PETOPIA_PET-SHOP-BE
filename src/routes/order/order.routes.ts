import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import orderController from "../../controller/order/order.controller";

const router = Router();

// Checkout produk
router.post("/checkout", authenticate, orderController.createCheckout);

// Melihat riwayat transaksi produk
router.get("/", authenticate, orderController.viewOrders);

export default router;
