// app/api/_db.ts
import mysql from "mysql2/promise";

let pool: mysql.Pool | null = null;

export function getDbPool() {
  if (!pool) {
    if (!process.env.DB_HOST) throw new Error("Missing DB_HOST");
    if (!process.env.DB_USER) throw new Error("Missing DB_USER");
    if (!process.env.DB_PASSWORD) throw new Error("Missing DB_PASSWORD");
    if (!process.env.DB_NAME) throw new Error("Missing DB_NAME");

    pool = mysql.createPool({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 3306),
      database: process.env.DB_NAME, // <- singleplanet
      waitForConnections: true,
      connectionLimit: 10,
    });
  }

  return pool;
}