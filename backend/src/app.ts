
import express from "express";

import healthRoutes from "./routes/health.routes.js";

import { requestLogger } from "./middleware/requestLogger.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();

app.disable("x-powered-by");

// Request logging middleware
app.use(requestLogger);

// Parse incoming JSON request bodies
app.use(express.json({ limit: "1mb" }));

// API routes
app.use("/api/health", healthRoutes);

// Handle unmatched routes
app.use(notFound);

// Centralized error handling
app.use(errorHandler);

export default app;
