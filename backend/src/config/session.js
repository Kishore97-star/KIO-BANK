
import session from "express-session";
import MySQLStoreFactory from "express-mysql-session";
import mysql from "mysql2";
import "dotenv/config";

const MySQLStore = MySQLStoreFactory(session);

// Separate connection pool for storing login sessions
const sessionConnection = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    allowPublicKeyRetrieval: true
});

const sessionStore = new MySQLStore(
    {
        clearExpired: true,
        checkExpirationInterval: 15 * 60 * 1000,
        expiration: 60 * 60 * 1000
    },
    sessionConnection
);

const sessionMiddleware = session({
    name: "kio.sid",
    secret: process.env.SESSION_SECRET,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 60 * 60 * 1000
    }
});

export default sessionMiddleware;
