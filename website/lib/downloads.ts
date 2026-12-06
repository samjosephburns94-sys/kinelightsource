import "server-only";
import { getSetting } from "@/lib/settings";
import { formatBytes, latestRelease, RELEASE_REPO, releasesPage } from "@/lib/github-release";

/**
 * Admin → Downloads: where the Mac app is downloaded from, and what it needs. By default it's the newest release on
 * the public GitHub repo (lib/github-release.ts) — publish a release there and the site offers it within 5 minutes.
 * Admin can switch to a link of their own instead.
 */
export type DownloadSource = "github" | "link";
export type DownloadInfo = {
  url: string; version: string; notes: string; macos: string; chip: string; size: string;
  source: DownloadSource; repo: string; page: string; fileName: string; published: string;
  /** GitHub only: why there's no file yet ("none" = no release published, "unreachable" = GitHub didn't answer). */
  problem: "" | "none" | "nofile" | "unreachable";
};
export const DOWNLOAD_DEFAULTS = { macos: "macOS 12 Monterey or later", chip: "A Mac with Apple silicon (M1 or later)" };

export async function downloadSettings(): Promise<DownloadInfo> {
  let s: (string | null)[] = [];
  try {
    s = await Promise.all(["download_source", "download_url", "download_version", "download_notes", "download_macos", "download_chip", "download_size"].map((k) => getSetting(k)));
  } catch { /* no database: GitHub and the defaults */ }
  const [source, url, version, notes, macos, chip, size] = s;
  const base = { macos: macos || DOWNLOAD_DEFAULTS.macos, chip: chip || DOWNLOAD_DEFAULTS.chip, repo: RELEASE_REPO };
  if (source === "link") {
    return { ...base, source: "link", url: url ?? "", version: version ?? "", notes: notes ?? "", size: size ?? "", page: "", fileName: "", published: "", problem: "" };
  }
  const r = await latestRelease();
  if (r && r !== "none" && r.file) {
    return { ...base, source: "github", url: r.file.url, version: r.version, notes: r.notes || notes || "", size: formatBytes(r.file.bytes), page: r.page, fileName: r.file.name, published: r.publishedAt, problem: "" };
  }
  // No usable file: no release yet, a release without a .dmg, or GitHub unreachable (then send people to the releases page).
  return {
    ...base, source: "github", url: r === null ? releasesPage(true) : "", version: r && r !== "none" ? r.version : "", notes: notes ?? "", size: "",
    page: r && r !== "none" ? r.page : releasesPage(), fileName: "", published: r && r !== "none" ? r.publishedAt : "",
    problem: r === null ? "unreachable" : r === "none" ? "none" : "nofile",
  };
}
