<p align="center"><img src="docs/hero.jpg" alt="Ustad Ji in the bazaar at night, beside towers of gold coins" width="100%"></p>

# Ustad Ji (استاد جی) 🥸

### *"Sales gir gayi? Fikar na karo. Main dekhta hoon!"*

**Every shop has a leak. Ustad Ji finds it, fixes it with you, and then proves whether his own idea worked.**

### 👉 [Meet him live](https://ustad-ji-kieiqd2xha-uc.a.run.app)

**Built by Amina Abru**, solo, for GDG Peshawar BuildSprint 2026, Category 2: Merchant Growth. Idea, product decisions, testing and deployment by Amina. Claude was used as a coding assistant. The agent runs on Gemini (Vertex AI) and Google Cloud Run.

> In Pakistan, "Ustad Ji" is the expert you call when something is broken. This one fixes sales. All shops use mock data, and nothing is ever sent to a customer.

## 🎬 The story in 30 seconds

**Owner:** "Sales are down 20%. It must be the weather."

**Ustad Ji:** "I checked. Rain explains only 2.1%. **214 good customers left you.** Purane gahak aise ghayab hue, jaise shaadi mein khana!"

**Owner:** "Then give everyone 45% off!"

**Margin Guardian:** "**No.** You would lose money on every sale."

**Ustad Ji:** "20% off, only for lost customers. I will hold some back, so we know the truth."

*Two simulated weeks later...*

**Ustad Ji:** "It looks like Rs 9,232. But Rs 7,424 would have come anyway. The real extra profit is **Rs 1,808**. I stopped it where it failed."

Most tools would have shown you the Rs 9,232.

## 💪 His powers

| | Power | What he does |
|---|---|---|
| ⏳ | **Time Machine** | Replays your past weeks and shows when he would have caught the problem |
| 🎲 | **1,000 Futures** | Rehearses an offer 1,000 times before you spend a rupee |
| 🛡️ | **Margin Guardian** | Blocks any offer that breaks your limits, even his own |
| ⚖️ | **Honest Proof** | Holds customers back to find what the offer really earned |
| 📷 | **Khata Scan** | Turns a photo of a handwritten register into sales data |
| 🎤 | **Your language** | Ask in English, Urdu or Roman Urdu: "Agar 30% discount doon to?" |

| ⏳ Time Machine | 🎲 1,000 Futures | ⚖️ Honest Proof |
|---|---|---|
| ![Time Machine](docs/time_machine.jpg) | ![1,000 Futures](docs/futures.jpg) | ![Real extra profit](docs/proof.jpg) |

## 🧠 Who does what

| Gemini thinks | Python counts | The owner decides |
|---|---|---|
| Chooses the steps, understands the owner, explains, reads the khata | Every number, every limit, every check | Nothing starts without approval |

If Gemini fails, fixed rules take over and the page says so.

## 🔧 How he works

1. **Listens.** The owner says what he thinks is wrong. The agent tests that theory fairly.
2. **Finds the leak.** It checks the weather, lost customers, discounts that lose money and quiet days, then sizes each leak in rupees.
3. **Makes an offer.** Margin Guardian blocks anything outside the owner's limits.
4. **Listens again.** The owner can refuse in English or Roman Urdu: "15% se zyada nahi, budget 40 hazar".
5. **Runs a fair trial.** After approval, one customer in three is held back and gets no offer.
6. **Judges himself.** He keeps, narrows or stops his own offer. He can only shrink an approved offer, never grow it.
7. **Remembers.** He moves to the next leak and tries something different where the first idea failed.

### A whole journey: the bakery

| Stop | What it tried | Real extra profit |
|---|---|---|
| 1 | 20% off for customers who stopped coming | Rs 2,123 |
| 2 | 20% off on quiet Mondays | -Rs 5,710, stopped |
| 3 | A free coffee on Mondays, because the discount failed | Rs 4,337 |
| 4 | 20% off in place of a 45% sale that earned almost nothing | Rs 24,368 |
| | **Total, failure included** | **Rs 25,118** |

