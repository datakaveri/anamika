/**
 * Developer mode: a per-browser switch, behind a password, that shows pages not
 * yet in the product (Document OCR). See DEV_MODE_PASSWORD_SHA256 for why this
 * hides rather than protects.
 */
import { useEffect, useState } from "react";
import { DEV_MODE_PASSWORD_SHA256 } from "@/environments/environments";

const KEY = "anamika.devMode";
const EVENT = "anamika-dev-mode";

export const devModeAvailable = () => DEV_MODE_PASSWORD_SHA256.length === 64;

export const isDevModeOn = (): boolean => {
	try {
		return devModeAvailable() && localStorage.getItem(KEY) === "1";
	} catch {
		return false;
	}
};

export const setDevMode = (on: boolean) => {
	try {
		if (on) localStorage.setItem(KEY, "1");
		else localStorage.removeItem(KEY);
	} catch {
		/* storage blocked: the switch just does not stick */
	}
	window.dispatchEvent(new CustomEvent(EVENT, { detail: on }));
};

/*
 * OCR access key: sent as X-OCR-Key to the middleware's /ocr route on the
 * deployed site. Entered in Settings and kept in this browser only, so it is
 * never part of the site's bundle.
 */
const OCR_KEY = "anamika.ocrKey";

export const getOcrKey = (): string => {
	try {
		return localStorage.getItem(OCR_KEY) ?? "";
	} catch {
		return "";
	}
};

export const setOcrKey = (key: string) => {
	try {
		if (key.trim()) localStorage.setItem(OCR_KEY, key.trim());
		else localStorage.removeItem(OCR_KEY);
	} catch {
		/* storage blocked */
	}
	window.dispatchEvent(new CustomEvent(EVENT, { detail: true }));
};

export const sha256Hex = async (text: string): Promise<string> => {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
};

export const checkDevPassword = async (password: string): Promise<boolean> =>
	devModeAvailable() && (await sha256Hex(password)) === DEV_MODE_PASSWORD_SHA256;

/** Current developer-mode state, updated when Settings flips the switch. */
export const useDevMode = (): boolean => {
	const [on, setOn] = useState(isDevModeOn);
	useEffect(() => {
		const sync = () => setOn(isDevModeOn());
		window.addEventListener(EVENT, sync);
		window.addEventListener("storage", sync); // another tab
		return () => {
			window.removeEventListener(EVENT, sync);
			window.removeEventListener("storage", sync);
		};
	}, []);
	return on;
};
