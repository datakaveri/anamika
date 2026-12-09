/**
 * FHIR that is not a Bundle, wrapped into one (2026-11-24).
 *
 * Why: the FHIR flow (levels panel → SKALD `fhir_bundle` mode) only runs on a
 * file whose top level is `"resourceType": "Bundle"` (detectFhirBundleFile).
 * Real FHIR also arrives as
 *   - a single resource           { "resourceType": "Patient", ... }
 *   - a JSON array of resources   [ { "resourceType": "Patient" }, ... ]  (not standard, but common)
 *   - NDJSON (FHIR bulk $export)  one resource per line, often named .ndjson
 * and those fell silently into the generic nested-JSON flow, without the FHIR
 * levels. Kailash asked for them to be recognised and wrapped.
 *
 * What: at file pick, such a file is replaced by a `collection` Bundle holding
 * the same resources, unchanged and in order. SKALD ignores Bundle.type and
 * resolves references through each resource's own `id`, so the wrap adds no
 * `fullUrl` (inventing one would add identifiers that were not in the data).
 *
 * Not FHIR stays not FHIR: every resource must carry a `resourceType` that is a
 * real FHIR resource type name (R4 + R5 lists below), every NDJSON line must be
 * one, and a single non-matching line or element rejects the whole file. An
 * ordinary nested JSON (no `resourceType`, or some other value) is untouched.
 * A Bundle inside an array or NDJSON is not merged either: that is rare, and
 * flattening bundles would change what each document means.
 */

/** FHIR R4 (4.0.1) and R5 (5.0.0) resource type names. */
export const FHIR_RESOURCE_TYPES: ReadonlySet<string> = new Set([
	"Account", "ActivityDefinition", "ActorDefinition", "AdministrableProductDefinition", "AdverseEvent",
	"AllergyIntolerance", "Appointment", "AppointmentResponse", "ArtifactAssessment", "AuditEvent", "Basic",
	"Binary", "BiologicallyDerivedProduct", "BiologicallyDerivedProductDispense", "BodyStructure", "Bundle",
	"CapabilityStatement", "CarePlan", "CareTeam", "CatalogEntry", "ChargeItem", "ChargeItemDefinition",
	"Citation", "Claim", "ClaimResponse", "ClinicalImpression", "ClinicalUseDefinition", "CodeSystem",
	"Communication", "CommunicationRequest", "CompartmentDefinition", "Composition", "ConceptMap", "Condition",
	"ConditionDefinition", "Consent", "Contract", "Coverage", "CoverageEligibilityRequest",
	"CoverageEligibilityResponse", "DetectedIssue", "Device", "DeviceAssociation", "DeviceDefinition",
	"DeviceDispense", "DeviceMetric", "DeviceRequest", "DeviceUsage", "DeviceUseStatement", "DiagnosticReport",
	"DocumentManifest", "DocumentReference", "EffectEvidenceSynthesis", "Encounter", "EncounterHistory",
	"Endpoint", "EnrollmentRequest", "EnrollmentResponse", "EpisodeOfCare", "EventDefinition", "Evidence",
	"EvidenceReport", "EvidenceVariable", "ExampleScenario", "ExplanationOfBenefit", "FamilyMemberHistory",
	"Flag", "FormularyItem", "GenomicStudy", "Goal", "GraphDefinition", "Group", "GuidanceResponse",
	"HealthcareService", "ImagingSelection", "ImagingStudy", "Immunization", "ImmunizationEvaluation",
	"ImmunizationRecommendation", "ImplementationGuide", "Ingredient", "InsurancePlan", "InventoryItem",
	"InventoryReport", "Invoice", "Library", "Linkage", "List", "Location", "ManufacturedItemDefinition",
	"Measure", "MeasureReport", "Media", "Medication", "MedicationAdministration", "MedicationDispense",
	"MedicationKnowledge", "MedicationRequest", "MedicationStatement", "MedicinalProduct",
	"MedicinalProductAuthorization", "MedicinalProductContraindication", "MedicinalProductDefinition",
	"MedicinalProductIndication", "MedicinalProductIngredient", "MedicinalProductInteraction",
	"MedicinalProductManufactured", "MedicinalProductPackaged", "MedicinalProductPharmaceutical",
	"MedicinalProductUndesirableEffect", "MessageDefinition", "MessageHeader", "MolecularSequence",
	"NamingSystem", "NutritionIntake", "NutritionOrder", "NutritionProduct", "Observation",
	"ObservationDefinition", "OperationDefinition", "OperationOutcome", "Organization",
	"OrganizationAffiliation", "PackagedProductDefinition", "Parameters", "Patient", "PaymentNotice",
	"PaymentReconciliation", "Permission", "Person", "PlanDefinition", "Practitioner", "PractitionerRole",
	"Procedure", "Provenance", "Questionnaire", "QuestionnaireResponse", "RegulatedAuthorization",
	"RelatedPerson", "RequestGroup", "RequestOrchestration", "Requirements", "ResearchDefinition",
	"ResearchElementDefinition", "ResearchStudy", "ResearchSubject", "RiskAssessment", "RiskEvidenceSynthesis",
	"Schedule", "SearchParameter", "ServiceRequest", "Slot", "Specimen", "SpecimenDefinition",
	"StructureDefinition", "StructureMap", "Subscription", "SubscriptionStatus", "SubscriptionTopic",
	"Substance", "SubstanceDefinition", "SubstanceNucleicAcid", "SubstancePolymer", "SubstanceProtein",
	"SubstanceReferenceInformation", "SubstanceSourceMaterial", "SubstanceSpecification", "SupplyDelivery",
	"SupplyRequest", "Task", "TerminologyCapabilities", "TestPlan", "TestReport", "TestScript", "Transport",
	"ValueSet", "VerificationResult", "VisionPrescription",
]);

