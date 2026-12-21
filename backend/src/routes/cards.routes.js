import crypto from "crypto";
import express from "express";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(requireAuth);

async function generateCardNumber() {
    for (let i = 0; i < 10; i++) {
        const tail = crypto.randomInt(0, 1_000_000_000_000).toString().padStart(12, "0");
        const candidate = `4532${tail}`;
        const [rows] = await pool.execute("SELECT id FROM cards WHERE card_number = ? LIMIT 1", [candidate]);
        if (rows.length === 0) return candidate;
    }
    throw new Error("Could not generate unique card number.");
}

function getExpiryDate() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const year = String((now.getFullYear() + 4) % 100).padStart(2, "0");
    return `${month}/${year}`;
}

// LIST USER CARDS
router.get("/", async (req, res, next) => {
    try {
        const [cards] = await pool.execute(
            `SELECT c.id, c.account_id, ba.account_number, c.card_type, c.card_variant,
                    c.card_number, c.expiry_date, c.credit_limit, c.status, c.created_at
             FROM cards c
             INNER JOIN bank_accounts ba ON ba.id = c.account_id
             WHERE c.user_id = ?
             ORDER BY c.created_at DESC`,
            [req.user.id]
        );
        res.status(200).json({ success: true, cards });
    } catch (error) {
        next(error);
    }
});

// APPLY FOR ATM / DEBIT OR CREDIT CARD
router.post("/apply", async (req, res, next) => {
    try {
        const accountId = Number(req.body?.accountId);
        const cardType = req.body?.cardType === "credit" ? "credit" : "debit";
        const cardVariant = typeof req.body?.cardVariant === "string" && req.body.cardVariant.trim()
            ? req.body.cardVariant.trim().slice(0, 60)
            : cardType === "credit" ? "HDFC-Style Millennia Blue" : "KIO Classic ATM Debit";

        if (!Number.isInteger(accountId) || accountId <= 0) {
            return res.status(400).json({ success: false, message: "Valid linked account is required." });
        }

        const [accts] = await pool.execute(
            "SELECT id, status FROM bank_accounts WHERE id = ? AND user_id = ? LIMIT 1",
            [accountId, req.user.id]
        );
        if (accts.length === 0 || accts[0].status !== "active") {
            return res.status(404).json({ success: false, message: "Active bank account not found." });
        }

        const cardNumber = await generateCardNumber();
        const expiryDate = getExpiryDate();
        const creditLimit = cardType === "credit" ? 150000.00 : 0.00;

        const [result] = await pool.execute(
            `INSERT INTO cards (user_id, account_id, card_type, card_variant, card_number, expiry_date, credit_limit, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
            [req.user.id, accountId, cardType, cardVariant, cardNumber, expiryDate, creditLimit]
        );

        const [created] = await pool.execute(
            `SELECT c.id, c.account_id, ba.account_number, c.card_type, c.card_variant,
                    c.card_number, c.expiry_date, c.credit_limit, c.status, c.created_at
             FROM cards c
             INNER JOIN bank_accounts ba ON ba.id = c.account_id
             WHERE c.id = ?`,
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: `${cardType === "credit" ? "Credit" : "ATM / Debit"} card issued successfully.`,
            card: created[0]
        });
    } catch (error) {
        next(error);
    }
});

// BLOCK / UNBLOCK CARD
router.patch("/:id/status", async (req, res, next) => {
    try {
        const cardId = Number(req.params.id);
        const { status } = req.body || {};
        if (!Number.isInteger(cardId) || cardId <= 0 || !["active", "blocked"].includes(status)) {
            return res.status(400).json({ success: false, message: "Valid card ID and status are required." });
        }

        const [result] = await pool.execute(
            "UPDATE cards SET status = ? WHERE id = ? AND user_id = ?",
            [status, cardId, req.user.id]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: "Card not found." });
        }

        res.status(200).json({ success: true, message: `Card ${status === "blocked" ? "blocked" : "activated"}.` });
    } catch (error) {
        next(error);
    }
});

export default router;
