import bcrypt from "bcrypt";
import pool from "../src/config/db.js";

async function migrate() {
    const conn = await pool.getConnection();
    try {
        const [cols] = await conn.query(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'pin_hash'`
        );
        if (cols.length === 0) {
            await conn.query("ALTER TABLE users ADD COLUMN pin_hash VARCHAR(255) NULL AFTER status");
        }

        await conn.query(`
            CREATE TABLE IF NOT EXISTS cards (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                user_id BIGINT UNSIGNED NOT NULL,
                account_id BIGINT UNSIGNED NOT NULL,
                card_type ENUM('debit', 'credit') NOT NULL,
                card_variant VARCHAR(60) NOT NULL DEFAULT 'Classic Blue',
                card_number CHAR(16) NOT NULL UNIQUE,
                expiry_date CHAR(5) NOT NULL,
                credit_limit DECIMAL(15,2) NOT NULL DEFAULT 0.00,
                status ENUM('active', 'blocked') NOT NULL DEFAULT 'active',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT fk_card_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
                CONSTRAINT fk_card_account FOREIGN KEY (account_id) REFERENCES bank_accounts(id) ON DELETE RESTRICT
            ) ENGINE=InnoDB
        `);

        await conn.query(`
            CREATE TABLE IF NOT EXISTS loans (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                user_id BIGINT UNSIGNED NOT NULL,
                account_id BIGINT UNSIGNED NOT NULL,
                loan_type ENUM('personal', 'home', 'car', 'education') NOT NULL,
                principal_amount DECIMAL(15,2) NOT NULL,
                interest_rate DECIMAL(5,2) NOT NULL,
                tenure_months INT UNSIGNED NOT NULL,
                monthly_emi DECIMAL(15,2) NOT NULL,
                status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT fk_loan_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
                CONSTRAINT fk_loan_account FOREIGN KEY (account_id) REFERENCES bank_accounts(id) ON DELETE RESTRICT
            ) ENGINE=InnoDB
        `);

        await conn.query(`
            CREATE TABLE IF NOT EXISTS upi_ids (
                id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                user_id BIGINT UNSIGNED NOT NULL,
                account_id BIGINT UNSIGNED NOT NULL,
                upi_handle VARCHAR(100) NOT NULL UNIQUE,
                status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT fk_upi_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
                CONSTRAINT fk_upi_account FOREIGN KEY (account_id) REFERENCES bank_accounts(id) ON DELETE RESTRICT
            ) ENGINE=InnoDB
        `);

        const [admins] = await conn.execute(
            "SELECT id, pin_hash FROM users WHERE email = 'admin@kiobank.com' LIMIT 1"
        );
        if (admins.length > 0 && !admins[0].pin_hash) {
            const pinHash = await bcrypt.hash("1234", 10);
            await conn.execute("UPDATE users SET pin_hash = ? WHERE id = ?", [pinHash, admins[0].id]);
        }

        console.log("MIGRATION_COMPLETE");
    } finally {
        conn.release();
        await pool.end();
    }
}

migrate().catch((err) => {
    console.error("MIGRATION_FAILED:", err);
    process.exit(1);
});
