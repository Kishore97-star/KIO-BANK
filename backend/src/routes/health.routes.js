
import express from "express";

const router = express.Router();

// KIO BANK health-check API

router.get("/", (req, res) => {

    res.status(200).json({

        success: true,

        message: "Welcome to KIO BANK API",

        status: "Server is running",

        application: "KIO BANK",

        timestamp: new Date().toISOString()

    });

});

export default router;
