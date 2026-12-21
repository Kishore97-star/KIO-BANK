import express from "express";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(requireAuth);

// LIST ACTIVE BENEFICIARIES
router.get("/", async (req, res, next) => {
    try {
        const [beneficiaries] = await pool.execute(
            `SELECT id, beneficiary_name, account_number, bank_name, ifsc_code, status, created_at
             FROM beneficiaries
             WHERE user_id = ? AND status = 'active'
             ORDER BY created_at DESC`,
            [req.user.id]
        );

        res.status(200).json({
            success: true,
            beneficiaries
        });
    } catch (error) {
        next(error);
    }
});

// ADD BENEFICIARY
router.post("/", async (req, res, next) => {
    try {
        const { beneficiaryName, accountNumber, bankName, ifscCode } = req.body || {};

        if (
            typeof beneficiaryName !== "string" ||
            typeof accountNumber !== "string" ||
            typeof bankName !== "string" ||
            typeof ifscCode !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "All beneficiary fields are required."
            });
        }

        const cleanName = beneficiaryName.trim();
        const cleanAccount = accountNumber.trim();
        const cleanBank = bankName.trim();
        const cleanIfsc = ifscCode.trim().toUpperCase();

        if (cleanName.length < 2 || cleanName.length > 120) {
            return res.status(400).json({
                success: false,
                message: "Beneficiary name must be 2 to 120 characters."
            });
        }

        if (!/^[0-9]{12}$/.test(cleanAccount)) {
            return res.status(400).json({
                success: false,
                message: "Account number must be exactly 12 digits."
            });
        }

        if (cleanBank.length < 2 || cleanBank.length > 120) {
            return res.status(400).json({
                success: false,
                message: "Bank name must be 2 to 120 characters."
            });
        }

        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid 11-character IFSC code (e.g., KIOB0000001)."
            });
        }

        const [result] = await pool.execute(
            `INSERT INTO beneficiaries
             (user_id, beneficiary_name, account_number, bank_name, ifsc_code, status)
             VALUES (?, ?, ?, ?, ?, 'active')`,
            [req.user.id, cleanName, cleanAccount, cleanBank, cleanIfsc]
        );

        const [rows] = await pool.execute(
            `SELECT id, beneficiary_name, account_number, bank_name, ifsc_code, status, created_at
             FROM beneficiaries
             WHERE id = ?`,
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: "Beneficiary added successfully.",
            beneficiary: rows[0]
        });
    } catch (error) {
        next(error);
    }
});

// REMOVE BENEFICIARY
router.delete("/:id", async (req, res, next) => {
    try {
        const beneficiaryId = Number(req.params.id);
        if (!Number.isInteger(beneficiaryId) || beneficiaryId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid beneficiary ID."
            });
        }

        const [result] = await pool.execute(
            `UPDATE beneficiaries
             SET status = 'inactive'
             WHERE id = ? AND user_id = ? AND status = 'active'`,
            [beneficiaryId, req.user.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Beneficiary not found."
            });
        }

        res.status(200).json({
            success: true,
            message: "Beneficiary removed successfully."
        });
    } catch (error) {
        next(error);
    }
});

export default router;