These weeks are simulated. An uploaded business can be judged on its own real sales instead.

The first offer ends differently in the other four businesses:

| Business | Leak | How it ends |
|---|---|---|
| Restaurant | 214 customers stopped coming. Rain explains only 2.1% of the drop | The offer works for some, so it is narrowed |
| Salon | Tuesdays sell Rs 18,000, a typical day Rs 45,000 | People only moved their visit to Tuesday. The offer is stopped, and a gift is tried next |
| Clothing shop | A 40% sale raised sales 12% but cut profit 60% | 20% off earns more, so it is kept |
| Tea house | None worth fixing. Rain explains 93.7% of the drop | "Keep your money" |

### Big businesses: head office first, then one branch

Four invented national companies are built in, with **100 branches and about 150,000 mock sales**: restaurants, supermarkets, fashion stores and pharmacies.

1. **The agent starts at head office.** It reads every branch, tests whether the whole company is falling or only some branches, and leaves out branches where rain explains the drop.
2. **It finds the leak in each branch**, even where sales look healthy but a discount or a quiet day loses money.
3. **It goes where the most money is leaking.** For the restaurants, 3 of 24 branches hold 60% of the leak.
4. **It opens that branch's own sales file** and runs the full visit: diagnosis, offer, owner's approval, a fair test and an honest verdict.
5. **It names the other branches with the same leak.** The offer is tested there next, never copied blindly.

The step endpoint keeps nothing between calls: the page sends the steps already done and any server can do the next one. The saved facts about all branches (`app/data/chains.json`) come from the same leak finder that the agent uses, and a test rebuilds every sales file to check them. The companies, branches and numbers are invented.

On the page each branch is a lit tower on a model table. Height is sales, red is leaking, blue is rain.

### Ask Ustad Ji anything

`POST /api/advice` answers questions about one business or a whole company, in English or Roman Urdu: "Agar 30% discount doon to?", "Karachi ki sab se achi branch?", "Which day is weakest?"

- **11 read-only tools.** Gemini chooses up to three for one question and joins the results. Without Gemini, simple rules choose.
- **A real what-if.** An owner's idea goes through the same Margin Guardian as the agent's own offers. If it breaks a rule, he gets the closest offer that fits.
- **No guessing.** Questions about competitors or the future get an honest "I can't". Gemini's wording is thrown away if it contains a number of its own.
- **Evidence.** Each answer lists the tools, their inputs and their results.

### Evidence that cannot be changed quietly

`GET /api/runs/{id}/evidence` downloads every step, reason, number, check and approval of a run. Each entry is sealed with a SHA-256 fingerprint of itself and the seal before it, so any later change can be seen.

### Built to carry load

- The whole test suite passes on SQLite and on PostgreSQL 16.
- 200 owners at once, sent at random to two servers that share PostgreSQL, all finished the whole story: 0 failures in 38.5 seconds on a 2-core machine (`scripts/load_test.py`).
- Sales files are kept in memory and read again only when the sales or limits change.
- Every reply has a request number. Unexpected errors show only that number, never private details.
- Limits per visitor and per day protect the Gemini budget.

### Turning Gemini on

- **Cloud Run:** set `GOOGLE_CLOUD_PROJECT`. The service account is used, so there is no key.
- **Anywhere else, such as Vercel:** set `GEMINI_API_KEY` in the host's settings, with a key from AI Studio. Never put a key in the code.

Then Gemini chooses the order of the steps, reads what owners say and writes the explanations. Python still does all the maths, and fixed rules take over if Gemini fails.

### Voice

Ustad Ji speaks short recorded lines in Hindi and Urdu, with captions. They are in `static/voice` and were made with the open-source Kokoro model (Apache 2.0). Sound plays only if the visitor turns it on.

### One campaign for several shops

The brief's own example: a restaurant, a salon and a clothing shop share Rs 50,000. Then the salon refuses anything above 15% and the budget is cut to Rs 40,000.

