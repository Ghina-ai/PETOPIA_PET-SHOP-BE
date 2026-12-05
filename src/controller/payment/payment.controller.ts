import { Request, Response } from "express";
import { and, eq, desc } from "drizzle-orm";
import snap from "../../config/midtrans";
import { bookingsTable, bookingTransactionsTable } from "../../config/schema";
import { AuthRequest } from "../../middleware/auth.middleware";
import { db } from "../../config/db";

class PaymentController {
  // PEMBAYARAN DP 50%
  createPaymentDP = async (req: AuthRequest, res: Response) => {
    try {
       if (!req.user) {
            return res.status(401).json({
                message: "User belum login",
            });
        }  

      const userId = req.user.id;
      const bookingId = Number(req.params.bookingId);

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          message: "ID booking tidak valid",
        });
      }

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.userId, userId)
          )
        )
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          message: "Booking tidak ditemukan",
        });
      }

      if (!["pending", "confirmed"].includes(booking.status)) {
        return res.status(400).json({
          message: "Booking tidak dapat melakukan pembayaran",
        });
      }

      const transactions = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.bookingId, bookingId));

      const dpPaid = transactions.some(
        (item) =>
          item.paymentStage === "dp" &&
          item.paymentStatus === "success"
      );

      if (dpPaid) {
        return res.status(400).json({
          message: "DP sudah dibayar",
        });
      }

     const pendingFull = transactions.some(
        (item) =>
          item.paymentStage === "full" &&
          item.paymentStatus === "pending" &&
          item.snapToken
      );

      if (pendingFull) {
        return res.status(400).json({
          message: "Masih ada transaksi full payment yang belum selesai",
        });
      }

      const totalPrice = Number(booking.totalPrice);
      const amount = Math.round(totalPrice * 0.5);

      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({
          message: "Nominal DP tidak valid",
        });
      }

      const orderId = `PETOPIA-${bookingId}-DP-${Date.now()}`;

      const midtransResponse = await snap.createTransaction({
        transaction_details: {
          order_id: orderId,
          gross_amount: amount,
        },
      });

      const [payment] = await db
        .insert(bookingTransactionsTable)
        .values({
          bookingId,
          paymentStage: "dp",
          jumlah: String(amount),
          orderId,
          snapToken: midtransResponse.token,
          paymentUrl: midtransResponse.redirect_url,
          paymentStatus: "pending",
        })
        .returning();

      return res.status(201).json({
        message: "Transaksi DP berhasil dibuat",
        data: {
          id: payment.id,
          orderId,
          amount,
          snapToken: midtransResponse.token,
          paymentUrl: midtransResponse.redirect_url,
        },
      });
    } catch (error) {
      console.error("Create DP error:", error);

      return res.status(500).json({
        message: "Gagal membuat pembayaran DP",
      });
    }
  };

  // PEMBAYARAN PELUNASAN 50%
  createPaymentPelunasan = async (req: AuthRequest, res: Response) => {
    try {
       if (!req.user) {
        return res.status(401).json({
            message: "User belum login",
        });
        }  

      const userId = req.user.id;
      const bookingId = Number(req.params.bookingId);

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          message: "ID booking tidak valid",
        });
      }

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.userId, userId)
          )
        )
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          message: "Booking tidak ditemukan",
        });
      }

      if (booking.status !== "completed") {
        return res.status(400).json({
          message: "Pelunasan hanya bisa dilakukan setelah grooming selesai",
        });
      }

      const transactions = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.bookingId, bookingId));

      const successfulDP = transactions.filter(
        (item) =>
          item.paymentStage === "dp" &&
          item.paymentStatus === "success"
      );

      if (successfulDP.length === 0) {
        return res.status(400).json({
          message: "DP harus dibayar terlebih dahulu",
        });
      }

      const successfulSettlement = transactions.some(
        (item) =>
          item.paymentStage === "lunasan" &&
          item.paymentStatus === "success"
      );

      if (successfulSettlement) {
        return res.status(400).json({
          message: "Pelunasan sudah dibayar",
        });
      }

      const pending = transactions.find(
        (item) =>
          item.paymentStage === "lunasan" &&
          item.paymentStatus === "pending" &&
          item.snapToken
      );

      if (pending) {
        return res.status(200).json({
          message: "Transaksi pelunasan masih tersedia",
          data: {
            orderId: pending.orderId,
            snapToken: pending.snapToken,
            paymentUrl: pending.paymentUrl,
            amount: Number(pending.jumlah),
          },
        });
      }

      const totalPrice = Number(booking.totalPrice);

      const paidDP = successfulDP.reduce(
        (total, item) => total + Number(item.jumlah),
        0
      );

      const amount = totalPrice - paidDP;

      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({
          message: "Nominal pelunasan tidak valid",
        });
      }

      const orderId = `PETOPIA-${bookingId}-LUNAS-${Date.now()}`;

      const midtransResponse = await snap.createTransaction({
        transaction_details: {
          order_id: orderId,
          gross_amount: amount,
        },
      });

      const [payment] = await db
        .insert(bookingTransactionsTable)
        .values({
          bookingId,
          paymentStage: "lunasan",
          jumlah: String(amount),
          orderId,
          snapToken: midtransResponse.token,
          paymentUrl: midtransResponse.redirect_url,
          paymentStatus: "pending",
        })
        .returning();

      return res.status(201).json({
        message: "Transaksi pelunasan berhasil dibuat",
        data: {
          id: payment.id,
          orderId,
          amount,
          snapToken: midtransResponse.token,
          paymentUrl: midtransResponse.redirect_url,
        },
      });
    } catch (error) {
      console.error("Create settlement error:", error);

      return res.status(500).json({
        message: "Gagal membuat pembayaran pelunasan",
      });
    }
  };

  // NOTIFIKASI PEMBAYARAN DARI MIDTRANS
    handleNotification = async (req: Request, res: Response) => {
    try {
        // Ambil notifikasi dan verifikasi ke Midtrans
        const notification = await (snap as any).transaction.notification(req.body);

        const orderId = notification.order_id;

        const [payment] = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.orderId, orderId))
        .limit(1);

        if (!payment) {
        return res.status(404).json({
            message: "Transaksi tidak ditemukan",
        });
        }

        // Cek status transaksi langsung ke Midtrans
        const statusResponse = await (snap as any).transaction.status(orderId);

        if (
        statusResponse.order_id !== orderId ||
        Number(statusResponse.gross_amount) !== Number(payment.jumlah)
        ) {
        return res.status(400).json({
            message: "Data transaksi tidak sesuai",
        });
        }

        // Jangan ubah transaksi yang sudah berhasil
        if (payment.paymentStatus === "success") {
        return res.status(200).json({
            message: "Pembayaran sudah berhasil",
        });
        }

        let paymentStatus: "pending" | "success" | "failed";

        if (statusResponse.transaction_status === "settlement") {
        paymentStatus = "success";
        } else if (
        ["deny", "cancel", "expire"].includes(
            statusResponse.transaction_status
        )
        ) {
        paymentStatus = "failed";
        } else {
        paymentStatus = "pending";
        }

        await db
        .update(bookingTransactionsTable)
        .set({
            transactionId: statusResponse.transaction_id,
            paymentMethod: statusResponse.payment_type,
            paymentStatus,
            paidAt: paymentStatus === "success" ? new Date() : null,
            updatedAt: new Date(),
        })
        .where(eq(bookingTransactionsTable.id, payment.id));

        return res.status(200).json({
        message: "Notifikasi pembayaran berhasil diproses",
        });

    } catch (error) {
        console.error("Midtrans notification error:", error);

        return res.status(500).json({
        message: "Gagal memproses notifikasi pembayaran",
        });
    }
    };


  // MELIHAT RIWAYAT PEMBAYARAN
  viewPayment = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
            message: "User belum login",
        });
        }  

      const userId = req.user.id;
      const bookingId = Number(req.params.bookingId);

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.userId, userId)
          )
        )
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          message: "Booking tidak ditemukan",
        });
      }

      const payments = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.bookingId, bookingId))
        .orderBy(desc(bookingTransactionsTable.createdAt));

      return res.status(200).json({
        message: "Riwayat pembayaran berhasil diambil",
        data: payments,
      });
    } catch (error) {
      console.error("View payment error:", error);

      return res.status(500).json({
        message: "Gagal mengambil riwayat pembayaran",
      });
    }
  };

  // PEMBAYARAN FULL 100%
  createPaymentFull = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          message: "User belum login",
        });
      }

      const userId = req.user.id;
      const bookingId = Number(req.params.bookingId);

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          message: "ID booking tidak valid",
        });
      }

      // Cek booking milik user
      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.userId, userId)
          )
        )
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          message: "Booking tidak ditemukan",
        });
      }

      if (!["pending", "confirmed"].includes(booking.status)) {
        return res.status(400).json({
          message: "Booking tidak dapat melakukan pembayaran",
        });
      }

      // Ambil transaksi sebelumnya
      const transactions = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.bookingId, bookingId));

      // Cek apakah sudah ada pembayaran berhasil
      const alreadyPaid = transactions.some(
        (item) => item.paymentStatus === "success"
      );

      if (alreadyPaid) {
        return res.status(400).json({
          message: "Booking sudah memiliki pembayaran berhasil",
        });
      }

      // Gunakan transaksi full pending yang masih tersedia
      const pending = transactions.find(
        (item) =>
          item.paymentStage === "full" &&
          item.paymentStatus === "pending" &&
          item.snapToken
      );

      if (pending) {
        return res.status(200).json({
          message: "Transaksi full payment masih tersedia",
          data: {
            orderId: pending.orderId,
            snapToken: pending.snapToken,
            paymentUrl: pending.paymentUrl,
            amount: Number(pending.jumlah),
          },
        });
      }

      // Cegah transaksi DP atau full berjalan bersamaan
      const otherPending = transactions.some(
        (item) =>
          ["dp", "full"].includes(item.paymentStage) &&
          item.paymentStatus === "pending" &&
          item.snapToken
      );

      if (otherPending) {
        return res.status(400).json({
          message: "Masih ada transaksi pembayaran yang belum selesai",
        });
      }

      const amount = Number(booking.totalPrice);

      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({
          message: "Nominal pembayaran tidak valid",
        });
      }

      const orderId = `PETOPIA-${bookingId}-FULL-${Date.now()}`;

      const midtransResponse = await snap.createTransaction({
        transaction_details: {
          order_id: orderId,
          gross_amount: amount,
        },
      });

      const [payment] = await db
        .insert(bookingTransactionsTable)
        .values({
          bookingId,
          paymentStage: "full",
          jumlah: String(amount),
          orderId,
          snapToken: midtransResponse.token,
          paymentUrl: midtransResponse.redirect_url,
          paymentStatus: "pending",
        })
        .returning();

      return res.status(201).json({
        message: "Transaksi full payment berhasil dibuat",
        data: {
          id: payment.id,
          orderId,
          amount,
          snapToken: midtransResponse.token,
          paymentUrl: midtransResponse.redirect_url,
        },
      });
    } catch (error) {
      console.error("Create full payment error:", error);

      return res.status(500).json({
        message: "Gagal membuat pembayaran full",
      });
    }
  };

  // MELIHAT SEMUA TRANSAKSI PEMBAYARAN (ADMIN)
  viewAllPayments = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      // Hanya admin yang boleh melihat seluruh transaksi
      if (req.user.roleId !== 1) {
        return res.status(403).json({
          success: false,
          message: "Akses hanya untuk admin",
        });
      }

      const payments = await db
        .select()
        .from(bookingTransactionsTable)
        .orderBy(desc(bookingTransactionsTable.createdAt));

      return res.status(200).json({
        success: true,
        message: "Semua transaksi berhasil ditampilkan",
        data: payments,
      });
    } catch (error) {
      console.error("View all payments error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil semua transaksi",
      });
    }
  };
}

export default new PaymentController();
