import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { prisma } from "./lib/prisma";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "careconnect-api" });
});

app.get("/api/circles/:circleId/today", async (req, res) => {
  try {
    const { circleId } = req.params;
    const circle = await prisma.careCircle.findUnique({
      where: { id: circleId },
      include: {
        shifts: {
          orderBy: { scheduledAt: "asc" },
          include: { assignee: { select: { id: true, name: true } } },
        },
        handoffNotes: {
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { author: { select: { id: true, name: true } } },
        },
      },
    });

    if (!circle) {
      return res.status(404).json({ error: "Care circle not found" });
    }

    res.json(circle);
  } catch (error) {
    res.status(500).json({ error: "Failed to load Care Circle schedule" });
  }
});

app.listen(PORT, () => {
  console.log(`CareConnect API running on http://localhost:${PORT}`);
});
