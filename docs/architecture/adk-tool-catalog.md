# ADK tool catalog

The runtime registry is the source of truth. Discovery is metadata-only and
must never invoke a handler.

| Tool class | Default risk | Approval |
| --- | --- | --- |
| Read-only inventory/profile lookup | `read` | No |
| Proposal or planning tool | `draft` | No execution |
| Browser workflow start | `browser_mutation` | Explicit approval |
| Credential/message/application submission | `credential_write`/`send` | Active mode and independent verification |

New tools require a handler, a risk classification, input validation, an audit
event, and a test proving unknown tools fail closed.