1. **Examines each shop:** its leak, its three customer groups, and how much lost profit each target customer stands for.
2. **Compares two full plans:** the same money for every shop, or following the return after a fair test for each. The weaker one is ruled out, with both calculations shown.
3. **Checks every shop's own limits.** The clothing shop's 25% idea breaks its margin rule, so it is lowered to 20%.
4. **Waits for every shop.** Each approves only its own part. Nothing starts until all have.
5. **Changes only what it must.** After "The salon says nothing above 15%. Budget is now 40,000.", the clothing shop's part stays exactly the same, so its approval still counts.
6. **Judges the result.** In the simulated two weeks the shops really earn Rs 7,705 more together. The salon's offer fails, and the agent says so and stops it.

| Shared budget | Follow the return reaches | Equal split reaches |
|---|---|---|
| Rs 50,000 | Rs 109,584 of lost profit | Rs 78,934 |
| Rs 40,000, salon at 15% | Rs 88,752 | Rs 68,438 |

"Reaches" means lost profit that an offer is put in front of. It is not a forecast. The page ends with the five points of the Merchant Growth brief, each ticked only when it has really happened, with its evidence.

## Run it

Needs Python 3.11 or newer.

```
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload
```

Open http://localhost:8000. API docs are at http://localhost:8000/docs.

No key or internet is needed: without Gemini, a rule-based planner runs the same tools and the page says so.

## ✅ Test results, failures included

- **Automated tests:** 390 of 390 pass.
- **Test scenarios, local copy, rule-based planner (no Gemini), 29 December 2026:** 18 of 18 runs pass. Some scenarios ran more than once.
- **Live on Cloud Run with Gemini:** the same check was watched for 15 of its 18 runs. All 15 passed, one of them after Gemini did not answer and the fixed rules took over. The last 3 results were not recorded.

| Scenario | Result (local) |
|---|---|
| Questions in the owner's own words, and an honest I can't | Pass |
| Head office: 24 branches checked, the worst one found | Pass |
| The brief: three shops share Rs 50,000, the salon refuses, the budget is cut | Pass |
| Bakery: the whole journey through three leaks | Pass |
| Restaurant: rain cleared, offer refused, repaired, tried and narrowed | Pass |
| Salon: the agent stops its own failed offer | Pass |
| Clothing shop: a smaller discount earns more | Pass |
| Tea house: rain is guilty, so no money is spent | Pass |

**What failed along the way:**

- Gemini first answered too slowly and some of its wording was rejected, so the built-in wording was shown. Fixed by lowering its thinking level and allowing 12 seconds.
- "Which branch needs help first?" was refused by mistake. Fixed.
- An "about to leave" customer warning was wrong on past data, so it was removed.
- By design, the agent's own offer can fail: 20% off on the bakery's quiet Mondays lost Rs 5,710 in the simulated trial, and the agent stopped it.

## Test it

```
python -m pytest
```

The same tests run on PostgreSQL. Use an empty test database, because its tables are deleted:

```
TEST_DATABASE_URL=postgresql://user@localhost/test python -m pytest
```

## Deploy to Cloud Run

Use the Participant Guide's commands if they differ from these.

```
gcloud config set project YOUR_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com aiplatform.googleapis.com

gcloud iam service-accounts create izafa-agent
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member="serviceAccount:izafa-agent@YOUR_PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/aiplatform.user"

gcloud run deploy izafa --source . --region us-central1 \
  --allow-unauthenticated --max-instances 1 --timeout 300 \
  --service-account izafa-agent@YOUR_PROJECT_ID.iam.gserviceaccount.com \
  --set-env-vars GOOGLE_CLOUD_PROJECT=YOUR_PROJECT_ID,GOOGLE_CLOUD_LOCATION=global,GEMINI_MODEL=YOUR_MODEL
```

`YOUR_MODEL` is a fast Gemini model that your project can use and that supports function calling.

