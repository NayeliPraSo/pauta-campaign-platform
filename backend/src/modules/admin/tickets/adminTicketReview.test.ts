
/**
 * Pruebas unitarias de la revisión administrativa de comprobantes.
 *
 * Verifican la validación de solicitudes de corrección,
 * aprobación y rechazo, incluyendo los campos autorizados,
 * formatos, justificaciones y versiones.
 *
 * Estas pruebas no realizan consultas a PostgreSQL ni
 * solicitudes a Veryfi.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  AdminTicketReviewValidationError,
  validateAdminTicketCorrection,
  validateAdminTicketReview,
} from "./adminTicketReview.service.js";

/**
 * Contexto válido reutilizado en las solicitudes de prueba.
 */
const validContext = {
  reason: "Información verificada en el comprobante original.",
  expectedVersion: "2026-12-16 12:00:00.123456+00",
};

/**
 * Construir una solicitud de corrección con un contexto válido.
 *
 * Los cambios se reciben como unknown para permitir probar
 * tanto solicitudes válidas como entradas incorrectas.
 */
function createCorrectionRequest(changes: unknown) {
  return {
    ...validContext,
    changes,
  };
}

// ============================================================
// VALIDACIÓN DE CORRECCIONES ADMINISTRATIVAS
// ============================================================

test("acepta una corrección con todos los campos autorizados", () => {
  const result = validateAdminTicketCorrection(
    createCorrectionRequest({
      merchantName: "Walmart",
      purchaseDate: "2026-12-15",
      totalAmount: 185.50,
      currency: "MXN",
      ticketNumber: "000123456",
      products: [
        {
          description: "Coca-Cola 600 ml",
          quantity: 2,
          total: 40,
        },
      ],
    }),
  );

  assert.deepEqual(result, {
    ...validContext,
    changes: {
      merchantName: "Walmart",
      purchaseDate: "2026-12-15",
      totalAmount: 185.50,
      currency: "MXN",
      ticketNumber: "000123456",
      products: [
        {
          description: "Coca-Cola 600 ml",
          quantity: 2,
          total: 40,
        },
      ],
    },
  });
});

test("acepta una corrección parcial sin agregar campos adicionales", () => {
  const result = validateAdminTicketCorrection(
    createCorrectionRequest({
      totalAmount: 150,
    }),
  );

  assert.deepEqual(result.changes, {
    totalAmount: 150,
  });
});

test("normaliza los espacios y la moneda de una corrección", () => {
  const result = validateAdminTicketCorrection({
    reason: "  Corrección verificada.  ",
    expectedVersion: `  ${validContext.expectedVersion}  `,
    changes: {
      merchantName: "  Walmart  ",
      currency: " mxn ",
      ticketNumber: " 000123 ",
      products: [
        {
          description: "  Coca-Cola 600 ml  ",
        },
      ],
    },
  });

  assert.deepEqual(result, {
    reason: "Corrección verificada.",
    expectedVersion: validContext.expectedVersion,
    changes: {
      merchantName: "Walmart",
      currency: "MXN",
      ticketNumber: "000123",
      products: [
        {
          description: "Coca-Cola 600 ml",
        },
      ],
    },
  });
});

test("permite eliminar datos escalares mediante valores nulos", () => {
  const changes = {
    merchantName: null,
    purchaseDate: null,
    totalAmount: null,
    currency: null,
    ticketNumber: null,
  };

  const result = validateAdminTicketCorrection(
    createCorrectionRequest(changes),
  );

  assert.deepEqual(result.changes, changes);
});

test("acepta un arreglo vacío de productos corregidos", () => {
  const result = validateAdminTicketCorrection(
    createCorrectionRequest({
      products: [],
    }),
  );

  assert.deepEqual(result.changes, {
    products: [],
  });
});

test("rechaza una solicitud de corrección sin cambios", () => {
  assert.throws(
    () =>
      validateAdminTicketCorrection(
        createCorrectionRequest({}),
      ),
    AdminTicketReviewValidationError,
  );
});

