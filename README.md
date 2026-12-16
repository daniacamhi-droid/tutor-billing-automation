# Tutor billing automation

Monthly billing for a private English tutor, built with Google Calendar, Google Sheets, Apps Script, Make, Grow (Israeli payment links) and Gmail.

The tutor used to count lessons by hand at the end of every month, work out who missed what, and message each parent separately. Now the tutor only keeps the calendar up to date. Everything else runs on its own.

## How it works

```mermaid
flowchart LR
    A[Google Calendar<br/>lessons + $ absences] -->|1st of the month| B[Apps Script<br/>builds the billing tab]
    B --> C[Google Sheet<br/>Billing &lt;Month&gt;]
    C --> D[Make: group rows<br/>by parent]
    D -->|pays by Grow| E[Grow<br/>payment link]
    E --> F[Gmail<br/>link to parent]
    F --> G[Sheet: link +<br/>email sent at]
    D -->|other method| H[Sheet: Alternative method]
    E -. payment completed .-> I[Make webhook<br/>marks row Paid]
    G -->|daily at 10:00| J{Unpaid after 24h?}
    J -->|yes| K[Gmail follow-up<br/>+ follow-up sent at]
```

1. **The calendar is the source of truth.** Each lesson event starts with `Private` or `Group`. Its description lists one line per kid: `Noam (Maya Levi)`.
2. **Absences are one character.** If a kid misses a lesson, the tutor adds `$` to that kid's line from her phone (`$ Noam (Maya Levi)`). The missed lesson is credited the following month.
3. **Apps Script runs early on the 1st (05:00).** `calRunThisMonth` counts this month's lessons and last month's `$` marks for every kid. It then creates a `Billing <Month YYYY>` tab from the template, with the price per lesson and the parent's email. The sheet formulas work out lessons to bill and the amount.
4. **Make scenario 1** (`make/1-monthly-billing-grow-gmail`) runs on the 1st at 10:00. It reads the new tab and groups siblings under one parent (one payment per family). For Grow payers it creates a single Grow payment link for the total, emails it to the parent with Gmail, and writes the link and the time it was sent back to the sheet. Families paying another way are marked `Alternative method`.
5. **Make scenario 3** (`make/3-mark-paid-grow-webhook`) listens for Grow's payment notification and marks the parent's row `Paid`.
6. **Make scenario 2** (`make/2-unpaid-followup-24h`) runs once a day at 10:00. It finds rows that got a link more than 24 hours ago, aren't paid and haven't had a follow-up yet. It sends one reminder email and records when it was sent.

## Design decisions

- **Calendar instead of a form or app:** the tutor already lives in her calendar. Marking an absence is one character typed on her phone, with no extra tool to learn.
- **Group by parent:** siblings get one link and one email, not two.
- **Daily, not hourly:** the reminder runs once a day at 10:00, so parents never get a message at night and the automation stays within Make's free credits.
- **Exactly one follow-up:** the `Follow-up sent at` column guarantees no parent is reminded twice.
- **Spelling check:** any calendar line that doesn't match a student is listed at the top of the billing tab, so a typo can't make a kid silently disappear from billing.
- **Safe test mode:** `calTestDecember` builds a test tab and sends nothing. Make scenarios are tested against a Grow sandbox account.

## Repository contents

| Path | What it is |
|---|---|
| `apps-script/calendar-billing.gs` | Reads the calendar and builds the monthly billing tab |
| `make/1-monthly-billing-grow-gmail.blueprint.json` | Grow payment link + Gmail to each parent |
| `make/2-unpaid-followup-24h.blueprint.json` | Daily check at 10:00, one reminder after 24h if unpaid |
| `make/3-mark-paid-grow-webhook.blueprint.json` | Grow webhook that marks a family as paid |
| `sample-data/students.csv` | Example Students tab |
| `sample-data/billing-december-2026.csv` | Example output of the script for one month |

## Sheet layout (billing tab, data from row 4)

| Col | Field | Filled by |
|---|---|---|
| A–F | Parent, phone, kid, private/group, last name, calendar line | Apps Script (from Students) |
| G–H | Lessons this month, `$` absences last month | Apps Script (from Calendar) |
| I | Lessons to bill | Formula `G - H` |
| J | Price per lesson | Apps Script |
| K | Absence dates | Apps Script |
| L | Amount | Formula `I × J` |
| M | Payment method (`Grow` / `Alternative method`) | Apps Script |
| N | Paid | Make scenario 3 |
| O | Grow link (or `Alternative method`) | Make scenario 1 |
| P | Parent email | Apps Script |
| Q | Email sent at | Make scenario 1 |
| R | Follow-up sent at | Make scenario 2 |
| S | Notes / warnings | Apps Script |

## Setup

1. Make a Google Sheet with the tabs `Students` and `Month template`. Use the headers from `sample-data/`, and put `=ARRAYFORMULA(IF(C4:C="","",G4:G-H4:H))` in `I4` and `=ARRAYFORMULA(IF(C4:C="","",I4:I*J4:J))` in `L4` of the template.
2. In the sheet, open Extensions → Apps Script, paste `calendar-billing.gs`, and fill in `SHEET_ID` and `CALENDAR_ID`. Run `calTestDecember` once to check, then `calInstallTrigger`.
3. In Make, create three scenarios. For each one, use **Import Blueprint** with a file from `make/`. Reconnect Google Sheets, Gmail and Grow, and replace `YOUR_SPREADSHEET_ID`.
4. In scenario 3, create the webhook. Copy its address into the **notify Url** field of the Grow module in scenario 1.
5. Make one test payment in the Grow sandbox. Then open scenario 3's webhook and confirm that the payment's custom field (the parent's phone, sent as `cField1`) matches the path used in the search filter. If Grow sends it under a different name, use **Redetermine data structure** and remap it.
6. Schedule scenario 1 monthly on the 1st at 10:00 (after the Apps Script trigger at 05:00), and scenario 2 daily at 10:00. Reminders always arrive at a reasonable hour, and the daily check uses about 30 Make credits a month instead of ~720 for hourly runs.

## Notes

- All names, phones and emails in this repo are made up.
- Every ID, connection and webhook address is a placeholder.
- The reminder check uses "sent before now minus 23 hours" rather than exactly 24, so an email sent at 10:00 on the 1st is reminded at 10:00 on the 2nd and not a day late.
