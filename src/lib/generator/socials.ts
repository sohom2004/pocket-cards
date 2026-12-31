/** Which links to social networks are somebody's own page there, rather than a post, video, share button or file. */
import type { SocialLink } from "../types";

type Platform = SocialLink["platform"];

/** Hosts of a network's own pages: bare, www, mobile, or a country's. */
const SITE = String.raw`^(?:(?:www|m|mobile|web|[a-z]{2}(?:-[a-z]{2})?)\.)?`;
/** First path parts that belong to the network itself, on any of them. */
const COMMON = "about|explore|search|login|signin|signup|join|settings|privacy|legal|terms|tos|help|support|jobs|careers|share|sharer|intent|hashtag|tags?|home|index|embed|oauth|pages?|posts?|status|watch|videos?|live|events?|groups?|notifications|messages|account|accounts|download|business|developers?|ads|blog|press|policies";
const reserved = (more: string) => new RegExp(`^(?:${COMMON}|${more})(?:\\.php)?$`, "i");

interface Network {
  platform: Platform;
  any: RegExp;
  host: RegExp;
  /** The path parts of the profile a page address belongs to, or null when it is something else. */
  profile: (path: string[], query: URLSearchParams) => string[] | null;
}

const network = (platform: Platform, domain: string, profile: Network["profile"]): Network => ({
  platform, profile, any: new RegExp(`(^|\\.)${domain}$`), host: new RegExp(`${SITE}${domain}$`),
});
/** Networks where a profile is a single name right after the host. */
const byName = (name: RegExp, own: RegExp): Network["profile"] => (path) => (path.length === 1 && name.test(path[0]) && !own.test(path[0]) ? path : null);

const GITHUB_OWN = reserved("features|pricing|marketplace|topics|trending|collections|apps|enterprise|security|readme|site|contact|customer-stories|solutions|resources|new|issues|pulls|codespaces|team|nonprofit|partners|edu|education|gist|raw|copilot|open-source|premium-support|git-guides|mobile|stars|dashboard|logout|sessions|actions|discussions|why-github");
const YOUTUBE_OWN = reserved("shorts|playlist|results|feed|clip|redirect|t|premium|kids|gaming|music|movies|v|e|c|user|channel|attribution_link|howyoutubeworks|creators|trends|yt|select_site|new|audiolibrary");
const FACEBOOK_OWN = reserved("dialog|photos?|reels?|story|stories|permalink|marketplace|plugins|tr|media|profile|people|pg|gaming|fundraisers|notes|ajax|l|hashtags|recover|messenger|p");
const TWITTER = byName(/^@?\w{1,30}$/, reserved("i|compose|logout|who_to_follow|moments|lists|topics|bookmarks"));

