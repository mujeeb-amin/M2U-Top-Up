# Local static security review

This review covers the local source and installed scanners. It is not production release approval. Raw scanner reports remain private under `%LOCALAPPDATA%\M2U-Security-Tools\reports`.

## Semgrep HTTP findings

The previous scan reported 19 `react-insecure-request` findings. Each was a Node QA request to a fixed loopback API or Vite origin, or to a variable constructed from one of those origins:

| QA script | Previous lines | Target evidence |
| --- | --- | --- |
| `approval-settings-qa.mjs` | 44, 132 | Fixed API port 4015 and Vite port 5182 on `127.0.0.1` |
| `archive-repro.mjs` | 37 | Fixed API port 4010 on `127.0.0.1` |
| `edit-repro.mjs` | 98 | Fixed API port 4010 on `127.0.0.1` |
| `notification-qa.mjs` | 38, 44, 99, 101 | Fixed API port 4016 on `127.0.0.1` |
| `organization-posting-qa.mjs` | 43, 201 | Fixed API port 4016 and Vite port 5184 on `127.0.0.1` |
| `period-closing-qa.mjs` | 42, 76, 101 | Fixed API port 4014 on `127.0.0.1` |
| `sidebar-navigation-qa.mjs` | 193 | Fixed Vite port 5178 on `127.0.0.1` |
| `stock-adjustment-qa.mjs` | 40, 117 | Fixed API port 4013 and Vite port 5181 on `127.0.0.1` |
| `transaction-modal-qa.mjs` | 93, 100, 115 | Dynamically selected ports, explicitly bound to `127.0.0.1` |

These HTTP requests are acceptable only inside local QA. The shared `qaFetch` guard now checks the final URL for an explicit loopback host and port and forces `redirect: 'error'`, even if the caller requests `follow`. Database-backed scripts also reject remote PostgreSQL URLs and URL query/fragment overrides before connecting. The browser-only workbook fetch in `archive-repro.mjs` remains inside the page; it is not a Node QA HTTP request.

The bounded Semgrep retry (`--timeout 120 --jobs 1`, both existing rule packs, no rule suppression) scanned 128 selected source files. Exit 0; zero findings and zero timeouts. It retained three `PartialParsing` diagnostics in generated Prisma TypeScript. The affected files are `backend/generated/prisma/internal/class.ts`, `prismaNamespace.ts`, and `prismaNamespaceBrowser.ts`. Prisma Client 7.10.1 regenerated successfully (exit 0), and all three files parsed with the installed Babel TypeScript parser (exit 0). This supports a Semgrep parser limitation, but Semgrep coverage of those lines remains incomplete. The generated files were not manually edited.

## Gitleaks

Gitleaks 8.30.1 reports one `generic-api-key` match in `STAGE_PROGRESS.md` line 15 in both the source and Git history scans (exit 7 for each). The source and historical matched text and candidate are identical. The exact value was reviewed privately: it is a short alphabetic fragment of the QA status table's prose, with no credential assignment, service identifier, or token format. This is a verified false positive. The raw value is intentionally omitted here. No suppression or history rewrite was applied.

## Other checks and limits

- Trivy 0.77.0: exit 0, no findings in the local source snapshot.
- npm 11.21.3 tree: exit 0, no problems. Full and production audits: exit 0, zero reported vulnerabilities each.
- QA loopback guard tests: exit 0, two passing tests, including a real loopback redirect rejection.
- Sidebar browser QA: exit 0. The eight database-backed legacy QA workflows were modernized to use a loopback mock SMTP mailbox and the real Email OTP verification endpoint. All eight passed individually against their own disposable PostgreSQL databases. The earlier password-only authentication failures are superseded by these results.
- The standard combined static runner remains `REVIEW` because Gitleaks deliberately reports the unsuppressed documentation match. A later bounded Semgrep run has the generated-code parsing gap described above. Neither result proves full scanner coverage or production readiness.
