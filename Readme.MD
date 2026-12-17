# fastr-pay-sdk

Node.js client for the Fastr Pay API — stablecoin settlement infrastructure
for creating hosted payment links, running agent-authorized payments and payroll,
and off-ramping to a bank account.

---

## Installation

```bash
npm install fastr-pay-sdk
```

## Business terminal CLI

The SDK includes an interactive `fastrpay` command for business operators. Use it to run available SDK operations from a terminal instead of editing and uncommenting a demo script. Run `npx fastrpay guide` for the complete command and security guide; it works without an API key.

### Requirements

- Node.js 20.12 or newer.
- A FastrPay business API key and the URL of its backend for business actions. `guide`, `buy-api`, `setup`, and account help are available without a configured key.
- An interactive terminal for the arrow-key menu.

### Install

For a local SDK checkout, run this from the SDK directory:

```bash
npm link
```

Then `fastrpay` is available locally. For a consuming project, install the SDK and use `npx`:

```bash
npm install fastr-pay-sdk
npx fastrpay --help
npx fastrpay setup
npx fastrpay
```

### Purchase an API key and configure the CLI

From the SDK project, start the paid API access flow:

```bash
npx fastrpay buy-api
```

The CLI loads the available plan, asks you to confirm checkout, sends an email verification code, and displays a QR code and checkout link. Complete payment on your phone, then keep the terminal open while it checks payment status. After confirmation, it prints the one-time API key and business ID. Copy the key securely; do not paste it into source code, browser code, or a public message.

Configure the key for the CLI:

```bash
npx fastrpay setup
```

Paste the API key at the hidden prompt. When asked for the backend URL, paste the Render URL provided with your API purchase. The URL is required; pressing Enter without entering it will show where to find a previously saved URL in your private `config.json`. The CLI verifies the key, asks for your business or organization name, saves the profile, and stores the credentials in your private user config. The setup command needs the backend's `/business/profile` route; deploy that backend change before using a hosted URL.

### Recover a lost API key

For API and account help, run `fastrpay --help` and choose a topic. Lost-key recovery is available there after business setup, requires the purchase email OTP, and is allowed once per business lifetime. The CLI rotates the key and saves the replacement directly to the private user config. If `FASTR_PAY_API_KEY` is set in the environment or `.env`, remove it before recovery so it does not override the saved replacement.

Check the connection and open the menu:

```bash
npx fastrpay doctor
npx fastrpay
```

`doctor` checks backend connectivity and the API key. The interactive menu lets you create/check wallets, configure agent spending, create payment links and paywalls, manage employees and payroll, and use other SDK operations. Some actions require a funded business treasury or payroll-agent wallet. For testnet agent transactions, fund the treasury with the network's native token for gas and USDC for spending before enabling or using the agent.

For future terminals, `fastrpay setup` only needs to be repeated when you change the API key or backend. If running from an SDK checkout without `npm link`, use `node bin/fastrpay.js <command>` instead of `npx fastrpay <command>`.

After the package is published, it can also be installed globally with `npm install --global fastr-pay-sdk`, then invoked as `fastrpay`.

### First-time setup

Run `fastrpay setup`. The CLI asks for the API key with hidden input, then asks for the backend URL (it reuses a previously configured URL when available and does not assume a hosted backend). It validates the URL, verifies the API key, asks for the business name, and saves the setup in a per-user config file. On Linux and WSL the default path is `~/.config/fastrpay/config.json`; macOS and Windows use the current Node user's home directory. The CLI creates the config directory and restricts access where the operating system supports POSIX file permissions. Each OS user gets a separate config; the key is not uploaded to the SDK repository.

You can instead provide `FASTR_PAY_API_KEY` and `FASTR_PAY_BASE_URL` through environment variables or a current-directory `.env` file. Environment variables take priority over `.env`, which takes priority over the saved user config. Never commit `.env`, share config files, or place the business API key in browser code.

Check the saved configuration and backend connectivity with:

```bash
fastrpay doctor
```

`doctor` makes an authenticated read-only wallet request, uses a 15-second timeout, and does not create a login session or print the API key. You can run it from any working directory because the saved configuration is per-user, not project-local. A timeout or `NETWORK_ERROR` means the CLI could not reach the configured backend; it does not mean the current folder is wrong. Press **Ctrl+C** to cancel a pending request.

### Menu and available actions

Run `fastrpay` (or `npx fastrpay`) to open the interactive menu. Use **Up/Down** to move, **Enter** to select, and **q** to exit. The CLI uses a consistent terminal color palette, redraws the menu in place, and shows a spinner with the current operation while waiting for the backend. Successful requests show a completion indicator; failures show a safe error code/message. Press any key after an action to return to the menu.

