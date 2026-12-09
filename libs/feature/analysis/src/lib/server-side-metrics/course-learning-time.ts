import { database } from "@self-learning/database/server";

const SESSION_GAP_MS = 30 * 60 * 1000;

type LearningEvent = {
	courseId: string | null;
	resourceId: string | null;
	type: string;
	createdAt: Date;
	payload: unknown;
};

function payloadObject(payload: unknown): Record<string, unknown> {
	return payload !== null && typeof payload === "object" && !Array.isArray(payload)
		? (payload as Record<string, unknown>)
		: {};
}

/** Calculate measured and estimated durations in seconds, grouped by course. */
export function calculateCourseLearningTimes(events: LearningEvent[]): Map<string, number> {
	const measured = new Map<string, number>();
	const attemptKey = (courseId: string, attemptId: string) =>
		JSON.stringify([courseId, attemptId]);
	for (const event of events) {
		if (!event.courseId || event.type !== "LESSON_LEARNING_SUBMIT") continue;
		const payload = payloadObject(event.payload);
		const attemptId = payload["lessonAttemptId"];
		const seconds = payload["effectiveTimeLearned"];
		if (
			typeof attemptId !== "string" ||
			!attemptId ||
			typeof seconds !== "number" ||
			!Number.isFinite(seconds) ||
			seconds < 0
		)
			continue;
		const key = attemptKey(event.courseId, attemptId);
		measured.set(key, Math.max(measured.get(key) ?? 0, seconds));
	}

	const totals = new Map<string, number>();
	const groups = new Map<
		string,
		{ courseId: string; events: { time: number; hasAttempt: boolean }[] }
	>();
	const measuredTimestamps = new Map<string, number[]>();
	const measuredRanges = new Map<string, Map<string, { start: number; end: number }>>();
	for (const [key, seconds] of measured) {
		const [courseId] = JSON.parse(key) as [string, string];
		totals.set(courseId, (totals.get(courseId) ?? 0) + seconds);
	}
	for (const event of events) {
		if (!event.courseId || !event.type.startsWith("LESSON_")) continue;
		const payload = payloadObject(event.payload);
		const attemptId =
			typeof payload["lessonAttemptId"] === "string" && payload["lessonAttemptId"]
				? payload["lessonAttemptId"]
				: null;
		const resourceKey = JSON.stringify([event.courseId, event.resourceId]);
		const time = event.createdAt.getTime();
		if (!Number.isFinite(time)) continue;
		if (attemptId && measured.has(attemptKey(event.courseId, attemptId))) {
			const timestamps = measuredTimestamps.get(resourceKey) ?? [];
			timestamps.push(time);
			measuredTimestamps.set(resourceKey, timestamps);
			const ranges = measuredRanges.get(resourceKey) ?? new Map();
			const range = ranges.get(attemptId) ?? { start: time, end: time };
			range.start = Math.min(range.start, time);
			range.end = Math.max(range.end, time);
			ranges.set(attemptId, range);
			measuredRanges.set(resourceKey, ranges);
			continue;
		}
		const group = groups.get(resourceKey) ?? { courseId: event.courseId, events: [] };
		group.events.push({ time, hasAttempt: !!attemptId });
		groups.set(resourceKey, group);
	}
	for (const [key, group] of groups) {
		const nearbyMeasured = measuredTimestamps.get(key) ?? [];
		const measuredRangesList = [...(measuredRanges.get(key)?.values() ?? [])];
		const times = group.events.sort((a, b) => a.time - b.time);
		let seconds = 0;
		for (let i = 1; i < times.length; i++) {
			const previous = times[i - 1];
			const current = times[i];
			const gap = current.time - previous.time;
			const overlapsMeasured =
				measuredRangesList.some(
					range => range.start <= current.time && range.end >= previous.time
				) ||
				nearbyMeasured.some(
					time =>
						(time >= previous.time && time <= current.time) ||
						(!previous.hasAttempt &&
							Math.abs(time - previous.time) <= SESSION_GAP_MS) ||
						(!current.hasAttempt && Math.abs(time - current.time) <= SESSION_GAP_MS)
				);
			if (gap <= SESSION_GAP_MS && !overlapsMeasured) seconds += gap / 1000;
		}
		totals.set(group.courseId, (totals.get(group.courseId) ?? 0) + seconds);
	}
	return totals;
}

export async function getCourseLearningTimes(username: string) {
	const events = await database.eventLog.findMany({
		where: { username, courseId: { not: null }, type: { startsWith: "LESSON_" } },
		select: { courseId: true, resourceId: true, type: true, createdAt: true, payload: true }
	});
	const totals = calculateCourseLearningTimes(events);
	const courseIds = [...totals].filter(([, seconds]) => seconds > 0).map(([id]) => id);
	if (!courseIds.length) return [];
	const courses = await database.course.findMany({
		where: { courseId: { in: courseIds } },
		select: { courseId: true, slug: true, title: true }
	});
	return courses
		.map(course => ({ ...course, seconds: totals.get(course.courseId) ?? 0 }))
		.sort(
			(a, b) =>
				b.seconds - a.seconds ||
				a.title.localeCompare(b.title) ||
				a.courseId.localeCompare(b.courseId)
		);
}
