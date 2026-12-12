# Native Telegram integration

Telegram is an optional CapriCore skill for explicitly paired private chats. The Desktop application remains the host: no separate Telegram bridge, independent scheduler or model process is required.

## Setup

1. Create a dedicated bot with BotFather. Keep the token secret and stop any other application polling that bot.
2. Open Desktop Settings, enable the Telegram skill and open its Telegram panel.
3. Enter the token, your personal numeric Telegram user ID and, optionally, up to 16 distinct guest user IDs. User IDs are not usernames or bot IDs. Save the connection. Each paired user should open the bot in Telegram and start a private chat.
4. Choose the system, direct or manual proxy mode as appropriate. Manual HTTP, HTTPS or SOCKS5 URLs require an explicit port and no credentials, query, fragment or non-root path. Proxy settings apply only to Telegram.
5. Check the connection state and send a test notification from Settings. The saved token remains masked; leave its field blank when editing an existing pairing to retain it.

Both owner and guest text dialogue permissions default to off, including on legacy pairings. Enable them independently in Settings only if you want to send dialogue to the selected inference provider. Owner text conversations require fresh-context mode to be off. Saving the connection applies the permissions.

Use `/start`, `/help` or `/menu` to open the inline menu. `/ping` checks the transport and `/status` reports the connection and, when dialogue is available, the caller's queue state. Telegram command menus are synchronized per paired private chat; synchronization may be partial until each guest has started the bot. Menu entries do not grant authorization.

At startup or after connection settings change, wait for Connected before sending commands. The transport discards pending updates with short polls until an empty response confirms the durable cursor. It then admits messages dated in the readiness second or later, subject to normal authorization. Older commands and callbacks are not executed from the drained backlog. An excessive or stalled backlog fails closed rather than announcing readiness. A timestamp alone cannot distinguish messages on opposite sides of the same-second network boundary. A transient polling error after readiness does not restart this startup drain.

Inbound commands and callbacks use a bounded account-keyed dispatcher (one active handler per paired account, at most four active accounts, at most forty outstanding updates). The poller reserves a full batch of capacity before reading further updates. Different accounts can progress independently across batches; within an account, inbound handlers remain FIFO. Confirmed Bot API outbound rate limits pause new outbound requests for the same bot; already in-flight requests are not replayed. A failed or uncertain command is not automatically executed again. Stop/reconfigure aborts the old epoch and drains active handlers before replacing authorization. This does not add parallel model inference: accepted dialogue requests retain the existing single inference FIFO. A saturated dispatcher can delay polling for all accounts; pending inbound work is not a durable mailbox.

Custom commands are configured in Settings, with owner-only or shared access and fixed supported actions. They do not execute arbitrary code or model tools. Telegram interactions support English and Russian; `/language auto|ru|en` sets the account's menu and reply language independently of Desktop.

## Dialogue and access boundaries

- One active Telegram generation globally, with up to four waiting jobs per account. `/cancel` removes only the caller's oldest waiting job; it does not interrupt an active generation.
- `/new` starts a fresh logical dialogue when that account has no outstanding work and the host permits a reset. It does not erase the visible owner archive, saved facts or clock objects.
- Owner dialogue shares eligible, completed text pairs with ordinary Desktop dialogue. The host excludes legacy, incomplete, tool-associated and private-context rows from the shared projection. This is provenance filtering, not a general data-loss-prevention system.
- Guest histories are independent, bounded and held in memory. They are cleared when the transport ends and are not ordinary owner memory. Response preferences and language settings are account scoped.
- The selected supported API profile or managed local model is reused through a bounded text-only adapter. A selected Sign in with ChatGPT plan connection supports the paired owner only, with the existing account authorization and Responses API adapter; guests cannot consume the owner's ChatGPT plan even when guest dialogue is enabled. No automatic alternate billing or provider fallback is used. Owner denial messages identify fixed causes without exposing credentials or upstream response bodies. Guests receive generic failures. No Telegram input can choose an arbitrary inference endpoint, grant computer/file tools or use the private-memory interface.
- Host readiness, role consent, provider/character selection and transport lifecycle are checked before accepting or delivering generated text. Unsupported routes fail closed. Native managed-local inference has automated adapter coverage; ordinary live acceptance used a selected keyless local API.
- Settings changes stop the old transport and cancel outstanding work. For a still-authorized account on the same bot, confirmed nonterminal acceptance receipts are edited on a best-effort basis to explain interruption. Requests are not replayed automatically. Removed or disabled recipients must not receive obsolete generated results. An already in-flight network delivery cannot be recalled.

