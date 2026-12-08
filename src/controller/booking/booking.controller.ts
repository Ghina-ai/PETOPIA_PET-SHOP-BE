import { Request, Response } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../config/db";
import { bookingsTable, petsTable, groomingServicesTable, usersTable, rolesTable,} from "../../config/schema";
import { AuthRequest } from "../../middleware/auth.middleware";

class BookingGrooming {
  // CREATE BOOKING 
  createBooking = async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.id;
      const { petId, layanan, bookingDate, notes } = req.body;

      if (!petId || !layanan || !bookingDate ) {
        return res.status(400).json({
          success: false,
          message: "Data booking belum lengkap",
        });
      }

      const [pet] = await db
        .select()
        .from(petsTable)
        .where(
          and(eq(petsTable.id, Number(petId)), eq(petsTable.userId, userId)),
        )
        .limit(1);

      if (!pet) {
        return res.status(404).json({
          success: false,
          message: "Hewan peliharaan tidak ditemukan",
        });
      }

      const [service] = await db
        .select()
        .from(groomingServicesTable)
        .where(eq(groomingServicesTable.id, Number(layanan)))
        .limit(1);

      if (!service || service.status !== "available") {
        return res.status(404).json({
          success: false,
          message: "Layanan grooming tidak tersedia",
        });
      }

      const date = new Date(bookingDate);

      if (isNaN(date.getTime()) || date <= new Date()) {
        return res.status(400).json({
          success: false,
          message: "Tanggal booking harus valid dan di masa mendatang",
        });
      }

      const [booking] = await db
        .insert(bookingsTable)
        .values({
          userId,
          petId: Number(petId),
          layanan: Number(layanan),
          totalPrice: service.price,
          bookingDate: date,
          notes: notes || null,
        })
        .returning();

