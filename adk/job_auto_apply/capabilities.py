"""Provider/browser capability boundaries for later ADK integration phases."""

from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, Optional


@dataclass(frozen=True)
class CapabilitySpec:
    name: str
    kind: str
    owner: str
    source: str
    risk: str
    read_only: bool
    requires_approval: bool


CAPABILITIES = (
    CapabilitySpec("dice.job_search", "provider", "legacy_python", "automation/dice", "read", True, False),
    CapabilitySpec("company.career_search", "provider", "legacy_python", "automation/company", "read", True, False),
    CapabilitySpec("gmail.inbox_read", "provider", "legacy_python", "automation/gmail", "read", True, False),
    CapabilitySpec("gmail.send", "provider", "legacy_python", "automation/gmail", "send", False, True),
    CapabilitySpec("browser.observe", "browser", "node_backend", "backend/src/services/playwrightCli.js", "read", True, False),
    CapabilitySpec("browser.fill", "browser", "node_backend", "backend/src/services/currentPageFill.js", "browser_mutation", False, False),
    CapabilitySpec("browser.submit", "browser", "node_backend", "backend/src/services/applicationSubmissionProof.js", "submit", False, True),
)


class CapabilityRegistry:
    def __init__(self, specs: Iterable[CapabilitySpec] = CAPABILITIES):
        self._specs = {spec.name: spec for spec in specs}

    def discover(self):
        return [spec.__dict__.copy() for spec in self._specs.values()]

    def get(self, name):
        return self._specs.get(name)


class LegacyCapabilityAdapter:
    """Wrap an existing implementation without changing its ownership or IDs."""

    def __init__(self, spec: CapabilitySpec, implementation: Callable[..., Any]):
        self.spec = spec
        self.implementation = implementation

    def describe(self):
        return self.spec.__dict__.copy()

    def invoke(self, *args, **kwargs):
        return self.implementation(*args, **kwargs)