Use a dedicated bot and synthetic facts for tests. The transport requires private chats from the paired user IDs; groups, forwarded messages, bot senders and business/via-bot messages are rejected. The main process uses secure storage for the pairing, validates recipient bindings, and keeps token values and provider response bodies out of transport diagnostics. The Telegram skill's configuration and test-send commands are available only to the appropriate local host or Settings sources.

## Native timers and reminders

Enable Timers and reminders in Desktop. The paired owner can use:

- `/timer 5m Example timer` and `/remind 2m Example reminder`
- `/timers`, `/remaining [ID]` and `/cancel_clock ID`
- `/notify_on`, `/notify_off` and `/notifications`

These use the existing native clock service, not a model or independent scheduler. The notification consent defaults to off and is separate from text dialogue consent. When enabled, future due timer titles and reminder text are sent to the paired owner chat, including clocks created in Desktop. Local delivery is independent of Telegram. Opt-out cancels pending remote notifications without stopping local clocks.

The notification journal uses persistent delivery IDs, records uncertain outcomes rather than retrying ambiguous sends, and retries only bounded explicit rate-limit rejections. Events expire after 24 hours. An already-sent request cannot be recalled after consent is revoked. Telegram delivery requires the host to be running with network access.

## Ordinary saved memory

Enable Owner memory in Desktop. The paired owner must separately opt in using `/memory_on` before using `/remember text`, `/recall query` or `/memories`. These access the existing ordinary saved facts, not private memory. `/memory_off` revokes remote access without deleting native facts. The commands do not provide model-driven semantic recall or arbitrary memory tools.

Guests cannot invoke the native clock, notification or memory commands. Changing bot or owner binding or disconnecting resets remote notification and memory consent.

## Verification

Run the repository's normal dependency installation and use the pinned Node version. On Windows, the optional development shell helper can be dot-sourced with `-NodeDirectory` pointing to an existing pinned Node directory and an optional `-CacheDirectory`. It changes only the current shell environment; it does not install or launch models.

### Automated and offline UI checks

```powershell
node --test tests/inference-api.test.mjs tests/telegram-skill.test.mjs tests/telegram-service.test.mjs tests/desktop-chat.test.mjs tests/desktop-boundaries.test.mjs tests/time-service.test.mjs tests/computer-chat.test.mjs
node tools/verify/verify-telegram-settings.mjs
npm run check -- --require-python
npm run release:check
```

The Settings verifier uses an isolated offline verification profile and synthetic inputs. It does not connect to Telegram or require an inference model. Ordinary verification mode remains network-blocked for Telegram.

### Interactive Windows live harnesses

These are manual checks, not automatic CI steps. Use a new dedicated test bot; never use a production bot, production data or real private facts. Disable debug tracing before entering credentials. Start only one polling application per bot.

```powershell
node tools/verify/verify-telegram-live.mjs --launch-only
node tools/verify/verify-telegram-live.mjs --dedicated-test-bot
node tools/verify/verify-telegram-desktop-live.mjs --dedicated-test-bot
```

The first command is a credential-free launch probe. The second runs the native transport and SDK in an isolated Electron host. The third uses the actual Desktop Settings path with an isolated verification profile and fixture gateway. The harness requires explicit confirmation and manual Telegram evidence.

Optional modes for the Desktop harness include `--pairing-only`, `--clock-notifications`, `--menu-memory`, `--menu-ux` and `--dialogue-selected-api`. Selected API mode requires an existing keyless IPv4 loopback endpoint, supplied as `--api-url=http://127.0.0.1:PORT/v1` with optional `--model=ID`, `--context-tokens=N` and `--output-tokens=N`. It exercises the selected-provider guest route in isolation, not ordinary owner dialogue. The earlier `--dialogue-qwen4` pilot uses an existing loopback Qwen API and is not ordinary Desktop evidence.

