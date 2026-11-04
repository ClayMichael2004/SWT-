# SubTrack & WarrantyVault (SWT)

An offline-first, security-focused backend and mobile application for tracking recurring financial subscriptions and hardware/product warranties in a unified dashboard. Built with a Go backend running Clean Architecture and React Native for mobile clients.

---

## 1. System Architecture & Tech Stack

```
┌────────────────────────────────────────────────────────┐
│            Mobile Client (React Native)                │
│   - Offline SQLite Cache (WatermelonDB / TanStack)    │
│   - Secure Keystore / EncryptedSharedPreferences      │
└───────────────────────────┬────────────────────────────┘
                            │ HTTPS / TLS (mTLS in prod)
                            │ Bearer JWT (15-min TTL)
┌───────────────────────────▼────────────────────────────┐
│                  Go API Gateway Layer                  │
│   - Gin Web Framework (RESTful Routing)                │
│   - Rate Limiting (Token Bucket per IP/UserID)         │
│   - Security Middleware (JWT Validator, CORS, HSTS)    │
└───────────────────────────┬────────────────────────────┘
                            │ In-memory Dependency Injection
┌───────────────────────────▼────────────────────────────┐
│               Service & Business Logic                 │
│   - Argon2id Password Hashing Engine                   │
│   - Refresh Token Rotation & Revocation Handler        │
│   - Recurrence Calculation & Renewal Workers           │
└───────────────────────────┬────────────────────────────┘
                            │ Compiled type-safe queries
┌───────────────────────────▼────────────────────────────┐
│           Data Layer (PostgreSQL + pgx/v5)             │
│   - sqlc compiled query engine (zero reflection)       │
│   - Connection pooling (pgxpool)                       │
│   - Row-level tenant isolation (all queries scoped)    │
└────────────────────────────────────────────────────────┘
```

### Core Technologies
- **Backend:** Go (1.24+), Gin Web Framework, `pgx/v5` connection pool (`pgxpool`).
- **Code Generation:** `sqlc` (compiles type-checked SQL directly into Go models and methods; zero runtime ORM overhead).
- **Database:** PostgreSQL 16 (strict relational constraints, custom enums, indexed foreign keys).
- **Security & Crypto:**
  - Password hashing: Argon2id (time=1, memory=64MB, threads=4, keyLen=32).
  - Authentication: HMAC-SHA256 JWT (15-minute access lifetime) paired with high-entropy cryptographic refresh tokens (7-day lifetime) with single-use rotation (RTR) and token theft detection.
  - Multi-tenant isolation: Compound predicate matching (`WHERE id = $1 AND user_id = $2`) preventing IDOR.
- **Storage:** Presigned S3/Cloudflare R2 direct uploads for receipts and warranty documents.
- **Worker:** Daily lookahead recurrence worker and notification dispatcher.

---

## 2. API Interface Contract (v1)

### Authentication
- `POST /api/v1/auth/register` — Register a new user account.
- `POST /api/v1/auth/login` — Authenticate credentials, returns access JWT + rotating refresh token.
- `POST /api/v1/auth/refresh` — Rotate refresh token, generate fresh access token. Replaying an already rotated token triggers immediate family revocation.

### Subscriptions
- `GET /api/v1/subscriptions` — Retrieve list of active and inactive subscriptions.
- `POST /api/v1/subscriptions` — Add a recurring subscription.
- `GET /api/v1/subscriptions/summary` — Aggregate multi-currency monthly burn rate and active totals.
- `GET /api/v1/subscriptions/:id` — Fetch single subscription details.
- `PATCH /api/v1/subscriptions/:id` — Update cycle, price, or active status.
- `DELETE /api/v1/subscriptions/:id` — Remove subscription record.

### Warranties
- `GET /api/v1/warranties` — List registered product warranties ordered by nearest expiry.
- `POST /api/v1/warranties` — Create warranty record.
- `POST /api/v1/warranties/presigned-upload` — Generate 5-minute direct PUT upload URL for receipt images.
- `GET /api/v1/warranties/:id` — Fetch warranty details and receipt access.
- `PATCH /api/v1/warranties/:id` — Update warranty information.
- `DELETE /api/v1/warranties/:id` — Delete warranty and associated storage object.

---

## 3. Getting Started

### Prerequisites
- Go 1.23+ or 1.24+
- Docker & Docker Compose
- `sqlc` (`go install github.com/sqlc-dev/sqlc/cmd/sqlc@latest`)

### Database Setup
Start the local PostgreSQL container:
```bash
docker compose up -d postgres
```

### Running Migrations
```bash
docker exec -i tracker_postgres psql -U postgres -d tracker_db < db/migrations/000001_init_schema.up.sql
```

### Running Tests
Execute all unit tests with the race detector enabled:
```bash
make test
# or
go test -v -race ./...
```

### Running the API Server
```bash
make run
# or
DATABASE_URL="postgres://postgres:postgres@localhost:5433/tracker_db?sslmode=disable" go run backend/cmd/api/main.go
```

### Health Check
```bash
curl http://localhost:8080/healthz
```

---

## 4. Docker Build
To build the production multi-stage scratch/alpine image:
```bash
make docker-build
```
