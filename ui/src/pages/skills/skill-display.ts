import { localizedSkill } from "../agent-skills/localized-skill";
import catalog from "./catalog-copy.zh-CN.json";

type Presentation = { slug: string; name: string; description: string | null };
const copy: Readonly<Record<string, { original: string; name: string; summary: string }>> = catalog;

/** Localize known catalog text at render time. User edits and source files stay intact. */
export function skillDisplay<T extends Presentation>(skill: T): T {
  const installed = localizedSkill(skill);
  if (installed !== skill) return installed;
  const entry = Object.hasOwn(copy, skill.slug) ? copy[skill.slug] : undefined;
  if (!entry || entry.original !== skill.description) return skill;
  return { ...skill, name: skill.name === skill.slug ? entry.name : skill.name, description: entry.summary };
}
