export type PostAccess = { password?: string; passwordEnv?: string };

export function isProtectedPost(data: PostAccess): boolean {
	return Boolean(data.password || data.passwordEnv);
}
