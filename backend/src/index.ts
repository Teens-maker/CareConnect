import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth";
import circleRoutes from "./routes/circles";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "careconnect-api" });
});

app.use("/api/auth", authRoutes);
app.use("/api/circles", circleRoutes);

app.listen(PORT, () => {
  console.log(`CareConnect API running on http://localhost:${PORT}`);
});
