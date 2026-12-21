import express from "express";
import pool from "../config/db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware.js";
import { generateReferenceNumber } from "../utils/banking.js";

const router = express.Router();

router.use(requireAuth, requireAdmin);

// ADMIN OVERVIEW STATS
router.get("/overview", async (req, res, next) => {
    try {
        const [[userStats]] = await pool.query(
            "SELECT COUNT(*) AS totalUsers, SUM(status = 'active') AS activeUsers FROM users"
        );
        const [[accountStats]] = await pool.query(
            "SELECT COUNT(*) AS totalAccounts, COALESCE(SUM(balance), 0) AS totalBalance FROM bank_accounts"
        );
        const [[txStats]] = await pool.query(
            "SELECT COUNT(*) AS totalTransactions, COALESCE(SUM(amount), 0) AS totalVolume FROM transactions WHERE status = 'completed'"
        );

        res.status(200).json({
            success: true,
            overview: {
                totalUsers: Number(userStats.totalUsers || 0),
                activeUsers: Number(userStats.activeUsers || 0),
                totalAccounts: Number(accountStats.totalAccounts || 0),
                totalBalance: Number(accountStats.totalBalance || 0),
                totalTransactions: Number(txStats.totalTransactions || 0),
                totalVolume: Number(txStats.totalVolume || 0)
            }
        });
    } catch (error) {
        next(error);
    }
});

// LIST ALL USERS
router.get("/users", async (req, res, next) => {
    try {
        const [users] = await pool.query(
            `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.status, u.created_at,
                    COUNT(ba.id) AS account_count,
                    COALESCE(SUM(ba.balance), 0) AS total_balance
             FROM users u
             LEFT JOIN bank_accounts ba ON ba.user_id = u.id
             GROUP BY u.id
             ORDER BY u.created_at DESC`
        );

        res.status(200).json({
            success: true,
            users
        });
    } catch (error) {
        next(error);
    }
});

// UPDATE USER STATUS (ACTIVE / BLOCKED)
router.patch("/users/:id/status", async (req, res, next) => {
    try {
        const userId = Number(req.params.id);
        const { status } = req.body || {};

        if (!Number.isInteger(userId) || userId <= 0 || !["active", "blocked"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Valid user ID and status ('active' or 'blocked') are required."
            });
        }

        if (userId === req.user.id) {
            return res.status(400).json({
                success: false,
                message: "You cannot change your own admin status."
            });
        }

        const [result] = await pool.execute(
            "UPDATE users SET status = ? WHERE id = ?",
            [status, userId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "User not found."
            });
        }

        res.status(200).json({
            success: true,
            message: `User status updated to ${status}.`
        });
    } catch (error) {
        next(error);
    }
});

// LIST ALL BANK ACCOUNTS
router.get("/accounts", async (req, res, next) => {
    try {
        const [accounts] = await pool.query(
            `SELECT ba.id, ba.account_number, ba.account_type, ba.balance, ba.currency, ba.status, ba.created_at,
                    u.full_name, u.email
             FROM bank_accounts ba
             INNER JOIN users u ON u.id = ba.user_id
             ORDER BY ba.created_at DESC`
        );

        res.status(200).json({
            success: true,
            accounts
        });
    } catch (error) {
        next(error);
    }
});

// UPDATE BANK ACCOUNT STATUS
router.patch("/accounts/:id/status", async (req, res, next) => {
    try {
        const accountId = Number(req.params.id);
        const { status } = req.body || {};

        if (!Number.isInteger(accountId) || accountId <= 0 || !["active", "blocked", "closed"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Valid account ID and status ('active', 'blocked', or 'closed') are required."
            });
        }

        const [result] = await pool.execute(
            "UPDATE bank_accounts SET status = ? WHERE id = ?",
            [status, accountId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Bank account not found."
            });
        }

        res.status(200).json({
            success: true,
            message: `Account status updated to ${status}.`
        });
    } catch (error) {
        next(error);
    }
});

// LIST ALL SYSTEM TRANSACTIONS
router.get("/transactions", async (req, res, next) => {
    try {
        const [transactions] = await pool.query(
            `SELECT t.id, t.reference_number, t.transaction_type, t.amount, t.status, t.description, t.created_at,
                    src.account_number AS source_account_number,
                    dst.account_number AS destination_account_number
             FROM transactions t
             LEFT JOIN bank_accounts src ON src.id = t.source_account_id
             LEFT JOIN bank_accounts dst ON dst.id = t.destination_account_id
             ORDER BY t.created_at DESC, t.id DESC
             LIMIT 100`
        );

        res.status(200).json({
            success: true,
            transactions
        });
    } catch (error) {
        next(error);
    }
});

// LIST ALL LOAN APPLICATIONS
router.get("/loans", async (req, res, next) => {
    try {
        const [loans] = await pool.query(
            `SELECT l.id, l.loan_type, l.principal_amount, l.interest_rate, l.tenure_months,
                    l.monthly_emi, l.status, l.created_at,
                    u.full_name, u.email, ba.account_number
             FROM loans l
             INNER JOIN users u ON u.id = l.user_id
             INNER JOIN bank_accounts ba ON ba.id = l.account_id
             ORDER BY l.created_at DESC`
        );
        res.status(200).json({ success: true, loans });
    } catch (error) {
        next(error);
    }
});

// APPROVE OR REJECT LOAN (APPROVAL CREDITS ACCOUNT ATOMICALLY)
router.patch("/loans/:id/status", async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        const loanId = Number(req.params.id);
        const { status } = req.body || {};

        if (!Number.isInteger(loanId) || loanId <= 0 || !["approved", "rejected"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Valid loan ID and status ('approved' or 'rejected') are required."
            });
        }

        await conn.beginTransaction();

        const [loans] = await conn.execute(
            "SELECT id, account_id, principal_amount, loan_type, status FROM loans WHERE id = ? FOR UPDATE",
            [loanId]
        );
        if (loans.length === 0) {
            await conn.rollback();
            return res.status(404).json({ success: false, message: "Loan application not found." });
        }

        const loan = loans[0];
        if (loan.status !== "pending") {
            await conn.rollback();
            return res.status(400).json({ success: false, message: `Loan is already ${loan.status}.` });
        }

        await conn.execute("UPDATE loans SET status = ? WHERE id = ?", [status, loanId]);

        if (status === "approved") {
            const [accts] = await conn.execute(
                "SELECT id, balance FROM bank_accounts WHERE id = ? FOR UPDATE",
                [loan.account_id]
            );
            const principal = Number(loan.principal_amount);
            const newBalance = Math.round((Number(accts[0].balance) + principal) * 100) / 100;
            const ref = generateReferenceNumber();

            await conn.execute("UPDATE bank_accounts SET balance = ? WHERE id = ?", [newBalance, loan.account_id]);
            const [txRes] = await conn.execute(
                `INSERT INTO transactions (reference_number, transaction_type, destination_account_id, amount, status, description)
                 VALUES (?, 'deposit', ?, ?, 'completed', ?)`,
                [ref, loan.account_id, principal, `Loan Disbursement (${loan.loan_type})`]
            );
            await conn.execute(
                `INSERT INTO transaction_entries (transaction_id, account_id, entry_type, amount, balance_after)
                 VALUES (?, ?, 'credit', ?, ?)`,
                [txRes.insertId, loan.account_id, principal, newBalance]
            );
        }

        await conn.commit();
        res.status(200).json({ success: true, message: `Loan ${status} successfully.` });
    } catch (error) {
        await conn.rollback();
        next(error);
    } finally {
        conn.release();
    }
});

export default router;
