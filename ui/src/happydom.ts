import { GlobalRegistrator } from "@happy-dom/global-registrator";

const oldConsole = console;
GlobalRegistrator.register();
window.console = oldConsole;

import * as matchers from "@testing-library/jest-dom/matchers";
import { expect } from "bun:test";

// Extend the expect object with custom matchers
expect.extend({
	...matchers,
	toBeInTheDocument: (received: any) => {
		const pass = received && received.ownerDocument && received.ownerDocument.body.contains(received);
		return {
			pass,
			message: () => pass 
				? `Expected element not to be in the document`
				: `Expected element to be in the document`
		};
	}
});
