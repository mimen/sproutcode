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

Not photographed yet.
