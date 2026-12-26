# GennyTracks invite-only account pilot

The atlas, Election Lab, share links, published results, and exports remain public. Accounts are closed-pilot and invitation-only. Checkout is disabled; this release sends no email and takes no payment. Google sign-in is not required.

## Account flow

- Anonymous account creation is disabled, including passkey-only sign-up. A signed-in account can optionally add a passkey after receiving an invitation and choosing a password.
- The initial owner invitation is created only while there is no owner or active owner invitation and only with the server-side temporary OWNER_SETUP_TOKEN. The operator enters the intended email explicitly; no mailbox is assumed or contacted by the app.
- The owner invite is single-use and expires after 24 hours. It is bound to the normalized email entered by the operator. The setup screen displays the bearer link once for private, out-of-band delivery. Possession of the link proves control of that link, not independent mailbox verification; deliver it only to the intended address.
- The owner chooses a password of at least 15 characters, signs out, then signs back in at the access page. The invite sets the single owner subject in D1; a first visitor or normal registration cannot claim ownership.
- The owner can issue single-use member invites (7-day expiry) in Admin. The app displays each link once and does not email it. Inviting an account does not grant private pilot access; owner must grant that separately. Owner grant/revoke actions remain server-authorized and audited.
- Password sign-in and invite acceptance have D1-backed per-IP limits. Bucket keys are HMAC-SHA-256 digests made with AUTH_RATE_LIMIT_SECRET; raw IP addresses and passwords are not stored. Login also limits attempts per IP/email pair. Expired buckets are removed opportunistically.
- New passwords are derived using versioned scrypt (N=2^14, r=8, p=5, the 16 MiB OWASP alternative), a random 16-byte per-account salt, and a 32-byte result. The existing iterations column is retained for legacy PBKDF2 records; the scrypt-v1 verifier marker defines the new fixed work factor. Cloudflare hosted PBKDF2 rejected 600,000 iterations, so local-only pass results are not accepted as hosted authentication evidence. Passwords are never stored in plaintext.
- Password reset and verified-email delivery are not implemented. For this closed pilot, arrange access recovery with the owner before enrolling; do not send invite links through this chat.
- Optional passkeys use the existing WebAuthn code and still require the exact RP ID and origin configuration. The one-time legacy owner passkey recovery route applies only to owners who already have a passkey and recovery code.

## Required Cloudflare Pages production configuration (after review)

1. Bind production DB to the dedicated gennytracks-accounts-prod database; do not change the existing preview binding.
2. Apply the additive migration 0005_invite_password_auth.sql after the already-applied 0001–0004 migrations.
3. Set AUTH_RATE_LIMIT_SECRET as a server-side secret with at least 32 random characters. It must remain configured for all account login, invite, passkey-login, and owner-recovery operations.
4. Set a separate temporary OWNER_SETUP_TOKEN server-side secret with at least 32 random characters. The setup form is available only until the owner invite is issued. Remove this value after creating the intended owner's invite; retain the rate-limit secret.
5. No Google variables, Stripe settings, checkout, public registration, or public passkey registration are needed. If enabling optional passkeys, set WEBAUTHN_RP_ID to gennytracks.pages.dev and WEBAUTHN_ORIGIN to https://gennytracks.pages.dev.

## Local verification scope

The focused password-flow test uses an isolated in-memory SQLite database with the real migrations and Pages Function handlers. It covers owner invite creation and single use, password setup, sign-out/sign-in, owner admin access, member denial, invite replay denial, disabled anonymous passkey registration, and D1 rate-limit responses. It does not deploy code or contact Cloudflare, Google, or an email service.

Sources: [Cloudflare Workers Web Crypto support](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/), [Cloudflare Pages local Functions development](https://developers.cloudflare.com/pages/functions/local-development/), and [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
