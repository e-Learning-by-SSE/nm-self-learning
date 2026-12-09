import { duplicateRemover } from "@e-learning-by-sse/nm-skill-lib";
import { BookOpenIcon, ChartBarIcon, LinkIcon } from "@heroicons/react/24/outline";
import { CheckIcon, CogIcon } from "@heroicons/react/24/solid";
import { withTranslations } from "@self-learning/api";
import { SmallGradeBadge } from "@self-learning/completion";
import { database } from "@self-learning/database/server";
import {
	I18N_NAMESPACE as DIARY_I18N_NAMESPACE,
	LearningDiaryEntryStatusBadge,
	StatusBadgeInfo
} from "@self-learning/diary";
import { EnrollmentDetails, getEnrollmentDetails } from "@self-learning/enrollment/server";
import {
	CourseEnrollmentOverview,
	PlatformStats,
	PlatformStatsAchievementsSection,
	StreakIndicatorCircle,
	StreakSlotMachineDialog
} from "@self-learning/profile";
import { EventTypeMap, LoginStreak } from "@self-learning/types";
import {
	SectionCard,
	ImageCard,
	ImageCardBadge,
	ImageOrPlaceholder,
	ProgressBar,
	Tooltip,
	useTimeIntervalFormatter
} from "@self-learning/ui/common";
import { CenteredSection, useRequiredSession } from "@self-learning/ui/layouts";
import { handleEmailTracking } from "@self-learning/ui/notifications/server";
import { withAuth } from "@self-learning/util/auth/server";
import { formatDateDistanceToNow, formatDateStringShort, IdSet } from "@self-learning/util/common";
import { startOfToday } from "date-fns";
import { NextComponentType, NextPageContext } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { useTranslation } from "next-i18next";
import { useState } from "react";

type Student = Awaited<ReturnType<typeof getStudent>>;

type RecentLesson = {
	title: string | null;
	slug: string;
	courseSlug: string;
	courseImgUrl?: string | null;
	touchedAt: Date;
	completed: boolean;
	performanceScore?: number;
};

type Submission = {
	username: string;
	payload: {
		lessonAttemptId: string;
		completionState: "completed" | "failed";
		effectiveTimeLearned: number;
	};
};

async function getPlattformCompetitionStats(
	loggedInUsername: string
): Promise<Omit<PlatformStats, "own">> {
	const achievements = await database.achievementProgress.findMany({
		where: {
			redeemedAt: {
				gte: startOfToday()
			}
		},
		select: {
			achievement: {
				select: {
					title: true,
					id: true
				}
			}
		},
		orderBy: {
			redeemedAt: "desc"
		},
		take: 5
	});

	const learningSubmissions = await database.eventLog.findMany({
		where: {
			createdAt: {
				gte: startOfToday()
			},
			type: {
				equals: "LESSON_LEARNING_SUBMIT"
			}
		},
		select: {
			type: true,
			payload: true,
			createdAt: true,
			username: true
		},
		orderBy: {
			createdAt: "desc"
		},
		take: 1000 // increase to get more data for stats
	});
	const formattedLearningSubmissions = learningSubmissions.map(submission => ({
		...submission,
		payload: submission.payload as EventTypeMap["LESSON_LEARNING_SUBMIT"]
	}));
	const longestLearningSession = getUserWithHighestLearnedTime(formattedLearningSubmissions);

	const learningUnitsLearned = await database.completedLesson.groupBy({
		by: ["username"],
		where: {
			createdAt: {
				gte: startOfToday()
			}
		},
		_count: {
			lessonId: true
		}
	});

	const topUser = await database.user.findFirst({
		select: {
			name: true,
			student: {
				select: {
					completedLessons: {
						select: {
							performanceScore: true
						}
					}
				}
			},
			gamificationProfile: {
				select: {
					loginStreak: true,
					xp: true,
					achievementProgress: {
						select: {
							achievement: {
								select: {
									id: true
								}
							}
						},
						where: {
							redeemedAt: {
								not: null
							}
						}
					}
				}
			}
		},
		where: {
			gamificationProfile: {
				// This ensures only users with a gamificationProfile are considered // should not happen
				isNot: null
			}
		},
		orderBy: {
			gamificationProfile: {
				xp: "desc"
			}
		}
	});

	const topUserLoginStreak = topUser?.gamificationProfile?.loginStreak as LoginStreak;
	const topUsersCompletions = topUser?.student?.completedLessons ?? [];
	const topUserAverageScore = calculateAverage(
		topUsersCompletions.map(lesson => lesson.performanceScore)
	);

	return {
		topUser: {
			currentStreak: topUserLoginStreak?.count ?? 0,
			achievementCount: topUser?.gamificationProfile?.achievementProgress?.length ?? 0,
			averageRating: topUserAverageScore,
			isCurrentUser: topUser?.name === loggedInUsername
		},
		today: {
			newAchievements: achievements.map(a => ({
				id: a.achievement.id,
				title: a.achievement.title
			})),
			longestLearningSession: longestLearningSession.highest.totalLearned,
			mostLessonsCompleted: Math.max(
				...(learningUnitsLearned.map(u => u._count.lessonId).filter(Boolean) as number[]),
				0
			)
		}
	};
}

