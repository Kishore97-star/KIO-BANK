import crypto from "crypto";

/**
 * Generates a unique 12-digit KIO BANK account number.
 */
export async function generateAccountNumber(conn) {
    for (let attempt = 0; attempt < 10; attempt++) {
        const suffix = crypto.randomInt(0, 10_000_000_000)
            .toString()
            .padStart(10, "0");
        const candidate = `10${suffix}`;

        const [existing] = await conn.execute(
            "SELECT id FROM bank_accounts WHERE account_number = ? LIMIT 1",
            [candidate]
        );

        if (existing.length === 0) {
            return candidate;
        }
    }

    throw new Error("Unable to generate a unique account number.");
}

/**
 * Generates a unique transaction reference number (<= 40 chars).
 */
export function generateReferenceNumber() {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
    return `KIO-${ts}-${rand}`;
}

/**
 * Validates and normalizes a positive currency amount (up to 2 decimal places).
 */
export function parsePositiveAmount(raw) {
    const num = typeof raw === "string" ? Number(raw.trim()) : Number(raw);
    if (!Number.isFinite(num) || num <= 0 || num > 10_000_000) {
        return null;
    }

    const rounded = Math.round(num * 100) / 100;
    if (rounded <= 0) {
        return null;
    }

    return rounded;
}
