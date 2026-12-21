
// ==================================
// KIO BANK AUTHENTICATION FRONTEND
// ==================================

const API_BASE = window.location.port === "5000"
    ? "/api"
    : "http://localhost:5000/api";


// Automatically display current year

document.querySelectorAll(".current-year").forEach(element => {
    element.textContent = new Date().getFullYear();
});


// SHOW / HIDE PASSWORD

document.querySelectorAll(".toggle-password").forEach(button => {

    button.addEventListener("click", function () {

        const targetId = this.dataset.target;
        const passwordInput = document.getElementById(targetId);

        if (!passwordInput) return;

        const isHidden = passwordInput.type === "password";

        passwordInput.type = isHidden ? "text" : "password";

        this.textContent = isHidden ? "Hide" : "Show";

    });

});


// COMMON VALIDATION FUNCTIONS

function isValidEmail(email) {

    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

}


function showError(id, message) {

    const element = document.getElementById(id);

    if (element) {
        element.textContent = message;
    }

}


function clearErrors(form) {

    form.querySelectorAll(".error").forEach(element => {
        element.textContent = "";
    });

    form.querySelectorAll("input").forEach(input => {
        input.classList.remove("invalid");
    });

}


function showMessage(id, message, type) {

    const element = document.getElementById(id);

    if (!element) return;

    element.textContent = message;
    element.className = "form-message " + type;

}


// LOGIN FORM

const loginForm = document.getElementById("loginForm");

if (loginForm) {
    const emailInput = document.getElementById("email");
    const rememberCheckbox = document.getElementById("remember");
    const savedEmail = localStorage.getItem("kio_remember_email");
    if (savedEmail && emailInput) {
        emailInput.value = savedEmail;
        if (rememberCheckbox) rememberCheckbox.checked = true;
    }

    loginForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        clearErrors(loginForm);

        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;

        let valid = true;

        if (!isValidEmail(email)) {

            showError("emailError", "Enter a valid email address.");

            document.getElementById("email").classList.add("invalid");

            valid = false;

        }

        if (password.length === 0) {

            showError("passwordError", "Password is required.");

            document.getElementById("password").classList.add("invalid");

            valid = false;

        }

        if (!valid) {

            showMessage(
                "loginMessage",
                "Please correct the errors above.",
                "failure"
            );

            return;

        }

        if (rememberCheckbox && rememberCheckbox.checked) {
            localStorage.setItem("kio_remember_email", email);
        } else {
            localStorage.removeItem("kio_remember_email");
        }

        showMessage("loginMessage", "Signing in...", "success");

        try {
            const response = await fetch(`${API_BASE}/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ email, password })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                showMessage(
                    "loginMessage",
                    data.message || "Login failed.",
                    "failure"
                );
                return;
            }

            showMessage(
                "loginMessage",
                "Login successful! Redirecting to dashboard...",
                "success"
            );

            setTimeout(() => {
                window.location.href = "../dashboard.html";
            }, 600);
        } catch (error) {
            showMessage(
                "loginMessage",
                "Unable to connect to KIO BANK server. Make sure the backend is running.",
                "failure"
            );
        }

    });

}


// REGISTRATION FORM

const registerForm = document.getElementById("registerForm");

if (registerForm) {

    registerForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        clearErrors(registerForm);

        const name = document.getElementById("fullName").value.trim();

        const email = document.getElementById("regEmail").value.trim();

        const phone = document.getElementById("phone").value.trim();

        const password = document.getElementById("regPassword").value;

        const confirmPassword =
            document.getElementById("confirmPassword").value;

        const terms = document.getElementById("terms").checked;

        let valid = true;


        if (name.length < 3 || !/^[\p{L}][\p{L}\s'.-]*$/u.test(name)) {

            showError("nameError", "Enter a valid name (at least 3 characters).");

            valid = false;

        }


        if (!isValidEmail(email)) {

            showError("regEmailError", "Enter a valid email address.");

            valid = false;

        }


        if (!/^[6-9][0-9]{9}$/.test(phone)) {

            showError("phoneError", "Enter a valid 10-digit Indian mobile number.");

            valid = false;

        }


        const strongPassword =
            /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9])\S{12,}$/.test(password);

        if (!strongPassword) {

            showError(
                "regPasswordError",
                "Use at least 12 characters with uppercase, lowercase, number and special character."
            );

            valid = false;

        }


        if (password !== confirmPassword || confirmPassword.length === 0) {

            showError("confirmError", "Passwords do not match.");

            valid = false;

        }


        if (!terms) {

            showError("termsError", "Please accept the project terms.");

            valid = false;

        }


        if (!valid) {

            showMessage(
                "registerMessage",
                "Please correct the errors above.",
                "failure"
            );

            return;

        }

        showMessage("registerMessage", "Creating your account...", "success");

        try {
            const response = await fetch(`${API_BASE}/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                    fullName: name,
                    email,
                    phone,
                    password
                })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                showMessage(
                    "registerMessage",
                    data.message || "Registration failed.",
                    "failure"
                );
                return;
            }

            showMessage(
                "registerMessage",
                `${data.message} Account No: ${data.accountNumber}. Redirecting to login...`,
                "success"
            );

            setTimeout(() => {
                window.location.href = "login.html";
            }, 1500);
        } catch (error) {
            showMessage(
                "registerMessage",
                "Unable to connect to KIO BANK server. Make sure the backend is running.",
                "failure"
            );
        }

    });

}


// FORGOT PASSWORD FORM

const recoveryForm = document.getElementById("recoveryForm");

if (recoveryForm) {

    recoveryForm.addEventListener("submit", async function(event) {

        event.preventDefault();

        clearErrors(recoveryForm);

        const email = document.getElementById("recoveryEmail").value.trim();
        const phoneInput = document.getElementById("recoveryPhone");
        const newPasswordInput = document.getElementById("recoveryNewPassword");
        const phone = phoneInput ? phoneInput.value.trim() : "";
        const newPassword = newPasswordInput ? newPasswordInput.value : "";

        if (!isValidEmail(email)) {

            showError(
                "recoveryEmailError",
                "Enter a valid email address."
            );

            document.getElementById("recoveryEmail").classList.add("invalid");

            showMessage(
                "recoveryMessage",
                "Please enter a valid email.",
                "failure"
            );

            return;

        }

        if (!/^[6-9][0-9]{9}$/.test(phone)) {
            showError("recoveryPhoneError", "Enter your 10-digit registered mobile number.");
            showMessage("recoveryMessage", "Please enter a valid mobile number.", "failure");
            return;
        }

        if (newPassword.length < 10) {
            showError("recoveryPasswordError", "New password must be at least 10 characters.");
            showMessage("recoveryMessage", "Please enter a stronger new password.", "failure");
            return;
        }

        try {
            const response = await fetch(`${API_BASE}/auth/forgot-password`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ email, phone, newPassword })
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                showMessage("recoveryMessage", data.message || "Could not reset password.", "failure");
                return;
            }

            showMessage("recoveryMessage", `${data.message} Redirecting to login...`, "success");
            setTimeout(() => {
                window.location.href = "login.html";
            }, 1200);
        } catch (error) {
            showMessage("recoveryMessage", "Unable to connect to KIO BANK server.", "failure");
        }

    });

}
