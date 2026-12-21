const API_BASE = window.location.port === "5000"
    ? "/api"
    : "http://localhost:5000/api";

let currentUser = null;
let userAccounts = [];
let userBeneficiaries = [];
let latestTransactions = [];
let balanceUnlocked = false;
let currentTabIndex = 0;
let pinModalMode = "verify"; // 'verify' | 'set'

async function apiRequest(path, options = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        },
        ...options
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
        throw new Error(data.message || "Request failed.");
    }
    return data;
}

function showNotice(message, type = "success") {
    const el = document.getElementById("globalNotice");
    el.textContent = message;
    el.className = `notice ${type}`;
    el.classList.remove("hidden");
    setTimeout(() => el.classList.add("hidden"), 5000);
}

function formatINR(value) {
    return "₹" + Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function switchTab(tabName) {
    const targetBtn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (!targetBtn) return;

    const newIndex = Number(targetBtn.dataset.index || 0);
    const swipeLeft = newIndex < currentTabIndex;
    currentTabIndex = newIndex;

    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    targetBtn.classList.add("active");

    document.querySelectorAll(".tab-page").forEach((page) => {
        page.classList.remove("active", "swipe-left");
    });

    const targetPage = document.getElementById(`tab-${tabName}`);
    if (targetPage) {
        if (swipeLeft) targetPage.classList.add("swipe-left");
        targetPage.classList.add("active");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
}

function updateBalanceDisplay() {
    const total = userAccounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);
    const totalEl = document.getElementById("totalBalanceDisplay");
    const toggleBtn = document.getElementById("toggleBalanceBtn");
    const hintEl = document.getElementById("pinStatusHint");

    if (balanceUnlocked) {
        totalEl.textContent = formatINR(total);
        toggleBtn.textContent = "Hide Balance";
        hintEl.textContent = "Balances unlocked";
    } else {
        totalEl.textContent = "₹ ••••••";
        toggleBtn.textContent = currentUser?.hasPin ? "Unlock Balance (PIN)" : "Set PIN to View Balance";
        hintEl.textContent = currentUser?.hasPin
            ? "Enter your 4-digit Banking PIN to view live balances"
            : "Set a 4-digit Banking PIN to protect & view your balances";
    }

    renderAccounts();
    populateAccountSelects();
}

function openPinModal(mode) {
    pinModalMode = mode;
    const modal = document.getElementById("pinModal");
    const title = document.getElementById("pinModalTitle");
    const desc = document.getElementById("pinModalDesc");
    const input = document.getElementById("pinModalInput");

    if (mode === "set") {
        title.textContent = "Set 4-Digit Banking PIN";
        desc.textContent = "Create a 4-digit PIN to protect your account balance and UPI payments.";
    } else {
        title.textContent = "Enter 4-Digit Banking PIN";
        desc.textContent = "Verify your PIN to unlock and view your account balances.";
    }
    input.value = "";
    modal.classList.remove("hidden");
    input.focus();
}

function populateAccountSelects() {
    const selectIds = [
        "depositAccountId",
        "withdrawAccountId",
        "transferSourceId",
        "upiSourceId",
        "cardAccountId",
        "loanAccountId"
    ];
    const activeAccounts = userAccounts.filter((a) => a.status === "active");

    selectIds.forEach((id) => {
        const select = document.getElementById(id);
        if (!select) return;
        const prev = select.value;
        select.innerHTML = "";
        if (activeAccounts.length === 0) {
            const opt = document.createElement("option");
            opt.value = "";
            opt.textContent = "No active accounts";
            select.appendChild(opt);
            return;
        }
        activeAccounts.forEach((acc) => {
            const opt = document.createElement("option");
            opt.value = acc.id;
            const balText = balanceUnlocked ? formatINR(acc.balance) : "₹ ••••";
            opt.textContent = `${acc.account_number} (${acc.account_type}) - ${balText}`;
            select.appendChild(opt);
        });
        if (prev) select.value = prev;
    });

    const txAcctFilter = document.getElementById("txAccountFilter");
    if (txAcctFilter) {
        const prevFilter = txAcctFilter.value;
        txAcctFilter.innerHTML = `<option value="">All Accounts</option>`;
        userAccounts.forEach((acc) => {
            const opt = document.createElement("option");
            opt.value = acc.id;
            opt.textContent = `${acc.account_number} (${acc.account_type})`;
            txAcctFilter.appendChild(opt);
        });
        txAcctFilter.value = prevFilter;
    }
}

function renderAccounts() {
    const grid = document.getElementById("accountsGrid");
    grid.innerHTML = "";

    if (userAccounts.length === 0) {
        grid.innerHTML = `<p class="muted">No accounts found. Open one above.</p>`;
        return;
    }

    userAccounts.forEach((acc) => {
        const card = document.createElement("div");
        card.className = "account-card";
        card.innerHTML = `
            <div class="acct-top">
                <span>${acc.account_type} Account</span>
                <span>${acc.status}</span>
            </div>
            <div class="acct-number">${acc.account_number}</div>
            <div class="acct-balance">${balanceUnlocked ? formatINR(acc.balance) : "₹ ••••••"}</div>
        `;
        grid.appendChild(card);
    });
}

function renderCards(cards) {
    const grid = document.getElementById("cardsGrid");
    grid.innerHTML = "";

    if (cards.length === 0) {
        grid.innerHTML = `<p class="muted">No ATM/Debit or Credit cards issued yet. Apply above.</p>`;
        return;
    }

    cards.forEach((c) => {
        const maskedNum = `${c.card_number.slice(0, 4)}  ••••  ••••  ${c.card_number.slice(-4)}`;
        const nextStatus = c.status === "active" ? "blocked" : "active";
        const card = document.createElement("div");
        card.className = `visual-card ${c.card_type}`;
        card.innerHTML = `
            <div class="visual-card-top">
                <span>${c.card_variant} (${c.card_type.toUpperCase()})</span>
                <span>${c.status}</span>
            </div>
            <div class="card-chip"></div>
            <div class="visual-card-num">${maskedNum}</div>
            <div class="visual-card-footer">
                <div>
                    <div>EXP ${c.expiry_date}</div>
                    <div>ACCT ${c.account_number}</div>
                </div>
                <div>
                    ${c.card_type === "credit" ? `<div style="margin-bottom:4px;">Limit: ${formatINR(c.credit_limit)}</div>` : ""}
                    <button type="button" class="btn-light btn-small" data-card-toggle="${c.id}" data-next="${nextStatus}">
                        ${c.status === "active" ? "Block Card" : "Unblock Card"}
                    </button>
                </div>
            </div>
        `;
        grid.appendChild(card);
    });

    grid.querySelectorAll("[data-card-toggle]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await apiRequest(`/cards/${btn.dataset.cardToggle}/status`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: btn.dataset.next })
                });
                showNotice("Card status updated.");
                await loadCards();
            } catch (err) {
                showNotice(err.message, "error");
            }
        });
    });
}

