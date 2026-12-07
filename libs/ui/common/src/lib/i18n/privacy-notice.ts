export const PRIVACY_NOTICE_PATH = "/privacy-notice";

/** Resolve the footer destination and the availability of the local page alike. */
export function getPrivacyNoticeTarget(
	url: string,
	content: string
): { href: string; external: boolean } | null {
	if (url.trim()) return { href: url, external: true };
	if (content.trim()) return { href: PRIVACY_NOTICE_PATH, external: false };
	return null;
}
