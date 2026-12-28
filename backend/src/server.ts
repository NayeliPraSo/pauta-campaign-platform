
import "dotenv/config";

import express from "express";
import cors from "cors";
import helmet from "helmet";

import { checkDatabaseConnection, pool } from "./database/connection.js";
import { ticketsRouter } from "./modules/tickets/tickets.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import {
  adminAuthRouter,
} from "./modules/admin/auth/adminAuth.routes.js";
import {
  adminTicketsRouter,
} from "./modules/admin/tickets/adminTickets.routes.js";

const app = express();

const PORT = Number(process.env.PORT ?? 3000);

app.use(helmet());

app.use(
  cors({
    origin: "http://localhost:4321",
    credentials: true,
  })
);

app.use(express.json());
app.use("/api/tickets", ticketsRouter);
app.use("/api/auth", authRouter);
// Rutas independientes de autenticación administrativa.
app.use("/api/admin/auth", adminAuthRouter);
// Consultas protegidas de comprobantes para administradores.
app.use("/api/admin/tickets", adminTicketsRouter);

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");

    res.status(200).json({
      success: true,
      message: "Pauta Campaign Platform API",
      status: "ok",
      database: "connected",
    });
  } catch (error) {
    console.error("Error de conexión a PostgreSQL:", error);

    res.status(503).json({
      success: false,
      message: "Servicio temporalmente no disponible",
      status: "error",
      database: "disconnected",
    });
  }
});

async function startServer(): Promise<void> {
  try {
    await checkDatabaseConnection();

    app.listen(PORT, () => {
      console.log(`API disponible en http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("No fue posible iniciar el servidor:", error);
    process.exitCode = 1;
    await pool.end();
  }
}

void startServer();
