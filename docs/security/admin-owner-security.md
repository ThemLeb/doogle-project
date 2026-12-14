# Admin and owner security runbook

## Account state

The production owner is Themba Lebese. The current repository has an existing `super_admin` application role. The code change in migration 008 enforces that at most one database user can hold this role; it does not grant the role, identify its holder, or establish that the holder is Themba.

Do not grant owner privileges by matching a display name. Before provisioning, verify the exact existing account using an owner-controlled, verified account identifier and a documented identity-confirmation process. Do not put an email, phone, South African identity number, password, MFA seed, or recovery code in source control.

**Owner access is not ready for production.** The branch requires password plus a second factor for `super_admin`. It supports authenticator fallback with encrypted TOTP seeds, rate limits, replay prevention, and a recent MFA check on staff routes. A five-minute password-verified enrollment challenge allows only first-time TOTP setup and then completes sign-in. Passkey registration and sign-in use the SimpleWebAuthn library with exact expected origin and RP ID (RP ID derives from `ALLOWED_ORIGIN`), required authenticator user verification, random stored WebAuthn user handles, credential counters, multiple credentials, revocation, and audit events. Login requires the password and either a passkey or TOTP. TOTP fallback is phishable. The one-time owner provisioning command is implemented but has not been run; the owner account is not verified or assigned. An owner may explicitly generate a five-minute signed ownership proof after confirming a passkey. The proof contains the owner's display name and role only, has no email or account ID, and can be verified at `/verify-owner`; issuance is audit-logged, and verification checks that the same owner role is still active. The proof feature stays disabled until a stable Ed25519 private key is set in `OWNER_PROOF_PRIVATE_KEY_B64`.

## Current role boundaries

- Ordinary staff tools use server-side route checks.
- Staff may access routine queues according to role: content moderation, support, security, and verification.
- The owner may use the existing super_admin capability.
- Owner accounts are excluded from ordinary staff account lists. Ordinary staff cannot suspend or restore the owner account.
- Security administrators may view routine audit events. Events performed by a super_admin are filtered from that routine view. The owner can view the full audit log.
- Source, database, hosting, or security operators with sufficient access may still discover the role or its activity. UI concealment is not cryptographic secrecy.
- Admin status changes require a reason, revoke sessions on suspension, and create moderation records plus audit events.

## Required before production owner provisioning

1. Independently verify the owner's identity and exact active Doogle account, including both verified contact channels; record only an opaque case reference.
2. Configure `DATABASE_ADMIN_URL`, `MFA_ENCRYPTION_KEY`, and `DOOGLE_OWNER_IDENTITY_VERIFIED=true` only in the controlled provisioning environment. Keep these values out of GitHub, logs, and handover notes.
3. Run `node backend/scripts/provision-owner.mjs` once from a controlled operator workstation. The command checks the one-owner guard, account state and profile name, writes an audit record, and cannot be rerun after success. Do not run it until identity verification is complete.
4. At first sign-in, complete the password-verified TOTP setup flow. Confirm the authenticator code before the session is issued.
5. From Profile → Security, register at least two independent passkeys. Test login with a passkey, TOTP fallback, credential revocation, wrong-origin rejection, and expired/replayed challenge rejection on staging.
6. Generate an Ed25519 proof key locally using `node backend/scripts/generate-owner-proof-key.mjs`; put only the private value in Render's private `OWNER_PROOF_PRIVATE_KEY_B64` setting. Never commit or share that value. Keep the key stable across deploys; rotating it invalidates outstanding proofs.
7. Test the on-demand owner proof: only a recent owner session with passkey user verification can issue it; it expires in five minutes; the public verifier rejects invalid/expired proofs and proofs for a changed owner role. Do not expose proof tokens in URLs, logs, or analytics.
8. Add an explicit action-specific step-up and recovery flow; the current recent-MFA gate protects staff routes for ten minutes but does not replace a dedicated high-impact-action ceremony.
9. Enable alerts for owner sign-ins, MFA changes, recovery, role changes, and critical authorizations.
10. Review platform and database operator access, secrets, backup and recovery, and audit-log retention.
11. Test that ordinary admins cannot list, impersonate, block, recover, or alter the owner account and cannot view owner-only controls.
12. Document a delayed succession procedure only after Themba names a successor and independent approver and counsel reviews the process.

## Admin action handling

Require a reason for blocks, restores, request decisions, and listing moderation. Avoid collecting unnecessary identity evidence. Keep sensitive identity documents inaccessible to support and content-moderation roles. Preserve a review/appeal path. Audit entries should identify actor, action, target, time, reason, and result; protect logs against update/delete by application roles.

## Incident and recovery

If a staff or owner account may be compromised: revoke active sessions, disable the compromised factor, preserve relevant audit records, investigate access, and follow Doogle's POPIA security-compromise response process. Notify the Information Officer and assess the applicable regulator and affected-person notification duties with counsel. Do not destroy logs or promise that notification is unnecessary based on a perceived low risk.
