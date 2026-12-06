import "server-only";

/** Where the Mac app is released: a public GitHub repo. KINELIGHT_RELEASE_REPO overrides it ("owner/repo"). */
export const RELEASE_REPO = process.env.KINELIGHT_RELEASE_REPO || "samjosephburns94-sys/kinelight.app";
export const RELEASE_TAG = "github-release";
export const releasesPage = (latest = false) => `https://github.com/${RELEASE_REPO}/releases${latest ? "/latest" : ""}`;
export const newReleasePage = () => `https://github.com/${RELEASE_REPO}/releases/new`;

export type Release = {
  tag: string; name: string; version: string; notes: string; page: string; publishedAt: string;
  file: { name: string; url: string; bytes: number } | null;
};

/**
 * The newest published release and its Mac download (.dmg, else .zip or .pkg), straight from GitHub's public API.
 * Cached for 5 minutes (Admin → Downloads → Check GitHub now refreshes it). `none` = no release yet; `null` = GitHub
 * couldn't be reached.
 */
export async function latestRelease(): Promise<Release | "none" | null> {
  try {
    const r = await fetch(`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "kinelight-website" },
      next: { revalidate: 300, tags: [RELEASE_TAG] },
    });
    if (r.status === 404) return "none";
    if (!r.ok) return null;
    const j = (await r.json()) as {
      tag_name?: string; name?: string; body?: string; html_url?: string; published_at?: string;
      assets?: { name: string; browser_download_url: string; size: number; state?: string }[];
    };
    const assets = (j.assets ?? []).filter((a) => a.state !== "starter" && a.state !== "open");
    const pick = assets.find((a) => /\.dmg$/i.test(a.name)) ?? assets.find((a) => /\.(zip|pkg)$/i.test(a.name)) ?? null;
    const ver = /\d+\.\d+(?:\.\d+)?(?:[-.][0-9A-Za-z.]+)?/;
    const version = `${j.name ?? ""} ${j.tag_name ?? ""}`.match(ver)?.[0] ?? pick?.name.match(ver)?.[0] ?? j.tag_name ?? "";
    return {
      tag: j.tag_name ?? "", name: j.name || j.tag_name || "", version, notes: (j.body ?? "").trim(),
      page: j.html_url ?? releasesPage(true), publishedAt: j.published_at ?? "",
      file: pick ? { name: pick.name, url: pick.browser_download_url, bytes: pick.size } : null,
    };
  } catch {
    return null;
  }
}

export const formatBytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
