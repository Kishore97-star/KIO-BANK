import express from "express";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { generateReferenceNumber, parsePositiveAmount } from "../utils/banking.js";

const router = express.Router();

router.use(requireAuth);

// LIST USER TRANSACTION HISTORY
router.get("/", async (req, res, next) => {
    try {
        const accountId = req.query.accountId ? Number(req.query.accountId) : null;
        const typeFilter = typeof req.query.type === "string" ? req.query.type.trim() : null;
        const limitRaw = req.query.limit ? Number(req.query.limit) : 50;
        const limit = Number.isInteger(limitRaw) && limitRaw > 0 && limitRaw <= 200 ? limitRaw : 50;

        const params = [req.user.id];
        let whereClause = "WHERE ba.user_id = ?";

        if (accountId && Number.isInteger(accountId) && accountId > 0) {
            whereClause += " AND te.account_id = ?";
            params.push(accountId);
        }

        if (typeFilter && ["deposit", "withdrawal", "transfer"].includes(typeFilter)) {
            whereClause += " AND t.transaction_type = ?";
            params.push(typeFilter);
        }

        const [rows] = await pool.query(
            `SELECT te.id AS entry_id,
                    te.account_id,
                    ba.account_number,
                    te.entry_type,
                    te.amount,
                    te.balance_after,
                    t.id AS transaction_id,
                    t.reference_number,
                    t.transaction_type,
                    t.status,
                    t.description,
                    t.created_at,
                    src.account_number AS source_account_number,
                    dst.account_number AS destination_account_number
             FROM transaction_entries te
             INNER JOIN bank_accounts ba ON ba.id = te.account_id
             INNER JOIN transactions t ON t.id = te.transaction_id
             LEFT JOIN bank_accounts src ON src.id = t.source_account_id
             LEFT JOIN bank_accounts dst ON dst.id = t.destination_account_id
             ${whereClause}
             ORDER BY te.created_at DESC, te.id DESC
             LIMIT ?`,
            [...params, limit]
        );

        res.status(200).json({
            success: true,
            transactions: rows
        });
    } catch (error) {
        next(error);
    }
});

// DEPOSIT FUNDS
router.post("/deposit", async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        const accountId = Number(req.body?.accountId);
        const amount = parsePositiveAmount(req.body?.amount);
        const description = typeof req.body?.description === "string"
            ? req.body.description.trim().slice(0, 255)
            : "Cash Deposit";

        if (!Number.isInteger(accountId) || accountId <= 0 || !amount) {
            return res.status(400).json({
                success: false,
                message: "Valid accountId and positive amount are required."
            });
        }

        await conn.beginTransaction();

        const [accounts] = await conn.execute(
            "SELECT id, user_id, balance, status FROM bank_accounts WHERE id = ? FOR UPDATE",
            [accountId]
        );

        if (accounts.length === 0 || accounts[0].user_id !== req.user.id) {
            await conn.rollback();
            return res.status(404).json({
                success: false,
                message: "Bank account not found."
            });
        }

        if (accounts[0].status !== "active") {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Account is not active."
            });
        }

        const newBalance = Math.round((Number(accounts[0].balance) + amount) * 100) / 100;
        const referenceNumber = generateReferenceNumber();

        await conn.execute(
            "UPDATE bank_accounts SET balance = ? WHERE id = ?",
            [newBalance, accountId]
        );

        const [txResult] = await conn.execute(
            `INSERT INTO transactions
             (reference_number, transaction_type, destination_account_id, amount, status, description)
             VALUES (?, 'deposit', ?, ?, 'completed', ?)`,
            [referenceNumber, accountId, amount, description || "Cash Deposit"]
        );

        await conn.execute(
            `INSERT INTO transaction_entries
             (transaction_id, account_id, entry_type, amount, balance_after)
             VALUES (?, ?, 'credit', ?, ?)`,
            [txResult.insertId, accountId, amount, newBalance]
        );

        await conn.commit();

        res.status(201).json({
            success: true,
            message: "Deposit completed successfully.",
            transaction: {
                id: txResult.insertId,
                referenceNumber,
                type: "deposit",
                amount,
                balanceAfter: newBalance
            }
        });
    } catch (error) {
        await conn.rollback();
        next(error);
    } finally {
        conn.release();
    }
});

