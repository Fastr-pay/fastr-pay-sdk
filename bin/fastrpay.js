#!/usr/bin/env node

const { setInterval, clearInterval } = require('node:timers')
const {
    ask,
    askHidden,
    confirmAction,
    selectMenuOption,
    waitForMenuKey,
} = require('../src/cli/confirm')
const { getConfigPath, loadConfig, saveConfig, validateBaseUrl } = require('../src/cli/config')
const {
    menuOptions,
    printCommandError,
    printWalletDetails,
    runDoctor,
    runSelectedAction,
    createCliClient,
} = require('../src/cli/commands')
const { paint } = require('../src/cli/theme')

/** FastrPay terminal CLI entry point. */

async function withCliProgress(label, operation) {
    const width = 18
    const blocks = 4
    let offset = 0
    const render = () => {
        const bar = Array.from({ length: width }, (_, index) => {
            const distance = (index - offset + width) % width
            if (distance >= blocks) return paint('─', 'muted')
            return paint('━', 'accent', true)
        }).join('')
        process.stdout.write(
            `\r${paint('[', 'muted')}${bar}${paint(']', 'muted')} ${paint(`${label}…`, 'selected')}`,
        )
        offset = (offset + 1) % width
    }
    render()
    const timer = setInterval(render, 90)
    try {
        return await operation()
    } finally {
        clearInterval(timer)
        process.stdout.write('\r\x1b[2K')
    }
}

function printApiAccessSummary(plan) {
    const price = `${(plan.amount_minor / 100).toFixed(2)} ${plan.currency}`
    const interval = plan.billing_interval || 'monthly'
    const width = 58
    const line = ` ${'─'.repeat(width)} `
    const row = (text) => ` ${text}${' '.repeat(Math.max(0, width - text.length))} `

    console.log(`\n${paint(`┌${line}┐`, 'accent')}`)
    console.log(paint(row('FASTR~PAY  /  API ACCESS'), 'brand', true))
    console.log(paint(`├${line}┤`, 'accent'))
    console.log(
        ` ${paint('PLAN', 'muted')}       ${paint(`${price} / ${interval}`, 'selected', true)}`,
    )
    console.log(` ${paint('01', 'brand', true)}          Verify your purchase email`)
    console.log(` ${paint('02', 'brand', true)}          Scan the secure checkout QR`)
    console.log(` ${paint('03', 'brand', true)}          Key appears after payment confirmation`)
    console.log(paint(`└${line}┘`, 'accent'))
}

function printHelp() {
    console.log(`
FastrPay CLI

Usage:
  fastrpay guide           Explain setup, security, and every menu action
  fastrpay                 Open the interactive business menu
  fastrpay setup           Securely save API key and backend URL
  fastrpay doctor          Check backend connectivity and API key
  fastrpay --help          Show this help

Configuration priority:
  Environment variables > current directory .env > private user config
  Config file: ${getConfigPath()}

Account help:
  Use the interactive fastrpay --help menu for one-time API key recovery.
`)
}

