export const PRIVACY_NOTICE_PATH = "/privacy-notice";

/** Resolve the footer destination and the availability of the local page alike. */
export function getPrivacyNoticeTarget(
	url: string,
	content: string
): { href: string; external: boolean } | null {
	const trimmedUrl = url.trim();
	if (trimmedUrl) {
		try {
			const parsed = new URL(trimmedUrl);
			if (parsed.protocol === "http:" || parsed.protocol === "https:") {
				return { href: trimmedUrl, external: true };
			}
		} catch {
			// Ignore invalid URLs
		}
	}
	if (content.trim()) return { href: PRIVACY_NOTICE_PATH, external: false };
	return null;
}