function renderLoans(loans) {
    const tbody = document.getElementById("loansBody");
    tbody.innerHTML = "";

    if (loans.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="muted">No loan applications yet.</td></tr>`;
        return;
    }

    loans.forEach((l) => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${l.loan_type.toUpperCase()}</td>
            <td>${formatINR(l.principal_amount)}</td>
            <td>${l.interest_rate}%</td>
            <td>${l.tenure_months} mo</td>
            <td>${formatINR(l.monthly_emi)}</td>
            <td><strong>${l.status.toUpperCase()}</strong></td>
        `;
        tbody.appendChild(tr);
    });
}

function renderBeneficiaries() {
    const tbody = document.getElementById("beneficiariesBody");
    const select = document.getElementById("transferBeneficiarySelect");
    tbody.innerHTML = "";
    select.innerHTML = `<option value="">-- Enter account manually --</option>`;

    if (userBeneficiaries.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="muted">No saved beneficiaries yet.</td></tr>`;
        return;
    }

    userBeneficiaries.forEach((b) => {
        const opt = document.createElement("option");
        opt.value = b.account_number;
        opt.textContent = `${b.beneficiary_name} (${b.account_number})`;
        select.appendChild(opt);

        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${b.beneficiary_name}</td>
            <td><code>${b.account_number}</code></td>
            <td>${b.bank_name}</td>
            <td>${b.ifsc_code}</td>
            <td><button type="button" class="btn-danger btn-small" data-remove-ben="${b.id}">Remove</button></td>
        `;
        tbody.appendChild(tr);
    });

    tbody.querySelectorAll("[data-remove-ben]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await apiRequest(`/beneficiaries/${btn.dataset.removeBen}`, { method: "DELETE" });
                showNotice("Beneficiary removed.");
                await loadBeneficiaries();
            } catch (err) {
                showNotice(err.message, "error");
            }
        });
    });
}

