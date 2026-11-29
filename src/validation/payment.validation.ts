import { z } from "zod";

export const bookingPaymentSchema = z.object({
  params: z.object({
    bookingId: z
      .string()
      .regex(/^[1-9]\d*$/, "ID booking harus berupa angka positif")
      .transform(Number),
  }),
});

export const paymentNotificationSchema = z.object({
  body: z.object({
    order_id: z.string().min(1, "Order ID wajib diisi"),
    status_code: z.string(),
    gross_amount: z.string(),
    signature_key: z.string(),
    transaction_status: z.string(),
    transaction_id: z.string().optional(),
  }),
});
