# Shared contextual answer resolver

Implemented in contextualAnswerResolver.js and called by automatic application filling before browser execution.

The resolver returns status, intended website value, original evidence value, source and strategy. It accepts the current field/options and selected customer's shared application context. It retrieves canonical facts, resolves exact and known equivalent options, applies explicit qualification/disclosure rules, and can request a schema-constrained model choice among current options. Unfamiliar question wording may request an association to one offered profile/saved fact; the model cannot return an arbitrary answer. Missing known fields cannot borrow unrelated facts. Employer/job answer scopes remain enforced.

Fact associations and semantic option proposals are journaled as observed, not applied. Existing browser adapters execute only supported actions and independently verify actual accepted values before progression. Stale pages/facts, Stop and persistent model budgets remain enforced by the shared decision service.

Exceptions: credentials/security, uploads, calendar interaction, repeated-record association and user-authorized random referral selection retain their specialized adapters. Unknown protected declarations and unbound From/To dates do not use semantic guessing. AI narrative drafting remains separate and grounded in customer data. This broadens contextual matching; it does not claim universal website/control support.

Validation: 27 focused resolver/retrieval/decision tests passed; a real-browser fixture resolved, filled and independently verified phone type, country and degree equivalents. No application submission was performed during validation.
