# Bearfeet HQ

Private band hub: gig requests from Gmail, one-tap availability links, reply drafts, gigs with
payouts, rehearsals and setlists. React + Supabase, hosted for free as a static site.

## Try it without any accounts

```bash
npm install
npm run dev:db      # terminal 1: local stand-in for Supabase, forgets everything when stopped
npm run dev:local   # terminal 2
```

Log in as `admin@example.test` or `bass@example.test` with any password. Distances are estimates and
Google is off in this mode, and "Write with AI" returns an example text.

## Set up the real thing

### 1. Supabase

1. Create a project at supabase.com.
2. SQL Editor: paste and run the files in `supabase/migrations/`, one by one, oldest first.
3. Add yourself as the first admin (use the email address you will log in with):
   ```sql
   insert into members (name, email, is_admin) values ('Your name', 'you@example.com', true);
   ```
4. Authentication > URL Configuration: set the Site URL to where the app will live, and add both that
   URL and `http://localhost:5173/` to the redirect URLs.
5. Leave "Confirm email" **on** (Authentication > Providers > Email). Membership is matched by
   confirmed email address, so turning it off would let people claim a bandmate's address.
6. Copy `.env.example` into `.env.local` and fill in the project URL and the anon/publishable key.

Supabase's built-in email sender only reaches people on the project's own team. Before inviting the band,
connect your own SMTP sender under Authentication > Emails, or log in one by one and set passwords.

Add the other members in the app under Settings. They log in with that same email address.

### 2. Driving distances

Create a free key at account.heigit.org (openrouteservice), then:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase secrets set ORS_API_KEY=your-key
npx supabase functions deploy routing
```

### 3. AI: reading requests and writing replies

The AI is Google Gemini, which is paid per use: about a cent per reply and less per email it reads. A Gmail account is
not enough, it needs its own key. Without it, the standard texts in Dutch, English and French still work.

1. aistudio.google.com/apikey: create a key and set up billing (at least $5 prepaid credit). Google's
   terms require the paid tier for apps used in the EU, UK or Switzerland.
2. Supabase > Edge Functions > Secrets: add the key as `GEMINI_API_KEY`.
3. `npx supabase functions deploy reply extract` (after `login` and `link`, see step 2).
4. In the app, under Settings, describe the band: the AI only uses facts from there, the request and the email.

The organizer's email, the request details, earlier gigs for them and the instruments in the lineup go to
Google. The app asks Google not to store them. Names, addresses and IBANs of bandmates don't, except the
name of the admin who signs the reply. "Scan my inbox" sends every email that matches the search under
Settings to the AI, at most 20 per click, and never the same one twice once it is sorted out.

Under Bookers > Add bookers, "Scan old emails" (between two dates) does the same for whole conversations you wrote in, to find
past gigs. "Find the kind" under Bookers sends the latest conversation with each booker that has no kind yet, 20 at a time.
The emails on a booker's page come straight from Gmail: they don't go to the AI and aren't stored. A pasted contact list with column names is read in the browser; any other list goes to the AI.

### 4. Gmail and Calendar

1. console.cloud.google.com: create a project, enable the **Gmail API** and **Google Calendar API**.
2. OAuth consent screen: External, keep it in **Testing**, and add your own Gmail address as test user.
   That avoids Google's review. You will see an "unverified app" warning, which is expected.
3. Credentials > OAuth client ID > Web application. Authorized JavaScript origins:
   `http://localhost:5173` and your site, e.g. `https://bearfeetofficial.github.io`.
4. Put the client ID in `.env.local` as `VITE_GOOGLE_CLIENT_ID`.
5. The scan looks through the inbox of the last 60 days. The browser picks out possible requests (Dutch, French and
   English words, typos included: `src/utils/gigWords.ts`) and gives only those to the AI. Change which emails it looks
   through under Settings, for example to `label:Gig-Requests` if you label requests yourself.
6. Bandmates share their calendar with you ("See only free/busy") and fill in their calendar ID.
   Times that come back every week, such as work, go under Settings. Both count when you look for a day to rehearse.
   The app says who can't, never why or when: members can't read each other's times.
   An admin can link the band calendar under Settings. Google then also asks for `calendar.events.owned`. Gigs and
   rehearsals from today on follow the app (`src/lib/bandCalendar.ts`), which never touches events it didn't make.
   Creation days (rehearsals for only some members, which only they see) never go to Google.
   "Take over from Google" sends the title, place and description of events to the AI, 20 at a time, to find the gigs.
   Everything else becomes a rehearsal or creation day; events that repeat or say so in their title skip the AI.
7. To import songs from Google Drive, also enable the **Google Drive API**, **Google Picker API** and **Google Docs API** (for documents with tabs). The app asks for
   `drive.file`, which only opens the files you pick in Google's own window. The texts go to your database, not to the AI.

### 5. Publish

```bash
npm run deploy    # builds and pushes to the gh-pages branch
```

The three `VITE_` values end up in the public site. That is fine: they are identifiers, and the
database rules decide who sees what. Never put the Supabase `service_role` key or the route key there.

## Good to know

- Only active members see anything. An account alone gives no access.
- Every member can see everyone's address and IBAN, and can edit gigs. Only admins manage members,
  band defaults, Gmail sync and replies.
- Nobody can confirm a gig when an essential member said no, and substitutes can't replace them.
- Requests are either a wedding ceremony or an event. For a wedding, only members ticked as playing weddings are
  asked, and the reply starts from the standard wedding email under Settings.
- "Check my email" looks for new requests and for replies to existing ones, and repeats every 5 minutes while the app
  is open and connected. Google's access lasts about an hour. Replies outside the original Gmail conversation aren't seen.
- Home tells admins what to do next per request: send a first reply, remind the band, or email the organizer once everyone
  answered. Answers that come in by chat or phone can be filled in on the request.
- Songs live in one library (Setlists > Songs). Setlists show the library's current key and tempo. A song can have several recordings, which stay in Google
  Drive: whoever listens needs access to the file there.
- Only admins see requests, emails, bookers and settings, and only they change gigs, payouts and rehearsals. The database
  enforces this, not just the screens. Members answer for themselves, read everything that is planned,
  and can keep their own notes and their own copy of the lyrics and chords per song, which only they see.
- Members see the contact and logistics of a gig from its confirmation until a week after the date.
- Substitutes only answer through their own link. They can't log in or see band data.
- An availability link works for whoever has it, so it only ever shows that one request.
- The calendar check looks from 3 hours before the start until the end (4 hours if unknown), or at the
  whole day if there is no start time.
- Uneven cents go to the first players in the list, so payouts always add up to the fee.

## Code

`npm test` runs the real migration in an embedded Postgres, including the access rules.
Payout maths: `src/utils/payouts.ts`. Email parsing: `src/utils/inquiryParser.ts`.
