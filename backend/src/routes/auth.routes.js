
import express from "express";
import bcrypt from "bcrypt";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { generateAccountNumber } from "../utils/banking.js";

const router = express.Router();

// Helper: create a new session after successful authentication
function createLoginSession(req, user) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((error) => {
            if (error) return reject(error);

            req.session.user = {
                id: user.id,
                fullName: user.full_name,
                email: user.email,
                role: user.role
            };

            req.session.save((saveError) => {
                if (saveError) return reject(saveError);
                resolve();
            });
        });
    });
}


// CUSTOMER REGISTRATION
router.post("/register", async (req, res, next) => {
    try {
        const { fullName, email, phone, password } = req.body;

        if (
            typeof fullName !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide valid registration details."
            });
        }

        const cleanName = fullName.trim();
        const cleanEmail = email.trim().toLowerCase();
        const cleanPhone =
            typeof phone === "string" && phone.trim()
                ? phone.trim()
                : null;

        if (cleanName.length < 2 || cleanName.length > 120) {
            return res.status(400).json({
                success: false,
                message: "Name must contain 2 to 120 characters."
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address."
            });
        }

        if (password.length < 10 || password.length > 72) {
            return res.status(400).json({
                success: false,
                message: "Password must contain 10 to 72 characters."
            });
        }

        if (cleanPhone && !/^[0-9+\-\s()]{7,20}$/.test(cleanPhone)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid phone number."
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            const [result] = await conn.execute(
                `INSERT INTO users
                 (full_name, email, phone, password_hash)
                 VALUES (?, ?, ?, ?)`,
                [cleanName, cleanEmail, cleanPhone, passwordHash]
            );

            const accountNumber = await generateAccountNumber(conn);

            await conn.execute(
                `INSERT INTO bank_accounts
                 (user_id, account_number, account_type, balance, currency, status)
                 VALUES (?, ?, 'savings', 0.00, 'INR', 'active')`,
                [result.insertId, accountNumber]
            );

            await conn.commit();

            res.status(201).json({
                success: true,
                message: "Registration successful. Your savings account has been created.",
                userId: result.insertId,
                accountNumber
            });
        } catch (txError) {
            await conn.rollback();
            throw txError;
        } finally {
            conn.release();
        }

    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This email address or phone number is already registered."
            });
        }

        next(error);
    }
});


// CUSTOMER LOGIN
router.post("/login", async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (
            typeof email !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required."
            });
        }

        const cleanEmail = email.trim().toLowerCase();

        const [users] = await pool.execute(
            `SELECT id, full_name, email, password_hash, role, status, pin_hash
             FROM users
             WHERE email = ?
             LIMIT 1`,
            [cleanEmail]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        const user = users[0];

        const passwordMatches = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatches || user.status !== "active") {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password."
            });
        }

        await createLoginSession(req, user);

        res.status(200).json({
            success: true,
            message: "Login successful.",
            user: {
                id: user.id,
                fullName: user.full_name,
                email: user.email,
                role: user.role,
                hasPin: Boolean(user.pin_hash)
            }
        });

    } catch (error) {
        next(error);
    }
});


// CHECK CURRENT LOGIN
router.get("/me", async (req, res, next) => {
    try {
        if (!req.session.user) {
            return res.status(401).json({
                success: false,
                message: "You are not logged in."
            });
        }

        const [rows] = await pool.execute(
            "SELECT id, full_name, email, role, pin_hash FROM users WHERE id = ? LIMIT 1",
            [req.session.user.id]
        );

        if (rows.length === 0) {
            return res.status(401).json({ success: false, message: "Session invalid." });
        }

        res.status(200).json({
            success: true,
            user: {
                id: rows[0].id,
                fullName: rows[0].full_name,
                email: rows[0].email,
                role: rows[0].role,
                hasPin: Boolean(rows[0].pin_hash)
            }
        });
    } catch (error) {
        next(error);
    }
});

// SET OR UPDATE 4-DIGIT BANKING PIN
router.post("/pin/set", requireAuth, async (req, res, next) => {
    try {
        const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
        if (!/^[0-9]{4}$/.test(pin)) {
            return res.status(400).json({
                success: false,
                message: "Banking PIN must be exactly 4 digits."
            });
        }

        const pinHash = await bcrypt.hash(pin, 10);
        await pool.execute("UPDATE users SET pin_hash = ? WHERE id = ?", [pinHash, req.user.id]);

        res.status(200).json({
            success: true,
            message: "4-digit Banking PIN saved successfully."
        });
    } catch (error) {
        next(error);
    }
});

// VERIFY 4-DIGIT BANKING PIN
router.post("/pin/verify", requireAuth, async (req, res, next) => {
    try {
        const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
        if (!/^[0-9]{4}$/.test(pin)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid 4-digit Banking PIN."
            });
        }

        const [rows] = await pool.execute("SELECT pin_hash FROM users WHERE id = ? LIMIT 1", [req.user.id]);
        if (rows.length === 0 || !rows[0].pin_hash) {
            return res.status(400).json({
                success: false,
                message: "No Banking PIN set yet. Please create a 4-digit PIN first."
            });
        }

        const valid = await bcrypt.compare(pin, rows[0].pin_hash);
        if (!valid) {
            return res.status(401).json({
                success: false,
                message: "Incorrect Banking PIN."
            });
        }

        res.status(200).json({
            success: true,
            message: "PIN verified."
        });
    } catch (error) {
        next(error);
    }
});


// CUSTOMER LOGOUT
router.post("/logout", (req, res, next) => {
    req.session.destroy((error) => {
        if (error) return next(error);

        res.clearCookie("kio.sid", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax"
        });

        res.status(200).json({
            success: true,
            message: "Logout successful."
        });
    });
});


// PASSWORD RECOVERY (VERIFY REGISTERED EMAIL + PHONE)
router.post("/forgot-password", async (req, res, next) => {
    try {
        const { email, phone, newPassword } = req.body || {};

        if (
            typeof email !== "string" ||
            typeof phone !== "string" ||
            typeof newPassword !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Email, registered phone number, and new password are required."
            });
        }

        const cleanEmail = email.trim().toLowerCase();
        const cleanPhone = phone.trim();

        if (newPassword.length < 10 || newPassword.length > 72) {
            return res.status(400).json({
                success: false,
                message: "New password must contain 10 to 72 characters."
            });
        }

        const [users] = await pool.execute(
            "SELECT id, phone, status FROM users WHERE email = ? LIMIT 1",
            [cleanEmail]
        );

        if (users.length === 0 || users[0].phone !== cleanPhone || users[0].status !== "active") {
            return res.status(400).json({
                success: false,
                message: "Account details could not be verified."
            });
        }

        const passwordHash = await bcrypt.hash(newPassword, 12);

        await pool.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            [passwordHash, users[0].id]
        );

        res.status(200).json({
            success: true,
            message: "Password reset successful. You can now log in."
        });
    } catch (error) {
        next(error);
    }
});

export default router;
