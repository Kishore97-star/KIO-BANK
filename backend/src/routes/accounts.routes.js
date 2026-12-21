import express from "express";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { generateAccountNumber } from "../utils/banking.js";

const router = express.Router();

router.use(requireAuth);

// LIST LOGGED-IN USER ACCOUNTS
router.get("/", async (req, res, next) => {
    try {
        const [accounts] = await pool.execute(
            `SELECT id, account_number, account_type, balance, currency, status, created_at
             FROM bank_accounts
             WHERE user_id = ?
             ORDER BY created_at ASC`,
            [req.user.id]
        );

        res.status(200).json({
            success: true,
            accounts
        });
    } catch (error) {
        next(error);
    }
});

// OPEN A NEW BANK ACCOUNT
router.post("/", async (req, res, next) => {
    try {
        const accountType = req.body?.accountType === "current" ? "current" : "savings";

        const [existing] = await pool.execute(
            "SELECT COUNT(*) AS count FROM bank_accounts WHERE user_id = ? AND status != 'closed'",
            [req.user.id]
        );

        if (existing[0].count >= 5) {
            return res.status(400).json({
                success: false,
                message: "Maximum limit of 5 active bank accounts reached."
            });
        }

        const accountNumber = await generateAccountNumber(pool);

        const [result] = await pool.execute(
            `INSERT INTO bank_accounts (user_id, account_number, account_type, balance, currency, status)
             VALUES (?, ?, ?, 0.00, 'INR', 'active')`,
            [req.user.id, accountNumber, accountType]
        );

        const [created] = await pool.execute(
            `SELECT id, account_number, account_type, balance, currency, status, created_at
             FROM bank_accounts
             WHERE id = ?`,
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: `${accountType === "current" ? "Current" : "Savings"} account opened successfully.`,
            account: created[0]
        });
    } catch (error) {
        next(error);
    }
});

// GET SINGLE ACCOUNT DETAILS & RECENT LEDGER
router.get("/:id", async (req, res, next) => {
    try {
        const accountId = Number(req.params.id);
        if (!Number.isInteger(accountId) || accountId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid account ID."
            });
        }

        const [accounts] = await pool.execute(
            `SELECT id, account_number, account_type, balance, currency, status, created_at
             FROM bank_accounts
             WHERE id = ? AND user_id = ?
             LIMIT 1`,
            [accountId, req.user.id]
        );

        if (accounts.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Bank account not found."
            });
        }

        const [entries] = await pool.execute(
            `SELECT te.id, te.entry_type, te.amount, te.balance_after, te.created_at,
                    t.reference_number, t.transaction_type, t.description, t.status
             FROM transaction_entries te
             INNER JOIN transactions t ON t.id = te.transaction_id
             WHERE te.account_id = ?
             ORDER BY te.created_at DESC, te.id DESC
             LIMIT 15`,
            [accountId]
        );

        res.status(200).json({
            success: true,
            account: accounts[0],
            recentEntries: entries
        });
    } catch (error) {
        next(error);
    }
});

export default router;
