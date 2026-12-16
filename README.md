# Bloody-Roar — Software bounties with USDC escrow

Bloody-Roar is a marketplace where clients post software issues and developers earn USDC for solving them. Clients lock the reward in escrow before work begins, review the submission, and release payment for the developer to claim.

![Bloody-Roar bounty board showing rewards, application counts, skill filters, and the status of each issue](docs/hieu/ui-design/screens/UI-02.png)

## Motivation

A developer can spend a weekend fixing a bug and still wonder if the client will pay. Meanwhile, the client wants to see the fix work before paying for it. We built Bloody-Roar so both sides can agree on what counts as done and verify that the reward is there. The developer can check the deposit before starting, and the client can review the fix against the original acceptance criteria.

## Quick Start

The hosted demo runs on a private Hardhat network with MockUSDC. Access requires an invitation from the project owner.

1. Create a dedicated test account in MetaMask. Send the owner your public address to receive demo ETH, MockUSDC, and access details.
2. **Before opening the site**, add the demo network in MetaMask using the private RPC URL, chain ID `31337`, and currency symbol `ETH`. Switch to that network.
3. Open the [hosted demo](https://demo.kihodev.site), enter the supplied credentials, and select **Connect wallet**. Sign the login message and open **Bounties** to explore available work.

<details>
<summary><strong>Run locally without demo access</strong></summary>

Run the marketplace locally with **Bun**, **Node.js** for Hardhat, **PostgreSQL** with `createdb`, and **OpenSSL**. The steps below assume PostgreSQL listens on port `5433` and use a private Hardhat network with MockUSDC.

### 1. Install the project

```bash
git clone --branch demo/kihodev https://github.com/trongkhoidev/capstone1-bloody-roar.git
cd capstone1-bloody-roar
bun install --frozen-lockfile
cp .env.example .env
createdb -h localhost -p 5433 -U postgres bloody_roar_local
```

### 2. Configure the local environment

Edit the matching entries in the root `.env`. Replace `YOUR_PASSWORD` with your local PostgreSQL password.

```dotenv
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5433/bloody_roar_local"
DIRECT_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5433/bloody_roar_local"
CHAIN_ID="31337"
NEXT_PUBLIC_CHAIN_ID="31337"
RPC_URL="http://127.0.0.1:8545"
FINALITY="latest"
PORT="4000"
NEXT_PUBLIC_APP_URL="http://localhost:4000"
```

For wallet sign-in, generate a fresh local signing key with `openssl rand -hex 32`. Prefix the result with `0x` and save it as `AUTH_PRIVATE_KEY` in `.env`. Keep this file private.

### 3. Start the local services

Run each block from the repository root in a separate terminal. Leave all three running.

**Terminal 1** — Generate the Prisma client, apply migrations, and start Hardhat.

```bash
bun run db:generate
bun run db:migrate
bun run --cwd apps/contracts node
```

**Terminal 2** — Once Hardhat is ready, deploy the local escrow contract and start the worker. The sync command writes the deployment address and block to your local `.env`.

```bash
bun run contracts:deploy
bun run contracts:sync-env
bun run db:seed:local
bun run db:seed:demo
bun run worker:start
```

**Terminal 3** — Once the worker starts, launch the web app.

```bash
bun run dev
```

Open [localhost:4000](http://localhost:4000) and select **Bounties** to browse the sample issues. See the [local development guide](docs/LOCAL_DEV.md) for demo accounts and wallet setup.

</details>

## Usage

Use two accounts to try both sides of a bounty. Alice is the client and Bob is the developer.

- **Hosted demo** — Use two funded demo accounts on the private network from [Quick Start](#quick-start).
- **Local setup** — Connect to `http://127.0.0.1:8545` on chain `31337`. Use Hardhat accounts **#2** for Alice and **#3** for Bob only on your local network.

### Example — Fix a date picker for 100 MockUSDC

1. **Alice posts the bug.** Select **Post bounty** and offer 100 MockUSDC. Use the following acceptance criterion.
   > Select a Friday deadline in Tokyo, reload the page, and confirm it still shows Friday.
2. **Bob applies.** Find the issue under **Bounties**, describe how to reproduce it, and select **Apply to this task**.
3. **Alice funds escrow.** Select Bob, set a deadline, and choose **Fund escrow** within 24 hours. Approve the token transfer and confirm the deposit. Alice deposits **110 MockUSDC**, including the 10% platform fee.
4. **Bob submits the fix.** Once the bounty shows **In progress**, open **Delivery & Submissions**. Add the pull request URL and verification steps. Select **Prepare submission**, then **Submit for review**. Sign in the wallet to record the delivery hash on-chain.
5. **Alice verifies the fix.** Repeat the Friday test. If the date survives the reload, select **Release** and **Confirm release**. Bob now has **100 MockUSDC** available to claim.
6. **Bob withdraws the reward.** Open **Wallet & claims** and select **Withdraw funds** to transfer the reward to Bob’s wallet.

### Automated checks and revisions

When automated checks are enabled, Alice can use **Generate tests** to draft tests from the brief and source code. Alice reviews and approves the tests before they become required.

- **Submit with tests.** Bob attaches a `.patch` or `.diff` file and selects **Run tests**. The checks run against the patch. If a check fails, open **View test log**, update the draft, and rerun the tests.
- **Request a revision.** If Friday still appears as Thursday, Alice selects **Request changes** and describes the failing case. Bob submits a new version, which starts a fresh seven-day review window.

### Deadlines, refunds, and disputes

| Situation | What to do |
| --- | --- |
| The client misses the 24-hour funding window | The bounty reopens for applications. |
| The developer misses the delivery deadline without submitting | The client can select **Claim missed-delivery refund** to recover the deposit, including the fee. |
| The client stays silent for seven days after the latest submission | The developer can select **Claim review timeout**, then withdraw the reward. |
| Both sides agree to split the funds | One party selects **Propose settlement** and enters a split. The other selects **Accept settlement** to confirm it. |
| The parties disagree about the work | Select **Open a dispute** and attach evidence. The other party has 72 hours to respond before an arbiter can rule. |
| A party contests the initial ruling | Select **Challenge ruling** before finalization. Each dispute allows one challenge. |

Open **Guide** in the app for illustrated instructions on [submitting code](https://demo.kihodev.site/guide#submit-work) and [resolving disputes](https://demo.kihodev.site/guide#disputes). The hosted links require demo access.

## Architecture

| Component | Responsibility |
| --- | --- |
| [Web app](apps/web) | Next.js and GraphQL Yoga handle wallet sign-in, bounty listings, applications, private chat, and review. |
| [Escrow contract](apps/contracts) | Solidity enforces deposits, deadlines, dispute outcomes, and withdrawals on Hardhat or Base Sepolia. |
| [Worker](apps/worker) | Indexes contract events and checks the database against on-chain state. |
| [Database](packages/database) | Prisma manages marketplace records in PostgreSQL. |
| [Shared code](packages/shared) | Shares contract definitions and utilities between the web app and worker. |

## Contributing

1. Branch from `origin/demo/kihodev` using `feat/US-N-short-name` or `fix/US-N-short-name`. Replace `N` with the Jira story number.
2. Write a failing test for the behavior, then implement the change. Use a separate local database ending in `_test` for database tests.
3. Run `bun run typecheck`, `bun run lint`, and the checks for the area you changed.
4. Open a pull request into **`demo/kihodev`**. Include the Jira key, what changed, and how you verified it.

| Area | Command |
| --- | --- |
| Web | `bun run --cwd apps/web test` |
| Worker | `bun run --cwd apps/worker test` |
| Database | `bun run --cwd packages/database test` |
| Smart contracts | `bun run contracts:test` |

See [AGENTS.md](AGENTS.md) for commit conventions, schema changes, and contract ABI updates.

## License

Internal use only.
