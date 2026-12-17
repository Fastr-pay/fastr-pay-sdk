const crypto = require('node:crypto')
const { URL } = require('node:url')
const { setInterval, clearInterval } = require('node:timers')
const {
    ask,
    askNumeric,
    askWithDefault,
    askHidden,
    confirmAction,
    selectMenuOption,
} = require('./confirm')
const { createClient } = require('./config')
const { paint } = require('./theme')

/**
 * SDK-backed CLI commands.
 * Payment and account-changing actions require explicit confirmation.
 */

let progressGroupDepth = 0

const progressLabels = {
    login: 'Creating website session',
    getWallets: 'Fetching company wallets',
    createWallet: 'Creating wallet',
    getBalance: 'Fetching wallet balance',
    getEmployeeStatus: 'Fetching employee records',
    addEmployee: 'Adding employee',
    removeEmployee: 'Removing employee',
    runPayroll: 'Submitting payroll to backend',
    createPaymentLink: 'Creating payment link',
    createPaywall: 'Creating paywall',
    deletePaywall: 'Deleting paywall',
    createCardPlan: 'Creating card plan',
    payForAccess: 'Sending agent payment',
    callPaidEndpoint: 'Paying for protected endpoint',
    enableAgent: 'Enabling payroll agent',
    fundAgent: 'Funding payroll agent',
    revokeAgent: 'Revoking payroll agent',
    logoutAll: 'Logging out all sessions',
    approveYield: 'Approving yield deposit',
    deployYield: 'Deploying yield',
    getYieldStatus: 'Fetching yield status',
    undeployYield: 'Withdrawing yield',
    disableMyAccount: 'Disabling business API access',
}

function createCliClient(config) {
    const client = createClient(config)
    if (!client) return null
    const cache = new WeakMap()

    function wrap(target, parentName = '') {
        if (cache.has(target)) return cache.get(target)
        const proxy = new Proxy(target, {
            get(object, property) {
                const value = Reflect.get(object, property, object)
                if (typeof value === 'function') {
                    const method = String(property)
                    const label = progressLabels[method] || `${parentName} ${method}`.trim()
                    return (...args) => withProgress(label, () => value.apply(object, args))
                }
                if (value && typeof value === 'object') return wrap(value, String(property))
                return value
            },
        })
        cache.set(target, proxy)
        return proxy
    }
    return wrap(client)
}

async function withProgress(label, operation, force = false) {
    if (progressGroupDepth > 0 && !force) return operation()

    const width = 12
    const frames = ['◒', '◐', '◓', '◑']
    let tick = 0
    const render = () => {
        const phase = tick % (width * 2)
        const head = phase <= width ? phase : width * 2 - phase
        const bar = `${'▰'.repeat(head)}${'▱'.repeat(width - head)}`
        process.stdout.write(
            `\r${paint(frames[tick % frames.length], 'accent', true)} ${paint(`[${bar}]`, 'accent')} ${paint(label, 'selected')}`,
        )
        tick += 1
    }
    render()
    const timer = setInterval(render, 65)
    const onInterrupt = () => {
        clearInterval(timer)
        process.stdout.write(`\r\x1b[2K${paint('! Request cancelled by user.', 'muted')}\n`)
        process.exit(130)
    }
    process.once('SIGINT', onInterrupt)
    try {
        const result = await operation()
        clearInterval(timer)
        process.removeListener('SIGINT', onInterrupt)
        process.stdout.write(
            `\r\x1b[2K${paint('✓', 'success', true)} ${paint(`${label}: complete`, 'success')}\n`,
        )
        return result
    } catch (error) {
        clearInterval(timer)
        process.removeListener('SIGINT', onInterrupt)
        process.stdout.write(
            `\r\x1b[2K${paint('✗', 'danger', true)} ${paint(`${label}: failed`, 'danger')}\n`,
        )
        throw error
    }
}

async function withProgressGroup(label, operation) {
    progressGroupDepth += 1
    try {
        return await withProgress(label, operation, true)
    } finally {
        progressGroupDepth -= 1
    }
}

async function runDoctor(config) {
    const client = createCliClient(config)
    if (!client) throw new Error('FASTR_PAY_API_KEY is not configured.')
    // Doctor should report an unavailable/cold backend promptly, not appear to hang.
    client.timeoutMs = 15000
    await client.getWallets()
    console.log('FastrPay backend connection and API key check succeeded.')
}

