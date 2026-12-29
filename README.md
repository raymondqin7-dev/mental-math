# Mental math practice

A Zetamac-style practice site with three modes on one page: arithmetic, fractions to decimals, and estimation. It runs in any browser, works on phones, and keeps working without an internet connection after the first visit.

**Open it here: https://raymondqin7-dev.github.io/mental-math/**

| Settings and history | An estimation round in dark mode | On a phone |
| :---: | :---: | :---: |
| <img src="docs/settings.png" width="290" alt="The settings screen: three tabs, the Zetamac default preset, and a plot of past scores"> | <img src="docs/round-dark.png" width="290" alt="A path length question in dark mode, answered with a lower and an upper bound"> | <img src="docs/phone.png" width="170" alt="A fraction problem on a phone, with a button for the fraction bar and a Submit button"> |

## The three modes

Each mode is a tab. The settings of the open tab are on the same page, and a round takes their place when Start is pressed. On a computer the round is shown large, in the middle of the window.

### Arithmetic

- Tick any of addition, subtraction, multiplication and division, and set the ranges, the same way as on Zetamac. Subtraction problems are addition problems in reverse and division problems are multiplication problems in reverse, so the answers are whole numbers and never negative.
- **Include fractions** and **Include decimals** add problems such as `7/12 − 1/3` and `7.08 ÷ 1.2`. When either box is ticked, about 35% of the problems are of those kinds and 65% are regular ones. That mix is fixed.
- A fraction answer is typed like `7/4`. It does not have to be simplified (`14/8` counts), and an exact decimal counts too (`1.75`). Mixed numbers are not used.
- A fraction that divides is printed in brackets, as in `8 ÷ (2/3)`, so the problem can only be read one way.

### Fractions to decimals

- **Fraction to decimal** (`3 / 7 = 0.____`). The `0.` is already printed, so only the digits after the point are typed. The answer is **rounded** to the number of decimal places chosen (1 to 5). For example 2/3 to 4 places is `6667`.
- **Decimal to fraction** (`0.3750 = ____`). Any fraction that rounds to the decimal shown counts, simplified or not, so `3/8` and `6/16` are both right.
- The numerators and denominators come from the two ranges in the settings. The numerator is always smaller than the denominator. A fraction that would round to 0 or to 1 is never asked.

### Estimation

Tick the kinds of question wanted and set a range for each.

| Kind | What is asked | Its setting |
| --- | --- | --- |
| Multiplication and division | `214 × 6,373` or `66,079 ÷ 0.38584` | How many digits the numbers have |
| Large numbers | A product of two or three numbers, or a sum of five to ten numbers | How many digits the answer has |
| Powers of numbers and fractions | `18^8`, `0.81^9`, `(1/6)^2` | The range of the exponent |
| Visual estimation | A grid of dice, colored shapes or coins to count or add up by eye | The number of rows and columns |
| Path length | The length of a line with right-angle turns from a green dot to a red dot, read against a scale bar | The number of turns, and the length the scale bar stands for |

## Answering and scoring

| Setting | Choices |
| --- | --- |
| Answer style | Auto submit, or Manual submit |
| Question type | Free response, or Multiple choice |
| Scoring | 1 / 0, or 1 / −1. Estimation also has Intervals and Closeness |
| Time limit | Seconds for the whole round. 0 means unlimited |
| Number of questions | 0 means the round runs until the time is up |
| Timer per question | Seconds for each question. 0 means off |

**Auto submit** works the Zetamac way. The question moves on the moment the typed answer is right, and each right answer is 1 point. A wrong answer just stays in the box until it is fixed, and no points are ever lost.

- In fractions to decimals, every decimal place has to be typed, so 1/4 to 4 places is `2500`.
- In estimation, a **tolerance** is set, such as 5%. The question moves on as soon as the typed number is within that tolerance of the answer.

**Manual submit** means typing the answer and pressing Enter or the Submit button. There is one try per question. A right answer is 1 point. A wrong answer is 0 points with **1 / 0** scoring, or loses a point with **1 / −1** scoring.

**Multiple choice** shows four different options, and exactly one of them is right. Click one, or press 1, 2, 3 or 4. It is scored 1 / 0 or 1 / −1. In estimation the right option is the one closest to the answer.

**Estimation with manual submit** has two scoring systems of its own:

- **Intervals.** Type a lower bound and an upper bound. If the answer is inside the range, the score is the lower bound divided by the upper bound, so a tight range scores close to 1. If the answer is outside the range, the score is 0. A lower bound of 0 always scores 0.
- **Closeness.** Type one number. An exact answer scores 1, and the score falls in a straight line to 0 at the **cutoff**. With a cutoff of 20%, an answer that is 5% off scores 0.75.

**The limits** work like this:

- With the time limit and the number of questions both at 0, the round runs until **End** is pressed.
- When the timer for a question runs out, the question is marked "out of time" for 0 points and the next one comes up.
- When any clock runs out, a right answer that is already in the box still counts. Running out of time never loses points.

**During a round**, the **Reset** button or the **Esc** key starts the round again with the same settings. The **End** button stops it. A line under the answer box shows the previous question and its answer.

