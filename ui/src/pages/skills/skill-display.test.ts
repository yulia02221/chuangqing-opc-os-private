import { describe, expect, it } from "vitest";
import catalog from "./catalog-copy.zh-CN.json";
import { skillDisplay } from "./skill-display";

describe("discovery catalog presentation", () => {
  const entry = catalog["agent-browser"];
  const skill = { slug: "agent-browser", name: "agent-browser", description: entry.original, id: "source-skill" };

  it("translates the shipped text without changing the reference used to install the skill", () => {
    expect(skillDisplay(skill)).toEqual({ ...skill, name: entry.name, description: entry.summary });
    expect(skill.name).toBe("agent-browser");
  });

  it("preserves custom names, descriptions, and unrelated catalog entries", () => {
    expect(skillDisplay({ ...skill, name: "团队浏览器" }).name).toBe("团队浏览器");
    const edited = { ...skill, description: "我们自定义的步骤" };
    const unknown = { ...skill, slug: "studio-browser" };
    expect(skillDisplay(edited)).toBe(edited);
    expect(skillDisplay(unknown)).toBe(unknown);
  });
});