function printGuide() {
    const width = Math.min(Math.max((process.stdout.columns || 100) - 4, 82), 118)
    const innerWidth = width - 4
    console.log(`\n${paint('FASTR~PAY', 'brand', true)}  ${paint('CLI GUIDE', 'accent', true)}\n`)
    const box = (title, rows) => {
        const heading = ` ${title} `
        const rule = '─'.repeat(Math.max(0, width - heading.length - 2))
        const headingRole = title === 'KEEP SECRETS PRIVATE' ? 'danger' : 'brand'
        console.log(
            `${paint('┌', 'accent')}${paint(heading, headingRole, true)}${paint(`${rule}┐`, 'accent')}`,
        )
        for (const row of rows) {
            if (row === '') {
                console.log(
                    `${paint('│', 'accent')}${' '.repeat(width - 2)}${paint('│', 'accent')}`,
                )
                continue
            }
            const words = String(row).split(/\s+/)
            let line = ''
            const printLine = (value) => {
                let content = paint(value, 'body')
                if (title === 'COMMANDS' || title.startsWith('BUSINESS MENU')) {
                    const separator = value.indexOf(' — ')
                    if (separator >= 0) {
                        content = `${paint(value.slice(0, separator), 'selected', true)}${paint(value.slice(separator), 'muted')}`
                    } else if (title === 'COMMANDS') {
                        const commandEnd = value.indexOf(' — ')
                        if (commandEnd > 0)
                            content = `${paint(value.slice(0, commandEnd), 'selected', true)}${paint(value.slice(commandEnd), 'muted')}`
                    }
                } else if (title === 'API KEY ENVIRONMENT') {
                    content = paint(value, 'body')
                        .replaceAll('FASTR_PAY_API_KEY', paint('FASTR_PAY_API_KEY', 'accent', true))
                        .replaceAll(
                            'FASTR_PAY_BASE_URL',
                            paint('FASTR_PAY_BASE_URL', 'accent', true),
                        )
                } else if (title === 'KEEP SECRETS PRIVATE') {
                    content = paint(value, 'body')
                        .replaceAll('Never', paint('Never', 'danger', true))
                        .replaceAll('API keys', paint('API keys', 'selected', true))
                        .replaceAll('.env', paint('.env', 'selected', true))
                        .replaceAll('config.json', paint('config.json', 'selected', true))
                        .replaceAll('OTP codes', paint('OTP codes', 'selected', true))
                }
                console.log(
                    `${paint('│', 'accent')} ${content}${' '.repeat(Math.max(0, innerWidth - value.length))} ${paint('│', 'accent')}`,
                )
            }
            for (const word of words) {
                if (line && line.length + word.length + 1 > innerWidth) {
                    printLine(line)
                    line = '    '
                }
                line += `${line.trim() ? ' ' : ''}${word}`
            }
            printLine(line)
        }
        console.log(`${paint(`└${'─'.repeat(width - 2)}┘`, 'accent')}\n`)
    }

    box('OVERVIEW', [
        'This guide works without an API key. Business actions require a valid key.',
        'Use Up/Down and Enter in the menu. Read each confirmation before accepting.',
    ])
    box('COMMANDS', [
        'npx fastrpay guide — read this guide; no API key needed.',
        'npx fastrpay buy-api — purchase API access and receive a key.',
        'npx fastrpay setup — verify a key and save business setup.',
        'npx fastrpay doctor — check the saved key and backend connection.',
        'npx fastrpay --help — account help and one-time lost-key recovery.',
        'npx fastrpay — open the business menu; requires an API key.',
        'From a local SDK checkout, use: node bin/fastrpay.js guide|setup|doctor.',
    ])
    box('API KEY ENVIRONMENT', [
        "Linux/macOS/WSL: export FASTR_PAY_API_KEY='your-business-key'",
        "Linux/macOS/WSL: export FASTR_PAY_BASE_URL='http://localhost:3000'",
        "PowerShell: $env:FASTR_PAY_API_KEY='your-business-key'",
        "PowerShell: $env:FASTR_PAY_BASE_URL='http://localhost:3000'",
        'Environment variables take priority over .env and private user config.',
        'Do not type a real key directly in a command; shell history may save it.',
        'Use the hidden prompt in fastrpay setup or your deployment secret manager.',
    ])
    box('KEEP SECRETS PRIVATE', [
        'Never commit or upload API keys, .env, config.json, OTP codes, or session tokens.',
        'Add .env to .gitignore. Setup saves credentials outside the project in a private',
        'per-user config. Never copy that JSON file into your repository or share it.',
        'Never paste keys or OTPs into chat, screenshots, or source code.',
    ])
    box('BUSINESS MENU', [
        'Login / create website session token — create a web login token.',
        'Create payroll agent wallet — create the agent wallet if missing.',
        'Enable payroll agent — set transaction and daily spending limits.',
        'View wallet balances — show treasury and agent balances.',
        'Fund payroll agent · USDC — move treasury USDC to the agent.',
        'Agent payment — send an approved agent payment to a wallet.',
        'Create payment link — create a link after reviewing its details.',
        'Create card plan — define a recurring card plan.',
        'Create paywall — protect content or an endpoint with payment.',
        'Delete paywall — permanently remove one after confirmation.',
        'Business withdrawal · simulated — demo only, not a real bank transfer.',
        'Add employee — save employee and bank payout details.',
        'View employee status — list employees and payroll amounts.',
        'Remove employee — archive an employee and saved bank details.',
        'Run payroll · review total first — review totals before submission.',
        'Run payroll for selected employees — choose employees and submit payroll.',
        'Pay for protected endpoint — pay to access a configured endpoint.',
        'Revoke payroll agent — remove agent spending permission.',
        'Log out all sessions — invalidate active website sessions.',
        'Approve yield — approve USDC for the yield contract.',
        'Deploy yield — deposit USDC into the configured yield contract.',
        'View yield status — inspect the current yield position.',
        'Withdraw yield — withdraw from the configured yield contract.',
        'Disable business API access — disable the key after confirmation.',
        'Exit — close the interactive menu.',
        '',
        'Some actions need wallets, treasury funds, gas, or backend/provider support.',
        'Withdrawals are simulated, not live bank payouts. Yield depends on network setup.',
    ])
}

