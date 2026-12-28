"""Request models for the Git workspace API."""

from typing import List, Optional

from pydantic import BaseModel, Field, field_validator


class GitTokenRequest(BaseModel):
    token: str = Field(..., max_length=1024)
    username: str = Field("x-access-token", max_length=100)

    @field_validator("token")
    @classmethod
    def _validate_token(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 8 or len(value) > 512:
            raise ValueError("Token must be between 8 and 512 characters")
        if any(ch.isspace() for ch in value):
            raise ValueError("Token must not contain whitespace")
        return value


class GitCloneRequest(BaseModel):
    url: str = Field(..., min_length=10, max_length=500)
    name: Optional[str] = Field(None, max_length=100)
    token: Optional[str] = Field(None, max_length=1024)

    @field_validator("token")
    @classmethod
    def _validate_optional_token(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        value = value.strip()
        if not value:
            return None
        if len(value) < 8 or len(value) > 512:
            raise ValueError("Token must be between 8 and 512 characters")
        if any(ch.isspace() for ch in value):
            raise ValueError("Token must not contain whitespace")
        return value


class GitImportRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=1000)
    name: Optional[str] = Field(None, max_length=100)


class GitRenameRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)


class GitPathsRequest(BaseModel):
    paths: List[str] = Field(default_factory=list, max_length=500)
    all: bool = False


class GitCommitRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=5000)
    stage_all: bool = False


class GitBranchCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    checkout: bool = True


class GitBranchCheckoutRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)


class GitPullRequest(BaseModel):
    strategy: str = Field("ff-only", pattern="^(ff-only|merge)$")


class GitPushRequest(BaseModel):
    set_upstream: bool = True
    force: bool = False


class GitRemoteRequest(BaseModel):
    url: str = Field(..., min_length=10, max_length=500)
