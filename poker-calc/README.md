This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

In Game History, select **Show Details** for a completed game to review its player results and any payment instructions saved with the game.

## Game numbers and payments

Each group numbers its games from 1, oldest first. The number is shown with the payment instructions and in Game History, where you can search for it, such as `#12`. Deleting a game leaves the other numbers as they are, but if it was the latest game, the next one reuses its number.

When several people pay the same player, the payment instructions also show the total to request.

## Importing PokerNow screenshots

1. Screenshot the PokerNow ledger on your phone. If it does not fit on one screen, take several that overlap by at least one player.
2. On Payout, select a group, press **Import screenshots** and choose the images in any order.
3. Check the amounts, and choose the player behind each PokerNow name. To combine two accounts, press **Merge players**, tick both and press **Merge selected**.
4. Press **Fill payout**, then review, calculate and save as usual. To go back to the import, for example to merge players, press **Edit import** before saving. Saving also remembers the names for that group.

Screenshots are read in the browser and never uploaded. The text reader is downloaded on first use, so that needs a connection. Only the iPhone ledger layout has been tested.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
