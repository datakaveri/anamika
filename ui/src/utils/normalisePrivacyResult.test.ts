import { describe, it, expect } from "bun:test";
import { normalisePhase1Result, normalisePhase2Result } from "./normalisePrivacyResult";
import live from "./__fixtures__/phase2_haryana_grievance.json";
import livePhase1 from "./__fixtures__/phase1_haryana_grievance.json";

/**
 * The fixture is the verbatim Phase 2 body from the live service for the
 * grievance CSV, captured from gunicorn by the AGENT session and committed on
 * their side as `test_datasets/phase2_haryana_grievance.json`. Do not "complete"
 * it — the missing buckets ARE the test.
 */
describe("normalisePhase2Result — the service omits every empty bucket", () => {
	it("the fixture really is missing the buckets the UI treated as required", () => {
		// Guards the premise: if the service starts sending these, this test
		// fails and the whole normalisation can be reconsidered.
		const raw = live as Record<string, unknown>;
		["encrypt", "masking", "tokenization", "charcloak", "quasi_identifiers", "sensitive"].forEach(
			(key) => expect(raw[key]).toBeUndefined()
		);
	});

	it("fills every missing bucket, so no reader has to guard", () => {
		const r = normalisePhase2Result(live as never);
		expect(r.encrypt).toEqual([]);
		expect(r.masking).toEqual([]);
		expect(r.tokenization).toEqual([]);
		expect(r.charcloak).toEqual([]);
		expect(r.sensitive).toEqual([]);
		expect(r.quasi_identifiers).toEqual({ categorical: [], numerical: [] });
		expect(r.derivative_columns).toEqual({});
		expect(r.review_needed).toEqual([]);
	});

	it("reproduces the crash the normalisation exists to prevent", () => {
		// This is verbatim what Phase2View and handleApplyPhase2 do on the raw
		// response, and it is why the review screen rendered nothing at all.
		const raw = live as never as { encrypt: Array<Record<string, unknown>> };
		expect(() => raw.encrypt.flatMap((e) => Object.keys(e))).toThrow();
		expect(() => normalisePhase2Result(live as never).encrypt.flatMap((e) => Object.keys(e))).not.toThrow();
	});

	it("keeps what the service did send, including the free-text bucket", () => {
		const r = normalisePhase2Result(live as never);
		expect(r.free_text_anonymization).toEqual(["Complaint"]);
		expect(r.suppress).toEqual(["Name", "PhoneNumber"]);
		expect(r.hashing_with_salt).toEqual(["RegNo"]);
		expect(r.key_identifier_techniques?.Complaint?.[0]?.technique).toBe(
			"free_text_anonymization"
		);
	});

	it('pins phase to 2 — the service sends the string "technique_suggestion" here', () => {
		expect((live as Record<string, unknown>).phase).toBe("technique_suggestion");
		expect(normalisePhase2Result(live as never).phase).toBe(2);
	});

	it("takes the session id from the caller when the body omits it", () => {
		expect(normalisePhase2Result(live as never, "sess-123").session_id).toBe("sess-123");
	});

	it("survives null, undefined and junk rather than throwing", () => {
		[null, undefined, {}, { suppress: "not an array" }].forEach((input) => {
			const r = normalisePhase2Result(input as never);
			expect(r.suppress).toEqual([]);
			expect(r.quasi_identifiers.categorical).toEqual([]);
		});
	});

	it("does not invent categorical_hierarchies when there are none", () => {
		expect("categorical_hierarchies" in normalisePhase2Result(live as never)).toBe(false);
	});
});

describe("normalisePhase1Result — the service omits empty buckets here too", () => {
	it("the live Phase 1 body for the grievance CSV omits both, and used to crash the screen", () => {
		// Captured from the same service, same CSV, no confirmed_identifiers.
		// Phase1View reads `.length` on both of these before it draws anything, so
		// the user never reached Phase 2 to see the free-text column at all.
		const raw = livePhase1 as Record<string, unknown>;
		expect(raw.sensitive_parameters).toBeUndefined();
		expect(raw.context_insights).toBeUndefined();
		expect(() => (raw.sensitive_parameters as unknown[]).length).toThrow();

		const r = normalisePhase1Result(livePhase1 as never);
		expect(r.sensitive_parameters).toEqual([]);
		expect(r.context_insights).toEqual([]);
	});

	it("carries the free-text recommendation through to the candidate card", () => {
		const complaint = normalisePhase1Result(livePhase1 as never).individual_candidates.find(
			(c) => c.column === "Complaint"
		);
		expect(complaint?.suggested_techniques).toEqual([
			"free_text_anonymization (NER-based in-text redaction)",
		]);
		// The rule engine sends no action/confidence/category — the card has to
		// render from `reason` + `suggested_techniques` alone.
		expect(complaint?.action).toBeUndefined();
		expect(complaint?.source).toBe("rule_engine");
	});

	it("fills sensitive_parameters and context_insights, which the service omits when empty", () => {
		// Phase1View reads `.length` on both; a scan that found neither used to
		// throw before the screen drew.
		const r = normalisePhase1Result({
			individual_candidates: [{ column: "Complaint", reason: "free-text narrative" }],
			composite_candidates: [],
			notes: [],
		} as never);
		expect(r.sensitive_parameters).toEqual([]);
		expect(r.context_insights).toEqual([]);
		expect(() => r.sensitive_parameters.length + r.context_insights.length).not.toThrow();
	});

	it("keeps a rule_engine candidate whole, missing action and all", () => {
		const candidate = {
			column: "Complaint",
			reason: "Rule engine: free-text narrative field — PII may be embedded within prose",
			source: "rule_engine",
			suggested_techniques: ["free_text_anonymization (NER-based in-text redaction)"],
		};
		const r = normalisePhase1Result({
			individual_candidates: [candidate],
			composite_candidates: [],
			notes: [],
		} as never);
		expect(r.individual_candidates[0]).toEqual(candidate as never);
	});

	it("survives null and junk", () => {
		const r = normalisePhase1Result(null);
		expect(r.individual_candidates).toEqual([]);
		expect(r.notes).toEqual([]);
		expect(r.dataset_context).toBeUndefined();
	});
});
