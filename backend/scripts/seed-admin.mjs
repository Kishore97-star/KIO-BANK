import bcrypt from "bcrypt";
import pool from "../src/config/db.js";
import { generateAccountNumber } from "../src/utils/banking.js";

const ADMIN_EMAIL = "admin@kiobank.com";
const ADMIN_PASS = "Admin@KioBank2026!";

async function seedAdmin() {
    const conn = await pool.getConnection();
    try {
        const [existing] = await conn.execute(
            "SELECT id, role FROM users WHERE email = ? LIMIT 1",
            [ADMIN_EMAIL]
        );

        if (existing.length > 0) {
            if (existing[0].role !== "admin") {
                await conn.execute("UPDATE users SET role = 'admin', status = 'active' WHERE id = ?", [existing[0].id]);
            }
            console.log("Admin user already exists:", ADMIN_EMAIL);
            return;
        }

        await conn.beginTransaction();
        const hash = await bcrypt.hash(ADMIN_PASS, 12);

        const [res] = await conn.execute(
            `INSERT INTO users (full_name, email, phone, password_hash, role, status)
             VALUES (?, ?, ?, ?, 'admin', 'active')`,
            ["KIO BANK Admin", ADMIN_EMAIL, "9000000000", hash]
        );

        const accountNumber = await generateAccountNumber(conn);
        await conn.execute(
            `INSERT INTO bank_accounts (user_id, account_number, account_type, balance, currency, status)
             VALUES (?, ?, 'savings', 10000.00, 'INR', 'active')`,
            [res.insertId, accountNumber]
        );

        await conn.commit();
        console.log("Seeded admin user:", ADMIN_EMAIL, "with account:", accountNumber);
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
        await pool.end();
    }
}

seedAdmin().catch((err) => {
    console.error("Failed to seed admin:", err);
    process.exit(1);
});
