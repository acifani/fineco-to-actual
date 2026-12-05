# fineco-to-actual

Import Fineco account movements to [Actual](https://actualbudget.org/).

This script will download the account movements from your Fineco account
and create corresponding transactions in the configured Actual accounts.

As it uses the [import function](https://actualbudget.org/docs/transactions/importing#avoiding-duplicate-transactions),
it does a good job of deduplicating imported transactions,
so you should be able to run it as often as you want.

You can choose to sync card movements, account movements, or both.

## Authenticating to Actual

The recommended way to authenticate is with an [API key](https://actualbudget.org/docs/api/#api-keys)
set in `ACTUAL_API_KEY`. Create one from Settings → General → Security → API keys
in the budget you want to sync to.

You can use your server password in `ACTUAL_PASSWORD` instead.
If both are set, the API key is used.

API keys only work for the budget they were created in.
When using one, you may see an `Upload failure` error with `token-not-found` in the logs: you can ignore it.

## Running

Requires Node.js 26 or later.

```shell
git clone https://github.com/acifani/fineco-to-actual.git
pnpm install
```

Some environment variables are required, you can find them in `.env.sample`.
You can create a .env file or export them to your shell manually.

```shell
# Use the native Node.js .env loader
node --env-file=.env ./fineco-to-actual.js

# or export them on your shell however you want
export FINECO_USER_ID=12345678
export ...

node ./fineco-to-actual.js
```
