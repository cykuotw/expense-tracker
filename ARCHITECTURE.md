# System Architecture

Expense Tracker is a modular-monolith application for shared groups, expenses,
balances, and invitation-based registration. This document is a durable map of
component ownership and trust boundaries. It describes the primary target
architecture, not a statement about a live environment.

For product setup and commands, begin with the [README](README.md). For
deployment procedures and configuration, use the deployment documents linked
below as the source of truth.

## Deployment: Unified Serverless

The unified serverless deployment is the only supported deployment path. It
keeps the request-serving backend small and gives the deployment workflow
explicit control over its database-connection budget.

```text
Browser
  |
  +-- static application --> CloudFront --> S3
  |
  +-- public rate recommendations -------------> Frankfurter
  |
  +-- API requests ------> API Gateway --> Worker Lambda
                                             |
                                             v
                                        VPC security groups
                                             |
                                             v
                                      PostgreSQL on EC2

  +-- OCR draft bytes ---> API Gateway --> OCR Lambda (outside VPC)
                                             |
                                             +-- capability replay claim --> DynamoDB

Deployment workflow --> Bootstrap Lambda --> migrations and bootstrap work

EventBridge --> Push Sender Lambda (outside VPC) --> public Web Push providers
                    |
                    +-- IAM Invoke --> Delivery Lambda (VPC) --> PostgreSQL

Daily EventBridge -------------------------> Delivery Lambda (VPC)
                                                |
                                                +-- publish monthly reviews
```

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, and shadcn/Radix components produce the
  static application published through the frontend distribution.
- **Worker Lambda:** runs the Go/Gin HTTP application. API Gateway is the
  public API entry point; the Worker is activated only after deployment
  configuration is published.
- **OCR boundary:** the authenticated Worker checks the `receipt_ocr` grant and
  mints a 60-second account/request-bound capability. API Gateway forwards one
  multipart upload containing one JPEG/PNG image of up to 3.5 MiB, a bounded
  expense-category catalog, and an optional UTF-8 scan note of up to 1,024 bytes
  to the separate 512 MB, 60-second OCR Lambda
  outside the VPC. It validates dimensions, strips metadata, claims a DynamoDB
  replay key, and sends the normalized image to Gemini over HTTPS. A versioned
  prompt and request-local JSON Schema produce editable draft fields and an
  optional category suggestion in the same model call. Category IDs must match
  supplied choices; invalid suggestions are dropped without discarding valid
  receipt values. The frontend opts in to receipt discount fields on
  `/ocr/drafts?draftVersion=2`. Requests without that version receive draft
  values that use the original receipt arithmetic. Receipt review defaults
  to General when no usable suggestion exists and applies the visible category
  only on confirmation; existing category
  breakdowns are preserved. The catalog is already loaded by expense form options
  and does not grant authorization. Capability MIME checks apply to the image
  part and detected format. Raw-image uploads are no longer accepted, so client
  and OCR releases must be coordinated. Server-side parsing rejects invalid
  receipt output and never fabricates model confidence. Only the OCR
  runtime receives the Gemini API key. It has no database access or expense
  mutation authority. Both OCR routes are throttled to 1 request/second with
  burst 1, and the OCR function has reserved concurrency one after activation.
  Each Gemini HTTP attempt emits content-free token usage and a versioned,
  standard paid-tier USD estimate when supported usage/pricing is available.
  Thinking and cached input are accounted for separately; missing usage is
  explicitly unavailable. These logs do not contain receipt text or images and
  do not replace provider billing. Offline replay emits no usage charge event.
  Successful OCR draft responses expose a numeric per-scan usage summary for a
  collapsed review disclosure. Confirming a draft associates its scan request and optional note with the expense.
  The OCR service signs the account, request ID and submitted note independently of photo retention.
  Group expense detail shows the note and reads the estimated USD cost from matching usage
  for the expense creator. Missing or delayed telemetry leaves the estimate unavailable. Separately, each
  provider attempt submits a content-free usage event through IAM-only async
  invocation of the existing Worker live alias. The Worker stores tokens,
  outcome, model and versioned USD estimate in `ocr_usage`; request ID deduplicates
  delivery retries. Unknown counts/cost remain NULL. This adds no public route
  or OCR database credentials. Enqueue failures are logged without retrying the
  paid scan; Lambda async retries are bounded, so telemetry is best effort and
  does not replace billing. Account deletion unlinks rather than deletes usage.
  Gemini HTTP and provider-stage limits are 30 seconds. The browser allows
  60 seconds for capability acquisition/upload/response; API Gateway still has
  a 30-second integration ceiling for the whole OCR request. Lambda overhead
  allowances do not extend that public ceiling: slower synchronous scans can
  return a gateway timeout even when a direct provider trial succeeds.
