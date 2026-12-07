import { database } from "@self-learning/database/server";

const SESSION_GAP_MS = 60 * 60 * 1000;

type ActivityEvent = {
	type?: string;
	courseId: string | null;
	resourceId: string | null;
	createdAt: Date;
	payload: unknown;
};

export type ActivityInterval = {
	courseId: string | null;
	start: Date;
	end: Date;
};

function getActivityEvents(events: ActivityEvent[]): ActivityEvent[] {
	return events
		.filter(
			event => Number.isFinite(event.createdAt.getTime()) && event.type?.startsWith("LESSON_")
		)
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

export function getActivityIntervals(
	events: ActivityEvent[],
	courseId?: string
): ActivityInterval[] {
	const activityEvents = getActivityEvents(events);
	const timeline = [
		...activityEvents.map(event => ({ kind: "activity" as const, event })),
		...events
			.filter(
				event =>
					Number.isFinite(event.createdAt.getTime()) &&
					(event.type === "USER_LOGIN" ||
						event.type === "USER_LOGOUT" ||
						(Boolean(event.courseId) && !event.type?.startsWith("LESSON_")))
			)
			.map(event => ({ kind: "boundary" as const, event }))
	].sort((a, b) => {
		const difference = a.event.createdAt.getTime() - b.event.createdAt.getTime();
		return difference || (a.kind === "activity" ? -1 : 1);
	});

	const intervals: ActivityInterval[] = [];
	let previous: ActivityEvent | undefined;
	const closeInterval = (end: Date) => {
		if (!previous) return;
		const startTime = previous.createdAt.getTime();
		const endTime = Math.min(end.getTime(), startTime + SESSION_GAP_MS);
		if (endTime > startTime && (!courseId || previous.courseId === courseId)) {
			intervals.push({
				courseId: previous.courseId,
				start: previous.createdAt,
				end: new Date(endTime)
			});
		}
	};

	for (const entry of timeline) {
		if (entry.kind === "boundary") {
			if (entry.event.type === "USER_LOGOUT") {
				closeInterval(entry.event.createdAt);
				previous = undefined;
				continue;
			}
			if (
				entry.event.type === "USER_LOGIN" ||
				(previous?.courseId &&
					entry.event.courseId &&
					previous.courseId !== entry.event.courseId)
			) {
				closeInterval(entry.event.createdAt);
				previous = undefined;
			}
			continue;
		}
		if (previous) closeInterval(entry.event.createdAt);
		previous = entry.event;
	}

	return intervals;
}

export async function getLearningActivity(
	username: string,
	courseId?: string
): Promise<ActivityInterval[]> {
	const events = await database.eventLog.findMany({
		where: {
			username,
			OR: [{ courseId: { not: null } }, { type: "USER_LOGIN" }, { type: "USER_LOGOUT" }]
		},
		select: { type: true, courseId: true, resourceId: true, createdAt: true, payload: true }
	});
	return getActivityIntervals(events, courseId);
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