function getUserWithHighestLearnedTime(submissions: Submission[]) {
	// 1. Nur "completed" Events
	const completed = submissions.filter(s => s.payload.completionState === "completed");
	// 2. Gruppieren: user -> lessonAttemptId -> [submissions]
	const userLessonMap = new Map<string, Map<string, Submission>>();

	for (const sub of completed) {
		if (!userLessonMap.has(sub.username)) {
			userLessonMap.set(sub.username, new Map());
		}
		// TODO Marcel fix, added non-null exception. Please revise code
		// eslint-disable-next-line  @typescript-eslint/no-non-null-assertion
		const lessonMap = userLessonMap.get(sub.username)!;
		const existing = lessonMap.get(sub.payload.lessonAttemptId);

		// 3. Nur den mit dem höchsten effectiveTimeLearned behalten
		if (!existing || sub.payload.effectiveTimeLearned > existing.payload.effectiveTimeLearned) {
			lessonMap.set(sub.payload.lessonAttemptId, sub);
		}
	}

	// 4. Pro User: Summe der höchsten effectiveTimeLearned pro lessonAttemptId
	const userTotals: { username: string; totalLearned: number }[] = [];
	for (const [username, lessonMap] of userLessonMap.entries()) {
		const total = Array.from(lessonMap.values()).reduce(
			(sum, sub) => sum + sub.payload.effectiveTimeLearned,
			0
		);
		userTotals.push({ username, totalLearned: total });
	}

	// 5. User mit dem höchsten Wert finden
	const highest = userTotals.reduce(
		(max, curr) => (curr.totalLearned > max.totalLearned ? curr : max),
		{ username: "", totalLearned: 0 }
	);
	return { userTotals, highest };
}

async function getStudent(username: string) {
	const student = await database.student.findUniqueOrThrow({
		where: { username },
		select: {
			_count: {
				select: {
					completedLessons: true,
					enrollments: true,
					learningDiaryEntrys: true
				}
			},
			user: {
				select: {
					displayName: true,
					name: true,
					image: true,
					email: true,
					gamificationProfile: {
						select: {
							loginStreak: true,
							energy: true,
							longestStreak: true
						}
					},
					featureFlags: true
				}
			},
			completedLessons: {
				orderBy: { performanceScore: "desc" },
				select: {
					lessonId: true,
					createdAt: true,
					performanceScore: true,
					lesson: {
						select: {
							slug: true,
							title: true
						}
					},
					course: {
						select: {
							slug: true,
							title: true,
							imgUrl: true
						}
					}
				}
			},
			enrollments: {
				orderBy: { createdAt: "desc" },
				select: {
					progress: true,
					status: true,
					lastProgressUpdate: true,
					course: {
						select: {
							title: true,
							slug: true,
							subtitle: true,
							imgUrl: true,
							authors: {
								select: {
									user: { select: { displayName: true } }
								}
							}
						}
					}
				}
			},
			learningDiaryEntrys: {
				orderBy: { createdAt: "desc" },
				take: 8,
				select: {
					createdAt: true,
					id: true,
					totalDurationLearnedMs: true,
					hasRead: true,
					isDraft: true,
					course: {
						select: {
							courseId: true,
							title: true,
							imgUrl: true
						}
					},
					lessonsLearned: true,
					courseSlug: true
				}
			}
		}
	});

	// add default values and type schema for meta
	return {
		...student,
		user: {
			...student.user,
			gamificationProfile: {
				...student.user.gamificationProfile,
				loginStreak: student.user.gamificationProfile?.loginStreak as unknown as LoginStreak
			}
		}
	};
}