- **Receipt lifecycle:** keeping a photo is separate from scanning. The OCR
  writer places explicitly requested images in a private temporary S3 prefix;
  the VPC Worker reaches S3 through the existing gateway endpoint, with HTTPS
  egress restricted to its S3 prefix list and object permissions scoped by IAM;
  the Worker finalizes confirmed associations using deterministic copy/delete
  operations and tracks pending cleanup. Current group members with active
  accounts can explicitly request a 45-second, no-store view of a finalized
  receipt. No URL is included in normal expense responses.
  The exact receipt bucket origin is allowed by both CSP image and connection
  directives because the service worker fetches signed images without caching.
  Explicit same-account IAM bucket administrators may manage receipt storage
  directly; their grants are separate from application group membership. The
  bucket remains private with public-access blocking and HTTPS enforcement.
  Archived groups retain read access; receipt mutations require the existing
  active-group boundary. Soft-deleted expenses cannot expose their receipt. Replacement and
  deletion retain retryable object/database cleanup state.
- **Historical OCR evidence:** improvement collection and its public preference
  and confirmation APIs have been removed. Gemini scanning and retained product
  receipts operate independently. Application and operator database cleanup hooks
  have been removed. A subsequent contract migration removes the historical
  tables and cleanup triggers/function only when both tables are empty under
  exclusive locks. A dependency-free Worker must already be deployed; nonempty
  tables or unexpected dependencies abort the atomic operation. Private historical
  storage/replay infrastructure is retained separately; new evidence writes are
  denied. The replay command reads local files only and has no database access.
- **Bootstrap Lambda:** performs explicit migration and bootstrap work before
  Worker releases that depend on it. Migrations are never a request-time
  responsibility.
- The legacy push Sender schedule is disabled and its role has no invocation
  permission on the monthly review publisher.
- **Monthly reviews:** one daily UTC EventBridge rule invokes a bounded
  publication action on the existing DB-connected Delivery Lambda. PostgreSQL
  stores one publication marker per eligible Home group/month. Authorized HTTP
  reads calculate the review live from the
  current expense, ledger, and settlement rows. Expense-list details use a
  separate bounded cursor-paginated read; there is no rendered or aggregate
  report snapshot and no per-group schedule.
- **Database:** PostgreSQL is stateful infrastructure on its own EC2 host.
  The Worker and Bootstrap functions connect through the VPC and security-group
  boundary; it is not a public application API. Operator host inspection uses
  one Terraform-managed EC2 Instance Connect Endpoint with a dedicated,
  SSH-only security-group path; it does not make the database public.
  Optional connection-pressure monitoring runs on the host every minute via a
  systemd timer. It counts instance-wide client connections (excluding itself),
  with two-sample 80% alarm/recovery and collection-failure transitions. Numeric
  events travel through the existing private backup bucket's S3 gateway path;
  the existing outside-VPC notifier posts to a separate Discord webhook. The
  host receives no webhook or database password. No custom CloudWatch metric,
  alarm, NAT Gateway or paid endpoint is added. This is sampled, best-effort
  monitoring; a stopped host/timer cannot report its own failure.
