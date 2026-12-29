# Anthroprime Journey

One page per person: ATS stage, ECOD tests and LMS courses together, with insights.

- **Candidates** sign in with their ID and see only their own journey.
- **Admins** sign in with an allowed Gmail, see everyone, and open anyone.

## Where the information comes from

| Information | Source | How it arrives |
|---|---|---|
| Tests, scores, gaps | ECOD | Read live through a private, read-only feed |
| Courses, lessons, quiz scores | LMS | Read live through a private, read-only feed |
| Anthro ID, name, stage, company | ATS | Entered in Settings: one person at a time, or a pasted list |

People with an ECOD record appear without any ATS list. An ATS row joins an ECOD record when both have the same, unique email, or when an admin links them. A matching name is only suggested.

## Signing in

| Who | Uses |
|---|---|
| Candidate with an ECOD or LMS login | The same username or email and password |
| Candidate without one | Their Anthro ID and a password they choose from a one-time link. An admin creates the link on their page and sends it |
| Admin | Google, with a Gmail on the admin list in Settings |

Claude does not let other websites sign people in or see who an artifact is shared with. So the admin list is kept here: use the Gmail addresses that can open the ATS, and remove someone here when they lose ATS access.

## Put it online

Do these in order. Steps 1 to 3 need the same `JOURNEY_SERVICE_KEY`, which you make once:

```
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

1. **ECOD:** merge `setup/ecod-journey-feed.patch`, add `JOURNEY_SERVICE_KEY` to its Netlify environment, redeploy.
2. **LMS:** merge `setup/lms-journey-feed.patch`, add `JOURNEY_SERVICE_KEY`, redeploy.
3. **This site:** put this folder in its own repository, import it in Netlify, and add:

   | Variable | Value |
   |---|---|
   | `APP_ORIGIN` | The address of this site, such as `https://journey.anthroprime.com` |
   | `ECOD_URL` | `https://ecod.anthroprime.com` |
   | `LMS_URL` | The address of the LMS |
   | `JOURNEY_SERVICE_KEY` | The shared key |
   | `JOURNEY_SESSION_KEY` | A second, different 64-character key made with the same command |
   | `ADMIN_EMAILS` | Your Gmail. Add the others later in Settings |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 4 |

4. **Google:** in Google Cloud Console, create an OAuth client of type *Web application* with the redirect address `<APP_ORIGIN>/api/google/callback`. Copy its ID and secret into step 3. While the consent screen is in testing mode, only the test users listed there can sign in.
5. **ATS list:** in Settings, add the people who matter now. Optional: send [setup/ATS-REQUEST.md](setup/ATS-REQUEST.md) to the owner of the ATS, for a link on each candidate and a way to copy the full list.

## Who sees what

Candidates never receive these: profile score, company, the steps before screening, exam integrity notes, admin-only insights, or anyone else's data. "Rejected" in the ATS is shown to the candidate as "Closed". The list of fields a candidate may receive is `forCandidate()` in `src/journey.mjs`.

Phone numbers and notes in a pasted list are dropped and never stored.

## Run it on this computer

Node 24. Copy `.env.example` to `.env`, fill it in, then `npm start`. `DEV_ADMIN=1` adds an admin button without Google, and only works on this computer. `npm test` runs the tests.