The menu includes login, wallet checks/creation, agent policy and funding, balances, agent payments, payment links, card plans, paywalls, simulated business withdrawals, employee management, payroll, yield operations, session logout, and API-key disable. Some operations require additional setup or backend/provider support. While an operation runs, the CLI displays a text progress bar and then a completion or safe error message.

The wallet menu action fetches the payroll-agent wallet first. If it already exists, the CLI shows its address, creation date, and balances; otherwise, it creates the wallet, fetches its saved creation date, and shows the same details. The wallet balance action lists the existing company treasury and payroll-agent wallets with their creation dates and balances. Payment links and paywalls use the company treasury, creating it first when needed. Currency fields accept USD, EUR, or INR and normalize lowercase input. Amount and period prompts reject incomplete or invalid values and ask again until a valid value is entered.

### Payment and payroll safeguards

Actions that move funds or change account access show a summary and require explicit confirmation. Employee bank details are entered with masked prompts and are not printed in CLI results. Sensitive fields in returned objects are redacted before display. Paid-endpoint calls are restricted to the configured backend origin, and the SDK refuses redirects to avoid forwarding the business API key to another host.

Payroll displays the selected employees, salaries, total, and current payroll-agent USDC balance before asking for confirmation. The backend remains authoritative: it validates wallet readiness, business ownership, agent policy, allowance, balance, locking, and idempotency when the payroll request is submitted. A CLI preview can become stale if data changes before submission; review the confirmation carefully.

The CLI stores an API key locally for convenience; it is readable by processes running as the same OS user. Use a dedicated operating-system account on shared machines, and disable/reissue a key if it may have been exposed. Paid API-key issuance is not part of this CLI setup flow.

---

## Quick start

```javascript
const { FastrPay } = require("fastr-pay-sdk");

const fastr = new FastrPay({
  apiKey: "fpk_your_api_key",
  baseUrl: "https://api.fastrpay.com", // or your own deployment
});

const link = await fastr.createPaymentLink({
  payeeWalletAddress: "0x...",
  amount: 100,
  currency: "INR",
  purpose: "order #1234",
});

console.log(link.paymentUrl); // Share this hosted checkout with your customer.
```

---

## Configuration

| Option      | Type   | Default                 | Description                     |
| ----------- | ------ | ----------------------- | ------------------------------- |
| `apiKey`    | string | required                | Your business API key           |
| `baseUrl`   | string | `http://localhost:3000` | Fastr Pay API base URL          |
| `timeoutMs` | number | `60000`                 | Request timeout in milliseconds |

---

## Error handling

Every failed call throws a typed error extending `FastrPayError`, so you can
branch on the specific failure instead of parsing message strings:

```javascript
const {
  FastrPay,
  WalletNotAuthorizedError,
  FastrPayValidationError,
} = require("fastr-pay-sdk");

try {
  await fastr.createPaymentLink({
    payeeWalletAddress,
    amount: 100,
    currency: "INR",
    purpose: "order #1234",
  });
} catch (err) {
  if (err instanceof FastrPayValidationError) {
    // A required field was missing or had the wrong type.
  } else {
    console.error(err.code, err.status, err.message);
  }
}
```

| Error class                  | Meaning                                                                  |
| ---------------------------- | ------------------------------------------------------------------------ |
| `FastrPayValidationError`    | A bad argument was caught client-side before any request was sent        |
| `FastrPayNetworkError`       | The server was unreachable, or the request timed out                     |
| `InvalidApiKeyError`         | The API key is missing, invalid, or belongs to a disabled business       |
| `InvalidSignatureError`      | The payment gateway signature failed verification                        |
| `WalletNotAuthorizedError`   | The wallet address in the request doesn't belong to the calling business |
| `InsufficientAllowanceError` | An on-chain token allowance was too low to complete the operation        |
| `DuplicatePaymentError`      | This payment reference has already been processed                        |
| `FastrPayError`              | Base class — thrown for any error without a more specific class          |

Every error carries `code`, `status`, and `details` (the raw response body)
for debugging, regardless of which class it is.

---

## API reference

### Wallets

```javascript
await fastr.createWallet({ ownerLabel: "company treasury" });
await fastr.getWallets();
await fastr.getBalance("company treasury"); // 'company treasury' | 'payroll agent'
```

Every business gets exactly two fixed wallets — `company treasury` and
`payroll agent` — created once at onboarding and reused from then on.

### Hosted payment links

```javascript
const link = await fastr.createPaymentLink({
  payeeWalletAddress,
  amount,
  currency,
  purpose,
});

console.log(link.paymentUrl); // Share this with your customer.
```

The hosted checkout handles customer payment and verification. A business creates
and shares the link; it does not submit the customer's payment proof itself.

### Reusable paywalls