// Method 1: Get lessons from diary entries
function getRecentLessonsFromDiary({
	student,
	lessonLimit
}: {
	student: Student;
	lessonLimit: number;
}): RecentLesson[] {
	// Get recent diary lessons
	const recentDiaryLessons = student.learningDiaryEntrys
		.flatMap(entry =>
			entry.lessonsLearned.map(lesson => ({
				lessonId: lesson.lessonId,
				courseSlug: entry.courseSlug,
				courseImgUrl: entry.course?.imgUrl,
				touchedAt: entry.createdAt
			}))
		)
		.sort((a, b) => new Date(b.touchedAt).getTime() - new Date(a.touchedAt).getTime())
		.slice(0, lessonLimit);

	// Enrich with completion data
	const completedLessonsMap = new Map(
		student.completedLessons.map(lesson => [lesson.lessonId, lesson])
	);

	return recentDiaryLessons.map(diaryLesson => {
		const completedLesson = completedLessonsMap.get(diaryLesson.lessonId);

		return {
			title: completedLesson?.lesson.title || null,
			slug: completedLesson?.lesson.slug || "",
			courseSlug: diaryLesson.courseSlug,
			courseImgUrl: diaryLesson.courseImgUrl,
			touchedAt: diaryLesson.touchedAt,
			completed: !!completedLesson,
			performanceScore: completedLesson?.performanceScore
		};
	});
}

// Method 2: Get lessons from completions only
function getRecentLessonsFromCompletions({
	student,
	lessonLimit
}: {
	student: Student;
	lessonLimit: number;
}): RecentLesson[] {
	return student.completedLessons
		.map(completedLesson => ({ ...completedLesson, id: completedLesson.lessonId })) // for duplicate removal
		.sort((a, b) => b.performanceScore - a.performanceScore) // sort to remove only the lowest performance score duplicates
		.filter(duplicateRemover())
		.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
		.slice(0, lessonLimit)
		.map(completedLesson => ({
			title: completedLesson.lesson.title,
			slug: completedLesson.lesson.slug,
			courseSlug: completedLesson.course?.slug || "",
			courseImgUrl: completedLesson.course?.imgUrl,
			touchedAt: completedLesson.createdAt,
			completed: true,
			performanceScore: completedLesson.performanceScore
		}));
}

async function loadMostRecentLessons({
	student,
	lessonLimit
}: {
	student: Student;
	lessonLimit: number;
}): Promise<RecentLesson[]> {
	if (student.user.featureFlags?.learningDiary ?? false) {
		return getRecentLessonsFromDiary({ student, lessonLimit });
	} else {
		return getRecentLessonsFromCompletions({ student, lessonLimit });
	}
}

type Props = {
	student: Student;
	recentLessons: RecentLesson[];
	enrollments: EnrollmentDetails[];
	competitionStats: PlatformStats;
};

function ProfilLayout(
	Component: NextComponentType<NextPageContext, unknown, Props>,
	pageProps: Props
) {
	return (
		<CenteredSection>
			<Component {...pageProps} />
		</CenteredSection>
		// <DashboardSidebarLayout>
		// 	<Component {...pageProps} />
		// </DashboardSidebarLayout>
	);
}
ProfilPage.getLayout = ProfilLayout;