The Desktop harness can retain its own encrypted dedicated-test-bot pairing and protected Electron key under the ignored `.runtime/telegram-desktop-live` directory. Do not copy production credentials into this cache or commit it. Use `--forget-test-bot` to discard the harness cache and pair again when necessary. This does not revoke a bot token at Telegram. Verify prior runs are closed before handling a stale harness lock.

### P2d ordinary startup acceptance

For ordinary owner dialogue and real gateway reset, use a separate linked Windows Git worktree named `CapriCore-P2d` with a fresh installation-relative data directory. Do not copy or link production data, dependencies, configuration or runtime state.

1. Install dependencies in that worktree. Ensure the dedicated test bot is not being polled elsewhere and the existing keyless API is listening at `http://127.0.0.1:8081/v1`. The helper does not start or stop inference.
2. Run `node tools/verify/prepare-telegram-owner-live.mjs --prepare --dedicated-test-bot`. Use `--model=ID` if more than one model is advertised. The optional `--reuse-test-pairing` copies only the dedicated harness's encrypted pairing and protected profile key. Never point it at production state. The helper requires a fresh root and checks its dedicated ports.
3. Run `npm run desktop` in the test worktree without verification flags. Use the standard Capri character, verify the selected loopback API and Ready state, keep fresh context off and only the Telegram skill enabled initially. Confirm both dialogue permissions are off.
4. Verify owner `/ping` works while ordinary text is denied. Enable owner text and use the generated DESKTOP marker in a Desktop message; recall it exactly in Telegram. Seed the TELEGRAM marker in Telegram and recall it exactly in Desktop. Do not supply the answer in a recall question.
5. Enable guest dialogue. Use `/new` and seed the generated GUEST marker in a guest chat. Verify own recall and negative recall of the owner's markers, and owner negative recall of the guest marker. Disable guest dialogue after the check.
6. Send owner `/new` and require explicit success. Both channels must stop recalling the old markers while the visible archive remains. Seed the POST marker in Telegram; close the dedicated instance normally, relaunch it, and verify exact POST recall in Desktop without recalling old markers.
7. Disable owner dialogue, confirm ordinary text denial and continued `/ping`, then close the test instance. Run `node tools/verify/prepare-telegram-owner-live.mjs --inspect --dedicated-test-bot`. The journal check must pass. Manual replies and actual restart evidence are also required; a journal scan alone is not full acceptance.

For a separate queue check, use one long synthetic request and several short tagged requests; observe status, saturation, account-local cancellation and completion order. Change a guest's permission while a still-authorized owner has confirmed active and queued requests, and verify interruption receipts without stale output or replay. For native skills, enable them individually in the isolated profile and verify bidirectional clock/fact state, due delivery, and separate opt-in/out behavior.

## Validation status and limitations

Windows acceptance used the published 1.4.3 source base and an ordinary dedicated Desktop instance with a selected keyless Qwen API, one owner and two distinct guests. Live evidence covers shared text and reset across normal restart, guest isolation, queue saturation and cancellation, access revocation, settings-change interruption feedback, native clocks and memory in both directions, and notification opt-out.

The focused seven-suite regression passed 275/275 after mechanical formatting. Source checks passed before formatting; source release and native payload verification passed afterward (2,101 files). The earlier full suite reported 3,215 passes, seven failures and 58 skips. All seven exact failures reproduced on clean 1.4.3 in the same local environment (three symlink permission errors, three Windows Filtering Platform access-denied errors and one Python 3.11 discovery failure). Global Prettier reported the same 235 warning paths on baseline and feature. Neither the full suite nor global formatting is claimed green.

This remains an opt-in preview. Ordinary native-local model acceptance, real gateway crash/late-RPC recovery, some network failure/reconnect cases and all lifecycle races have not been comprehensively qualified live. Generic shutdown, failed settings saves, network failures and unconfirmed receipts may leave accepted requests without a terminal notice. Guest native-command denial has automated coverage; this is not a comprehensive security audit. Arbitrary remote tool calls, remote computer/file control, group chats, voice, streaming, and durable guest memory are outside this version.
