import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema";
import { stripMarkdown } from "./markdown";

export interface PageMetadata {
  title: string;
  description: string;
  image?: string | null;
  url: string;
  type: "website" | "article";
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function extractFirstImage(content: string): string | null {
  if (!content) return null;
  const mdMatch = content.match(/!\[.*?\]\((https?:\/\/[^\s\)\?]+|\/[^\s\)\?]+)[^\)]*\)/i);
  if (mdMatch) return mdMatch[1];
  const htmlMatch = content.match(/<img[^>]+src=["'](https?:\/\/[^"'\?]+|\/[^"'\?]+)[^"']*["']/i);
  if (htmlMatch) return htmlMatch[1];
  return null;
}

function toAbsoluteUrl(imgUrl: string | null | undefined, origin: string): string | null {
  if (!imgUrl) return null;
  const cleanUrl = imgUrl.split("?")[0];
  if (cleanUrl.startsWith("http://") || cleanUrl.startsWith("https://")) {
    return cleanUrl;
  }
  if (cleanUrl.startsWith("/")) {
    return `${origin}${cleanUrl}`;
  }
  return `${origin}/${cleanUrl}`;
}

export async function resolveMetadata(url: URL, env: Env): Promise<PageMetadata> {
  const siteName = env.NAME || "Mbah Kakung";
  const siteDescription = env.DESCRIPTION || "My lightweight personal blog";
  const siteAvatar = toAbsoluteUrl(env.AVATAR || "/avatar.png", url.origin);
  const pathname = url.pathname;

  let metadata: PageMetadata = {
    title: `${siteName} - ${siteDescription}`,
    description: siteDescription,
    image: siteAvatar,
    url: url.href,
    type: "website",
  };

  if (!env.DB) {
    return metadata;
  }

  try {
    const db = drizzle(env.DB, { schema });

    // 1. Check if route is /feed/:id (e.g. /feed/5 or /feed/5/)
    const feedIdMatch = pathname.match(/^\/feed\/(\d+)\/?$/);
    if (feedIdMatch) {
      const feedId = parseInt(feedIdMatch[1], 10);
      const feed = await db.query.feeds.findFirst({
        where: eq(schema.feeds.id, feedId),
      });

      if (feed && feed.draft === 0) {
        const coverImage = extractFirstImage(feed.content) || siteAvatar;
        const plainSummary = feed.summary || stripMarkdown(feed.content).slice(0, 200);

        return {
          title: `${feed.title} - ${siteName}`,
          description: plainSummary || siteDescription,
          image: toAbsoluteUrl(coverImage, url.origin),
          url: url.href,
          type: "article",
        };
      }
    }

    // 2. Check if route is custom alias (e.g. /about)
    const cleanPath = pathname.replace(/^\/+|\/+$/g, "");
    const reservedRoutes = ["api", "admin", "profile", "login", "search", "moments", "friends", "hashtags", "hashtag", "timeline", "favicon", "feed"];
    if (cleanPath && !reservedRoutes.includes(cleanPath.split("/")[0])) {
      const feed = await db.query.feeds.findFirst({
        where: eq(schema.feeds.alias, cleanPath),
      });

      if (feed && feed.draft === 0) {
        const coverImage = extractFirstImage(feed.content) || siteAvatar;
        const plainSummary = feed.summary || stripMarkdown(feed.content).slice(0, 200);

        return {
          title: `${feed.title} - ${siteName}`,
          description: plainSummary || siteDescription,
          image: toAbsoluteUrl(coverImage, url.origin),
          url: url.href,
          type: "article",
        };
      }
    }

    // 3. Check other common pages
    if (pathname.startsWith("/hashtag/")) {
      const tag = decodeURIComponent(pathname.replace(/^\/hashtag\//, "").replace(/\/$/, ""));
      return {
        title: `#${tag} - ${siteName}`,
        description: `Articles tagged #${tag} on ${siteName}`,
        image: siteAvatar,
        url: url.href,
        type: "website",
      };
    }

    if (pathname === "/moments" || pathname === "/moments/") {
      return {
        title: `Moments - ${siteName}`,
        description: `Moments on ${siteName}`,
        image: siteAvatar,
        url: url.href,
        type: "website",
      };
    }

    if (pathname === "/friends" || pathname === "/friends/") {
      return {
        title: `Friends - ${siteName}`,
        description: `Friends and blogroll on ${siteName}`,
        image: siteAvatar,
        url: url.href,
        type: "website",
      };
    }

    if (pathname === "/timeline" || pathname === "/timeline/") {
      return {
        title: `Timeline - ${siteName}`,
        description: `Archive and timeline of ${siteName}`,
        image: siteAvatar,
        url: url.href,
        type: "website",
      };
    }
  } catch (err) {
    console.error("Failed to resolve SEO metadata:", err);
  }

  return metadata;
}

export function injectMetadataIntoHtml(html: string, metadata: PageMetadata): string {
  const metaTags: string[] = [
    `<title>${escapeHtml(metadata.title)}</title>`,
    `<meta name="description" content="${escapeHtml(metadata.description)}" />`,
    `<meta property="og:site_name" content="Mbah Kakung" />`,
    `<meta property="og:type" content="${escapeHtml(metadata.type)}" />`,
    `<meta property="og:title" content="${escapeHtml(metadata.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(metadata.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(metadata.url)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(metadata.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(metadata.description)}" />`,
  ];

  if (metadata.image) {
    metaTags.push(`<meta property="og:image" content="${escapeHtml(metadata.image)}" />`);
    metaTags.push(`<meta property="og:image:secure_url" content="${escapeHtml(metadata.image)}" />`);
    metaTags.push(`<meta name="twitter:image" content="${escapeHtml(metadata.image)}" />`);
    metaTags.push(`<link rel="image_src" href="${escapeHtml(metadata.image)}" />`);
  }

  const tagsString = `\n    ${metaTags.join("\n    ")}\n`;

  if (html.includes("<head>")) {
    return html.replace("<head>", `<head>${tagsString}`);
  }
  return tagsString + html;
}