**At the end**, the score is shown with two buttons, **Try again** and **Change settings**. "Review answers" lists every question of the round with the answer given and the right answer.

If a setting is not valid when Start is pressed, a box is drawn around it with a short note, and the round does not start.

## Presets and history

Each mode comes with one preset:

| Mode | Preset | Settings |
| --- | --- | --- |
| Arithmetic | Zetamac default | Addition and subtraction with 2 to 100, multiplication and division with 2 to 12 times 2 to 100, auto submit, 120 seconds |
| Fractions to decimals | 4 places, denominators to 99 | Fraction to decimal, numerators 1 to 10, denominators 2 to 99, 4 decimal places, auto submit, 120 seconds |
| Estimation | Intervals, 18 questions | All five kinds, interval scoring, 18 questions, 60 seconds for each question |

- **Save as new preset** keeps the settings on screen under a name of your choice. Each mode has its own list of presets. Saved presets can be deleted, the three above cannot.
- Every preset has its own **history**, saved ones included. Each finished round adds its score, and the settings screen shows the best score, the average, and a plot of the latest 60 rounds.
- With auto submit, a set number of questions and no clock, every finished round has the same score. For those presets the time taken is kept instead, and lower is better.
- A round that is ended early or restarted is not added to the history. A round with no limits at all counts when End is pressed.
- Settings that were changed but not saved show as "Custom (not saved)". Their rounds are not added to any history.

## Keys

| Key | What it does |
| --- | --- |
| Enter | Submits the answer. With intervals, Enter in the lower bound moves to the upper bound first |
| Esc | Starts the round again |
| 1 to 4 | Picks an option in multiple choice |

## Phones and tablets

The page fits small screens, and the round stays at the top of the screen, clear of the keypad. Answer boxes bring up the number keypad, a `/` button appears for fraction answers because number keypads have no such key, and there is a Submit button because they have no Enter key either. For a question with a picture the keypad stays closed until the answer box is tapped, so the picture is not covered.

To put it on the home screen:

- **iPhone or iPad:** open the site in Safari, tap Share, then "Add to Home Screen".
- **Android:** open the site in Chrome, tap the menu, then "Add to Home screen".

The site has no icon yet, so the home screen shows a plain one.

## Offline use

After one visit with an internet connection, the browser keeps a copy of the site. The note at the bottom of the settings screen then reads "This page is saved for offline use." From then on the same address opens with no connection. With a connection, the newest version is always loaded.

## Where the data is kept

Presets, histories, the dark mode choice and the last settings are stored by the browser on the device, for this site only. Nothing is sent anywhere and there is no account.

- Another browser or another device starts with an empty history.
- Clearing the browser's site data erases the presets and histories.
- On an iPhone, the home screen version keeps its own data, separate from Safari.

## Files

There is no build step and no library. The site is plain HTML, CSS and JavaScript.

| File | What it is |
| --- | --- |
| `index.html` | The page |
| `style.css` | The look, in light and dark |
| `js/util.js` | Helpers: random numbers, exact fractions, number formatting |
| `js/questions.js` | Makes the questions and the multiple choice options, and checks answers |
| `js/settings.js` | The default settings, the built-in presets, and the checks made when Start is pressed |
| `js/engine.js` | Runs a round: scoring and the clocks |
| `js/store.js` | Saves presets, histories and preferences in the browser |
| `js/draw.js` | Draws the pictures and the history plot |
| `js/app.js` | Connects the page to all of the above |
| `sw.js` | Offline support |
| `manifest.webmanifest` | Lets a phone add the site to its home screen |
| `tests/` | The tests. Not part of the site |
| `docs/` | The pictures in this README |

## Running it on a computer

Opening `index.html` straight from the folder works. Offline copies are only made when the page comes from a web address, so to try that part, start the small server that comes with the tests (it needs [Node.js](https://nodejs.org)):

```
node tests/server.js
```

Then open http://localhost:8000.

## Tests

```
node tests/unit.js
```

runs 56 checks of the logic. Each one tries thousands of random questions and compares the app's answers with a separate exact calculator. `SEED=5 node tests/unit.js` uses different random questions, and `N=100000 node tests/unit.js` uses more of them.

```
npm install --no-save playwright
npx playwright install chromium
node tests/e2e.js
```

runs 31 tests that click through the real page in a browser: every mode and scoring system, the clocks, presets and histories, invalid settings, dark mode, computer windows of four sizes, phone-sized screens with touch, offline use, and blocked or damaged browser storage. It takes about two and a half minutes. `SHOTS=shots node tests/e2e.js` also saves screenshots to a folder.

The browser tests run in Chromium, including its imitation of phone screens. The site has not been tried by these tests in Safari or Firefox, or on a real phone.

## Changing the site

GitHub Pages serves the `main` branch, so every change pushed to `main` is live a minute or two later. A browser can keep showing the old version for up to about ten minutes.

When a new file is added that the page needs, add it to the `FILES` list in `sw.js` so that it is saved for offline use too.

## Not decided yet

- An icon for the browser tab and the home screen.
