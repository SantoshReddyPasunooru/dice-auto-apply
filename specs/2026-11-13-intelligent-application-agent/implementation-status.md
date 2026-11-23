# Implementation and evidence — November 13, 2026

The user authorized implementation in the conversation. The original requirements and acceptance checks remain the release criteria.

## Implemented in this iteration

- A shared cross-process browser command owner and a separate exclusive action owner. Ordinary automatic operations and explicit recovery actions cannot run concurrently. Read-only capture never clicks or changes the selected tab. Capture yields when a bounded browser command owns the session.
- A controller with observe/fill/check/advance/re-observe ordering. Next runs once. A verified transition is required before updating the durable checkpoint. Conditional fields trigger bounded rescanning. Stop invalidates queued commands and aborts commands started by the API.
- An independent verifier for accepted text, dropdown selections, checked state, required fields and selected upload filenames. Search text is not a selected dropdown answer.
- Dropdown alternatives plus bounded screenshot-assisted list selection, list scrolling and expansion of groups exposed as expandable. The model receives the confirmed target answer, run context and prior failure; its response cannot contain arbitrary browser code or choose Submit. A model-selected answer still has to match the independently read accepted value.
- Employer/job/customer answer scopes. Existing exact employer-named answers remain usable for that employer. Generic previous-employment declarations do not become universal facts. Missing answers saved in the portal resume the controller automatically.
- Profile edits during a fill are detected before progressing. Duplicate labels are preserved rather than collapsed; ambiguous repeated records pause instead of receiving a shared date or employer value.
- Sign-in-to-application handoff, Apply Manually entry, persistent worker registrations and restart observation. Restart preserves Chrome; explicit Stop closes the automation session.
- Portal activity history, customer/job context, AI drafts and stale-capture labeling.
- An offline model evaluation adapter that records decisions, latency, reported usage and known costs. No stronger model/provider has been selected or benchmarked yet.
- Missing/expired job-page detection stops account retries and asks for another job.

## Tests actually run

- 64 focused backend tests passed, covering controller ordering/cancellation, field choices, ownership, account-history policy, Gmail verification, profile isolation, navigation and monitor evidence.
- Two actual Chromium tests passed: field types/independent checking; a two-page application reaching review without touching Submit.
- Frontend production build passed.
- Live CVS validation run 172 opened the dedicated customer browser and produced six successful captures at 06:46:14, 06:46:25, 06:46:34, 06:46:44, 06:46:54 and 06:47:04 UTC. This measures capture publication, not visual verification of six replacements inside an open portal.
- The live CVS page displayed the correct customer identity, followed by: “The page you are looking for doesn't exist.” The previous saved job is unavailable. No application was submitted.

## Not yet release-validated / remaining work

- Complete CVS preparation through final review on a currently available job. The three-run/two-customer/two-job acceptance bar has not been met.
- Automatic creation/binding of multiple work and education records. Ambiguous records currently pause safely; the system does not yet create these records autonomously.
- A real comparison with a purpose-built computer-use model and measured application costs. The evaluation adapter is infrastructure, not benchmark results.
- Full restart, account verification and final-review behavior on live valid CVS applications, and six visible portal image replacements.
- Hierarchical/virtualized controls not exposing accessible option/group semantics remain unsupported; screenshot recovery is bounded to accessible list options rather than arbitrary coordinate clicks.

These limits must not be described as universal Workday support or completed production acceptance.

## Follow-up: questionnaire labels, Apply and clear activity states

Fixed the live FICO failure on run 175. Workday placed the actual questions in fieldset legends while exposing identical “Select One Required” dropdown labels. Inspection now binds to the actual legend and reads unlabeled textareas. The live reader identifies all four questions separately. The bot selected the saved sponsorship response; it now requests the three genuinely unconfirmed citizenship/U.S.-person/unrestricted-authorization facts inline, with actual Yes/No choices where exposed by the site. It does not substitute ordinary work eligibility for unrestricted authorization.

The selected job's unique Apply button is now a normal automatic operation, including before sign-in; execution rechecks the selected origin and job path. Apply Manually remains the only automated entry route. A real-browser test confirms Apply is clicked before the header Sign In route and the same flow then signs in.

