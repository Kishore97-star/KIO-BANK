import pool from "../config/db.js";

/**
 * Ensures the request has an authenticated and active user session.
 */
export async function requireAuth(req, res, next) {
    try {
        const sessionUser = req.session?.user;

        if (!sessionUser) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please log in."
            });
        }

        const [rows] = await pool.execute(
            "SELECT id, full_name, email, role, status FROM users WHERE id = ? LIMIT 1",
            [sessionUser.id]
        );

        if (rows.length === 0 || rows[0].status !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your account is inactive or blocked."
            });
        }

        req.user = {
            id: rows[0].id,
            fullName: rows[0].full_name,
            email: rows[0].email,
            role: rows[0].role
        };

        next();
    } catch (error) {
        next(error);
    }
}

/**
 * Ensures the authenticated user has the admin role.
 */
export function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== "admin") {
        return res.status(403).json({
            success: false,
            message: "Admin access required."
        });
    }

    next();
}
