import { Router } from "express";
import paymentController from "../../controller/payment/payment.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { bookingPaymentSchema } from "../../validation/payment.validation";


const router = Router();

// NOTIFIKASI DARI MIDTRANS
// Tidak menggunakan authenticate karena dipanggil oleh Midtrans
router.post("/notification", paymentController.handleNotification);

// PEMBAYARAN DP 50%
router.post("/:bookingId/dp", authenticate, paymentController.createPaymentDP);

// PEMBAYARAN PELUNASAN
router.post("/:bookingId/pelunasan", authenticate, paymentController.createPaymentPelunasan);

// MELIHAT SEMUA TRANSAKSI (ADMIN)
router.get("/admin", authenticate, paymentController.viewAllPayments);

// MELIHAT RIWAYAT PEMBAYARAN USER
router.get("/:bookingId", authenticate, paymentController.viewPayment);

// MELIHAT RIWAYAT PEMBAYARAN
router.get("/:bookingId", authenticate, paymentController.viewPayment);

router.post("/:bookingId/full", authenticate, paymentController.createPaymentFull);

export default router;
