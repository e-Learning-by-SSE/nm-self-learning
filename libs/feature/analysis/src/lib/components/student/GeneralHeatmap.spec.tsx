/** @jest-environment jsdom */
import "@testing-library/jest-dom";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { database } from "@self-learning/database/server";
import { getLearningActivity, getQuizActivity } from "../../server-side-metrics/learning-activity";
import { calculateActivityTimeDistributions, GeneralHeatmap } from "./GeneralHeatmap";

jest.mock("@self-learning/database/server", () => ({
	database: { eventLog: { findMany: jest.fn() } }
}));

const mockActivityUseQuery = jest.fn();
const mockQuizUseQuery = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: {
		metrics: {
			getLearningActivity: {
				useQuery: (...args: unknown[]) => mockActivityUseQuery(...args)
			},
			getQuizActivity: { useQuery: (...args: unknown[]) => mockQuizUseQuery(...args) }
		}
	}
}));

jest.mock("next-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } })
}));

type EventLogRow = {
	username: string;
	type: string;
	courseId: string;
	resourceId: string;
	createdAt: Date;
	payload: unknown;
};

const learner = "learner";
let eventLog: EventLogRow[] = [];

function makeEventLogMock() {
	return (args: {
		where: {
			username: string;
			courseId?: string;
			type?: string | { startsWith: string };
			OR?: ({ type: string | { startsWith: string } } | { courseId: { not: null } })[];
		};
	}) => {
		const { where } = args;
		return eventLog
			.filter(event => event.username === where.username)
			.filter(event => !where.courseId || event.courseId === where.courseId)
			.filter(event => {
				const matches = (filter: string | { startsWith: string }) =>
					typeof filter === "string"
						? event.type === filter
						: event.type.startsWith(filter.startsWith);
				return where.OR
					? where.OR.some(condition =>
							"type" in condition ? matches(condition.type) : event.courseId !== null
						)
					: !where.type || matches(where.type);
			})
			.map(({ type, courseId, resourceId, createdAt, payload }) => ({
				type,
				courseId,
				resourceId,
				createdAt,
				payload
			}));
	};
}

function activityEvent(
	username: string,
	createdAt: string,
	attemptId = createdAt,
	courseId = "course-a"
): EventLogRow {
	return {
		username,
		type: "LESSON_VIEW",
		courseId,
		resourceId: "lesson-a",
		createdAt: new Date(createdAt),
		payload: { lessonAttemptId: attemptId }
	};
}

function logoutEvent(username: string, createdAt: string): EventLogRow {
	return {
		username,
		type: "USER_LOGOUT",
		courseId: "course-a",
		resourceId: "course-a",
		createdAt: new Date(createdAt),
		payload: undefined
	};
}

function courseEvent(username: string, createdAt: string, courseId: string): EventLogRow {
	return {
		username,
		type: "COURSE_START",
		courseId,
		resourceId: courseId,
		createdAt: new Date(createdAt),
		payload: undefined
	};
}

