# API and event reference

The versioned reference, generated from the CuraOS contract pipeline (TypeSpec to
OpenAPI / AsyncAPI), is not published yet. These rules will apply to it.
Reference surfaces are DENY-BY-DEFAULT: a service appears only when its key is in the public tier of `config/api-tiers.json`.

!!! warning "Deny-by-default authentication"
    Every published operation requires a valid OIDC bearer access token
    unless its `Auth` column reads `Public`. Authorization is deny-by-default:
    a principal holds only the roles explicitly granted to it, and any service
    surface outside the public tier is internal and is never published here.
    Obtain a token with the OIDC Authorization Code + PKCE flow (see the Auth
    setup page) and send it as `Authorization: Bearer <token>`.

Until it is published, use the written pages:

- [HTTP API reference](../api/index.md)
- [Event contracts](../events/index.md)
