import { configureStore } from "@reduxjs/toolkit";
import rootReducer from "./rootReducer";
import { jwtListenerMiddleware } from "./middleware/jwtListenerMiddleware";

export const store = configureStore({
	reducer: rootReducer,
	middleware: (getDefaultMiddleware) =>
		getDefaultMiddleware().prepend(jwtListenerMiddleware.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
