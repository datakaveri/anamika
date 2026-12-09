/**
 * Which SKALD fhir_bundle paths each row of the FHIR anonymisation sheet covers.
 *
 * Why this file exists: the sheet (fhirLevels.generated.ts) describes elements
 * in prose ("Patient.identifier (Aadhaar)", "Medication*.medication[x]").
 * SKALD needs dot globs. Turning one into the other takes judgement, so it is
 * written down here, by hand, one entry per sheet row id. fhirConfig.test.ts
 * fails if a sheet row has no entry, or an entry no longer matches a row.
 *
 * How SKALD matches paths (SKALD/src/pipeline/fhir_bundle.rs + nested_json.rs):
 * - A path starts at the resource type and restarts at every nested resource
 *   (entry[].resource, contained[]). Matching ignores case.
 * - Every array is its own "[]" segment. "Patient.identifier.value" therefore
 *   never matches; write "Patient.identifier[].value" or use "**".
 * - "**" matches zero or more segments. "*" is a wildcard inside one segment
 *   ("Patient.deceased*" covers deceasedBoolean and deceasedDateTime).
 * - When several rules match, the narrowest wins: fewer "**", then fewer "*",
 *   then more literal characters. So "Condition.code.text" beats the
 *   structural keep "**.code.text".
 * - Anything no rule covers is suppressed (default_action "suppress").
 *
 * SKALD 4.1 (2026-11-22) added what the sheet's conditional rows need:
 * - Predicates on an array item: Patient.identifier[system~"*naco*"].** (~ is
 *   a case-insensitive glob, = is exact, "a"|"b" are alternatives, a comma
 *   joins clauses that must all hold, a Coding compares as "system|code"). A
 *   rule with a predicate beats every rule without one. So the ART number,
 *   Aadhaar, ABHA, PM-JAY and UHID rows each get their own identifiers, and
 *   identifiers no predicate matches fall to "Other ID documents".
 * - drop_resources: whole resources by type or predicate, with every reference
 *   to them (target kind "resource" below).
 * - Scoped code rules: a code list can apply to Condition, ServiceRequest or
 *   DiagnosticReport (keep or suppress only), not just Observation.
 * - code_rules masking, and a suppress rule on a reference now removes it.
 *
 * Still not possible, so a row says it in `note` or `fixed`:
 * - A predicate on the resource segment of a PATH rule (Location[...].name).
 *   4.1 accepts it but never matches it, so bed and ward still share
 *   Location.name. Rows that share one target get the safest technique any of
 *   them asks for, and the panel says which row forced it.
 * - Resource ids are always pseudonymised.
 * - Identifier and extension predicates match on the system or URL text. NHA
 *   bundles may use systems these globs don't anticipate: such an identifier
 *   falls under "Other ID documents", such an extension is suppressed.
 *
 * Target kinds decide what each technique does to a target:
 * - leaf (a plain string): the technique applies to the glob as written.
 * - date: "mask" coarsens the date by position (keep year-month, or year).
 * - coded: "mask" keeps it (a code has nothing to partly hide; the row's
 *   mask is meant for its dates).
 * - identifier / telecom: "hash" and "mask" act on `.value` only and keep
 *   `.system` and `.use`, so a hashed Aadhaar still says it is an Aadhaar.
 *   "suppress" and "keep" act on the whole element.
 * - resource: a drop_resources selector. "suppress" drops the resource and
 *   every reference to it; any other technique adds nothing, so the resource's
 *   own path rules decide.
 * - references: a `.reference` path. "suppress" removes it ("**.reference"
 *   also removes every fullUrl); any other technique leaves SKALD's
 *   pseudonymised reference as it is.
 * - structure: a required element with nothing identifying in it (link.type).
 *   "suppress" removes it, anything else keeps it as it is (hashing "seealso"
 *   would only produce invalid FHIR).
 *
 * `codes`: extra Observation code_rules on top of the sheet's NHA field names.
 * The NHA bundles carry most fields as Observations whose code.text is the
 * old field name ("patient mobile"), and the Observation value is released
 * by the test-results row unless a code rule says otherwise. These wildcard
 * globs catch spellings the sheet does not list. A suppress code rule drops
 * the whole Observation.
 */

export type FhirTargetKind =
	| "leaf"
	| "date"
	| "coded"
	| "identifier"
	| "telecom"
	| "resource"
	| "references"
	| "structure";
export interface FhirTarget {
	glob: string;
	kind: FhirTargetKind;
}
export interface FhirPathEntry {
	targets: readonly FhirTarget[];
	/** Extra code_rules entries: normalised code-text globs or `system|code`. */
	codes?: readonly string[];
	/** Code rules for resources other than Observation (keep or suppress only). */
	scopedCodes?: { resources: readonly string[]; codes: readonly string[] };
	/** Shown under the row: what SKALD does differently from the sheet. */
	note?: string;
	/** The technique cannot be changed. Why, and what happens instead. */
	fixed?: string;
}

const leaf = (glob: string): FhirTarget => ({ glob, kind: "leaf" });
const date = (glob: string): FhirTarget => ({ glob, kind: "date" });
const coded = (glob: string): FhirTarget => ({ glob, kind: "coded" });
const ident = (glob: string): FhirTarget => ({ glob, kind: "identifier" });
const tel = (glob: string): FhirTarget => ({ glob, kind: "telecom" });
const res = (selector: string): FhirTarget => ({ glob: selector, kind: "resource" });
const leaves = (...globs: string[]) => globs.map(leaf);

const BY_SYSTEM =
	"Matched by the identifier's system. An identifier whose system doesn't name it falls under Other ID documents.";
const BY_URL = "Matched by the extension's URL. Other Patient extensions are suppressed.";

// Identifier selectors (SKALD 4.1 predicates). `~` ignores case.
const AADHAAR_ID = 'Patient.identifier[system~"*uidai*"|"*aadhaar*"|"*aadhar*"]';
const ABHA_ID = 'Patient.identifier[system~"*abdm*"|"*healthid*"|"*ndhm*"|"*abha*"]';
const PMJAY_ID = 'Patient.identifier[system~"*pmjay*"|"*pm-jay*"|"*pm_jay*"]';
const MR_ID = 'Patient.identifier[type.coding.code="MR"]';
const ART_ID = 'Patient.identifier[system~"*naco*"|"*art-number*"|"*art_number*"]';
const MLC_ID = 'Encounter.identifier[system~"*mlc*"|"*medico*legal*"|"*police*"]';
const ACT = "http://terminology.hl7.org/CodeSystem/v3-ActCode";
const GENETIC_TEST_WORDS = ["*genetic*", "*genotype*", "*karyotype*", "*mutation*", "*sickle*", "*thalassa*", "*exome*", "*genome*"];

// Definition and reference-data resources, as the 2026-11-25 sheet lists them (tab 9).
const DEF_TERMINOLOGY = ["CodeSystem", "ValueSet", "ConceptMap", "NamingSystem", "StructureDefinition", "StructureMap", "CapabilityStatement", "TerminologyCapabilities", "CompartmentDefinition", "ImplementationGuide", "OperationDefinition", "SearchParameter", "GraphDefinition", "MessageDefinition", "ExampleScenario", "TestScript", "TestReport"];
const DEF_KNOWLEDGE = ["ActivityDefinition", "PlanDefinition", "EventDefinition", "Measure", "Questionnaire", "ResearchDefinition", "ResearchElementDefinition", "Evidence", "EvidenceVariable", "EffectEvidenceSynthesis", "RiskEvidenceSynthesis", "ObservationDefinition", "SpecimenDefinition", "DeviceDefinition", "CatalogEntry"];
const DEF_MEDICINE = ["MedicationKnowledge", "MedicinalProduct", "MedicinalProductAuthorization", "MedicinalProductContraindication", "MedicinalProductIndication", "MedicinalProductIngredient", "MedicinalProductInteraction", "MedicinalProductManufactured", "MedicinalProductPackaged", "MedicinalProductPharmaceutical", "MedicinalProductUndesirableEffect", "SubstanceSpecification", "SubstanceNucleicAcid", "SubstancePolymer", "SubstanceProtein", "SubstanceReferenceInformation", "SubstanceSourceMaterial"];
const DEFINITION_RESOURCES = [...DEF_TERMINOLOGY, ...DEF_KNOWLEDGE, ...DEF_MEDICINE];

