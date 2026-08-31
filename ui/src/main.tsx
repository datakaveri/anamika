import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App.tsx";
import { store } from "./store/store";
import { Provider } from "react-redux";
import { installAuthInterceptor } from "./utils/authInterceptor";

// Before the first render, so no thunk can fire an unauthenticated request.
installAuthInterceptor();

ReactDOM.createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<Provider store={store}>
			<App />
		</Provider>
	</React.StrictMode>
);