function addSeconds(createdAt: string, seconds: number) {
	const date = new Date(createdAt);
	date.setSeconds(date.getSeconds() + seconds);
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function activitySpan(username: string, start: string, end: string): EventLogRow[] {
	return [
		activityEvent(username, start, `${start}-start`),
		activityEvent(username, end, `${start}-end`)
	];
}

function closedActivitySpan(username: string, start: string, end: string): EventLogRow[] {
	return [...activitySpan(username, start, end), logoutEvent(username, end)];
}

function quizEvent(username: string, createdAt: string, solved: unknown): EventLogRow {
	return {
		username,
		type: "LESSON_QUIZ_SUBMISSION",
		courseId: "course-a",
		resourceId: "quiz-a",
		createdAt: new Date(createdAt),
		payload: { solved }
	};
}

async function renderHeatmap(events: EventLogRow[] = [], courseId?: string) {
	eventLog = events;
	const [activityData, quizData] = await Promise.all([
		getLearningActivity(learner, courseId),
		getQuizActivity(learner)
	]);
	mockActivityUseQuery.mockReturnValue({ data: activityData, isLoading: false, isError: false });
	mockQuizUseQuery.mockReturnValue({ data: quizData, isLoading: false, isError: false });
	render(<GeneralHeatmap courseId={courseId} />);
	return { activityData, quizData };
}

function item(sectionName: string, label: string) {
	const section = screen.getByRole("region", { name: sectionName });
	return within(section).getByText(label).parentElement as HTMLElement;
}

function expectShare(section: string, label: string, share: string) {
	expect(within(item(section, label)).getByText(share)).toBeInTheDocument();
}

beforeEach(() => {
	jest.clearAllMocks();
	eventLog = [];
	(database.eventLog.findMany as jest.Mock).mockImplementation(makeEventLogMock());
});

describe("Heatmap", () => {
	describe("Learning Time", () => {
		describe("Daily", () => {
			describe("No activity", () => {
				it("shows the empty state when no user has event data", async () => {
					// Setup
					await renderHeatmap();

					// Exercise
					const emptyState = screen.getByText("Activity_Distribution_Empty");

					// Verify
					expect(emptyState).toBeInTheDocument();
					expect(
						screen.queryByRole("region", { name: "Activity_Distribution_Day" })
					).toBeNull();
				});

				it("does not infer time spent from an isolated activity timestamp", async () => {
					// Setup
					await renderHeatmap([activityEvent(learner, "2026-03-02T08:00:00")]);

					// Exercise
					const emptyState = screen.getByText("Activity_Distribution_Empty");

					// Verify
					expect(emptyState).toBeInTheDocument();
				});
			});

			it.each([
				["05:59", "Night", "2026-03-02T05:59:00"],
				["06:00", "Morning", "2026-03-02T06:00:00"],
				["12:00", "Midday", "2026-03-02T12:00:00"],
				["15:00", "Afternoon", "2026-03-02T15:00:00"],
				["18:00", "Evening", "2026-03-02T18:00:00"],
				["22:00", "Night", "2026-03-02T22:00:00"]
			])(
				"places a one-second learning interval at %s in the %s period",
				async (_time, period, date) => {
					// Setup
					await renderHeatmap(activitySpan(learner, date, addSeconds(date, 1)));

					// Exercise
					const expected = item("Activity_Distribution_Day", `Activity_Period_${period}`);

					// Verify
					expect(within(expected).getByText("100%")).toBeInTheDocument();
				}
			);

			it("weights time immediately across a period boundary by elapsed seconds", async () => {
				// Setup
				const { activityData } = await renderHeatmap(
					activitySpan(learner, "2026-03-02T11:59:00", "2026-03-02T12:00:01")
				);

				// Exercise
				const daily = screen.getByRole("region", { name: "Activity_Distribution_Day" });
				const durations = calculateActivityTimeDistributions(activityData);

				// Verify
				expect(durations.periods).toEqual([0, 60, 1, 0, 0]);
				expectShare("Activity_Distribution_Day", "Activity_Period_Morning", "98.4%"); // 60/61
				expectShare("Activity_Distribution_Day", "Activity_Period_Midday", "1.6%"); // 1/61
				expect(daily).toBeInTheDocument();
			});

			it("accumulates same-period learning time across different days", async () => {
				// Setup
				const { activityData } = await renderHeatmap([
					...closedActivitySpan(learner, "2026-03-02T08:00:00", "2026-03-02T08:00:01"),
					...closedActivitySpan(learner, "2026-03-03T08:00:00", "2026-03-03T08:00:01"),
					...closedActivitySpan(learner, "2026-03-04T12:00:00", "2026-03-04T12:00:02")
				]);

				// Exercise
				const morning = item("Activity_Distribution_Day", "Activity_Period_Morning");
				const durations = calculateActivityTimeDistributions(activityData);

				// Verify
				expect(durations.periods).toEqual([0, 2, 2, 0, 0]);
				expect(within(morning).getByText("50%")).toBeInTheDocument();
				expectShare("Activity_Distribution_Day", "Activity_Period_Midday", "50%");
			});

			it("includes elapsed time through the 1-hour session boundary", async () => {
				// Setup
				const totalTimeSpent = 60 * 60; // 1 hour in seconds
				const { activityData } = await renderHeatmap(
					activitySpan(learner, "2026-03-02T08:00:00", "2026-03-02T09:00:00")
				);

				// Exercise
				const morning = item("Activity_Distribution_Day", "Activity_Period_Morning");
				const durations = calculateActivityTimeDistributions(activityData);

				// Verify
				expect(durations.periods).toEqual([0, totalTimeSpent, 0, 0, 0]);
				expect(within(morning).getByText("100%")).toBeInTheDocument();
			});

			it("caps elapsed time at 1 hour when activity resumes after a longer gap", async () => {
				// Setup
				const totalTimeSpent = 60 * 60; // 1 hour in seconds (cut-off after that time)
				const { activityData } = await renderHeatmap(
					activitySpan(learner, "2026-03-02T08:00:00", "2026-03-02T09:00:01")
				);

				// Exercise
				const durations = calculateActivityTimeDistributions(activityData);

				// Verify
				const morning = item("Activity_Distribution_Day", "Activity_Period_Morning");
				expect(durations.periods).toEqual([0, totalTimeSpent, 0, 0, 0]);
				expect(within(morning).getByText("100%")).toBeInTheDocument();
			});

			it("attributes time before a course change to the course being left", async () => {
				// Setup
				const events = [
					activityEvent(learner, "2026-03-02T08:00:00", "course-a-start", "course-a"),
					courseEvent(learner, "2026-03-02T08:30:00", "course-b"),
					activityEvent(learner, "2026-03-02T09:00:00", "course-b-next", "course-b")
				];
				const { activityData } = await renderHeatmap(events, "course-a");

				// Exercise
				const durations = calculateActivityTimeDistributions(activityData);

				// Verify
				const morning = item("Activity_Distribution_Day", "Activity_Period_Morning");
				expect(durations.periods).toEqual([0, 1800, 0, 0, 0]);
				expect(within(morning).getByText("100%")).toBeInTheDocument();
			});

			it("stops at logout and starts a fresh interval after the next login", async () => {
				// Setup
				const { activityData } = await renderHeatmap([
					activityEvent(learner, "2026-03-02T08:00:00", "before-logout"),
					logoutEvent(learner, "2026-03-02T08:30:00"),
					{
						...activityEvent(learner, "2026-03-02T08:30:05", "after-login"),
						type: "USER_LOGIN"
					},
					activityEvent(learner, "2026-03-02T08:31:00", "next-activity"),
					activityEvent(learner, "2026-03-02T08:32:00", "following-activity")
				]);

				// Exercise
				const durations = calculateActivityTimeDistributions(activityData);

				// Verify
				expect(durations.periods).toEqual([0, 1860, 0, 0, 0]);
			});

			it("uses only the selected learner's events when the log contains multiple users", async () => {
				// Setup
				await renderHeatmap([
					...activitySpan(learner, "2026-03-02T08:00:00", "2026-03-02T08:00:01"),
					...activitySpan("another-user", "2026-03-02T23:00:00", "2026-03-02T23:00:01")
				]);

				// Exercise
				const morning = item("Activity_Distribution_Day", "Activity_Period_Morning");

				// Verify
				expect(within(morning).getByText("100%")).toBeInTheDocument();
				expectShare("Activity_Distribution_Day", "Activity_Period_Night", "0%");
			});
		});

		describe("Monthly", () => {
			it("distributes learning time across multiple weekdays", async () => {
				// Setup
				await renderHeatmap([
					...closedActivitySpan(learner, "2026-03-02T08:00:00", "2026-03-02T08:00:01"),
					...closedActivitySpan(learner, "2026-03-03T08:00:00", "2026-03-03T08:00:01")
				]);

				// Exercise
				const week = screen.getByRole("region", { name: "Activity_Distribution_Week" });

				// Verify
				expect(within(week).getByText("Mon").parentElement).toHaveTextContent("50%");
				expect(within(week).getByText("Tue").parentElement).toHaveTextContent("50%");
			});

			it("groups learning time on the same weekday across different months", async () => {
				// Setup
				await renderHeatmap([
					...closedActivitySpan(learner, "2026-01-05T08:00:00", "2026-01-05T08:00:01"),
					...closedActivitySpan(learner, "2026-02-02T08:00:00", "2026-02-02T08:00:01")
				]);

				// Exercise
				const monday = within(
					screen.getByRole("region", { name: "Activity_Distribution_Week" })
				).getByText("Mon");

				// Verify
				expect(monday.parentElement).toHaveTextContent("100%");
			});

			it("splits time across the midnight weekday boundary", async () => {
				// Setup
				await renderHeatmap(
					activitySpan(learner, "2026-03-02T23:59:30", "2026-03-03T00:00:30")
				);

				// Exercise
				const week = screen.getByRole("region", { name: "Activity_Distribution_Week" });

				// Verify
				expect(within(week).getByText("Mon").parentElement).toHaveTextContent("50%");
				expect(within(week).getByText("Tue").parentElement).toHaveTextContent("50%");
			});
		});

		describe("Yearly", () => {
			it("distributes learning time across separate months", async () => {
				// Setup
				await renderHeatmap([
					...closedActivitySpan(learner, "2026-01-05T08:00:00", "2026-01-05T08:00:01"),
					...closedActivitySpan(learner, "2026-02-05T08:00:00", "2026-02-05T08:00:01")
				]);

				// Exercise
				const year = screen.getByRole("region", { name: "Activity_Distribution_Year" });

				// Verify
				expect(within(year).getByText("Jan").parentElement).toHaveTextContent("50%");
				expect(within(year).getByText("Feb").parentElement).toHaveTextContent("50%");
			});

			it("combines learning time in the same month across different weekdays", async () => {
				// Setup
				await renderHeatmap([
					...closedActivitySpan(learner, "2026-01-05T08:00:00", "2026-01-05T08:00:01"),
					...closedActivitySpan(learner, "2026-01-20T08:00:00", "2026-01-20T08:00:01")
				]);

				// Exercise
				const january = within(
					screen.getByRole("region", { name: "Activity_Distribution_Year" })
				).getByText("Jan");

				// Verify
				expect(january.parentElement).toHaveTextContent("100%");
			});

			it("splits time across a month boundary at midnight", async () => {
				// Setup
				await renderHeatmap(
					activitySpan(learner, "2026-01-31T23:59:30", "2026-02-01T00:00:30")
				);

				// Exercise
				const year = screen.getByRole("region", { name: "Activity_Distribution_Year" });

				// Verify
				expect(within(year).getByText("Jan").parentElement).toHaveTextContent("50%");
				expect(within(year).getByText("Feb").parentElement).toHaveTextContent("50%");
			});

			it("ignores invalid event timestamps", async () => {
				// Setup
				await renderHeatmap([activityEvent(learner, "not-a-date")]);

				// Exercise
				const emptyState = screen.getByText("Activity_Distribution_Empty");

				// Verify
				expect(emptyState).toBeInTheDocument();
			});
		});
	});

	describe("Success Rate", () => {
		it("shows the empty state when the learner has no quiz results", async () => {
			// Setup
			await renderHeatmap([]);

			// Exercise
			fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

			// Verify
			expect(screen.getByText("Quiz_Distribution_Empty")).toBeInTheDocument();
			expect(screen.queryByRole("region", { name: "Activity_Distribution_Day" })).toBeNull();
		});

		describe("Daily", () => {
			it("calculates the success rate for events in one period", async () => {
				// Setup
				await renderHeatmap([quizEvent(learner, "2026-03-02T08:00:00", true)]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				expectShare("Activity_Distribution_Day", "Activity_Period_Morning", "100%");
				expectShare("Activity_Distribution_Day", "Activity_Period_Night", "—");
			});

			it("calculates separate success rates for events across periods", async () => {
				// Setup
				await renderHeatmap([
					quizEvent(learner, "2026-03-02T08:00:00", true),
					quizEvent(learner, "2026-03-02T08:10:00", false),
					quizEvent(learner, "2026-03-02T12:00:00", true)
				]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				expectShare("Activity_Distribution_Day", "Activity_Period_Morning", "50%");
				expectShare("Activity_Distribution_Day", "Activity_Period_Midday", "100%");
			});

			it("uses only the selected learner's quiz results when multiple users have results", async () => {
				// Setup
				await renderHeatmap([
					quizEvent(learner, "2026-03-02T08:00:00", true),
					quizEvent("another-user", "2026-03-02T08:00:00", false)
				]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				expectShare("Activity_Distribution_Day", "Activity_Period_Morning", "100%");
			});
		});

		describe("Monthly", () => {
			it("calculates success rates by weekday", async () => {
				// Setup
				await renderHeatmap([
					quizEvent(learner, "2026-03-02T08:00:00", true),
					quizEvent(learner, "2026-03-02T08:05:00", false),
					quizEvent(learner, "2026-03-03T08:00:00", true)
				]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				const week = screen.getByRole("region", { name: "Activity_Distribution_Week" });
				expect(within(week).getByText("Mon").parentElement).toHaveTextContent("50%");
				expect(within(week).getByText("Tue").parentElement).toHaveTextContent("100%");
			});

			it("keeps the same weekday category across different weeks", async () => {
				// Setup
				await renderHeatmap([
					quizEvent(learner, "2026-03-02T08:00:00", true),
					quizEvent(learner, "2026-03-09T08:00:00", false)
				]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				const monday = within(
					screen.getByRole("region", { name: "Activity_Distribution_Week" })
				).getByText("Mon");
				expect(monday.parentElement).toHaveTextContent("50%");
			});
		});

		describe("Yearly", () => {
			it("calculates success rates by month", async () => {
				// Setup
				await renderHeatmap([
					quizEvent(learner, "2026-01-05T08:00:00", true),
					quizEvent(learner, "2026-01-05T08:05:00", false),
					quizEvent(learner, "2026-02-05T08:00:00", true)
				]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				const year = screen.getByRole("region", { name: "Activity_Distribution_Year" });
				expect(within(year).getByText("Jan").parentElement).toHaveTextContent("50%");
				expect(within(year).getByText("Feb").parentElement).toHaveTextContent("100%");
			});

			it("keeps the same month category across different years", async () => {
				// Setup
				await renderHeatmap([
					quizEvent(learner, "2025-01-05T08:00:00", true),
					quizEvent(learner, "2026-01-05T08:00:00", false)
				]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				const january = within(
					screen.getByRole("region", { name: "Activity_Distribution_Year" })
				).getByText("Jan");
				expect(january.parentElement).toHaveTextContent("50%");
			});

			it("ignores a quiz result with a non-boolean solved value", async () => {
				// Setup
				await renderHeatmap([quizEvent(learner, "2026-01-05T08:00:00", "true")]);

				// Exercise
				fireEvent.change(screen.getByRole("combobox"), { target: { value: "quiz" } });

				// Verify
				expect(screen.getByText("Quiz_Distribution_Empty")).toBeInTheDocument();
			});
		});
	});
});
