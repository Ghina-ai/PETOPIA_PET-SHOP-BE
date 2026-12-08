import { Request, Response } from "express";
import { categoriesTable } from "../../config/schema";
import { db } from "../../config/db";

class CategoryController {
    static async viewCategories(req: Request, res: Response) {
        try {
            const categories = await db 
                .select({
                    id: categoriesTable.id,
                    name: categoriesTable.name,
                    description: categoriesTable.description,
                })
                .from(categoriesTable);

                return res.status(200).json({
                    success: true, 
                    message: "Berhasil mengambil data kategori",
                    data: categories,
                });
        } catch (error) {
            return res.status(500).json({
                success: false, 
                message: "Gagal mengambil data kategori",
            });
            
        }
    }
}

export default CategoryController;