Then open the URL in an Incognito window and check that the steps say **"Steps chosen by: Gemini"**. If they say "Rule-based fallback", read the service logs: the model name or the permission is usually wrong.

Record the live results for your submission:

```
python scripts/live_check.py https://YOUR-APP.run.app
```

### Vercel, as a second copy

Import the GitHub repo in Vercel and add a PostgreSQL database, so that `DATABASE_URL` is set. Without it, runs can disappear between requests. This copy uses the rule-based planner, because Gemini signs in through the Cloud Run service account.

### One server or many

Without `DATABASE_URL`, data is stored in a file on one server. Keep `--max-instances 1`, and expect runs and uploads to be cleared when it restarts.

With a PostgreSQL address, every server shares the same data. Store the address in Secret Manager, because it contains a password:

```
gcloud services enable secretmanager.googleapis.com
gcloud secrets create izafa-db --data-file=FILE_WITH_THE_ADDRESS
gcloud secrets add-iam-policy-binding izafa-db \
  --member="serviceAccount:izafa-agent@YOUR_PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
gcloud run services update izafa --region us-central1 \
  --max-instances 10 --set-secrets DATABASE_URL=izafa-db:latest
```

Each server opens up to 5 connections (`DB_POOL_SIZE`), so 10 servers need up to 50.

**Measured locally:** 3 app servers and PostgreSQL 16 sharing a 2-core machine, without Gemini. 100 owners at the same time each finished an analysis, an approval and a trial in about 47 seconds. Four runs in a row had no failures. Repeat it with `scripts/load_test.py`.

## How it works

```
app/domain/   pure Python: sales overview, leaks, offer maths, Margin Guardian, trial, refusals, playbook, simulator
app/data/     database, sample businesses, file import
app/agent/    tools, planners, runner, wording checks, run history, live offer
app/api/      endpoints
static/       the page. stage.js draws the 3D world (flat.js where 3D is not available), app.js tells it what is happening
```

- **Gemini** chooses the next tool, picks its inputs, reads the owner's refusal and writes explanations.
- **Python** does all the maths. Gemini's text is rejected if it contains its own numbers.
- **The server** decides which tools are allowed, and checks every limit again at approval.
- **The playbook** lists the approaches for each leak. A failed one is never repeated in the same journey.
- **The simulator** plays the customers, because mock customers cannot visit. Its chances are hidden from the agent, which only sees who bought.

### Formulas

```
discount  = min(full_bill * discount_pct, discount_cap)
net       = full_bill - discount
margin    = (net - cost of goods - gift) / net
max_cost  = people offered * (discount_cap + gift)

expected without the offer = held-back profit per person * people offered
real extra profit          = profit from people offered - expected without the offer
```

- **Lost customer:** at least 2 visits before and none after. The file is split where a well-used offer ended, otherwise in the middle.
- **Discount leak:** margin below the owner's limit on a running offer.
- **Quiet day:** sells less than 60% of a typical day.
- **Weather is guilty** only if it explains at least 60% of the drop and 3 times more than everything else.
- **Leaks under 5% of sales** are left alone.

## The owner's tools

- **Time machine.** Looks again at the end of every past week with only the sales up to that day, and shows when the leak would have been caught. An early alarm about lost customers counts only if at least 80% of the people named really stayed away.
- **1,000 futures.** Rehearses the offer before approval. Bills and usual visits come from the owner's sales. The extra customers are unknown, so each future draws a different number, from none to 30 in 100. It never reads the simulator's hidden chances. It is a rehearsal, not a forecast.
- **Khata scan.** Gemini reads a photo of a paper register into rows. Code checks every row, doubtful ones are marked, and the owner confirms. Names become codes in the browser. The photo is not stored. It needs Gemini.
- **Try your own offer.** Sliders for discount and smallest bill, checked by Margin Guardian as they move. An offer that breaks a rule cannot be used.
- **Message for your customers.** In Roman Urdu or English. It must state every condition. Wording with its own numbers, false urgency or links is rejected. The app never sends it.
- **Ask by voice.** In Urdu or English, in browsers that support speech recognition. The browser's own speech service turns it into text; this app never receives the recording. Questions in Urdu script work by typing too.

