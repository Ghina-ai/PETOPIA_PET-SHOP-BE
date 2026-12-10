import { Response } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import snap from "../../config/midtrans";
import { productsTable,ordersTable,orderItemsTable} from "../../config/schema";
import { AuthRequest } from "../../middleware/auth.middleware";
import { db } from "../../config/db";

class OrderController {
  // CHECKOUT PRODUK
  createCheckout = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      const userId = req.user.id;
      const { items } = req.body;

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Keranjang produk kosong",
        });
      }

      // VALIDASI PRODUK DAN QUANTITY
      const quantityMap = new Map<number, number>();

      for (const item of items) {
        const productId = Number(item.productId);
        const quantity = Number(item.quantity);

        if (
          !Number.isInteger(productId) ||
          productId <= 0 ||
          !Number.isInteger(quantity) ||
          quantity <= 0
        ) {
          return res.status(400).json({
            success: false,
            message: "Data produk atau jumlah tidak valid",
          });
        }

        quantityMap.set(
          productId,
          (quantityMap.get(productId) ?? 0) + quantity
        );
      }

      const productIds = [...quantityMap.keys()];

      // AMBIL PRODUK DARI DATABASE
      const products = await db
        .select()
        .from(productsTable)
        .where(
          and(
            inArray(productsTable.id, productIds),
            eq(productsTable.status, "published")
          )
        );

      if (products.length !== productIds.length) {
        return res.status(400).json({
          success: false,
          message: "Ada produk yang tidak ditemukan atau tidak tersedia",
        });
      }

      // HITUNG TOTAL HARGA
      let totalPrice = 0;

      const productDetails = products.map((product) => {
        const quantity = quantityMap.get(product.id)!;
        const price = Number(product.price);

        if (product.stock < quantity) {
          throw new Error(
            `Stok produk ${product.name} tidak mencukupi`
          );
        }

        if (!Number.isFinite(price) || price <= 0) {
          throw new Error(
            `Harga produk ${product.name} tidak valid`
          );
        }

        const subtotal = price * quantity;
        totalPrice += subtotal;

        return {
          productId: product.id,
          productName: product.name,
          productImage: product.image,
          price,
          quantity,
          subtotal,
        };
      });

      const amount = Math.round(totalPrice);

      if (!Number.isSafeInteger(amount) || amount <= 0) {
        return res.status(400).json({
          success: false,
          message: "Total pembayaran tidak valid",
        });
      }

      // BUAT ORDER ID
      const orderId = `PETOPIA-PRODUCT-${userId}-${Date.now()}`;

      // BUAT TRANSAKSI MIDTRANS
      const midtransResponse = await snap.createTransaction({
        transaction_details: {
          order_id: orderId,
          gross_amount: amount,
        },
      });

      // SIMPAN PESANAN DAN DETAIL PRODUK
      const newOrder = await db.transaction(async (tx) => {
        const [order] = await tx
          .insert(ordersTable)
          .values({
            userId,
            totalPrice: String(amount),
            orderStatus: "pending",
            orderId,
            snapToken: midtransResponse.token,
            paymentUrl: midtransResponse.redirect_url,
            paymentStatus: "pending",
          })
          .returning();

        await tx.insert(orderItemsTable).values(
          productDetails.map((product) => ({
            orderId: order.id,
            productId: product.productId,
            productName: product.productName,
            productImage: product.productImage,
            price: String(product.price),
            quantity: product.quantity,
            subtotal: String(product.subtotal),
          }))
        );

        return order;
      });

      return res.status(201).json({
        success: true,
        message: "Checkout berhasil dibuat",
        data: {
          orderDatabaseId: newOrder.id,
          orderId: newOrder.orderId,
          amount,
          snapToken: newOrder.snapToken,
          paymentUrl: newOrder.paymentUrl,
          paymentStatus: newOrder.paymentStatus,
          orderStatus: newOrder.orderStatus,
          products: productDetails,
        },
      });
    } catch (error) {
      console.error("Create product checkout error:", error);

      const message =
        error instanceof Error ? error.message : "";

      if (
        message.startsWith("Stok produk") ||
        message.startsWith("Harga produk")
      ) {
        return res.status(400).json({
          success: false,
          message,
        });
      }

      return res.status(500).json({
        success: false,
        message: "Gagal membuat checkout produk",
        error: message,
      });
    }
  };

  // MELIHAT DAFTAR PESANAN USER
  
  // MELIHAT DAFTAR PESANAN USER + CEK STATUS MIDTRANS
  viewOrders = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      // Tipe response dari Midtrans
      type MidtransStatusResponse = {
        order_id: string;
        transaction_status: string;
        fraud_status?: string;
        gross_amount: string;
        transaction_id?: string;
        payment_type?: string;
      };

      const midtransApi = snap as typeof snap & {
        transaction: {
          status: (
            orderId: string
          ) => Promise<MidtransStatusResponse>;
        };
      };

      // Ambil pesanan milik user
      let orders = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.userId, req.user.id))
        .orderBy(desc(ordersTable.createdAt));

      if (orders.length === 0) {
        return res.status(200).json({
          success: true,
          message: "Belum ada pesanan",
          data: [],
        });
      }

      // CEK STATUS PEMBAYARAN KE MIDTRANS
      for (const order of orders) {
        if (order.paymentStatus !== "pending" || !order.orderId) {
          continue;
        }

        try {
          const payment = await midtransApi.transaction.status(
            String(order.orderId)
          );

          // Pastikan nominal sesuai dengan pesanan
          if (
            Number(payment.gross_amount) !==
            Number(order.totalPrice)
          ) {
            continue;
          }

          let paymentStatus: "pending" |  "success" | "failed" = "pending";

          if (
            payment.transaction_status === "settlement" ||
            (payment.transaction_status === "capture" &&
              payment.fraud_status === "accept")
          ) {
            paymentStatus = "success";
          } else if (
            payment.transaction_status === "deny" ||
            payment.transaction_status === "cancel" ||
            payment.transaction_status === "expire" ||
            (payment.transaction_status === "capture" &&
              payment.fraud_status === "deny")
          ) {
            paymentStatus = "failed";
          }

          // Update database jika status berubah
          if (paymentStatus !== "pending") {
            await db
              .update(ordersTable)
              .set({
                paymentStatus,
                ...(paymentStatus === "success"
                  ? {
                      orderStatus: "processing",
                      transactionId: payment.transaction_id ?? null,
                      paymentMethod: payment.payment_type ?? null,
                      paidAt: new Date(),
                    }
                  : {}),
                updatedAt: new Date(),
              })
              .where(eq(ordersTable.id, order.id));
          }
        } catch (midtransError) {
          console.error(
            `Gagal cek status Midtrans order ${order.orderId}:`,
            midtransError
          );
        }
      }

      // Ambil ulang pesanan setelah update
      orders = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.userId, req.user.id))
        .orderBy(desc(ordersTable.createdAt));

      const orderIds = orders.map((order) => order.id);

      const orderItems = await db
        .select()
        .from(orderItemsTable)
        .where(inArray(orderItemsTable.orderId, orderIds));

      const result = orders.map((order) => ({
        ...order,
        items: orderItems.filter(
          (item) => item.orderId === order.id
        ),
      }));

      return res.status(200).json({
        success: true,
        message: "Daftar pesanan berhasil diambil",
        data: result,
      });
    } catch (error) {
      console.error("View orders error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil daftar pesanan",
      });
    }
  };

}

export default new OrderController();
