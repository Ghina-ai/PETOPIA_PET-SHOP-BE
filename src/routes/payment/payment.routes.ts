
import { Router } from "express";
import paymentController from "../../controller/payment/payment.controller";
import { authenticate } from "../../middleware/auth.middleware";

const router = Router();

router.post("/notification", paymentController.handleNotification);
router.post("/:bookingId/dp", authenticate, paymentController.createPaymentDP);
router.post("/:bookingId/pelunasan", authenticate, paymentController.createPaymentPelunasan);
router.post("/:bookingId/full", authenticate, paymentController.createPaymentFull);
router.get("/admin", authenticate, paymentController.viewAllPayments);
router.get("/transactions", authenticate, paymentController.viewUserTransactions);
router.get("/:bookingId", authenticate, paymentController.viewPayment);

export default router;
