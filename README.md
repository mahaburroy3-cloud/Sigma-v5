# Sigma Bot

Sigma Bot connects a Telegram bot to WhatsApp sessions that belong to the people using it. It keeps the original project layout and visual style while exposing only the safe management commands listed below.

## Downloads

- [Download the latest project ZIP](https://github.com/mahaburroy3-cloud/Sigma-v5/archive/refs/heads/main.zip)
- [Project image](https://raw.githubusercontent.com/mahaburroy3-cloud/Sigma-v5/main/Loves.jpg)

The ZIP link is GitHub's generated source archive for the current `main` branch, so it includes the latest menu and documentation updates.

## What changed for safety

Crash, destructive-payload, and DDoS commands are intentionally not included. They are not restored as test commands: even isolated-looking WhatsApp payloads can affect real third-party accounts. The original source did not contain standard Telegram group-moderation commands; `/listgc` remains as a read-only list of groups for the current Telegram user's own WhatsApp sessions.

The start menu provides side-by-side **|| Bug Menu** and **|| Misc Menu** buttons. The Bug Menu explicitly states that disruptive operations are unavailable and lists safe session tools; the Misc Menu lists only implemented management commands.

Telegram bot tokens and the owner ID are read from `.env`. WhatsApp login files and the runtime user/token database are local-only and ignored by Git.

## Run it (beginner steps)

1. Install Node.js 20.6 or newer.
2. Download and unzip the project.
3. Copy `.env.example` to a new file named `.env`.
4. Open `.env` in a text editor. Set `TELEGRAM_BOT_TOKEN` using a newly created token from BotFather and set `ADMIN_TELEGRAM_ID` to your numeric Telegram user ID. Keep the channel and group IDs correct for your own community. Run token-management commands in a private chat so the token is not visible in group history.
5. In a terminal opened in the project folder, run:

   ```sh
   npm install
   npm start
   ```

6. In Telegram, send `/start`, then `/help`. To connect your own WhatsApp account, send `/reqpair` followed by your number in international format and follow the pairing instructions.

Never upload `.env` or `Love/auth/`. If a token was ever committed or shared, revoke it with BotFather and create a replacement before starting the bot.

If startup says the token is missing, check that the file is named exactly `.env` (not `.env.txt`) and that you started the terminal in the project folder. Use Node.js 20.6 or newer.

## Commands

- `/start`, `/menu`, `/help`, `/commands`, `/status`, `/checkmembership`
- `/reqpair number`, `/delpair number`, `/listgc`
- `/addtoken token`, `/deltoken token`, `/mytoken`
- Owner: `/addresell ID`, `/delresell ID`, `/listresell`, `/addprem ID`, `/delprem ID`, `/listprem`, `/listuser`, `/state 0|1`

Owner and reseller actions check the Telegram sender's ID rather than the chat ID. `/listgc` only reads sessions belonging to the current Telegram sender.

## Validation and limitations

Run `npm run check` and `npm test` to check JavaScript syntax and the Telegram compatibility layer. A live Telegram login and WhatsApp pairing require your own credentials and accounts, so those cannot be verified from this repository environment.
