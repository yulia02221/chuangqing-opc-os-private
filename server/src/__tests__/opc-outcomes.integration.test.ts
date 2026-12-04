import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { companies, projects, companyMemberships, authUsers, createDb, startEmbeddedPostgresTestDatabase } from "@paperclipai/db";
import { opcOutcomeRoutes } from "../routes/opc-outcomes.js";
import { errorHandler } from "../middleware/error-handler.js";

const app = express();
let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
const [company, otherCompany, project, secondProject] = Array.from({ length: 4 }, () => randomUUID());
const path = (id: string) => "/api/projects/" + id + "/opc/outcomes";
const record = {
  id: randomUUID(), title: "预约页面上线", category: "delivery", achievedOn: "2026-12-01",
  owner: "产品工程师", summary: "上线并核对预约流程", impact: "完成 3 次用户验收",
  evidenceUrl: "https://example.com/receipt", verified: false, featured: true,
};

beforeAll(async () => {
  database = await startEmbeddedPostgresTestDatabase("opc-outcomes-test-");
  const db = createDb(database.connectionString);
  await db.insert(companies).values([
    { id: company, name: "测试公司", issuePrefix: "OAC" },
    { id: otherCompany, name: "隔离公司", issuePrefix: "OAT" },
  ]);
  const userId = "opc-outcome-acceptance";
  await db.insert(authUsers).values({ id: userId, name: "测试负责人", email: "opc-outcome@example.test", createdAt: new Date(), updatedAt: new Date() });
  await db.insert(companyMemberships).values([
    { companyId: company, principalType: "user", principalId: userId, membershipRole: "owner", status: "active" },
    { companyId: otherCompany, principalType: "user", principalId: userId, membershipRole: "viewer", status: "active" },
  ]);
  await db.insert(projects).values([
    { id: project, name: "预约系统", companyId: company },
    { id: secondProject, name: "另一个项目", companyId: otherCompany },
  ]);
  app.use(express.json(), (req, _res, next) => {
    const scope = req.get("x-fixture-viewer") ? otherCompany : company;
    req.actor = {
      type: "board", source: "session", userId, companyIds: [scope],
      memberships: [{ companyId: scope, status: "active", membershipRole: scope === company ? "owner" : "viewer" }],
    };
    next();
  });
  app.use("/api", opcOutcomeRoutes(db));
  app.use(errorHandler);
}, 90_000);

afterAll(async () => { await database?.cleanup(); });

it("persists an outcome once, enforces revision and scope, and archives reversibly", async () => {
  expect((await request(app).post(path(project)).send(record)).status).toBe(201);
  expect((await request(app).post(path(project)).send(record)).status).toBe(200);
  expect((await request(app).get(path(project))).body).toEqual([expect.objectContaining({ title: record.title, impact: record.impact, revision: 1 })]);
  expect((await request(app).get(path(secondProject))).status).toBe(404);
  expect((await request(app).get(path(project)).set("x-fixture-viewer", "1")).status).toBe(404);
  expect((await request(app).post(path(secondProject)).set("x-fixture-viewer", "1").send(record)).status).toBe(403);
  const item = path(project) + "/" + record.id;
  expect((await request(app).patch(item).send({ revision: 1, evidenceUrl: "javascript:alert(1)" })).status).toBe(400);
  expect((await request(app).patch(item).send({ revision: 1, verified: true })).body).toMatchObject({ verified: true, revision: 2 });
  expect((await request(app).patch(item).send({ revision: 1, verified: false })).status).toBe(409);
  expect((await request(app).patch(item).send({ revision: 2, archived: true })).body.archivedAt).toBeTruthy();
  expect((await request(app).patch(item).send({ revision: 3, archived: false })).body.archivedAt).toBeNull();
});