function clearTerminal() {
    process.stdout.write('\x1b[2J\x1b[3J\x1b[H')
}

function drawHelpMenu(selected, config) {
    clearTerminal()
    const width = 68
    const rule = '─'.repeat(width)
    const row = (text, role = 'body', bold = false) => {
        const content = String(text)
            .slice(0, width - 2)
            .padEnd(width - 2)
        return `${paint('│', 'accent')} ${paint(content, role, bold)} ${paint('│', 'accent')}`
    }
    console.log(paint('FASTR~PAY', 'brand', true))
    console.log(paint(`┌${rule}┐`, 'accent'))
    console.log(row('HELP', 'accent', true))
    console.log(paint(`├${rule}┤`, 'accent'))
    console.log(row('fastrpay                 Open the business menu'))
    console.log(row('fastrpay setup           Save an API key and backend URL'))
    console.log(row('fastrpay doctor          Check backend and API key'))
    console.log(row('fastrpay buy-api         Purchase business API access'))
    console.log(row('fastrpay --help          Open this help and account recovery'))
    console.log(paint(`├${rule}┤`, 'accent'))
    console.log(row('CONFIG  Environment variables > .env > private config', 'muted'))
    console.log(row(`BACKEND ${config.baseUrl}`, 'muted'))
    console.log(row(`PATH    ${getConfigPath()}`, 'muted'))
    console.log(paint(`└${rule}┘`, 'accent'))
    const contextRule = '-'.repeat(68)
    console.log(`\n${paint(contextRule, 'muted')}`)
    console.log(paint('ACCOUNT HELP', 'muted', true))
    console.log(paint('Recover a lost API key once. Verify your purchase email.', 'description'))
    console.log(
        paint('The replacement key is saved to your private config automatically.', 'description'),
    )
    console.log(paint(contextRule, 'muted'))
    console.log(
        `\n  ${paint('↑', 'arrow', true)} / ${paint('↓', 'arrow', true)} move   Enter select   Q return\n`,
    )
    const options = ['Recover a lost API key · one time only', 'Return']
    options.forEach((option, index) => {
        const active = index === selected
        const marker = active ? paint('›', 'arrow', true) : ' '
        const dot = active ? paint('●', 'danger') : paint('●', 'muted')
        const label = active ? paint(option, 'selected', true) : paint(option, 'body')
        console.log(`  ${marker} ${dot}  ${label}`)
    })
}

