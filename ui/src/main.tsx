import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App.tsx";
import { store } from "./store/store";
import { Provider } from "react-redux";
import axios from "axios";
import { installAuthInterceptor } from "./utils/authInterceptor";
import { installErrorMessageInterceptor } from "./utils/apiError";

// Before the first render, so no thunk can fire an unauthenticated request.
installAuthInterceptor();
// Same reason: every failed call's message is readable from the first one.
installErrorMessageInterceptor(axios);

ReactDOM.createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<Provider store={store}>
			<App />
		</Provider>
	</React.StrictMode>
);
