# Poker Calc settlement DMs

## Hosting without Railway

The Next.js website sends DMs directly with your existing Discord bot token. The Python bot can be offline. Use a private test deployment first. Keep all credentials in the host’s environment settings or a local .env.local file. Never use NEXT_PUBLIC_ for these settings.

1. Check whether the existing site still works. If so, use that host. If it needs moving, recover the original MongoDB connection and back up the data first. A new empty database will not contain game history. The Discord integration has no dependency on Railway.
2. For Vercel, deploy the updated poker-calc-v2 project with poker-calc as the root directory and the Next.js preset. Use the Hobby plan only if eligible. Protect access before sharing the deployment. Existing history and ordinary game APIs are not secured by the DM password check.
3. Set the following server variables, then redeploy. For local use run npm run dev and restart it after changing settings.

| Variable | Value |
| --- | --- |
| MONGODB_URI | Existing Poker Calc MongoDB connection string |
| ADMIN_PASSWORD | Strong submission password |
| DISCORD_TOKEN | Existing bot token from the bot host’s private settings. If lost, regenerate under Developer Portal → Bot and update every running copy |
| DISCORD_GROUP_ID | Poker Calc group _id from the matching entry at /api/groups on your site. This is neither a Discord server ID nor a Beem ID |
| DISCORD_PLAYERS | Single-line JSON using the saved Poker Calc player names. Example below |

```json
{"Liang":{"discord":"123456789012345678"},"Hashika":{"beem":"h4shika"},"Justin":{"beem":"JustinLa"},"Guest":{"payid":true}}
```

Replace the example ID with your own before enabling DMs. Use only consenting players’ verified IDs. Each player can have both discord and beem. Use bare handles without @. PayID is a manual reminder only. Keep phone numbers and bank details out. Unmapped payers are marked manual. Winners without a Discord ID are skipped. One group is supported per deployment.

## First test

Keep only your own Discord ID in the roster. Confirm you share a server with the bot and accept DMs. Use a test database or a real game you intend to save exactly once. Review the transfers, submit, check the DM box and enter the admin password. The save result reports delivery per winner. Check the DM privately on iPhone and verify recipients. Stop before swiping. Beem defaults to equal shares including you. Edit amounts before any actual request. These links do not guarantee GG tracking.

If delivery is unconfirmed check Discord and Game History before doing anything else. Do not resubmit a saved game to retry a DM. A second save can duplicate game records and messages. A sent message does not mean the split was submitted or paid.

## Optional legacy commands

On this Mac, double-click Start.command in Documents/poker-bot and enter the token at the hidden prompt. Enable Message Content Intent in Discord Developer Portal → Bot for the prefix commands. Use !myid for your ID or use Discord Developer Mode → Copy User ID. Keep the terminal open for !buyin and other commands. Stop with Control-C. Running a second copy can duplicate replies. Old Railway buyins.json data is separate from MongoDB and is not restored automatically.
