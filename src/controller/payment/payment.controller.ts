import { Request, Response } from "express";
import { and, eq, desc, ne, gte, sql, inArray } from "drizzle-orm";
import snap from "../../config/midtrans";
import { bookingsTable, bookingTransactionsTable, ordersTable, orderItemsTable, productsTable, riwayatTransaksiTable, petsTable, groomingServicesTable, categoriesTable} from "../../config/schema";
import { AuthRequest } from "../../middleware/auth.middleware";
import { db } from "../../config/db";

type MidtransSnapResponse = {
  order_id: string;
  transaction_status: string;
  fraud_status?: string;
  gross_amount: string;
  status_code?: string;
  transaction_id?: string;
  payment_type?: string;
};

type MidtransSnapWithTransaction = typeof snap & {
  transaction: {
    notification: (
      payload: unknown
    ) => Promise<MidtransSnapResponse>;

    status: (
      orderId: string
    ) => Promise<MidtransSnapResponse>;
  };
};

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

      const pendingDP = transactions.find(
        (item) =>
          item.paymentStage === "dp" &&
          item.paymentStatus === "pending" &&
          item.snapToken
      );

      if (pendingDP) {
        return res.status(200).json({
          success: true,
          message: "Transaksi DP masih tersedia",
          data: {
            id: pendingDP.id,
            orderId: pendingDP.orderId,
            amount: Number(pendingDP.jumlah),
            snapToken: pendingDP.snapToken,
            paymentUrl: pendingDP.paymentUrl,
          },
        });
      }

  
     const pendingFull = transactions.some(
        (item) =>
          item.paymentStage === "full" &&
          item.paymentStatus === "success" &&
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
        success: true,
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

  //NOTIFIKASI
  handleNotification = async (req: Request, res: Response) => {
    console.log("WEBHOOK MASUK");

    try {
      const notification = req.body;
      const orderId = notification?.order_id;

      if (
        typeof orderId === "string" &&
        orderId.startsWith("payment_notif_test_")
      ) {
        return res.status(200).json({
          message: "Test notification berhasil diterima",
        });
      }

      if (!orderId) {
        return res.status(400).json({
          message: "Order ID tidak ditemukan",
        });
      }

      // VERIFIKASI KE MIDTRANS
      const midtransApi = snap as MidtransSnapWithTransaction;

      const statusResponse =
        await midtransApi.transaction.notification(notification);

      const verifiedOrderId = statusResponse.order_id;

      // TENTUKAN STATUS PEMBAYARAN
      let paymentStatus: "pending" | "success" | "failed";

      const transactionStatus = statusResponse.transaction_status;

      if (
        transactionStatus === "settlement" ||
        (
          transactionStatus === "capture" &&
          statusResponse.fraud_status === "accept"
        )
      ) {
        paymentStatus = "success";
      } else if (
        ["deny", "cancel", "expire"].includes(transactionStatus) ||
        (
          transactionStatus === "capture" &&
          statusResponse.fraud_status === "deny"
        )
      ) {
        paymentStatus = "failed";
      } else {
        paymentStatus = "pending";
      }

      if (verifiedOrderId.startsWith("PETOPIA-PRODUCT-")) {
        const [order] = await db
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.orderId, verifiedOrderId))
          .limit(1);

        if (!order) {
          return res.status(200).json({
            message: "Pesanan produk tidak ditemukan",
          });
        }

        // VALIDASI NOMINAL
        if (
          Number(statusResponse.gross_amount) !==
          Number(order.totalPrice)
        ) {
          return res.status(400).json({
            message: "Nominal pembayaran produk tidak sesuai",
          });
        }

        // CEK STATUS SEBELUM UPDATE
        if (order.paymentStatus === "success") {
          return res.status(200).json({
            message: "Pembayaran produk sudah berhasil diproses",
            data: {
              orderId: verifiedOrderId,
              paymentStatus: "success",
            },
          });
        }

        // JIKA BELUM BERHASIL, UPDATE STATUS
        if (paymentStatus !== "success") {
          await db
            .update(ordersTable)
            .set({
              paymentStatus,
            })
            .where(eq(ordersTable.id, order.id));

          return res.status(200).json({
            message: "Status pembayaran produk berhasil diperbarui",
            data: {
              orderId: verifiedOrderId,
              paymentStatus,
            },
          });
        }

        // PEMBAYARAN SUCCESS
        await db.transaction(async (tx) => {
          const [updatedOrder] = await tx
            .update(ordersTable)
            .set({
              paymentStatus: "success",
              orderStatus: "processing",
              transactionId: statusResponse.transaction_id ?? null,
              paymentMethod: statusResponse.payment_type ?? null,
              paidAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(ordersTable.id, order.id),
                ne(ordersTable.paymentStatus, "success")
              )
            )
            .returning();

          // Jika sudah diproses webhook sebelumnya
          if (!updatedOrder) {
            return;
          }

          // AMBIL DETAIL PRODUK
          const items = await tx
            .select()
            .from(orderItemsTable)
            .where(eq(orderItemsTable.orderId, order.id));

          if (items.length === 0) {
            throw new Error("Detail produk pesanan tidak ditemukan");
          }

          // KURANGI STOK PRODUK
          for (const item of items) {
            if (item.productId === null) {
              throw new Error(
                `Produk ${item.productName} sudah tidak tersedia`
              );
            }

            const [updatedProduct] = await tx
              .update(productsTable)
              .set({
                stock: sql`${productsTable.stock} - ${item.quantity}`,
              })
              .where(
                and(
                  eq(productsTable.id, item.productId),
                  gte(productsTable.stock, item.quantity)
                )
              )
              .returning({
                id: productsTable.id,
              });

            if (!updatedProduct) {
              throw new Error(
                `Stok produk ${item.productName} tidak mencukupi`
              );
            }
          }

          // SIMPAN KE RIWAYAT TRANSAKSI USER
          await tx.insert(riwayatTransaksiTable).values({
            userId: order.userId,
            productDetails: JSON.stringify(items),
            totalPrice: String(order.totalPrice),
            transactionId: statusResponse.transaction_id,
            paymentMethod: statusResponse.payment_type,
            paymentUrl: order.paymentUrl,
            paymentStatus: "success",
            paidAt: new Date(),
            orderId: order.orderId,
            snapToken: order.snapToken,
          });
        });

        console.log("PEMBAYARAN PRODUK BERHASIL");

        return res.status(200).json({
          message: "Pembayaran produk berhasil diproses",
          data: {
            orderId: verifiedOrderId,
            paymentStatus: "success",
          },
        });
      }

      const [payment] = await db
        .select()
        .from(bookingTransactionsTable)
        .where(
          eq(bookingTransactionsTable.orderId, verifiedOrderId)
        )
        .limit(1);

      if (!payment) {
        return res.status(200).json({
          message: "Transaksi Petopia tidak ditemukan",
        });
      }

      if (
        Number(statusResponse.gross_amount) !==
        Number(payment.jumlah)
      ) {
        return res.status(400).json({
          message: "Nominal pembayaran tidak sesuai",
        });
      }

      if (payment.paymentStatus === "success") {
        return res.status(200).json({
          message: "Pembayaran sudah berhasil",
          data: {
            orderId: verifiedOrderId,
            paymentStatus: "success",
          },
        });
      }

      await db
        .update(bookingTransactionsTable)
        .set({
          transactionId:
            statusResponse.transaction_id ?? payment.transactionId,

          paymentMethod:
            statusResponse.payment_type ?? payment.paymentMethod,

          paymentStatus,

          paidAt:
            paymentStatus === "success"
              ? new Date()
              : payment.paidAt,

          updatedAt: new Date(),
        })
        .where(eq(bookingTransactionsTable.id, payment.id));

      console.log("PEMBAYARAN GROOMING BERHASIL DIPROSES");

      return res.status(200).json({
        message: "Notifikasi pembayaran berhasil diproses",
        data: {
          orderId: verifiedOrderId,
          paymentStatus,
          paymentStage: payment.paymentStage,
        },
      });

    } catch (error) {
      console.error("MIDTRANS NOTIFICATION ERROR:", error);

      return res.status(500).json({
        message: "Gagal memverifikasi atau memproses notifikasi pembayaran",
        error: error instanceof Error ? error.message : error,
      });
    }
  };
 
  // MELIHAT RIWAYAT PEMBAYARAN
  
  // MELIHAT RIWAYAT PEMBAYARAN
  viewPayment = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      const userId = req.user.id;
      const roleId = req.user.roleId;
      const bookingId = Number(req.params.bookingId);

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID booking tidak valid",
        });
      }

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(eq(bookingsTable.id, bookingId))
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          success: false,
          message: "Booking tidak ditemukan",
        });
      }

      if (roleId !== 1 && booking.userId !== userId) {
        return res.status(403).json({
          success: false,
          message: "Tidak memiliki akses ke pembayaran ini",
        });
      }

      const payments = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.bookingId, bookingId))
        .orderBy(desc(bookingTransactionsTable.createdAt));

      const midtransApi = snap as MidtransSnapWithTransaction;

      // CEK STATUS TRANSAKSI PENDING LANGSUNG KE MIDTRANS
      for (const payment of payments) {
        if (payment.paymentStatus !== "pending") {
          continue;
        }

        try {
          const statusResponse =
            await midtransApi.transaction.status(String(payment.orderId));

          // VALIDASI NOMINAL
          if (
            Number(statusResponse.gross_amount) !==
            Number(payment.jumlah)
          ) {
            console.error(
              "Nominal pembayaran tidak sesuai:",
              payment.orderId
            );
            continue;
          }

          const transactionStatus =
            statusResponse.transaction_status;

          let paymentStatus: "pending" | "success" | "failed" =
            "pending";

          if (
            transactionStatus === "settlement" ||
            (
              transactionStatus === "capture" &&
              statusResponse.fraud_status === "accept"
            )
          ) {
            paymentStatus = "success";
          } else if (
            ["deny", "cancel", "expire"].includes(transactionStatus) ||
            (
              transactionStatus === "capture" &&
              statusResponse.fraud_status === "deny"
            )
          ) {
            paymentStatus = "failed";
          }

          await db
            .update(bookingTransactionsTable)
            .set({
              transactionId:
                statusResponse.transaction_id ??
                payment.transactionId,

              paymentMethod:
                statusResponse.payment_type ??
                payment.paymentMethod,

              paymentStatus,

              paidAt:
                paymentStatus === "success"
                  ? new Date()
                  : payment.paidAt,

              updatedAt: new Date(),
            })
            .where(
              eq(bookingTransactionsTable.id, payment.id)
            );

        } catch (midtransError) {
          console.error(
            `Gagal mengecek status ${payment.orderId}:`,
            midtransError
          );
        }
      }

      // AMBIL ULANG DATA SETELAH STATUS DIPERBARUI
      const updatedPayments = await db
        .select()
        .from(bookingTransactionsTable)
        .where(eq(bookingTransactionsTable.bookingId, bookingId))
        .orderBy(desc(bookingTransactionsTable.createdAt));

      return res.status(200).json({
        success: true,
        message: "Riwayat pembayaran berhasil diambil",
        data: updatedPayments,
      });

    } catch (error) {
      console.error("View payment error:", error);

      return res.status(500).json({
        success: false,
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
          item.paymentStatus === "success" &&
          item.snapToken
      );

      if (pending) {
      return res.status(200).json({
        success: true,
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
        success: true,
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


  viewUserTransactions = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,

          message: "User belum login",
        });
      }

      const userId = req.user.id;

      const orders = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.userId, userId));

      const groomingPayments = await db
        .select({
          id: bookingTransactionsTable.id,
          bookingId: bookingTransactionsTable.bookingId,
          paymentStage: bookingTransactionsTable.paymentStage,
          amount: bookingTransactionsTable.jumlah,
          orderId: bookingTransactionsTable.orderId,
          paymentStatus: bookingTransactionsTable.paymentStatus,
          transactionId: bookingTransactionsTable.transactionId,
          paymentMethod: bookingTransactionsTable.paymentMethod,
          paidAt: bookingTransactionsTable.paidAt,
          createdAt: bookingTransactionsTable.createdAt,
          bookingDate: bookingsTable.bookingDate,
          petName: petsTable.name,
          petImage: petsTable.image,
          serviceName: groomingServicesTable.name,
        })
        .from(bookingTransactionsTable)
        .innerJoin(
          bookingsTable,
          eq(bookingTransactionsTable.bookingId, bookingsTable.id)
        )
        .leftJoin(
          petsTable,
          eq(bookingsTable.petId, petsTable.id)
        )
        .leftJoin(
          groomingServicesTable,
          eq(bookingsTable.layanan, groomingServicesTable.id)
        )
        .where(eq(bookingsTable.userId, userId));

      const orderIds = orders.map((order) => order.id);
      const orderItems = orderIds.length > 0
      ? await db
          .select({
            id: orderItemsTable.id,
            orderId: orderItemsTable.orderId,
            productId: orderItemsTable.productId,
            productName: orderItemsTable.productName,
            quantity: orderItemsTable.quantity,
            price: orderItemsTable.price,
            productImage: productsTable.image,
            description: productsTable.description,
            categoryName: categoriesTable.name,
          })
          .from(orderItemsTable)
          .leftJoin(
            productsTable,
            eq(orderItemsTable.productId, productsTable.id)
          )
          .leftJoin(
            categoriesTable,
            eq(productsTable.categoryId, categoriesTable.id)
          )
          .where(inArray(orderItemsTable.orderId, orderIds))
      : [];

      const productTransactions = orders.map((order) => {
        const items = orderItems.filter(
          (item) => item.orderId === order.id
        );

        return {
          id: `product-${order.id}`,
          transactionType: "product",
          title: "Product Purchase",
          description: items.map((item) => `${item.productName} (${item.quantity})`).join(", "),          
          amount: Number(order.totalPrice),
          paymentStatus: order.paymentStatus,
          paymentStage: "full",
          orderId: order.orderId,
          transactionId: order.transactionId,
          paymentMethod: order.paymentMethod,
          paidAt: order.paidAt,
          createdAt: order.createdAt,
          items,
        };
      });

      const groomingTransactions = groomingPayments.map((payment) => ({
        id: `grooming-${payment.id}`,
        transactionType: "grooming",
        title: payment.serviceName ?? "Grooming",
        description: payment.petName ?? "Pet",
        amount: Number(payment.amount),
        paymentStatus: payment.paymentStatus,
        paymentStage: payment.paymentStage,
        orderId: payment.orderId,
        transactionId: payment.transactionId,
        paymentMethod: payment.paymentMethod,
        paidAt: payment.paidAt,
        createdAt: payment.createdAt,
        bookingId: payment.bookingId,
        bookingDate: payment.bookingDate,
        petName: payment.petName,
        petImage: payment.petImage,
      }));

      const transactions = [
        ...productTransactions,
        ...groomingTransactions,
      ].sort((a, b) => {
        const dateA = new Date( a.paidAt ?? a.createdAt ?? 0).getTime();
        const dateB = new Date( b.paidAt ?? b.createdAt ?? 0).getTime();
        return dateB - dateA});
      return res.status(200).json({
        success: true,
        message: "Riwayat transaksi berhasil diambil",
        data: transactions,
      });
    } catch (error) {
      console.error("View user transactions error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil riwayat transaksi",
      });
    }
  };
}

export default new PaymentController();
