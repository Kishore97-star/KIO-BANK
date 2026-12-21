
USE kio_bank;

-- 1. CUSTOMER AND ADMIN USERS
CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(20) UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('customer', 'admin') NOT NULL DEFAULT 'customer',
    status ENUM('active', 'blocked') NOT NULL DEFAULT 'active',
    pin_hash VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;


-- 2. BANK ACCOUNTS
CREATE TABLE IF NOT EXISTS bank_accounts (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    account_number CHAR(12) NOT NULL UNIQUE,
    account_type ENUM('savings', 'current') NOT NULL DEFAULT 'savings',
    balance DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    status ENUM('active', 'blocked', 'closed')
        NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_account_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_account_balance
        CHECK (balance >= 0)
) ENGINE=InnoDB;


-- 3. SAVED BENEFICIARIES
CREATE TABLE IF NOT EXISTS beneficiaries (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    beneficiary_name VARCHAR(120) NOT NULL,
    account_number CHAR(12) NOT NULL,
    bank_name VARCHAR(120) NOT NULL,
    ifsc_code CHAR(11) NOT NULL,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_beneficiary_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;


-- 4. TRANSACTIONS
CREATE TABLE IF NOT EXISTS transactions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reference_number VARCHAR(40) NOT NULL UNIQUE,

    transaction_type ENUM(
        'deposit',
        'withdrawal',
        'transfer'
    ) NOT NULL,

    source_account_id BIGINT UNSIGNED NULL,
    destination_account_id BIGINT UNSIGNED NULL,

    amount DECIMAL(15,2) NOT NULL,

    status ENUM(
        'pending',
        'completed',
        'failed'
    ) NOT NULL DEFAULT 'pending',

    description VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_transaction_source
        FOREIGN KEY (source_account_id)
        REFERENCES bank_accounts(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_transaction_destination
        FOREIGN KEY (destination_account_id)
        REFERENCES bank_accounts(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_transaction_amount
        CHECK (amount > 0),

    INDEX idx_transaction_source (source_account_id),
    INDEX idx_transaction_destination (destination_account_id),
    INDEX idx_transaction_created (created_at)
) ENGINE=InnoDB;


-- 5. TRANSACTION LEDGER ENTRIES
CREATE TABLE IF NOT EXISTS transaction_entries (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,

    transaction_id BIGINT UNSIGNED NOT NULL,
    account_id BIGINT UNSIGNED NOT NULL,

    entry_type ENUM('debit', 'credit') NOT NULL,

    amount DECIMAL(15,2) NOT NULL,
    balance_after DECIMAL(15,2) NOT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_entry_transaction
        FOREIGN KEY (transaction_id)
        REFERENCES transactions(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_entry_account
        FOREIGN KEY (account_id)
        REFERENCES bank_accounts(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_entry_amount
        CHECK (amount > 0),

    INDEX idx_entry_account (account_id),
    INDEX idx_entry_transaction (transaction_id)
) ENGINE=InnoDB;


-- 6. DEBIT / ATM & CREDIT CARDS
CREATE TABLE IF NOT EXISTS cards (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    account_id BIGINT UNSIGNED NOT NULL,
    card_type ENUM('debit', 'credit') NOT NULL,
    card_variant VARCHAR(60) NOT NULL DEFAULT 'Classic Blue',
    card_number CHAR(16) NOT NULL UNIQUE,
    expiry_date CHAR(5) NOT NULL,
    credit_limit DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    status ENUM('active', 'blocked') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_card_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_card_account
        FOREIGN KEY (account_id) REFERENCES bank_accounts(id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;


-- 7. LOANS
CREATE TABLE IF NOT EXISTS loans (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    account_id BIGINT UNSIGNED NOT NULL,
    loan_type ENUM('personal', 'home', 'car', 'education') NOT NULL,
    principal_amount DECIMAL(15,2) NOT NULL,
    interest_rate DECIMAL(5,2) NOT NULL,
    tenure_months INT UNSIGNED NOT NULL,
    monthly_emi DECIMAL(15,2) NOT NULL,
    status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_loan_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_loan_account
        FOREIGN KEY (account_id) REFERENCES bank_accounts(id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;


-- 8. UPI HANDLES
CREATE TABLE IF NOT EXISTS upi_ids (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    account_id BIGINT UNSIGNED NOT NULL,
    upi_handle VARCHAR(100) NOT NULL UNIQUE,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_upi_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_upi_account
        FOREIGN KEY (account_id) REFERENCES bank_accounts(id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;
