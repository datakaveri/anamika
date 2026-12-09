import { describe, it, expect, mock, afterEach } from "bun:test";
import { render, cleanup, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

const posts: any[] = [];
let nextResponse: any = { data: {} };
let nextError: any = null;
mock.module("axios", () => ({
	default: {
		post: async (url: string, body: any) => {
			posts.push({ url, body });
			if (nextError) throw nextError;
			return nextResponse;
		},
	},
}));

/** Shaped like an AxiosError: the status lives under .response.status. */
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), {
	response: { status },
});

const authReducer = (await import("@/store/auth/authSlice")).default;
const { setToken, selectAccessToken } = await import("@/store/auth/authSlice");
const { useTokenRenewal } = await import("@/components/useTokenRenewal");

/** Build a JWT whose exp is `secondsFromNow` away. Signature is irrelevant here. */
const jwt = (secondsFromNow: number, tag: string) => {
	const b64 = (o: any) => btoa(JSON.stringify(o)).replace(/=/g, "");
	return `h.${b64({ exp: Math.floor(Date.now() / 1000) + secondsFromNow, tag })}.s`;
};

const Harness = () => { useTokenRenewal(); return null; };

const mount = (initial: string) => {
	const store = configureStore({ reducer: { auth: authReducer } });
	store.dispatch(setToken(initial));
	render(<Provider store={store}><Harness /></Provider>);
	return store;
};

describe("token renewal", () => {
	afterEach(() => { cleanup(); posts.length = 0; localStorage.clear(); nextError = null; });

	it("renews when expiry is inside the lead window, and re-arms with the new token", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		nextResponse = { data: { access_token: jwt(3600, "renewed"), refresh_token: "refresh-2" } };
		const store = mount(jwt(10, "original"));           // 10s left, lead is 60s -> fire now

		await waitFor(() => expect(posts.length).toBe(1));
		expect(posts[0].url).toBe("https://auth.p3dx.iudx.org.in/p3dx/sso/refresh");
		expect(posts[0].body).toEqual({ refresh_token: "refresh-1" });

		await waitFor(() => {
			expect(selectAccessToken(store.getState() as any)).toBe(nextResponse.data.access_token);
		});
		expect(localStorage.getItem("auth_refresh_token")).toBe("refresh-2");   // rotation stored
		expect(localStorage.getItem("auth_access_token")).toBe(nextResponse.data.access_token);
	});

	it("does nothing when there is no refresh token", async () => {
		mount(jwt(10, "pasted-by-hand"));
		await new Promise((r) => setTimeout(r, 50));
		expect(posts.length).toBe(0);
	});

	it("does not fire early for a long-lived token", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		mount(jwt(3600, "fresh"));
		await new Promise((r) => setTimeout(r, 50));
		expect(posts.length).toBe(0);
	});

	it("ends the session on 401 REFRESH_FAILED (terminal)", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		localStorage.setItem("auth_access_token", "stale");
		nextError = httpError(401);
		const store = mount(jwt(10, "original"));

		await waitFor(() => expect((store.getState() as any).auth.status).toBe("unauthenticated"));
		expect(localStorage.getItem("auth_refresh_token")).toBe(null);
		expect(localStorage.getItem("auth_access_token")).toBe(null);
		expect(posts.length).toBe(1);                        // no retry on terminal
	});

	it("ends the session on 400 MISSING_REFRESH_TOKEN (terminal)", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		nextError = httpError(400);
		const store = mount(jwt(10, "original"));
		await waitFor(() => expect((store.getState() as any).auth.status).toBe("unauthenticated"));
		expect(posts.length).toBe(1);
	});

	it("ends the session on a 2xx carrying no token (terminal)", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		nextResponse = { data: { status: "SUCCESS" } };      // no access_token
		const store = mount(jwt(10, "original"));
		await waitFor(() => expect((store.getState() as any).auth.status).toBe("unauthenticated"));
		expect(posts.length).toBe(1);
	});

	it("KEEPS the session on a 5xx and schedules a retry (transient)", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		localStorage.setItem("auth_access_token", "still-here");
		nextError = httpError(503);
		const store = mount(jwt(10, "original"));

		await waitFor(() => expect(posts.length).toBe(1));
		await new Promise((r) => setTimeout(r, 100));        // well inside the 5s backoff
		// A blip in the auth service must not log the user out.
		expect((store.getState() as any).auth.status).toBe("authenticated");
		expect(localStorage.getItem("auth_refresh_token")).toBe("refresh-1");
		expect(localStorage.getItem("auth_access_token")).toBe("still-here");
	});

	it("KEEPS the session on a network error with no response (transient)", async () => {
		localStorage.setItem("auth_refresh_token", "refresh-1");
		nextError = new Error("Network Error");              // no .response at all
		const store = mount(jwt(10, "original"));

		await waitFor(() => expect(posts.length).toBe(1));
		await new Promise((r) => setTimeout(r, 100));
		expect((store.getState() as any).auth.status).toBe("authenticated");
	});
});
