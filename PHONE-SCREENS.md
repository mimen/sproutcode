# Phone screens

React Native app on an iPhone 17 Pro simulator, iOS 26.5, light appearance, English. All data is made up. Two pictures count as the same when at most 40 pixels differ, at two pixels per point.

## 1. The real update on `main`: `eba135d4f0b` to `dc0e7c4cbe9`

Taken Saturday, December 26, 4:54 to 5:44 PM.

**Result: 29 of 29 screens were reached in both versions. One text changed on five of them, on purpose. Nothing else changed.**

| What | Result |
|---|---|
| `eba135d4f0b` against itself, photographed twice | 29 of 29 the same |
| `eba135d4f0b` against `dc0e7c4cbe9` | 28 of 29 the same outside the covered areas. The last one differs only by an animation |

Pictures are in `pictures/eba135d4f0b/` and `pictures/dc0e7c4cbe9/`, one per screen, and side by side in `pictures/pairs/` for the screens below. On the M5 they are in the run's `work/iphone-1224/screens/pictures/`.

### What differs

| Screens | Before | After | Cause |
|---|---|---|---|
| `question`, `question-sign-in`, `question-task`, `draft-card`, `tool-row` | "Worked for 20ms" (or another number of ms) | "Worked for 0s" | Upstream's `3eb67a2be10`, "a finished turn keeps the timer format it had while running (#65142)". Turns under a second now read "0s". This text is under a covered area, so the pixel count doesn't show it. It was read from the texts the script records and from the pictures |
| `form` | first words of the live row grey | "Two" darker for a moment | A glint that runs over the row while an agent works. It is in both versions and also differs between two pictures of one version |

### Every screen, and what is covered on it

Covered texts are painted grey in both versions before counting, because they change with the time of day or this Mac's load. A change in only their looks would not be counted. Their wording is compared separately. The simulator's battery icon is covered on every screen.

| Screen | Outside the covered areas | Pixels | Covered |
|---|---|---|---|
| `chats` | same | 0 | nothing |
| `chats-group-folded` | same | 0 | the "Lantern Mac is overloaded" notice |
| `chats-search` | same | 0 | the "Lantern Mac is overloaded" notice |
| `bots` | same | 0 | the "Lantern Mac is overloaded" notice |
| `bots-all` | same | 0 | the "Lantern Mac is overloaded" notice |
| `bots-finance` | same | 0 | the "Lantern Mac is overloaded" notice |
| `inbox` | same | 0 | nothing |
| `inbox-question` | same | 0 | nothing |
| `inbox-sign-in` | same | 0 | nothing |
| `inbox-task` | same | 0 | nothing |
| `inbox-change-account` | same | 0 | nothing |
| `inbox-history` | same | 0 | nothing |
| `today` | same | 0 | "Updated at" and its time |
| `thread` | same | 0 | clock times |
| `question-out-of-view` | same | 0 | clock times |
| `question` | same | 0 | "Worked for …" (how long a turn took), clock times |
| `question-sign-in` | same | 0 | "Worked for …" (how long a turn took), clock times |
| `question-task` | same | 0 | "Worked for …" (how long a turn took), clock times |
| `draft-card` | same | 0 | "Worked for …" (how long a turn took), clock times |
| `inbox-draft` | same | 0 | nothing |
| `message-slash` | same | 0 | clock times |
| `message-mention` | same | 0 | clock times |
| `answer-slash` | same | 0 | clock times |
| `settings-thread-rows` | same | 0 | nothing |
| `form` | glint only, see below | 352 | "Working for …" (running timer), clock times |
| `form-picked` | same | 0 | "Working for …" (running timer), clock times |
| `chats-needs-you` | same | 0 | nothing |
| `settled` | same | 0 | clock times |
| `tool-row` | same | 0 | "Worked for …" (how long a turn took), clock times |

The notice covers a strip of the lists behind it on the screens where it showed.

### How it ran

- Each version ran its own JavaScript, its own server and its own native inputs. `eba135d4f0b` used the build made this morning from `0dfc772c9d3`, whose 129 native inputs are identical. `dc0e7c4cbe9` got its own build. Only `react-native-screens` differs between the two (t3.63 to t3.64).
- The script checks that the app is connected to the bundler of the named commit, and that the commit's checkout has no changed file.

### Not checked