export const getServerSideProps = withTranslations(
	[...new Set([...DIARY_I18N_NAMESPACE, "common", "pages-profile"])],
	withAuth<Props>(async (context, user) => {
		// TODO remove this check when gamification is fully enabled
		const isParticipant = user.featureFlags.experimental;
		if (!isParticipant) {
			return {
				redirect: {
					destination: "/dashboard",
					permanent: false
				}
			};
		}

		const trackingResult = await handleEmailTracking(context);
		if (trackingResult.shouldRedirect) {
			return {
				redirect: {
					destination: "/profile",
					permanent: false
				}
			};
		}

		const student = await getStudent(user.name);
		const recentLessons = await loadMostRecentLessons({ student, lessonLimit: 8 });
		const competitionStatsPartial = await getPlattformCompetitionStats(user.name);
		const competitionStats = {
			...competitionStatsPartial,
			own: {
				currentStreak: student.user.gamificationProfile.loginStreak.count,
				averageRating: calculateAverage(
					student.completedLessons.map(lesson => lesson.performanceScore)
				)
			}
		};

		const enrollments = await getEnrollmentDetails(user.name);

		return {
			props: {
				student,
				recentLessons,
				enrollments,
				competitionStats
				// refactor this to load the data in the student function to have a single query
			}
		};
	})
);

export default function ProfilPage({
	student,
	recentLessons,
	enrollments,
	competitionStats
}: Props) {
	const { t } = useTranslation("pages-profile");
	const { user, learningDiaryEntrys } = student;

	const router = useRouter();

	const openSettings = () => {
		router.push("/user-settings");
	};

	const ltbEnabled = user.featureFlags?.learningDiary ?? false;
	const gamificationProfile = user.gamificationProfile;
	const [streakInfoOpen, setStreakInfoOpen] = useState(false);

	return (
		<div className="space-y-6">
			{/* Top row - Profile Card links, Stats/Achievements rechts */}
			<div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
				{/* Left column - Profile Card und Meine Funktionen */}
				<div className="lg:col-span-1 flex flex-col space-y-6 h-full">
					{/* Profile Card */}
					<div className="shrink-0">
						<ProfileCard
							student={student}
							openSettings={openSettings}
							setStreakInfoOpen={setStreakInfoOpen}
						/>
					</div>

					{/* Meine Funktionen - nimmt den verbleibenden Platz */}
					<div className="flex-1">
						<MyFunctionsCard />
					</div>
				</div>

				{/* Platform Stats & Achievements - nimmt die rechten 2 Spalten ein */}
				<div className="lg:col-span-2">
					<PlatformStatsAchievementsSection
						stats={competitionStats}
						completedLessons={student.completedLessons}
						className="h-full"
					/>
				</div>
			</div>

			{/* Rest of your existing content remains unchanged */}
			{/* Second row - Letzter Kurs und Zuletzt bearbeitete Lerneinheiten */}
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				{/* Last Course */}
				<SectionCard>
					<h2 className="mb-4 text-lg font-semibold text-c-text-strong">
						{t("Last_Course")}
					</h2>
					<LastCourseProgress
						lastEnrollment={
							student.enrollments.sort(
								(a, b) =>
									new Date(b.lastProgressUpdate).getTime() -
									new Date(a.lastProgressUpdate).getTime()
							)[0]
						}
					/>
				</SectionCard>

				{/* Recent Lessons / Learning Diary */}
				<SectionCard>
					{ltbEnabled ? (
						<>
							<StatusBadgeInfo
								header={t("Recent_Diary_Entries")}
								className="mb-4 text-lg font-semibold text-c-text-strong"
							/>
							<LastLearningDiaryEntry pages={learningDiaryEntrys} />
						</>
					) : (
						<>
							<h2 className="mb-4 text-lg font-semibold text-c-text-strong">
								{t("Recent_Lessons")}
							</h2>
							<LessonList lessons={recentLessons} />
						</>
					)}
				</SectionCard>
			</div>

			{/* Third row - Course Enrollment Overview (full width) */}
			<SectionCard>
				<h2 className="mb-4 text-lg font-semibold text-c-text-strong">
					{t("My_Learning_Plan")}
				</h2>
				<CourseEnrollmentOverview enrollments={enrollments} />
			</SectionCard>

			{/* Dialogs */}
			<StreakSlotMachineDialog
				energy={gamificationProfile.energy ?? 0}
				loginStreak={gamificationProfile.loginStreak}
				open={streakInfoOpen}
				trigger="dashboard"
				onClose={() => setStreakInfoOpen(false)}
			/>
		</div>
	);
}

