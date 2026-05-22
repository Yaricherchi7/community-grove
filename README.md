# Community Grove

Community Grove is a Reddit Devvit game that turns a subreddit into a shared
Three.js forest. Each redditor can plant a tree, water it over time, grow it
through community activity, and compare progress through grove leaderboards.

## What the app does

- Creates an interactive Community Grove post for a subreddit.
- Lets redditors choose a tree style, plant a tree, water it, keep a streak, and
  explore nearby community trees.
- Grows planted trees from posts and comments in the installed subreddit.
- Adds community missions that can trigger a shared rain growth bonus.
- Shows top trees, weekly growth, tree details, and shareable flex cards.
- Offers Reddit-powered premium cosmetics and boosts when those products are
  available for the app.

## Install and use

1. Install Community Grove from the Reddit App Directory after its public
   version is approved.
2. Allow the app to create its Community Grove post during install, or use the
   moderator menu item `Create a new post` to create another grove post.
3. Open the post, choose a tree, and plant it.
4. Water your tree when it is ready and keep the subreddit active to help the
   whole canopy grow.

## Moderator controls

Moderators can use the subreddit menu item `Configure community missions` to
adjust daily watering and weekly post/comment mission targets. Saving changed
targets resets current mission progress for that community.

## Data and policies

Community Grove runs on Reddit with Devvit. The app stores grove gameplay state
in Devvit storage and uses Reddit context, Reddit content activity signals, and
Reddit payment callbacks needed for its features.

- [Privacy Policy](./PRIVACY.md)
- [Terms and Conditions](./TERMS.md)

Community Grove is built for Reddit with Devvit and is not operated by Reddit.

## Development

Requirements:

- Node.js 22
- A Reddit Developer Platform login for Devvit playtests and publishing

Useful commands:

```sh
npm run dev
npm run build
npm run type-check
npm run lint
npm run deploy
```

## Changelog

### 0.0.0

- Initial Community Grove public listing candidate with the shared grove,
  community missions, leaderboards, flex cards, premium tree styles, auras, and
  growth boosts.
