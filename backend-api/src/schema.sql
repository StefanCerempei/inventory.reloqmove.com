-- Tabelele aplicației de inventar. Se creează automat la pornire (db.js → migrate).

-- Echipa RELOQ: administrator (vede tot), dispecer / birou, șofer / șef de echipă.
-- Administratorul și dispecerul intră cu email + parolă; șoferul cu telefon + parolă.
CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    role ENUM('admin', 'developer', 'dispatcher', 'driver') NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NULL,
    phone VARCHAR(20) NULL,
    password_hash VARCHAR(255) NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    session_version INT UNSIGNED NOT NULL DEFAULT 0,
    last_login_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_users_email (email),
    UNIQUE KEY uq_users_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Resetarea parolei prin email (se salvează doar hash-ul tokenului)
CREATE TABLE IF NOT EXISTS password_resets (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_password_resets_token (token_hash),
    KEY idx_password_resets_user (user_id),
    CONSTRAINT fk_password_resets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Jurnal de acțiuni: cine a modificat ce și când (important la disputele de daune)
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NULL,
    action VARCHAR(60) NOT NULL,
    entity VARCHAR(30) NOT NULL,
    entity_id VARCHAR(40) NULL,
    details TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_audit_entity (entity, entity_id),
    KEY idx_audit_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Joburile (comenzile). Request # = numărul jobului, LOT # = seria stickerelor (separate).
CREATE TABLE IF NOT EXISTS jobs (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    request_no VARCHAR(40) NOT NULL,
    lot_no VARCHAR(40) NULL,
    customer_name VARCHAR(120) NOT NULL,
    customer_phone VARCHAR(20) NULL,
    customer_phone2 VARCHAR(20) NULL,
    customer_email VARCHAR(190) NULL,
    pickup_address VARCHAR(255) NULL,
    delivery_address VARCHAR(255) NULL,
    move_date DATE NULL,
    service_type ENUM('residential', 'commercial', 'white_glove', 'high_value') NOT NULL DEFAULT 'residential',
    move_type ENUM('local', 'interstate') NOT NULL DEFAULT 'local',
    storage_in_transit TINYINT(1) NOT NULL DEFAULT 0,
    sticker_color VARCHAR(30) NULL,
    sticker_start INT UNSIGNED NOT NULL DEFAULT 1,
    materials TEXT NULL,
    office_notes TEXT NULL,
    vehicle_type VARCHAR(30) NULL,
    warehouse_name VARCHAR(120) NULL,
    warehouse_address VARCHAR(255) NULL,
    warehouse_unit VARCHAR(40) NULL,
    status ENUM('open', 'completed', 'archived') NOT NULL DEFAULT 'open',
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_jobs_request (request_no),
    KEY idx_jobs_lot (lot_no),
    KEY idx_jobs_status (status, move_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Echipa jobului: un Team Lead și, opțional, alți șoferi
CREATE TABLE IF NOT EXISTS job_drivers (
    job_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    is_lead TINYINT(1) NOT NULL DEFAULT 0,
    PRIMARY KEY (job_id, user_id),
    KEY idx_job_drivers_user (user_id),
    CONSTRAINT fk_job_drivers_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE,
    CONSTRAINT fk_job_drivers_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Etapele de verificare: 2 fără depozitare, 4 cu Storage in Transit
CREATE TABLE IF NOT EXISTS job_stages (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    kind ENUM('pickup', 'warehouse_in', 'warehouse_out', 'delivery') NOT NULL,
    position TINYINT UNSIGNED NOT NULL,
    status ENUM('pending', 'in_progress', 'done') NOT NULL DEFAULT 'pending',
    started_at DATETIME NULL,
    completed_at DATETIME NULL,
    UNIQUE KEY uq_job_stage (job_id, kind),
    CONSTRAINT fk_job_stages_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Catalogul de obiecte, cu volumul standard în CF
CREATE TABLE IF NOT EXISTS catalog_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    room VARCHAR(40) NULL,
    cf DECIMAL(7, 2) NOT NULL DEFAULT 0,
    size ENUM('S', 'M', 'L', 'XL') NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    UNIQUE KEY uq_catalog_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Obiectele din inventar, fiecare cu numărul de sticker. Cele anulate rămân, marcate „voided”.
CREATE TABLE IF NOT EXISTS job_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    sticker_no INT UNSIGNED NOT NULL,
    name VARCHAR(120) NOT NULL,
    catalog_id INT UNSIGNED NULL,
    size ENUM('S', 'M', 'L', 'XL') NULL,
    packed_by ENUM('PBO', 'PBC') NULL,
    conditions VARCHAR(255) NULL,
    wrap ENUM('blanket', 'carton', 'crate') NULL,
    materials VARCHAR(255) NULL,
    cf DECIMAL(7, 2) NOT NULL DEFAULT 0,
    notes VARCHAR(500) NULL,
    voided TINYINT(1) NOT NULL DEFAULT 0,
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_job_sticker (job_id, sticker_no),
    CONSTRAINT fk_job_items_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pozele obiectelor (maxim 3 pe obiect), în baza de date ca să nu se piardă la redeploy
CREATE TABLE IF NOT EXISTS item_photos (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    item_id INT UNSIGNED NOT NULL,
    mime VARCHAR(20) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    data MEDIUMBLOB NOT NULL,
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_item_photos_item (item_id),
    CONSTRAINT fk_item_photos_item FOREIGN KEY (item_id) REFERENCES job_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cele 4 semnături ale jobului: Pickup – Customer / Carrier, Delivery – Customer / Carrier.
-- O semnătură salvată nu se mai înlocuiește (dovadă pentru client și firmă).
CREATE TABLE IF NOT EXISTS job_signatures (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    kind ENUM('pickup_customer', 'pickup_carrier', 'delivery_customer', 'delivery_carrier') NOT NULL,
    signer_name VARCHAR(120) NOT NULL,
    image MEDIUMBLOB NOT NULL,
    agreement TEXT NULL,
    user_id INT UNSIGNED NULL,
    ip VARCHAR(64) NULL,
    user_agent VARCHAR(255) NULL,
    signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_job_signature (job_id, kind),
    CONSTRAINT fk_job_signatures_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bingo: ce sticker a fost bifat la fiecare etapă de verificare, cum (scanare / tastat / Check All), de cine și când
CREATE TABLE IF NOT EXISTS stage_checks (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    stage_id INT UNSIGNED NOT NULL,
    item_id INT UNSIGNED NOT NULL,
    method ENUM('scan', 'manual', 'all') NOT NULL,
    user_id INT UNSIGNED NULL,
    checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_stage_item (stage_id, item_id),
    KEY idx_stage_checks_job (job_id),
    CONSTRAINT fk_stage_checks_stage FOREIGN KEY (stage_id) REFERENCES job_stages (id) ON DELETE CASCADE,
    CONSTRAINT fk_stage_checks_item FOREIGN KEY (item_id) REFERENCES job_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Daunele raportate la o etapă (pe un obiect, după sticker), cu până la 3 poze
CREATE TABLE IF NOT EXISTS damage_reports (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    stage_id INT UNSIGNED NOT NULL,
    item_id INT UNSIGNED NULL,
    sticker_no INT UNSIGNED NULL,
    description VARCHAR(1000) NOT NULL,
    reported_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_damage_job (job_id),
    CONSTRAINT fk_damage_stage FOREIGN KEY (stage_id) REFERENCES job_stages (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS damage_photos (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    damage_id INT UNSIGNED NOT NULL,
    mime VARCHAR(20) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    data MEDIUMBLOB NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_damage_photos_damage (damage_id),
    CONSTRAINT fk_damage_photos_damage FOREIGN KEY (damage_id) REFERENCES damage_reports (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Închiderea unei etape de depozit: cine predă și cine primește, cu ambele semnături.
-- (La Final Delivery semnăturile sunt Delivery – Customer / Carrier, în job_signatures.)
CREATE TABLE IF NOT EXISTS stage_signoffs (
    stage_id INT UNSIGNED NOT NULL PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    handed_name VARCHAR(120) NOT NULL,
    handed_image MEDIUMBLOB NOT NULL,
    received_name VARCHAR(120) NOT NULL,
    received_image MEDIUMBLOB NOT NULL,
    missing_count INT UNSIGNED NOT NULL DEFAULT 0,
    user_id INT UNSIGNED NULL,
    ip VARCHAR(64) NULL,
    user_agent VARCHAR(255) NULL,
    signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_stage_signoffs_stage FOREIGN KEY (stage_id) REFERENCES job_stages (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Setările biroului (linkuri de recenzie, emailuri pentru alerte, valabilitatea linkurilor)
CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(60) NOT NULL PRIMARY KEY,
    v TEXT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Feedback-ul clientului după livrare: Good / Not good, cu mesaj privat către birou
CREATE TABLE IF NOT EXISTS job_feedback (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    job_id INT UNSIGNED NOT NULL,
    rating ENUM('good', 'bad') NOT NULL,
    message TEXT NULL,
    ip VARCHAR(64) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_feedback_job (job_id),
    CONSTRAINT fk_feedback_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- „Needs attention” pe dashboard: ce a marcat biroul ca rezolvat. Reapare doar dacă vine ceva nou după resolved_at.
CREATE TABLE IF NOT EXISTS attention_resolved (
    job_id INT UNSIGNED NOT NULL,
    type ENUM('damage', 'sticker') NOT NULL,
    resolved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_by INT UNSIGNED NULL,
    PRIMARY KEY (job_id, type),
    CONSTRAINT fk_attention_job FOREIGN KEY (job_id) REFERENCES jobs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