- **Optional database operating hours:** protected operator configuration owns a
  timezone-aware daily window. Terraform owns EventBridge Scheduler's discrete
  normal EC2 start/stop actions and the aligned monthly-review schedule. The
  schedule-only plan binds the existing instance ID from deployment outputs,
  without a Terraform dependency on host or launch-template reconciliation.
  EC2 schedules are created only after that binding exists; destructive and
  unrelated plan actions remain rejected. The configuration-only apply action
  stages schedule updates, aligns the host backup
  timer using the shared operating timezone, and publishes only public hours to
  `operating-hours.json` in the frontend bucket. This document is independent of
  application release snapshots. Sender
  reads it through a scoped S3 grant and skips expected off-hours work; browsers
  read it independently of the database to explain service failures. Time alone
  never blocks successful HTTP requests after a manual start. Temporary service
  failures preserve browser authentication and never replay ambiguous mutations.
  Worker releases receive the same schedule as backend-only `DB_OPERATING_HOURS`
  configuration; schedule application refuses a mismatched live Worker policy.
  The Worker registers HTTP handling without a startup database ping. A request
  without known availability probes with a default total five-second deadline;
  failed off-hours probes or observed connection failures are cached for a default five minutes,
  capped at entry into operating hours. Expiry starts no work until a request
  arrives. In-hours failures have no persistent failure cache. State and probe
  coalescing are per execution environment, so cold environments probe separately.
  A CSRF-protected explicit recovery action can bypass a cached failure at most
  once every 30 seconds per environment. Successful probes permit off-hours
  manual starts; query timeouts invalidate availability without assuming a full
  outage. Optional backend deployment settings configure the probe/connection
  timeout (1–10 seconds) and off-hours failure cache (1–3600 seconds), published
  only through Worker environment configuration. Request-pool pgx hooks retain
  independent five-second query/prepare bounds and observe failures without
  logging SQL or parameters.
  The request-pool adapter prevents transparent operation replay after driver
  connection errors, including prepared operations and writes with unknown outcomes.
  Legacy contextless store operations receive these operation deadlines; auth
  identity reads additionally propagate request cancellation through pool waits.
  These deadlines do not bound the complete multi-query HTTP request or cold
  startup. Bootstrap and Delivery pools retain their separate behavior.
  Scheduled failures are retained in a dedicated SQS dead-letter queue; readiness
  and in-hours Sender failures remain visible in operator output/Lambda logs.
- **Deployment owner:** `deployment/serverless/` owns the unified serverless
  implementation, its deployment sequencing, and its Terraform state.

The canonical operator guide is
[deployment/serverless/README.md](deployment/serverless/README.md). It owns
the detailed deployment, update, verification, resume, and destroy behavior.

## Retained Serverful Reference Code

The repository retains `deployment/serverful/` as archived implementation and
infrastructure reference code only. It is not a backup deployment path and
must not be used to provision, update, or destroy environments. All supported
deployments, including frontend publication, use `deployment/serverless/`.

Use [deployment/README.md](deployment/README.md) and
[deployment/serverless/README.md](deployment/serverless/README.md) for the
supported operator workflow.

## Application Boundaries

```text
frontend/src
  pages, components, contexts, hooks, API client
             |
             v
backend/internal/tracker
  application assembly and route groups
             |
             v
backend/services/<domain>
  HTTP handlers, request extraction/validation, domain operations, stores
             |
             v
PostgreSQL
```

- The frontend owns presentation, local form state, and user-facing feedback.
  It calls the backend through the shared API client; it must not be treated as
  the authorization or accounting boundary.
- The frontend's PWA worker may cache only public static shell assets. API,
  authentication, CSRF, and other credential-bearing requests remain
  network-only; offline mode never exposes cached expense or account data.
  The serverless publisher serves content-hashed `assets/` objects as shared
  immutable objects. It snapshots every other built file per release and serves
  the promoted live-root copies with `no-cache`. In particular, the generated
  `service-worker.js` must remain snapshot-managed; serving it with immutable
  caching can leave installed clients on a stale application shell and prevent
  update discovery. The application checks at registration, when returning to
  the foreground, and hourly while open. An update discovered during an open
  session stays pending: the user can update explicitly, or choose Later to hide
  the notice for that page session. Later checks keep the waiting worker current
  without interrupting the page. Before an explicit update, the app checks once
  more and waits within a bounded window for a newer worker to finish installing;
  an already installed waiting worker remains usable if that check fails. After
  all pages using the old worker close, the browser can activate the waiting
  worker for the next launch. Editing-flow and in-flight-mutation blockers
  prevent explicit updates while they are active. Cross-tab coordination
  persists only
  random tab IDs, blocker booleans, and short-lived timestamps/activation
  leases—never form values, account identifiers, tokens, routes, or error
  details. Stale tab state expires automatically. Any change to build output
  classification must update snapshot, restoration, and cache-header regression
  tests in the same change.
