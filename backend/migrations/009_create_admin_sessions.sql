-- Almacenar las sesiones administrativas de forma independiente
-- de las sesiones de participantes.
-- Únicamente se conserva el hash del token de autenticación.

CREATE TABLE admin_sessions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    admin_id BIGINT NOT NULL
        REFERENCES admins(id)
        ON DELETE CASCADE,

    token_hash CHAR(64) NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at TIMESTAMPTZ,

    CONSTRAINT admin_sessions_expiration_check
        CHECK (expires_at > created_at)
);

-- Facilitar la consulta de sesiones por administrador.
CREATE INDEX admin_sessions_admin_id_idx
    ON admin_sessions (admin_id);

-- Facilitar las consultas relacionadas con la expiración.
CREATE INDEX admin_sessions_expires_at_idx
    ON admin_sessions (expires_at);