export const FHIR_PATH_MAP: Readonly<Record<string, FhirPathEntry>> = {
	// ── 1 Patient demographics ───────────────────────────────────────────────
	"1.patient-name": {
		targets: leaves("Patient.name.**"),
		codes: ["*patient_name*", "*handwritten_name*", "*card_holder_name*"],
	},
	"1.aadhaar-number": {
		targets: [ident(AADHAAR_ID)],
		codes: ["*aadhaar*", "*aadhar*", "*uidai*"],
		note: BY_SYSTEM,
	},
	"1.abha-number-abha-address": {
		targets: [ident(ABHA_ID)],
		codes: ["*abha*"],
		note: BY_SYSTEM,
	},
	"1.pm-jay-scheme-beneficiary-id": {
		targets: [ident(PMJAY_ID), ident("Coverage.beneficiary.identifier")],
		codes: ["*pmjay*", "*pm_jay*", "*beneficiary_id*"],
		note: BY_SYSTEM,
	},
	"1.hospital-uhid-mrn": {
		targets: [ident(MR_ID)],
		codes: ["*uhid*", "*mrn*", "*mr_no*", "*mrd*", "*cr_no*"],
		note: "Matched by identifier type MR (v2-0203).",
	},
	"1.other-id-documents-ration-card-voter-id-pan-licence": {
		targets: [ident("Patient.identifier")],
		codes: ["*ration_card*", "*voter*", "*pan_no*", "*pan_card*", "*licence*", "*license*", "*card_no*", "*card_number*"],
		note: "Every Patient identifier the Aadhaar, ABHA, PM-JAY, UHID and ART number rows don't match.",
	},
	"1.phone-mobile-email": {
		targets: [tel("Patient.telecom")],
		codes: ["*phone*", "*mobile*", "*email*", "*whatsapp*", "*fax*", "*contact_number*"],
	},
	"1.street-address-house-landmark": {
		targets: leaves("Patient.address[].line[]", "Patient.address[].text"),
		codes: ["*address*", "*landmark*", "*mohalla*", "*house_no*", "*street*"],
	},
	"1.village-town-city-panchayat-block": {
		targets: leaves("Patient.address[].city"),
		// No "*city*" or "*town*": they match "velocity" (echo results) and "downtime".
		codes: ["*village*", "*panchayat*", "*tehsil*", "*taluk*"],
	},
	"1.district": { targets: leaves("Patient.address[].district"), codes: ["*district*"] },
	"1.state": { targets: leaves("Patient.address[].state") },
	"1.pin-code": { targets: leaves("Patient.address[].postalCode"), codes: ["*pincode*", "*pin_code*"] },
	"1.gender": { targets: leaves("Patient.gender") },
	"1.date-of-birth": {
		targets: [date("Patient.birthDate")],
		codes: ["*_dob", "dob_*", "*_dob_*", "*date_of_birth*", "*year_of_birth*", "*birth_date*", "*birthdate*"],
		note: "Observation code rules can't mask, so where this row says mask, a date-of-birth Observation is dropped.",
	},
	"1.age": {
		targets: [],
		note: "No Patient element: age arrives as an Observation, so only the code rules follow this row.",
	},
	"1.marital-status": { targets: leaves("Patient.maritalStatus.**"), codes: ["*marital*"] },
	"1.religion-caste-community": {
		targets: leaves('Patient.extension[url~"*religion*"|"*caste*"|"*community*"].**'),
		codes: ["*religion*", "*caste*", "community"],
		note: BY_URL,
	},
	"1.income-bpl-apl-category": {
		targets: leaves('Patient.extension[url~"*income*"|"*bpl*"|"*apl*"].**'),
		codes: ["*income*", "*bpl*", "*apl_*"],
		note: BY_URL,
	},
	"1.occupation": {
		targets: leaves('Patient.extension[url~"*occupation*"].**'),
		codes: ["*occupation*", "http://loinc.org|11341-5"],
	},
	"1.preferred-language": { targets: leaves("Patient.communication.**") },
	"1.deceased-flag-and-date": { targets: [date("Patient.deceased*")] },
	"1.multiple-birth-twin-birth-order": { targets: leaves("Patient.multipleBirth*") },
	"1.photo-thumbprint-signature": {
		targets: leaves("Patient.photo.**"),
		codes: ["*thumb*", "*patient_photo*", "*beneficiary_signature*"],
	},
	"1.adoption": {
		targets: leaves('Patient.extension[url="http://hl7.org/fhir/StructureDefinition/patient-adoptionInfo"].**'),
	},
	"1.organ-donor": {
		targets: leaves('Patient.extension[url="http://hl7.org/fhir/StructureDefinition/patient-cadavericDonor"].**'),
	},
	"1.vip-flag": {
		targets: leaves('Patient.extension[url="http://hl7.org/fhir/StructureDefinition/patient-importance"].**'),
	},
	"1.linked-patient-records-mother-baby-duplicates": {
		targets: [
			{ glob: "Patient.link[].other.reference", kind: "references" },
			{ glob: "Patient.link[].type", kind: "structure" },
		],
		note: "Hash keeps the link (SKALD pseudonymises link.other). Suppress removes the link, reference included.",
	},
	"1.art-number-naco-reveals-hiv": {
		targets: [ident(ART_ID)],
		// Exact names: "*art_no*" would match "heart_normal".
		codes: ["art_no", "art_number", "*_art_no", "*_art_number", "*naco*"],
		note: BY_SYSTEM,
	},

	// ── 2 Patient clinical ───────────────────────────────────────────────────
	"2.diagnosis-codes": { targets: leaves("Condition.code.coding.**") },
	"2.diagnosis-as-written": { targets: leaves("Condition.code.text") },
	"2.condition-notes": { targets: leaves("Condition.note[].text") },
	"2.condition-dates": {
		targets: [date("Condition.onset*.**"), date("Condition.abatement*.**"), date("Condition.recordedDate")],
	},
	"2.procedures-performed": { targets: leaves("Procedure.code.**", "Procedure.bodySite.**", "Procedure.outcome.**") },
	"2.procedure-dates": { targets: [date("Procedure.performed*.**")] },
	"2.operative-and-procedure-notes": {
		// The report reference only; its display text follows the Reference display row.
		targets: [leaf("Procedure.note[].text"), { glob: "Procedure.report[].reference", kind: "references" }],
	},
	"2.test-and-vital-names": { targets: leaves("Observation.code.**") },
	"2.test-and-vital-results": {
		targets: leaves(
			"Observation.value*.**",
			"Observation.component.**",
			"Observation.referenceRange.**",
			"Observation.interpretation.**",
		),
		note: "In NHA bundles most source fields are Observations, so this row releases their values. The code rules of the other rows are what drop names, numbers and addresses carried this way.",
	},
	"2.test-and-vital-dates": { targets: [date("Observation.effective*.**"), date("Observation.issued")] },
	"2.test-and-vital-remarks": { targets: leaves("Observation.note[].text") },
	"2.report-conclusion": { targets: leaves("DiagnosticReport.conclusion") },
	"2.report-conclusion-codes": { targets: leaves("DiagnosticReport.conclusionCode.**") },
	"2.report-as-image-or-pdf": { targets: leaves("DiagnosticReport.presentedForm.**") },
	"2.medications": {
		targets: leaves(
			"MedicationStatement.medication*.**",
			"MedicationRequest.medication*.**",
			"MedicationAdministration.medication*.**",
			"MedicationDispense.medication*.**",
			"Medication.code.**",
			"Medication.form.**",
			"Medication.ingredient.**",
			"MedicationStatement.dosage.**",
			"MedicationRequest.dosageInstruction.**",
			"MedicationAdministration.dosage.**",
			"MedicationDispense.dosageInstruction.**",
		),
		codes: ["medication_*", "drug_name", "medicine_name"],
	},
	"2.medication-dates": {
		targets: [
			date("MedicationStatement.effective*.**"),
			date("MedicationStatement.dateAsserted"),
			date("MedicationRequest.authoredOn"),
			date("MedicationAdministration.effective*.**"),
			date("MedicationDispense.whenPrepared"),
			date("MedicationDispense.whenHandedOver"),
		],
	},
	"2.medication-advice": {
		targets: leaves(
			"MedicationRequest.note[].text",
			"MedicationRequest.dosageInstruction[].patientInstruction",
			"MedicationStatement.note[].text",
			"MedicationAdministration.note[].text",
		),
	},
	"2.specimen-type": { targets: leaves("Specimen.type.**", "Specimen.collection.method.**") },
	"2.specimen-sample-lab-and-requisition-numbers": {
		targets: [
			ident("Specimen.identifier"),
			ident("Specimen.accessionIdentifier"),
			ident("Specimen.container[].identifier"),
			ident("ServiceRequest.requisition"),
		],
		codes: ["*sample_id*", "*sample_no*", "*lab_no*", "*lab_id*", "*lab_number*", "*requisition*"],
	},
	"2.specimen-dates": { targets: [date("Specimen.collection.collected*.**"), date("Specimen.receivedTime")] },
	"2.implants-and-devices": {
		targets: leaves("Device.type.**", "Device.deviceName.**", "Device.modelNumber", "Device.manufacturer"),
	},
	"2.device-and-vaccine-serial-lot-udi": {
		targets: leaves(
			"Device.serialNumber",
			"Device.lotNumber",
			"Device.udiCarrier.**",
			"Device.distinctIdentifier",
			"Immunization.lotNumber",
		),
		codes: ["*serial*", "*barcode*", "*lot_no*", "*qr_code*"],
	},
	"2.allergies": {
		targets: leaves(
			"AllergyIntolerance.code.**",
			"AllergyIntolerance.clinicalStatus.**",
			"AllergyIntolerance.verificationStatus.**",
			"AllergyIntolerance.type",
			"AllergyIntolerance.category[]",
			"AllergyIntolerance.criticality",
			"AllergyIntolerance.reaction[].substance.**",
			"AllergyIntolerance.reaction[].manifestation.**",
			"AllergyIntolerance.reaction[].severity",
		),
	},
	"2.immunizations": { targets: [leaf("Immunization.vaccineCode.**"), date("Immunization.occurrence*")] },
	"2.care-plan-and-follow-up-advice": {
		targets: leaves("CarePlan.description", "CarePlan.activity[].detail.description", "CarePlan.note[].text"),
	},
	"2.orders-and-referrals": { targets: leaves("ServiceRequest.code.**", "ServiceRequest.reasonCode.**") },
	"2.other-clinical-notes": {
		targets: leaves(
			"AllergyIntolerance.note[].text",
			"AllergyIntolerance.reaction[].description",
			"AllergyIntolerance.reaction[].note[].text",
			"Immunization.note[].text",
			"ServiceRequest.note[].text",
			"ServiceRequest.patientInstruction",
			"Specimen.note[].text",
			"Device.note[].text",
		),
	},
	"2.sensitive-diagnoses-hiv-mental-health-substance-use-reproduc": {
		targets: [],
		// A STARTER list, written by the UI team, not the data owner: replace it
		// with the agreed code list. Suppress drops the matching Condition,
		// DiagnosticReport or ServiceRequest with every reference to it.
		scopedCodes: {
			resources: ["Condition", "DiagnosticReport", "ServiceRequest"],
			codes: [
				"*hiv*", "*aids*", "*hepatitis_b*", "*hepatitis_c*", "*syphilis*", "*gonorrh*", "*sexually_transmitted*",
				"*schizophren*", "*bipolar*", "*psychos*", "*depress*", "*suicid*", "*self_harm*",
				"*substance*", "*alcohol_depend*", "*alcohol_use*", "*opioid*", "*cannabis*", "*drug_depend*", "*drug_abuse*",
				"*abortion*", "*termination_of_pregnancy*", "*mtp*", "*infertil*", "*ivf*",
			],
		},
		note: "Matches diagnosis text and coding display against a starter list. Replace it with the data owner's code list.",
	},
	"2.converter-source-fact-identifiers": {
		targets: [],
		fixed: "No rule keeps these identifiers (Condition, Observation, Procedure ... .identifier), so SKALD's default suppresses them at every level.",
	},
	"2.imaging-study-descriptions": {
		targets: leaves("ImagingStudy.description", "ImagingStudy.series[].description", "ImagingStudy.series[].instance[].title"),
	},
	"2.clinical-impression-text": {
		targets: leaves("ClinicalImpression.description", "ClinicalImpression.summary", "ClinicalImpression.finding[].basis"),
	},
	"2.adverse-event-causality": { targets: leaves("AdverseEvent.suspectEntity[].causality[].productRelatedness") },
	"2.detected-issue-detail": { targets: leaves("DetectedIssue.detail") },
	"2.risk-assessment-rationale-and-mitigation": { targets: leaves("RiskAssessment.prediction[].rationale", "RiskAssessment.mitigation") },
	"2.goal-status-reason-and-target-detail": { targets: leaves("Goal.statusReason", "Goal.target[].detail*.**") },
	"2.nutrition-order-instructions": {
		targets: leaves(
			"NutritionOrder.oralDiet.instruction",
			"NutritionOrder.supplement[].instruction",
			"NutritionOrder.enteralFormula.administrationInstruction",
		),
	},
	"2.body-structure-description": { targets: leaves("BodyStructure.description") },
	"2.immunization-evaluation-description": { targets: leaves("ImmunizationEvaluation.description") },
	"2.immunization-recommendation-description": { targets: leaves("ImmunizationRecommendation.recommendation[].description") },
	"2.request-group-text-and-actions": { targets: leaves("RequestGroup.action.**") },
	"2.substance-description": { targets: leaves("Substance.description") },
	"2.molecular-sequence-whole-resource": { targets: [res("MolecularSequence")] },
	"2.results-derived-from-a-sequence": { targets: [res('Observation[derivedFrom.reference~"MolecularSequence/*"]')] },
	"2.genetic-observations-extensions": { targets: leaves('Observation.extension[url~"*observation-genetics*"].**') },
	"2.genetic-observations-loinc-coded": {
		targets: [],
		codes: [
			"http://loinc.org|81247-9",
			"http://loinc.org|48018-6",
			"http://loinc.org|48004-6",
			"http://loinc.org|48005-3",
			"http://loinc.org|81290-9",
			"http://loinc.org|53034-5",
			"http://loinc.org|48002-0",
			"http://loinc.org|81258-6",
			"http://loinc.org|69548-6",
			"http://loinc.org|81252-9",
		],
	},
	"2.genetic-tests-by-name": {
		targets: [],
		codes: ["*genetic*", "*genotype*", "*karyotype*", "*mutation*", "*sickle*", "*thalassa*"],
	},
	"2.genetic-reports": {
		targets: [
			res('DiagnosticReport[category.coding="http://terminology.hl7.org/CodeSystem/v2-0074|GE"]'),
			leaf('DiagnosticReport.extension[url~"*DiagnosticReport-genetics*"].**'),
		],
	},
	"2.hla-typing": { targets: leaves('DiagnosticReport.extension[url~"*hla-genotyping*"].**') },
	"2.genetic-diagnoses": {
		targets: [res(`Condition[meta.security="${ACT}|GDIS"|"${ACT}|SCA"]`)],
		scopedCodes: { resources: ["Condition"], codes: ["*sickle*", "*thalassa*", "*genetic_disorder*"] },
	},
	"2.genetic-test-orders": { targets: [], scopedCodes: { resources: ["ServiceRequest"], codes: GENETIC_TEST_WORDS } },
	"2.dna-rna-specimens": { targets: [res('Specimen[type.coding.code="DNA"|"RNA"]')] },
	"2.pathogen-rna-dna-tests": {
		targets: [],
		codes: ["*viral_load*", "*rt_pcr*", "*naat*", "*hiv_rna*", "*hbv_dna*", "*hcv_rna*", "*covid*", "*sars_cov*", "*cbnaat*", "*truenat*"],
	},

	// ── 3 Practitioners ──────────────────────────────────────────────────────
	"3.doctor-name": {
		targets: leaves("Practitioner.name.**"),
		codes: ["*doctor_name*", "*consultant_name*", "*treating_doctor*", "*surgeon_name*", "*referring_doctor*", "*anaesthetist*"],
		note: "SKALD can't tell doctors, nurses, technicians and other staff apart (that needs PractitionerRole.code), so the four name rows share Practitioner.name. Display text on performer, author and the like follows the Reference display row.",
	},
	"3.nurse-name": { targets: leaves("Practitioner.name.**"), codes: ["*nurse_name*", "*staff_nurse*"] },
	"3.technician-name": {
		targets: leaves("Practitioner.name.**", "Specimen.collection.collector.display"),
		codes: ["*technician*", "*radiographer*"],
	},
	"3.other-staff-names-pharmacist-coordinator-receptionist": {
		targets: leaves("Practitioner.name.**"),
		codes: ["*pharmacist_name*", "*coordinator_name*"],
	},
	"3.note-author-names": { targets: leaves("**.authorString") },
	"3.unnamed-performer-placeholder": { targets: leaves("Observation.performer[].display") },
	"3.medical-council-registration-number": {
		targets: [ident("Practitioner.identifier"), ident("Practitioner.qualification[].identifier")],
		codes: ["*reg_no*", "*registration_no*", "*registration_number*", "*mci_reg*"],
		note: "Shares Practitioner.identifier with the HPR ID row.",
	},
	"3.hpr-id-healthcare-professional-registry": { targets: [ident("Practitioner.identifier")], codes: ["*hpr*"] },
	"3.qualification": { targets: [coded("Practitioner.qualification[].code.**")] },
	"3.role-and-speciality": { targets: [coded("PractitionerRole.code.**"), coded("PractitionerRole.specialty.**")] },
	"3.availability-and-schedule": {
		targets: leaves("PractitionerRole.availableTime.**", "PractitionerRole.notAvailable.**", "PractitionerRole.availabilityExceptions"),
	},
	"3.phone-and-email": {
		targets: [tel("Practitioner.telecom"), tel("PractitionerRole.telecom")],
		codes: ["*doctor_mobile*", "*doctor_phone*", "*doctor_email*"],
	},
	"3.home-address": { targets: leaves("Practitioner.address.**"), codes: ["*doctor_address*"] },
	"3.gender": { targets: leaves("Practitioner.gender") },
	"3.birth-date": { targets: [date("Practitioner.birthDate")] },
	"3.signature-seal-stamp": {
		targets: leaves("Composition.attester.**", "Provenance.signature.**"),
		codes: ["*signature*", "*stamp*", "*seal*"],
	},
	"3.photo": { targets: leaves("Practitioner.photo.**") },
	"3.care-team-name": { targets: leaves("CareTeam.name") },
	"3.verification-certificates": {
		targets: leaves(
			"VerificationResult.attestation.sourceIdentityCertificate",
			"VerificationResult.attestation.proxyIdentityCertificate",
		),
	},

	// ── 4 Organizations ──────────────────────────────────────────────────────
	"4.hospital-name": {
		targets: leaves("Organization.name", "Organization.alias.**"),
		codes: ["*hospital_name*", "*stamp_text*"],
	},
	"4.hospital-ids-nha-hosp-code-hfr-id-rohini": {
		targets: [ident("Organization.identifier")],
		codes: ["*hfr*", "*rohini*", "*registration_id*", "*hosp_code*"],
		note: "Shares Organization.identifier with the Tax IDs row (Financial).",
	},
	"4.hospital-type-and-ownership": { targets: [coded("Organization.type.**")] },
	"4.hospital-street-address": {
		targets: [
			leaf("Organization.address[].line[]"),
			leaf("Organization.address[].text"),
			leaf("Location.address.**"),
			tel("Location.telecom"),
		],
		codes: ["*hospital_address*"],
	},
	"4.hospital-city-district-pin": {
		targets: leaves("Organization.address[].city", "Organization.address[].district", "Organization.address[].postalCode"),
	},
	"4.hospital-state": { targets: leaves("Organization.address[].state") },
	"4.hospital-phone-email-website": {
		targets: [tel("Organization.telecom")],
		codes: ["*hospital_phone*", "*hospital_email*", "*website*"],
	},
	"4.hospital-contact-person": { targets: leaves("Organization.contact.**") },
	"4.laboratory-or-diagnostic-centre-name": {
		targets: leaves("Organization.name"),
		codes: ["*lab_name*", "*laboratory_name*"],
		note: "SKALD can't tell a lab from a hospital (that needs Organization.type), so this row shares Organization.name with Hospital name.",
	},
	"4.ward-and-department": {
		targets: leaves("Location.name", "Location.alias.**", "Location.description", "HealthcareService.name"),
		// Not "*ward*": it matches "forward" and "toward".
		codes: ["ward", "ward_*", "*_ward", "*department*"],
	},
	"4.bed-and-room-number": {
		targets: [
			leaf("Location.name"),
			ident("Location.identifier"),
			{ glob: "Encounter.location[].location.reference", kind: "references" },
		],
		codes: ["*bed_no*", "*bed_number*", "*room_number*", "*room_no*"],
		note: "Shares Location.name with Ward and department, which suppresses at every level: SKALD can't yet tell a bed Location from a ward by its physicalType in a path rule.",
	},
	"4.facility-geo-position": { targets: leaves("Location.position.**") },
	"4.endpoint-name-and-address": { targets: leaves("Endpoint.name", "Endpoint.address") },
	"4.organization-affiliation-identifiers-and-telecom": {
		targets: [ident("OrganizationAffiliation.identifier"), tel("OrganizationAffiliation.telecom")],
	},

	// ── 5 Related persons ────────────────────────────────────────────────────
	"5.relative-name": {
		targets: leaves("RelatedPerson.name.**", "Patient.contact[].name.**"),
		codes: ["*father*", "*mother*", "*husband*", "*wife*", "*spouse*", "*guardian*", "*attendant_name*", "*informant*", "*nominee*", "*_c_o", "*_s_o", "*_w_o", "*_d_o"],
	},
	"5.relationship-to-patient": {
		targets: [coded("RelatedPerson.relationship.**"), coded("Patient.contact[].relationship.**")],
	},
	"5.relative-phone-and-email": {
		targets: [tel("RelatedPerson.telecom"), tel("Patient.contact[].telecom")],
		codes: ["*attendant_mobile*", "*relative_phone*", "*relative_mobile*"],
	},
	"5.relative-address": { targets: leaves("RelatedPerson.address.**", "Patient.contact[].address.**") },
	"5.relative-identifiers-aadhaar-and-others": { targets: [ident("RelatedPerson.identifier")] },
	"5.relative-gender": { targets: leaves("RelatedPerson.gender", "Patient.contact[].gender") },
	"5.relative-birth-date": {
		targets: [date("RelatedPerson.birthDate")],
		note: "Observation code rules can't mask, so where this row says mask, a member_dob Observation is dropped.",
	},
	"5.relative-photo-signature-thumbprint": {
		targets: leaves("RelatedPerson.photo.**"),
		codes: ["*witness*", "*attendant_signature*"],
	},
	"5.household-members-on-the-scheme-card": {
		targets: [],
		codes: ["*family_member*", "*member_name*"],
		note: "Not modelled in base FHIR. Only the Observation code rules follow this row.",
	},

	// ── 6 Family history ─────────────────────────────────────────────────────
	"6.relationship": { targets: [coded("FamilyMemberHistory.relationship.**")] },
	"6.relative-s-conditions-and-outcome": {
		targets: [
			coded("FamilyMemberHistory.condition[].code.**"),
			coded("FamilyMemberHistory.condition[].outcome.**"),
			coded("FamilyMemberHistory.condition[].contributedToDeath"),
		],
	},
	"6.relative-s-name": { targets: leaves("FamilyMemberHistory.name") },
	"6.relative-s-sex": { targets: [coded("FamilyMemberHistory.sex.**")] },
	"6.relative-s-birth-date-or-age": {
		targets: [date("FamilyMemberHistory.born*.**"), date("FamilyMemberHistory.age*.**"), leaf("FamilyMemberHistory.estimatedAge")],
	},
	"6.deceased-and-age-at-onset": {
		targets: [date("FamilyMemberHistory.deceased*.**"), date("FamilyMemberHistory.condition[].onset*.**")],
	},
	"6.notes": { targets: leaves("FamilyMemberHistory.note[].text", "FamilyMemberHistory.condition[].note[].text") },
	"6.date-recorded": { targets: [date("FamilyMemberHistory.date")] },
	"6.family-genetic-pedigree": { targets: leaves('FamilyMemberHistory.extension[url~"*family-member-history-genetics*"].**') },

	// ── 7 Financial ──────────────────────────────────────────────────────────
	"7.claim-case-id": {
		targets: [ident("Claim.identifier"), ident("ClaimResponse.identifier"), ident("ExplanationOfBenefit.identifier")],
		codes: ["*case_id*", "*claim_id*"],
	},
	"7.pre-authorisation-number": {
		targets: leaves("Claim.insurance[].preAuthRef[]", "ClaimResponse.preAuthRef", "ExplanationOfBenefit.preAuthRef[]"),
		codes: ["*preauth*", "*pre_auth*", "approval_id"],
	},
	"7.scheme-and-payer": {
		targets: [coded("Coverage.payor.**"), coded("Claim.insurer.**"), coded("Coverage.class.**")],
		codes: ["scheme_name", "insurer", "tpa_name"],
	},
	"7.policy-or-member-id": {
		targets: [
			ident("Coverage.identifier"),
			leaf("Coverage.subscriberId"),
			leaf("Coverage.dependent"),
			ident("Claim.insurance[].identifier"),
		],
		codes: ["*policy_no*", "*policy_number*", "*member_id*"],
	},
	"7.package-and-procedure-billed": {
		targets: [coded("Claim.item[].productOrService.**"), coded("Claim.procedure[].procedure*.**"), coded("Claim.diagnosis.**")],
		codes: ["*package_name*", "*package_code*", "*procedure_code*"],
	},
	"7.amounts-unit-price-net-total-approved-paid": {
		targets: leaves(
			"Claim.item[].unitPrice.**",
			"Claim.item[].net.**",
			"Claim.total.**",
			"ClaimResponse.payment.amount.**",
			"ClaimResponse.adjudication.**",
			"ClaimResponse.item[].adjudication.**",
			"ClaimResponse.total.**",
			"ExplanationOfBenefit.adjudication.**",
			"ExplanationOfBenefit.item[].adjudication.**",
			"ExplanationOfBenefit.total.**",
			"Invoice.totalNet.**",
			"Invoice.totalGross.**",
			"Invoice.lineItem[].priceComponent.**",
		),
	},
	"7.item-descriptions-and-quantities": {
		targets: leaves("Claim.item[].quantity.**", "Invoice.lineItem[].chargeItem*.**"),
	},
	"7.bill-invoice-and-receipt-numbers": {
		targets: [ident("Invoice.identifier"), ident("ChargeItem.identifier")],
		codes: ["*bill_no*", "*bill_number*", "*invoice_no*", "*invoice_number*", "*receipt*"],
	},
	"7.billing-service-and-payment-dates": {
		targets: [
			date("Claim.created"),
			date("Claim.billablePeriod.**"),
			date("Claim.item[].serviced*.**"),
			date("Claim.procedure[].date"),
			date("ClaimResponse.created"),
			date("ClaimResponse.payment.date"),
			date("ExplanationOfBenefit.created"),
			date("ExplanationOfBenefit.billablePeriod.**"),
			date("Invoice.date"),
		],
		codes: ["*bill_date*", "*payment_date*"],
	},
	"7.bank-account-ifsc-upi-payment-ids": {
		targets: [
			leaf("Invoice.paymentTerms"),
			ident("ClaimResponse.payment.identifier"),
			ident("PaymentReconciliation.paymentIdentifier"),
			leaf("Claim.insurance[].businessArrangement"),
		],
		codes: ["*_bank_name", "bank_name", "*bank_account*", "*bank_details*", "*ifsc*", "*account_no*", "*account_number*", "*upi_id*"],
		note: "When this sits in an extension, it is suppressed anyway (SKALD suppresses extensions no rule keeps).",
	},
	"7.payee": { targets: leaves("Claim.payee.**", "ClaimResponse.payee.**"), codes: ["*payee*"] },
	"7.tax-ids-gstin-pan-of-hospital-or-vendor": {
		targets: [ident("Organization.identifier"), ident("Invoice.issuer.identifier")],
		codes: ["*gstin*", "pan"],
		note: "Shares Organization.identifier with the Hospital IDs row.",
	},
	"7.vendor-and-supplier-names": {
		targets: leaves("Invoice.issuer.display", "ChargeItem.performer.**"),
		codes: ["*billed_to*", "*shipped_to*", "*supplier*", "*vendor*"],
	},
	"7.accident-details-date-place": {
		targets: [date("Claim.accident.date"), coded("Claim.accident.type.**"), leaf("Claim.accident.location*.**")],
		note: "Mask coarsens the accident date and keeps its type. The place has nothing to mask, so it is suppressed.",
	},
	"7.service-location-on-claim-items": { targets: leaves("Claim.item[].location*.**", "Claim.facility.**") },
	"7.supporting-information-codes": {
		targets: [
			coded("Claim.supportingInfo[].category.**"),
			coded("Claim.supportingInfo[].code.**"),
			coded("Claim.supportingInfo[].reason.**"),
		],
	},
	"7.supporting-information-values": { targets: leaves("Claim.supportingInfo[].value*.**") },
	"7.claim-response-and-billing-notes": {
		targets: leaves(
			"ClaimResponse.disposition",
			"ClaimResponse.processNote[].text",
			"ExplanationOfBenefit.disposition",
			"ExplanationOfBenefit.processNote[].text",
			"Invoice.note[].text",
			"ChargeItem.overrideReason",
		),
	},
	"7.account-name-and-guarantor": { targets: leaves("Account.name", "Account.guarantor.**") },
	"7.eligibility-request-business-arrangement": { targets: leaves("CoverageEligibilityRequest.insurance[].businessArrangement") },
	"7.eligibility-response-text": {
		targets: leaves(
			"CoverageEligibilityResponse.disposition",
			"CoverageEligibilityResponse.preAuthRef",
			"CoverageEligibilityResponse.insurance[].item[].name",
			"CoverageEligibilityResponse.insurance[].item[].description",
			"CoverageEligibilityResponse.insurance[].item[].benefit[].allowed*.**",
			"CoverageEligibilityResponse.insurance[].item[].benefit[].used*.**",
		),
	},
	"7.payment-reconciliation-notes": {
		targets: leaves("PaymentReconciliation.disposition", "PaymentReconciliation.processNote[].text"),
	},
	"7.enrolment-response-disposition": { targets: leaves("EnrollmentResponse.disposition") },
	"7.insurance-plan-names-and-terms": {
		targets: leaves(
			"InsurancePlan.name",
			"InsurancePlan.alias.**",
			"InsurancePlan.coverage[].benefit[].requirement",
			"InsurancePlan.plan[].generalCost[].comment",
		),
	},
	"7.charge-item-definitions": {
		targets: leaves(
			"ChargeItemDefinition.title",
			"ChargeItemDefinition.publisher",
			"ChargeItemDefinition.applicability.**",
			"ChargeItemDefinition.propertyGroup[].applicability.**",
		),
	},
	"7.contract-names-and-terms": {
		targets: leaves("Contract.name", "Contract.title", "Contract.subtitle", "Contract.alias.**", "Contract.term.**"),
	},

	// ── 8 Encounter ──────────────────────────────────────────────────────────
	"8.admission-and-discharge-dates": {
		targets: [date("Encounter.period.**")],
		codes: ["*admission_date*", "*discharge_date*", "*date_of_admission*", "*date_of_discharge*"],
		note: "Observation code rules can't mask, so admission and discharge date Observations are dropped.",
	},
	"8.length-of-stay": { targets: leaves("Encounter.length.**") },
	"8.admission-ip-op-and-visit-numbers": {
		targets: [
			ident("Encounter.identifier"),
			ident("Encounter.hospitalization.preAdmissionIdentifier"),
			ident("EpisodeOfCare.identifier"),
		],
		codes: ["*ip_no*", "*ipd_no*", "*op_no*", "*opd_no*", "*ip_number*", "*ipd_number*", "*opd_number*", "*admission_no*", "*admission_number*", "*visit_id*", "*bht*"],
		note: "Every Encounter identifier the medico-legal case row doesn't match.",
	},
	"8.encounter-class-and-type": {
		targets: [coded("Encounter.class.**"), coded("Encounter.type.**"), coded("Encounter.priority.**")],
	},
	"8.reason-for-admission": { targets: [coded("Encounter.reasonCode.**")] },
	"8.discharge-disposition": { targets: [coded("Encounter.hospitalization.dischargeDisposition.**")] },
	"8.admit-source-and-destination": {
		targets: [
			coded("Encounter.hospitalization.admitSource.**"),
			coded("Encounter.hospitalization.origin.**"),
			coded("Encounter.hospitalization.destination.**"),
		],
	},
	"8.readmission": { targets: [coded("Encounter.hospitalization.reAdmission.**")] },
	"8.diet-and-special-arrangements": {
		targets: leaves(
			"Encounter.hospitalization.dietPreference.**",
			"Encounter.hospitalization.specialArrangement.**",
			"Encounter.hospitalization.specialCourtesy.**",
		),
		codes: ["diet"],
	},
	"8.encounter-diagnoses": { targets: [coded("Encounter.diagnosis.**")] },
	"8.other-encounter-dates": {
		targets: [
			date("Encounter.statusHistory[].period.**"),
			date("Encounter.classHistory[].period.**"),
			date("Encounter.location[].period.**"),
			date("Encounter.participant[].period.**"),
		],
	},
	"8.nha-field-visit-no": {
		targets: [],
		codes: ["*visit_no*"],
		note: "An NHA field with no FHIR element: only the Observation code rules follow this row.",
	},
	"8.appointment-description-and-comments": { targets: leaves("Appointment.description", "Appointment.comment", "Appointment.patientInstruction") },
	"8.appointment-response-schedule-and-slot-comments": {
		targets: leaves("AppointmentResponse.comment", "Schedule.comment", "Slot.comment"),
	},
	"8.medico-legal-case-mlc-number-police-station-fir-number": {
		targets: [ident(MLC_ID)],
		codes: ["*mlc*", "*medico_legal*", "*police*", "*fir_no*", "*fir_number*"],
		note: BY_SYSTEM,
	},

	// ── 9 Documents ──────────────────────────────────────────────────────────
	"9.attachment-url-and-file-path": {
		targets: leaves("**.attachment.url", "DiagnosticReport.presentedForm[].url"),
		codes: ["link", "*_url", "*url_*"],
	},
	"9.attached-file-content": {
		targets: leaves("**.attachment.data", "DiagnosticReport.presentedForm[].data", "Media.content.data"),
	},
	"9.document-type-and-category": {
		targets: [coded("DocumentReference.type.**"), coded("DocumentReference.category.**"), coded("Composition.type.**")],
	},
	"9.document-identifiers": {
		targets: [
			ident("DocumentReference.masterIdentifier"),
			ident("DocumentReference.identifier"),
			ident("Composition.identifier"),
			ident("QuestionnaireResponse.identifier"),
		],
	},
	"9.document-description": { targets: leaves("DocumentReference.description") },
	"9.page-title": { targets: leaves("**.attachment.title"), codes: ["page_number"] },
	"9.document-dates": {
		targets: [
			date("DocumentReference.date"),
			date("Composition.date"),
			date("Composition.event[].period.**"),
			date("**.attachment.creation"),
			date("Provenance.recorded"),
			date("Provenance.occurred*.**"),
		],
		codes: ["*document_date*", "*printed_on*"],
	},
	"9.record-timestamps": { targets: [date("Bundle.timestamp"), date("**.meta.lastUpdated")] },
	"9.narrative-summary": { targets: leaves("**.text.div") },
	"9.source-pointer": { targets: leaves("**.meta.source") },
	"9.source-tags": { targets: [coded("**.meta.tag.**")] },
	"9.security-labels": {
		targets: [coded("**.meta.security.**"), coded("DocumentReference.securityLabel.**"), coded("Composition.confidentiality")],
	},
	"9.reference-display-text": { targets: leaves("**.display") },
	"9.discharge-summary-sections": {
		targets: [coded("Composition.section[].title"), coded("Composition.section[].code.**")],
	},
	"9.discharge-summary-section-text": { targets: leaves("Composition.section[].text.**") },
	"9.consent-status-scope-and-date": {
		targets: [
			coded("Consent.status"),
			coded("Consent.scope.**"),
			coded("Consent.category.**"),
			coded("Consent.provision.**"),
			date("Consent.dateTime"),
			date("Consent.verification[].verificationDate"),
		],
		codes: ["*consent_date*"],
	},
	"9.consent-text": { targets: leaves("Consent.source*.**", "Consent.policy.**"), codes: ["*consent_text*"] },
	"9.feedback-answers-coded": {
		targets: leaves(
			"QuestionnaireResponse.item[].text",
			"QuestionnaireResponse.item[].answer[].valueBoolean",
			"QuestionnaireResponse.item[].answer[].valueCoding.**",
			"QuestionnaireResponse.item[].item[].text",
			"QuestionnaireResponse.item[].item[].answer[].valueBoolean",
			"QuestionnaireResponse.item[].item[].answer[].valueCoding.**",
		),
	},
	"9.feedback-answers-free-text": { targets: leaves("QuestionnaireResponse.item.**.valueString") },
	"9.photo-geolocation": {
		targets: [],
		codes: ["http://loinc.org|42130-5", "http://loinc.org|42131-3", "*latitude*", "*longitude*", "*gps*", "*google_map*", "*geo_location*"],
		note: "Media is covered by the Photo scene row.",
	},
	"9.photo-scene-descriptions": {
		targets: [res("Media"), leaf("Media.**")],
		codes: ["*photo_*", "*clothing*", "*bed_sheet*"],
	},
	"9.signatures-and-stamps": {
		targets: leaves("Provenance.signature.**", "Composition.attester.**"),
		codes: ["*signature*", "*stamp*", "*seal*"],
	},
	"9.resource-ids-and-references": {
		targets: [{ glob: "**.reference", kind: "references" }],
		note: "Resource ids are always pseudonymised. Hash keeps the pseudonymised references and fullUrls; suppress removes every reference and fullUrl, so resources no longer point at each other.",
	},
	"9.message-content": {
		targets: leaves("Communication.payload.**", "CommunicationRequest.payload.**"),
	},
	"9.task-description-inputs-and-outputs": { targets: leaves("Task.description", "Task.input[].value*.**", "Task.output[].value*.**") },
	"9.group-name-and-characteristics": { targets: leaves("Group.name", "Group.characteristic[].value*.**") },
	"9.list-title": { targets: leaves("List.title") },
	"9.library-publisher-and-usage": { targets: leaves("Library.publisher", "Library.usage") },
	"9.access-logs": {
		targets: leaves(
			"AuditEvent.agent[].name",
			"AuditEvent.agent[].network.address",
			"AuditEvent.entity[].query",
			"AuditEvent.entity[].detail[].value*",
		),
	},
	"9.genomic-files": {
		targets: [
			res('DocumentReference[content.attachment.contentType~"*vcf*"|"*bam*"|"*fastq*"|"*cram*"]'),
			res('DocumentReference[content.attachment.title~"*.vcf*"|"*.bam"|"*.fastq*"|"*.cram"]'),
			res('Media[content.contentType~"*vcf*"|"*bam*"|"*fastq*"|"*cram*"]'),
		],
		note: "Matched by attachment content type or file name.",
	},
	// ── Rows added in the 2026-11-25 sheet ──────────────────────────────────
	// Kailash (2026-11-25): "some missed fields were added". The sheet now covers
	// every FHIR R4 resource type, and folds the old "New rules" tab into the blocks
	// (those rows were re-keyed above, with their targets unchanged). [x] elements
	// get both the primitive and the complex form (occurrence* and occurrence*.**),
	// as elsewhere in this file.

	// 1 Patient demographics: Person, Linkage
	"1.person-record-name-contact-details-address-photo": {
		targets: leaves("Person.name.**", "Person.telecom.**", "Person.address.**", "Person.photo.**"),
	},
	"1.person-record-identifiers": { targets: [ident("Person.identifier")] },
	"1.person-record-birth-date": { targets: [date("Person.birthDate")] },
	"1.person-record-gender": { targets: [coded("Person.gender")] },
	"1.person-record-links-to-other-records": {
		targets: [
			{ glob: "Person.link[].target.reference", kind: "references" },
			{ glob: "Person.link[].assurance", kind: "structure" },
			{ glob: "Person.managingOrganization.reference", kind: "references" },
		],
	},
	"1.record-linkage": {
		targets: [
			{ glob: "Linkage.item[].resource.reference", kind: "references" },
			{ glob: "Linkage.item[].type", kind: "structure" },
			{ glob: "Linkage.author.reference", kind: "references" },
		],
	},

	// 2 Patient clinical
	"2.clinical-alerts-flags": { targets: [coded("Flag.code.**"), coded("Flag.category.**")] },
	"2.flag-dates": { targets: [date("Flag.period.start"), date("Flag.period.end")] },
	"2.device-orders-and-device-use": {
		targets: [
			coded("DeviceRequest.code*.**"),
			leaf("DeviceRequest.parameter.**"),
			coded("DeviceRequest.reasonCode.**"),
			{ glob: "DeviceUseStatement.device.reference", kind: "references" },
			coded("DeviceUseStatement.bodySite.**"),
			coded("DeviceUseStatement.reasonCode.**"),
		],
	},
	"2.device-order-and-use-notes": { targets: leaves("DeviceRequest.note[].text", "DeviceUseStatement.note[].text") },
	"2.device-order-and-use-dates": {
		targets: [
			date("DeviceRequest.authoredOn"),
			date("DeviceRequest.occurrence*"),
			date("DeviceRequest.occurrence*.**"),
			date("DeviceUseStatement.timing*"),
			date("DeviceUseStatement.timing*.**"),
			date("DeviceUseStatement.recordedOn"),
		],
	},
	"2.device-metrics": {
		targets: [
			coded("DeviceMetric.type.**"),
			coded("DeviceMetric.unit.**"),
			coded("DeviceMetric.category"),
			coded("DeviceMetric.operationalStatus"),
			coded("DeviceMetric.color"),
			leaf("DeviceMetric.calibration.**"),
		],
	},
	"2.device-order-use-and-metric-identifiers": {
		targets: [ident("DeviceRequest.identifier"), ident("DeviceUseStatement.identifier"), ident("DeviceMetric.identifier")],
	},
	"2.blood-organ-and-tissue-products": {
		targets: [
			coded("BiologicallyDerivedProduct.productCategory"),
			coded("BiologicallyDerivedProduct.productCode.**"),
			leaf("BiologicallyDerivedProduct.quantity"),
			coded("BiologicallyDerivedProduct.processing[].procedure.**"),
			leaf("BiologicallyDerivedProduct.manipulation.description"),
			leaf("BiologicallyDerivedProduct.storage.**"),
		],
	},
	"2.product-donor-and-collector": {
		targets: [
			leaf("BiologicallyDerivedProduct.collection.source.**"),
			leaf("BiologicallyDerivedProduct.collection.collector.**"),
			leaf("BiologicallyDerivedProduct.parent.**"),
			{ glob: "BiologicallyDerivedProduct.collection.source.reference", kind: "references" },
			{ glob: "BiologicallyDerivedProduct.collection.collector.reference", kind: "references" },
			{ glob: "BiologicallyDerivedProduct.parent[].reference", kind: "references" },
		],
	},
	"2.blood-organ-and-tissue-product-identifiers": { targets: [ident("BiologicallyDerivedProduct.identifier")] },
	"2.blood-organ-and-tissue-product-dates": {
		targets: [
			date("BiologicallyDerivedProduct.collection.collected*"),
			date("BiologicallyDerivedProduct.collection.collected*.**"),
			date("BiologicallyDerivedProduct.processing[].time*"),
			date("BiologicallyDerivedProduct.processing[].time*.**"),
			date("BiologicallyDerivedProduct.manipulation.time*"),
			date("BiologicallyDerivedProduct.manipulation.time*.**"),
		],
	},
	// The values are listed one by one, not as lensSpecification.**: that glob
	// would beat "**.authorString" (more literal characters) and keep note authors.
	"2.vision-prescription-values": {
		targets: leaves(
			...["product.**", "eye", "sphere", "cylinder", "axis", "prism.**", "add", "power", "backCurve", "diameter", "duration.**", "color", "brand"].map(
				(f) => `VisionPrescription.lensSpecification[].${f}`,
			),
		),
	},
	"2.vision-prescription-notes": { targets: leaves("VisionPrescription.lensSpecification[].note[].text") },
	"2.vision-prescription-dates": { targets: [date("VisionPrescription.created"), date("VisionPrescription.dateWritten")] },
	"2.vision-prescription-identifiers": { targets: [ident("VisionPrescription.identifier")] },
	"2.decision-support-results": {
		targets: [
			leaf("GuidanceResponse.module*"),
			leaf("GuidanceResponse.module*.**"),
			coded("GuidanceResponse.reasonCode.**"),
			{ glob: "GuidanceResponse.result.reference", kind: "references" },
			{ glob: "GuidanceResponse.outputParameters.reference", kind: "references" },
			leaf("GuidanceResponse.dataRequirement.**"),
		],
	},
	"2.decision-support-notes": { targets: leaves("GuidanceResponse.note[].text") },
	"2.decision-support-dates": { targets: [date("GuidanceResponse.occurrenceDateTime")] },
	"2.quality-measure-scores": {
		targets: [
			leaf("MeasureReport.measure"),
			coded("MeasureReport.type"),
			leaf("MeasureReport.group.**"),
			{ glob: "MeasureReport.evaluatedResource[].reference", kind: "references" },
		],
	},
	"2.quality-measure-dates": {
		targets: [date("MeasureReport.date"), date("MeasureReport.period.start"), date("MeasureReport.period.end")],
	},
	"2.research-study-enrolment": {
		targets: [
			{ glob: "ResearchSubject.study.reference", kind: "references" },
			coded("ResearchSubject.status"),
			leaf("ResearchSubject.assignedArm"),
			leaf("ResearchSubject.actualArm"),
			{ glob: "ResearchSubject.consent.reference", kind: "references" },
		],
	},
	"2.research-enrolment-dates": { targets: [date("ResearchSubject.period.start"), date("ResearchSubject.period.end")] },
	"2.research-study-details": {
		targets: [
			leaf("ResearchStudy.title"),
			leaf("ResearchStudy.description"),
			leaf("ResearchStudy.objective.**"),
			leaf("ResearchStudy.arm[].name"),
			leaf("ResearchStudy.arm[].description"),
			coded("ResearchStudy.condition.**"),
			coded("ResearchStudy.focus.**"),
			coded("ResearchStudy.keyword.**"),
			coded("ResearchStudy.phase.**"),
			coded("ResearchStudy.category.**"),
		],
	},
	"2.research-sponsor-investigators-and-sites": {
		targets: leaves("ResearchStudy.sponsor.**", "ResearchStudy.principalInvestigator.**", "ResearchStudy.site.**", "ResearchStudy.contact.**"),
	},
	"2.research-study-and-subject-identifiers": {
		targets: [ident("ResearchStudy.identifier"), ident("ResearchSubject.identifier")],
	},
	"2.supplies-ordered-and-delivered": {
		targets: [
			coded("SupplyRequest.item*.**"),
			leaf("SupplyRequest.quantity.**"),
			coded("SupplyRequest.category.**"),
			coded("SupplyRequest.priority"),
			leaf("SupplyDelivery.suppliedItem.**"),
			coded("SupplyDelivery.type.**"),
		],
	},
	"2.supply-suppliers-places-and-receivers": {
		targets: leaves(
			"SupplyRequest.supplier.**",
			"SupplyRequest.deliverFrom.**",
			"SupplyRequest.deliverTo.**",
			"SupplyDelivery.supplier.**",
			"SupplyDelivery.destination.**",
			"SupplyDelivery.receiver.**",
		),
	},
	"2.supply-dates": {
		targets: [
			date("SupplyRequest.authoredOn"),
			date("SupplyRequest.occurrence*"),
			date("SupplyRequest.occurrence*.**"),
			date("SupplyDelivery.occurrence*"),
			date("SupplyDelivery.occurrence*.**"),
		],
	},
	"2.supply-identifiers": { targets: [ident("SupplyRequest.identifier"), ident("SupplyDelivery.identifier")] },

	// 7 Financial
	"7.payment-notice-and-enrolment-request-identifiers": {
		targets: [ident("PaymentNotice.identifier"), ident("EnrollmentRequest.identifier")],
	},
	"7.payment-notice-amount-and-status": { targets: [leaf("PaymentNotice.amount.**"), coded("PaymentNotice.paymentStatus.**")] },
	"7.payment-notice-and-enrolment-request-dates": {
		targets: [date("PaymentNotice.created"), date("PaymentNotice.paymentDate"), date("EnrollmentRequest.created")],
	},

	// 9 Documents
	"9.document-manifests": {
		targets: [
			coded("DocumentManifest.type.**"),
			coded("DocumentManifest.status"),
			{ glob: "DocumentManifest.content[].reference", kind: "references" },
			leaf("DocumentManifest.related.**"),
		],
	},
	"9.document-manifest-description": { targets: leaves("DocumentManifest.description") },
	"9.document-manifest-identifiers-and-source": {
		targets: [ident("DocumentManifest.masterIdentifier"), ident("DocumentManifest.identifier"), leaf("DocumentManifest.source")],
	},
	"9.document-manifest-date": { targets: [date("DocumentManifest.created")] },
	"9.binary-files": { targets: leaves("Binary.data", "Binary.securityContext.**") },
	"9.binary-file-type": { targets: [coded("Binary.contentType")] },
	"9.basic-custom-resources": {
		targets: leaves("Basic.code.**", "Basic.subject.**", "Basic.created", "Basic.author.**", "Basic.extension.**"),
	},
	"9.message-header-events": {
		targets: [
			coded("MessageHeader.event*"),
			coded("MessageHeader.event*.**"),
			coded("MessageHeader.reason.**"),
			coded("MessageHeader.response.code"),
			{ glob: "MessageHeader.focus[].reference", kind: "references" },
		],
	},
	"9.message-routing-and-senders": {
		targets: leaves(
			"MessageHeader.destination.**",
			"MessageHeader.source.**",
			"MessageHeader.sender.**",
			"MessageHeader.enterer.**",
			"MessageHeader.author.**",
			"MessageHeader.responsible.**",
		),
	},
	"9.operation-parameters": { targets: leaves("Parameters.parameter.**") },
	"9.error-and-warning-codes": { targets: [coded("OperationOutcome.issue[].severity"), coded("OperationOutcome.issue[].code")] },
	"9.error-and-warning-text": {
		targets: leaves(
			"OperationOutcome.issue[].details.text",
			"OperationOutcome.issue[].diagnostics",
			"OperationOutcome.issue[].location.**",
			"OperationOutcome.issue[].expression.**",
		),
	},
	"9.subscriptions": {
		targets: leaves("Subscription.criteria", "Subscription.reason", "Subscription.contact.**", "Subscription.error", "Subscription.channel.**"),
	},
	// Definitions and reference data carry no patient data: kept whole, except who
	// wrote them and their prose, which the two rows after these take per resource.
	// Those must be per resource: "**.publisher" would lose to "StructureDefinition.**"
	// (more literal characters), so a publisher's name would be kept.
	"9.terminology-and-conformance-definitions": { targets: DEF_TERMINOLOGY.map((r) => leaf(`${r}.**`)) },
	"9.clinical-knowledge-definitions": { targets: DEF_KNOWLEDGE.map((r) => leaf(`${r}.**`)) },
	"9.medicine-and-substance-definitions": { targets: DEF_MEDICINE.map((r) => leaf(`${r}.**`)) },
	"9.definition-publishers-contacts-and-authors": {
		targets: [
			...DEFINITION_RESOURCES.flatMap((r) =>
				["publisher", "contact.**", "author.**", "editor.**", "reviewer.**", "endorser.**"].map((f) => leaf(`${r}.${f}`)),
			),
			leaf("TestReport.participant.**"),
		],
	},
	"9.definition-descriptions-purpose-usage-and-copyright": {
		targets: DEFINITION_RESOURCES.flatMap((r) =>
			["description", "purpose", "usage", "copyright", "comment"].map((f) => leaf(`${r}.${f}`)),
		),
	},
};
