-- Crear las cuentas administrativas de la campaña.
-- Las cuentas son independientes de los participantes y no
-- disponen de un mecanismo de registro público.

CREATE TABLE admins (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Evitar cuentas duplicadas independientemente del uso
-- de mayúsculas o minúsculas en el correo electrónico.
CREATE UNIQUE INDEX admins_email_unique
    ON admins (LOWER(email));