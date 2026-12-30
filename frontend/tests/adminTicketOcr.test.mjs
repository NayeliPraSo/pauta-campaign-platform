/**
 * Pruebas de presentación de evidencia OCR.
 *
 * Utilizan el ejecutor nativo de Node.js y no requieren
 * navegador, PostgreSQL, Veryfi ni dependencias nuevas.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  obtenerDatosOcr,
} from "../src/lib/adminTicketOcr.ts";

/** Construir los campos que consume el extractor. */
function ticket(ocrData, extra = {}) {
  return {
    ocrData,
    veryfiDocumentId: null,
    products: [],
    correctedProducts: null,
    ...extra,
  };
}

test("reconoce las tres clasificaciones exactas", () => {
  const classifications = [
    ["Fraud", "danger"],
    ["Not Fraud", "success"],
    ["Requires Review", "warning"],
  ];

  for (const [decision, tone] of classifications) {
    const view = obtenerDatosOcr(
      ticket({
        meta: {
          fraud: { decision },
        },
      }),
    );

    assert.equal(view.decision.original, decision);
    assert.equal(view.decision.tone, tone);
  }
});

test("no deriva una clasificación del color ni de la puntuación", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        fraud: {
          score: 100,
          color: "red",
          decision: "fraud",
        },
      },
    }),
  );

  assert.equal(view.decision.tone, "neutral");
  assert.equal(view.fraudScore, 100);
  assert.equal(view.decision.original, "fraud");
});

test("distingue OCR ausente de una respuesta sin clasificación", () => {
  const values = [
    null,
    undefined,
    [],
    "texto",
    42,
  ];

  for (const invalid of values) {
    const view = obtenerDatosOcr(
      ticket(invalid),
    );

    assert.equal(view.hasOcr, false);
    assert.equal(view.duplicate, null);
    assert.equal(view.warnings, null);
  }

  assert.equal(
    obtenerDatosOcr(ticket({})).hasOcr,
    true,
  );
});

test("conserva cero y puntuaciones decimales sin escalarlas", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        ocr_score: 0,
        fraud: {
          score: 0.75,
        },
      },
    }),
  );

  assert.equal(view.ocrScore, 0);
  assert.equal(view.fraudScore, 0.75);
});

test("no convierte cadenas numéricas ni valores no finitos", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        ocr_score: "98",
        fraud: {
          score: Infinity,
        },
      },
    }),
  );

  assert.equal(view.ocrScore, null);
  assert.equal(view.fraudScore, null);
});

test("conserva duplicidad y coincidencias por separado, sin URLs", () => {
  const view = obtenerDatosOcr(
    ticket({
      is_duplicate: false,
      duplicate_of: 77,
      meta: {
        duplicates: [
          {
            id: 88,
            score: 0,
            url: "https://example.invalid/private",
          },
          {
            id: Number.MAX_SAFE_INTEGER + 1,
            score: 90,
          },
          null,
        ],
      },
    }),
  );

  assert.equal(view.duplicate, false);

  assert.equal(view.duplicateOf, "77");

  assert.deepEqual(view.matches, [
    {
      id: "88",
      score: 0,
    },
    {
      id: null,
      score: 90,
    },
  ]);

  assert.equal(
    obtenerDatosOcr(
      ticket({ is_duplicate: "true" }),
    ).duplicate,
    null,
  );
});

test("distingue listas vacías y ausentes", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        duplicates: [],
        warnings: [],
        fraud: {
          types: [],
        },
      },
    }),
  );

  assert.deepEqual(view.matches, []);
  assert.deepEqual(view.warnings, []);
  assert.deepEqual(view.types, []);

  assert.equal(
    obtenerDatosOcr(ticket({})).types,
    null,
  );
});

test("separa señales, detalles, revisión y advertencias", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        fraud: {
          decision: "Fraud",
          attribution: "provider",

          types: [
            "generated_document",
            null,
            1,
            "new_signal",
          ],

          digital_tampering_fields: [
            "total",
          ],

          details: {
            generated_document: {
              description: "Aviso original",
              reasons: [
                {
                  name: "name",
                  description: "description",
                  value: "omitido",
                },
                false,
              ],
            },
          },
        },

        fraud_review: {
          decision: "Review",
          types: [
            "generated_document",
          ],
        },

        warnings: [
          {
            type: "blur",
            message: "Mensaje original",
          },
          null,
        ],
      },
    }),
  );

  assert.deepEqual(
    view.types,
    [
      "generated_document",
      "new_signal",
    ],
  );

  assert.deepEqual(
    view.tamperedFields,
    ["total"],
  );

  assert.equal(
    view.attribution,
    "provider",
  );

  assert.deepEqual(view.details, [
    {
      code: "generated_document",
      description: "Aviso original",
      reasons: [
        {
          name: "name",
          description: "description",
        },
      ],
    },
  ]);

  assert.equal(
    view.providerReviewDecision,
    "Review",
  );

  assert.deepEqual(view.warnings, [
    {
      type: "blur",
      message: "Mensaje original",
    },
  ]);
});

test("usa los productos vigentes y conserva un arreglo corregido vacío", () => {
  const original = {
    description: "Original",
    quantity: 0,
    total: 5,
  };

  const view = obtenerDatosOcr(
    ticket(
      {
        line_items: [original],
      },
      {
        products: [],
        correctedProducts: [],
      },
    ),
  );

  assert.equal(view.corrected, true);

  assert.deepEqual(view.products, []);

  assert.deepEqual(
    view.originalProducts,
    [original],
  );

  const uncorrected = obtenerDatosOcr(
    ticket(
      {
        line_items: [original],
      },
      {
        products: [original],
      },
    ),
  );

  assert.equal(
    uncorrected.corrected,
    false,
  );

  assert.deepEqual(
    uncorrected.products,
    [original],
  );

  assert.equal(
    uncorrected.originalProducts,
    null,
  );
});

test("mantiene productos corregidos sin OCR y datos faltantes como null", () => {
  const view = obtenerDatosOcr(
    ticket(null, {
      products: [
        {
          description: "<img src=x>",
          quantity: "1",
          total: 0,
        },
        null,
      ],

      correctedProducts: [],
    }),
  );

  assert.equal(view.corrected, true);

  assert.deepEqual(view.products, [
    {
      description: "<img src=x>",
      quantity: null,
      total: 0,
    },
  ]);
});

test("tolera estructuras inesperadas sin lanzar excepciones", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        fraud: [],
        duplicates: {},
        warnings: 5,
        fraud_review: false,
      },
    }),
  );

  assert.equal(view.details, null);
  assert.equal(view.matches, null);
  assert.equal(view.warnings, null);
});

test("no presenta colecciones completamente inválidas como ausencia de alertas", () => {
  const view = obtenerDatosOcr(
    ticket({
      meta: {
        fraud: {
          types: [null],
          details: {
            invalid: false,
          },
        },
        warnings: [42],
        duplicates: [null],
      },
    }),
  );

  assert.equal(view.types, null);
  assert.equal(view.details, null);
  assert.equal(view.warnings, null);
  assert.equal(view.matches, null);
});