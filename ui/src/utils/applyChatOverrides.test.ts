import { describe, it, expect } from "bun:test";
import { defaultMaskPositions, normaliseUpdate, planChatOverrides } from "./applyChatOverrides";
import type { ChatUpdate } from "@/types/privacyAssistantTypes";

const u = (column: string, new_action: string, params?: ChatUpdate["params"]): ChatUpdate => ({
	column,
	new_action,
	reason: "because",
	...(params ? { params } : {}),
});

describe("planChatOverrides — defect 1: emptied techniques must disappear", () => {
	it("drops the operation when its last column leaves", () => {
		// "Name is the only column being suppressed; move Name to hashing."
		const plan = planChatOverrides(
			{ suppress: ["Name"], hashing_with_salt: [] },
			["suppress"],
			[u("Name", "hashing_with_salt")]
		);
		expect(plan.fieldChanges.suppress).toEqual([]);
		expect(plan.fieldChanges.hashing_with_salt).toEqual(["Name"]);
		expect(plan.nextOperations).toEqual(["hashing_with_salt"]);
	});

	it("keeps the operation when other columns remain", () => {
		const plan = planChatOverrides(
			{ suppress: ["Name", "Phone"] },
			["suppress"],
			[u("Name", "hashing_with_salt")]
		);
		expect(plan.fieldChanges.suppress).toEqual(["Phone"]);
		expect(plan.nextOperations).toEqual(["suppress", "hashing_with_salt"]);
	});

	it("drops SKALD when the last quasi-identifier leaves", () => {
		const plan = planChatOverrides(
			{ quasi_identifiers: ["Age"], generalize: ["Age"] },
			["SKALD"],
			[u("Age", "suppress")]
		);
		expect(plan.fieldChanges.quasi_identifiers).toEqual([]);
		expect(plan.fieldChanges.generalize).toEqual([]);
		expect(plan.nextOperations).toEqual(["suppress"]);
	});

	it("leaves an unrelated empty operation alone", () => {
		// Only techniques this batch touched are pruned — an empty panel the user
		// opened themselves is theirs to keep.
		const plan = planChatOverrides(
			{ suppress: ["Name"], charcloak: [] },
			["suppress", "charcloak"],
			[u("Name", "masking")]
		);
		expect(plan.nextOperations).toContain("charcloak");
	});
});

describe("planChatOverrides — defect 2: a batch must compose", () => {
	it("applies two updates to the same target without either clobbering the other", () => {
		const plan = planChatOverrides(
			{ suppress: ["Name", "Email"], hashing_with_salt: [] },
			["suppress"],
			[u("Name", "hashing_with_salt"), u("Email", "hashing_with_salt")]
		);
		expect(plan.fieldChanges.hashing_with_salt).toEqual(["Name", "Email"]);
		expect(plan.fieldChanges.suppress).toEqual([]);
	});

	it("handles a column moved twice in one batch, last wins", () => {
		const plan = planChatOverrides(
			{ suppress: ["Name"] },
			["suppress"],
			[u("Name", "hashing_with_salt"), u("Name", "tokenization")]
		);
		expect(plan.fieldChanges.hashing_with_salt).toEqual([]);
		expect(plan.fieldChanges.tokenization).toEqual(["Name"]);
		expect(plan.nextOperations).toEqual(["tokenization"]);
	});

	it("swaps two columns between techniques", () => {
		const plan = planChatOverrides(
			{ suppress: ["A"], masking: ["B"], masking_params: { B: { characters_to_mask: [1] } } },
			["suppress", "masking"],
			[u("A", "masking", { characters_to_mask: [1, 2] }), u("B", "suppress")]
		);
		expect(plan.fieldChanges.suppress).toEqual(["B"]);
		expect(plan.fieldChanges.masking).toEqual(["A"]);
	});
});