/** Files larger than this are not parsed in the browser (same cap as detectFhirBundleFile). */
export const FHIR_WRAP_LIMIT = 64 * 1024 * 1024;

export type FhirShape = "resource" | "array" | "ndjson";

/** What a wrap did, for the note on the FHIR panel. */
export interface FhirWrap {
	shape: FhirShape;
	originalName: string;
	/** Resources per type, in the wrapped Bundle. */
	counts: Record<string, number>;
	total: number;
}

type Resource = Record<string, unknown> & { resourceType: string };

/** A FHIR resource other than a Bundle. */
function isPlainResource(v: unknown): v is Resource {
	if (!v || typeof v !== "object" || Array.isArray(v)) return false;
	const rt = (v as { resourceType?: unknown }).resourceType;
	return typeof rt === "string" && rt !== "Bundle" && FHIR_RESOURCE_TYPES.has(rt);
}

/**
 * The resources a non-Bundle FHIR text holds, and its shape; null for a Bundle,
 * for anything that is not FHIR, and for mixed content.
 */
export function readNonBundleFhir(text: string): { shape: FhirShape; resources: Resource[] } | null {
	const body = text.replace(/^﻿/, "");
	let doc: unknown;
	let parsed = true;
	try {
		doc = JSON.parse(body);
	} catch {
		parsed = false;
	}
	if (parsed) {
		if (isPlainResource(doc)) return { shape: "resource", resources: [doc] };
		if (Array.isArray(doc) && doc.length > 0 && doc.every(isPlainResource)) {
			return { shape: "array", resources: doc as Resource[] };
		}
		return null; // a Bundle, or not FHIR
	}
	// NDJSON: every non-blank line one FHIR resource.
	const resources: Resource[] = [];
	for (const line of body.split(/\r?\n/)) {
		if (!line.trim()) continue;
		let v: unknown;
		try {
			v = JSON.parse(line);
		} catch {
			return null;
		}
		if (!isPlainResource(v)) return null;
		resources.push(v);
	}
	return resources.length > 0 ? { shape: "ndjson", resources } : null;
}

/** The `collection` Bundle holding `resources`, unchanged and in order. */
export function wrapInBundle(resources: Resource[]): Record<string, unknown> {
	return {
		resourceType: "Bundle",
		type: "collection",
		entry: resources.map((resource) => ({ resource })),
	};
}

const wrappedName = (name: string) => {
	const base = name.replace(/\.(ndjson|jsonl|json)$/i, "");
	return `${base}.json`;
};

/**
 * If `file` is FHIR but not a Bundle, the same resources as a Bundle file (and
 * what was done); otherwise null and the file is used as it is. Never throws.
 */
export async function wrapNonBundleFhirFile(file: File): Promise<{ file: File; wrap: FhirWrap } | null> {
	if (file.size === 0 || file.size > FHIR_WRAP_LIMIT) return null;
	let text: string;
	try {
		text = await file.text();
	} catch {
		return null;
	}
	const found = readNonBundleFhir(text);
	if (!found) return null;
	const counts: Record<string, number> = {};
	for (const r of found.resources) counts[r.resourceType] = (counts[r.resourceType] ?? 0) + 1;
	const json = JSON.stringify(wrapInBundle(found.resources), null, 2);
	const wrapped = new File([json], wrappedName(file.name), {
		type: "application/json",
		lastModified: file.lastModified,
	});
	return {
		file: wrapped,
		wrap: { shape: found.shape, originalName: file.name, counts, total: found.resources.length },
	};
}

/** NDJSON is accepted only as FHIR; this is the message when it is not. */
export const NDJSON_NOT_FHIR =
	"This .ndjson file is not FHIR NDJSON (one FHIR resource per line), and NDJSON is only supported for FHIR. " +
	"Convert it to a JSON array, or upload FHIR resources.";

export const isNdjsonName = (name: string) => /\.(ndjson|jsonl)$/i.test(name);
