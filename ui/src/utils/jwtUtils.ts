export interface JwtClaims {
	exp?: number;
	iat?: number;
	iss?: string;
	[key: string]: any;
}

export const decodeBase64Url = (base64Url: string): string => {
	return atob(base64Url.replace(/-/g, '+').replace(/_/g, '/'));
};

export const decodeJwt = (token: string): JwtClaims => {
	try {
		const parts = token.split('.');
		if (parts.length !== 3) {
			throw new Error('Invalid JWT format');
		}
		return JSON.parse(decodeBase64Url(parts[1])) as JwtClaims;
	} catch (error) {
		throw new Error(`Failed to decode JWT: ${error instanceof Error ? error.message : 'Unknown error'}`);
	}
};

export const extractJwtClaims = (token: string): {
	expiration?: number;
	issuer?: string;
	claims: JwtClaims;
} => {
	const claims = decodeJwt(token);
	return {
		expiration: claims.exp ? claims.exp * 1000 : undefined,
		issuer: claims.iss,
		claims,
	};
};

export const isJwtExpired = (token: string): boolean => {
	try {
		const claims = decodeJwt(token);
		if (!claims.exp) return false;
		return Date.now() >= claims.exp * 1000;
	} catch {
		return true;
	}
};