describe("planChatOverrides — defect 3: spawning a technique that has no panel yet", () => {
	it("adds the operation for a technique not currently in use", () => {
		// "There is no hashing column, but move Name to hashing."
		const plan = planChatOverrides(
			{ suppress: ["Name", "Phone"] },
			["suppress"],
			[u("Name", "hashing_with_salt")]
		);
		expect(plan.nextOperations).toContain("hashing_with_salt");
		expect(plan.fieldChanges.hashing_with_salt).toEqual(["Name"]);
	});

	it("spawns SKALD for a quasi-identifier when nothing was generalised", () => {
		const plan = planChatOverrides({ suppress: ["Age"] }, ["suppress"], [
			u("Age", "quasi_numerical"),
		]);
		expect(plan.nextOperations).toContain("SKALD");
		expect(plan.fieldChanges.quasi_identifiers).toEqual(["Age"]);
		expect(plan.fieldChanges.generalize).toEqual(["Age"]);
	});

	it("works from a completely empty config", () => {
		const plan = planChatOverrides(undefined, undefined, [u("Name", "suppress")]);
		expect(plan.fieldChanges.suppress).toEqual(["Name"]);
		expect(plan.nextOperations).toEqual(["suppress"]);
	});
});

describe("planChatOverrides — defect 4: masking must never be a no-op", () => {
	it("seeds character positions when none are supplied", () => {
		const plan = planChatOverrides({ suppress: ["DateOfBirth"] }, ["suppress"], [
			u("DateOfBirth", "masking"),
		], { DateOfBirth: "19780412" });
		const params = plan.fieldChanges.masking_params as Record<string, any>;
		expect(params.DateOfBirth.characters_to_mask.length).toBeGreaterThan(0);
		expect(plan.seededMasking).toEqual(["DateOfBirth"]);
	});

	it("uses the positions the service supplies, and reports nothing seeded", () => {
		// "Mask only the day of DateOfBirth" -> service resolves to positions 7,8.
		const plan = planChatOverrides({}, [], [
			u("DateOfBirth", "masking", { characters_to_mask: [7, 8], masking_char: "#" }),
		], { DateOfBirth: "19780412" });
		const params = plan.fieldChanges.masking_params as Record<string, any>;
		expect(params.DateOfBirth).toEqual({ masking_char: "#", characters_to_mask: [7, 8] });
		expect(plan.seededMasking).toEqual([]);
	});

	it("does not overwrite positions the user already chose", () => {
		const plan = planChatOverrides(
			{ masking: ["DOB"], masking_params: { DOB: { masking_char: "*", characters_to_mask: [1, 2] } } },
			["masking"],
			[u("DOB", "masking")],
			{ DOB: "19780412" }
		);
		// Nothing to write: the existing positions stand, so masking_params is not
		// in the plan at all.
		expect(plan.fieldChanges.masking_params).toBeUndefined();
		expect(plan.seededMasking).toEqual([]);
	});

	it("carries format_preserving through for encrypt", () => {
		const plan = planChatOverrides({}, [], [
			u("InsuranceID", "encrypt", { format_preserving: true }),
		]);
		const params = plan.fieldChanges.encrypt_params as Record<string, any>;
		expect(params.InsuranceID).toEqual({ format_preserving: true });
	});
});

describe("defaultMaskPositions", () => {
	it("keeps the year of a compact date", () => {
		// 19780412 -> 1978****
		expect(defaultMaskPositions("19780412")).toEqual([5, 6, 7, 8]);
	});

	it("keeps the year of a delimited date", () => {
		// 1978-04-12 -> 1978-**-**
		expect(defaultMaskPositions("1978-04-12")).toEqual([6, 7, 9, 10]);
		expect(defaultMaskPositions("1978/04/12")).toEqual([6, 7, 9, 10]);
	});

	it("keeps two characters either side of anything else", () => {
		expect(defaultMaskPositions("9876543210")).toEqual([3, 4, 5, 6, 7, 8]);
	});

	it("masks a short value entirely rather than nothing", () => {
		expect(defaultMaskPositions("AB")).toEqual([1, 2]);
		expect(defaultMaskPositions("")).toEqual([1]);
	});

	it("never returns an empty list — an empty list is the no-op bug", () => {
		[undefined, null, "", "x", 12345, "1978-04-12", "a very long string here"].forEach((v) => {
			expect(defaultMaskPositions(v).length).toBeGreaterThan(0);
		});
	});
});

