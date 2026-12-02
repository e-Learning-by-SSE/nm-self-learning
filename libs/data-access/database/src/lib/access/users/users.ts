import jwt from "jsonwebtoken";
import { database } from "../../prisma";
import { Prisma } from "../../../generated/prisma/client";
import { Session } from "next-auth";

export async function generateTokenForUser(where: Prisma.UserWhereUniqueInput) {
	const sharedPrivateKey = process.env["NEXTAUTH_SECRET"] ?? "default";

	const user = await database.user.findUnique({
		where,
		select: {
			id: true,
			name: true,
			displayName: true,
			role: true,
			author: true,
			featureFlags: true,
			memberships: { select: { groupId: true } },
			defaultGroupId: true
		}
	});

	if (!user) {
		throw new Error("User not found");
	}

	const sessionUser: Session["user"] = {
		id: user.id,
		name: user.name,
		displayName: user.displayName,
		role: user.role,
		isAuthor: user.author !== null,
		featureFlags: {
			learningDiary: user.featureFlags?.learningDiary ?? false,
			learningStatistics: user.featureFlags?.learningStatistics ?? false,
			experimental: user.featureFlags?.experimental ?? false
		},
		memberships: user.memberships.map(m => m.groupId),
		defaultGroupId: user.defaultGroupId ?? undefined
	};

	const token = jwt.sign(sessionUser, sharedPrivateKey, {
		expiresIn: "1d"
	});
	return token;
}
