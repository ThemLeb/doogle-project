# Admin and owner security runbook

## Account state

The production owner is Themba Lebese. The current repository has an existing `super_admin` application role. The code change in migration 008 enforces that at most one database user can hold this role; it does not grant the role, identify its holder, or establish that the holder is Themba.

Do not grant owner privileges by matching a display name. Before provisioning, verify the exact existing account using an owner-controlled, verified account identifier and a documented identity-confirmation process. Do not put an email, phone, South African identity number, password, MFA seed, or recovery code in source control.

**Owner access is not ready for production.** The branch now requires an enrolled TOTP authenticator after password login for `super_admin`, encrypts the seed using `MFA_ENCRYPTION_KEY`, limits attempts, prevents reuse of a TOTP time-step, and requires a recent MFA-verified session for staff access. TOTP is not phishing-resistant and is not a substitute for WebAuthn/passkeys. Secure recovery, step-up checks on high-impact actions, and owner provisioning are still outstanding. The owner account has not been verified or assigned.

## Current role boundaries

- Ordinary staff tools use server-side route checks.
- Staff may access routine queues according to role: content moderation, support, security, and verification.
- The owner may use the existing super_admin capability.
- Owner accounts are excluded from ordinary staff account lists. Ordinary staff cannot suspend or restore the owner account.
- Security administrators may view routine audit events. Events performed by a super_admin are filtered from that routine view. The owner can view the full audit log.
- Source, database, hosting, or security operators with sufficient access may still discover the role or its activity. UI concealment is not cryptographic secrecy.
- Admin status changes require a reason, revoke sessions on suspension, and create moderation records plus audit events.

## Required before production owner provisioning

1. Identify Themba's verified existing account without relying only on display name.
2. Add and test WebAuthn/passkey enrollment and assertion with origin/RP-ID validation, challenge expiry and single use, credential revocation, multiple security keys, and secure recovery.
3. Add and verify step-up authentication for destructive or high-impact owner actions; the current recent-MFA gate protects staff routes but is not a general step-up flow.
4. Create a one-time audited provisioning process that binds the role only to the verified owner account. No public role grant or routine-admin recovery path.
5. Configure `MFA_ENCRYPTION_KEY` in Render's private environment before owner MFA enrollment. Never store it in the repository or a handover document.
6. Enable alerts for owner sign-ins, MFA changes, recovery, role changes, and critical authorizations.
7. Review platform and database operator access, secrets, backup and recovery, and audit-log retention.
8. Test that ordinary admins cannot list, impersonate, block, recover, or alter the owner account and cannot view owner-only controls.
9. Document a delayed succession procedure only after Themba names a successor and independent approver and counsel reviews the process.

## Admin action handling

Require a reason for blocks, restores, request decisions, and listing moderation. Avoid collecting unnecessary identity evidence. Keep sensitive identity documents inaccessible to support and content-moderation roles. Preserve a review/appeal path. Audit entries should identify actor, action, target, time, reason, and result; protect logs against update/delete by application roles.

## Incident and recovery

If a staff or owner account may be compromised: revoke active sessions, disable the compromised factor, preserve relevant audit records, investigate access, and follow Doogle's POPIA security-compromise response process. Notify the Information Officer and assess the applicable regulator and affected-person notification duties with counsel. Do not destroy logs or promise that notification is unnecessary based on a perceived low risk.
