import { version as currentAppVersion } from '../../package.json';

export const CURRENT_APP_VERSION = currentAppVersion;

export interface UpdateInfo {
  version: string;
  url: string;
  notes: string;
}

interface GitHubAsset {
  name?: unknown;
  browser_download_url?: unknown;
}

interface GitHubReleaseResponse {
  tag_name?: unknown;
  html_url?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/jgutierrezlucena-netizen/Abarrotes-/releases/latest';

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? '',
  };
}

export function isNewerVersion(remoteTag: string, localVersion: string): boolean {
  const remote = parseSemver(remoteTag);
  const local = parseSemver(localVersion);
  if (!remote || !local) return false;

  if (remote.major !== local.major) return remote.major > local.major;
  if (remote.minor !== local.minor) return remote.minor > local.minor;
  if (remote.patch !== local.patch) return remote.patch > local.patch;

  if (local.prerelease && !remote.prerelease) return true;
  if (!local.prerelease && remote.prerelease) return false;
  if (local.prerelease && remote.prerelease) {
    return remote.prerelease.localeCompare(local.prerelease, undefined, { numeric: true }) > 0;
  }

  return false;
}

function toSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkForUpdates(): Promise<UpdateInfo | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(GITHUB_LATEST_RELEASE_URL, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as GitHubReleaseResponse;
    if (data.draft === true || data.prerelease === true) {
      return null;
    }

    const tagName = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    if (!tagName || !isNewerVersion(tagName, currentAppVersion)) {
      return null;
    }

    const assets = Array.isArray(data.assets) ? (data.assets as GitHubAsset[]) : [];
    const exeAsset = assets.find(
      (asset) =>
        typeof asset?.name === 'string' &&
        asset.name.toLowerCase().endsWith('.exe') &&
        toSafeHttpUrl(asset.browser_download_url) !== null
    );

    const downloadUrl =
      toSafeHttpUrl(exeAsset?.browser_download_url) ?? toSafeHttpUrl(data.html_url);

    if (!downloadUrl) {
      return null;
    }

    return {
      version: tagName.replace(/^v/i, ''),
      url: downloadUrl,
      notes: typeof data.body === 'string' ? data.body.trim() : '',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
