import { UserRole } from "@self-learning/database";
import { database } from "@self-learning/database/server";
import { jwtDecode } from "jwt-decode";
import { CallbacksOptions, Session } from "next-auth";

export function getIdpSelflearnAdminRole(
	accessToken: string | undefined,
	idToken?: string
): UserRole | undefined {
	for (const token of [accessToken, idToken]) {
		if (!token) continue;

		try {
			const claims = jwtDecode<OidcClaims>(token);
			const roles = [...(claims.realm_access?.roles ?? []), ...(claims.roles ?? [])];
			if (incomingToLocalRole(roles) === UserRole.ADMIN) return UserRole.ADMIN;
		} catch {
			// Access tokens may be opaque and providers may omit role claims.
		}
	}
	return undefined;
}

export function incomingToLocalRole(tokenRoles: string[]): UserRole {
	if (tokenRoles.includes(ADMIN_ROLE)) {
		return UserRole.ADMIN;
	} else {
		return UserRole.USER;
	}
}

type OidcClaims = {
	realm_access?: {
		roles?: string[];
	};
	roles?: string[];
};

const ADMIN_ROLE = "selflearn_admin";

// should not contain sensitive data. User can access but not change this data.
type TokenType = Session["user"];

export async function createToken(name: string, incomingRole: UserRole): Promise<TokenType> {
	const userFromDb = await database.user.findUniqueOrThrow({
		where: { name },
		select: {
			id: true,
			displayName: true,
			role: true,
			image: true,
			author: { select: { username: true } },
			featureFlags: true,
			acceptedExperimentTerms: true,
			memberships: { select: { groupId: true } },
			defaultGroupId: true
		}
	});
	const updateUser = (role: UserRole) => {
		return database.user.update({
			where: { name },
			data: { role },
			select: {
				role: true
			}
		});
	};

	// Allow promotion to administrator via the optional IdP role claim.
	if (userFromDb.role !== "ADMIN" && incomingRole === "ADMIN") {
		// Local User, remote Admin -> Promote to Admin
		await updateUser("ADMIN");
	}
	// Do not demote normal remote users that where promoted locally to admin to allow local admins.
	// Use local admin role if set otherwise remote role
	const userRole = userFromDb.role === "ADMIN" ? userFromDb.role : incomingRole;

	return {
		id: userFromDb.id,
		name: name,
		displayName: userFromDb.displayName,
		role: userRole,
		isAuthor: !!userFromDb.author,
		avatarUrl: userFromDb.image,
		featureFlags: userFromDb.featureFlags ?? {
			// should not happen when database is up-to-date
			experimental: false,
			learningDiary: false,
			learningStatistics: false
		},
		memberships: userFromDb.memberships.map(m => m.groupId),
		defaultGroupId: userFromDb.defaultGroupId ?? undefined
	};
}

export const authCallbacks: Partial<CallbacksOptions> = {
	jwt: async ({ token, user, account }) => {
		if (!user?.name) return token; // user not logged in

		const { name } = user;

		let incomingRole: UserRole | undefined;
		if (
			!account?.access_token &&
			!account?.id_token &&
			process.env.NEXT_PUBLIC_IS_DEMO_INSTANCE
		) {
			// In demo instance, we don't have an access token => demo accounts
			const { role } = await database.user.findUniqueOrThrow({
				where: { name },
				select: { role: true }
			});
			incomingRole = role;
		} else if (account?.access_token || account?.id_token) {
			incomingRole = getIdpSelflearnAdminRole(account.access_token, account.id_token);
		}

		const ownToken = await createToken(name, incomingRole ?? "USER");

		Object.assign(token, ownToken);
		return token;
	},
	session({ session, token }) {
		// is created after the JWT callback and is run each time the session is accessed.
		// try to avoid adding heavy logic here, as it could run on every request.
		const tokenTyped = token as TokenType;
		session.user = {
			...session.user,
			...tokenTyped
		};
		return session;
	}
};
