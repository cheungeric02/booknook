# Setting up Book Nook reminders

Book Nook's reminders are sent by a small program that runs on Cloudflare. This guide sets it up using only the
Cloudflare website. It should fit in Cloudflare's free plan.

Cloudflare changes its website now and then, so a button may have a slightly different name. If you can't find a page,
use the search box in the dashboard.

## 1. Make up a setup code

The setup code keeps strangers out. Use at least 20 characters: plain letters, numbers and dashes only. Four or five
unrelated words joined with dashes work well. Keep it somewhere safe. Don't put it in a file in this project, because
the project is public.

## 2. Create a Cloudflare account

1. Go to https://dash.cloudflare.com/sign-up, enter an email and a password, and select **Create Account**.
2. Open the email Cloudflare sends you and confirm your address.

## 3. Choose the web address

1. Go to **Workers & Pages**.
2. Find **Your subdomain** and look at the name. It becomes part of the service's address, and that address will be
   visible to the public. If it contains your name or email, select **Change** and pick something neutral.

If you don't see **Your subdomain** yet, do step 4 first and then come back.

## 4. Create the Worker and paste in the code

1. In **Workers & Pages**, select **Create application**.
2. Select **Start with Hello World!**, then **Get started**.
3. Name it `booknook-reminders` and select **Deploy**.
4. Open the new Worker and select **Edit code**.
5. Delete everything in the editor. Open `worker.js` from this folder, copy all of it, and paste it in.
6. Select **Deploy**.

## 5. Create the storage

1. Go to the **Workers KV** page and select **Create instance**.
2. Name it `booknook-reminders` and select **Create**.

## 6. Connect the storage to the Worker

1. Go back to **Workers & Pages** and open `booknook-reminders`.
2. Open the **Bindings** tab and select **Add binding**.
3. Select **KV namespace**, then **Add binding**.
4. For **Variable name**, type `KV` in capital letters. Choose `booknook-reminders` from the list.
5. Select **Add binding**.

## 7. Add the setup code

1. In the same Worker, open **Settings**.
2. Next to **Variables and Secrets**, select **Add**.
3. For the type, choose **Secret**. For **Variable name**, type `SETUP_CODE`. For **Value**, type your setup code.
4. Select **Deploy**.

## 8. Add the schedule

1. Still in **Settings**, find **Trigger Events** (it may be called **Triggers**).
2. Add a **Cron Trigger**. If you're asked for a cron expression, enter `*/5 * * * *`, which means every 5 minutes.
3. Save it. Add only one.

Cloudflare can take up to 15 minutes to start a new schedule.

## 9. Check that it works

Wait about 25 minutes. Then open the Worker's address with `/key` at the end, like this:

    https://booknook-reminders.YOUR-SUBDOMAIN.workers.dev/key

| What you see | What it means |
| --- | --- |
| `{"key":"B…"}` | It works. |
| `{"error":"getting-ready"}` | The storage and code are in place, but the schedule hasn't run yet or ran only a moment ago. Wait 10 minutes. If it stays like this, check step 8. |
| `{"error":"not-set-up"}` | The storage or the setup code is missing. Check that the names in steps 6 and 7 are exactly `KV` and `SETUP_CODE`. |
| "Hello World!" | The code wasn't published. Repeat step 4, parts 4 to 6. |

The key you see is meant to be public. The address can be shared with whoever looks after Book Nook. The setup code
goes only to the person who will type it into the app.

## Later

- **New version of the code:** repeat step 4, parts 4 to 6. Everything else stays as it is.
- **New setup code:** change `SETUP_CODE` in step 7, then type the new code into the app.
- **Turn everything off:** delete the `SETUP_CODE` secret. Nothing is sent without it.
- **Don't delete the storage.** It holds the key that phones are signed up with. Without it, every phone has to turn
  notifications off and on again.
- **Trying it with a test copy of the app:** add another variable the way you did in step 7, but choose plain text as the
  type, not Secret. Name it `EXTRA_ORIGIN` and enter the test copy's address, such as `https://example.github.io`. Remove it when
  you're done.
