import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { catalogManifest, catalogTeams, resolveCatalogTeamRef } from "./index.js";
import { asBoolean, asString, parseFrontmatterMarkdown } from "./frontmatter.js";
import type { CatalogTeam } from "./types.js";

const EXPECTED_BUNDLED_KEYS = [
  "paperclipai/bundled/company-defaults/core-exec-team",
  "paperclipai/bundled/product/product-design",
  "paperclipai/bundled/software-development/product-engineering",
];

const EXPECTED_OPTIONAL_KEYS = [
  "paperclipai/optional/communications/speko-company-phone-agent",
  "paperclipai/optional/content/content-machine",
  "paperclipai/optional/opc/founder-studio",
];

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("shipped teams catalog", () => {
  it("ships the expected bundled and optional team fixtures", () => {
    const bundledKeys = catalogTeams
      .filter((team) => team.kind === "bundled")
      .map((team) => team.key)
      .sort();
    const optionalKeys = catalogTeams
      .filter((team) => team.kind === "optional")
      .map((team) => team.key)
      .sort();

    expect(bundledKeys).toEqual(EXPECTED_BUNDLED_KEYS);
    expect(optionalKeys).toEqual(EXPECTED_OPTIONAL_KEYS);
  });

  it("keeps every shipped team free of executable scripts and external sources in Phase B", () => {
    const risky = catalogTeams.filter(
      (team) => team.trustLevel === "scripts_executables" || team.trustLevel === "external_sources",
    );
    expect(risky, formatViolations("script-bearing or external-source teams require later security review", risky)).toEqual([]);
  });

  it("populates browse/search-relevant fields for every shipped team", () => {
    const issues: string[] = [];
    for (const team of catalogTeams) {
      if (team.compatibility !== "compatible") {
        issues.push(`${team.key} compatibility=${team.compatibility}`);
      }
      if (!team.description || team.description.length < 40) {
        issues.push(`${team.key} description must be at least 40 characters for catalog browse/search`);
      }
      if (team.recommendedForCompanyTypes.length === 0) {
        issues.push(`${team.key} must list recommendedForCompanyTypes`);
      }
      if (team.tags.length === 0) {
        issues.push(`${team.key} must list tags`);
      }
      if (team.rootAgentSlugs.length === 0) {
        issues.push(`${team.key} must list a root agent slug`);
      }
    }
    expect(issues).toEqual([]);
  });

  it("uses canonical paperclipai keys derived from kind/category/slug", () => {
    const violations: string[] = [];
    for (const team of catalogTeams) {
      const expectedKey = `paperclipai/${team.kind}/${team.category}/${team.slug}`;
      const expectedId = `paperclipai:${team.kind}:${team.category}:${team.slug}`;
      if (team.key !== expectedKey) violations.push(`${team.key} should be ${expectedKey}`);
      if (team.id !== expectedId) violations.push(`${team.id} should be ${expectedId}`);
    }
    expect(violations).toEqual([]);
  });

  it("exposes a stable manifest header for downstream consumers", () => {
    expect(catalogManifest.schemaVersion).toBe(1);
    expect(catalogManifest.packageName).toBe("@paperclipai/teams-catalog");
    expect(catalogTeams.length).toBe(EXPECTED_BUNDLED_KEYS.length + EXPECTED_OPTIONAL_KEYS.length);
  });

  it("resolves shipped teams by id, key, and unique slug", () => {
    const sample = catalogTeams.find((team) => team.key === "paperclipai/bundled/company-defaults/core-exec-team");
    expect(sample, "expected core-exec-team to ship in the bundled catalog").toBeDefined();
    if (!sample) return;

    expect(resolveCatalogTeamRef(sample.id)).toMatchObject({ key: sample.key });
    expect(resolveCatalogTeamRef(sample.key)).toMatchObject({ key: sample.key });
    expect(resolveCatalogTeamRef(sample.slug)).toMatchObject({ key: sample.key });
  });

  it("preserves shipped agent roles, reporting lines, and skill assignments", () => {
    const expected = {
      "founder-studio/chief": { role: "ceo", reportsTo: null, skills: ["chief-of-staff", "startup-design"] },
      "founder-studio/research": { role: "researcher", reportsTo: "chief", skills: ["startup-design", "startup-competitors", "startup-positioning", "startup-pitch", "customer-research"] },
      "founder-studio/product": { role: "engineer", reportsTo: "chief", skills: ["head-of-engineering", "task-brief", "startup-design", "product-marketing"] },
      "founder-studio/growth": { role: "cmo", reportsTo: "chief", skills: ["marketing-plan", "marketing-ideas", "product-marketing", "offers", "pricing", "copywriting", "copy-editing", "social", "content-strategy", "ad-creative", "seo-audit", "ai-seo", "site-architecture", "competitors", "launch", "lead-magnets", "prospecting", "sales-enablement", "community-marketing"] },
      "founder-studio/finance": { role: "cfo", reportsTo: "chief", skills: ["startup-design", "pricing", "analytics", "attribution", "conversion-tracking", "ab-testing", "cro", "revops", "onboarding", "churn-prevention"] },
      "founder-studio/review": { role: "qa", reportsTo: "chief", skills: ["review-package", "release-gate", "startup-competitors", "copy-editing"] },
      "core-exec-team/ceo": { role: "ceo", reportsTo: null, skills: ["task-planning", "issue-triage"] },
      "core-exec-team/cto": { role: "engineering-manager", reportsTo: "ceo", skills: ["github-pr-workflow", "task-planning"] },
      "core-exec-team/qa": { role: "qa", reportsTo: "cto", skills: ["qa-acceptance"] },
      "product-engineering/cto": { role: "engineering-manager", reportsTo: null, skills: ["github-pr-workflow", "task-planning", "doc-maintenance"] },
      "product-engineering/qa": { role: "qa", reportsTo: "cto", skills: ["qa-acceptance"] },
      "product-engineering/senior-coder": { role: "engineer", reportsTo: "cto", skills: ["github-pr-workflow", "doc-maintenance"] },
      "product-design/ux-designer": { role: "designer", reportsTo: null, skills: ["wireframe", "design-critique", "task-planning"] },
      "speko-company-phone-agent/speko-company-phone-agent": { role: "general", reportsTo: null, skills: undefined },
      "content-machine/content-lead": { role: "content-strategist", reportsTo: null, skills: ["content-calendar"] },
    };
    const observed: Record<string, unknown> = {};
    for (const team of catalogTeams) {
      for (const file of team.files.filter((entry) => entry.kind === "agent")) {
        const raw = fs.readFileSync(path.join(PACKAGE_DIR, team.path, file.path));
        const { frontmatter } = parseFrontmatterMarkdown(raw.toString("utf8"));
        observed[`${team.slug}/${frontmatter.slug}`] = {
          role: frontmatter.role,
          reportsTo: frontmatter.reportsTo,
          skills: frontmatter.skills,
        };
        // An edited role file must also regenerate its distributable manifest.
        expect(file.sizeBytes, `${team.key}/${file.path}`).toBe(raw.byteLength);
        expect(file.sha256, `${team.key}/${file.path}`).toBe(createHash("sha256").update(raw).digest("hex"));
      }
    }
    expect(observed).toEqual(expected);
  });

  it("ships the OPC roles with complete, hash-verified offline skill resources", () => {
    const team = resolveCatalogTeamRef("founder-studio");
    expect(team).toBeDefined();
    if (!team) throw new Error("Missing OPC team");
    expect(team.counts).toMatchObject({ agents: 6, localSkills: 37, externalSkillSources: 0 });
    expect(team.requiredSkills).toHaveLength(37);
    const paths = new Set(team.files.map((entry) => entry.path));
    for (const skill of team.requiredSkills) {
      expect(skill.type).toBe("local");
      expect(skill.resolved).toBe(true);
      expect(skill.agentSlugs.length).toBeGreaterThan(0);
      for (const filename of ["SKILL.md", "LICENSE.md", "SOURCE.md"]) {
        expect(paths.has(`skills/${skill.ref}/${filename}`)).toBe(true);
      }
    }
    expect(paths.has("skills/startup-design/references/customer-interview.md")).toBe(true);
    expect(paths.has("skills/copywriting/references/copy-frameworks.md")).toBe(true);
    for (const file of team.files) {
      const bytes = fs.readFileSync(path.join(PACKAGE_DIR, team.path, file.path));
      expect(createHash("sha256").update(bytes).digest("hex"), file.path).toBe(file.sha256);
    }
  });

  it("declares a valid project for every shipped recurring task", () => {
    const issues: string[] = [];

    for (const team of catalogTeams) {
      for (const file of team.files.filter((entry) => entry.kind === "task")) {
        const absolutePath = path.join(PACKAGE_DIR, team.path, file.path);
        const parsed = parseFrontmatterMarkdown(fs.readFileSync(absolutePath, "utf8"));
        if (!asBoolean(parsed.frontmatter.recurring)) continue;

        const project = asString(parsed.frontmatter.project);
        if (!project) {
          issues.push(`${team.key}/${file.path} recurring task must declare a project`);
          continue;
        }
        if (!team.projectSlugs.includes(project)) {
          issues.push(`${team.key}/${file.path} project=${project} must match a team project`);
        }
      }
    }

    expect(issues).toEqual([]);
  });
});

function formatViolations(label: string, teams: CatalogTeam[]) {
  if (teams.length === 0) return label;
  const detail = teams.map((team) => `${team.key} (${team.trustLevel})`).join(", ");
  return `${label}: ${detail}`;
}
