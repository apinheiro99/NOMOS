// The one owner of version numbers (templates, workflow releases, template files): MAJOR.MINOR.PATCH. No imports: the build runs it.

const PART = "(0|[1-9]\\d{0,5})";
export const VERSION_PATTERN = new RegExp(`^${PART}\\.${PART}\\.${PART}$`);

export function compareReleases(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export function bump(version: string, level: string): string {
  const [major, minor, patch] = version.split(".").map(Number);
  return level === "major" ? `${major + 1}.0.0` : level === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}