Portal activity comes from current run state, pending questions and the live worker registry, rather than static screenshot explanations or a persistent “Approved action started” message. Working/checking states hide recovery controls. Waiting states show the reason and required inputs. Paused run statuses continue polling after answers are saved. Recovery dropdowns use dark colors and all currently browser-confirmed actions. Profile-change checks compare canonical factual data, ignoring derived metadata and property order; changed facts trigger bounded rescanning rather than an empty indefinite pause.

Validation: 40 focused backend tests, four real-browser tests, and the frontend production build passed. Frontend lint completed with warnings in the existing codebase. Backend restarted with run 175 preserved, awaiting the three factual answers. No submission occurred.

## Follow-up: disclosures, calendar, automatic Next and mandatory optimized resume

- Both portal panels now use the same current-page issue list. Failed selections become inline questions with actual site choices; model screenshot descriptions no longer supply a competing explanation. Old-page issues are invalidated when the observed page changes.
- Save and Continue/Next are no longer offered as manual recovery choices. Requests to fill/advance rejoin the automatic controller, which fills, independently verifies and then advances. Required missing answers still block navigation.
- Workday disability checkbox alternatives are inspected and verified as one exclusive choice, including disabled alternatives. The verifier requires exactly one selected option instead of requiring every alternative to be checked.
- Workday segmented date inputs are treated as one calendar date. Signing dates use the local current date, select the visible month/day through the calendar, and independently read accepted segment values. This passed on the live disability page.
- The resume uploader is handled even when its native input is hidden/unlabeled. Selection prefers the exact current-customer/current-job optimized file; a missing optimized file is an error, never a silent fallback to another customer's or job's resume. Visible filename acknowledgement is required and retries avoid duplicate uploads. Final review also checks the selected filename; missing resumes trigger a bounded return to My Experience once.
- Run 175 had no FICO-specific optimization. Generated that version using the stored FICO job description, saved it inside the project, uploaded it, and verified the website acknowledged its filename. The selection row records optimized=1, verified=1. No Submit action was used.
- Ethnicity wording expansion is restricted to explicit saved race, Hispanic-origin answer and country, with exactly one compatible website option. The model is not allowed to infer demographic choices. Otherwise the portal asks for an exact choice.

Validation: 41 focused backend tests and 11 real-browser/regression tests passed; frontend production build passed. This is targeted evidence for the reported failures, not completion of the separate multi-customer production acceptance bar.

An additional live retry exposed a delayed dropdown-close race: immediately clicking after Escape could reopen the accepted ethnicity menu. Closure now waits for controlled state to commit before a bounded fallback click. The regression reproduces delayed Escape and verifies that the correct selection is not reopened.

Live outcome for this follow-up: run 175 continued automatically through Voluntary Disclosures and Self Identify to final review, with pending questions empty. The controller's review audit accepted the FICO-optimized resume filename. This is one FICO preparation for one customer; it does not establish the separate CVS multi-customer acceptance bar. The bot left final submission to the user.

## Follow-up: repeated answered questions and the image model's role

Investigated run 178: Veterans and Ethnicity answers were saved, later verified by the form controller, and the run reached final review at 08:04:04 UTC with no pending questions. Screenshot capture itself does not write pending questions. The form fill path previously recreated failed-control selections as answer requests, conflating a known answer with failure to apply it.

Added durable per-run answer receipts with saved, verified and application_failed states. A stale publisher cannot recreate an already answered question; duplicate save requests are idempotent. A stale fill attempt cannot verify a newer answer. If a known answer is still a valid available option, a control failure is shown as a repair problem instead of asking the user for the same personal fact. A genuinely changed option set may require a new explicit choice. The portal displays submitted answers and their application status.

Updated image-analysis instructions to match the real architecture: it is a read-only classifier/adviser, not the main browser actor. The model receives authoritative pending questions, issue descriptions and answer states; it no longer asks for approval of ordinary Next operations. The separate controller owns filling, independent checking and navigation. Bounded screenshot-assisted dropdown recovery is distinct from the periodic observer, and does not infer demographic facts.

Validation: seven new receipt/race/idempotency tests passed, along with monitor/controller regression tests and the frontend build. The existing final-review run was not reopened or submitted.