const menuOptions = [
    'Login · create website session token',
    'Create payroll agent wallet',
    'Enable payroll agent',
    'View wallet balances',
    'Fund payroll agent · USDC',
    'Agent payment',
    'Create payment link',
    'Create card plan',
    'Create paywall',
    'Delete paywall',
    'Business withdrawal · simulated',
    'Add employee',
    'View employee status',
    'Remove employee',
    'Run payroll · review total first',
    'Run payroll for selected employees',
    'Pay for protected endpoint',
    'Revoke payroll agent',
    'Log out all sessions',
    'Approve yield',
    'Deploy yield',
    'View yield status',
    'Withdraw yield',
    'Disable business API access',
    'Exit',
]

function printSafe(value) {
    const redactedKey = /session.?token|api.?key|secret|account.?number|routing.?number|iban/i
    const label = (key) => key.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
    const printValue = (item, indent = '') => {
        if (Array.isArray(item)) {
            if (!item.length) return console.log(`${indent}None`)
            item.forEach((child, index) => {
                console.log(`${indent}\x1b[32m${index + 1}.\x1b[0m`)
                printValue(child, `${indent}   `)
            })
            return
        }
        if (item && typeof item === 'object') {
            for (const [key, child] of Object.entries(item)) {
                if (redactedKey.test(key)) continue
                if (Array.isArray(child) || (child && typeof child === 'object')) {
                    console.log(`${indent}\x1b[1;32m${label(key)}\x1b[0m`)
                    printValue(child, `${indent}  `)
                } else if (child !== undefined && child !== null) {
                    console.log(`${indent}\x1b[36m${label(key)}:\x1b[0m ${String(child)}`)
                }
            }
            return
        }
        console.log(`${indent}${String(item)}`)
    }
    printValue(value)
}

function formatUsdc(raw) {
    const value = BigInt(String(raw))
    const whole = value / 1_000_000n
    const fraction = String(value % 1_000_000n)
        .padStart(6, '0')
        .replace(/0+$/, '')
    return fraction ? `${whole}.${fraction}` : String(whole)
}

function parseUsdc(value) {
    if (!/^\d+(?:\.\d{1,6})?$/.test(value)) throw new Error('Enter a valid USDC amount.')
    const [whole, fraction = ''] = value.split('.')
    return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'))
}

function printCommandError(error) {
    const apiKey = process.env.FASTR_PAY_API_KEY
    let message = typeof error?.message === 'string' ? error.message : 'Unknown command error.'
    if (apiKey) message = message.split(apiKey).join('[redacted]')
    message = message.replace(
        /(session[_ -]?token|api[_ -]?key|secret)\s*[:=]\s*\S+/gi,
        '$1=[redacted]',
    )
    const code = typeof error?.code === 'string' ? error.code : null
    const status = Number.isInteger(error?.status) ? `HTTP ${error.status}` : null
    const technicalDetails = `${message} ${JSON.stringify(error?.details || {})}`
    if (
        /insufficient funds for (intrinsic transaction cost|gas \* price)|INSUFFICIENT_FUNDS/i.test(
            technicalDetails,
        )
    ) {
        message =
            'The business treasury wallet needs funds to enable the payroll agent. Add testnet ETH for network fees and USDC for agent spending, then retry.'
    } else if (/transaction="0x[0-9a-f]+"|"transaction":"0x[0-9a-f]+"/i.test(technicalDetails)) {
        message =
            'The request failed on the blockchain. Check the business treasury wallet balance and try again.'
    }
    if (code === 'NETWORK_ERROR') {
        message =
            'Could not reach the configured FastrPay backend. Check your internet, backend URL, and Render service status; doctor stops waiting after 15 seconds.'
    }
    console.error(
        paint(
            `Command failed${code ? ` [${code}]` : ''}${status ? ` (${status})` : ''}: ${message}`,
            'danger',
            true,
        ),
    )
}

function formatDate(value) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? 'creation date unavailable' : date.toLocaleString()
}