- `backend/internal/tracker` assembles the Gin application and its public,
  authenticated, and administrator route groups.
- `backend/services/` is organized by domain, including auth, users, groups,
  expenses, invitations, and administration. A domain's handlers own HTTP
  concerns; stores own persistence; multi-step business operations belong at
  the domain boundary rather than in the frontend.
- `backend/types` contains shared contracts and models. Domain-only types
  should stay close to their owning domain unless sharing is genuinely needed.

## Agent Runtime Boundary

`agent/cmd/agent` is the shared Agent executable. Its default mode exposes a
loopback-only HTTP/SSE interface with synthetic balance data and memory sessions.
Explicit `AGENT_MODE=local` instead
connects to a loopback Worker using a per-request access bearer JWT and unsigned
transport. Both modes use `internal/llm.NewGeminiFactory` for real Gemini inference;
`agent/config` loads and validates the required `GEMINI_API_KEY`, default/router
model profiles and model/tool/state/context/response ceilings. Settings changes
take effect after restart without rebuilding. Deterministic
model factories remain injected test fixtures. Client construction performs no
inference; chat execution makes provider calls.
Local mode additionally requires a dedicated Agent-state PostgreSQL connection.
The executable has no deployed chat route or browser-cookie authentication.
The existing backend remains the expense-data boundary.

The Agent HTTP implementation is separated into `api/routes`, `api/handlers`,
and `api/middleware`; `api/server.go` assembles these components and HTTP server
defaults. Handlers depend on consumer-owned interfaces and SDK-free contracts
in `agent/internal/models`, not on the concrete runtime or model/tool/storage
services. `agent/internal/credentials` carries credentials and filtering
secrets outside payloads without importing Worker clients or persistence.
`cmd/agent` is the composition root joining the HTTP API to the Agent runtime.
Runtime/application tests can run without HTTP; API contract tests use fake
services, with real runtime/Worker behavior covered by explicit integration tests.

`agent/internal/adapters/expenseapi` adapts domain tools to the backend Worker
HTTP API and independently resolves trusted actor identity, including signed transport.
It forwards a request-scoped access JWT in `X-Agent-Access-Token`, outside model
arguments and session state, with SigV4 in `Authorization`. A runtime assembled
with its authentication function validates the active actor before inference on
every run and scopes conversations by that actor. Runtime receives constructed
tools and optional tool-owned completion checks from the composition root; it
has no balance client or domain-data reads. Worker handlers in
`backend/services/agenttools` reuse existing account, membership, and balance
stores through the versioned DTOs in `internal/agentcontract`. They require the
configured Agent role from trusted Gateway IAM context and an exact route key,
then independently validate the access JWT and current account/group access.
Missing configuration/context and fallback routes fail closed. Balances retain
exact amount strings and original currencies. Local synthetic Gateway contexts
exercise these checks but do not establish deployed Gateway IAM enforcement.

Standalone Worker startup can explicitly select `AGENT_MODE=local`. Its separate
local adapter skips only IAM and retains JWT expiry, active-account, and group
authorization. `internal/localonly` constrains local adapters to literal loopback
listeners/endpoints, rejects remote peers, foreign hosts/origins and forwarded
requests, and forbids Lambda/release execution. Release-marked Workers also
reject local construction. The default Worker constructor used by Lambda never
selects this adapter from an environment variable and continues to require IAM.

