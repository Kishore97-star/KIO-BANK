
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import sessionMiddleware from "./src/config/session.js";
import authRoutes from "./src/routes/auth.routes.js";
import healthRoutes from "./src/routes/health.routes.js";
import databaseRoutes from "./src/routes/database.routes.js";
import accountsRoutes from "./src/routes/accounts.routes.js";
import transactionsRoutes from "./src/routes/transactions.routes.js";
import beneficiariesRoutes from "./src/routes/beneficiaries.routes.js";
import adminRoutes from "./src/routes/admin.routes.js";
import cardsRoutes from "./src/routes/cards.routes.js";
import loansRoutes from "./src/routes/loans.routes.js";
import upiRoutes from "./src/routes/upi.routes.js";
// Load environment configuration
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

const PORT = Number(process.env.PORT) || 5000;


// SECURITY HEADERS

app.use(helmet({
    contentSecurityPolicy: false
}));


// FRONTEND ACCESS CONTROL

const allowedOrigins = [
    process.env.CLIENT_URL,
    `http://localhost:${PORT}`,
    `http://127.0.0.1:${PORT}`,
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:5501",
    "http://127.0.0.1:5501",
].filter(Boolean);

app.use(cors({

    origin: function (origin, callback) {

        // Allow requests without an Origin header,
        // such as direct local health checks.
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        return callback(new Error("Origin not allowed by KIO BANK API"));

    },

    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true

}));


// REQUEST BODY LIMIT

app.use(express.json({ limit: "10kb" }));

app.use(express.urlencoded({
    extended: false,
    limit: "10kb"
}));

// SESSION MANAGEMENT
app.use(sessionMiddleware);

// SERVE FRONTEND STATIC FILES
app.use(express.static(path.join(__dirname, "..", "frontend")));

// API RATE LIMITING

const apiLimiter = rateLimit({

    windowMs: 15 * 60 * 1000,

    max: 100,

    standardHeaders: "draft-8",

    legacyHeaders: false,

    message: {
        success: false,
        message: "Too many requests. Please try again later."
    }

});

app.use("/api", apiLimiter);
app.use("/api/database", databaseRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/accounts", accountsRoutes);
app.use("/api/transactions", transactionsRoutes);
app.use("/api/beneficiaries", beneficiariesRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/cards", cardsRoutes);
app.use("/api/loans", loansRoutes);
app.use("/api/upi", upiRoutes);
// BASIC API ROUTE

app.get("/", (req, res) => {

    res.status(200).json({

        application: "KIO BANK",

        message: "KIO BANK backend is active",

        version: "1.0.0"

    });

});


// HEALTH CHECK ROUTE

app.use("/api/health", healthRoutes);


// UNKNOWN ROUTES

app.use((req, res) => {

    res.status(404).json({

        success: false,

        message: "API route not found"

    });

});


// CENTRAL ERROR HANDLER

app.use((err, req, res, next) => {

    console.error("KIO BANK API Error:", err.message);

    if (res.headersSent) {
        return next(err);
    }

    if (err.message === "Origin not allowed by KIO BANK API") {

        return res.status(403).json({

            success: false,

            message: "Access from this website is not allowed."

        });

    }

    res.status(500).json({

        success: false,

        message: "Internal server error"

    });

});


// START SERVER

app.listen(PORT, () => {

    console.log("--------------------------------");

    console.log("       KIO BANK SERVER");

    console.log("--------------------------------");

    console.log(`Server: http://localhost:${PORT}`);

    console.log(`Health: http://localhost:${PORT}/api/health`);

    console.log("Status: RUNNING");

    console.log("--------------------------------");

});
