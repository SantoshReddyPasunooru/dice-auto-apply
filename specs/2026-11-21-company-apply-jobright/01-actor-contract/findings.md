# Phase 1 findings

**Live run succeeded.** The selected actor was Jobo’s Career Site Jobs API (`jobo.world/ats-jobs-api`, ID `NDli5o5pYKW1atJAY`). The sample used title matching for Software Engineer in the United States and searched Greenhouse, Workday, Lever, and Ashby. It requested 20 jobs with company details enabled. [Actor documentation](https://apify.com/jobo.world/ats-jobs-api)

| Observation | Result |
| --- | --- |
| Elapsed time | 6.9 seconds |
| Jobs returned | 20 |
| ATS mix | 13 Workday, 6 Greenhouse, 1 Lever |
| Separate `apply_url` | 14 |
| Application URL matched the ATS listing URL | 6 |
| Missing or unusable links | 0 |

All rows pointed to employer ATS domains. Representative fields included `id`, `external_id`, `title`, `company`, `locations`, `compensation`, `description`, `date_posted`, `listing_url`, `apply_url`, and `source`. Field presence does not guarantee a populated value. URLs were checked from dataset values and hostnames. Individual destination pages and form compatibility were outside this sample.

## Handoff decision for review

Keep both URLs. Use the verified ATS listing where the existing workflow starts on the job posting and expects an Apply action. Use the separate application URL where that workflow expects the form. Verify each supported route using the click-through fixtures in Phase 4. The sample establishes that the actor returns employer ATS URLs suitable for that validation.

The provider supports keyword, geography, page size, employment type, experience, recency, remote, and company details. The proposed roadmap treats salary visibility and date or salary ordering as controls for the fetched results. This actor does not expose a proxy toggle or a separate salary extraction toggle. [Actor input contract](https://apify.com/jobo.world/ats-jobs-api#-input)

Repeatable diagnostic command from the repository root

```sh
node backend/scripts/check-career-site-actor.mjs
```