// WITHDRAW FUNDS
router.post("/withdraw", async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        const accountId = Number(req.body?.accountId);
        const amount = parsePositiveAmount(req.body?.amount);
        const description = typeof req.body?.description === "string"
            ? req.body.description.trim().slice(0, 255)
            : "Cash Withdrawal";

        if (!Number.isInteger(accountId) || accountId <= 0 || !amount) {
            return res.status(400).json({
                success: false,
                message: "Valid accountId and positive amount are required."
            });
        }

        await conn.beginTransaction();

        const [accounts] = await conn.execute(
            "SELECT id, user_id, balance, status FROM bank_accounts WHERE id = ? FOR UPDATE",
            [accountId]
        );

        if (accounts.length === 0 || accounts[0].user_id !== req.user.id) {
            await conn.rollback();
            return res.status(404).json({
                success: false,
                message: "Bank account not found."
            });
        }

        if (accounts[0].status !== "active") {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Account is not active."
            });
        }

        const currentBalance = Number(accounts[0].balance);
        if (currentBalance < amount) {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Insufficient balance."
            });
        }

        const newBalance = Math.round((currentBalance - amount) * 100) / 100;
        const referenceNumber = generateReferenceNumber();

        await conn.execute(
            "UPDATE bank_accounts SET balance = ? WHERE id = ?",
            [newBalance, accountId]
        );

        const [txResult] = await conn.execute(
            `INSERT INTO transactions
             (reference_number, transaction_type, source_account_id, amount, status, description)
             VALUES (?, 'withdrawal', ?, ?, 'completed', ?)`,
            [referenceNumber, accountId, amount, description || "Cash Withdrawal"]
        );

        await conn.execute(
            `INSERT INTO transaction_entries
             (transaction_id, account_id, entry_type, amount, balance_after)
             VALUES (?, ?, 'debit', ?, ?)`,
            [txResult.insertId, accountId, amount, newBalance]
        );

        await conn.commit();

        res.status(201).json({
            success: true,
            message: "Withdrawal completed successfully.",
            transaction: {
                id: txResult.insertId,
                referenceNumber,
                type: "withdrawal",
                amount,
                balanceAfter: newBalance
            }
        });
    } catch (error) {
        await conn.rollback();
        next(error);
    } finally {
        conn.release();
    }
});

// TRANSFER FUNDS BETWEEN ACCOUNTS
router.post("/transfer", async (req, res, next) => {
    const conn = await pool.getConnection();
    try {
        const sourceAccountId = Number(req.body?.sourceAccountId);
        const destinationAccountNumber = typeof req.body?.destinationAccountNumber === "string"
            ? req.body.destinationAccountNumber.trim()
            : "";
        const amount = parsePositiveAmount(req.body?.amount);
        const description = typeof req.body?.description === "string"
            ? req.body.description.trim().slice(0, 255)
            : "Fund Transfer";

        if (
            !Number.isInteger(sourceAccountId) ||
            sourceAccountId <= 0 ||
            !/^[0-9]{12}$/.test(destinationAccountNumber) ||
            !amount
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid source account, 12-digit destination account number, and positive amount are required."
            });
        }

        await conn.beginTransaction();

        const [destLookup] = await conn.execute(
            "SELECT id FROM bank_accounts WHERE account_number = ? LIMIT 1",
            [destinationAccountNumber]
        );

        if (destLookup.length === 0) {
            await conn.rollback();
            return res.status(404).json({
                success: false,
                message: "Destination account number not found."
            });
        }

        const destinationAccountId = destLookup[0].id;
        if (destinationAccountId === sourceAccountId) {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Cannot transfer to the same account."
            });
        }

        // Lock both rows in deterministic ID order to prevent deadlocks
        const firstId = Math.min(sourceAccountId, destinationAccountId);
        const secondId = Math.max(sourceAccountId, destinationAccountId);

        const [lockedRows] = await conn.execute(
            "SELECT id, user_id, balance, status, account_number FROM bank_accounts WHERE id IN (?, ?) ORDER BY id ASC FOR UPDATE",
            [firstId, secondId]
        );

        const sourceAccount = lockedRows.find((r) => r.id === sourceAccountId);
        const destAccount = lockedRows.find((r) => r.id === destinationAccountId);

        if (!sourceAccount || sourceAccount.user_id !== req.user.id) {
            await conn.rollback();
            return res.status(404).json({
                success: false,
                message: "Source account not found."
            });
        }

        if (sourceAccount.status !== "active") {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Source account is not active."
            });
        }

        if (!destAccount || destAccount.status !== "active") {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Destination account is not active."
            });
        }

        const sourceBalance = Number(sourceAccount.balance);
        if (sourceBalance < amount) {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Insufficient balance for this transfer."
            });
        }

        const newSourceBalance = Math.round((sourceBalance - amount) * 100) / 100;
        const newDestBalance = Math.round((Number(destAccount.balance) + amount) * 100) / 100;
        const referenceNumber = generateReferenceNumber();

        await conn.execute(
            "UPDATE bank_accounts SET balance = ? WHERE id = ?",
            [newSourceBalance, sourceAccountId]
        );

        await conn.execute(
            "UPDATE bank_accounts SET balance = ? WHERE id = ?",
            [newDestBalance, destinationAccountId]
        );

        const [txResult] = await conn.execute(
            `INSERT INTO transactions
             (reference_number, transaction_type, source_account_id, destination_account_id, amount, status, description)
             VALUES (?, 'transfer', ?, ?, ?, 'completed', ?)`,
            [referenceNumber, sourceAccountId, destinationAccountId, amount, description || "Fund Transfer"]
        );

        await conn.execute(
            `INSERT INTO transaction_entries
             (transaction_id, account_id, entry_type, amount, balance_after)
             VALUES (?, ?, 'debit', ?, ?), (?, ?, 'credit', ?, ?)`,
            [
                txResult.insertId, sourceAccountId, amount, newSourceBalance,
                txResult.insertId, destinationAccountId, amount, newDestBalance
            ]
        );

        await conn.commit();

        res.status(201).json({
            success: true,
            message: "Transfer completed successfully.",
            transaction: {
                id: txResult.insertId,
                referenceNumber,
                type: "transfer",
                amount,
                destinationAccountNumber,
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
