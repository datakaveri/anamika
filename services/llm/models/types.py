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
class SuggestConfigResponse:
    suppress: List[str]
    encrypt: List[Dict[str, Any]]
    hashing_with_salt: List[str]
    masking: List[Dict[str, Any]]
    tokenization: List[Dict[str, Any]]
    charcloak: List[str]
    quasi_identifiers: Dict[str, Any]
    notes: List[str]
    review_needed: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        result: Dict[str, Any] = {
            "suppress": self.suppress,
            "encrypt": self.encrypt,
            "hashing_with_salt": self.hashing_with_salt,
            "masking": self.masking,
            "tokenization": self.tokenization,
            "charcloak": self.charcloak,
            "quasi_identifiers": self.quasi_identifiers,
            "notes": self.notes,
        }
        if self.review_needed:
            result["review_needed"] = self.review_needed
        return result
