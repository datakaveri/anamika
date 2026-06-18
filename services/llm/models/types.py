from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


@dataclass
class ColumnStats:
    name: str
    dtype: str
    min_value: Optional[float] = None
    max_value: Optional[float] = None


@dataclass
class DatasetProfile:
    row_count: int
    sampled_row_count: int
    columns: Dict[str, ColumnStats] = field(default_factory=dict)
    sample_rows: List[Dict[str, str]] = field(default_factory=list)


@dataclass
class TechniqueAssignment:
    technique: str
    reason: str
    algorithm: Optional[str] = None
    constraint: Optional[str] = None
    variant: Optional[str] = None
    pattern: Optional[str] = None
    keep_last: Optional[int] = None
    masking_char: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        d: Dict[str, Any] = {"technique": self.technique, "reason": self.reason}
        if self.algorithm:
            d["algorithm"] = self.algorithm
        if self.constraint:
            d["constraint"] = self.constraint
        if self.variant:
            d["variant"] = self.variant
        if self.pattern:
            d["pattern"] = self.pattern
        if self.keep_last is not None:
            d["keep_last"] = self.keep_last
        if self.masking_char:
            d["masking_char"] = self.masking_char
        return d


@dataclass
class KeyIdentifierScanResponse:
    individual_candidates: List[Dict[str, Any]]
    composite_candidates: List[Dict[str, Any]]
    notes: List[str]
    sensitive_parameters: List[Dict[str, Any]] = field(default_factory=list)
    context_insights: List[Dict[str, Any]] = field(default_factory=list)
    phase: str = "key_identifier_scan"

    def to_dict(self) -> Dict[str, Any]:
        d: Dict[str, Any] = {
            "phase": self.phase,
            "individual_candidates": self.individual_candidates,
            "composite_candidates": self.composite_candidates,
            "notes": self.notes,
        }
        if self.sensitive_parameters:
            d["sensitive_parameters"] = self.sensitive_parameters
        if self.context_insights:
            d["context_insights"] = self.context_insights
        return d


@dataclass
class SuggestConfigResponse:
    suppress: List[str]
    encrypt: List[Dict[str, Any]]
    hashing_with_salt: List[str]
    masking: List[Dict[str, Any]]
    tokenization: List[Dict[str, Any]]
    charcloak: List[str]
    quasi_identifiers: Dict[str, Any]
    notes: List[str]
    sensitive: List[str] = field(default_factory=list)
    review_needed: List[str] = field(default_factory=list)
    # Phase 2 enrichment — additive, backward-compatible
    phase: str = "technique_suggestion"
    key_identifier_techniques: Dict[str, List[Dict[str, Any]]] = field(default_factory=dict)
    derivative_columns: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    conflict_warnings: List[str] = field(default_factory=list)
    ola_pending: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        result: Dict[str, Any] = {
            "phase": self.phase,
            "suppress": self.suppress,
            "encrypt": self.encrypt,
            "hashing_with_salt": self.hashing_with_salt,
            "masking": self.masking,
            "tokenization": self.tokenization,
            "charcloak": self.charcloak,
            "quasi_identifiers": self.quasi_identifiers,
            "notes": self.notes,
        }
        if self.sensitive:
            result["sensitive"] = self.sensitive
        if self.review_needed:
            result["review_needed"] = self.review_needed
        if self.key_identifier_techniques:
            result["key_identifier_techniques"] = self.key_identifier_techniques
        if self.derivative_columns:
            result["derivative_columns"] = self.derivative_columns
        if self.conflict_warnings:
            result["conflict_warnings"] = self.conflict_warnings
        if self.ola_pending:
            result["ola_pending"] = self.ola_pending
        return result
