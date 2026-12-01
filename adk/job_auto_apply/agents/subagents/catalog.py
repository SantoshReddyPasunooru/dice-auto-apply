"""Small catalog used by docs, tests, and future per-agent implementations."""

SPECIALIST_NAMES = (
    'profile', 'job_search', 'application_prep', 'browser_observation', 'reporting',
)


def specialist_catalog():
    return {
        name: {
            'module': f'job_auto_apply.agents.subagents.{name}_agent',
            'owns': _OWNERSHIP[name],
        }
        for name in SPECIALIST_NAMES
    }


_OWNERSHIP = {
    'profile': 'readiness and profile facts',
    'job_search': 'job discovery and normalized provider references',
    'application_prep': 'answer and resume proposals',
    'browser_observation': 'read-only browser evidence and state observation',
    'reporting': 'independent verification and evidence summaries',
}
