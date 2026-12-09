import dotenv from "dotenv";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import fs from "fs";
import path from "path";

dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  throw new Error("DATABASE_URL belum dikonfigurasi!");
}

const caPath = path.resolve(process.cwd(), "certs/ca (7).pem");

console.log("CA FILE CHECK:", {
  path: caPath,
  exists: fs.existsSync(caPath),
});

const ca = fs.readFileSync(caPath, "utf8");

console.log(
  "CA PEM CHECK:",
  ca.startsWith("-----BEGIN CERTIFICATE-----")
);

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: {
    ca,
    rejectUnauthorized: true,
  },
  max: 1,
});

export const db = drizzle(pool, { schema });