function renderTransactions(transactions) {
    const tbody = document.getElementById("transactionsBody");
    tbody.innerHTML = "";

    if (transactions.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="muted">No transactions recorded yet.</td></tr>`;
        return;
    }

    transactions.forEach((tx) => {
        const tr = document.createElement("tr");
        const entryClass = tx.entry_type === "credit" ? "badge-credit" : "badge-debit";
        const sign = tx.entry_type === "credit" ? "+" : "-";
        tr.innerHTML = `
            <td>${new Date(tx.created_at).toLocaleString()}</td>
            <td><code>${tx.reference_number}</code></td>
            <td>${tx.account_number}</td>
            <td>${tx.transaction_type}</td>
            <td class="${entryClass}">${tx.entry_type.toUpperCase()}</td>
            <td class="${entryClass}">${sign}${formatINR(tx.amount)}</td>
            <td>${balanceUnlocked ? formatINR(tx.balance_after) : "₹ ••••"}</td>
            <td>${tx.description || "-"}</td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadAccounts() {
    const data = await apiRequest("/accounts");
    userAccounts = data.accounts;
    updateBalanceDisplay();
}

async function loadCards() {
    const data = await apiRequest("/cards");
    renderCards(data.cards);
}

async function loadLoans() {
    const data = await apiRequest("/loans");
    renderLoans(data.loans);
}

async function loadUpi() {
    const data = await apiRequest("/upi");
    document.getElementById("myUpiHandle").textContent = data.upi ? data.upi.upi_handle : "Unavailable";
}

async function loadBeneficiaries() {
    const data = await apiRequest("/beneficiaries");
    userBeneficiaries = data.beneficiaries;
    renderBeneficiaries();
}

async function loadTransactions() {
    const accountId = document.getElementById("txAccountFilter")?.value || "";
    const type = document.getElementById("txTypeFilter").value;
    const params = new URLSearchParams();
    if (accountId) params.set("accountId", accountId);
    if (type) params.set("type", type);
    const query = params.toString() ? `?${params.toString()}` : "";
    const data = await apiRequest(`/transactions${query}`);
    latestTransactions = data.transactions;
    renderTransactions(latestTransactions);
}

async function loadAdminData() {
    if (!currentUser || currentUser.role !== "admin") return;

    const [overviewData, usersData, accountsData, loansData, txData] = await Promise.all([
        apiRequest("/admin/overview"),
        apiRequest("/admin/users"),
        apiRequest("/admin/accounts"),
        apiRequest("/admin/loans"),
        apiRequest("/admin/transactions")
    ]);

    const ov = overviewData.overview;
    document.getElementById("adminStats").innerHTML = `
        <div class="stat-box"><div class="stat-label">Total Users</div><div class="stat-val">${ov.totalUsers}</div></div>
        <div class="stat-box"><div class="stat-label">Total Accounts</div><div class="stat-val">${ov.totalAccounts}</div></div>
        <div class="stat-box"><div class="stat-label">Total Bank Balance</div><div class="stat-val">${formatINR(ov.totalBalance)}</div></div>
        <div class="stat-box"><div class="stat-label">Total Transactions</div><div class="stat-val">${ov.totalTransactions}</div></div>
    `;

    const usersBody = document.getElementById("adminUsersBody");
    usersBody.innerHTML = "";
    usersData.users.forEach((u) => {
        const nextStatus = u.status === "active" ? "blocked" : "active";
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td>${u.full_name}</td>
            <td>${u.email}</td>
            <td>${u.role}</td>
            <td>${u.account_count}</td>
            <td>${formatINR(u.total_balance)}</td>
            <td>${u.status}</td>
            <td>
                ${u.id !== currentUser.id
                    ? `<button type="button" class="btn-outline btn-small" data-user-status="${u.id}" data-next="${nextStatus}">Set ${nextStatus}</button>`
                    : `<span class="muted">You</span>`}
            </td>
        `;
        usersBody.appendChild(tr);
    });

    usersBody.querySelectorAll("[data-user-status]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await apiRequest(`/admin/users/${btn.dataset.userStatus}/status`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: btn.dataset.next })
                });
                showNotice("User status updated.");
                await loadAdminData();
            } catch (err) {
                showNotice(err.message, "error");
            }
        });
    });

    const accountsBody = document.getElementById("adminAccountsBody");
    accountsBody.innerHTML = "";
    accountsData.accounts.forEach((a) => {
        const nextStatus = a.status === "active" ? "blocked" : "active";
        const tr = document.createElement("tr");
        tr.innerHTML = `
            <td><code>${a.account_number}</code></td>
            <td>${a.full_name} (${a.email})</td>
            <td>${a.account_type}</td>
            <td>${formatINR(a.balance)}</td>
            <td>${a.status}</td>
            <td><button type="button" class="btn-outline btn-small" data-acct-status="${a.id}" data-next="${nextStatus}">Set ${nextStatus}</button></td>
        `;
        accountsBody.appendChild(tr);
    });

    accountsBody.querySelectorAll("[data-acct-status]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            try {
                await apiRequest(`/admin/accounts/${btn.dataset.acctStatus}/status`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: btn.dataset.next })
                });
                showNotice("Account status updated.");
                await Promise.all([loadAdminData(), loadAccounts()]);
            } catch (err) {
                showNotice(err.message, "error");
            }
        });
    });

    const adminLoansBody = document.getElementById("adminLoansBody");
    adminLoansBody.innerHTML = "";
    if (loansData.loans.length === 0) {
        adminLoansBody.innerHTML = `<tr><td colspan="7" class="muted">No loan applications yet.</td></tr>`;
    } else {
        loansData.loans.forEach((l) => {
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td>${l.full_name}</td>
                <td><code>${l.account_number}</code></td>
                <td>${l.loan_type.toUpperCase()}</td>
                <td>${formatINR(l.principal_amount)}</td>
                <td>${formatINR(l.monthly_emi)}</td>
                <td><strong>${l.status.toUpperCase()}</strong></td>
                <td>
                    ${l.status === "pending"
                        ? `<button type="button" class="btn-primary btn-small" data-loan-act="${l.id}" data-status="approved">Approve</button>
                           <button type="button" class="btn-danger btn-small" data-loan-act="${l.id}" data-status="rejected">Reject</button>`
                        : `<span class="muted">Processed</span>`}
                </td>
            `;
            adminLoansBody.appendChild(tr);
        });
        adminLoansBody.querySelectorAll("[data-loan-act]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                try {
                    await apiRequest(`/admin/loans/${btn.dataset.loanAct}/status`, {
                        method: "PATCH",
                        body: JSON.stringify({ status: btn.dataset.status })
                    });
                    showNotice(`Loan ${btn.dataset.status}.`);
                    await Promise.all([loadAdminData(), loadAccounts(), loadLoans(), loadTransactions()]);
                } catch (err) {
                    showNotice(err.message, "error");
                }
            });
        });
    }

    const adminTxBody = document.getElementById("adminTransactionsBody");
    adminTxBody.innerHTML = "";
    if (txData.transactions.length === 0) {
        adminTxBody.innerHTML = `<tr><td colspan="8" class="muted">No system transactions yet.</td></tr>`;
    } else {
        txData.transactions.forEach((tx) => {
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td>${new Date(tx.created_at).toLocaleString()}</td>
                <td><code>${tx.reference_number}</code></td>
                <td>${tx.transaction_type}</td>
                <td>${tx.source_account_number || "-"}</td>
                <td>${tx.destination_account_number || "-"}</td>
                <td>${formatINR(tx.amount)}</td>
                <td>${tx.status}</td>
                <td>${tx.description || "-"}</td>
            `;
            adminTxBody.appendChild(tr);
        });
    }
}

function updateEmiPreview() {
    const rates = { personal: 11.5, home: 8.5, car: 9.25, education: 7.5 };
    const type = document.getElementById("loanType").value;
    const p = Number(document.getElementById("loanAmount").value || 0);
    const n = Number(document.getElementById("loanTenure").value || 0);
    const preview = document.getElementById("emiPreview");
    if (p < 5000 || n < 6) {
        preview.textContent = "Enter amount ≥ ₹5,000 and tenure ≥ 6 months";
        return;
    }
    const r = rates[type] / 12 / 100;
    const f = Math.pow(1 + r, n);
    const emi = (p * r * f) / (f - 1);
    preview.textContent = `Estimated Monthly EMI (${rates[type]}% p.a.): ${formatINR(emi)}`;
}

async function initDashboard() {
    try {
        const me = await apiRequest("/auth/me");
        currentUser = me.user;
        document.getElementById("userWelcome").textContent = `Welcome, ${currentUser.fullName}`;

        if (currentUser.role === "admin") {
            document.getElementById("userRoleBadge").classList.remove("hidden");
            document.getElementById("adminTabBtn").classList.remove("hidden");
        }

        await Promise.all([loadAccounts(), loadBeneficiaries(), loadCards(), loadLoans(), loadUpi(), loadTransactions()]);
        if (currentUser.role === "admin") {
            await loadAdminData();
        }
    } catch (err) {
        window.location.href = "auth/login.html";
    }
}

// TAB & QUICK TILE NAVIGATION
document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});
document.querySelectorAll(".quick-tile[data-goto]").forEach((tile) => {
    tile.addEventListener("click", () => switchTab(tile.dataset.goto));
});

// PIN BALANCE UNLOCK & SET
document.getElementById("toggleBalanceBtn").addEventListener("click", () => {
    if (balanceUnlocked) {
        balanceUnlocked = false;
        updateBalanceDisplay();
        renderTransactions(latestTransactions);
        return;
    }
    openPinModal(currentUser?.hasPin ? "verify" : "set");
});

document.getElementById("managePinBtn").addEventListener("click", () => openPinModal("set"));
document.getElementById("pinModalCancel").addEventListener("click", () => {
    document.getElementById("pinModal").classList.add("hidden");
});

document.getElementById("pinModalForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = document.getElementById("pinModalInput").value.trim();
    try {
        if (pinModalMode === "set") {
            await apiRequest("/auth/pin/set", { method: "POST", body: JSON.stringify({ pin }) });
            currentUser.hasPin = true;
            balanceUnlocked = true;
            showNotice("4-digit Banking PIN saved and balance unlocked.");
        } else {
            await apiRequest("/auth/pin/verify", { method: "POST", body: JSON.stringify({ pin }) });
            balanceUnlocked = true;
            showNotice("PIN verified. Account balances unlocked.");
        }
        document.getElementById("pinModal").classList.add("hidden");
        updateBalanceDisplay();
        renderTransactions(latestTransactions);
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
    try {
        await apiRequest("/auth/logout", { method: "POST" });
    } finally {
        window.location.href = "auth/login.html";
    }
});

document.getElementById("openAccountForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const accountType = document.getElementById("newAccountType").value;
        const data = await apiRequest("/accounts", { method: "POST", body: JSON.stringify({ accountType }) });
        showNotice(`${data.message} (${data.account.account_number})`);
        await loadAccounts();
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("depositForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const accountId = Number(document.getElementById("depositAccountId").value);
        const amount = document.getElementById("depositAmount").value;
        const description = document.getElementById("depositDesc").value;
        const data = await apiRequest("/transactions/deposit", {
            method: "POST",
            body: JSON.stringify({ accountId, amount, description })
        });
        showNotice(`${data.message} Ref: ${data.transaction.referenceNumber}`);
        e.target.reset();
        await Promise.all([loadAccounts(), loadTransactions()]);
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("withdrawForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const accountId = Number(document.getElementById("withdrawAccountId").value);
        const amount = document.getElementById("withdrawAmount").value;
        const description = document.getElementById("withdrawDesc").value;
        const data = await apiRequest("/transactions/withdraw", {
            method: "POST",
            body: JSON.stringify({ accountId, amount, description })
        });
        showNotice(`${data.message} Ref: ${data.transaction.referenceNumber}`);
        e.target.reset();
        await Promise.all([loadAccounts(), loadTransactions()]);
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("upiPayForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const sourceAccountId = Number(document.getElementById("upiSourceId").value);
        const recipientUpiId = document.getElementById("upiRecipient").value.trim();
        const amount = document.getElementById("upiAmount").value;
        const pin = document.getElementById("upiPin").value.trim();
        const note = document.getElementById("upiNote").value.trim();
        const data = await apiRequest("/upi/pay", {
            method: "POST",
            body: JSON.stringify({ sourceAccountId, recipientUpiId, amount, pin, note })
        });
        showNotice(`${data.message} Ref: ${data.transaction.referenceNumber}`);
        e.target.reset();
        await Promise.all([loadAccounts(), loadTransactions()]);
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("transferBeneficiarySelect").addEventListener("change", (e) => {
    if (e.target.value) document.getElementById("transferDestNumber").value = e.target.value;
});

document.getElementById("transferForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const sourceAccountId = Number(document.getElementById("transferSourceId").value);
        const destinationAccountNumber = document.getElementById("transferDestNumber").value.trim();
        const amount = document.getElementById("transferAmount").value;
        const description = document.getElementById("transferDesc").value;
        const data = await apiRequest("/transactions/transfer", {
            method: "POST",
            body: JSON.stringify({ sourceAccountId, destinationAccountNumber, amount, description })
        });
        showNotice(`${data.message} Ref: ${data.transaction.referenceNumber}`);
        e.target.reset();
        await Promise.all([loadAccounts(), loadTransactions()]);
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("beneficiaryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const beneficiaryName = document.getElementById("benName").value.trim();
        const accountNumber = document.getElementById("benAccount").value.trim();
        const bankName = document.getElementById("benBank").value.trim();
        const ifscCode = document.getElementById("benIfsc").value.trim().toUpperCase();
        await apiRequest("/beneficiaries", {
            method: "POST",
            body: JSON.stringify({ beneficiaryName, accountNumber, bankName, ifscCode })
        });
        showNotice("Beneficiary added successfully.");
        e.target.reset();
        await loadBeneficiaries();
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("applyCardForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const accountId = Number(document.getElementById("cardAccountId").value);
        const cardType = document.getElementById("cardType").value;
        const cardVariant = document.getElementById("cardVariant").value;
        const data = await apiRequest("/cards/apply", {
            method: "POST",
            body: JSON.stringify({ accountId, cardType, cardVariant })
        });
        showNotice(data.message);
        await loadCards();
    } catch (err) {
        showNotice(err.message, "error");
    }
});

["loanType", "loanAmount", "loanTenure"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updateEmiPreview);
});

document.getElementById("applyLoanForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const accountId = Number(document.getElementById("loanAccountId").value);
        const loanType = document.getElementById("loanType").value;
        const principalAmount = document.getElementById("loanAmount").value;
        const tenureMonths = Number(document.getElementById("loanTenure").value);
        const data = await apiRequest("/loans/apply", {
            method: "POST",
            body: JSON.stringify({ accountId, loanType, principalAmount, tenureMonths })
        });
        showNotice(data.message);
        await Promise.all([loadLoans(), loadAdminData()]);
    } catch (err) {
        showNotice(err.message, "error");
    }
});

document.getElementById("txAccountFilter").addEventListener("change", loadTransactions);
document.getElementById("txTypeFilter").addEventListener("change", loadTransactions);
document.getElementById("printStatementBtn").addEventListener("click", () => window.print());
document.getElementById("downloadStatementBtn").addEventListener("click", () => {
    if (latestTransactions.length === 0) {
        showNotice("No transactions available to export.", "error");
        return;
    }
    const headers = ["Date", "Reference", "Account", "Type", "Entry", "Amount", "Balance After", "Description"];
    const rows = latestTransactions.map((tx) => [
        new Date(tx.created_at).toISOString(),
        tx.reference_number,
        tx.account_number,
        tx.transaction_type,
        tx.entry_type,
        tx.amount,
        tx.balance_after,
        `"${String(tx.description || "").replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kio-bank-statement-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
});
document.getElementById("refreshAdminBtn").addEventListener("click", loadAdminData);

initDashboard();
