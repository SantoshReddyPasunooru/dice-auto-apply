# Replace the Company apply search interface

Replace the manual Job link input and saved-job text search in `frontend/src/pages/CompanyApplyPage.jsx` with the live Career Site Jobs form. Keep keyword, location, recency, and Fetch jobs easy to reach. Use an Advanced filters disclosure for the remaining controls. Show results in a checkbox table with role, company, location, posting age, employment type, salary when present, and ATS when known. Use the existing page styling and components.

Each explicit Fetch jobs action starts a search. Show progress, the returned job count, and messages for empty or failed searches. Keep the last successful results visible if a refresh fails, and clear earlier checkboxes on a successful new search. Provide a separate Saved jobs view without the old input or search so existing saved postings stay accessible.
