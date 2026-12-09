import { database } from "@self-learning/database/server";
import type { Prisma } from "@self-learning/database/server";

type MetricsDatabase = Pick<Prisma.TransactionClient, "eventLog" | "course">;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SESSION_GAP_MS = 30 * 60 * 1000;
type TimedEvent = { createdAt: Date; courseId: string | null };
type Session = { start: number; end: number; courseId: string | null };

/** Group event timestamps into sessions using the former view's 30-minute threshold. */
export function makeSessions(events: TimedEvent[], byCourse: boolean): Session[] {
	const groups = new Map<string, number[]>();
	for (const event of events) {
		if (byCourse && !event.courseId) continue;
		const time = event.createdAt.getTime();
		if (!Number.isFinite(time)) continue;
		const key = byCourse ? event.courseId! : "";
		const times = groups.get(key) ?? [];
		times.push(time);
		groups.set(key, times);
	}
	const sessions: Session[] = [];
	for (const [key, times] of groups) {
		times.sort((a, b) => a - b);
		let start = times[0],
			end = times[0];
		for (const time of times.slice(1)) {
			if (time - end > SESSION_GAP_MS) {
				sessions.push({ start, end, courseId: byCourse ? key : null });
				start = time;
			}
			end = time;
		}
		sessions.push({ start, end, courseId: byCourse ? key : null });
	}
	return sessions;
}

function dailyTotals(sessions: Session[]) {
	const totals = new Map<string, { courseId: string | null; day: Date; timeSeconds: number }>();
	for (const session of sessions) {
		if (session.end <= session.start) continue;
		const day = Math.floor(session.start / DAY_MS) * DAY_MS;
		const key = JSON.stringify([session.courseId, day]);
		const entry = totals.get(key) ?? {
			courseId: session.courseId,
			day: new Date(day),
			timeSeconds: 0
		};
		entry.timeSeconds += (session.end - session.start) / 1000;
		totals.set(key, entry);
	}
	return [...totals.values()].sort((a, b) => a.day.getTime() - b.day.getTime());
}

async function getEvents(username: string, client: MetricsDatabase) {
	return client.eventLog.findMany({
		where: { username },
		select: { createdAt: true, courseId: true }
	});
}

export async function getDailyLearningTime(username: string, client: MetricsDatabase = database) {
	return dailyTotals(makeSessions(await getEvents(username, client), false)).map(
		({ day, timeSeconds }) => ({ day, timeSeconds })
	);
}

export async function getHourlyLearningTime(username: string, client: MetricsDatabase = database) {
	const totals = new Map<number, number>();
	for (const { start, end } of makeSessions(await getEvents(username, client), false)) {
		for (let hour = Math.floor(start / HOUR_MS) * HOUR_MS; hour < end; hour += HOUR_MS) {
			const seconds = (Math.min(end, hour + HOUR_MS) - Math.max(start, hour)) / 1000;
			if (seconds > 0) totals.set(hour, (totals.get(hour) ?? 0) + seconds);
		}
	}
	return [...totals]
		.sort(([a], [b]) => a - b)
		.map(([hour, timeSeconds]) => ({ hour: new Date(hour), timeSeconds }));
}

export async function getDailyLearningTimeByCourse(
	username: string,
	client: MetricsDatabase = database
) {
	const daily = dailyTotals(makeSessions(await getEvents(username, client), true));
	const ids = [...new Set(daily.flatMap(row => (row.courseId ? [row.courseId] : [])))];
	const courses = ids.length
		? await client.course.findMany({
				where: { courseId: { in: ids } },
				select: { courseId: true, title: true }
			})
		: [];
	const titles = new Map(courses.map(course => [course.courseId, course.title]));
	return daily.flatMap(row =>
		row.courseId
			? [{ ...row, courseId: row.courseId, courseTitle: titles.get(row.courseId) ?? null }]
			: []
	);
}

export async function getLearningStreak(username: string, client: MetricsDatabase = database) {
	const days = [
		...new Set(
			(await getEvents(username, client))
				.map(event => Math.floor(event.createdAt.getTime() / DAY_MS))
				.filter(Number.isFinite)
		)
	].sort((a, b) => a - b);
	let currentStreakDays = 0,
		longestStreakDays = 0,
		previous: number | undefined;
	for (const day of days) {
		currentStreakDays =
			previous !== undefined && day === previous + 1 ? currentStreakDays + 1 : 1;
		longestStreakDays = Math.max(longestStreakDays, currentStreakDays);
		previous = day;
	}
	// Match the existing metric: the most recent recorded streak, even if it ended earlier.
	return { currentStreakDays, longestStreakDays };
}

export async function getHourlyQuizResults(username: string, client: MetricsDatabase = database) {
	const events = await client.eventLog.findMany({
		where: { username, type: "LESSON_QUIZ_SUBMISSION" },
		select: { createdAt: true, payload: true }
	});
	const totals = new Map<number, { correctAnswers: number; wrongAnswers: number }>();
	for (const { createdAt, payload } of events) {
		if (
			!payload ||
			typeof payload !== "object" ||
			Array.isArray(payload) ||
			typeof payload["solved"] !== "boolean"
		)
			continue;
		const hour = Math.floor(createdAt.getTime() / HOUR_MS) * HOUR_MS;
		if (!Number.isFinite(hour)) continue;
		const row = totals.get(hour) ?? { correctAnswers: 0, wrongAnswers: 0 };
		if (payload["solved"]) row.correctAnswers++;
		else row.wrongAnswers++;
		totals.set(hour, row);
	}
	return [...totals]
		.sort(([a], [b]) => a - b)
		.map(([hour, row]) => ({
			hour: new Date(hour),
			...row,
			averageAccuracyRate:
				(100 * row.correctAnswers) / (row.correctAnswers + row.wrongAnswers)
		}));
}