- `mobile-nitro`: it doesn't build on this Mac (needs Xcode 27).
- Dark appearance, other languages, iPad, Android.
- The update's new Wrapped page, the live activity and widgets, the Usage page, and the worktree setup card. The script has no screen for them.
- Scrolling, animations and speed. These are still pictures.

## 2. Practice copy with tests 2 and 3

A rehearsal, taken Saturday, December 26, 6:16 to 7:02 PM. "Before" is the practice copy `099f80dfdf5`, which both results contain. Test 2 is `8394ce36e7f`, test 3 is `1ef9e23d65f`.

**Result: both tests break the button that leads to an open question, and `main` doesn't have that bug. The practice copy itself is missing the Inbox and Bots tabs.**

| Compared with the practice copy | Same | Differ | Not reached |
|---|---|---|---|
| Test 2 | 24 of 29 | 1 (`message-slash`, not caused by the update) | `question`, and the 3 bot screens in both versions |
| Test 3 | 11 of 29 | 14, listed below | `question` in test 3, the 3 bot screens in the practice copy |

Pictures are in `pictures/099f80dfdf5/`, `pictures/8394ce36e7f/` and `pictures/1ef9e23d65f/`. Side by side: `pictures/pairs/test2-*.png` and `pictures/pairs/test3-*.png`.

Both bugs were fixed the same evening, see section 3.

### Bug 1, in tests 2 and 3: the button to an open question does nothing

- **To see it:** open the thread "Expenses", which has an open question further up. Tap "Lanterns · Replying" above the message box.
- **Expected, and what the practice copy does:** the conversation jumps up to the question "Order forty lanterns?".
- **What happens:** the conversation stays at the bottom, also after 30 seconds, and the button stays.
- **How often:** test 2 failed 4 of 4 times, test 3 failed 1 of 1. The practice copy worked 4 of 4 times. `main` worked in all three passes of section 1.
- **Cause, read from the code:** upstream's `4cb6ec524c1` (#56904) replaced the check whether the jump's target is loaded, in `apps/mobile/src/features/threads/ThreadDetailScreen.tsx`. The new check knows messages and proposed plans, but not the fork's questions. The app then takes the target for missing and ends the jump. In test 2 it is lines 1099 to 1109, in test 3 lines 1133 to 1148. `main` has one more line there (1149): `if (String(item.id) === String(jumpMessageId)) return true; // fork: inbox`. I haven't tried that line in the test versions.
- Picture: `pairs/test2-question.png` (practice copy, test 2, test 3).

### Bug 2, in the practice copy and test 2: no Inbox and Bots tabs

- **What is seen:** the tab bar has only Chats, pull requests and Settings. The Inbox opens by link, and then Chats is marked in the bar. The bot screens can't be reached.
- **Cause, read from the code:** in `apps/mobile/modules/t3-native-controls/ios/T3SidebarTabBarView.swift` the practice copy goes through a `labels` list without "bots" and "inbox", so the bar never makes those two buttons. The fork commit it was made from, `92a1da5aeff`, names both in that loop (line 126). The app's own list of tabs does contain them.
- Test 3 has the right loop again and shows both tabs. So its two new tabs repair the practice copy, they aren't a feature of the update.
- Picture: `pairs/test3-chats.png`, `pairs/test3-bots.png`.

### Not caused by test 2: the conversation's height behind the `/` and `@` menus

The menu sometimes hides the last message, partly or wholly. I opened each of the two menus four times per version. It was hidden in at least one picture in 2 of 8 visits in the practice copy and in 2 of 8 in test 2, and sometimes it moved between pictures of one visit. The pixel count of a single run means nothing here. Picture: `pairs/test2-menu-heights.png` (two from the practice copy, three from test 2).

### What differs in test 3

