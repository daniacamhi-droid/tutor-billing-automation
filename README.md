# Tutor billing automation

Monthly billing for a private English tutor, built with Google Calendar, Google Sheets, Apps Script, Make, Grow (Israeli payment links) and Gmail.

The tutor used to count lessons by hand at the end of every month, work out who missed what, and message each parent separately. Now the tutor only keeps the calendar up to date. Everything else runs on its own.

## How it works

```mermaid
flowchart LR
    A[Google Calendar<br/>lessons + $ absences] -->|1st, 05:00| B[Apps Script<br/>builds the billing tab]
    B --> C[Google Sheet<br/>Billing &lt;Month&gt;]
    C -->|1st, 10:00| D[Make: group rows<br/>by parent]
    D -->|pays by Grow| E[Grow<br/>payment link]
    E --> F[Gmail<br/>link to parent]
    F --> G[Sheet: link +<br/>email sent at]
    D -->|other method| H[Sheet: Alternative method]
    E -. payment completed .-> I[Make webhook<br/>marks row Paid]
    G -->|daily, 10:00| J{Apps Script:<br/>unpaid after 24h?}
    J -->|yes| K[Gmail reminder<br/>+ reminder sent at]
```

1. **The calendar is the source of truth.** Each lesson event starts with `Private` or `Group`. Its description lists one line per kid: `Noam (Maya Levi)`.
2. **Absences are one character.** If a kid misses a lesson, the tutor adds `$` to that kid's line from her phone (`$ Noam (Maya Levi)`). The missed lesson is credited the following month.
3. **Apps Script runs early on the 1st (05:00).** `calendar-billing.gs` counts this month's lessons and last month's `$` marks for every kid. It then creates a `Billing <Month YYYY>` tab from the template, with the price per lesson and the parent's email. The sheet formulas work out lessons to bill and the amount.
4. **Make scenario 1** (`make/1-monthly-billing-grow-gmail`) runs on the 1st at 10:00. It reads the new tab and groups siblings under one parent (one payment per family). For Grow payers it creates a single Grow payment link for the total, emails it to the parent with Gmail, and writes the link and the time it was sent back to the sheet. Families paying another way are marked `Alternative method`.
5. **Make scenario 2** (`make/2-mark-paid-grow-webhook`) listens for Grow's payment notification and marks the parent's row `Paid`.
6. **The reminder runs in Apps Script** (`apps-script/payment-reminder.gs`) every day at 10:00. It finds families who got a link more than 23 hours ago, haven't paid and haven't had a reminder yet. It sends one reminder email from Gmail and records when it was sent.

## Why the reminder is in Apps Script, not Make

The reminder started as a third Make scenario. I moved it to Apps Script for these reasons:

- **Cost.** Make charges a credit for every step it runs, even when nothing needs doing. A daily check uses credits every day of the month, while most days there is no one to remind. Apps Script runs for free.
- **Make's free plan allows only 2 active scenarios.** Billing and "mark paid" both need Make: billing because of the Grow integration, "mark paid" because Grow calls a webhook. Moving the reminder out keeps the whole project on Make's free plan.
- **The logic is simple.** "Read the sheet, check four columns, send an email" is a few lines of code. It doesn't need a visual workflow, and Apps Script already lives next to the sheet and can send email from the tutor's Gmail.
- **Fewer tools in one step.** The reminder only touches Google Sheets and Gmail, both of which Apps Script reaches directly with no extra connections to maintain.

The trade-off: Apps Script triggers run "at some point within the hour" you choose, so reminders go out between 10:00 and 11:00 rather than at exactly 10:00. For a payment reminder, that is fine.

## Other design decisions

- **Calendar instead of a form or app:** the tutor already lives in her calendar. Marking an absence is one character typed on her phone, with no extra tool to learn.
- **Group by parent:** siblings get one link and one email, not two.
- **Exactly one reminder:** the `Reminder sent at` column guarantees no parent is reminded twice.
- **Daily, not hourly:** the reminder runs once a day at 10:00, so parents never get a message at night.
- **23 hours, not 24:** the first email goes out at about 10:00 on the 1st and the reminder check runs at about 10:00 every day. Counting "more than 23 hours" means the reminder goes out on the 2nd, not a day late.
- **Spelling check:** any calendar line that doesn't match a student is listed at the top of the billing tab, so a typo can't make a kid silently disappear from billing.
- **Safe test mode:** `calTestDecember` builds a test tab and sends nothing. The Make scenarios are tested against a Grow sandbox account.

## Repository contents

| Path | What it is |
|---|---|
| `apps-script/calendar-billing.gs` | Reads the calendar and builds the monthly billing tab |
| `apps-script/payment-reminder.gs` | Daily check at 10:00, one reminder email if a family hasn't paid after 24h |
| `make/1-monthly-billing-grow-gmail.blueprint.json` | Grow payment link + Gmail to each parent |
| `make/2-mark-paid-grow-webhook.blueprint.json` | Grow webhook that marks a family as paid |
| `sample-data/students.csv` | Example Students tab |
| `sample-data/billing-december-2026.csv` | Example output of the billing script for one month |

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
| N | Paid | Make scenario 2 |
| O | Grow link (or `Alternative method`) | Make scenario 1 |
| P | Parent email | Apps Script |
| Q | Email sent at | Make scenario 1 |
| R | Reminder sent at | Apps Script reminder |
| S | Notes / warnings | Apps Script |

## Setup

1. Make a Google Sheet with the tabs `Students` and `Month template`. Use the headers from `sample-data/`, and put `=ARRAYFORMULA(IF(C4:C="","",G4:G-H4:H))` in `I4` and `=ARRAYFORMULA(IF(C4:C="","",I4:I*J4:J))` in `L4` of the template.
2. In the sheet, open Extensions → Apps Script and add both files from `apps-script/`. Fill in `SHEET_ID` (and `CALENDAR_ID` in `calendar-billing.gs`).
3. Run `calTestDecember` once to check the billing tab, then `calInstallTrigger` (1st of the month, 05:00) and `installReminderTrigger` (daily, 10:00). Google asks for permission to use the calendar, the sheet and Gmail the first time.
4. In Make, create two scenarios. For each one, use **Import Blueprint** with a file from `make/`. Reconnect Google Sheets, Gmail and Grow, and replace `YOUR_SPREADSHEET_ID`.
5. In scenario 2, create the webhook. Copy its address into the **notify Url** field of the Grow module in scenario 1.
6. Make one test payment in the Grow sandbox. Then open scenario 2's webhook and confirm that the payment's custom field (the parent's phone, sent as `cField1`) matches the path used in the search filter. If Grow sends it under a different name, use **Redetermine data structure** and remap it.
7. Schedule scenario 1 monthly on the 1st at 10:00, after the Apps Script billing trigger. Scenario 2 runs whenever Grow calls it.

## Notes

- All names, phones and emails in this repo are made up.
- Every ID, connection and webhook address is a placeholder.