async function recoverLostApiKey(config) {
    if (process.env.FASTR_PAY_API_KEY) {
        throw new Error(
            'FASTR_PAY_API_KEY is set in the environment. Unset it before recovery so the replacement key can be used.',
        )
    }

    clearTerminal()
    const warningWidth = 66
    const warningRule = '─'.repeat(warningWidth)
    const warningRow = (text, role = 'body', bold = false) => {
        const content = String(text)
            .slice(0, warningWidth - 2)
            .padEnd(warningWidth - 2)
        return `${paint('│', 'accent')} ${paint(content, role, bold)} ${paint('│', 'accent')}`
    }
    console.log(`${paint('FASTR~PAY', 'brand', true)}\n`)
    console.log(paint(`┌${warningRule}┐`, 'accent'))
    console.log(warningRow('ONE-TIME API KEY RECOVERY', 'danger', true))
    console.log(paint(`├${warningRule}┤`, 'accent'))
    console.log(warningRow('This is the only recovery for this business.'))
    console.log(warningRow('Continuing permanently disables your current API key.'))
    console.log(warningRow('After email verification, the replacement is saved automatically.'))
    console.log(warningRow('You will not be able to recover another key for this business.'))
    console.log(paint(`└${warningRule}┘`, 'accent'))
    if (!(await confirmAction('Continue with your one-time recovery?', 'RECOVER'))) {
        console.log('Recovery cancelled. Your current key was not changed.')
        return
    }

    const email = (await ask('Purchase email: ')).trim()
    if (!email) throw new Error('Purchase email is required.')
    const send = await withCliProgress('Sending verification code', () =>
        fetch(`${config.baseUrl}/api-subscriptions/email/send-code`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
        }),
    )
    const sendBody = await send.json().catch(() => ({}))
    if (!send.ok) throw new Error(sendBody.error || 'Could not send verification code.')

    const code = (await ask('Six-digit email code: ')).trim()
    const response = await withCliProgress('Recovering API key', () =>
        fetch(`${config.baseUrl}/api-subscriptions/recover-key`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, code }),
        }),
    )
    const result = await response.json().catch(() => ({}))
    if (!response.ok) {
        const detail = [
            result.error || 'Could not recover API key.',
            `HTTP ${response.status}`,
            result.code,
        ]
            .filter(Boolean)
            .join(' · ')
        throw new Error(detail)
    }
    if (
        result.status !== 'recovered' ||
        !result.apiKey ||
        !result.businessId ||
        !result.businessName
    ) {
        throw new Error('Backend returned an incomplete recovery response; config was not saved.')
    }

    try {
        await saveConfig({
            apiKey: result.apiKey,
            baseUrl: config.baseUrl,
            businessName: result.businessName,
            businessId: result.businessId,
        })
    } catch (error) {
        console.error('The key was rotated, but the private config could not be saved.')
        console.error('Save the replacement key securely now; recovery cannot be used again:')
        console.error(result.apiKey)
        throw error
    }

    console.log(`\n${paint('API KEY RECOVERED', 'success', true)}`)
    console.log(`Saved automatically to ${getConfigPath()}.`)
    console.log('The previous key is disabled. This one-time recovery has been used.')
}

async function runHelpMenu() {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        printHelp()
        console.log('Run `fastrpay --help` in an interactive terminal to recover an API key.')
        return
    }

    const config = await withCliProgress('Loading FastrPay help', () => loadConfig())
    const options = ['Recover a lost API key · one time only', 'Return']
    while (true) {
        const selected = await selectMenuOption(options, (index) => drawHelpMenu(index, config))
        if (selected === 1) {
            clearTerminal()
            return
        }
        try {
            await recoverLostApiKey(config)
        } catch (error) {
            console.error(paint(`Recovery failed: ${error.message}`, 'danger'))
        }
        console.log('\nPress any key to return to account help...')
        await waitForMenuKey()
    }
}

function drawFirstWalletMenu(selected) {
    clearTerminal()
    console.log(paint('FASTR~PAY', 'brand', true))
    console.log(paint('/ FIRST RUN', 'accent', true))
    console.log(`\n${paint('TREASURY WALLET', 'muted', true)}`)
    console.log(paint('Not created yet', 'danger'))
    console.log(
        paint(
            'Create it to unlock the business menu, payment links, and paywalls.\n',
            'description',
        ),
    )
    console.log(
        `  ${paint('↑', 'arrow', true)} / ${paint('↓', 'arrow', true)} move   Enter select   Q exit\n`,
    )
    const options = ['Create company treasury wallet', 'Exit']
    options.forEach((option, index) => {
        const active = index === selected
        const marker = active ? paint('›', 'arrow', true) : ' '
        const dot = active ? paint('●', 'danger') : paint('●', 'muted')
        const label = active ? paint(option, 'selected', true) : paint(option, 'body')
        console.log(`  ${marker} ${dot}  ${label}`)
    })
}

