# 🎓 Certification Renewal & PBQ Tracker

**[Screenshots](#-screenshots)** · **[Quick start](#-quick-start)** · **[Your data](#-your-data)** · **[Limits](#-honest-limits)** · **[Licence](#-licence)**

[![License: MIT](https://img.shields.io/badge/license-MIT-22d3ee.svg)](LICENSE)
![Runs in your browser](https://img.shields.io/badge/runs-100%25%20in%20your%20browser-a78bfa.svg)
![No account](https://img.shields.io/badge/account-none%20needed-34d399.svg)
![Built with Bun](https://img.shields.io/badge/built%20with-Bun-f9f1e1.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178c6.svg)

### Track · Renew · Practise

*Every certification renewal and every performance-based question (PBQ) you're drilling, in one dark-mode page: expiry countdowns, CE credit progress, renewal steps and fees, practice scores and review dates. Nothing lapses by surprise, and no weak topic stays weak.*

[![Certifications view with sample data](docs/screenshots/hero.png)](docs/screenshots/hero.png)

The tracker is a static web app. There is no server, no sign-in and no
build-time secret. It starts empty, and everything you enter stays in your
own browser.

---

## 🧰 What's inside

- 🗂️ **Categories:** file certifications under your own tabs. You can create,
  rename and delete them. Deleting a category never deletes its
  certifications. They just move to Uncategorized.
- 📜 **Certification records:** issuer, credential ID, issued and expiry
  dates, CE credits earned against required (with your own label: CEUs,
  CPEs, PDUs and so on), renewal fee, issuer portal link, renewal window,
  renewal steps, workflow status (active, renewing, renewed, lapsed,
  retired) and notes.
- ⏳ **Live renewal status:** days remaining and a status worked out from the
  expiry date: **Current** (more than 90 days left), **Due soon** (90 days or
  fewer) or **Expired**. Summary cards count what's tracked, due soon and
  expired. **Refresh status** stamps when you last checked.
- 🔁 **Mark as renewed:** enter the new cycle's dates and, if you like, reset CE
  credits to zero. The workflow status moves to Renewed.
- 🎯 **PBQ practice:** one card per topic, with its certification, difficulty,
  practice status (not started, practicing, confident, mastered), attempts,
  last and best score, last practised date, next review date, resource link
  and retake plan. **Log attempt** adds the attempt, records the score, keeps
  your best and can set the next review.
- 🧪 **Sample data:** one click loads three fictional certifications, three
  PBQs and two categories so you can try everything. Each one is marked
  "Sample", and clearing them never touches your own entries.
- 📱 **Phone and desktop:** one layout that fits both, with no sideways
  scrolling on a 390-pixel-wide phone.

---

## 📸 Screenshots

All screenshots show the fictional sample data. The app itself starts empty.

### Certifications

| | | |
|:---:|:---:|:---:|
| [![Add a certification](docs/screenshots/add-certification.png)](docs/screenshots/add-certification.png)<br>**Add a certification**<br>Dates, CE credits with your own label, fee, portal link and steps. | [![Mark renewed](docs/screenshots/renew.png)](docs/screenshots/renew.png)<br>**Mark renewed**<br>Start the new cycle and reset CE credits in one step. | [![Categories](docs/screenshots/categories.png)](docs/screenshots/categories.png)<br>**Categories**<br>Filter by your own tabs, or see everything at once. |

### PBQ practice

| | | |
|:---:|:---:|:---:|
| [![PBQ practice](docs/screenshots/pbq-practice.png)](docs/screenshots/pbq-practice.png)<br>**Practice cards**<br>Status, difficulty, attempts, scores and the next review date. | [![Log an attempt](docs/screenshots/log-attempt.png)](docs/screenshots/log-attempt.png)<br>**Log an attempt**<br>Record a score; the best score and attempt count update for you. | [![First run](docs/screenshots/empty-state.png)](docs/screenshots/empty-state.png)<br>**First run**<br>It ships empty. Load the samples or add your own. |

### On a phone

| | | |
|:---:|:---:|:---:|
| [![Phone certifications](docs/screenshots/phone-certifications.png)](docs/screenshots/phone-certifications.png)<br>**Certifications** | [![Phone PBQ practice](docs/screenshots/phone-pbq.png)](docs/screenshots/phone-pbq.png)<br>**PBQ practice** | [![Phone add form](docs/screenshots/phone-add.png)](docs/screenshots/phone-add.png)<br>**Add form** |

---

## 🚀 Quick start

A prebuilt copy is in `client/dist/`, so the quickest way in is to serve that
folder with any static file server and open it in a browser:

```sh
bunx serve client/dist
```

To build it yourself with [Bun](https://bun.sh):

```sh
bun install
bun run build        # writes client/dist/
bun run typecheck    # checks the TypeScript
bun test             # data-layer checks
```

`client/dist/` also works as-is on GitHub Pages or any other static host.

---

## 🔒 Your data

- Categories, certifications and PBQs are saved in your browser's
  `localStorage` on the device you use. Nothing is sent anywhere, and there
  is no sync between devices.
- Clearing the site's data in your browser clears the tracker.
- The only outside request the page makes is for the IBM Plex fonts from
  Google Fonts. If they can't load, it falls back to system fonts and still
  works.
- Links you save (issuer portal, practice resource) must be web addresses.
  A bare address like `example.org/renew` gets `https://` added, and any
  other kind of link is refused.

---

## 📏 Honest limits

- Renewal status is a date calculation, not a feed from any issuer. It's only
  as accurate as the dates and credits you enter, and it never checks an
  issuer's site for you.
- "Due soon" uses a fixed 90-day threshold.
- There are no reminders or notifications. Open the tracker when a renewal
  matters.
- There's no export or backup yet, so data stays on the one browser where
  you entered it.

---

## 🧾 Changelog

- **1.0.1:** portal and resource links now open as proper web addresses
  (`https://` added when missing, other kinds of link refused); an expiry date
  before the issued date is refused, both when adding and when renewing;
  impossible dates such as 31 February are refused; the header says "Not
  checked yet" instead of "last checked never"; the renew dialog keeps your
  credit label's capitals; Escape closes dialogs; added data-layer tests
  (`bun test`).
- **1.0.0:** first release.

---

## 📄 Licence

[MIT](LICENSE) © 2026 Tanner Fortgang. Third-party packages and fonts are
listed in [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).