const NETWORKS: Network[] = [
  network("linkedin", "linkedin\\.com", ([kind, name]) => (/^(company|school|showcase|organization|in)$/i.test(kind ?? "") && name ? [kind, name] : null)),
  network("x", "(?:x|twitter)\\.com", TWITTER),
  network("instagram", "instagram\\.com", byName(/^[\w.]{1,40}$/, reserved("p|reels?|tv|stories|s|direct|web|challenge|_[nu]"))),
  network("github", "github\\.com", (path) => {
    const [org, ...rest] = /^(orgs|sponsors)$/i.test(path[0] ?? "") ? path.slice(1) : path;
    return org && !rest.length && /^[a-z\d][a-z\d-]{0,38}$/i.test(org) && !GITHUB_OWN.test(org) ? [org] : null;
  }),
  network("dribbble", "dribbble\\.com", byName(/^[\w-]{2,60}$/, reserved("shots|designers|hiring|learn|pro|session|stories|places|resources|following|popular|recent|goods|for-designers|instant-match|freelance-jobs|projects"))),
  network("behance", "behance\\.net", byName(/^[\w-]{2,60}$/, reserved("gallery|galleries|joblist|assets|hire|onboarding|collection|for_you|subscriptions|inbox|misc|creators"))),
  network("youtube", "(?:youtube\\.com|youtu\\.be)", ([kind, name, ...rest]) => {
    // A channel's own tabs (…/videos, …/shorts) lead back to the channel.
    if (/^@[^/]{2,100}$/.test(kind ?? "")) return [kind];
    if (/^(c|user|channel)$/i.test(kind ?? "")) return name ? [kind, name] : null;
    return kind && !name && !rest.length && /^[\w-]{3,60}$/.test(kind) && !YOUTUBE_OWN.test(kind) ? [kind] : null;
  }),
  network("tiktok", "tiktok\\.com", byName(/^@[\w.]{2,40}$/, /^$/)),
  network("facebook", "facebook\\.com", (path, query) => {
    const [kind, name, id] = path;
    if (/^profile\.php$/i.test(kind ?? "") && path.length === 1) return /^\d{3,25}$/.test(query.get("id") ?? "") ? [`profile.php?id=${query.get("id")}`] : null;
    if (/^(pages|people)$/i.test(kind ?? "")) return path.length === 3 && /^\d+$/.test(id) ? [kind, name, id] : null;
    return byName(/^[\w.-]{2,80}$/, FACEBOOK_OWN)(/^pg$/i.test(kind ?? "") ? path.slice(1) : path, query);
  }),
];

const parse = (url: string): URL | null => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};
const networkOf = (u: URL) => NETWORKS.find((n) => n.any.test(u.hostname.toLowerCase()));
const partsOf = (u: URL) => u.pathname.split("/").filter(Boolean);

export function socialPlatformFor(url: string): Platform | null {
  const u = parse(url);
  return (u && networkOf(u)?.platform) ?? null;
}

/** The profile, channel or organisation page this address is, tidied up; null for anything else. */
export function profileLink(url: string): SocialLink | null {
  const u = parse(url);
  const net = u && networkOf(u);
  // youtu.be only ever leads to a video.
  if (!u || !net || !net.host.test(u.hostname.toLowerCase()) || /youtu\.be$/i.test(u.hostname)) return null;
  const path = net.profile(partsOf(u), u.searchParams);
  return path ? { platform: net.platform, url: `${u.origin}/${path.join("/")}` } : null;
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The owner of a repository the site calls its own: one that carries the site's name. */
function repositoryOwner(url: string, names: string[]): SocialLink | null {
  const u = parse(url);
  if (!u || networkOf(u)?.platform !== "github") return null;
  const [owner, repo] = partsOf(u);
  if (!repo || !names.some((n) => plain(n).length > 1 && [plain(owner), plain(repo)].includes(plain(n)))) return null;
  return profileLink(`${u.origin}/${owner}`);
}

/**
 * One profile per network from the links of the page at `host`. `names` are what the site calls itself:
 * the profile of that name wins over others (a product, a customer), else the first on the page.
 */
export function findProfiles(links: string[], names: string[], host = "", max = 6): SocialLink[] {
  const isNamed = (s: SocialLink) => names.some((n) => plain(n).length > 1 && plain(n) === plain(s.url.split("/").pop() ?? ""));
  // On a network's own website its links are ordinary pages, except the profile it has there itself.
  const all = links.flatMap((url) => profileLink(url) ?? []).filter((s) => isNamed(s) || new URL(s.url).hostname !== host);
  const found = [...all.filter(isNamed), ...all.filter((s) => !isNamed(s))];
  // A company's page says more on its card than somebody's personal one.
  const isPerson = (s: SocialLink) => /linkedin\.com\/in\//i.test(s.url);
  const ranked = [...found.filter((s) => !isPerson(s)), ...links.flatMap((url) => repositoryOwner(url, names) ?? []), ...found.filter(isPerson)];
  return ranked.filter((s, i) => ranked.findIndex((o) => o.platform === s.platform) === i).slice(0, max);
}
