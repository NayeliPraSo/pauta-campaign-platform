-- Incorpora el almacenamiento de productos corregidos
-- durante la revisión administrativa de comprobantes.
--
-- La respuesta OCR original permanece intacta.
-- NULL indica que deben utilizarse los productos originales.

ALTER TABLE public.tickets
ADD COLUMN corrected_products JSONB;

-- Garantiza que los productos corregidos se almacenen
-- como un arreglo JSON.

ALTER TABLE public.tickets
ADD CONSTRAINT tickets_corrected_products_check
CHECK (
    corrected_products IS NULL
    OR jsonb_typeof(corrected_products) = 'array'
);

-- Relaciona las revisiones manuales con el administrador
-- responsable, preservando el historial de auditoría.

ALTER TABLE public.ticket_reviews
ADD CONSTRAINT ticket_reviews_reviewer_id_fkey
FOREIGN KEY (reviewer_id)
REFERENCES public.admins(id)
ON DELETE RESTRICT;

-- Las revisiones manuales deben identificar al administrador
-- responsable. Las revisiones automáticas y de sistema
-- pueden conservar un identificador nulo.

ALTER TABLE public.ticket_reviews
ADD CONSTRAINT ticket_reviews_manual_reviewer_check
CHECK (
    review_type <> 'manual'
    OR reviewer_id IS NOT NULL
);
-- Identifica los comprobantes que ya fueron intervenidos
-- por un administrador.
--
-- Evita que un procesamiento automático concurrente
-- sobrescriba las correcciones o decisiones manuales.

ALTER TABLE public.tickets
ADD COLUMN manually_reviewed BOOLEAN NOT NULL DEFAULT FALSE;