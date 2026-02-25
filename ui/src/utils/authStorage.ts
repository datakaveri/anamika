const KEY_ACCESS_TOKEN = "auth_access_token";

export function getStoredToken(): string | null {
	return sessionStorage.getItem(KEY_ACCESS_TOKEN);
}

export function setStoredToken(token: string): void {
	sessionStorage.setItem(KEY_ACCESS_TOKEN, token);
}

export function clearStoredToken(): void {
	sessionStorage.removeItem(KEY_ACCESS_TOKEN);
}
