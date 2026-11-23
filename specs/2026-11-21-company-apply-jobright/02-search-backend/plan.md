# Build the live search API

Add authenticated admin endpoints to start a Career Site Jobs search and read its status/results. Start the fixed actor asynchronously and read the dataset attached to that specific run. Return an app search ID, pending/completed/failed state, sanitized errors, and normalized result rows. Keep the API token server-side and send only search inputs to Apify.

Normalize title, company, location, type, experience, posting date, salary, description, source URL and verified application URL. Preserve provider order, deduplicate by canonical application URL or source identity, keep job-identifying URL parameters, and limit the returned rows to the requested count. Optional metadata remains nullable. Discovery results are temporary until an admin chooses jobs for the picker.

## Implemented API

- `POST /api/career-site-searches` accepts an admin session and a JSON filter object. An empty object searches for Software Engineer roles in the United States with a limit of 20. It returns HTTP 202 with a `searchId`, `status`, and `requestedCount`.
- `GET /api/career-site-searches/:id` uses the same admin session. A pending response carries the original search ID. A completed response adds `jobs`, `resultCount`, and `partial`. A failed response includes a safe error message.
- Supported request keys are `keyword`, `location`, `country`, `maxItems`, `sortBy`, `jobType`, `experienceLevel`, `datePosted`, `remoteOnly`, `includeCompanyDetails`, `includeSalary`, and `sources`. Date and salary sorting apply to this search's results. Salary sorting requires salary visibility.
- Each result keeps its `listingUrl` and `applicationUrl`, reports `listing_only`, `ats_candidate`, or `verification_required`, and includes `savedUrl` if it matches a saved job. An ATS candidate still requires handoff verification.
- Search state lives in the server process. Completed results are available for up to 30 minutes, subject to the in-memory cache limit. The app can run another search after a restart or expiry.