describe("real payloads captured from the live service (2026-09-03)", () => {
	// Verbatim `updates` from POST http://4.240.9.35:4000/privacy/chat against a real
	// scan session, so a change to either side's vocabulary breaks a test rather
	// than the feature. Do not "tidy" these into our own field names — the point is
	// that they are not in our names.

	it('"Move Name to hashing" — the exact reported bug', () => {
		const live = [
			{
				column: "Name",
				new_action: "hash",
				reason: "Name is a direct identifier requiring pseudonymisation instead of suppression.",
			},
		];
		const plan = planChatOverrides({ suppress: ["Name"] }, ["suppress"], live);
		expect(plan.fieldChanges.hashing_with_salt).toEqual(["Name"]);
		expect(plan.fieldChanges.suppress).toEqual([]);
		expect(plan.nextOperations).toEqual(["hashing_with_salt"]);
		expect(plan.unknownActions).toEqual([]);
	});

	it('"Mask only the day of DateOfBirth" — params arrive and are used verbatim', () => {
		const live = [
			{
				column: "DateOfBirth",
				new_action: "mask",
				params: { characters_to_mask: [9, 10], masking_char: "*" },
				reason: "Only the day was asked for.",
			},
		];
		// Sample from the dataset the session was created on: 1956-04-10.
		const plan = planChatOverrides({ suppress: ["DateOfBirth"] }, ["suppress"], live, {
			DateOfBirth: "1956-04-10",
		});
		expect(plan.fieldChanges.masking).toEqual(["DateOfBirth"]);
		expect((plan.fieldChanges.masking_params as any).DateOfBirth).toEqual({
			masking_char: "*",
			characters_to_mask: [9, 10],
		});
		// Nothing invented — the service supplied the positions.
		expect(plan.seededMasking).toEqual([]);
		expect(plan.nextOperations).toEqual(["masking"]);
	});

	it('"free_text_anonymization" on a grievance narrative — the bucket added in ee3a149', () => {
		// The service started emitting this action without a contract update, so
		// it is here to pin the name: it is already one of ours, needs no alias,
		// and must not be folded into `masking` — masking wants character
		// positions, and there are none to give for a prose field.
		const live = [
			{
				column: "Complaint",
				new_action: "free_text_anonymization",
				reason: "Free-text field with embedded PII; redact PII in place.",
			},
		];
		const plan = planChatOverrides({ suppress: ["Complaint"] }, ["suppress"], live, {
			Complaint: "Rang Ramesh on 98450 12345 about the ration card, no reply.",
		});
		expect(plan.fieldChanges.free_text_anonymization).toEqual(["Complaint"]);
		expect(plan.fieldChanges.suppress).toEqual([]);
		expect(plan.nextOperations).toEqual(["free_text_anonymization"]);
		// The two failure modes this replaces: dropped as an unknown action, or
		// coerced into masking and given invented positions.
		expect(plan.unknownActions).toEqual([]);
		expect(plan.seededMasking).toEqual([]);
		expect(plan.fieldChanges.masking).toBeUndefined();
		expect(plan.fieldChanges.masking_params).toBeUndefined();
	});
});