`agent/internal/runtime/app.go` composes an ADK `engine.Engine`, a
`services/chat.Service` and a `services/conversation.Service`, retaining the
application's public chat/history entry points through explicit delegation.
The engine owns ADK construction, tool/callback wiring, skill metadata and
one-turn event processing/output projection/delegation logging. It owns no
identity resolver, recording repository, admission mutex or conversation tracker.
The chat service owns those application concerns, including per-turn budgets,
deadlines, recording finalization and cancellation/retry ordering, and calls
`engine.RunTurn` after authentication/admission. The composition root rejects
recording without explicitly supplied sessions and authentication before building
the engine, so ADK's memory default cannot silently replace durable wiring.
History receives repository and authenticated-owner/run-status callbacks from
the chat service, with no concrete dependency on either chat or engine.
Services do not import the HTTP API; child packages do not import the parent
runtime. Shared SDK-free skill metadata lives in `models`.
Owner/session identity is passed explicitly to ADK; memory and recorded turns
use the same start/execute/finish lifecycle. Tests live beside responsibilities;
full delegation, tool and recording flows and PostgreSQL tests use the public
App in `runtime/integration_tests`.
Bundled skill loading
and validation live in `runtime/skill`. FunctionTools live in
`tools/functiontool/updatestate` and `tools/functiontool/getbalance` and own their
instructions, response restrictions and completion checks. `tools/catalog.go`
registers these with the composition root. Runtime receives tool grants and ADK
callbacks through generic injected dependencies; it does not recognize concrete
tool names or import tool implementations, backend adapters or expense contracts.
`agent/internal/models` holds shared data contracts. `llm` groups Gemini
construction, configured model-role selection, turn budgets, model wrapping with limits
and recording, and response cleanup into five responsibility files. Shared
SDK-free `ModelProfile`, `ModelPolicy` and `LLMLimits` contracts live in `models`;
config owns their defaults and environment loading. Budget counters remain
per-turn state, with injected immutable ceilings. Shared budget errors come
from `models.ErrBudget`; `store/session` implements injected ADK
session and application recording interfaces. The `expense_agent` schema uses
three shared tables: sessions retain ownership and current state, agui_ref
maps external identities, and events retain JSONB data
for all skills. Explicit `event_type` filters separate canonical ADK history, execution
diagnostics and UI output. Authors and invocation
links remain explicit; native ADK event IDs stay in the JSON payload. Each append
creates a new database event ID without native-event deduplication. Database creation timestamps order
events with event IDs as tie-breakers, and replay cursors use stored event IDs.
Event insertion uses a timestamp lookup under the session lock rather
than updating a session counter;
read projections never replay diagnostics as model history or UI output.
Canonical history (`adk.event`) is reserved for its session writer; execution
recording rejects that type. Legacy resource-binding rows are ignored by history
and output readers; new tool calls no longer write resource fingerprints.
Event payloads have no schema-version column. Diagnostic snapshots keep optional
callId metadata inside their JSON envelope, including when oversized content is
omitted. Readers decode the payload selected by event_type and ignore additional
JSON fields; malformed required history still fails explicitly.
Sessions have a sole UUID `session_id` primary key generated by the runtime.
Events reference that UUID without copying app/owner metadata; repository reads
validate session ownership before loading events. Run/session foreign keys
prevent cross-session run links. `agui_ref` retains app/owner metadata for its
external-ID uniqueness constraint and enforces consistency with sessions.
`agui_ref` maps owner/app-scoped UI threads and runs to internal session and run
UUIDs. Thread anchors are retained after deletion; run mappings are committed
with lifecycle start events. Both fixture and persistent modes pass runtime-owned session
UUIDs to ADK, while transport output/history continue to use external IDs.
Its scoped login has no
expense-table access or schema-DDL permission. Agent-owned migrations live in
`agent/cmd/db-bootstrap/migrations`. The explicit local `agent/cmd/db-bootstrap`
operator command passes its embedded migrations to `agent/internal/databasebootstrap`,
which applies them before reconciling the restricted runtime role and grants,
independently of backend bootstrap. Their version table is
`public.expense_agent_schema_migrations`, outside runtime table
grants. Local operator role provisioning is explicit and separate from request
startup; migrations never run on requests.
Only preflight-authenticated local mode uses this store; synthetic fixture mode
continues to use memory. Startup never silently falls back from DB to memory.