test("rechaza estructuras de corrección inválidas", () => {
  const invalidRequests: unknown[] = [
    null,
    undefined,
    [],
    "corrección",
    123,
    {},
    { ...validContext },
    createCorrectionRequest(null),
    createCorrectionRequest([]),
    createCorrectionRequest("Walmart"),
    createCorrectionRequest(150),
  ];

  for (const request of invalidRequests) {
    assert.throws(
      () => validateAdminTicketCorrection(request),
      AdminTicketReviewValidationError,
    );
  }
});

// ============================================================
// PROTECCIÓN DE CAMPOS NO EDITABLES
// ============================================================

test("impide modificar campos protegidos del comprobante", () => {
  const protectedFields = [
    "id",
    "participantId",
    "participant_id",
    "status",
    "fileHash",
    "file_hash",
    "filePath",
    "file_path",
    "ocrData",
    "ocr_data",
    "veryfiDocumentId",
    "veryfi_document_id",
    "rejectionReason",
    "reviewerId",
    "manuallyReviewed",
    "manually_reviewed",
    "createdAt",
    "created_at",
    "updatedAt",
    "updated_at",
    "reviewedAt",
    "reviewed_at",
  ];

  for (const field of protectedFields) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            merchantName: "Walmart",
            [field]: "valor no autorizado",
          }),
        ),
      AdminTicketReviewValidationError,
      `El campo ${field} no debe ser editable.`,
    );
  }
});

test("rechaza propiedades adicionales en la solicitud de corrección", () => {
  const request = {
    ...createCorrectionRequest({
      totalAmount: 150,
    }),
    reviewerId: "99",
  };

  assert.throws(
    () => validateAdminTicketCorrection(request),
    AdminTicketReviewValidationError,
  );
});

// ============================================================
// VALIDACIÓN DE JUSTIFICACIONES Y VERSIONES
// ============================================================

test("exige una justificación válida para corregir un comprobante", () => {
  const invalidReasons: unknown[] = [
    undefined,
    null,
    "",
    "   ",
    123,
    {},
    [],
    "a".repeat(2001),
    "Texto con carácter nulo\0",
  ];

  for (const reason of invalidReasons) {
    assert.throws(
      () =>
        validateAdminTicketCorrection({
          ...createCorrectionRequest({
            totalAmount: 150,
          }),
          reason,
        }),
      AdminTicketReviewValidationError,
    );
  }
});

test("exige una versión válida para corregir un comprobante", () => {
  const invalidVersions: unknown[] = [
    undefined,
    null,
    "",
    "   ",
    123,
    {},
    [],
    "a".repeat(101),
    "versión\0",
  ];

  for (const expectedVersion of invalidVersions) {
    assert.throws(
      () =>
        validateAdminTicketCorrection({
          ...createCorrectionRequest({
            totalAmount: 150,
          }),
          expectedVersion,
        }),
      AdminTicketReviewValidationError,
    );
  }
});

test("acepta los límites máximos de justificación y versión", () => {
  const reason = "a".repeat(2000);
  const expectedVersion = "v".repeat(100);

  const result = validateAdminTicketCorrection({
    reason,
    expectedVersion,
    changes: {
      totalAmount: 150,
    },
  });

  assert.equal(result.reason, reason);
  assert.equal(result.expectedVersion, expectedVersion);
});

// ============================================================
// VALIDACIÓN DE CAMPOS EDITABLES
// ============================================================

test("rechaza nombres de comercio inválidos", () => {
  const invalidValues: unknown[] = [
    "",
    "   ",
    123,
    {},
    [],
    "a".repeat(256),
    "Comercio\0",
  ];

  for (const merchantName of invalidValues) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            merchantName,
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

test("acepta fechas de compra válidas", () => {
  const validDates = [
    "2026-12-15",
    "2024-02-29",
    "2026-01-01",
  ];

  for (const purchaseDate of validDates) {
    const result = validateAdminTicketCorrection(
      createCorrectionRequest({
        purchaseDate,
      }),
    );

    assert.equal(
      result.changes.purchaseDate,
      purchaseDate,
    );
  }
});

test("rechaza fechas de compra inválidas o inexistentes", () => {
  const invalidDates: unknown[] = [
    "",
    "15/12/2026",
    "2026-1-5",
    "2026-13-01",
    "2026-00-15",
    "2026-02-29",
    "2026-02-30",
    "2026-04-31",
    "2026-12-00",
    "2026-12-32",
    "2026-12-15T12:00:00Z",
    20261215,
    {},
  ];

  for (const purchaseDate of invalidDates) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            purchaseDate,
          }),
        ),
      AdminTicketReviewValidationError,
      `La fecha ${String(purchaseDate)} debe rechazarse.`,
    );
  }
});