function MyFunctionsCard() {
	const { t } = useTranslation("pages-profile");
	const session = useRequiredSession();
	const functions = [
		{
			title: t("Learning_Plan"),
			description: t("Learning_Plan_Description"),
			href: "/dashboard/courseOverview",
			icon: BookOpenIcon,
			condition: true
		},

		{
			title: t("Statistics"),
			description: t("Statistics_Description"),
			href: "/statistics",
			icon: ChartBarIcon,
			condition: false
		},
		{
			title: t("common:Learning-Diary"),
			description: t("Diary_Description"),
			href: "/learning-diary",
			icon: BookOpenIcon,
			condition: session.data?.user.featureFlags?.learningDiary
		},
		{
			title: t("Learning_Goals"),
			description: t("Learning_Goals_Description"),
			href: "/learning-diary/goals",
			icon: ChartBarIcon,
			condition: session.data?.user.featureFlags?.learningDiary
		},
		{
			title: t("common:Settings"),
			description: t("Settings_Description"),
			href: "/user-settings",
			icon: CogIcon,
			condition: true
		}
	];

	return (
		<SectionCard>
			<h2 className="mb-4 text-lg font-semibold text-c-text-strong">{t("My_Features")}</h2>
			<div className="space-y-1">
				{functions
					.filter(f => !!f.condition)
					.map((func, index) => (
						<div key={index}>
							<Link
								href={func.href}
								className="group flex items-center p-3 rounded-lg hover:bg-c-neutral-subtle transition-colors duration-150 cursor-pointer"
							>
								<div className="shrink-0 mr-3">
									<func.icon className="h-5 w-5 text-c-text-muted group-hover:text-c-text transition-colors" />
								</div>
								<div className="flex-1 min-w-0">
									<div className="flex items-center justify-between">
										<p className="text-sm font-medium text-c-text-strong group-hover:text-c-text transition-colors">
											{func.title}
										</p>
										<LinkIcon className="h-4 w-4 text-c-text-muted group-hover:text-c-text ml-2 shrink-0 transition-colors" />
									</div>
									<p className="text-xs text-c-text-muted mt-1">
										{func.description}
									</p>
								</div>
							</Link>
							{/* Trenner - außer beim letzten Element */}
							{index < functions.length - 1 && (
								<div className="border-b border-c-border-muted mx-3"></div>
							)}
						</div>
					))}
			</div>
		</SectionCard>
	);
}

function calculateAverage(scores: number[]) {
	if (scores.length === 0) return 0;
	const sum = scores.reduce((acc, val) => acc + val, 0);
	return sum / scores.length;
}