      return res.status(201).json({
        success: true,
        message: "Booking berhasil dibuat",
        data: booking,
      });
    } catch (error: any) {
      console.error("Create booking error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal membuat booking",
        error: error.message,
      });
    }
  };

  // VIEW BOOKING 
  viewBooking = async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.id;

      const bookings = await db
        .select({
          id: bookingsTable.id,
          userId: bookingsTable.userId,
          petId: bookingsTable.petId,
          layanan: bookingsTable.layanan,
          totalPrice: bookingsTable.totalPrice,
          bookingDate: bookingsTable.bookingDate,
          notes: bookingsTable.notes,
          status: bookingsTable.status,
          employeeId: bookingsTable.employeeId,
          createdAt: bookingsTable.createdAt,
          petName: petsTable.name,
          serviceName: groomingServicesTable.name,
          serviceImage: groomingServicesTable.image,
        })
        .from(bookingsTable)
        .leftJoin(petsTable, eq(bookingsTable.petId, petsTable.id))
        .leftJoin(
          groomingServicesTable,
          eq(bookingsTable.layanan, groomingServicesTable.id),
        )
        .where(eq(bookingsTable.userId, userId))
        .orderBy(desc(bookingsTable.createdAt));

      return res.status(200).json({
        success: true,
        message: "Data booking berhasil ditampilkan",
        data: bookings,
      });
    } catch (error: any) {
      console.error("View booking error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil data booking",
      });
    }
  };

  // CANCEL BOOKING 
  cancelBooking = async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.id;
      const bookingId = Number(req.params.id);

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID booking tidak valid",
        });
      }

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.userId, userId),
          ),
        )
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          success: false,
          message: "Booking tidak ditemukan",
        });
      }

      if (!["pending", "confirmed"].includes(booking.status)) {
        return res.status(400).json({
          success: false,
          message: "Booking tidak bisa dibatalkan",
        });
      }

      const [cancelledBooking] = await db
        .update(bookingsTable)
        .set({
          status: "cancelled",
          updatedAt: new Date(),
        })
        .where(eq(bookingsTable.id, bookingId))
        .returning();

      return res.status(200).json({
        success: true,
        message: "Booking berhasil dibatalkan",
        data: cancelledBooking,
      });
    } catch (error: any) {
      console.error("Cancel booking error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal membatalkan booking",
      });
    }
  };
  
  // VIEW ALL BOOKING
  viewAllBooking = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      if (req.user.roleId !== 1) {
        return res.status(403).json({
          success: false,
          message: "Akses hanya untuk admin",
        });
      }

      // Alias users untuk mengambil data karyawan
      const employeeTable = alias(usersTable, "employee");

      const bookings = await db
        .select({
          id: bookingsTable.id,
          userId: bookingsTable.userId,

          // Data pemilik booking
          username: usersTable.username,

          // Data hewan
          petName: petsTable.name,
          petType: petsTable.type,
          petBreed: petsTable.breed,

          // Data layanan grooming
          serviceName: groomingServicesTable.name,
          serviceImage: groomingServicesTable.image,
          serviceDescription: groomingServicesTable.description,
          serviceTreatments: groomingServicesTable.treatments,

          // Data booking
          totalPrice: bookingsTable.totalPrice,
          bookingDate: bookingsTable.bookingDate,
          notes: bookingsTable.notes,
          status: bookingsTable.status,

          // Data karyawan
          employeeId: bookingsTable.employeeId,
          employeeName: employeeTable.username,

          createdAt: bookingsTable.createdAt,
        })
        .from(bookingsTable)
        .leftJoin(
          usersTable,
          eq(bookingsTable.userId, usersTable.id),
        )
        .leftJoin(
          employeeTable,
          eq(bookingsTable.employeeId, employeeTable.id),
        )
        .leftJoin(
          petsTable,
          eq(bookingsTable.petId, petsTable.id),
        )
        .leftJoin(
          groomingServicesTable,
          eq(bookingsTable.layanan, groomingServicesTable.id),
        )
        .orderBy(desc(bookingsTable.createdAt));

      return res.status(200).json({
        success: true,
        message: "Semua booking berhasil ditampilkan",
        data: bookings,
      });
    } catch (error: any) {
      console.error("View all booking error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil semua data booking",
      });
    }
  };

 // VIEW DAFTAR KARYAWAN (ADMIN)
  viewEmployees = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      if (req.user.roleId !== 1) {
        return res.status(403).json({
          success: false,
          message: "Akses hanya untuk admin",
        });
      }

      const bookingId = Number(req.query.bookingId);

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          success: false,
          message: "ID booking tidak valid",
        });
      }

      // Ambil tanggal booking yang sedang dibuka
      const [currentBooking] = await db
        .select({
          id: bookingsTable.id,
          bookingDate: bookingsTable.bookingDate,
        })
        .from(bookingsTable)
        .where(eq(bookingsTable.id, bookingId))
        .limit(1);

      if (!currentBooking) {
        return res.status(404).json({
          success: false,
          message: "Booking tidak ditemukan",
        });
      }

      const targetDate = getDateKey(currentBooking.bookingDate);

      // Ambil semua karyawan
      const employees = await db
        .select({
          id: usersTable.id,
          username: usersTable.username,
          email: usersTable.email,
          image: usersTable.image,
        })
        .from(usersTable)
        .innerJoin(
          rolesTable,
          eq(usersTable.roleId, rolesTable.id),
        )
        .where(eq(rolesTable.title, "karyawan"));

      // Ambil booking aktif pada tanggal yang sama
      const assignedBookings = await db
        .select({
          employeeId: bookingsTable.employeeId,
          bookingDate: bookingsTable.bookingDate,
        })
        .from(bookingsTable)
        .where(
          and(
            inArray(bookingsTable.status, ["confirmed", "processing"]),
          ),
        );

      // Karyawan yang sudah ditugaskan pada tanggal tersebut
      const assignedEmployeeIds = new Set(
        assignedBookings
          .filter(
            (booking) =>
              booking.employeeId !== null &&
              getDateKey(booking.bookingDate) === targetDate,
          )
          .map((booking) => booking.employeeId),
      );

      const employeeData = employees.map((employee) => ({
        ...employee,
        hasTaskToday: assignedEmployeeIds.has(employee.id),
      }));

      return res.status(200).json({
        success: true,
        message: "Daftar karyawan berhasil diambil",
        data: employeeData,
      });
    } catch (error: any) {
      console.error("View employees error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil daftar karyawan",
      });
    }
  };

  // CONFIRM BOOKING 
  confirmBooking = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      if (req.user.roleId !== 1) {
        return res.status(403).json({
          success: false,
          message: "Akses hanya untuk admin",
        });
      }
      const bookingId = Number(req.params.id);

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

      if (booking.status !== "pending") {
        return res.status(400).json({
          success: false,
          message: "Hanya booking pending yang bisa dikonfirmasi",
        });
      }

      const [confirmedBooking] = await db
        .update(bookingsTable)
        .set({
          status: "confirmed",
          updatedAt: new Date(),
        })
        .where(eq(bookingsTable.id, bookingId))
        .returning();

      return res.status(200).json({
        success: true,
        message: "Booking berhasil dikonfirmasi",
        data: confirmedBooking,
      });
    } catch (error: any) {
      console.error("Confirm booking error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengonfirmasi booking",
      });
    }
  };

  // ASSIGN EMPLOYEE
  assignEmployee = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      if (req.user.roleId !== 1) {
        return res.status(403).json({
          success: false,
          message: "Akses hanya untuk admin",
        });
      }

      const bookingId = Number(req.params.id);
      const employeeId = Number(req.body.employeeId);

      if (
        !Number.isInteger(bookingId) ||
        bookingId <= 0 ||
        !Number.isInteger(employeeId) ||
        employeeId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "ID booking atau ID karyawan tidak valid",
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

      if (booking.status !== "confirmed") {
        return res.status(400).json({
          success: false,
          message: "Booking harus dikonfirmasi sebelum memilih karyawan",
        });
      }

      const [employee] = await db
        .select({
          id: usersTable.id,
          roleName: rolesTable.title,
        })
        .from(usersTable)
        .leftJoin(
          rolesTable,
          eq(usersTable.roleId, rolesTable.id),
        )
        .where(eq(usersTable.id, employeeId))
        .limit(1);

      if (!employee || employee.roleName !== "karyawan") {
        return res.status(404).json({
          success: false,
          message: "Akun karyawan tidak ditemukan",
        });
      }

      // Cek booking aktif milik karyawan tersebut
      const existingBookings = await db
        .select({
          id: bookingsTable.id,
          bookingDate: bookingsTable.bookingDate,
        })
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.employeeId, employeeId),
            inArray(bookingsTable.status, ["confirmed", "processing"]),
          ),
        );

      const targetDate = getDateKey(booking.bookingDate);

      const hasConflict = existingBookings.some(
        (existing) =>
          existing.id !== bookingId &&
          getDateKey(existing.bookingDate) === targetDate,
      );

      if (hasConflict) {
        return res.status(400).json({
          success: false,
          message: "Karyawan sudah ditugaskan pada tanggal tersebut",
        });
      }

      const [assignedBooking] = await db
        .update(bookingsTable)
        .set({
          employeeId,
          updatedAt: new Date(),
        })
        .where(eq(bookingsTable.id, bookingId))
        .returning();

      return res.status(200).json({
        success: true,
        message: "Karyawan berhasil ditugaskan",
        data: assignedBooking,
      });
    } catch (error: any) {
      console.error("Assign employee error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal memilih karyawan",
      });
    }
  };

  //VIEW
  viewEmployeeBooking = async (req: Request, res: Response) => {
    try {
      const user = (req as AuthRequest).user;

      // Pastikan hanya karyawan yang bisa mengakses
      if (!user || user.roleId !== 2) {
        return res.status(403).json({
          message: "Akses hanya untuk karyawan",
        });
      }

      // Ambil booking yang ditugaskan kepada karyawan yang login
      const bookings = await db
        .select({
          id: bookingsTable.id,
          userId: bookingsTable.userId,
          employeeId: bookingsTable.employeeId,
          petId: bookingsTable.petId,
          layanan: bookingsTable.layanan,

          totalPrice: bookingsTable.totalPrice,
          bookingDate: bookingsTable.bookingDate,
          notes: bookingsTable.notes,
          employeeNotes: bookingsTable.employeeNotes,
          status: bookingsTable.status,
          createdAt: bookingsTable.createdAt,

          // Data pemilik hewan
          ownerName: usersTable.username,

          // Data hewan
          petName: petsTable.name,
          petType: petsTable.type,
          petBreed: petsTable.breed,
          petImage: petsTable.image,

          // Data layanan grooming
          serviceName: groomingServicesTable.name,
          serviceImage: groomingServicesTable.image,
          serviceDescription: groomingServicesTable.description,
        })
        .from(bookingsTable)
        .leftJoin(
          usersTable,
          eq(bookingsTable.userId, usersTable.id)
        )
        .leftJoin(
          petsTable,
          eq(bookingsTable.petId, petsTable.id)
        )
        .leftJoin(
          groomingServicesTable,
          eq(bookingsTable.layanan, groomingServicesTable.id)
        )
        .where(
          and(
            eq(bookingsTable.employeeId, user.id),
            inArray(bookingsTable.status, [
              "confirmed",
              "processing",
              "completed",
            ])
          )
        )
        .orderBy(desc(bookingsTable.bookingDate));

      return res.status(200).json({
        message: "Berhasil mengambil daftar tugas karyawan",
        data: bookings,
      });
    } catch (error) {
      console.error("View employee booking error:", error);

      return res.status(500).json({
        message: "Gagal mengambil daftar tugas karyawan",
        error:
          error instanceof Error ? error.message : "Terjadi kesalahan",
      });
    }
  };

  //UPDATE
  updateEmployeeBookingStatus = async (req: Request, res: Response) => {
    try {
      const user = (req as AuthRequest).user;
      const bookingId = Number(req.params.id);
      const { status, employeeNotes } = req.body;

      if (!user || Number(user.roleId) !== 2) {
        return res.status(403).json({
          message: "Akses hanya untuk karyawan",
        });
      }

      if (!Number.isInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({
          message: "ID booking tidak valid",
        });
      }

      if (!["processing", "completed"].includes(status)) {
        return res.status(400).json({
          message: "Status booking tidak valid",
        });
      }

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.employeeId, user.id)
          )
        )
        .limit(1);

      if (!booking) {
        return res.status(404).json({
          message: "Booking tidak ditemukan atau bukan tugas kamu",
        });
      }

      if (
        status === "processing" &&
        booking.status !== "confirmed"
      ) {
        return res.status(400).json({
          message: "Booking hanya bisa diterima jika statusnya confirmed",
        });
      }

      if (
        status === "completed" &&
        booking.status !== "processing"
      ) {
        return res.status(400).json({
          message: "Booking harus berstatus processing sebelum diselesaikan",
        });
      }

      const [updatedBooking] = await db
      .update(bookingsTable)
      .set({
        status,
        updatedAt: new Date(),
        ...(status === "completed"
          ? { employeeNotes: employeeNotes?.trim() || null }
          : {}),
      })
      .where(eq(bookingsTable.id, bookingId))
      .returning();

      return res.status(200).json({
        message:
          status === "processing"
            ? "Hewan berhasil diterima"
            : "Grooming berhasil diselesaikan",
        data: updatedBooking,
      });
    } catch (error) {
      console.error("Update employee booking status error:", error);

      return res.status(500).json({
        message: "Gagal mengubah status booking",
      });
    }
  };

  viewGroomingHistory = async (req: AuthRequest, res: Response) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: "User belum login",
        });
      }

      const history = await db
        .select({
          id: bookingsTable.id,
          petId: bookingsTable.petId,
          layanan: bookingsTable.layanan,
          totalPrice: bookingsTable.totalPrice,
          bookingDate: bookingsTable.bookingDate,
          notes: bookingsTable.notes,
          employeeNotes: bookingsTable.employeeNotes,
          status: bookingsTable.status,
          createdAt: bookingsTable.createdAt,
          petName: petsTable.name,
          petType: petsTable.type,
          petBreed: petsTable.breed,
          petImage: petsTable.image,
          serviceName: groomingServicesTable.name,
          serviceImage: groomingServicesTable.image,
          serviceDescription: groomingServicesTable.description,
        })
        .from(bookingsTable)
        .leftJoin(
          petsTable,
          eq(bookingsTable.petId, petsTable.id)
        )
        .leftJoin(
          groomingServicesTable,
          eq(bookingsTable.layanan, groomingServicesTable.id)
        )
        .where(
          and(
            eq(bookingsTable.userId, req.user.id),
            eq(bookingsTable.status, "completed")
          )
        )
        .orderBy(desc(bookingsTable.updatedAt));

      return res.status(200).json({
        success: true,
        message: "Grooming history berhasil diambil",
        data: history,
      });
    } catch (error) {
      console.error("View grooming history error:", error);

      return res.status(500).json({
        success: false,
        message: "Gagal mengambil grooming history",
      });
    }
  };  
}

const getDateKey = (date: Date | string) => {
  const value = new Date(date);

  return `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
};

export default new BookingGrooming();