## API

| Method | Path | Request body |
|---|---|---|
| GET | `/api/health` | |
| GET | `/api/businesses` and `/api/businesses/{id}` | |
| POST | `/api/businesses` | Business details plus `csv`, see below |
| POST | `/api/businesses/{id}/sales` | `{"csv": "date,customer,..."}` |
| GET | `/api/example.csv` | |
| POST | `/api/runs` | `{"business_id": "restaurant", "suspect": "weather"}` |
| GET | `/api/runs/{id}` | |
| GET | `/api/runs/{id}/stream?after=0` | |
| POST | `/api/runs/{id}/refuse` | `{"text": "15% se zyada nahi, budget 40 hazar"}` |
| POST | `/api/runs/{id}/approve` | `{"plan_version": 3}` |
| POST | `/api/runs/{id}/next` | Judges on newer real sales, or simulates two weeks |
| POST | `/api/runs/{id}/continue` | Moves to the next leak |
| GET | `/api/businesses/{id}/time-machine?leak=lost_customers` | When the leak would have been caught |
| POST | `/api/khata` | `{"image": "<base64 photo>"}`. Rows for the owner to check |
| GET | `/api/runs/{id}/futures` | The current offer in 1,000 possible fortnights |
| POST | `/api/runs/{id}/try` | `{"discount_pct": 15, "min_bill": 1200, "gift": false}`. Checks the owner's own offer, saves nothing |
| POST | `/api/runs/{id}/own` | The same body. Replaces the agent's offer if every check passes. It still needs approval |
| GET | `/api/runs/{id}/message?language=roman` | A message to copy, `roman` or `english`. Nothing is sent |
| GET | `/api/runs/{id}/offer-list.csv` | Who gets the offer, with a ready message for each |
| POST | `/api/runs/{id}/ask` | `{"question": "Was it the rain?"}` |
| GET | `/api/runs/{id}/campaign` | |
| POST | `/api/runs/{id}/redeem` | `{"code": "2AKG92", "bill": 1500}` |
| POST | `/api/runs/{id}/stop` | |

`suspect` is `weather`, `competitor`, `lost_customers`, `discounts` or `quiet_day`.

The stream does the agent's work and sends each step as a server-sent event. Open it after starting a run, after a refusal and after `next`. Full request and response shapes are at `/docs` when the app is running.

### Upload format

One row per sale, at least 4 weeks, up to 20,000 rows and 2 MB. Uploads are deleted after 7 days.

| Column | Values |
|---|---|
| date | `2026-11-21` |
| customer | A code. Phone numbers and email addresses are refused |
| amount | Rupees paid |
| offer (optional) | Name of the offer used |
| discount (optional) | Percentage, such as `40` |
| weather (optional) | `rain` or `dry` |

### Judging an offer on real sales

1. Approve the offer, then download the offer list. It says who gets the offer and who must not.
2. Give the offer to those customers yourself. The app never contacts anyone.
3. After at least a week, add your new sales file. It must start after the last day already stored.
4. The agent compares both groups using those sales.

## Limits

- For the sample businesses, the weeks after approval are simulated, and the page says so.
- It knows three kinds of leak and three kinds of offer. It cannot fix problems with staff, quality or stock.
- It does not promise higher sales. It tests an offer and shows what really changed.
- Small groups give an early sign, not proof, and the page says so.
- It sees sales and customers only, not competitors, staff, rent or suppliers.
- Margin is after the cost of goods only.
- There are no user accounts. Anyone with the private link to an upload or a run can open it, so real customers would need sign-in first.

## Credits

- Open source: FastAPI, Uvicorn, Google Gen AI SDK, Psycopg, pytest, HTTPX. Three.js. GSAP with ScrollTrigger (GreenSock standard licence). Fonts: Anton, IBM Plex Mono and Gulzar (SIL Open Font License).
