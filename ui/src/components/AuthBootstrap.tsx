import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { AppDispatch } from "@/store/store";
import { setToken, setUnauthenticated } from "@/store/auth/authSlice";
import { parseHashFragment } from "@/utils/authHashParser";
import { getStoredToken, setStoredToken } from "@/utils/authStorage";
import { ReactNode } from "react";

interface AuthBootstrapProps {
	children: ReactNode;
}

export default function AuthBootstrap({ children }: AuthBootstrapProps) {
	const dispatch = useDispatch<AppDispatch>();
	const [ready, setReady] = useState(false);

	useEffect(() => {
		const hash = parseHashFragment();

		if (hash) {
			dispatch(setToken(hash.access_token));
			setStoredToken(hash.access_token);
			window.history.replaceState(null, "", window.location.pathname + window.location.search);
			setReady(true);
			return;
		}

		const stored = getStoredToken();
		if (stored) {
			dispatch(setToken(stored));
			setReady(true);
			return;
		}

		dispatch(setUnauthenticated());
		setReady(true);
	}, [dispatch]);

	if (!ready) {
		return null;
	}

	return <>{children}</>;
}
