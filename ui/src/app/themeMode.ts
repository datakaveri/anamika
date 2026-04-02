import { Dispatch, SetStateAction } from "react";

export type ThemeMode = "light" | "dark";

const THEME_MODE_STORAGE_KEY = "ui-theme-mode";

export const getInitialThemeMode = (): ThemeMode => {
	const stored = localStorage.getItem(THEME_MODE_STORAGE_KEY);
	return stored === "dark" ? "dark" : "light";
};

const persistThemeMode = (mode: ThemeMode) => {
	localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
};

export const bindThemeModeEvents = (
	setMode: Dispatch<SetStateAction<ThemeMode>>,
) => {
	const handleToggleTheme = () => {
		setMode((prev) => {
			const next: ThemeMode = prev === "light" ? "dark" : "light";
			persistThemeMode(next);
			return next;
		});
	};

	const handleSetThemeMode = (event: Event) => {
		const customEvent = event as CustomEvent<ThemeMode>;
		const nextMode = customEvent.detail;
		if (nextMode !== "light" && nextMode !== "dark") return;
		persistThemeMode(nextMode);
		setMode(nextMode);
	};

	window.addEventListener("toggle-theme-mode", handleToggleTheme);
	window.addEventListener("set-theme-mode", handleSetThemeMode as EventListener);

	return () => {
		window.removeEventListener("toggle-theme-mode", handleToggleTheme);
		window.removeEventListener(
			"set-theme-mode",
			handleSetThemeMode as EventListener,
		);
	};
};

