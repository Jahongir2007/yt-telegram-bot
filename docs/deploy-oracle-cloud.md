# Deploy on Oracle Cloud (free, 24/7)

This guide puts the bot on an Oracle Cloud ARM server with **2 CPUs and 12 GB RAM**. That fits Oracle's
*Always Free* allowance, so it keeps running for **$0/month after the free trial ends**, as long as you
stay inside the limits below.

At the end you will have:

- the bot running as a system service that restarts by itself after a crash or a reboot
- yt-dlp updating itself every day, because old versions stop working with YouTube
- one command to deploy new code from GitHub

About 30 minutes of work. Everything on the server is copy and paste.

## What it costs

| Period | What you get | You pay |
|---|---|---|
| First 30 days (free trial) | US$300 of credit for any Oracle service | $0 |
| After the trial, inside Always Free limits | ARM VM with up to 2 OCPU + 12 GB RAM, 200 GB disk, 10 TB outgoing traffic per month | **$0/month** |
| If you went over the limits (paid account only) | Same VM billed normally | about **$36/month** for 2 OCPU + 12 GB* |

\*Oracle lists Ampere A1 at about $0.013 per OCPU per hour and $0.002 per GB of RAM per hour:
2 × 0.013 × 730 h + 12 × 0.002 × 730 h ≈ $36. Check the [Oracle cost estimator](https://www.oracle.com/cloud/costestimator.html)
for today's prices.

What this means in practice:

- **Stay on the free account and keep to one VM with 2 OCPU / 12 GB: you can't be charged.**
  A free account can't create paid resources after the trial.
- Oracle reportedly cut the free ARM allowance from 4 OCPU / 24 GB to **2 OCPU / 12 GB** in 2026.
  Some Oracle pages still show the old numbers. Stay at 2 / 12 to be safe; free accounts over the
  limit have had their ARM instances disabled.
- Only create things marked **"Always Free-eligible"**. Anything else made with trial credit is
  deleted when the 30 days end, unless you upgrade.
- Traffic: each video is downloaded (incoming traffic is free) and uploaded to Telegram (outgoing).
  10 TB/month is about 200,000 videos of 50 MB, so it won't run out.

## Before you start

- A Visa or Mastercard credit/debit card. Oracle uses it only to verify you, but prepaid and virtual
  cards are often rejected.
- Your bot token from @BotFather.
- **Know the risk:** YouTube blocks many cloud server IPs ("Sign in to confirm you're not a bot").
  Step 5 tests this before you rely on the server. See [If YouTube blocks the server](#if-youtube-blocks-the-server).

## 1. Create the Oracle account

1. Go to https://signup.cloud.oracle.com and sign up.
2. **Choose your Home Region carefully. You can't change it later**, and free ARM servers only
   exist in the home region. Pick one close to you. Very popular regions (Frankfurt, Ashburn, …)
   often have "Out of capacity" problems, so a less busy region near you can be easier.
3. Verify the card. Oracle may place a small temporary hold that is returned.

The account can take a few minutes to become active.

## 2. Create the server

1. In the Oracle console, open **☰ → Compute → Instances → Create instance**.
2. **Name:** `yt-bot`
3. **Image and shape → Edit:**
   - Image: **Change image → Ubuntu → Canonical Ubuntu 24.04** (the normal one, not "Minimal").
   - Shape: **Change shape → Ampere → VM.Standard.A1.Flex**, then set **2 OCPUs** and **12 GB memory**.
     Check that it says **Always Free-eligible**.
4. **Networking:** keep the defaults (new virtual cloud network, new public subnet) and make sure
   **Automatically assign public IPv4 address** is on. No ports need opening: the bot only makes
   outgoing connections to Telegram.
5. **Add SSH keys:** choose **Generate a key pair for me** and click **Download private key**.
   Keep this file safe; it's the only way into the server.
6. **Boot volume:** leave the default size (about 50 GB, free up to 200 GB).
7. Click **Create**. After a minute or two the state turns green (**Running**).
   Copy the **Public IP address** from the instance page.

**"Out of capacity for shape VM.Standard.A1.Flex"?** That means Oracle has no free ARM servers
in that region right now, and it is common. Try another **availability domain** in the
placement section, try again later (early morning often works), or start with 1 OCPU / 6 GB and
increase it later with **Edit → Shape**.

## 3. Connect from Windows

Open PowerShell. Move the key you downloaded somewhere safe and make it private to you
(SSH refuses keys that other users can read):

```powershell
mkdir $HOME\.ssh -Force
move $HOME\Downloads\ssh-key-*.key $HOME\.ssh\oracle-yt-bot.key
icacls $HOME\.ssh\oracle-yt-bot.key /inheritance:r /grant:r "$($env:USERNAME):(R)"
```

Connect (replace the IP with yours, and type `yes` the first time):

```powershell
ssh -i $HOME\.ssh\oracle-yt-bot.key ubuntu@YOUR_PUBLIC_IP
```

You are now on the server. Everything from here runs there.

## 4. Install the bot

```bash
git clone https://github.com/Jahongir2007/yt-telegram-bot.git
cd yt-telegram-bot
bash deploy/setup.sh
```

[`deploy/setup.sh`](../deploy/setup.sh) installs ffmpeg, Node.js 24 and yt-dlp (the ARM build), runs
`npm ci`, and installs two services: `yt-bot` for the bot and a daily yt-dlp update. It's safe to run
again later.

## 5. Test YouTube from the server

Do this before going further. It downloads nothing, it only asks YouTube for the video's details:

```bash
yt-dlp --js-runtimes node --simulate "https://www.youtube.com/watch?v=jNQXAC9IVRw"
```

- It ends with a line like `[info] jNQXAC9IVRw: Downloading 1 format(s): ...` and no `ERROR`:
  YouTube works from this server. Continue.
- `Sign in to confirm you're not a bot`: YouTube is blocking Oracle's IP. See
  [If YouTube blocks the server](#if-youtube-blocks-the-server).

## 6. Start the bot

**First stop the bot on your home PC** (`pm2 stop yt-bot`, or close its window). Two copies running
with the same token fight each other, and you will see `409: Conflict` errors.

Put your token in `.env`:

```bash
nano .env
```

Set `BOT_TOKEN=...`, then save with **Ctrl+O, Enter** and exit with **Ctrl+X**. Start the bot and
watch its log:

```bash
sudo systemctl restart yt-bot
journalctl -u yt-bot -f
```

You should see the yt-dlp/ffmpeg versions and then `Running as @yourbot`. Press **Ctrl+C** to stop
watching (the bot keeps running). Send your bot a YouTube link to try it.

You can now close the SSH window. The bot runs 24/7, and starts again by itself after a reboot.

## Everyday commands

Run these on the server, inside `yt-telegram-bot`:

| What | Command |
|---|---|
| See the live log | `journalctl -u yt-bot -f` |
| Is it running? | `systemctl status yt-bot` |
| Restart | `sudo systemctl restart yt-bot` |
| Stop | `sudo systemctl stop yt-bot` |
| Deploy the latest code from GitHub | `bash deploy/update.sh` |
| Update yt-dlp right now | `sudo yt-dlp -U` |

Your workflow for changes: edit and `git push` on your PC, then SSH in and run `bash deploy/update.sh`.

## Keeping it free and running

- **Stay within 2 OCPU / 12 GB in total** across all ARM instances, and don't create anything that
  isn't "Always Free-eligible".
- **Log in to the Oracle console at least once a month.** Free accounts that look abandoned can be
  suspended.
- **Idle servers can be reclaimed.** Oracle may stop an Always Free VM if, for 7 days, its CPU,
  network *and* memory use are all under 20%. A small bot can look idle, so this can happen to
  you. Oracle emails you first. If it happens, create a new VM and repeat steps 3–6: your code
  is on GitHub, so it takes about 10 minutes. Upgrading to a Pay As You Go account is often
  reported to stop this and to make "Out of capacity" errors rarer. Oracle doesn't officially
  promise that, and on a paid account anything beyond the free limits is billed. If you upgrade,
  set a budget alert: **☰ → Billing & Cost Management → Budgets → Create budget**, for example $1.

## If YouTube blocks the server

Try these in order:

1. **Cookies.** In a browser on your PC, sign in to YouTube with a **throwaway** Google account
   (it may get flagged). Export cookies for youtube.com with a "cookies.txt" browser extension, then
   copy the file to the server from PowerShell:
   ```powershell
   scp -i $HOME\.ssh\oracle-yt-bot.key cookies.txt ubuntu@YOUR_PUBLIC_IP:~/yt-telegram-bot/
   ```
   On the server, add `YT_COOKIES=./cookies.txt` to `.env` and run `sudo systemctl restart yt-bot`.
2. **A residential proxy.** Put it in `.env` as `YT_PROXY=http://user:pass@host:port`. These are
   billed per GB and video uses a lot, so this can cost more than the server would.
3. **Run the bot at home instead.** A home internet connection is rarely blocked.

## Troubleshooting

| Problem | Fix |
|---|---|
| `409: Conflict: terminated by other getUpdates request` | The bot is running somewhere else too (your PC?). Stop the other copy. |
| `UNPROTECTED PRIVATE KEY FILE` when connecting | Run the `icacls` command from step 3 again. |
| `Connection timed out` when connecting | Check the public IP, and that the instance is **Running**. |
| Log shows `"yt-dlp" was not found` | Run `bash deploy/setup.sh` again. |
| `401: Unauthorized` in the log | The token in `.env` is wrong. Fix it and restart. |
| The bot replies "Something went wrong" | `journalctl -u yt-bot -n 50` shows the real error. |

## Sources

- [Oracle Cloud Free Tier](https://docs.oracle.com/iaas/Content/FreeTier/freetier.htm) and
  [Always Free resources](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm)
  (limits, idle reclamation)
- [What happens when the free trial ends](https://docs.oracle.com/iaas/Content/GSG/Tasks/signingup_topic-What_Happens_When_the_Promotion_Expires.htm)
- [InfoQ: Oracle halves free-tier Ampere A1 limits (July 2026)](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- [Oracle IaaS prices](https://www.oracle.com/cloud/iaas-paas/) (Ampere A1 hourly rates)