async function runPayroll(client, selectedEmployees) {
    const status = await client.getEmployeeStatus()
    const employees = selectedEmployees || status.employees
    if (!employees.length) {
        console.log(paint('No employees selected for payroll.', 'danger'))
        return
    }

    const totalRaw = employees.reduce((sum, employee) => {
        const salary = BigInt(String(employee.salary || 0))
        return employee.walletStatus === 'ready' ? sum + salary : sum
    }, 0n)
    const balance = await client.getBalance('payroll agent')
    const balanceRaw = parseUsdc(String(balance.balances?.USDC ?? '0'))

    console.log(`\n${paint('PAYROLL REVIEW — Sepolia USDC', 'accent', true)}`)
    console.log(`${paint('Employees selected:', 'muted')} ${paint(employees.length, 'body', true)}`)
    for (const employee of employees) {
        console.log(
            `  ${paint('•', 'muted')} ${paint(employee.name, 'body', true)}: ${paint(`${formatUsdc(employee.salary)} USDC`, 'selected')} ${paint(`(${employee.walletStatus})`, employee.walletStatus === 'ready' ? 'success' : 'danger')}`,
        )
    }
    console.log(
        `${paint('Total payroll:', 'muted')} ${paint(`${formatUsdc(totalRaw)} USDC`, 'selected', true)}`,
    )
    console.log(
        `${paint('Payroll-agent balance:', 'muted')} ${paint(`${balance.balances?.USDC ?? '0'} USDC`, 'success', true)}`,
    )

    if (employees.some((employee) => employee.walletStatus !== 'ready')) {
        console.log(
            paint('Some selected employee wallets are not ready; payroll was not sent.', 'danger'),
        )
        return
    }
    if (totalRaw <= 0n || totalRaw > balanceRaw) {
        console.log(
            paint(
                'Payroll was not sent: total is zero or exceeds the payroll-agent balance.',
                'danger',
            ),
        )
        return
    }
    if (
        !(await confirmAction(
            'This sends USDC from the payroll-agent wallet. Review every line above.',
        ))
    ) {
        console.log(paint('Payroll cancelled.', 'muted'))
        return
    }

    printSafe(await client.runPayroll(selectedEmployees?.map((employee) => employee.id)))
}

async function selectWallet(client, prompt, { allowExternal = false } = {}) {
    const response = await client.getWallets()
    const wallets = response.wallets || []
    if (!wallets.length) {
        console.log(
            'No company wallets found. Create the treasury and payroll-agent wallets first.',
        )
        return null
    }

    console.log(`\n${prompt}`)
    wallets.forEach((wallet, index) => {
        console.log(
            `  ${index + 1}. ${wallet.owner_label} · ${wallet.address.slice(0, 8)}…${wallet.address.slice(-6)}`,
        )
    })
    if (allowExternal) console.log(`  ${wallets.length + 1}. Enter an external wallet address`)
    const choice = Number(await ask('Select wallet number: '))
    if (Number.isInteger(choice) && choice >= 1 && choice <= wallets.length) {
        return wallets[choice - 1].address
    }
    if (allowExternal && choice === wallets.length + 1) {
        return ask('Recipient wallet address: ')
    }
    throw new Error('Invalid wallet selection.')
}

async function selectWalletLabel(client) {
    const response = await client.getWallets()
    const accepted = new Set(['company treasury', 'payroll agent'])
    const wallets = (response.wallets || []).filter((wallet) => accepted.has(wallet.owner_label))
    if (!wallets.length) {
        console.log(
            'No company wallets found. Create the treasury and payroll-agent wallets first.',
        )
        return null
    }
    wallets.forEach((wallet, index) => console.log(`  ${index + 1}. ${wallet.owner_label}`))
    const choice = Number(await ask('Select source wallet: '))
    if (!Number.isInteger(choice) || choice < 1 || choice > wallets.length) {
        throw new Error('Invalid wallet selection.')
    }
    return wallets[choice - 1].owner_label
}

async function askCurrency(defaultValue = '') {
    const supportedCurrencies = new Set(['USD', 'EUR', 'INR'])
    while (true) {
        const entered = defaultValue
            ? await askWithDefault('Currency (USD/EUR/INR)', defaultValue)
            : await ask('Currency (USD/EUR/INR): ')
        const currency = entered.toUpperCase()
        if (supportedCurrencies.has(currency)) return currency
        console.log('Enter a complete supported currency code: USD, EUR, or INR.')
    }
}

