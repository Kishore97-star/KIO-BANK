import express from "express";
import pool from "../config/db.js";

const router = express.Router();

router.get("/health", async (req, res) => {
    try {
        const [rows] = await pool.query(
            "SELECT 1 AS connected"
        );

        res.status(200).json({
            success: true,
            message: "KIO BANK database connected successfully",
            database: "kio_bank",
            connected: rows[0].connected === 1
        });

    } catch (error) {
        console.error("Database connection error:", error.message);

        res.status(500).json({
            success: false,
            message: "Database connection failed"
        });
    }
});

export default router;