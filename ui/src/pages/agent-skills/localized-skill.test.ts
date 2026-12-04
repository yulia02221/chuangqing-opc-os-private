import { describe, expect, it } from "vitest";
import catalog from "./skill-catalog.zh-CN.json";
import { localizedSkill } from "./localized-skill";

describe("localizedSkill", () => {
  const skill = { key: "company/example/startup-design", slug: "startup-design", name: "startup-design", description: catalog["startup-design"].sourceDescription };
  it("localizes seeded copy without changing the skill reference", () => {
    const result = localizedSkill(skill);
    expect(result.name).toBe("创业方案设计");
    expect(result.description).toBe(catalog["startup-design"].summary);
    expect(result.key).toBe(skill.key);
    expect(skill.name).toBe("startup-design");
  });
  it("preserves renamed skills and custom descriptions", () => {
    expect(localizedSkill({ ...skill, name: "My studio" }).name).toBe("My studio");
    const edited = { ...skill, description: "Our custom guidelines." };
    expect(localizedSkill(edited)).toBe(edited);
  });
});