async function runFirstWalletSetup(client) {
    const options = ['Create company treasury wallet', 'Exit']
    while (true) {
        const selected = await selectMenuOption(options, drawFirstWalletMenu)
        if (selected === 1) {
            clearTerminal()
            return false
        }
        try {
            const result = await client.createWallet({ ownerLabel: 'company treasury' })
            if (!result.address)
                throw new Error('Backend did not return the company treasury wallet.')
            clearTerminal()
            console.log(paint('FastrPay', 'brand', true))
            console.log(paint('/ FIRST RUN', 'accent', true))
            await printWalletDetails(client, {
                owner_label: 'company treasury',
                address: result.address,
            })
            console.log(`\n${paint('Company treasury is ready.', 'success', true)}`)
            console.log('The business menu is now unlocked.')
            console.log('\nPress any key to continue...')
            await waitForMenuKey()
            clearTerminal()
            return true
        } catch (error) {
            console.error(paint(`Wallet setup failed: ${error.message}`, 'danger'))
            console.log('\nPress any key to try again...')
            await waitForMenuKey()
        }
    }
}

function drawMenu(selected) {
    // Clear both the visible screen and scrollback so old menu frames do not stack.
    process.stdout.write('\x1b[2J\x1b[3J\x1b[H')
    console.log(paint('FASTR~PAY', 'brand', true))
    console.log(paint('Business CLI', 'muted'))
    console.log(`${paint('Use ↑ ↓ to navigate, Enter to select, q to quit.', 'muted')}\n`)
    menuOptions.forEach((option, index) => {
        if (index === selected) {
            console.log(
                ` ${paint('>', 'arrow', true)} ${paint('●', 'danger')} ${paint(option, 'selected', true)}`,
            )
        } else {
            console.log(`   ${paint('●', 'muted')}  ${paint(option, 'muted')}`)
        }
    })
}

async function setup() {
    const existing = await loadConfig()
    const apiKey = await askHidden('Business API key (hidden): ')
    if (!apiKey) {
        console.log('Setup cancelled; no API key was saved.')
        return
    }
    const savedUrl = existing.baseUrl !== 'http://localhost:3000' ? existing.baseUrl : ''
    let baseUrl
    while (!baseUrl) {
        const enteredUrl = await ask(
            'Paste the Render backend URL you received after buying API access: ',
        )
        const candidate = enteredUrl.trim()
        if (!candidate) {
            console.error(
                paint(
                    savedUrl
                        ? `Backend URL is required. Copy the saved URL from ${getConfigPath()} and paste it here: ${savedUrl}`
                        : `Backend URL is required. Paste the Render URL from your API purchase. If you saved it before, check ${getConfigPath()}.`,
                    'danger',
                ),
            )
            continue
        }
        try {
            validateBaseUrl(candidate)
            baseUrl = candidate.replace(/\/$/, '')
        } catch (error) {
            console.error(paint(`Invalid backend URL: ${error.message}`, 'danger'))
        }
    }
    const check = await withCliProgress('Checking API key', () =>
        fetch(`${baseUrl}/wallets`, { headers: { 'x-api-key': apiKey } }),
    )
    if (!check.ok) throw new Error('API key was not accepted; setup was not saved.')
    const businessName = (await ask('Business or organization name: ')).trim()
    if (!businessName) throw new Error('Business name is required; setup was not saved.')
    const update = await withCliProgress('Saving business profile', () =>
        fetch(`${baseUrl}/business/profile`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
            body: JSON.stringify({ businessName }),
        }),
    )
    let updateBody = {}
    try {
        updateBody = await update.json()
    } catch {
        // Keep the status-based error useful if the backend did not return JSON.
    }
    if (!update.ok) {
        const reason = updateBody.error || updateBody.message || `HTTP ${update.status}`
        throw new Error(`Business name could not be saved (${reason}); setup was not saved.`)
    }
    const { businessId } = updateBody
    await saveConfig({ apiKey, baseUrl, businessName, businessId })
    console.log(`Business ID: ${businessId}`)
    console.log(`Secure config saved to ${getConfigPath()} (owner-only permissions).`)
}

async function runMenu(config) {
    const client = createCliClient(config)
    if (!client) {
        console.log('No API key configured. Run `fastrpay setup` first, or set FASTR_PAY_API_KEY.')
        return
    }
    let wallets
    try {
        wallets = await client.getWallets()
    } catch (error) {
        printCommandError(error)
        return
    }
    const hasTreasury = (wallets.wallets || []).some(
        (wallet) => wallet.owner_label === 'company treasury',
    )
    if (!hasTreasury && !(await runFirstWalletSetup(client))) return

    while (true) {
        const selected = await selectMenuOption(menuOptions, drawMenu)
        if (selected === menuOptions.length - 1) {
            clearTerminal()
            return
        }
        try {
            await runSelectedAction(client, selected, config)
        } catch (error) {
            printCommandError(error)
        }
        console.log('\nPress any key to return to the menu...')
        await waitForMenuKey()
    }
}