```javascript
const wall = await fastr.createPaywall({
  payeeWalletAddress,
  amount,
  currency,
  purpose,
});
await fastr.collectPaywall(wall.paywallId, {
  orderId,
  paymentId,
  signature,
  method,
});
```

The SDK methods remain authenticated for server-side callers and continue
sending the business API key. Customer-facing Razorpay checkout is handled
by the hosted paywall page, which creates an order and submits Razorpay's
payment proof without exposing the business API key in the browser.

### Recurring card plans

```javascript
const plan = await fastr.createCardPlan({
  name: "Monthly access",
  amount: 10,
  currency: "USD",
  period: "monthly",
});
```

This SDK call uses the business API key and is for trusted server-side code
only. Never bundle the SDK or an API key into a browser app. Browser dashboards
should use the authenticated dashboard session; customers use the returned
public plan ID through the hosted Fastr~Pay checkout page. Razorpay webhooks
confirm recurring payments; a browser checkout callback is not settlement proof.

### Business bank withdrawals (server-side only)

Configure a payout beneficiary from trusted Node.js code using the business API key.
The dashboard cannot add or change bank details; it receives only masked beneficiary
metadata. Keep bank details and the API key out of browser bundles and logs.

```javascript
const beneficiaryResult = await fastr.beneficiaries.create({
  displayName: "Demo EUR account",
  currency: "EUR",
  bankName: "Demo Bank",
  bankDetails: { iban: "DE89370400440532013000" },
});

const quote = await fastr.payouts.quote({
  beneficiaryId: beneficiaryResult.beneficiary.id,
  usdcAmount: "5.00",
});

const created = await fastr.payouts.create({
  quoteToken: quote.quoteToken,
  idempotencyKey: crypto.randomUUID(),
});

const payout = await fastr.payouts.get(created.payout.id);
const history = await fastr.payouts.list();
```

`fastr.payouts.quote()` returns a 60-second FX quote. `create()` submits USDC from
the business treasury to the testnet settlement contract. The mock provider
simulates the fiat leg; no real bank transfer takes place. The adapter can be
replaced only on the backend.

### Employee wallets and payroll

`fastr.addEmployee()` saves the employee record and encrypted bank details,
then provisions a Para EVM wallet. The employee address is returned on the
employee record; Para wallet references and raw bank details stay server-side.
Adding an employee does not send USDC. A payroll run sends each saved salary
in Sepolia USDC from the business payroll-agent wallet to ready employee wallets.

`fastr.fundAgent()` supports USDC only. Amounts are specified in whole USDC
units and converted to six-decimal base units by the SDK.

### Agent payments & payroll

```javascript
await fastr.enableAgent({ maxAmountPerTx: 2000, dailyLimit: 10000 });

const added = await fastr.addEmployee({
  name: "Jane Doe",
  email: "jane@example.test",
  salary: 1200,
  bankAccount: {
    countryCode: "US",
    currency: "USD",
    paymentRail: "ACH",
    bankName: "Demo Bank",
    accountLast4: "6789",
    details: {
      accountHolderName: "Jane Doe",
      accountNumber: "000123456789",
      bankCode: "011000015",
    },
  },
});

// Employee bank details are sent to the backend over HTTPS and encrypted
// before storage. Keep API keys server-side and never log these details.
// Wallet creation is separate from payroll; no funds are sent by addEmployee().

// Reuse the same key only when retrying this exact payroll run.
const runKey = crypto.randomUUID();
const payroll = await fastr.runPayroll(undefined, { idempotencyKey: runKey });
console.log(payroll.results);
```

`salary` is expressed in USDC units (for example, `1200` means 1200 USDC); the backend converts it to six-decimal units. Bank details remain encrypted for future payout rails and are not used for the employee wallet transfer. The payroll-agent wallet must have USDC and an active spending policy before a run can start.

### Pay-per-request (paywall)

```javascript
const result = await fastr.callPaidEndpoint(
  "https://api.example.com/market-data",
  {
    recipientAddress,
    amount: 1,
    purpose: "market data access",
    senderAddress,
  },
);
```

Pays for and calls a paywalled endpoint in one step, returning both the
endpoint's response and a payment receipt.

### Account security

```javascript
await fastr.disableMyAccount();
```

Immediately disables your API key — call this the moment you suspect it
has leaked. Only an admin can re-enable it or issue a replacement key.

---

## Notes

- All monetary amounts are passed as whole token/currency units (e.g. `100`
  for ₹100 or 100 USDC) — the SDK converts to the underlying 6-decimal raw
  units where needed.
- Wallet addresses you control (treasury, agent) are never passed as raw
  addresses to the API — they're referenced by `ownerLabel` and resolved
  server-side, so they can't be spoofed or swapped.
- This SDK targets the Fastr Pay testnet deployment (Sepolia / Base Sepolia).
  Mainnet support will follow the same interface.
