// Adapted from OpenBot under the PolyForm Noncommercial License 1.0.0.
// Source and required notices are recorded in NOTICE.md and LICENSE.
const ABSOLUTE_PATH = /(?<=^|[\s"'`(<[*])(?:~\/|\/|[A-Za-z]:[\\/])[^\s"'`<>()[\]]+/gu;
const PATH_CODE_SPAN = /`((?:~\/|\/|[A-Za-z]:[\\/])[^`\n]+)`/gu;
const FILE_URL = /file:\/\/(\/[^\s"'`<>()[\]]+)/gu;
const TRAILING_PUNCTUATION = /[.,;:!?*]+$/u;

// OPC only accepts explicitly requested document formats through this path.
const ANSWER_FILE_EXTENSIONS = new Set(["pdf", "docx", "xlsx", "pptx", "txt", "md", "csv", "json"]);

function attachmentFileExtension(name: string): string | null {
  const basename = name.split(/[\\/]/u).at(-1)?.trim().toLowerCase() ?? "";
  const dot = basename.lastIndexOf(".");
  return dot >= 0 && dot < basename.length - 1 ? basename.slice(dot + 1) : null;
}

export function answerFilePaths(text: string): string[] {
  const paths = new Set<string>();
  const add = (value: string) => {
    const path = value.trim().replace(TRAILING_PUNCTUATION, "");
    if (ANSWER_FILE_EXTENSIONS.has(attachmentFileExtension(path) ?? "")) paths.add(path);
  };
  for (const match of text.matchAll(FILE_URL)) {
    const path = match[1] ?? "";
    try {
      add(decodeURIComponent(path));
    } catch {
      add(path);
    }
  }
  for (const match of text.matchAll(PATH_CODE_SPAN)) add(match[1] ?? "");
  for (const match of text.matchAll(ABSOLUTE_PATH)) add(match[0]);
  return [...paths];
}