async function askAmount(prompt, { decimals = 6, asString = false, initialValue = '' } = {}) {
    const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`)
    while (true) {
        const value = await askNumeric(prompt, { decimals, initialValue })
        const parsed = Number(value)
        if (pattern.test(value) && Number.isFinite(parsed) && parsed > 0) {
            return asString ? value : parsed
        }
        console.log(
            `Invalid amount. Enter the full positive amount with up to ${decimals} decimal places (example: 12.50).`,
        )
    }
}

async function askChoice(prompt, choices) {
    while (true) {
        const value = (await ask(prompt)).toLowerCase()
        if (choices.includes(value)) return value
        console.log(`Invalid choice. Enter one complete option: ${choices.join(', ')}.`)
    }
}

async function fetchWalletDetails(client, wallet) {
    try {
        const result = await client.getBalance(wallet.owner_label)
        return { ...wallet, balances: result.balances || {} }
    } catch {
        return { ...wallet, balances: null }
    }
}

function printWalletSummary(wallet) {
    console.log(`\n${paint(wallet.owner_label.toUpperCase(), 'accent', true)}`)
    console.log(`Address: ${wallet.address}`)
    console.log(`Created: ${formatDate(wallet.created_at)}`)
    console.log(`ETH: ${wallet.balances?.ETH ?? 'unavailable'}`)
    console.log(`USDC: ${wallet.balances?.USDC ?? 'unavailable'}`)
}

async function printWalletDetails(client, wallet) {
    const details = await withProgressGroup('Loading wallet balance', () =>
        fetchWalletDetails(client, wallet),
    )
    printWalletSummary(details)
}

async function hasPayrollAgentWallet(client) {
    const response = await client.getWallets()
    const exists = (response.wallets || []).some((wallet) => wallet.owner_label === 'payroll agent')
    if (!exists) {
        console.log('No payroll agent wallet yet. Create one first from the menu.')
    }
    return exists
}

async function ensureCompanyTreasury(client) {
    const response = await client.getWallets()
    const treasury = (response.wallets || []).find(
        (wallet) => wallet.owner_label === 'company treasury',
    )
    if (treasury) return treasury.address

    console.log(
        'Create your first company treasury wallet before making payment links or paywalls for your company.',
    )
    if (!(await confirmAction('Create the company treasury wallet now?'))) return null

    const created = await client.createWallet({ ownerLabel: 'company treasury' })
    console.log(
        created.status === 'already_exists'
            ? 'Company treasury wallet is already set up.'
            : 'Company treasury wallet created.',
    )
    return created.address
}

function drawFormChoice(title, options, selected, axis = 'vertical', redraw = false) {
    if (redraw) {
        const rows = title.split('\n').length + 2 + options.length
        process.stdout.write(`\x1b[${rows}A\x1b[J`)
    }
    console.log(paint(title, 'accent', true))
    console.log(
        axis === 'horizontal'
            ? `\n${paint('← / → move   Enter select', 'muted')}`
            : `\n${paint('↑ / ↓ move   Enter select', 'muted')}`,
    )
    options.forEach((option, index) => {
        const active = index === selected
        console.log(
            `  ${active ? paint('›', 'arrow', true) : ' '} ${paint('●', active ? 'danger' : 'muted')}  ${paint(option, active ? 'selected' : 'muted', active)}`,
        )
    })
}

async function chooseFormOption(title, options, axis = 'vertical') {
    return selectMenuOption(
        options,
        (selected, redraw) => drawFormChoice(title, options, selected, axis, redraw),
        { axis },
    )
}

async function collectPaymentDetails(title) {
    let amount = await askAmount('Amount: ', { decimals: 2 })
    let currency = await askCurrency()
    let purpose = await ask('Purpose: ')
    while (true) {
        const action = await chooseFormOption(
            `${title} details are ready. Confirm or edit:`,
            ['Yes, create', 'Edit details', 'No, cancel'],
            'vertical',
        )
        if (action === 0) return { amount, currency, purpose }
        if (action === 2) return null
        const field = await chooseFormOption('Choose a field to edit:', [
            `Amount: ${amount}`,
            `Currency: ${currency}`,
            `Purpose: ${purpose || '(none)'}`,
            'Back to review',
        ])
        if (field === 0) amount = await askAmount('Amount: ', { decimals: 2, initialValue: amount })
        else if (field === 1) currency = await askCurrency(currency)
        else if (field === 2) purpose = await askWithDefault('Purpose', purpose)
    }
}

async function runSelectedAction(client, selected, config) {
    if (selected === 0) {
        if (
            await confirmAction(
                'This creates a website login session. The token will be shown once.',
            )
        ) {
            const result = await client.login()
            console.log('Copy this session token now; it grants website access:')
            console.log(result.sessionToken)
        }
    } else if (selected === 1) {
        const response = await client.getWallets()
        const existing = (response.wallets || []).find(
            (wallet) => wallet.owner_label === 'payroll agent',
        )
        if (existing) {
            console.log('Payroll agent wallet already exists.')
            await printWalletDetails(client, existing)
            return
        }
        const created = await client.createWallet({ ownerLabel: 'payroll agent' })
        if (!created.address) throw new Error('Backend did not return the payroll agent wallet.')
        console.log('Payroll agent wallet created.')
        const refreshed = await client.getWallets()
        const createdWallet = (refreshed.wallets || []).find(
            (wallet) => wallet.address === created.address,
        )
        await printWalletDetails(
            client,
            createdWallet || {
                owner_label: 'payroll agent',
                address: created.address,
                created_at: created.created_at,
            },
        )
    } else if (selected === 2) {
        if (!(await hasPayrollAgentWallet(client))) return
        const maxAmountPerTx = await askAmount('Maximum amount per transaction (USDC): ')
        const dailyLimit = await askAmount('Daily spending limit (USDC): ')
        if (
            await confirmAction(
                `Enable agent policy: ${maxAmountPerTx} USDC/tx, ${dailyLimit} USDC/day?`,
            )
        )
            printSafe(await client.enableAgent({ maxAmountPerTx, dailyLimit }))
    } else if (selected === 3) {
        const result = await withProgressGroup('Loading wallets and balances', async () => {
            const response = await client.getWallets()
            const wallets = response.wallets || []
            const treasury = wallets.find((wallet) => wallet.owner_label === 'company treasury')
            const agent = wallets.find((wallet) => wallet.owner_label === 'payroll agent')
            const details = []
            if (treasury) details.push(await fetchWalletDetails(client, treasury))
            if (agent) details.push(await fetchWalletDetails(client, agent))
            return { details, hasAgent: Boolean(agent) }
        })
        result.details.forEach(printWalletSummary)
        if (!result.hasAgent) {
            console.log('\nNo payroll agent wallet yet. Create one first from the menu.')
        }
    } else if (selected === 4) {
        if (!(await hasPayrollAgentWallet(client))) return
        const amount = await askAmount('USDC amount to move to payroll agent: ')
        if (await confirmAction(`Fund payroll agent with ${amount} USDC from the treasury?`))
            printSafe(await client.fundAgent({ amount }))
    } else if (selected === 5) {
        if (!(await hasPayrollAgentWallet(client))) return
        const recipientAddress = await selectWallet(client, 'Choose payment recipient', {
            allowExternal: true,
        })
        if (!recipientAddress) return
        const amount = await askAmount('USDC amount: ')
        const purpose = await ask('Payment purpose: ')
        if (await confirmAction(`Send ${amount} USDC to ${recipientAddress} for ${purpose}?`))
            printSafe(await client.payForAccess({ recipientAddress, amount, purpose }))
    } else if (selected === 6) {
        const payeeWalletAddress = await ensureCompanyTreasury(client)
        if (!payeeWalletAddress) return
        const details = await collectPaymentDetails('Payment link')
        if (!details) return
        printSafe(await client.createPaymentLink({ payeeWalletAddress, ...details }))
    } else if (selected === 7) {
        const name = await ask('Plan name: ')
        const amount = await askAmount('Amount: ', { decimals: 2 })
        const currency = await askCurrency()
        const period = await askChoice('Period (daily/weekly/monthly/quarterly/yearly): ', [
            'daily',
            'weekly',
            'monthly',
            'quarterly',
            'yearly',
        ])
        printSafe(await client.createCardPlan({ name, amount, currency, period }))
    } else if (selected === 8) {
        const payeeWalletAddress = await ensureCompanyTreasury(client)
        if (!payeeWalletAddress) return
        const details = await collectPaymentDetails('Paywall')
        if (!details) return
        printSafe(await client.createPaywall({ payeeWalletAddress, ...details }))
    } else if (selected === 9) {
        const paywallId = await ask('Paywall ID to delete: ')
        if (await confirmAction(`Permanently delete paywall ${paywallId}?`))
            printSafe(await client.deletePaywall(paywallId))
    } else if (selected === 10) {
        const saved = await client.beneficiaries.list()
        const beneficiaries = saved.beneficiaries || []
        if (!beneficiaries.length) {
            console.log('No saved beneficiary. Add one in the dashboard, then retry.')
            return
        }
        beneficiaries.forEach((beneficiary, index) =>
            console.log(
                `${index + 1}. ${beneficiary.displayName} — ${beneficiary.currency} ····${beneficiary.last4}`,
            ),
        )
        const index = Number(await ask('Beneficiary number: ')) - 1
        const beneficiary = beneficiaries[index]
        if (!beneficiary) throw new Error('Invalid beneficiary selection.')
        const usdcAmount = await askAmount('USDC amount: ', { asString: true })
        const sourceWallet = await selectWalletLabel(client)
        if (!sourceWallet) return
        const quote = await client.payouts.quote({
            beneficiaryId: beneficiary.id,
            usdcAmount,
            sourceWallet,
        })
        console.log('SIMULATED PAYOUT QUOTE:')
        printSafe({ beneficiary: beneficiary.displayName, quote: quote.quote })
        if (await confirmAction('Create this simulated payout?'))
            printSafe(
                await client.payouts.create({
                    quoteToken: quote.quoteToken,
                    idempotencyKey: crypto.randomUUID(),
                }),
            )
    } else if (selected === 11) {
        let name = await ask('Employee name: ')
        let email = await ask('Employee email: ')
        let salary = await askAmount('Salary in USDC: ')
        let countryCode = (await ask('Bank country code (US/IN/DE): ')).toUpperCase()
        let currency = (await ask('Bank currency code: ')).toUpperCase()
        let paymentRail = (await ask('Payment rail (US: ACH, IN: IMPS/NEFT/RTGS): ')).toUpperCase()
        let bankName = await ask('Bank name (optional): ')
        let accountLast4 = await askHidden('Bank account last 4: ')
        let accountHolderName = await ask('Account holder name: ')
        let accountNumber = await askHidden('Full bank account number / IBAN: ')
        let bankCode = await askHidden('Bank code (routing number / IFSC; blank if none): ')

        while (true) {
            const action = await chooseFormOption(
                `Employee ${name} · ${email} · ${salary} USDC\nBank ${bankName || '(not set)'} · ${countryCode}/${currency} · ${paymentRail}\nHolder ${accountHolderName} · account ending ${accountLast4}`,
                ['Yes, add employee', 'Edit details', 'No, cancel'],
                'horizontal',
            )
            if (action === 2) return
            if (action === 1) {
                const fields = [
                    `Name: ${name}`,
                    `Email: ${email}`,
                    `Salary: ${salary} USDC`,
                    `Country: ${countryCode}`,
                    `Currency: ${currency}`,
                    `Payment rail: ${paymentRail}`,
                    `Bank name: ${bankName || '(not set)'}`,
                    `Account last 4: ••••${accountLast4}`,
                    `Account holder: ${accountHolderName}`,
                    'Account number: hidden',
                    'Bank code: hidden',
                    'Back to review',
                ]
                const field = await chooseFormOption('Choose a field to edit:', fields)
                if (field === 0) name = await askWithDefault('Employee name', name)
                else if (field === 1) email = await askWithDefault('Employee email', email)
                else if (field === 2)
                    salary = await askAmount('Salary in USDC: ', { initialValue: salary })
                else if (field === 3)
                    countryCode = (
                        await askWithDefault('Bank country code', countryCode)
                    ).toUpperCase()
                else if (field === 4)
                    currency = (await askWithDefault('Bank currency code', currency)).toUpperCase()
                else if (field === 5)
                    paymentRail = (await askWithDefault('Payment rail', paymentRail)).toUpperCase()
                else if (field === 6) bankName = await askWithDefault('Bank name', bankName)
                else if (field === 7) {
                    const value = await askHidden('New bank account last 4 (blank keeps current): ')
                    if (value) accountLast4 = value
                } else if (field === 8)
                    accountHolderName = await askWithDefault(
                        'Account holder name',
                        accountHolderName,
                    )
                else if (field === 9) {
                    const value = await askHidden(
                        'New account number / IBAN (blank keeps current): ',
                    )
                    if (value) accountNumber = value
                } else if (field === 10) {
                    const value = await askHidden('New bank code (blank keeps current): ')
                    if (value) bankCode = value
                }
                continue
            }

            const existingEmployees = await client.getEmployeeStatus()
            const duplicate = existingEmployees.employees.find(
                (employee) => employee.email.toLowerCase() === email.toLowerCase(),
            )
            if (duplicate) {
                console.log(
                    `Employee ${duplicate.name} already exists for that email. No duplicate was added.`,
                )
                return
            }
            const result = await client.addEmployee({
                name,
                email,
                salary,
                bankAccount: {
                    countryCode,
                    currency,
                    paymentRail,
                    bankName,
                    accountLast4,
                    details: {
                        accountHolderName,
                        accountNumber,
                        ...(bankCode ? { bankCode } : {}),
                    },
                },
            })
            printSafe({
                employeeId: result.employee.id,
                bankStatus: result.employee.bankAccount.status,
            })
            return
        }
    } else if (selected === 12) {
        const status = await client.getEmployeeStatus()
        printSafe({
            employeeCount: status.employeeCount,
            added: status.added,
            paid: status.paid,
            employees: status.employees.map(
                ({ id, name, salary, token, walletStatus, status: employeeStatus }) => ({
                    id,
                    name,
                    salary: `${formatUsdc(salary)} ${token || 'USDC'}`,
                    walletStatus,
                    status: employeeStatus,
                }),
            ),
        })
    } else if (selected === 13) {
        const employeeId = await ask('Employee ID to archive: ')
        if (
            await confirmAction(
                `Archive employee ${employeeId} and remove their saved bank details?`,
            )
        )
            printSafe(await client.removeEmployee(employeeId))
    } else if (selected === 14) {
        if (!(await hasPayrollAgentWallet(client))) return
        await runPayroll(client)
    } else if (selected === 15) {
        if (!(await hasPayrollAgentWallet(client))) return
        const status = await client.getEmployeeStatus()
        status.employees.forEach((employee, index) =>
            console.log(`${index + 1}. ${employee.name} — ${formatUsdc(employee.salary)} USDC`),
        )
        const indexes = (await ask('Employee numbers, comma-separated: '))
            .split(',')
            .map((value) => Number(value.trim()) - 1)
        const selectedEmployees = indexes.map((index) => status.employees[index]).filter(Boolean)
        if (selectedEmployees.length !== indexes.length)
            throw new Error('Invalid employee selection.')
        await runPayroll(client, selectedEmployees)
    } else if (selected === 16) {
        const url = await ask('Protected endpoint URL: ')
        const requestedUrl = new URL(url)
        const backendUrl = new URL(config.baseUrl)
        if (requestedUrl.origin !== backendUrl.origin) {
            throw new Error(
                'For safety, this CLI only sends API credentials to the configured backend origin.',
            )
        }
        const recipientAddress = await ask('Protected endpoint recipient wallet address: ')
        const amount = await askAmount('USDC amount: ')
        const purpose = await ask('Payment purpose: ')
        const senderAddress = await selectWallet(
            client,
            'Choose the company wallet that pays for access',
        )
        if (!senderAddress) return
        if (await confirmAction(`Pay ${amount} USDC to access ${url}?`))
            printSafe(
                await client.callPaidEndpoint(url, {
                    recipientAddress,
                    amount,
                    purpose,
                    senderAddress,
                }),
            )
    } else if (selected === 17) {
        if (!(await hasPayrollAgentWallet(client))) return
        if (await confirmAction('Revoke payroll-agent permissions?', 'REVOKE'))
            printSafe(await client.revokeAgent())
    } else if (selected === 18) {
        if (await confirmAction('Log out every active session for this business?', 'LOGOUT ALL'))
            printSafe(await client.logoutAll())
    } else if (selected === 19 || selected === 20 || selected === 22) {
        const amount = await askAmount('USDC amount: ')
        const operation = selected === 19 ? 'approve' : selected === 20 ? 'deploy' : 'withdraw'
        if (
            await confirmAction(
                `${operation} ${amount} USDC ${operation === 'withdraw' ? 'from' : 'to'} yield?`,
            )
        ) {
            const result =
                selected === 19
                    ? await client.approveYield({ amount })
                    : selected === 20
                      ? await client.deployYield({ amount })
                      : await client.undeployYield({ amount })
            printSafe(result)
        }
    } else if (selected === 21) {
        printSafe(await client.getYieldStatus())
    } else if (selected === 23) {
        if (
            await confirmAction(
                'Disable this business API account? API access will stop.',
                'DISABLE',
            )
        )
            printSafe(await client.disableMyAccount())
    }
}

module.exports = {
    menuOptions,
    printSafe,
    printWalletDetails,
    printCommandError,
    formatUsdc,
    parseUsdc,
    runPayroll,
    runSelectedAction,
    runDoctor,
    createCliClient,
}
