import { describe, expect, it } from "vitest";
import { appDefinitionDescription, type AppGalleryDisplayEntry } from "./app-definition-display";
import gallery from "./gallery-copy.zh-CN.json";

describe("app gallery presentation", () => {
  const app = { slug: "agentmail", description: gallery.agentmail.original } as AppGalleryDisplayEntry;

  it("matches both the provider slug and the exact source description", () => {
    expect(appDefinitionDescription(app)).toBe(gallery.agentmail.summary);
    expect(appDefinitionDescription({ ...app, slug: "custom-mail" })).toBe(app.description);
    expect(appDefinitionDescription({ ...app, description: "工作室收件箱" })).toBe("工作室收件箱");
    expect(appDefinitionDescription(undefined)).toBe("");
  });
});
