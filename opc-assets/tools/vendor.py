"""Rebuild the Paperclip OPC team from the selected upstream Git checkouts."""

import argparse
import json
import subprocess
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parents[1]
ASSETS = ROOT / "opc-assets"
TEAM = ROOT / "packages/teams-catalog/catalog/optional/opc/founder-studio"
SOFTWARE_SKILLS = {"head-of-engineering", "task-brief", "review-package", "release-gate"}
STARTUP_SKILLS = {"startup-design", "startup-competitors", "startup-positioning", "startup-pitch"}
TEAM_ID = "paperclipai:optional:opc:founder-studio"


def write_text(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def mirror(source, dest):
    if source.is_file():
        write_text(dest, source.read_text(encoding="utf-8-sig"))
        return
    if not source.is_dir():
        raise FileNotFoundError(source)
    for file in sorted(source.rglob("*")):
        if file.is_file():
            mirror(file, dest / file.relative_to(source))


def skill_source(slug):
    if slug in STARTUP_SKILLS:
        return "startup-skill", slug
    if slug in SOFTWARE_SKILLS:
        return "BootstrappedOS", f"plugins/bootstrapped-os-software/skills/{slug}"
    if slug == "chief-of-staff":
        return "BootstrappedOS", "plugins/bootstrapped-os/skills/chief-of-staff"
    return "marketingskills", f"skills/{slug}"


def import_skill(slug, refs, sources):
    project, relative = skill_source(slug)
    checkout = refs / project
    dest = TEAM / "skills" / slug
    source = sources[project]
    mirror(checkout / relative, dest)
    if project == "BootstrappedOS":
        mirror(checkout / "plugins/bootstrapped-os/shared", dest / "shared")
        if slug == "chief-of-staff":
            for command in ("start-from-zero", "day0"):
                mirror(checkout / f"plugins/bootstrapped-os/commands/{command}.md", dest / f"references/{command}.md")
        else:
            for filename in ("pull_request_template.md", "CLAUDE.engineering.md"):
                mirror(checkout / "plugins/bootstrapped-os-software/templates" / filename, dest / "templates" / filename)
    mirror(checkout / "LICENSE", dest / "LICENSE.md")
    url = f"https://github.com/{source['upstream']}/tree/{source['revision']}/{relative}"
    write_text(dest / "SOURCE.md", f"# 来源\n\n[{source['upstream']} 原始目录]({url})\n\n"
               f"固定提交 `{source['revision']}`，MIT。完整技能目录随包移植；中文约束在岗位指令中。\n")
    return {"slug": slug, **source, "originalPath": relative, "installedPath": dest.relative_to(ROOT).as_posix()}


def write_agents(roles):
    common = (TOOLS / "role-guidance.md").read_text(encoding="utf-8").rstrip()
    for agent in roles:
        slug = agent["slug"]
        header = ["---", f"name: {agent['name']}", f"slug: {slug}", f"title: {agent['name']}",
                  f"role: {agent['role']}", "reportsTo: " + ("null" if slug == "chief" else "chief"),
                  "skills:", *[f"  - {skill}" for skill in agent["skills"]], "---"]
        write_text(TEAM / f"agents/{slug}/AGENTS.md", "\n".join([*header, "", agent["instructions"], "", common, ""]))


def write_team(roles, slugs):
    includes = [f"agents/{r['slug']}/AGENTS.md" for r in roles if r["slug"] != "chief"]
    includes.extend(f"skills/{slug}/SKILL.md" for slug in slugs)
    lines = ["---", "name: 创擎创业团队", "slug: founder-studio", "category: opc",
             "description: 面向一人公司的创业参谋、研究、研发、营销、经营与质量六个岗位。团队使用开源创业与营销方法和真实的本地技能，通过创始人审核推进产品。",
             "schema: agentcompanies/v1", "manager: agents/chief/AGENTS.md", "includes:",
             *[f"  - {item}" for item in includes], "defaultInstall: false", "recommendedForCompanyTypes:",
             "  - startup", "  - services", "  - ecommerce", "tags:", "  - 创业", "  - 中文", "  - 一人公司",
             "---", "", "# 创擎创业团队", "",
             "创始人负责最终决策。参谋长协调其余五名员工。各岗位安装公司技能，并通过已配置的运行器接收创业项目任务。", ""]
    write_text(TEAM / "TEAM.md", "\n".join(lines))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkouts", type=Path, help="Parent directory containing the five checkouts named in sources.json")
    refs = parser.parse_args().checkouts.resolve()
    sources = json.loads((TOOLS / "sources.json").read_text(encoding="utf-8"))
    roles = json.loads((TOOLS / "roles.json").read_text(encoding="utf-8"))
    for project, source in sources.items():
        revision = subprocess.check_output(["git", "-C", str(refs / project), "rev-parse", "HEAD"], text=True).strip()
        if revision != source["revision"]:
            raise ValueError(f"{project} requires {source['revision']}, found {revision}")
        if subprocess.check_output(["git", "-C", str(refs / project), "status", "--porcelain"], text=True).strip():
            raise ValueError(f"{project} contains local changes")
    for project in sources:
        mirror(refs / project / "LICENSE", ASSETS / "licenses" / f"{project}.txt")
    slugs = sorted({slug for role in roles for slug in role["skills"]})
    entries = [import_skill(slug, refs, sources) for slug in slugs]
    write_agents(roles)
    write_team(roles, slugs)
    lock = {"teamId": TEAM_ID, "repositories": sources, "skills": entries}
    write_text(ASSETS / "skills-lock.json", json.dumps(lock, ensure_ascii=False, indent=2) + "\n")
    print(f"{len(slugs)} skills, {len(roles)} roles")


if __name__ == "__main__":
    main()
