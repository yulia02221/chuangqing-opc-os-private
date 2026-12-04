import { Router } from "express";
import { trendingPeriods, type TrendingPeriod } from "@paperclipai/shared/opc-radar";
import { badRequest } from "../errors.js";
import { aiRadar, chinaRadar, githubRadar } from "../services/opc-radar.js";
import { assertBoard } from "./authz.js";

export function opcRadarRoutes() {
  const router = Router();
  router.use("/opc/radar", (req, res, next) => {
    assertBoard(req);
    res.setHeader("Cache-Control", "private, no-store");
    next();
  });
  router.get("/opc/radar/china", async (_req, res) => { res.json(await chinaRadar()); });
  router.get("/opc/radar/ai", async (req, res) => {
    const local = req.actor.type === "board" && req.actor.source === "local_implicit"
      && ["localhost", "127.0.0.1", "[::1]"].includes(req.hostname)
      && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");
    res.json(await aiRadar(local));
  });
  router.get("/opc/radar/github", async (req, res) => {
    const period = req.query.period ?? "daily";
    if (typeof period !== "string" || !trendingPeriods.includes(period as TrendingPeriod)) throw badRequest("未知的 GitHub 榜单周期");
    res.json(await githubRadar(period as TrendingPeriod));
  });
  return router;
}

