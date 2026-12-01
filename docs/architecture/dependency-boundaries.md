# Dependency boundaries

1. Agents may depend on contracts and tool interfaces, never on SQLite or HTTP.
2. Tools may depend on approved adapters, never on UI components.
3. Backend controllers translate HTTP and delegate to services.
4. Repositories are the only module layer that knows persistence details.
5. Frontend features call API clients; they do not read databases or secrets.
6. Compatibility facades may depend inward, but new modules must not depend on
   compatibility facades.
