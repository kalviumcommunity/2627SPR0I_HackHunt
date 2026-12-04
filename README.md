# HackHunt – Find the Right Hackathon Before the Deadline

## Getting Started

HackHunt is a centralized platform that helps students discover hackathons and student opportunities before their deadlines. See [Run locally with Docker Compose](#run-locally-with-docker-compose) for setup instructions.

# HackHunt
### Find the right hackathon before the deadline.

## 1. Problem Statement

Students often learn about suitable hackathons after registration deadlines have passed because information is scattered across messages and different platforms. HackHunt solves this problem by providing a centralized, curated opportunity board where coordinators can add hackathon details, including official links, eligibility criteria, deadlines, and last-checked dates. Students can browse and filter current opportunities to find relevant hackathons before it is too late. Listings are stored persistently so that records remain available after application restarts.

The platform does not require automated scraping or personalized AI recommendations.

The service-baseline action uses the existing coordinator workflow from the [product requirements](docs/PRD.md): after verifying an opportunity on its official site, the coordinator re-checks its listing. The existing last-checked date is updated in PostgreSQL, and each successful re-check is recorded durably in the same database.

## 2. Team Details

- **Team Number:** 01
- **Sprint Focus:** DevOps

### Team Members
- Issac Antony
- Sera Shine

## 3. Tech Stack

- **Frontend:** React
- **Backend:** Node.js and Express.js
- **Database:** PostgreSQL
- **Containerization:** Docker
- **CI/CD:** GitHub Actions
- **Deployment:** Render

## 4. Features

### Student Features
- View current hackathon and opportunity listings.
- Search and filter opportunities by mode, type, and deadline.
- Sort opportunities by nearest deadline.
- View official links, eligibility requirements, deadlines, and last-checked dates.
- Identify opportunities closing soon or containing stale information.
- Open official opportunity links.
- Create a student account and sign in securely.

### Coordinator Features
- Log in to manage opportunities.
- Add, edit, delete, and archive listings.
- Re-check opportunity details and update the last-checked date.
- Validate required fields before saving changes.

### Data and DevOps
- Store opportunity records and coordinator re-check history persistently in PostgreSQL so they survive app restarts.
- Store student accounts in PostgreSQL with bcrypt-hashed passwords.
- Build and run the existing application with Docker Compose.
- Automate testing and builds using GitHub Actions.
- Deploy the application using Render.
- Keep environment-specific configuration separate from the Docker image.

## 5. Environment-Specific Configuration

HackHunt uses the same Docker image for different environments. Environment-specific values are supplied at runtime, so changing from local development to the hosted environment does not require rebuilding the application image.

### Configuration Files

| File | Purpose |
|---|---|
| `.env.local.example` | Template for local development configuration |
| `.env.demo.example` | Template for hosted/demo environment configuration |
| `.env.local` | Private local configuration; not committed |
| `.env.demo` | Private demo configuration; not committed |
| `backend/.env.example` | Template for running the backend directly |

The example files contain placeholders only. Copy the relevant example file and provide the actual values in the resulting private environment file. Never commit real passwords, tokens, hashes, or database URLs.

### Environment Variables

| Variable | Purpose |
|---|---|
| `PORT` | Port used by the API |
| `NODE_ENV` | Application environment, such as development or production |
| `DATABASE_URL` | PostgreSQL connection URL |
| `POSTGRES_DB` | PostgreSQL database name |
| `POSTGRES_USER` | PostgreSQL username |
| `POSTGRES_PASSWORD` | PostgreSQL password |
| `COORDINATOR_USERNAME` | Coordinator login username |
| `COORDINATOR_PASSWORD_HASH` | Bcrypt hash of the coordinator password |
| `COORDINATOR_JWT_SECRET` | Secret used to sign authentication tokens |
| `COORDINATOR_SIGNUP_CODE` | Private code required for coordinator self-registration |

### Local Configuration

For local development, copy `.env.local.example` to `.env.local` and fill in the local configuration values.

```powershell
Copy-Item .env.local.example .env.local
```

### Hosted/Demo Configuration

For the hosted environment, `.env.demo.example` provides the configuration template. The actual hosted values are supplied through the deployment platform's environment-variable settings.

For the Render deployment, configure the required variables in the service's Environment settings. Use the hosted PostgreSQL connection URL for `DATABASE_URL`.

Do not commit the actual hosted environment values or share them in screenshots or recordings.

### Switching Environments

The Docker image is built and published once. To switch environments, supply the appropriate environment configuration at runtime.

The local environment uses `.env.local`. The hosted environment uses the variables configured in Render.

The application image does not need to be rebuilt just to change environment variables or database connection details.

## 6. Run Locally with Docker Compose

### Prerequisites

- Docker Desktop with its engine running.

### Configure

From the repository root, create the ignored Compose environment file:

```powershell
Copy-Item .env.local.example .env.local
```

Set a local PostgreSQL password in `POSTGRES_PASSWORD` and the matching `DATABASE_URL`. Set a coordinator username, password hash, and long random `COORDINATOR_JWT_SECRET`.
Set `COORDINATOR_SIGNUP_CODE` to a separate, strong random value in the ignored `.env.local` file. Share this code privately with authorized coordinators only; never put the real code in a tracked file or share it publicly. For Render, configure the same variable privately in the service's Environment settings.

Generate a password hash from the backend folder:

```powershell
cd backend
npm run hash-password -- "your-coordinator-password"
cd ..
```

Copy the printed hash into `COORDINATOR_PASSWORD_HASH` in the root `.env.local`, keeping it single-quoted so Compose does not expand the `$` characters in the hash. The example values are for local setup only; do not commit `.env.local`.

### Install, migrate, and start

The Docker Compose configuration starts both services:

- **app:** The HackHunt Node.js API, available on port `5000` by default.
- **postgres:** The PostgreSQL database.

Compose reads configuration values, including `PORT`, `DATABASE_URL`, and PostgreSQL credentials, from `.env.local`. The API connects to PostgreSQL using the Compose service hostname `postgres`.

Database records are persisted in the `postgres_data` named volume, so they remain available even after containers are stopped or recreated.

From the repository root, run:

```powershell
docker compose --env-file .env.local up -d --build
```

This command builds and starts both the API and PostgreSQL services.

To apply database migrations:

```powershell
docker compose --env-file .env.local exec app npm run db:migrate
```

The app also applies this idempotent migration automatically at startup.

To seed the opportunity board:

```powershell
docker compose --env-file .env.local exec app npm run seed
```

The API health endpoint is available at:

```text
http://localhost:5000/health
```

The opportunities endpoint is available at:

```text
http://localhost:5000/api/opportunities
```

To install backend dependencies outside Docker, run:

```powershell
npm ci --prefix backend
```

For that mode, configure `DATABASE_URL` in `backend/.env` with `localhost` as the database host; PostgreSQL must already be running. Start the database from the repository root with:

```powershell
docker compose --env-file .env.local up -d postgres
```

Docker Desktop must be running, and the root `.env.local` must be configured as described above. The Compose service hostname `postgres` is only for connections from containers, not from Node running directly on Windows.

To stop the containers without deleting persistent database records, run:

```powershell
docker compose --env-file .env.local down
```

Do not add `-v` if you want to preserve the `postgres_data` volume.

### Student accounts

The app applies the users-table migration automatically at startup. Student signup stores a bcrypt hash in PostgreSQL, rejects duplicate email addresses, and redirects to student sign-in after registration. Sign-in sets an HTTP-only `studentToken` cookie. Student auth uses the existing `COORDINATOR_JWT_SECRET`; no additional secret is required.

The signup page provides separate Student and Coordinator options. Coordinator signup requires `COORDINATOR_SIGNUP_CODE`; the server checks it before saving the account and assigns the coordinator role. Student signup always assigns the student role. Share the signup code privately with authorized coordinators only. Coordinators created through signup use the existing coordinator sign-in page with their email and password. Existing environment-provisioned coordinator username/password login remains supported.

```http
POST /api/signup
Content-Type: application/json

{"fullName":"Ada Lovelace","email":"ada@example.com","password":"choose-a-password"}
```

```http
POST /api/student/login
Content-Type: application/json

{"email":"ada@example.com","password":"choose-a-password"}
```

### Coordinator re-check API

The existing coordinator-authenticated endpoint performs the incident-related business action:

```http
PUT /api/admin/opportunities/:id/recheck
```

It updates `lastChecked` in PostgreSQL and inserts the opportunity ID, checked date, and event timestamp into the `opportunity_rechecks` table. Invalid IDs return `400`, missing opportunities return `404`, unauthenticated callers return `401`, and PostgreSQL persistence failures return `503`.

Example (after setting up a coordinator account and replacing the ID with an opportunity ID). The login file is written as UTF-8 without a BOM before `curl.exe` sends it:

```powershell
$loginFile = Join-Path $env:TEMP 'hackhunt-login.json'
[System.IO.File]::WriteAllText($loginFile, '{"username":"coordinator","password":"your-coordinator-password"}', [System.Text.UTF8Encoding]::new($false))
curl.exe -c cookies.txt -H 'Content-Type: application/json' --data-binary "@$loginFile" http://localhost:5000/api/login
curl.exe -b cookies.txt http://localhost:5000/api/admin/opportunities
curl.exe -i -b cookies.txt -X PUT http://localhost:5000/api/admin/opportunities/0123456789abcdef01234567/recheck
```

Example successful response:

```json
{
  "_id": "0123456789abcdef01234567",
  "title": "Student Hackathon",
  "organizer": "Example University",
  "officialUrl": "https://example.edu/hackathon",
  "type": "hackathon",
  "mode": "online",
  "eligibilityNotes": "Open to all students",
  "deadline": "2027-01-01T00:00:00.000Z",
  "lastChecked": "2026-11-18T00:00:00.000Z",
  "status": "active"
}
```

Run the backend tests against the Compose PostgreSQL test database in PowerShell:

```powershell
docker compose --env-file .env.local exec postgres createdb -U hackhunt hackhunt_test
$env:TEST_DATABASE_URL = "postgresql://hackhunt:your-local-password@127.0.0.1:5432/hackhunt_test"
npm test --prefix backend
Remove-Item Env:TEST_DATABASE_URL
```

Without `TEST_DATABASE_URL`, the tests run against an in-memory PostgreSQL instance. The helper only accepts a database name ending in `_test`.

To start the existing frontend, run `npm install --prefix frontend` and then `npm run dev --prefix frontend` from the repository root.

To confirm PostgreSQL history, run:

```powershell
docker compose --env-file .env.local exec postgres psql -U hackhunt -d hackhunt -c "SELECT opportunity_id, last_checked, rechecked_at FROM opportunity_rechecks ORDER BY id DESC LIMIT 5;"
```

To verify data survives an app restart, run:

```powershell
docker compose --env-file .env.local restart app
```

Then repeat the API request or SQL query.

To stop the containers without deleting persistent records, run `docker compose --env-file .env.local down` (do not add `-v`).

## Database outage handling and secret check

To simulate a local PostgreSQL outage while keeping the API running, stop only the local Compose database service:

```powershell
docker compose --env-file .env.local stop postgres
```

Database-backed API requests return HTTP `503` with the generic message `Service temporarily unavailable. Please try again later.` The server log contains a redacted diagnostic, for example:

```text
[ERROR] dependency=PostgreSQL failure=connection_refused environment=local
```

Restore local PostgreSQL after the test with `docker compose --env-file .env.local start postgres`. Do not use the outage procedure with a configuration pointing to the hosted/demo database.

Run the staged-file secret check before committing:

```powershell
npm run check:secrets --prefix backend
```

To run it automatically as a Git pre-commit hook, configure the repository hooks directory once:

```powershell
git config core.hooksPath .githooks
```

The check uses pattern matching and cannot identify every possible secret. Encoded, obfuscated, dynamically assembled, or unusual secrets may bypass it, and it may produce false positives. It is not a replacement for dedicated secret scanning or proper secret management.

## 7. Demo Link

**Live Demo:** [https://hackhunt-frontend-ml1q.onrender.com/]

The demo should demonstrate:

1. A student searching and filtering current opportunities.
2. A coordinator logging in and adding an opportunity.
3. The new listing appearing on the student board.
4. The listing remaining available after an application restart.

## 8. Project Board

**Project Board:** [Project Board URL]

The project board tracks development tasks, team responsibilities, testing, deployment, and documentation.

## 9. Scope and Limitations

HackHunt focuses on manually curated hackathon opportunities. Automated scraping, personalized AI recommendations, email or SMS alerts, in-app registration for listed opportunities, and a separate mobile application are outside the scope of this sprint.

## 10. Screenshots

Screenshots of the application are provided below to demonstrate its interface and main workflows.

1. Signup Page

<img width="1917" height="949" alt="image" src="https://github.com/user-attachments/assets/f1c8a9f0-0934-4ff6-a967-edc00328cef2" />



2. Student Signup

<img width="1918" height="951" alt="image" src="https://github.com/user-attachments/assets/afd9aef6-b41f-47f8-b908-e738bbc1998b" />



3. Coordinator Signup

<img width="1917" height="945" alt="image" src="https://github.com/user-attachments/assets/ca617f35-0109-4f5c-89ad-5cd2d55f1ca5" />


4. Student Opportunity Board

<img width="934" height="440" alt="image" src="https://github.com/user-attachments/assets/b739eb14-ce19-462b-b71e-59469bd5d885" />


5. Opportunity Details

<img width="934" height="440" alt="image" src="https://github.com/user-attachments/assets/68695224-cf83-46f4-a2f0-7cc32ea3e4c6" />


6. Coordinator Dashboard

<img width="1864" height="859" alt="image" src="https://github.com/user-attachments/assets/fb60b494-5bb4-4cc6-a229-694af341d64d" />