The MVP uses one runtime process. In-memory guards reject concurrent turns and
repeat message/UI-run IDs within that process. No dedicated runs table,
database execution-admission policy, lease or heartbeat is used. Execution
summaries are lifecycle events; missing terminal evidence is reported as unknown
when no local turn is active. Persistent sessions/history/mappings survive idle
gaps and restarts, independently of the process-local resend guard. Restart-safe
deduplication and multi-instance coordination are deferred; history/recovery
reads never automatically repeat model or tool calls. Sessions have no automatic
TTL purge. Owner deletion stores a UTC soft-delete timestamp and a process-local
output gate coordinates emission with deletion in the active runtime.
Authenticated owners retain their historical conversation snapshots after domain
data or group access changes. History reads do not fetch current domain data.
Fresh domain facts come through tools, with backend authorization on each call;
stored context is never proof of current access or current balances.

Restricted DB diagnostics include bounded credential-sanitized model requests,
provider responses/reasoning summaries, tool inputs/results and execution metadata.
Required thought signatures retain their exact part association in protected
history. Available provider reasoning is not presented as a full hidden reasoning
trace. Normal history/SSE expose only user messages, projected output and metadata;
credentials and diagnostic content are excluded from ordinary logs. Payload limits
explicitly mark omitted diagnostic content; required history/signatures fail
closed when oversized rather than silently truncating execution state.

`agent/internal/runtime` discovers bundled `agent/skills/` at startup and assembles
one ADK Chat orchestrator with Task leaf agents. The orchestrator receives leaf
descriptions through ADK delegation tools; unfinished tasks can span user turns,
and completed tasks return control through `finish_task`. Skills provide behavior
and custom metadata for type, model role (`default` or `router`), and requested tool names. Go code
owns mode assignment, supported types, tool construction, grant validation,
and execution limits. The runtime validates requested names against injected
tools; domain completion rules belong to the tool layer. Only bundled release assets are discovered;
request data cannot create agents or grant tools. Typed FunctionTools use injected
backend-client dependencies rather than access expense tables or calculate
balances. The session-only `update_state` tool applies generic JSON set/unset
changes inside `agent_context` using ADK state deltas and the injected persistence
service. Skills choose the keys; state is bounded, credential-filtered and exposed
as untrusted context. The orchestrator can receive session utilities while
remaining unable to read financial data directly. Resource selectors remain subject to backend actor authorization on
every call. `agent/internal/api` projects visible output to minimal
AG-UI events without exposing ADK state or model reasoning. Model, tool, skill,
and session-service dependencies are replaceable. See the
[Agent operator guide](agent/README.md) for the implemented contracts and limits.

## Frontend Browser Compatibility

Browser behavior is part of the frontend quality boundary. For every frontend
change, assess whether its behavior can vary by browser or platform. When it
can, retain focused automated coverage and manually verify the affected flow
in Safari before release: iOS Safari for mobile behavior and macOS Safari when
the desktop interaction differs.

This includes, but is not limited to, custom controls, forms, focus and blur,
touch and gestures, software-keyboard behavior, viewport and safe-area layout,
scrolling, date/number/locale formatting, media or file APIs, PWA behavior,
and CSS features with browser-dependent rendering. Chromium verification alone
is not sufficient for such changes. Verify the user-visible behavior, not only
that the page renders: opening and dismissal, selection and submission,
keyboard and touch operation, navigation, state updates, and responsive
layout as applicable.

Automated WebKit coverage does not replace the required manual Safari check.

## Authentication and Authorization

- Local password and Google sign-in create application sessions using access
  and refresh tokens. Browser clients use cookie-based authentication; the
  backend also supports bearer-token extraction where required by its request
  boundary.
- PostgreSQL stores only refresh-token hashes. Rotation atomically consumes a
  predecessor and creates one successor in the same token family; verified
  reuse revokes that family, while unrelated sessions remain active.
