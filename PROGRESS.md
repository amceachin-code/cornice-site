# Progress

## 2026-12-06: first version of the site

**What changed.** The repository was created with the landing page, a privacy page, self-hosted fonts, app screenshots, tests and CI. Nothing is committed or deployed yet.

**Decisions (the owner's).**
- The domain is getcornice.com. It was unregistered on 2026-12-06 (checked against the .com registry). getcornice.io and getcornice.co had no DNS records that day, so they are probably free too.
- The site stands alone: not under andrew-mceachin.com or hearthandwit.com, and in its own repository, not in `mammoth-3d`.
- The web app moves to app.getcornice.com. Its old addresses stay, since installed TestFlight builds call the Railway address directly.
- The iPhone button goes to the TestFlight public link until the App Store release.
- The contact address is support@getcornice.com.
- The message is "get the most out of your day on the mountain", for every level: learning yourself, a friend's first day, kids, the hardest terrain. Logistics (food, restrooms, a water break) and community also get their own sections. Slope facing is one feature, not the headline.
- Nothing may suggest a tie to a resort or its staff, so no lessons or instructors. A test enforces this.
- The art is an original ink ridgeline in the spirit of the owner's academic-site mountains, not a copy.

**Checked.** `npm test`: 16 pass, 1 todo (the TestFlight link). In the browser at 1280 px and at phone size (375 px): fonts load from the site, no broken images, no console errors, nothing wider than the screen, and tap targets at least 44 px. The phone check found the hero ridgeline making the page wider than the screen; that is fixed (`overflow: hidden` on the hero).

**Files.** `index.html`, `privacy/index.html`, `style.css`, `assets/`, `favicon.png`, `apple-touch-icon.png`, `tests/site.test.mjs`, `package.json`, `.github/workflows/test.yml`, `.gitignore`, `README.md`, `PROGRESS.md`.

**Next.**
1. git init, first commit, and a GitHub repository (owner's go-ahead).
2. Fill in the TestFlight link.
3. A "Ski together" screenshot; retake the screenshots once the website is renamed Cornice.
4. Buy getcornice.com, set up Cloudflare Pages and DNS, and add app.getcornice.com in Railway.
5. Set up support@getcornice.com.

## 2026-12-06: hosting on GitHub Pages

**Decision (the owner's).** getcornice.com was bought at Squarespace, where the owner's other domains are, so the site is on GitHub Pages like andrew-mceachin.com, with DNS at Squarespace. The repository is public because Pages needs that on a free plan. That is fine for a landing page, whose files any visitor can already see, while the app's code stays private in `mammoth-3d`. `.claude/launch.json` (a path on the owner's Mac) is no longer tracked and `.claude/` is ignored; it is still in the first commit's history.

**Files.** `CNAME` (new), `.gitignore`, `README.md` ("Deploy" has the DNS records), `PROGRESS.md`.

## 2026-12-06: the "B2" hero scene (f0b1d09)

**What changed.** The hero's thin ink ridgeline is replaced by the "B2" scene. Mammoth Mountain is painted in the app's Trail map look, with Mount Ritter, Banner Peak and the Minarets behind it in lidar lines. The easiest route the app finds from the top of Chair 22 to Eagle Lodge (12 min, nothing harder than blue) draws itself on a 9 s loop, and is shown still under `prefers-reduced-motion`. A phone mock beside it shows the app's Directions panel for that trip. Pushed to main, which GitHub Pages serves at getcornice.com.

**How it is built.** Three stacked images in `assets/img/hero` (`lines.svg`, `paint.webp`, `runs.svg`) in a 1440x620 box sized with container queries. The phone is hidden at 860 px and below, and the art is shifted at 760 px and below. `tools/hero` holds the generator (`fetch_dem.py`, `ways.mjs`, `trip.mjs`, `render.py`, `painted.py`, `test_painted.py`, a README). It reads the app's data and routing code from a `mammoth-3d` checkout (`MAMMOTH_3D`, default `../mammoth-3d`) and rebuilds the layers byte for byte. `wide.tif` and `ways.json` are gitignored.

**Decisions.**
- No red route, because red means closed in the app.
- Chair 22 to Eagle Lodge, not Cornice Bowl to Main Lodge, because Lincoln Mountain hides Main Lodge from this view.
- The view is turned 20 degrees clockwise to show Mammoth's face.
- The painting runs just past the nearest lidar line, so the lodge sits on painted ground.
- Three separate images instead of one, because an SVG shown as an `img` may not load a raster embedded inside it.

**Checked.** `npm test`: 18 tests, 17 pass, 1 todo (the TestFlight link). The new test checks that the hero art has no scripts, no event handlers and no outside loads.

**Files.** `index.html`, `style.css`, `assets/img/hero/`, `tools/hero/`, `tests/site.test.mjs`, `README.md`, `PROGRESS.md`.

**Next.**
1. Fill in the TestFlight public link (`REPLACE_ME`).
2. A "Ski together" screenshot.
3. Retake the screenshots once the app is renamed Cornice.
4. Add app.getcornice.com on Railway.
5. Set up support@getcornice.com.
6. ~~HTTPS on getcornice.com.~~ Done the same day, see below.

## 2026-12-06: HTTPS on getcornice.com

GitHub Pages had not issued a certificate. Removing and re-adding the custom domain (which GitHub records as two commits, "Delete CNAME" and "Create CNAME") started a new request. The certificate was approved for getcornice.com and www.getcornice.com, and Enforce HTTPS is on, so http now redirects to https. `README.md` "Before launch" drops the DNS and HTTPS items, both done.

## 2026-12-06: TestFlight link

Both iPhone buttons (the hero and "Web or iPhone") now go to the TestFlight public link, https://testflight.apple.com/join/MHu7Kes2. The todo test became a real one: no placeholder left, and both buttons use the same link. `npm test`: 18 pass. `README.md` "Before launch" drops the item.

## 2026-12-06: support email

support@getcornice.com is on Google Workspace: the domain's MX records point to Google and its site verification record is in place. There is no SPF record yet, so mail sent from that address may land in spam; adding `v=spf1 include:_spf.google.com ~all` as a TXT record at Squarespace, and turning on DKIM in the Google Admin console, fixes that. `README.md` "Before launch" drops the email item.

## 2026-12-06: app.getcornice.com on Railway

Added app.getcornice.com to the `web` service in Railway's dashboard (port 8080, like cornice.hearthandwit.com); the CLI could list domains but was refused when adding one. Railway is waiting for two DNS records at Squarespace: CNAME `app` to `2g2lvrli.up.railway.app`, and TXT `_railway-verify.app`. Both are in the README's DNS table.

Later the same evening: the owner added both records, and app.getcornice.com now serves the app over HTTPS (Railway's certificate for app.getcornice.com). cornice.hearthandwit.com and the Railway URL still work, which installed TestFlight builds need; the next iOS build can point `ApiRelay` at app.getcornice.com. `README.md` "Before launch" drops the item.

## 2026-12-06: screenshots retaken from the renamed app

The four feature screenshots are retaken from the live app at app.getcornice.com, now called Cornice. They were captured in headless Chrome at 800 x 600 CSS pixels and 2x, then saved at 1200 x 900 (about 1.4 MB together, lazy-loaded). The page lays them out at about 526 px wide, so they stay sharp on retina screens.

- **Run card:** Climax, expert, open at last report.
- **Directions:** Main Lodge to The Mill, 10 min, one lift, nothing harder than blue. It shows the live "Unbound Express is not open yet" note.
- **Restrooms:** listed from a spot near McCoy Station. A stand-in location was used because headless Chrome kept denying the location permission.
- **Trail map:** the painted look, with the map key closed.

The old shots showed "Ignoring lift and run status" and "location is off" banners; neither appears now. The routes start from named places or mid-mountain blue terrain, because a start beside the Avalanche Chutes made every route lead with a double black. `index.html` has the new sizes and alt text. `assets/img/winter.jpg` is unused.

## 2026-12-06: the "Ski together" screenshot

The fourth feature row now shows notes from friends on the Solitude run card (`assets/img/together.jpg`, 1200 x 900), in place of the Trail map stand-in. The two notes were posted to a local copy of the app built from main (4845695), with its file store; nothing was posted to the live site. The TODO comment in `index.html` is gone, and "Before launch" in `README.md` is empty. `trailmap.jpg` and `winter.jpg` are now unused.

## 2026-12-09: copy brought up to date with the app (not committed)

**What changed.** Eight resorts (Brian Head added, web only). A text-only "Plan the day" pillar for Plan my day, Suggest my next run, saved and shared plans. Conditions added to "Read the mountain". "Ski together" now says anyone can post, notes appear after review, and crews show on the map with Find My. The iPhone card is "iPhone, iPad and Mac" and mentions opening a recorded day on the Mac and the website. Meta and og descriptions mention planning.

**Checked.** `npm test`: 18 pass. In the browser the new pillar is 680 px wide, no horizontal overflow, 8 resorts listed.

**Files.** `index.html`, `style.css` (`.pillar--solo`), `PROGRESS.md`.

**Next.** Confirm the "Mammoth and June Mountain for now" bullet is still true.

## 2026-12-09: Plan my day screenshot

The "Plan the day" pillar now has a screenshot (`assets/img/plan.jpg`, 1200 x 900): the sentence "Blue day with friends, staying by Canyon. Groomers please, no flats, lunch at noon, done by 2." filled in, with the planned route drawn on the map. It was captured in headless Chrome at 800 x 600 CSS px and 2x from a local build of mammoth-3d main, then scaled to 1200 x 900. The `pillar--solo` style is gone, and the pillars' flip order was swapped so images still alternate sides (Plan flipped, Find, Logistics flipped, Ski together).

## 2026-12-13: 360 photos

**What changed.** A new section, "Look around before you drop in.", between "Whoever you're skiing with today" and the feature rows. Three drag-to-look 360 photos (Summit trail sign, top of Cornice Bowl, top of Avi 2), switched by buttons shaped like the Summit's arrow boards.

**Decisions.** The owner chose a small script of the site's own over keeping the page script-free; the test now allows only `assets/js/look.js`, only on the home page. The copy is about looking around, not uploading, because the app cannot take a 360 from a run card yet. Run facts (32 and 40 degrees at the steepest) are from the app's `runs.json`.

**Checked.** `npm test`: 24 pass. In the browser at 1440, 800 and 375 px wide: mouse drag, arrow keys, focus ring, all three photos, quick switching, lost WebGL, scripts off, reduced motion, no sideways overflow. Touch was simulated, not tried on a real phone. Safari and Firefox not tried.

**Files.** `index.html`, `style.css`, `assets/js/look.js`, `assets/img/look/`, `tests/site.test.mjs`, `README.md`.

**Review pass.** Eight fixes: the opening swing waits until half the view is on screen; a finger that is only scrolling no longer stops it; pinch to zoom works over the photo; a still shown after a failed load no longer offers to turn; the Avi 2 alt text says "jagged peaks" (the name was a guess); and three simplifications.

**Next.** Try it on an iPhone. Add a line about uploading once the app takes 360 photos.

## 2026-12-14: turning the 360 photos all the way round on an iPhone

**What was wrong.** The owner could not turn a 360 photo all the way round in Safari on an iPhone. Two causes, both reproduced in the iOS Simulator. A swipe that set off at a slant was taken by Safari as a scroll, which cancelled the drag after about 20 px. And a full-width swipe turned only about 47 degrees, so a full circle took about eight.

**What changed.** The script now claims a sideways or slanted swipe within the first 4 px and stops the page from scrolling under it. After a flick the view coasts and settles; a touch catches it. Mouse and arrow keys work as before.

**Checked.** `npm test`: 26 pass (two new). Safari in the iOS 27 Simulator: the slanted swipe that was cancelled now finishes, three quick swipes pass 360 degrees, turning works both ways, a finger that stops before lifting does not coast, and a mostly vertical swipe still scrolls the page. Not yet tried on a real phone.

**Files.** `assets/js/look.js`, `tests/site.test.mjs`, `README.md`.

## 2026-12-14: tilting the 360 photos with a finger

**What was wrong.** On a touchscreen a finger could turn a 360 photo but not tilt it.

**Decision.** A swipe that sets off sideways or at a slant takes hold of the view and then turns and tilts it. One that sets off up or down still scrolls the page, so nobody gets stuck on the photo.

**Checked.** `npm test`: 26 pass. Safari in the iOS Simulator: a sideways then downward drag tilted the view without scrolling the page, and an upward swipe still scrolled. Not tried on a real phone.

**Files.** `assets/js/look.js`, `README.md`.

## 2026-12-15: Android beta on the landing page

**What changed.** A third card, "Android, invite only", beside the web and Apple cards; a line under the hero buttons that jumps to it; a short privacy note about invite emails. The Apple card is tagged "Open beta".

**Decisions.** Android is a Play internal test, so the page asks for an email (with the Play Store's Google account) instead of linking to the store. The address is support@getcornice.com.

**Checked.** `npm test`: 27 pass. In the browser at 1280 and 375 px. Two reviewers checked the claims and the invite path. Not tried on a real Android phone, and no test email was sent.

**Files.** `index.html`, `style.css`, `privacy/index.html`, `tests/site.test.mjs`, `README.md`.

**Next.** Commit and push (pushing to `main` goes live). Send a test email to support@getcornice.com.

## 2026-12-15: only Mammoth and June listed as open

**What changed.** The mountains section says "Two mountains so far." and lists Palisades Tahoe, Telluride, Snow Valley, Sun Valley, Big Sky, Big Bear and Brian Head under "Coming soon". The web app card no longer says "All eight resorts". The "App" tags are gone.

**Why.** The public app now offers only Mammoth and June (`publicResorts` in `mammoth-3d`). Move a mountain up here when it is released there.

**Files.** `index.html`, `style.css`, `PROGRESS.md`.

## 2026-12-17: "First chair", a dark home page (branch `claude/trail-legend`, not merged)

**Why.** Feedback that the site and app "look vibe coded". The site was first rebuilt as a printed trail map in the app's new tokens, which the owner found "kinda 1990s". Four built options followed (mountain first, app first, first chair, a day on the mountain); the owner chose First chair.

**What changed.** A dark page in ink with white Overpass type and highlighter yellow as the one accent; the hero scene with the route and example skier's notes; real captures of the redesigned app; the 360 viewer restyled; the privacy page in the same look with its text unchanged; old anchors kept. The hero run label reads "Haven't the Foggiest" (`tools/hero/trip.mjs` has a spelling table; the app's OpenStreetMap data has no apostrophe).

**Checked.** `npm test`: 62 pass. Rendered headless at 360 to 1600 px with no sideways overflow. Not checked in Safari, Firefox or on a device.

**Open.** The header mark versus the app's logo; Palisades Tahoe under "Coming next" is not in the app's resort list; summit heights are the app's figures (11,057 ft and 10,137 ft); the captures are 1280 px wide and show the app before its redesign is released, so retake them at release; new wording for the owner to read (closing heading "Plan tomorrow tonight", menu link "The whole day", captions). The three unchosen options are archived outside the repo. Not pushed, not deployed.

## 2026-12-21: both betas by request, with a form (PR 2, merged on the owner's word)

**What changed.** The TestFlight public link is off the page. Both beta rows have a button that opens a form (name, email, which beta, what interests you). A Google Apps Script in the owner's Workspace emails it to support@getcornice.com with Reply-To set to the sender. The privacy page now says what the form collects.

**Decisions (the owner's).** Mail goes through Google Workspace, not the Cornice server or a form service. A pop-up on the page.

**Checked.** `npm test`: 73 pass. In the browser at desktop and phone width against a stand-in for the script: missing fields, bad email, failure, daily cap, success, Escape and reopening. Not tried in Safari or on a phone.

**Files.** `index.html`, `assets/js/beta-form.js` (new), `assets/js/look.js` (comment), `style.css`, `privacy/index.html`, `tools/beta-form/` (new), `tests/site.test.mjs`, `tests/beta-form.test.mjs` (new), `README.md`.

**Script published.** Its address is in the form's `action`. From a browser on localhost, an empty request got the script's refusal back, so visitors can reach it; no email was sent. The `/a/macros/getcornice.com/` form of the address asks for a sign-in, and it answered 403 until `doGet` had been run once in the editor.

**Test.** One request sent to the live script on 2026-12-21 arrived at support@ (confirmed by the owner).

**Next.** The owner turns off the public TestFlight link in App Store Connect, and tries the form on an iPhone. The owner also turns off the public link in App Store Connect.

**Review pass (2026-12-21).** Nothing to remove. Fixed: a thank-you that arrived after the pop-up was closed was thrown away at the next opening (now kept until seen); the script's setup notes now cover running `doGet` once and which address to use, and a test refuses the sign-in-only address.

## 2026-12-24: Brian Head as a third mountain (went out with the redesign below, pull request 3)

**Why.** Brian Head is being made public in the app today (`publicResorts` and `appResorts` in the app's `resorts.json`). The page said two mountains and listed Brian Head under "Coming next".

**What changed.** The first paragraph, the page description and the "Any browser" line list Mammoth, June Mountain and Brian Head. The Resorts lede says "Three mountains so far." Brian Head has a card and is gone from "Coming next". Its card says what the app has there and what it does not: Summit at 10,989 ft (the app's summit sign), Navajo Lodge and Giant Steps Lodge, no live lift status (the resort does not allow its status page to be read for skiers, so the app links to it), and on the web now with the phone apps to follow in the next beta build. It names no photos, because none are on its map.

**Layout.** From 860 px, Mammoth and June stand side by side as before. Brian Head takes the next row: its capture is the same size as theirs and its words stand beside it (`.resort:last-child:nth-child(odd)` in `style.css`). With a fourth mountain the row fills and the rule stops applying. Stacked on a phone.

**The capture.** `assets/img/app-desk-brianhead.jpg` is a first take from a local run of the app's code, at 1280 x 800 with the map as it first opens. It is to be retaken from app.getcornice.com once Brian Head is public there, and the close-up spot (`.crop--brianhead`) measured again.

**Checked.** `npm test`: 74 pass. In the browser at laptop, tablet and phone widths: three cards, the three capture windows the same size, no broken pictures, no overflow, no console errors. The 360 photos and the beta form are untouched.

**Not done.** Nothing is pushed or published. Before publishing: Brian Head public in the app, the capture retaken, and each fact on the card confirmed in the live app. Mammoth's card still says "Summit at 11,057 ft" under a capture whose sign reads 11,057; the app now shows 11,053, so that card needs a new capture and figure in a change of its own. When the next phone build ships, Brian Head's last line becomes "On the web and in the phone apps".

**Later the same day.** This did not go out by itself. It went out inside the redesign (next entry), which gave every card a new capture and Mammoth's the posted figure.

**Files.** `index.html`, `style.css`, `assets/img/app-desk-brianhead.jpg` (new), `tests/site.test.mjs`, `README.md`.

## 2026-12-24: "Snowline", the light redesign (pull request 3)

**Why.** The owner asked for a thorough redesign based on the current app, without the look of a generated page. Three options were built in the app repository (`design/site-redesign`); the owner picked "B with A's map", then the headline "Ways down from any chair" (no mountain named in a headline), the header photo "Looking up", and the posted 11,053 ft for Mammoth's summit. A demo of the page was approved, and then a plan to build it for real.

**What changed.** `index.html` and `style.css` are rewritten by hand to match the demo, in this site's own form: one headline, one menu, every color, corner and shadow named once. The 360 viewer and the beta request form are carried over and work as before; `look.js` gained one thing, so a round photo pin on the map opens its own 360 photo. The privacy page has the same words in the new look. Section addresses are unchanged and the older ones still land.

**Different from the demo, on purpose.** "Look around" is the working viewer (it opens on Cornice Bowl) where the demo had a still; the pins and the "360 photos" link open it; the beta links open the form; menu links are 44 px tall and the smallest text is 13 px; the two trip names are headings; on a phone the menu sits on one row from 360 px.

**Faces.** Bystanders' faces are blurred in the three 360 photos and their stills (`tools/look/blur_faces.py`, commit 673ce4a), so no stranger's face is clear when the view is turned. The unblurred photos are still in the public repository's history and on the live site until this page replaces it.

**Captures.** Retaken from app.getcornice.com on 2026-12-24: Mammoth with Directions open (its sign now reads 11,053 ft), June, Brian Head (now public in the app), the phone map and Broadway's card (the app's tab bar now has six tabs, and the card says whether the run is open). The Plan my day form is the capture of 2026-12-17, cut to the form: it looked the same in the live app, and filling it in again would have meant sending a sentence to the live service. The README's "The pictures" says how each was made.

**Tests.** `tests/site.test.mjs` is rewritten for the light look: the look's rules ("snowline" tests), the content, the viewer and the pins, and the checks that never depended on the look. The tests for the painted hero and the old legend are gone with those parts, and so is "a desktop capture is never a thumbnail", because the approved design shows the laptop captures small on a phone.

**Checked.** `npm test`: 71 pass. The blur tool's tests: 14 pass. 71 ways of breaking the page's promises were tried in a copy, one at a time, and each was caught by its test; four more on the blur tool. Side by side with the demo at 360, 390, 768, 1000, 1440 and 1920 px. In headless Chrome: the viewer by drag and by arrow keys and all three boards, the pins, the form against a stand-in (no request was sent), keyboard only, reduced motion, scripts off, print (13 sheets, every picture), no console errors, no request to any other site, and a visitor's own text spacing from 320 to 1440 px. Every figure on the page was read in the live app the same day. Not checked: Safari, Firefox, a real phone, a screen reader.

**Independent check.** Six readers (accessibility, code, layout from pictures at six widths, the photos, the words, the tests), with a second reader trying to refute each finding. Fixed from it:

- The still under the live 360 view kept the first photo's description while another photo showed; `look.js` now keeps it from being read out while the view is live. (Also on the live site today.)
- The email field read out the Android-only hint to someone asking for the Apple beta; `beta-form.js` now names the hint only while it shows. (Also on the live site today.)
- With a visitor's own wider text spacing the trip figures printed over each other, and ran off a 320 px window; they now wrap.
- The blur tool could write some photos and then stop saying nothing was changed. It now checks every spot before writing any, leaves alone a spot that is blurred already, and checks the stills as well as the 360s.
- Eight gaps in the tests: attributes in single quotes, `srcset`, `image-set()`, a date broken by a line break, movement on focus, a caption worded another way, a section never closed, and a sum that did not read the stylesheet.

Looked at and left: the Mammoth card standing wider than the other two, the headline sign reaching past the text column, and the two phones standing left of an empty space at about 1000 px are all as in the approved demo; `width` and `height` on `<source>` are valid inside `<picture>`; the request form does not say its fields are all needed, and says nothing aloud while it sends (both as on the live site, and new wording is the owner's to choose); Palisades Tahoe under "Coming next" is carried over unconfirmed.

**Review pass** (the owner asked for it, then chose items 1 to 7 and the removal). No visible change:

- Tests: one helper reads `look.js` (it was read five times, twice in one test), three repeated lines are gone, and `rule()` no longer strips comments its callers have already stripped.
- Blur tool: `main()` keeps each spot's name beside its file name and no longer works one back out of the other.
- Stylesheet: `.sign .mark` is one rule; the pin's focus rule and the header photo's `height: auto` are gone, since both repeated what another rule already gives; the sheet's width is named once (`--sheet`), and the row of photo boards is a `.wrap` like the menu.
- Removed, on the owner's word: `assets/img/hero/`, `tools/hero/` and eleven pictures only the old look used (22 files, 4.3 MB). Commit 31dd0bb is the last that holds them. The test that listed them now fails on any picture in `assets/img` the page does not show.

**Launch.** The owner reviewed a private copy, then said to push, to open the pull request and to merge, each in turn, on 2026-12-24. Just before the merge Brian Head's card was read against the live app once more: it is in the resort switch, its sign reads "Summit 10,989 ft", Navajo Lodge and Giant Steps Lodge are named, and Conditions links to the resort's own lift and run status.

**Files.** `index.html`, `style.css`, `privacy/index.html`, `assets/js/look.js`, `assets/js/beta-form.js`, `tests/site.test.mjs`, `tests/beta-form.test.mjs`, `tools/look/` (new), `assets/img/` (new: `snow-summit-up.jpg`, `snow-summit-up-tall.jpg`, `air-hero-quiet.jpg`, `pin-bowl.jpg`, `pin-avi.jpg`, `snow-roundabout.jpg`, `app-desk-brianhead-near.jpg`, `app-phone-plan-form.jpg`; retaken: `app-desk-directions.jpg`, `app-desk-june.jpg`, `app-phone-map.jpg`, `app-phone-run.jpg`; blurred: the six in `look/`), `README.md`.

## 2026-12-24: the privacy page says how visits are counted

The check of the live site after the redesign went out found one request to another site: Cloudflare, which delivers getcornice.com, adds its Web Analytics script (`static.cloudflareinsights.com`) to every page a browser loads. No file in this repository holds it, so the tests, which read the files, could not see it. The privacy page said "no analytics" and "nothing from anyone else", and neither was true while the script was on.

**Decision.** Offered both fixes (turn the script off in Cloudflare, or change the words), the owner chose to change the words.

**What changed.** The privacy page's first part now names two things the site collects: the beta request, and a count of visits. A new part, "Counting visits", says who counts them, what the script reports, what we see, and that the site works the same with the script blocked. The date line is 24 December 2026. The README no longer says the site loads nothing from any other site; it says the site's own files do not.

**What the words rest on.** Cloudflare's documentation for Web Analytics: no cookies or local storage; it reports the page, the page that linked to it and how quickly it loaded; country, browser and device come from the request; query strings are not kept. That it does not follow people between sites, and does not tell visitors apart by address or browser, is Cloudflare's own account, so the page says "Cloudflare says". Seen in a browser: the script set no cookie and stored nothing, and it reported the page's address without anything after `?` or `#`.

**Tests.** The test that pins every sentence of the privacy page holds the new words, checks the new heading's `id`, and fails if either page promises "no analytics", "no tracking" or "nothing from anyone else" again. 71 pass.

**Not done.** Cloudflare's dashboard was not opened, so its settings are not confirmed, among them the one that leaves the script off for visitors in Europe. If the script is ever turned off, this part of the privacy page comes out again. The app's own privacy page (app.getcornice.com/privacy) makes the same promise and is a separate change in the app's repository.

**Files.** `privacy/index.html`, `tests/site.test.mjs`, `README.md`, `PROGRESS.md`.
