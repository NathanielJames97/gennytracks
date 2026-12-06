# First-party passkey accounts

The account UI uses discoverable WebAuthn passkeys for registration and sign-in. Passwords and authenticator private keys are not collected. The public atlas, Election Lab, share links, and exports remain open; account registration does not grant private pilot access. Checkout stays disabled.

## Current setup state

- Code is local on `codex/gennytracks-first-party-passkeys`, branched from the existing Google-based checkpoint. Nothing from this branch has been pushed or deployed.
- The dedicated EU D1 database `gennytracks-accounts-prod` has migrations `0001_access.sql` through `0004_session_auth_method.sql` applied and tracked in `d1_migrations`.
- It has no accounts, credentials, or owner row. The Pages production binding and runtime variables have not been changed.
- Existing Pages production still serves commit `45ad805d4322f2eb2740d4fecb36ef794d914541`.

## Required Pages production configuration after code review

Bind the Pages **production** environment variable `DB` to `gennytracks-accounts-prod`. Do not repoint the existing preview `DB` binding.

Set these runtime values for the canonical production hostname:

- `WEBAUTHN_RP_ID`: `gennytracks.pages.dev`
- `WEBAUTHN_ORIGIN`: `https://gennytracks.pages.dev`
- `OWNER_SETUP_TOKEN`: a temporary, high-entropy secret of at least 32 characters, configured as a server-side secret. Never commit or send it in chat.

The configured origin must exactly match the browser origin. The RP ID must be the intended hostname or a valid parent domain; use the exact Pages hostname above for this release.

## Owner bootstrap and recovery

1. After a reviewed deployment, create an account with Nate's intended device and passkey. Normal registration never sets the owner role.
2. While signed in to that account, claim owner access once with the temporary setup secret. The server atomically creates the one owner row and returns a one-time recovery code.
3. Save the recovery code in a private password manager or offline secure location. Remove `OWNER_SETUP_TOKEN` from Pages after the claim; the singleton owner row prevents another claim even if that setting is accidentally retained.
4. Register a second passkey. If every owner passkey is lost, recover with the one-time code; recovery rotates that code, deletes the replaced owner credentials, and revokes the owner's existing sessions.

Do not publish until the Cloudflare Pages Functions build succeeds with the `DB` binding and the owner completes one real browser passkey registration, sign-in, admin, grant/revoke, and recovery smoke path. The local route test uses synthetic WebAuthn verifier fixtures; it does not prove a hardware/browser ceremony.

Before opening account registration publicly, add an appropriate Cloudflare rate limit for `/api/auth/register/*`, `/api/auth/login/*`, and owner recovery endpoints. No rate-limit rule has been configured as part of this local change.
