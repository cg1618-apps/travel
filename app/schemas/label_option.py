"""The remembered values behind the free-text fields."""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.constants import LabelKind
from app.schemas.base import blank_is_null


class LabelOptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: str
    value: str
    position: int
    #: How many items currently carry this value. The rename screen says this
    #: before it rewrites anything, which is the difference between a rename
    #: and a surprise.
    usage_count: int = 0


class LabelOptionCreate(BaseModel):
    kind: LabelKind
    value: str

    @field_validator("value")
    @classmethod
    def _required(cls, value: str) -> str:
        """Stripped; a blank option is refused."""
        stripped = blank_is_null(value)
        if stripped is None:
            raise ValueError("an option cannot be blank")
        return stripped


class LabelOptionUpdate(BaseModel):
    value: str | None = Field(default=None, min_length=1)
    position: int | None = Field(default=None, ge=0)
