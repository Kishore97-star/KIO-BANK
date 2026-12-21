import bcrypt from "bcrypt";
import express from "express";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { generateReferenceNumber, parsePositiveAmount } from "../utils/banking.js";

const router = express.Router();

router.use(requireAuth);

// GET OR AUTO-CREATE USER UPI HANDLE + RECENT UPI PAYMENTS
router.get("/", async (req, res, next) => {
    try {
        let [handles] = await pool.execute(
            `SELECT u.id, u.account_id, ba.account_number, u.upi_handle, u.status
             FROM upi_ids u
             INNER JOIN bank_accounts ba ON ba.id = u.account_id
             WHERE u.user_id = ? AND u.status = 'active'
             LIMIT 1`,
            [req.user.id]
        );

        if (handles.length === 0) {
            const [accts] = await pool.execute(
                "SELECT id FROM bank_accounts WHERE user_id = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1",
                [req.user.id]
            );
            if (accts.length > 0) {
                const base = req.user.email.split("@")[0].replace(/[^a-z0-9]/gi, "").toLowerCase() || `user${req.user.id}`;
                const candidate = `${base}.${req.user.id}@kiobank`;
                await pool.execute(
                    "INSERT IGNORE INTO upi_ids (user_id, account_id, upi_handle, status) VALUES (?, ?, ?, 'active')",
                    [req.user.id, accts[0].id, candidate]
                );
                [handles] = await pool.execute(
                    `SELECT u.id, u.account_id, ba.account_number, u.upi_handle, u.status
                     FROM upi_ids u
                     INNER JOIN bank_accounts ba ON ba.id = u.account_id
                     WHERE u.user_id = ? AND u.status = 'active'
                     LIMIT 1`,
                    [req.user.id]
                );
            }
        }

        const [upiTransactions] = await pool.execute(
            `SELECT te.id, te.entry_type, te.amount, te.balance_after, te.created_at,
                    t.reference_number, t.description, ba.account_number
             FROM transaction_entries te
             INNER JOIN transactions t ON t.id = te.transaction_id
             INNER JOIN bank_accounts ba ON ba.id = te.account_id
             WHERE ba.user_id = ? AND t.description LIKE 'UPI %'
             ORDER BY te.created_at DESC
             LIMIT 20`,
            [req.user.id]
        );

        res.status(200).json({
            success: true,
            upi: handles[0] || null,
            upiTransactions
        });
    } catch (error) {
        next(error);
    }
});

// SEND UPI PAYMENT (REQUIRES 4-DIGIT BANKING PIN)
router.post("/pay", async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        const sourceAccountId = Number(req.body?.sourceAccountId);
        const recipientUpiId = typeof req.body?.recipientUpiId === "string" ? req.body.recipientUpiId.trim().toLowerCase() : "";
        const amount = parsePositiveAmount(req.body?.amount);
        const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
        const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 120) : "";

        if (
            !Number.isInteger(sourceAccountId) || sourceAccountId <= 0 ||
            !/^[a-z0-9._-]{2,50}@[a-z0-9.-]{2,30}$/.test(recipientUpiId) ||
            !amount ||
            !/^[0-9]{4}$/.test(pin)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid source account, UPI ID (e.g. name@kiobank), positive amount, and 4-digit PIN are required."
            });
        }

        const [users] = await pool.execute("SELECT pin_hash FROM users WHERE id = ? LIMIT 1", [req.user.id]);
        if (users.length === 0 || !users[0].pin_hash) {
            return res.status(400).json({
                success: false,
                message: "Please set your 4-digit Banking PIN first before making UPI payments."
            });
        }

        const pinValid = await bcrypt.compare(pin, users[0].pin_hash);
        if (!pinValid) {
            return res.status(401).json({ success: false, message: "Incorrect 4-digit Banking PIN." });
        }

        await conn.beginTransaction();

        const [destUpi] = await conn.execute(
            "SELECT account_id FROM upi_ids WHERE upi_handle = ? AND status = 'active' LIMIT 1",
            [recipientUpiId]
        );
        const destAccountId = destUpi.length > 0 ? destUpi[0].account_id : null;

        if (destAccountId === sourceAccountId) {
            await conn.rollback();
            return res.status(400).json({ success: false, message: "Cannot send UPI payment to the same account." });
        }

        const idsToLock = destAccountId
            ? [Math.min(sourceAccountId, destAccountId), Math.max(sourceAccountId, destAccountId)]
            : [sourceAccountId];

        const placeholders = idsToLock.map(() => "?").join(",");
        const [locked] = await conn.execute(
            `SELECT id, user_id, balance, status FROM bank_accounts WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
            idsToLock
        );

        const sourceAcct = locked.find((r) => r.id === sourceAccountId);
        const destAcct = destAccountId ? locked.find((r) => r.id === destAccountId) : null;

        if (!sourceAcct || sourceAcct.user_id !== req.user.id || sourceAcct.status !== "active") {
            await conn.rollback();
            return res.status(404).json({ success: false, message: "Active source account not found." });
        }

        if (Number(sourceAcct.balance) < amount) {
            await conn.rollback();
            return res.status(400).json({ success: false, message: "Insufficient balance for UPI payment." });
        }

        const newSourceBalance = Math.round((Number(sourceAcct.balance) - amount) * 100) / 100;
        const referenceNumber = generateReferenceNumber();
        const description = `UPI to ${recipientUpiId}${note ? ` - ${note}` : ""}`;

        await conn.execute("UPDATE bank_accounts SET balance = ? WHERE id = ?", [newSourceBalance, sourceAccountId]);

        if (destAcct && destAcct.status === "active") {
            const newDestBalance = Math.round((Number(destAcct.balance) + amount) * 100) / 100;
            await conn.execute("UPDATE bank_accounts SET balance = ? WHERE id = ?", [newDestBalance, destAccountId]);

            const [txRes] = await conn.execute(
                `INSERT INTO transactions (reference_number, transaction_type, source_account_id, destination_account_id, amount, status, description)
                 VALUES (?, 'transfer', ?, ?, ?, 'completed', ?)`,
                [referenceNumber, sourceAccountId, destAccountId, amount, description]
            );

            await conn.execute(
                `INSERT INTO transaction_entries (transaction_id, account_id, entry_type, amount, balance_after)
                 VALUES (?, ?, 'debit', ?, ?), (?, ?, 'credit', ?, ?)`,
                [txRes.insertId, sourceAccountId, amount, newSourceBalance, txRes.insertId, destAccountId, amount, newDestBalance]
            );
        } else {
            const [txRes] = await conn.execute(
                `INSERT INTO transactions (reference_number, transaction_type, source_account_id, amount, status, description)
                 VALUES (?, 'withdrawal', ?, ?, 'completed', ?)`,
                [referenceNumber, sourceAccountId, amount, description]
            );

            await conn.execute(
                `INSERT INTO transaction_entries (transaction_id, account_id, entry_type, amount, balance_after)
                 VALUES (?, ?, 'debit', ?, ?)`,
                [txRes.insertId, sourceAccountId, amount, newSourceBalance]
            );
        }

        await conn.commit();

        res.status(201).json({
            success: true,
            message: `UPI payment of ₹${amount.toFixed(2)} to ${recipientUpiId} successful.`,
            transaction: {
                referenceNumber,
                amount,
                balanceAfter: newSourceBalance
            }
        });
    } catch (error) {
        await conn.rollback();
        next(error);
    } finally {
        conn.release();
    }
});

export default router;
