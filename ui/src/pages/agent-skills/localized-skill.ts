import catalog from "./skill-catalog.zh-CN.json";

type SkillPresentation = { slug: string; name: string; description: string | null };
const chineseCatalog: Readonly<Record<string, { sourceDescription: string; name: string; summary: string }>> = catalog;

/** Match the shipped copy exactly so edits to a skill remain visible as written. */
export function localizedSkill<T extends SkillPresentation>(skill: T): T {
  const copy = Object.hasOwn(chineseCatalog, skill.slug) ? chineseCatalog[skill.slug] : undefined;
  if (!copy || skill.description?.trim() !== copy.sourceDescription) return skill;
  return { ...skill, name: skill.name === skill.slug ? copy.name : skill.name, description: copy.summary };
}