function ProfileCard({
	student,
	openSettings,
	setStreakInfoOpen
}: {
	student: Student;
	openSettings: () => void;
	setStreakInfoOpen: (open: boolean) => void;
}) {
	const { t } = useTranslation("pages-profile");
	const formatTimeInterval = useTimeIntervalFormatter();
	const { user, _count: completionCount, enrollments, completedLessons } = student;
	const gamificationProfile = user.gamificationProfile;
	const longestStreak =
		gamificationProfile.longestStreak || gamificationProfile.loginStreak.count;

	// Calculate additional metrics
	const totalLearningTime = 1232;
	// const averageScore = calculateAverage(completedLessons.map(lesson => lesson.performanceScore));

	const completedCourses = enrollments.filter(e => e.status === "COMPLETED").length;

	const uniqueCompletedLesson = new IdSet(
		completedLessons
			.map(lesson => ({ ...lesson, id: lesson.lessonId }))
			.sort((a, b) => b.performanceScore - a.performanceScore)
	);

	return (
		<section className="relative rounded-xl bg-linear-to-br from-white to-c-surface-0 shadow-sm border border-c-border-muted p-6 space-y-6">
			<div className="absolute -top-3 -right-3 h-16 w-16 z-10">
				<StreakIndicatorCircle
					count={gamificationProfile.loginStreak.count}
					status={gamificationProfile.loginStreak.status}
					onClick={() => setStreakInfoOpen(true)}
				/>
			</div>
			<div className="flex justify-start">
				<button
					onClick={openSettings}
					className="rounded-full p-2 hover:bg-c-neutral-muted transition-colors"
					title={t("common:Settings")}
				>
					<CogIcon className="h-5 w-5 text-c-text-muted" />
				</button>
			</div>
			{/* User Info */}
			<div className="flex flex-col items-center text-center space-y-3">
				<div className="relative">
					<ImageOrPlaceholder
						src={user.image ?? undefined}
						className="h-24 w-24 rounded-full object-cover border-4 border-white shadow-md"
					/>
					<div className="absolute -bottom-1 -right-1 h-6 w-6 bg-c-primary rounded-full border-2 border-white"></div>
				</div>
				<div>
					<h1 className="text-xl font-bold text-c-text-strong">{user.name}</h1>
					<p className="text-sm text-c-text-muted mt-1">{user.email}</p>
				</div>
			</div>

			{/* Stats Grid */}
			<div className="bg-white rounded-lg p-5 space-y-4 border border-c-border-muted">
				{/* Completion Stats */}
				<div>
					<h3 className="text-sm font-semibold text-c-text mb-3">{t("Completed")}</h3>
					<div className="grid grid-cols-2 gap-4">
						<div className="text-center">
							<div className="text-2xl font-bold text-c-primary-strong">
								{completedCourses}
							</div>
							<div className="text-xs text-c-text-muted uppercase tracking-wide">
								{t("common:Course_other")}
							</div>
						</div>
						<div className="text-center">
							<div className="text-2xl font-bold text-blue-600">
								{uniqueCompletedLesson.size}
							</div>
							<div className="text-xs text-c-text-muted uppercase tracking-wide">
								{t("common:Lesson_other")}
							</div>
						</div>
					</div>
				</div>

				<div className="border-t border-c-border-muted pt-4 space-y-3">
					{/* Learning Time */}
					<div className="flex items-center justify-between">
						<span className="text-sm text-c-text-muted">
							{t("Total_Learning_Time")}
						</span>
						<span className="text-sm font-semibold text-c-primary-strong">
							{formatTimeInterval(totalLearningTime)}
						</span>
					</div>

					{/* Longest Streak */}
					<div className="flex items-center justify-between">
						<span className="text-sm text-c-text-muted">{t("Longest_Streak")}</span>
						<span className="text-sm font-semibold text-c-primary-strong">
							{t("common:Duration_Day", { count: longestStreak })}
						</span>
					</div>
					{/*  */}
					<div className="flex items-center justify-between">
						<Tooltip content={t("Completed_Lessons_Tooltip")}>
							<span className="text-sm text-c-text-muted">
								{t("Completed_Lessons")}
							</span>
						</Tooltip>
						<span className="text-sm font-semibold text-c-primary-strong">
							{completionCount.completedLessons}
						</span>
					</div>
				</div>
			</div>
		</section>
	);
}

function LastLearningDiaryEntry({ pages }: { pages: Student["learningDiaryEntrys"] }) {
	const { t, i18n } = useTranslation("pages-profile");
	const formatTimeInterval = useTimeIntervalFormatter();
	return (
		<>
			{pages.length == 0 ? (
				<span className="text-sm text-c-text-muted">{t("No_Diary_Entries")}</span>
			) : (
				<>
					<ul className="flex max-h-96 flex-col gap-2 overflow-auto overflow-x-hidden">
						{pages.map((page, _) => (
							<Link
								className="text-sm font-medium"
								href={`/learning-diary/page/${page.id}/`}
								key={page.id}
							>
								<li
									className="hover: flex items-center rounded-lg border border-c-border-muted
                            p-3 transition-transform hover:bg-c-neutral-muted"
								>
									<div className="flex w-full flex-col lg:flex-row items-center justify-between gap-2 px-4">
										<div className="flex items-center gap-2">
											<LearningDiaryEntryStatusBadge
												isDraft={page.isDraft}
												hasRead={page.hasRead}
											/>
											<div className="flex flex-col">
												<span className="truncate max-w-full inline-block align-middle">
													{page.course.title}
												</span>
												<span className="text-xs text-c-text-muted truncate block max-w-full">
													{t("Time_Spent")}:{" "}
													{formatTimeInterval(
														page.totalDurationLearnedMs ?? 0
													)}
												</span>
											</div>
										</div>
										<span className="hidden text-xs text-c-text-muted md:block">
											{formatDateStringShort(
												page.createdAt,
												i18n.language.startsWith("en") ? "en" : "de"
											)}
										</span>
									</div>
								</li>
							</Link>
						))}
					</ul>
				</>
			)}
		</>
	);
}

