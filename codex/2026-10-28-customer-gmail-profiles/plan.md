# Customer Gmail Profiles Plan

## Feature Purpose

This phase gives each customer a safe, clearly managed Gmail profile. An administrator will be able to register a customer's Gmail address, connect that account through Google authorization, see whether the connection is healthy, pause or revoke it, and keep each customer's access separate.

The goal is to make Gmail ready for later inbox review without risking the wrong account being used. This phase builds on the Phase 1 contracts and credential-store boundary, but it does not add inbox synchronization or recruiter review yet.

## What This Phase Solves

Without profile management, the system cannot reliably know which Gmail account belongs to which customer. It could also leave stale access active or accidentally use one customer's authorization for another customer's mailbox. This phase makes account ownership and connection health visible and testable.

## Task Groups

### 1. Register and manage customer Gmail profiles

**Manager outcome:** Each customer has one clearly identified Gmail profile with a visible lifecycle state.

**What will be delivered:** Profile registration with the customer's Gmail address, display information, and states for pending, authorized, paused, revoked, and disabled. The profile record will show when it was last checked and why it is not usable when a connection is unhealthy.

**Technical boundary:** The profile uses the Phase 1 customer context and credential-store abstraction. It does not create a permanent database schema in this phase.

**Depends on:** Phase 1 domain contracts and the isolated credential-store interface.

**Complete when:** Two synthetic customer profiles can be registered, viewed, paused, revoked, and disabled without changing each other's state.

### 2. Connect each profile through Google authorization

**Manager outcome:** An administrator can start authorization for one customer and know exactly which Gmail address was connected.

**What will be delivered:** A per-profile OAuth flow that stores authorization through the credential-store abstraction, requests only approved Gmail permissions, and records the profile's connection state. The flow must reject an authorization result when Google reports a different Gmail address than the profile expects.

**Technical boundary:** Test authorization uses fake Google responses. Real customer credentials are never committed, printed, or used by the default test suite.

**Depends on:** Task Group 1 and the Phase 1 Gmail adapter.

**Complete when:** Two synthetic profiles can authorize independently and a wrong-account response is rejected before mailbox access is allowed.

### 3. Handle tokens and connection lifecycle safely

**Manager outcome:** A connection can recover from normal expiration and can be stopped immediately when access is revoked or a profile is paused.

**What will be delivered:** Token refresh handling, revoked-token detection, explicit pause and revoke behavior, and safe transitions between lifecycle states. A paused, revoked, or disabled profile cannot perform Gmail operations until an approved state change restores access.

**Technical boundary:** Tokens are accessed only through the credential-store abstraction. This phase does not choose a production secret manager or expose tokens to the user interface.

**Depends on:** Task Groups 1 and 2.

**Complete when:** Expired tokens can refresh through a fake provider, revoked tokens move the profile to a safe state, and paused or disabled profiles are blocked.

### 4. Add profile health diagnostics

**Manager outcome:** An administrator can quickly understand whether each customer's Gmail connection is ready, needs attention, or has been intentionally stopped.

**What will be delivered:** Profile-scoped health results showing lifecycle state, expected Gmail address, last successful check, missing permissions, and a safe human-readable problem description. Diagnostics must not show token values, client secrets, or message content.

**Technical boundary:** Health checks use the Phase 1 provider boundary and fake responses in offline tests. They do not read inbox messages.

**Depends on:** Task Groups 1–3.

**Complete when:** Two synthetic profiles can report different health states at the same time without leaking information between them.

### 5. Prove independent operation and safe failure

**Manager outcome:** Reviewers can trust that one customer's connection cannot be used for another customer and that failures stop safely.

**What will be delivered:** Offline tests covering two independent profiles, successful authorization, wrong-account authorization, expired and revoked tokens, missing permissions, pause and disable behavior, credential isolation, and redacted diagnostics.

**Technical boundary:** No live Gmail credentials, network calls, real customer data, or existing application integration are required.

**Depends on:** Task Groups 1–4.

**Complete when:** The full offline test suite proves two profiles authenticate and operate independently, including the required wrong-account and revoked-token cases.

## Deliberately Not Included

- Inbox polling, message synchronization, or conversation timelines.
- Recruiter extraction, recruiter review, or reply drafting.
- Production database migrations or a final managed secret-store deployment.
- Sending email or adding customer-facing Gmail screens to the existing application.
- Changes to `specs/`, `docs/superpowers/`, or unrelated application code.
