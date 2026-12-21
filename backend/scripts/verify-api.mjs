import assert from "assert";
import { spawn } from "child_process";
import pool from "../src/config/db.js";

const TEST_PORT = 5055;
const BASE_URL = `http://localhost:${TEST_PORT}`;

async function waitForServer(retries = 25) {
    for (let i = 0; i < retries; i++) {
        try {
            const res = await fetch(`${BASE_URL}/api/health`);
            if (res.ok) return;
        } catch {
            // wait
        }
        await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error("Server did not start in time.");
}

async function run() {
    const serverProc = spawn("node", ["server.js"], {
        env: { ...process.env, PORT: String(TEST_PORT) },
        stdio: ["ignore", "pipe", "pipe"]
    });

    let serverStderr = "";
    serverProc.stderr.on("data", (d) => { serverStderr += d.toString(); });

    const testEmail = `test_${Date.now()}@kiobank.test`;
    const testPhone = `9${Math.floor(100000000 + Math.random() * 899999999)}`;
    let userId = null;

    try {
        await waitForServer();

        // 1. Health & DB Health
        const health = await (await fetch(`${BASE_URL}/api/health`)).json();
        assert.strictEqual(health.success, true, "Health check failed");

        const dbHealth = await (await fetch(`${BASE_URL}/api/database/health`)).json();
        assert.strictEqual(dbHealth.success, true, "DB health check failed");
        assert.strictEqual(dbHealth.connected, true, "DB not connected");

        // 2. Register
        const regRes = await fetch(`${BASE_URL}/api/auth/register`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                fullName: "Test Customer",
                email: testEmail,
                phone: testPhone,
                password: "TestPassword@123"
            })
        });
        const regData = await regRes.json();
        assert.strictEqual(regRes.status, 201, `Register failed: ${regData.message}`);
        assert.ok(/^[0-9]{12}$/.test(regData.accountNumber), "Default account number not 12 digits");
        userId = regData.userId;

        // 3. Login & capture session cookie
        const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: testEmail, password: "TestPassword@123" })
        });
        const loginData = await loginRes.json();
        assert.strictEqual(loginRes.status, 200, `Login failed: ${loginData.message}`);
        const cookie = loginRes.headers.get("set-cookie");
        assert.ok(cookie && cookie.includes("kio.sid="), "Session cookie kio.sid not set");
        const cookieHeader = cookie.split(";")[0];

        const authHeaders = {
            "Content-Type": "application/json",
            Cookie: cookieHeader
        };

        // 4. /me
        const meData = await (await fetch(`${BASE_URL}/api/auth/me`, { headers: authHeaders })).json();
        assert.strictEqual(meData.success, true);
        assert.strictEqual(meData.user.email, testEmail);

        // 5. Accounts: list & open second account
        const accts1 = await (await fetch(`${BASE_URL}/api/accounts`, { headers: authHeaders })).json();
        assert.strictEqual(accts1.accounts.length, 1);
        const acc1Id = accts1.accounts[0].id;

        const openRes = await fetch(`${BASE_URL}/api/accounts`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ accountType: "current" })
        });
        const openData = await openRes.json();
        assert.strictEqual(openRes.status, 201);
        const acc2Id = openData.account.id;
        const acc2Number = openData.account.account_number;

        // 6. Deposit 5000 into acc1
        const depRes = await fetch(`${BASE_URL}/api/transactions/deposit`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ accountId: acc1Id, amount: 5000, description: "Initial deposit" })
        });
        const depData = await depRes.json();
        assert.strictEqual(depRes.status, 201);
        assert.strictEqual(depData.transaction.balanceAfter, 5000);

        // 7. Withdraw 1200 from acc1
        const wdRes = await fetch(`${BASE_URL}/api/transactions/withdraw`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ accountId: acc1Id, amount: 1200, description: "ATM" })
        });
        const wdData = await wdRes.json();
        assert.strictEqual(wdRes.status, 201);
        assert.strictEqual(wdData.transaction.balanceAfter, 3800);

        // 8. Overdraft check
        const badWdRes = await fetch(`${BASE_URL}/api/transactions/withdraw`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ accountId: acc1Id, amount: 99999 })
        });
        assert.strictEqual(badWdRes.status, 400);

        // 9. Transfer 1800 from acc1 to acc2
        const trRes = await fetch(`${BASE_URL}/api/transactions/transfer`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
                sourceAccountId: acc1Id,
                destinationAccountNumber: acc2Number,
                amount: 1800,
                description: "Self transfer"
            })
        });
        const trData = await trRes.json();
        assert.strictEqual(trRes.status, 201);
        assert.strictEqual(trData.transaction.balanceAfter, 2000);

        // Verify acc2 balance is 1800
        const acc2Detail = await (await fetch(`${BASE_URL}/api/accounts/${acc2Id}`, { headers: authHeaders })).json();
        assert.strictEqual(Number(acc2Detail.account.balance), 1800);

        // 10. Transactions list
        const txList = await (await fetch(`${BASE_URL}/api/transactions`, { headers: authHeaders })).json();
        assert.strictEqual(txList.transactions.length, 4); // deposit, withdraw, debit transfer, credit transfer

        // 11. Beneficiaries
        const benRes = await fetch(`${BASE_URL}/api/beneficiaries`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
                beneficiaryName: "Receiver One",
                accountNumber: acc2Number,
                bankName: "KIO BANK",
                ifscCode: "KIOB0000001"
            })
        });
        const benData = await benRes.json();
        assert.strictEqual(benRes.status, 201);

        const delBenRes = await fetch(`${BASE_URL}/api/beneficiaries/${benData.beneficiary.id}`, {
            method: "DELETE",
            headers: authHeaders
        });
        assert.strictEqual(delBenRes.status, 200);

        // 12. PIN Set & Verify
        const pinSetRes = await fetch(`${BASE_URL}/api/auth/pin/set`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ pin: "4321" })
        });
        assert.strictEqual(pinSetRes.status, 200);

        const pinVerifyRes = await fetch(`${BASE_URL}/api/auth/pin/verify`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ pin: "4321" })
        });
        assert.strictEqual(pinVerifyRes.status, 200);

        // 13. Cards Apply & Block
        const cardRes = await fetch(`${BASE_URL}/api/cards/apply`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ accountId: acc1Id, cardType: "credit", cardVariant: "Millennia Royal Blue" })
        });
        const cardData = await cardRes.json();
        assert.strictEqual(cardRes.status, 201);

        const cardBlockRes = await fetch(`${BASE_URL}/api/cards/${cardData.card.id}/status`, {
            method: "PATCH",
            headers: authHeaders,
            body: JSON.stringify({ status: "blocked" })
        });
        assert.strictEqual(cardBlockRes.status, 200);

        // 14. Loans Apply
        const loanRes = await fetch(`${BASE_URL}/api/loans/apply`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ accountId: acc1Id, loanType: "personal", principalAmount: 50000, tenureMonths: 12 })
        });
        assert.strictEqual(loanRes.status, 201);

        // 15. UPI Get & Pay
        const upiGetRes = await fetch(`${BASE_URL}/api/upi`, { headers: authHeaders });
        const upiGetData = await upiGetRes.json();
        assert.strictEqual(upiGetRes.status, 200);
        assert.ok(upiGetData.upi && upiGetData.upi.upi_handle.endsWith("@kiobank"));

        const upiPayRes = await fetch(`${BASE_URL}/api/upi/pay`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
                sourceAccountId: acc1Id,
                recipientUpiId: "merchant@upi",
                amount: 250,
                pin: "4321",
                note: "Coffee"
            })
        });
        assert.strictEqual(upiPayRes.status, 201);

        // 16. Logout
        const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
            method: "POST",
            headers: authHeaders
        });
        assert.strictEqual(logoutRes.status, 200);

        // 13. Forgot password & login with new password
        const fpRes = await fetch(`${BASE_URL}/api/auth/forgot-password`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email: testEmail,
                phone: testPhone,
                newPassword: "NewPassword@456"
            })
        });
        assert.strictEqual(fpRes.status, 200);

        const reloginRes = await fetch(`${BASE_URL}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: testEmail, password: "NewPassword@456" })
        });
        assert.strictEqual(reloginRes.status, 200);

        console.log("ALL_BACKEND_TESTS_PASSED");
    } finally {
        serverProc.kill();
        if (userId) {
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();
                const [accts] = await conn.execute("SELECT id FROM bank_accounts WHERE user_id = ?", [userId]);
                const acctIds = accts.map((a) => a.id);
                if (acctIds.length > 0) {
                    const placeholders = acctIds.map(() => "?").join(",");
                    await conn.execute(`DELETE FROM transaction_entries WHERE account_id IN (${placeholders})`, acctIds);
                    await conn.execute(
                        `DELETE FROM transactions WHERE source_account_id IN (${placeholders}) OR destination_account_id IN (${placeholders})`,
                        [...acctIds, ...acctIds]
                    );
                }
                await conn.execute("DELETE FROM upi_ids WHERE user_id = ?", [userId]);
                await conn.execute("DELETE FROM loans WHERE user_id = ?", [userId]);
                await conn.execute("DELETE FROM cards WHERE user_id = ?", [userId]);
                await conn.execute("DELETE FROM beneficiaries WHERE user_id = ?", [userId]);
                await conn.execute("DELETE FROM bank_accounts WHERE user_id = ?", [userId]);
                await conn.execute("DELETE FROM users WHERE id = ?", [userId]);
                await conn.commit();
            } finally {
                conn.release();
            }
        }
        await pool.end();
        if (serverStderr) {
            console.error("Server stderr:", serverStderr);
        }
    }
}

run().catch((err) => {
    console.error("TEST_FAILED:", err);
    process.exit(1);
});
