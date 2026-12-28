/**
 * Rutas de autenticación administrativa.
 *
 * Aplica controles de origen, limitación de intentos y
 * autorización independiente de los participantes.
 */

import { Router } from "express";
import { rateLimit } from "express-rate-limit";

import {
  loginAdminController,
  logoutAdminController,
  getCurrentAdminController,
} from "./adminAuth.controller.js";

import {
  requireAdminAuth,
} from "./middlewares/requireAdminAuth.middleware.js";

import {
  requireTrustedOrigin,
} from "../../auth/middlewares/requireTrustedOrigin.middleware.js";

// Limitar los intentos administrativos de manera independiente
// para no compartir contadores con el acceso de participantes.
const adminLoginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Demasiados intentos de inicio de sesión. Inténtalo nuevamente más tarde.",
  },
});

/** Router de autenticación administrativa. */
export const adminAuthRouter = Router();

// Evitar almacenar respuestas de autenticación en caché.
adminAuthRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

adminAuthRouter.post(
  "/login",
  requireTrustedOrigin,
  adminLoginRateLimit,
  loginAdminController,
);

adminAuthRouter.get(
  "/me",
  requireAdminAuth,
  getCurrentAdminController,
);

adminAuthRouter.post(
  "/logout",
  requireTrustedOrigin,
  logoutAdminController,
);