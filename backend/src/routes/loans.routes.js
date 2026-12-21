import express from "express";
import pool from "../config/db.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { parsePositiveAmount } from "../utils/banking.js";

const router = express.Router();

router.use(requireAuth);

const LOAN_RATES = {
    personal: 11.5,
    home: 8.5,
    car: 9.25,
    education: 7.5
};

function calculateMonthlyEmi(principal, annualRate, tenureMonths) {
    const monthlyRate = annualRate / 12 / 100;
    const factor = Math.pow(1 + monthlyRate, tenureMonths);
    const emi = (principal * monthlyRate * factor) / (factor - 1);
    return Math.round(emi * 100) / 100;
}

// LIST USER LOANS
router.get("/", async (req, res, next) => {
    try {
        const [loans] = await pool.execute(
            `SELECT l.id, l.account_id, ba.account_number, l.loan_type, l.principal_amount,
                    l.interest_rate, l.tenure_months, l.monthly_emi, l.status, l.created_at
             FROM loans l
             INNER JOIN bank_accounts ba ON ba.id = l.account_id
             WHERE l.user_id = ?
             ORDER BY l.created_at DESC`,
            [req.user.id]
        );
        res.status(200).json({ success: true, loans });
    } catch (error) {
        next(error);
    }
});

// APPLY FOR A LOAN
router.post("/apply", async (req, res, next) => {
    try {
        const accountId = Number(req.body?.accountId);
        const loanType = typeof req.body?.loanType === "string" ? req.body.loanType.trim() : "";
        const principalAmount = parsePositiveAmount(req.body?.principalAmount);
        const tenureMonths = Number(req.body?.tenureMonths);

        if (
            !Number.isInteger(accountId) || accountId <= 0 ||
            !Object.prototype.hasOwnProperty.call(LOAN_RATES, loanType) ||
            !principalAmount || principalAmount < 5000 ||
            !Number.isInteger(tenureMonths) || tenureMonths < 6 || tenureMonths > 360
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid account, loan type, amount (min ₹5,000), and tenure (6-360 months) are required."
            });
        }

        const [accts] = await pool.execute(
            "SELECT id, status FROM bank_accounts WHERE id = ? AND user_id = ? LIMIT 1",
            [accountId, req.user.id]
        );
        if (accts.length === 0 || accts[0].status !== "active") {
            return res.status(404).json({ success: false, message: "Active disbursement account not found." });
        }

        const interestRate = LOAN_RATES[loanType];
        const monthlyEmi = calculateMonthlyEmi(principalAmount, interestRate, tenureMonths);

        const [result] = await pool.execute(
            `INSERT INTO loans (user_id, account_id, loan_type, principal_amount, interest_rate, tenure_months, monthly_emi, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
            [req.user.id, accountId, loanType, principalAmount, interestRate, tenureMonths, monthlyEmi]
        );

        const [created] = await pool.execute(
            `SELECT l.id, l.account_id, ba.account_number, l.loan_type, l.principal_amount,
                    l.interest_rate, l.tenure_months, l.monthly_emi, l.status, l.created_at
             FROM loans l
             INNER JOIN bank_accounts ba ON ba.id = l.account_id
             WHERE l.id = ?`,
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: "Loan application submitted for approval.",
            loan: created[0]
        });
    } catch (error) {
        next(error);
    }
});

export default router;