| Screens | Practice copy | Test 3 | Cause |
|---|---|---|---|
| `chats`, `chats-group-folded`, `chats-search`, `chats-needs-you`, `inbox` | three tabs | also Inbox with "4", and Bots | Bug 2 above, gone in test 3 |
| `inbox-sign-in`, `inbox-change-account`, `question-sign-in` | the account on the card, its hidden address on a second line | a heading "Account", the account in a grey row, its text cut off after "Signed in" | Upstream moved the account into its own part, `ProviderAccount.tsx`, from `14b1e5b6932` (#64198) on. I didn't look up which commit made which of these changes |
| `form`, `form-picked` | "Or type a custom answer" | "Type your answer" | Upstream's `4e0c6b6833f` (#64347), on purpose |
| `tool-row` | the tool's answer names `projectId` for every thread | it doesn't, and names `creationSource` | Fits upstream's `61c0857569b`, "agents get shorter thread and project lists (#64640)". Read from its title and files only |
| `settled` | conversation right above the message box | 116 points higher | Not looked up. `main` shows test 3's height in all three passes |
| `message-slash`, `message-mention` | message at 353 and 237 points from the top | 281 points in both, fully visible | **Open.** `main` has 237 in all three passes. Test 3 was opened only once, and this height varies anyway |

Thirteen of test 3's screens were also compared with `main` (`dc0e7c4cbe9`): the 14 above without `chats-group-folded`, `chats-needs-you`, `form-picked` and `tool-row`, plus the three bot screens. Only the height behind the two menus differs, apart from times, the text cursor and the glint in `form`.

### Every screen, and what is covered on it

| Screen | Test 2 | Test 3 | Covered |
|---|---|---|---|
| `chats` | same | Inbox and Bots tabs | nothing |
| `chats-group-folded` | same | Inbox and Bots tabs | nothing |
| `chats-search` | same | Inbox and Bots tabs, seen through the keyboard | nothing |
| `bots` | not reachable in either | reachable only in test 3 | nothing |
| `bots-all` | not reachable in either | reachable only in test 3 | nothing |
| `bots-finance` | not reachable in either | reachable only in test 3 | nothing |
| `inbox` | same | Inbox and Bots tabs | nothing |
| `inbox-question` | same | same | nothing |
| `inbox-sign-in` | same | account row | nothing |
| `inbox-task` | same | same | nothing |
| `inbox-change-account` | same | account row | nothing |
| `inbox-history` | same | same | nothing |
| `today` | same | same | "Updated at" and its time |
| `thread` | same | same | clock times |
| `question-out-of-view` | same | same | clock times |
| `question` | **not reached in test 2** | **not reached in test 3** | not compared |
| `question-sign-in` | same | account row | "Worked for …", clock times |
| `question-task` | same | same | "Worked for …", clock times |
| `draft-card` | same | same | "Worked for …", clock times |
| `inbox-draft` | same | same | nothing |
| `message-slash` | height varies in both | height | clock times |
| `message-mention` | same, height varies in both on repeats | height | clock times |
| `answer-slash` | same | same | clock times |
| `settings-thread-rows` | same | same | nothing |
| `form` | same | text in the answer field | "Working for …", clock times |
| `form-picked` | same | text in the answer field | "Working for …", clock times |
| `chats-needs-you` | same | Inbox and Bots tabs | nothing |
| `settled` | same | height | clock times |
| `tool-row` | same | text of the tool's answer | "Worked for …", clock times |

The battery icon is covered on every screen. No covered wording changed.

### How it ran

- Each version ran its own JavaScript and its own server. The practice copy and test 2 share one native build, because their 127 native inputs are identical. Test 3 got its own build.
- The practice copy's pictures were taken once and used for both comparisons, apart from the repeats.

### Not checked

- The same list as in section 1.
- Whether the missing tabs are also missing in the practice copy's `mobile-nitro`.
- Other places that jump to a question or a message, such as a search result.

## 3. The two fixes, checked the same evening

Taken Saturday, December 26, 7:13 to 7:28 PM and 8:11 to 8:15 PM. Pictures are in `pictures/jump/`.

| Version | What it is | App it ran on |
|---|---|---|
| `3373c7319f7` | that evening's `main` with the fork's own jump, without `main`'s extra line in upstream's check | `dc0e7c4cbe9`, the same 129 native inputs |
| `5eedf033531` | section 2's test 2 with the same jump | `099f80dfdf5`, the same 127 native inputs |
| `09999126b64` | the new practice copy, with the jump and both tabs. It replaces `099f80dfdf5` | its own build, only `t3-native-controls` differs |

| Check | Version | Result |
|---|---|---|
| The button to the question jumps to it and goes away | `3373c7319f7` | 3 of 3 |
| The same | `5eedf033531` | 2 of 2. Without the fix 0 of 4 |
| The same | `09999126b64` | 1 of 1 |
| Scrolling to the end by hand after the jump | `3373c7319f7` | the list stays, looked at after 1.5, 11.5 and 33.5 seconds, once |
| A new message after scrolling away | `3373c7319f7` | the list follows the new message, it doesn't go back to the question, once |
| "Show in chat" for an answered question, from the Inbox's History | `3373c7319f7` | the thread opens at the question, once |
| Tab bar, `chats`, the three bot screens, `inbox` | `09999126b64` | both tabs are there, 0 pixels from `main` (`dc0e7c4cbe9`) |
| Scrolling a little down after the jump, to the middle of the list | `3373c7319f7` | the list stays, looked at after 1.5, 11.5 and 33.5 seconds, once |
| Jump from search on Chats to an older answer | `3373c7319f7` | the thread opens at that answer, not at its end, once |

In `main-then-message.png` the made-up agent says "TOOL REFUSED". That is this check's stand-in agent repeating an old request, not the app.

Not checked: the new practice copy's other 23 screens, the same jumps on `mobile-nitro`, and a jump to a question in history that isn't loaded yet.

## 4. Round 4: tests 2 and 3 against the new practice copy, and test 3 against `main`

Taken Sunday, December 27, 2:00 to 2:21 AM, all four versions in one run. "Before" is `09999126b64`, test 2 is `4f0754d1b76`, test 3 is `cdc9d51fb11`, `main` is `dc0e7c4cbe9`.

**Result: nothing of the fork is missing or broken on these 29 screens. Test 3 has one visible bug, and it is upstream's own.**

| Comparison | Same | Differ |
|---|---|---|
| Test 2 against before | **29 of 29** | none |
| Test 3 against before | 20 of 29 | 9, all explained below |
| Test 3 against `main` | 26 of 29 | 3, all from the one upstream bug below |

All 29 screens were reached in all four versions, and I looked at all 116 pictures. They are in `pictures/round4/`.

### The one bug, in test 3: the conversation sits 44 points too low

**Added at 6:50 AM: it depends on timing, and the real fork on the same upstream version has it too. See section 5.**

- **What is seen:** on `tool-row` the message box covers the row with the time and the buttons under the last answer. On `message-slash` and `message-mention` the conversation sits lower too, but nothing is covered.
- **Cause, read from the code:** `ThreadDetailScreen.tsx` starts the message box's height at 0 (test 3, line 1327) and subtracts the real height from it, until the real value arrives. Upstream fixed this in `a20aa8e8627`, "the last message no longer hides behind the composer when you open a thread (#65248)".
- **Not a mistake of the update:** the fix is newer than the version test 3 takes in (`v0.1.18-nightly.20261224.6746`). `main` has it, because it is on a newer upstream version.
- The rehearsal's test 3 in section 2 had the same 281 points on both menus.
- Picture: `pairs/round4-lower.png` (tool row, then the `/` menu, each before, test 3, `main`).

### What else differs between before and test 3

All of it looks the same on `main`, so the update brought it.

| Screens | Before | Test 3 | Cause |
|---|---|---|---|
| `inbox-sign-in`, `inbox-change-account`, `question-sign-in` | the account with its hidden address on a second line | a heading "Account", the account in a grey row, its text cut off after "Signed in" | upstream's new account part, see section 2 |
| `form`, `form-picked` | "Or type a custom answer" | "Type your answer" | upstream's `4e0c6b6833f` (#64347) |
| `settled` | conversation right above the message box | 116 points higher | not looked up |
| `tool-row` | the tool's answer names `projectId` for every thread | it names `creationSource` instead | fits upstream's `61c0857569b` (#64640) |

Against `main`, five screens also read "Worked for 0s" instead of a number of ms. That is upstream's #65142 from section 1, newer than test 3. The text is covered, so those screens count as the same.

### Every screen, and what is covered on it

| Screen | Test 2 against before | Test 3 against before | Test 3 against `main` | Covered |
|---|---|---|---|---|
| `chats` | same | same | same | nothing |
| `chats-group-folded` | same | same | same | nothing |
| `chats-search` | same | same | same | nothing |
| `bots` | same | same | same | nothing |
| `bots-all` | same | same | same | nothing |
| `bots-finance` | same | same | same | nothing |
| `inbox` | same | same | same | nothing |
| `inbox-question` | same | same | same | nothing |
| `inbox-sign-in` | same | account row | same | nothing |
| `inbox-task` | same | same | same | nothing |
| `inbox-change-account` | same | account row | same | nothing |
| `inbox-history` | same | same | same | nothing |
| `today` | same | same | same | "Updated at" and its time |
| `thread` | same | same | same | clock times |
| `question-out-of-view` | same | same | same | clock times |
| `question` | same | same | same | "Worked for …", clock times |
| `question-sign-in` | same | account row | same | "Worked for …", clock times |
| `question-task` | same | same | same | "Worked for …", clock times |
| `draft-card` | same | same | same | "Worked for …", clock times |
| `inbox-draft` | same | same | same | nothing |
| `message-slash` | same | 44 points lower | 44 points lower | clock times |
| `message-mention` | same | 44 points lower | 44 points lower | clock times |
| `answer-slash` | same | same | same | clock times |
| `settings-thread-rows` | same | same | same | nothing |
| `form` | same | text in the answer field | same | "Working for …", clock times |
| `form-picked` | same | text in the answer field | same | "Working for …", clock times |
| `chats-needs-you` | same | same | same | nothing |
| `settled` | same | 116 points higher | same | clock times |
| `tool-row` | same | 44 points lower, and the tool's answer | 44 points lower | "Worked for …", clock times |

The battery icon is covered on every screen.

### How it ran

- Each version ran its own JavaScript and its own server. Test 2 ran on the practice copy's native build, because their 127 native inputs are identical. Test 3 and `main` ran on their own builds.
- Each screen was opened once per version.

### Not checked

- The same list as in section 1: `mobile-nitro`, dark appearance, other languages, iPad, Android, motion and speed.
- What the web lost in this round (the rule the judge found) has no counterpart in these 29 screens that I know of. I didn't look for one.

## 5. The reference for test 3: the real fork on the same upstream version

Taken Sunday, December 27, 6:26 to 6:48 AM. The reference is `d9d54422d82`, the real fork on `v0.1.18-nightly.20261224.6746`. Test 3 is round 4's `cdc9d51fb11`.

**Result: all 29 screens match. Three of them can sit 44 points lower, in both versions, depending on timing.**

| Step | Result |
|---|---|
| First comparison, each screen once | 25 of 29 the same |
| `chats-search`, taken again | the same, 0 pixels. The first time this check lost a typed letter ("paer") |
| `message-slash`, `message-mention`, `tool-row`, opened three more times per version, in turn | both versions show the same two heights on the menus |

### How often the conversation sat 44 points too low

| Version | `message-slash` and `message-mention` | `tool-row` |
|---|---|---|
| Test 3, `cdc9d51fb11` | 7 of 8 | 1 of 4 |
| The real fork, `d9d54422d82` | 4 of 8 | 0 of 4 |
| `main`, four passes of `eba135d4f0b` and `dc0e7c4cbe9` | 0 of 8 | 0 of 4 |

- `main` has upstream's fix `a20aa8e8627` (#65248). The two versions on 6746 don't, and have the same line of code. Upstream's own note on the fix says the real height can arrive after the first layout, which fits what is seen here.
- On `tool-row` only test 3 showed it, once. I take it for the same cause, because it is the same 44 points, but I haven't seen it there in the real fork.
- 7 of 8 against 4 of 8 is too few tries to say that test 3 does it more often.
- Picture: `pairs/reference-shift.png` (the real fork without and with the shift, then test 3 without and with it).

### For round 5

- Compare test 3 with `d9d54422d82`, not with `main`. On these three screens, both heights are right: 237 or 281 points on the menus, 340 or 384 on `tool-row`. If a single run differs there by exactly 44 points, open the screen again before calling it a change.
- Kept on the M5: the app `native/apps/d9d54422d82.app` and the pictures `round4/d9d54422d82/` in `work/iphone-1224/screens/`. Pushed: `pictures/round4/d9d54422d82/`.
- `today` shows the date. For round 5 the reference has to be photographed again on that day, which takes about 6 minutes and needs no build.

### How it ran

- The real fork needed its own native build. Two native inputs differ from test 3, both without effect on the app: a comment in `T3SidebarTabBarView.swift`, and a function in `app.config.fork.ts`. The finished app settings of both versions are identical.
- The M5 was busy with other jobs during the first pictures.

### Not checked

- The same list as in section 1.