test("acepta importes numéricos válidos", () => {
  const validAmounts = [
    0,
    0.01,
    150,
    150.50,
    9999999999.99,
  ];

  for (const totalAmount of validAmounts) {
    const result = validateAdminTicketCorrection(
      createCorrectionRequest({
        totalAmount,
      }),
    );

    assert.equal(
      result.changes.totalAmount,
      totalAmount,
    );
  }
});

test("rechaza importes inválidos o fuera de los límites", () => {
  const invalidAmounts: unknown[] = [
    -1,
    -0.01,
    150.123,
    10000000000,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "150.00",
    "",
    {},
    [],
  ];

  for (const totalAmount of invalidAmounts) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            totalAmount,
          }),
        ),
      AdminTicketReviewValidationError,
      `El importe ${String(totalAmount)} debe rechazarse.`,
    );
  }
});

test("normaliza los códigos de moneda a mayúsculas", () => {
  for (const currency of ["mxn", "Mxn", "MXN"]) {
    const result = validateAdminTicketCorrection(
      createCorrectionRequest({
        currency,
      }),
    );

    assert.equal(result.changes.currency, "MXN");
  }
});

test("rechaza formatos de moneda inválidos", () => {
  const invalidCurrencies: unknown[] = [
    "",
    "   ",
    "MX",
    "MXNN",
    "123",
    "M1N",
    "$",
    123,
    {},
    [],
  ];

  for (const currency of invalidCurrencies) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            currency,
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

test("conserva los ceros iniciales del número de ticket", () => {
  const result = validateAdminTicketCorrection(
    createCorrectionRequest({
      ticketNumber: "0000123456",
    }),
  );

  assert.equal(
    result.changes.ticketNumber,
    "0000123456",
  );
});

test("rechaza números de ticket inválidos", () => {
  const invalidTicketNumbers: unknown[] = [
    "",
    "   ",
    123456,
    {},
    [],
    "a".repeat(101),
    "123\0",
  ];

  for (const ticketNumber of invalidTicketNumbers) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            ticketNumber,
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

// ============================================================
// VALIDACIÓN DE PRODUCTOS CORREGIDOS
// ============================================================

test("acepta productos con descripción y campos opcionales", () => {
  const products = [
    {
      description: "Coca-Cola 600 ml",
      quantity: 2,
      total: 40,
    },
    {
      description: "Sprite 600 ml",
    },
    {
      description: "Producto por peso",
      quantity: 0.5,
      total: 25.50,
    },
  ];

  const result = validateAdminTicketCorrection(
    createCorrectionRequest({
      products,
    }),
  );

  assert.deepEqual(
    result.changes.products,
    products,
  );
});

test("rechaza estructuras de productos inválidas", () => {
  const invalidProducts: unknown[] = [
    null,
    {},
    "Coca-Cola",
    123,
    [null],
    [123],
    ["Coca-Cola"],
    [[]],
    [{}],
    [
      {
        description: "Coca-Cola",
        unauthorizedField: true,
      },
    ],
  ];

  for (const products of invalidProducts) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            products,
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

test("exige una descripción válida para cada producto", () => {
  const invalidDescriptions: unknown[] = [
    undefined,
    null,
    "",
    "   ",
    123,
    {},
    [],
    "a".repeat(501),
    "Producto\0",
  ];

  for (const description of invalidDescriptions) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            products: [
              {
                description,
              },
            ],
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

test("rechaza cantidades de producto inválidas", () => {
  const invalidQuantities: unknown[] = [
    null,
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    "2",
    {},
    [],
  ];

  for (const quantity of invalidQuantities) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            products: [
              {
                description: "Coca-Cola 600 ml",
                quantity,
              },
            ],
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

test("rechaza importes de producto inválidos", () => {
  const invalidTotals: unknown[] = [
    null,
    -1,
    20.123,
    10000000000,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "20.00",
    {},
    [],
  ];

  for (const total of invalidTotals) {
    assert.throws(
      () =>
        validateAdminTicketCorrection(
          createCorrectionRequest({
            products: [
              {
                description: "Coca-Cola 600 ml",
                total,
              },
            ],
          }),
        ),
      AdminTicketReviewValidationError,
    );
  }
});

// ============================================================
// VALIDACIÓN DE APROBACIONES Y RECHAZOS MANUALES
// ============================================================

test("acepta una solicitud de aprobación manual válida", () => {
  const result = validateAdminTicketReview({
    ...validContext,
    status: "approved",
  });

  assert.deepEqual(result, {
    ...validContext,
    status: "approved",
  });
});

test("acepta una solicitud de rechazo manual válida", () => {
  const result = validateAdminTicketReview({
    ...validContext,
    status: "rejected",
  });

  assert.deepEqual(result, {
    ...validContext,
    status: "rejected",
  });
});

test("normaliza la justificación y versión de una revisión", () => {
  const result = validateAdminTicketReview({
    status: "approved",
    reason: "  Comprobante verificado.  ",
    expectedVersion: `  ${validContext.expectedVersion}  `,
  });

  assert.deepEqual(result, {
    status: "approved",
    reason: "Comprobante verificado.",
    expectedVersion: validContext.expectedVersion,
  });
});

test("rechaza decisiones administrativas no autorizadas", () => {
  const invalidStatuses: unknown[] = [
    undefined,
    null,
    "",
    "pending",
    "processing",
    "requires_review",
    "APPROVED",
    "REJECTED",
    "approved ",
    "invalid",
    123,
    true,
    {},
    [],
  ];

  for (const status of invalidStatuses) {
    assert.throws(
      () =>
        validateAdminTicketReview({
          ...validContext,
          status,
        }),
      AdminTicketReviewValidationError,
      `La decisión ${String(status)} debe rechazarse.`,
    );
  }
});

test("rechaza estructuras de revisión inválidas", () => {
  const invalidRequests: unknown[] = [
    undefined,
    null,
    [],
    {},
    "approved",
    123,
  ];

  for (const request of invalidRequests) {
    assert.throws(
      () => validateAdminTicketReview(request),
      AdminTicketReviewValidationError,
    );
  }
});

test("exige una justificación para aprobar o rechazar", () => {
  const invalidReasons: unknown[] = [
    undefined,
    null,
    "",
    "   ",
    123,
    {},
    [],
    "a".repeat(2001),
    "Justificación\0",
  ];

  for (const status of ["approved", "rejected"]) {
    for (const reason of invalidReasons) {
      assert.throws(
        () =>
          validateAdminTicketReview({
            ...validContext,
            status,
            reason,
          }),
        AdminTicketReviewValidationError,
      );
    }
  }
});

test("exige una versión para aprobar o rechazar", () => {
  const invalidVersions: unknown[] = [
    undefined,
    null,
    "",
    "   ",
    123,
    {},
    [],
    "a".repeat(101),
    "versión\0",
  ];

  for (const status of ["approved", "rejected"]) {
    for (const expectedVersion of invalidVersions) {
      assert.throws(
        () =>
          validateAdminTicketReview({
            ...validContext,
            status,
            expectedVersion,
          }),
        AdminTicketReviewValidationError,
      );
    }
  }
});

test("impide corregir campos mediante una solicitud de revisión", () => {
  const request = {
    ...validContext,
    status: "approved",
    changes: {
      totalAmount: 150,
    },
  };

  assert.throws(
    () => validateAdminTicketReview(request),
    AdminTicketReviewValidationError,
  );
});

test("impide proporcionar manualmente la identidad del revisor", () => {
  const request = {
    ...validContext,
    status: "approved",
    reviewerId: "99",
  };

  assert.throws(
    () => validateAdminTicketReview(request),
    AdminTicketReviewValidationError,
  );
});