async function main() {
    const command = process.argv[2]
    if (command === 'guide') return printGuide()
    if (command === '--help' || command === '-h') return runHelpMenu()
    if (command === 'setup') return setup()

    let config
    try {
        config = await loadConfig()
    } catch {
        console.error(
            'Configuration could not be loaded. Check the private config file permissions and URL.',
        )
        process.exitCode = 1
        return
    }

    // Keep key acquisition, setup, and account recovery available, but do not
    // allow any business or diagnostic command to run without an API key.
    if (!config.apiKey && command !== 'buy-api') {
        console.error(
            'An API key is required. Run `fastrpay buy-api` to get one, then `fastrpay setup` to save it.',
        )
        process.exitCode = 1
        return
    }

    if (command === 'doctor') {
        try {
            await runDoctor(config)
        } catch (error) {
            printCommandError(error)
            process.exitCode = 1
        }
        return
    }
    if (command === 'buy-api') {
        const plansResponse = await withCliProgress('Loading API plans', () =>
            fetch(`${config.baseUrl}/api-subscriptions/plans`),
        )
        if (!plansResponse.ok)
            throw new Error(`Could not load API plans (HTTP ${plansResponse.status}).`)
        const { plans = [] } = await plansResponse.json()
        if (!plans.length) throw new Error('No API plans are currently available.')
        const plan = plans[0]
        printApiAccessSummary(plan)
        if (!(await confirmAction('Start API access checkout?'))) {
            console.log('Checkout cancelled.')
            return
        }
        const email = (await ask('Email for verification and API key delivery: ')).trim()
        const send = await withCliProgress('Sending email verification code', () =>
            fetch(`${config.baseUrl}/api-subscriptions/email/send-code`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            }),
        )
        if (!send.ok) {
            const body = await send.json().catch(() => ({}))
            throw new Error(body.error || `Could not send verification code (HTTP ${send.status}).`)
        }
        const code = await ask('Verification code: ')
        const checkout = await withCliProgress('Creating FastrPay checkout', () =>
            fetch(`${config.baseUrl}/api-subscriptions/checkout`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, code, planId: plan.public_id }),
            }),
        )
        const result = await checkout.json()
        if (!checkout.ok) throw new Error(result.error || 'Could not create checkout.')
        console.log('\nScan this QR with your phone to open Fastr~Pay checkout:')
        require('qrcode-terminal').generate(result.checkoutUrl, { small: true })
        console.log(`\nCheckout URL: ${result.checkoutUrl}`)
        console.log(
            'Keep this terminal open. Your API key will appear here after payment verification.',
        )
        const claimed = await withCliProgress('Waiting for payment confirmation', async () => {
            while (true) {
                const response = await fetch(`${config.baseUrl}/api-subscriptions/claim-key`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        subscriptionId: result.subscriptionId,
                        claimToken: result.claimToken,
                    }),
                })
                const body = await response.json().catch(() => ({}))
                if (response.status === 429) {
                    await new Promise((resolve) => setTimeout(resolve, 10000))
                    continue
                }
                if (!response.ok)
                    throw new Error(
                        body.error || `Payment status check failed (HTTP ${response.status}).`,
                    )
                if (body.status === 'active' && body.apiKey) return body
                await new Promise((resolve) => setTimeout(resolve, 3000))
            }
        })
        console.log('\nPayment verified. Your one-time API key:')
        console.log(claimed.apiKey)
        console.log(`Business ID: ${claimed.businessId}`)
        console.log(
            'Run `fastrpay setup` to verify this key, enter your business name, and save credentials securely.',
        )
        return
    }
    if (!command) return runMenu(config)

    console.error(`Unknown command: ${command}`)
    printHelp()
    process.exitCode = 1
}

main().catch((error) => {
    console.error(`FastrPay CLI: ${error.message || 'command failed'}`)
    process.exitCode = 1
})