- Invitation links carry an opaque one-time secret only in their URL fragment.
  The browser exchanges it in a CSRF-protected request for a short-lived,
  HttpOnly registration-session cookie; PostgreSQL retains hashes of both the
  invitation secret and temporary registration session, never their raw values.
- Protected routes derive the authenticated actor from the access token. The
  request body is not authority for a user, group, or expense relationship.
- Authorization belongs in backend domain handling and uses persisted resource
  and group relationships. Frontend route guards improve navigation only; they
  do not grant access.
- State-changing browser requests are protected by the backend's CSRF and
  trusted-origin policy.

See the auth and middleware packages under `backend/services/` for the
implemented request flow. A generated OpenAPI contract is not yet the maintained
source of truth. For current HTTP behavior, inspect route assembly in
`backend/internal/tracker`, domain handlers and tests in `backend/services/`,
shared types in `backend/types`, and their consumers in `frontend/src/types`
and `frontend/src/lib/api.ts`. Do not duplicate endpoint details here.

## Expense Domain Model and Invariants

- A group contains members and expenses. An expense has descriptive and
  monetary data, may have item rows, and has ledger rows that describe who
  lent and borrowed each share.
- Group archival is a reversible, creator-only lifecycle transition. Archive
  locks the same group row as accounting mutations and requires no unsettled,
  non-deleted expenses or current unsettled balances in any original currency.
  Archived groups reject ordinary mutations while current members retain
  historical reads, including supported monthly reviews. Publication and
  notification delivery exclude archived groups; restoration re-enables normal
  operations without deleting or recreating accounting history.
- Home archive suggestions are a read-only server projection for group creators.
  They apply to fully settled trip/event groups after 90 days without expense or
  settlement activity, across all original currencies. Personal net balances do
  not establish archive eligibility; the archive transaction rechecks current
  accounting state before changing the lifecycle.
- Confirmed expense items are ordered by a stable zero-based position. Their
  description and line total are authoritative; quantity, unit, and unit price
  are optional supporting values. Item totals, less any separate pre-tax
  receipt discount, must equal the printed subtotal at the currency's
  configured precision. OCR confidence, provider metadata, and unconfirmed
  suggestions never enter this durable item contract.
- Confirmed receipt discounts and loyalty redemptions are optional. Subtotal
  and tax/fees/tip retain the printed amounts. Their sum less a separately
  applied post-tax discount is the purchase total. A discount marked as
  included is already reflected in those amounts. The purchase total less
  loyalty redemption equals the stored out-of-pocket total used for spending
  and allocation. Full redemption permits a zero total. Ordinary expenses
  require a positive total.
- An expense may classify its final total across 2–20 ordered, distinct expense
  types. Exact positive category amounts include tax/fees and must sum to the
  expense total at its currency precision. The rows share the expense mutation
  transaction; they do not change participant allocations or create payments.
  Expenses without category rows use their parent type and full total through
  the effective-category view. The parent type of a split expense is only the
  first row's compatibility projection. Category reports use effective amounts;
  total/payer counts and amounts continue to use one parent expense. Updates
  must explicitly preserve or remove an existing breakdown.
- Each expense stores one canonical allocation mode and one allocation row per
  selected participant. The allocation rows preserve user-entered source values
  for equal, exact-amount, percentage, and equal-plus-adjustment modes; selected
  zero-value participants remain explicit rows rather than being inferred from
  ledger amounts.
- Balances are derived from unsettled, non-deleted expense ledgers. Expense
  creation, editing, deletion, and settlement are accounting-affecting
  operations and must keep their related writes consistent. They serialize on
  the active group and commit expense, balance, and balance-ledger changes in one
  transaction. Any active member may settle the whole group, while only a
  current balance's sender or receiver may settle that individual balance;
  inactive groups and outdated balance history are not mutable settlement
  targets. Ambiguous outcomes are reconciled from authoritative unsettled
  ledgers and current balances; see the
  [settlement recovery procedure](backend/services/expense/SETTLEMENT_RECOVERY.md).
