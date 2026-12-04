import { database } from "@self-learning/database/server";

const SESSION_GAP_MS = 30 * 60 * 1000;

type ActivityEvent = {
	courseId: string | null;
	resourceId: string | null;
	createdAt: Date;
	payload: unknown;
};

/** Use the first event of each attempt, and group older events into sessions. */
export function getActivityTimestamps(events: ActivityEvent[]): Date[] {
	const attempts = new Map<string, Date>();
	const groups = new Map<string, { identified: number[]; legacy: number[] }>();
	for (const event of events) {
		const time = event.createdAt.getTime();
		if (!Number.isFinite(time)) continue;
		const payload = event.payload;
		const attemptId =
			payload && typeof payload === "object" && !Array.isArray(payload)
				? (payload as Record<string, unknown>)["lessonAttemptId"]
				: null;
		const groupKey = JSON.stringify([event.courseId, event.resourceId]);
		const group = groups.get(groupKey) ?? { identified: [], legacy: [] };
		if (typeof attemptId === "string" && attemptId.length > 0) {
			const key = JSON.stringify([event.courseId, attemptId]);
			const previous = attempts.get(key);
			if (!previous || time < previous.getTime()) attempts.set(key, event.createdAt);
			group.identified.push(time);
		} else {
			group.legacy.push(time);
		}
		groups.set(groupKey, group);
	}

	const timestamps = [...attempts.values()];
	for (const group of groups.values()) {
		group.identified.sort((a, b) => a - b);
		group.legacy.sort((a, b) => a - b);
		let previousLegacy: number | undefined;
		let identifiedIndex = 0;
		for (const time of group.legacy) {
			while (
				identifiedIndex < group.identified.length &&
				group.identified[identifiedIndex] < time - SESSION_GAP_MS
			) {
				identifiedIndex++;
			}
			const overlapsAttempt =
				identifiedIndex < group.identified.length &&
				group.identified[identifiedIndex] <= time + SESSION_GAP_MS;
			if (
				!overlapsAttempt &&
				(previousLegacy === undefined || time - previousLegacy > SESSION_GAP_MS)
			) {
				timestamps.push(new Date(time));
			}
			previousLegacy = overlapsAttempt ? undefined : time;
		}
	}
	return timestamps;
}

export async function getLearningActivity(username: string, courseId?: string) {
	const events = await database.eventLog.findMany({
		where: { username, ...(courseId ? { courseId } : {}), type: { startsWith: "LESSON_" } },
		select: { courseId: true, resourceId: true, createdAt: true, payload: true }
	});
	return getActivityTimestamps(events);
}

export async function getQuizActivity(username: string, courseId?: string) {
	const events = await database.eventLog.findMany({
		where: { username, ...(courseId ? { courseId } : {}), type: "LESSON_QUIZ_SUBMISSION" },
		select: { createdAt: true, payload: true }
	});
	return events.flatMap(({ createdAt, payload }) => {
		if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
		const solved = (payload as Record<string, unknown>)["solved"];
		return typeof solved === "boolean" ? [{ createdAt, solved }] : [];
	});
}
