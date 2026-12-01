# Backend module map

Each domain module should eventually contain:

```text
controller.js   # HTTP translation and validation only
service.js      # use-case orchestration
repository.js   # database access only
routes.js       # domain routes, composed by src/routes/api.js
contracts.js    # domain payloads and errors
```

Current modules provide compatibility facades while the existing implementation
is migrated domain-by-domain. This keeps 256 existing test imports and all
legacy workflows working during the restructure.