- Expenses, ledgers, and balances carry their original currency. Balance
  rebuilding and reconciliation partition accounting by currency, so debts in
  different currencies are never netted or linked together in persisted state.
  A group's normalized currency settings determine which currencies new
  expenses may use; currencies with historical expenses or current balances
  remain retained even after being disabled.
- The settlement preview is a derived display projection. The backend converts
  each current balance with the group's user-saved exact-decimal rate, rounds
  that contribution to the preview currency's minor unit, and only then
  aggregates it. Missing rates make the aggregate explicitly unavailable.
  Provider recommendations are fetched on demand by the browser directly from
  the public Frankfurter API without credentials or application identifiers.
  They are untrusted, ephemeral UI inputs and are never persisted or applied
  until a member copies and saves one; backend validation remains authoritative
  for saved rates. Settlement
  continues to act on original-currency balances.
- The backend, not the browser, is responsible for validating trusted actor
  identity, resource membership, currency and amount rules, and the final
  consistency of split amounts and derived balances. Create and update requests
  submit the allocation configuration, while the backend deterministically
  derives final ledger shares using the currency precision and stable
  participant ordering. Allocation parsing, validation, and ledger derivation
  live in `backend/services/expense/allocation`; HTTP routes coordinate the
  request and persistence boundaries. Allocation, ledger reconciliation, and
  balance updates share the expense mutation transaction.
- Soft deletion removes an expense from normal balance and list calculations
  while retaining its item rows for the same lifecycle as the owning expense.
  It is not the same as a permanent purge. A physical expense deletion removes
  its item rows through the database foreign key's cascading delete.
- An expense occurrence is a calendar day, stored as `expense.occurred_on
  DATE` and exchanged as `occurredOn` in strict `YYYY-MM-DD` form. Browser
  code must retain and format its numeric components directly rather than
  parsing it as a JavaScript `Date` or treating it as midnight in a time zone.
- Audit, expiry, and revocation values are instants. Non-user temporal columns
  use PostgreSQL `TIMESTAMPTZ`; backend writes and API values are normalized
  to UTC. The users table retains its existing timestamp contract.
- During the occurrence-date compatibility window, expense responses retain
  legacy `expenseTime`, and legacy null `occurred_on` rows derive a read
  fallback from the UTC day of that value. New clients use `occurredOn` as the
  sole occurrence-date source; legacy fields are removed only in a later
  contract cleanup.
- Dates and timestamps, exact monetary representation, mutation atomicity,
  idempotency, and audit history are cross-cutting correctness boundaries.
  They must be changed deliberately with schema, API, and frontend behavior
  kept compatible.

This is an ownership map, not an API specification. When a change alters a
domain rule, update its domain tests and affected request/response types and
consumers together. Once a maintained API specification is introduced, update
it in the same change. Update this document when the architectural boundary
changes; establishing a contract-generation system is a separate change.

## Configuration, Secrets, and Operations

- Human-edited deployment configuration and credentials stay outside version
  control. The serverless deployer creates protected temporary projections
  rather than storing runtime secrets in Terraform state or repository files.
- Runtime configuration, database credentials, signing keys, invitation
  secrets, cookies, and external-provider credentials must never be added to
  source code, public documentation, logs, or client-side storage.
- Request-serving release binaries validate their complete security-relevant
  configuration before constructing a database connection. The serverless
  Worker is compiled with an authoritative release marker; deployment-time
  checks remain defense in depth rather than the application security boundary.
- PostgreSQL is durable state. The supported deployment uses daily encrypted
  logical PostgreSQL dumps in a private S3 bucket with bounded retention and a
  separate, on-demand isolated restore verification. This is backup and
  recovery coverage, not high availability or failover.

Refer to the relevant deployment guide for configuration ownership and
operational procedures. Do not copy secret-bearing examples or environment
values into this document.

## Keeping This Document Current

Update `ARCHITECTURE.md` in the same change when any of these change:

- the supported deployment topology;
- public request-routing, authentication, authorization, or data trust
  boundaries;
- a domain's ownership or persistence model;
- the source-of-truth location for deployment or operational documentation.

Keep it concise. Link to canonical detailed documentation instead of repeating
commands, environment settings, resource identifiers, or implementation
history.