function LessonList({ lessons }: { lessons: RecentLesson[] }) {
	const { t, i18n } = useTranslation("pages-profile");
	return (
		<>
			{lessons.length === 0 ? (
				<span className="text-sm text-c-text-muted">{t("No_Recent_Lessons")}</span>
			) : (
				<ul className="flex max-h-96 flex-col gap-3 overflow-auto overflow-x-visible">
					{lessons.map((lesson, index) => (
						<Link
							className="text-sm font-medium"
							href={`/courses/${lesson.courseSlug}/${lesson.slug}`}
							key={"course-" + index}
						>
							<li className="flex items-center rounded-lg border border-c-border overflow-hidden transition-all hover:scale-[1.02] hover:bg-c-neutral-subtle hover:shadow-md hover:border-c-border">
								{/* Course Image */}
								<ImageOrPlaceholder
									src={lesson.courseImgUrl ?? undefined}
									className="h-16 w-16 shrink-0 object-cover rounded-l-lg"
								/>

								{/* Content Area */}
								<div className="flex-1 flex items-center justify-between p-4 min-w-0">
									{/* Left side: Title and Date */}
									<div className="flex flex-col min-w-0 flex-1">
										<span className="font-medium text-c-text-strong truncate">
											{lesson.title || t("Unknown_Lesson")}
										</span>
										<span className="text-xs text-c-text-muted mt-1">
											{formatDateDistanceToNow(
												lesson.touchedAt,
												i18n.language.startsWith("en") ? "en" : "de"
											)}
										</span>
									</div>

									{/* Right side: Completion Status */}
									<div className="flex items-center gap-2 ml-4 shrink-0">
										{lesson.completed ? (
											<>
												<CheckIcon className="h-5 w-5 text-c-primary" />
												{
													<SmallGradeBadge
														rating={lesson.performanceScore ?? 0}
													/>
												}
											</>
										) : (
											<div className="h-5 w-5 rounded-full border-2 border-c-border-strong" />
										)}
									</div>
								</div>
							</li>
						</Link>
					))}
				</ul>
			)}
		</>
	);
}

function LastCourseProgress({ lastEnrollment }: { lastEnrollment?: Student["enrollments"][0] }) {
	const { t } = useTranslation("pages-profile");
	if (!lastEnrollment) {
		return (
			<div>
				<span className="text-sm text-c-text-muted">{t("No_Enrolled_Course")}</span>
				<Link
					href="/subjects"
					className="text-sm ml-1 text-c-text-muted underline hover:text-c-primary"
				>
					{t("Get_Started")}
				</Link>
			</div>
		);
	}
	return (
		<div>
			{lastEnrollment && lastEnrollment.course && (
				<Link
					key={lastEnrollment.course.slug}
					href={`/courses/${lastEnrollment.course.slug}`}
				>
					<ImageCard
						slug={lastEnrollment.course.slug}
						title={lastEnrollment.course.title}
						subtitle={lastEnrollment.course.subtitle}
						imgUrl={lastEnrollment.course.imgUrl}
						badge={
							lastEnrollment.status === "COMPLETED" ? (
								<ImageCardBadge
									className="bg-c-primary text-white"
									text={t("Completed")}
								/>
							) : (
								<></>
							)
						}
						footer={
							<ProgressBar
								progressPercentage={lastEnrollment.progress}
								text={`${lastEnrollment.progress}%`}
							/>
						}
					/>
				</Link>
			)}
		</div>
	);
}
