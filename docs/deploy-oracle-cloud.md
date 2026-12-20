# Deploy on Oracle Cloud with Docker (24/7)

This guide runs the bot in Docker on an Oracle Cloud ARM server with **2 CPUs and 12 GB RAM**, or,
when Oracle has no ARM servers left, on its small free **x86 micro VM** with 1 GB RAM.
Both fit Oracle's *Always Free* allowance, so the server costs **$0/month, also after the free
trial ends**. The only thing you may pay for is a proxy, if YouTube blocks the server's IP.

At the end you will have:

- the bot running in a Docker container that restarts by itself after a crash or a reboot
- yt-dlp updating itself at startup and every 24 hours, because old versions stop working with YouTube
- one command to deploy new code from GitHub

About 30–40 minutes of work. Everything on the server is copy and paste.

## What it costs

| Item | What you get | Cost |
|---|---|---|
| Oracle VM (Always Free) | ARM VM with 2 OCPU + 12 GB RAM, up to 200 GB SSD storage, 10 TB outgoing traffic/month | **$0/month** |
| or: Oracle micro VM (Always Free) | x86 VM.Standard.E2.1.Micro with 1/8 OCPU + 1 GB RAM, same storage and traffic | **$0/month** |
| [Proxy-Seller ISP proxy](https://proxy-seller.com/isp/) (only if YouTube blocks Oracle) | 1 static IP from a home internet provider, unlimited traffic (fair use), up to 1 Gbps | about **$1–3 per IP per month** |
| **Total** | | **$0, or about $3/month with one proxy IP** |

**Storage:** Oracle gives 200 GB of SSD-backed block storage for free, shared by all your VMs.
The VM's boot disk uses about 50 GB of it by default. The bot needs under 2 GB: the Docker image
plus temporary downloads, which are deleted after sending.

**Rules to stay at $0 on Oracle:**

- Keep to **2 OCPU / 12 GB in total** across all ARM VMs. Oracle reportedly cut the free ARM
  allowance from 4 OCPU / 24 GB to 2 / 12 in 2026, and some Oracle pages still show the old
  numbers. Free accounts over the limit have had their ARM VMs disabled.
- Only create things marked **"Always Free-eligible"**. Anything else made with the US$300 trial
  credit is deleted when the 30-day trial ends, unless you upgrade.
- Stay on the free account (don't upgrade to Pay As You Go). A free account can't create paid
  resources after the trial, so you can't be charged by accident.

If you ever did pay for the same VM on a paid account, it would be about $36/month
(2 × $0.013 × 730 h for CPU + 12 × $0.002 × 730 h for RAM).

## Before you start

- A Visa or Mastercard credit/debit card. Oracle uses it only to verify you; prepaid and virtual
  cards are often rejected.
- Your bot token from @BotFather.

## 1. Create the Oracle account

1. Go to https://signup.cloud.oracle.com and sign up.
2. **Choose your Home Region carefully. You can't change it later**, and free ARM servers only
   exist in the home region. Your users never connect to the server, only to Telegram, so pick a
   region in **Europe**, close to Telegram's servers. Amsterdam and Frankfurt are the closest but
   often have "Out of capacity" problems; Milan, Stockholm, Madrid, Marseille, Paris or Zurich work
   almost as well. (Oracle has no region in Central Asia.)
3. Verify the card. Oracle may place a small temporary hold that is returned.

## 2. Create the server

1. In the Oracle console, open **☰ → Compute → Instances → Create instance**.
2. **Name:** `yt-bot`
3. **Image and shape → Edit:**
   - Image: **Change image → Ubuntu → Canonical Ubuntu 24.04** (the normal one, not "Minimal").
   - Shape: **Change shape → Ampere → VM.Standard.A1.Flex**, then set **2 OCPUs** and **12 GB memory**.
     Check that it says **Always Free-eligible**.
4. **Networking:** create the network with Oracle's wizard first. When the network is created
   inside this form, the public IP switch often stays locked.
   - In a **new browser tab**: **☰ → Networking → Virtual cloud networks → Start VCN Wizard →
     Create VCN with Internet Connectivity**, name it `yt-bot-vcn`, then **Next → Create**.
   - Back in the VM form: **Select existing virtual cloud network → `yt-bot-vcn`**, subnet
     **`public subnet-yt-bot-vcn`**, and switch on **Automatically assign public IPv4 address**.
     If the network isn't listed, pick the compartment again or reload the page.
   - No ports need opening: the bot only makes outgoing connections.
5. **Add SSH keys:** choose **Generate a key pair for me** and click **Download private key**.
   Keep this file safe; it's the only way into the server.
6. **Boot volume:** leave the default size (about 50 GB).
7. Click **Create**. When the state turns green (**Running**), copy the **Public IP address**.

**"Out of capacity for shape VM.Standard.A1.Flex"?** Oracle has no free ARM servers in that region
right now, which is common. Click **Save as stack** so you can retry later in one click
(**☰ → Developer Services → Resource Manager → Stacks → Apply**), try again at other times of day,
try 1 OCPU / 6 GB, or use Plan B below today.

### Plan B: the free micro VM

Oracle's small x86 VM is also Always Free and usually has capacity. It's weaker (1/8 CPU, 1 GB RAM),
so the bot runs one download at a time and MP3 conversion is slower, but it's enough for a small bot.
You can move to an ARM server later: everything is in Docker and on GitHub.

Create it like the ARM server above, with these differences:

- **Shape:** **Change shape → Specialty and previous generation → VM.Standard.E2.1.Micro**.
  It has a fixed size and shows **Always Free-eligible**.
- **Image:** **Canonical Ubuntu 24.04**, as above (the x86 version is picked automatically).
- After step 4, also do the extra **micro VM** step there (swap), and in step 5 add
  `MAX_PARALLEL_DOWNLOADS=1` to `.env`.

## 3. Connect from Windows

In PowerShell, move the key you downloaded and make it private to you (SSH refuses keys that other
users can read):

```powershell
mkdir $HOME\.ssh -Force
move $HOME\Downloads\ssh-key-*.key $HOME\.ssh\oracle-yt-bot.key
icacls $HOME\.ssh\oracle-yt-bot.key /inheritance:r /grant:r "$($env:USERNAME):(R)"
```

Connect (replace the IP with yours, and type `yes` the first time):

```powershell
ssh -i $HOME\.ssh\oracle-yt-bot.key ubuntu@YOUR_PUBLIC_IP
```

Everything from here runs on the server.

## 4. Install Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit
```

`exit` closes the connection. **Connect again** with the `ssh` command from step 3 so that you can run
`docker` without `sudo`. Check that it works:

```bash
docker compose version
```

Docker starts automatically after every reboot.

**Micro VM only:** 1 GB of RAM is tight, so add 2 GB of swap (disk space used as spare memory).
It keeps rare memory spikes from crashing the bot:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 5. Get the bot and build it

```bash
git clone https://github.com/Jahongir2007/yt-telegram-bot.git
cd yt-telegram-bot
cp .env.example .env
nano .env
```

Set `BOT_TOKEN=...`. **On the micro VM**, also add a line `MAX_PARALLEL_DOWNLOADS=1`.
Save with **Ctrl+O, Enter** and exit with **Ctrl+X**. Then build the image.
This takes a few minutes the first time:

```bash
docker compose build
```

## 6. Test YouTube from the server

First test **without** a proxy. Oracle's IP might work, and then you don't need to buy one:

```bash
docker compose run --rm bot yt-dlp --js-runtimes node --simulate "https://www.youtube.com/watch?v=jNQXAC9IVRw"
```

- It ends with a line like `[info] jNQXAC9IVRw: Downloading 1 format(s): ...` and no `ERROR`:
  **YouTube works from this server.** Skip to step 8. You can still add a proxy later if YouTube
  starts blocking it.
- `Sign in to confirm you're not a bot`: YouTube is blocking Oracle's IP. Continue with step 7.

## 7. Add a Proxy-Seller ISP proxy

ISP proxies are static IPs registered to home internet providers. YouTube treats them like normal
home users, but they run at server speed. Only YouTube traffic goes through the proxy; uploads to
Telegram go straight from the server, so you don't spend proxy traffic on them.

1. Open https://proxy-seller.com/isp/ and choose:
   - **Country:** close to your Oracle region, or the country of most of your users
     (some videos are only available in certain countries).
   - **Quantity:** 1 IP to start. **Period:** 1 month.
   - **Authorization:** login and password.
2. After paying, open your Proxy-Seller dashboard. Each proxy is shown with its **IP, HTTP port,
   login and password**.
3. On the server, open `.env` again (`nano .env`) and add this line, with your values:

   ```
   YT_PROXY=http://LOGIN:PASSWORD@IP:PORT
   ```

   Use the **HTTP** port with `http://`. If the password contains `@`, `:`, `/` or `#`, replace them with
   `%40`, `%3A`, `%2F` and `%23`.
4. Check that the proxy works. The first command should print the **proxy's** IP, not your server's.
   The second should end without `ERROR`:

   ```bash
   docker compose run --rm bot sh -c 'curl -s -x "$YT_PROXY" https://api.ipify.org; echo'
   docker compose run --rm bot sh -c 'yt-dlp --js-runtimes node --proxy "$YT_PROXY" --simulate "https://www.youtube.com/watch?v=jNQXAC9IVRw"'
   ```

If YouTube still blocks it, try an IP in another country or add cookies
(see [If YouTube still blocks you](#if-youtube-still-blocks-you)).

## 8. Start the bot

**First stop the bot on your home PC** (`pm2 stop yt-bot`, or close its window). Two copies running
with the same token fight each other, and you will see `409: Conflict` errors. Then:

```bash
docker compose up -d
docker compose logs -f
```

You should see the yt-dlp/ffmpeg versions, `Running as @yourbot` and `yt-dlp update: ...`.
Press **Ctrl+C** to stop watching (the bot keeps running), and send your bot a YouTube link to try it.

You can close the SSH window now. The bot runs 24/7, and starts again by itself after a crash or a reboot.

## Everyday commands

Run these on the server, inside `~/yt-telegram-bot`:

| What | Command |
|---|---|
| See the live log | `docker compose logs -f` |
| Is it running? | `docker compose ps` |
| Restart | `docker compose restart` |
| Stop | `docker compose down` |
| **After editing `.env`** | `docker compose up -d --force-recreate` (`restart` does **not** reload `.env`) |
| Deploy the latest code from GitHub | `git pull && docker compose up -d --build` |
| Free disk space from old images | `docker image prune -f` |

Your workflow for changes: edit and `git push` on your PC, then SSH in and run
`git pull && docker compose up -d --build`.

## Keeping it running

- **Log in to the Oracle console at least once a month.** Free accounts that look abandoned can be
  suspended.
- **Idle servers can be reclaimed.** Oracle may stop an Always Free VM if, for 7 days, its CPU,
  network *and* memory use are all under 20%. A small bot can look idle, so this can happen to
  you. Oracle emails you first. If it happens, create a new VM and repeat steps 3–8: your code is
  on GitHub and your proxy keeps working, so it takes about 15 minutes. Keep a copy of your `.env`
  on your PC so you don't have to look everything up again.
- **Proxy-Seller renewals:** if the proxy expires, YouTube requests fail. Turn on auto-renewal or
  renew before the end of the month.

## If YouTube still blocks you

1. **Another proxy IP or country.** One IP can get flagged; replacing it often fixes it.
2. **Cookies.** In a browser on your PC, sign in to YouTube with a **throwaway** Google account
   (it may get flagged). Export cookies for youtube.com with a "cookies.txt" browser extension, then
   copy the file to the server from PowerShell:

   ```powershell
   ssh -i $HOME\.ssh\oracle-yt-bot.key ubuntu@YOUR_PUBLIC_IP "mkdir -p ~/yt-telegram-bot/data"
   scp -i $HOME\.ssh\oracle-yt-bot.key cookies.txt ubuntu@YOUR_PUBLIC_IP:~/yt-telegram-bot/data/
   ```

   On the server, add `YT_COOKIES=./data/cookies.txt` to `.env` and run
   `docker compose up -d --force-recreate`.

## Troubleshooting

| Problem | Fix |
|---|---|
| `permission denied while trying to connect to the Docker daemon socket` | You didn't reconnect after step 4. Run `exit` and connect again. |
| `409: Conflict: terminated by other getUpdates request` | The bot is running somewhere else too (your PC?). Stop the other copy. |
| `407 Proxy Authentication Required` | Wrong proxy login/password in `YT_PROXY`, or special characters not replaced (step 7). |
| `Unable to connect to proxy` | Wrong IP or port, or you used the SOCKS5 port. Use the HTTP port with `http://`. |
| `UNPROTECTED PRIVATE KEY FILE` when connecting | Run the `icacls` command from step 3 again. |
| `401: Unauthorized` in the log | The token in `.env` is wrong. Fix it and run `docker compose up -d --force-recreate`. |
| `YT_COOKIES file not found` | The file isn't at `~/yt-telegram-bot/data/cookies.txt`. |
| The bot replies "Something went wrong" | `docker compose logs --tail 50` shows the real error. |

## Sources

- [Oracle Cloud Free Tier](https://docs.oracle.com/iaas/Content/FreeTier/freetier.htm) and
  [Always Free resources](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm)
  (limits, storage, idle reclamation)
- [What happens when the free trial ends](https://docs.oracle.com/iaas/Content/GSG/Tasks/signingup_topic-What_Happens_When_the_Promotion_Expires.htm)
- [InfoQ: Oracle halves free-tier Ampere A1 limits (July 2026)](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- [Oracle IaaS prices](https://www.oracle.com/cloud/iaas-paas/) (Ampere A1 hourly rates)
- [Proxy-Seller ISP proxies](https://proxy-seller.com/isp/) (prices, traffic, speed)
- [Install Docker Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