describe("normaliseUpdate — the privacy service speaks a different vocabulary", () => {
	it('translates "hash" — the reported "move Name to hashing does nothing" bug', () => {
		const plan = planChatOverrides({ suppress: ["Name"] }, ["suppress"], [u("Name", "hash")]);
		expect(plan.fieldChanges.hashing_with_salt).toEqual(["Name"]);
		expect(plan.fieldChanges.suppress).toEqual([]);
		expect(plan.nextOperations).toEqual(["hashing_with_salt"]);
		expect(plan.unknownActions).toEqual([]);
	});

	it('translates "mask", "tokenize" and "generalize"', () => {
		expect(normaliseUpdate(u("A", "mask")).new_action).toBe("masking");
		expect(normaliseUpdate(u("A", "tokenize")).new_action).toBe("tokenization");
		expect(normaliseUpdate(u("A", "tokenise")).new_action).toBe("tokenization");
		expect(normaliseUpdate(u("A", "generalize")).new_action).toBe("quasi_categorical");
	});

	it("folds the two encryption actions into encrypt + format_preserving", () => {
		const fpe = planChatOverrides({}, [], [u("Email", "encrypt_fpe")]);
		expect(fpe.fieldChanges.encrypt).toEqual(["Email"]);
		expect((fpe.fieldChanges.encrypt_params as any).Email).toEqual({ format_preserving: true });

		const std = planChatOverrides({}, [], [u("Email", "encrypt_standard")]);
		expect((std.fieldChanges.encrypt_params as any).Email).toEqual({ format_preserving: false });
	});

	it("lets an explicit param from the service win over the alias", () => {
		const out = normaliseUpdate(u("A", "encrypt_fpe", { format_preserving: false }));
		expect(out.params?.format_preserving).toBe(false);
	});

	it('treats "ignore" and "not_anonymized" as leave-it-alone', () => {
		const plan = planChatOverrides({ suppress: ["OrderStatus"] }, ["suppress"], [
			u("OrderStatus", "ignore"),
		]);
		expect(plan.fieldChanges.suppress).toEqual([]);
		expect(plan.nextOperations).toEqual([]);
		expect(plan.unknownActions).toEqual([]);
	});

	it("is case- and whitespace-tolerant", () => {
		expect(normaliseUpdate(u("A", "  Hash  ")).new_action).toBe("hashing_with_salt");
	});

	it("accepts our own field names unchanged, so either vocabulary works", () => {
		["suppress", "hashing_with_salt", "encrypt", "masking", "tokenization", "charcloak",
		 "free_text_anonymization", "quasi_numerical"].forEach((name) => {
			expect(normaliseUpdate(u("A", name)).new_action).toBe(name);
		});
	});
});

describe("planChatOverrides — clearing and unknown actions", () => {
	it("sensitive removes a column from every technique without adding it back", () => {
		// Sensitive attributes are what k-anonymity protects, not something to
		// transform — so this must not land the column in a technique field.
		const plan = planChatOverrides({ suppress: ["Diagnosis"] }, ["suppress"], [
			u("Diagnosis", "sensitive"),
		]);
		expect(plan.fieldChanges.suppress).toEqual([]);
		expect(plan.nextOperations).toEqual([]);
	});

	it("reports an action it has no field for instead of silently dropping it", () => {
		const plan = planChatOverrides({ suppress: ["X"] }, ["suppress"], [
			u("X", "differential_privacy_noise"),
		]);
		expect(plan.unknownActions).toEqual([
			{ column: "X", action: "differential_privacy_noise" },
		]);
		// And leaves the config untouched rather than half-applying.
		expect(plan.fieldChanges).toEqual({});
		expect(plan.nextOperations).toBeNull();
	});

	it("ignores a malformed update", () => {
		const plan = planChatOverrides({ suppress: ["X"] }, ["suppress"], [
			{ column: "", new_action: "suppress", reason: "" },
			{ column: "Y", new_action: "", reason: "" },
		]);
		expect(plan.fieldChanges).toEqual({});
	});

	it("is a no-op for an empty batch", () => {
		const plan = planChatOverrides({ suppress: ["X"] }, ["suppress"], []);
		expect(plan.fieldChanges).toEqual({});
		expect(plan.nextOperations).toBeNull();
	});

	it("reports no operations change when the batch changes nothing structural", () => {
		const plan = planChatOverrides({ suppress: ["A", "B"] }, ["suppress"], [
			u("A", "suppress"),
		]);
		expect(plan.nextOperations).toBeNull();
	});
});
