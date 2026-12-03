/**
 * SDK-backed CLI commands.
 * Payment and account-changing actions require explicit confirmation.
 */
const crypto = require('node:crypto')
const { URL } = require('node:url')
const { setInterval, clearInterval } = require('node:timers')
const { ask, askHidden, confirmAction } = require('./confirm')
const { createClient } = require('./config')
const { paint } = require('./theme')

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

async function withProgress(label, operation) {
    const width = 18
    let progress = 0
    const render = () => {
        progress = (progress + 1) % (width + 1)
        const bar = `${'='.repeat(progress)}>${' '.repeat(width - progress)}`
        process.stdout.write(
            `\r${paint(`[${bar}]`, 'selected', true)} ${paint(`${label} — please wait…`, 'selected')}`,
        )
    }
    render()
    const timer = setInterval(render, 120)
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
    'Create / list wallets',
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
    'Preview API subscription QR · demo only',
    'Exit',
]

function renderDemoQr() {
    const size = 25
    const cells = Array.from({ length: size }, (_, y) =>
        Array.from({ length: size }, (_, x) => (x * 17 + y * 29 + x * y * 7) % 11 < 5),
    )
    const finder = (left, top) => {
        for (let y = 0; y < 7; y += 1) {
            for (let x = 0; x < 7; x += 1) {
                cells[top + y][left + x] =
                    x === 0 ||
                    x === 6 ||
                    y === 0 ||
                    y === 6 ||
                    (x >= 2 && x <= 4 && y >= 2 && y <= 4)
            }
        }
    }
    finder(0, 0)
    finder(size - 7, 0)
    finder(0, size - 7)

    const dark = '\x1b[40m  \x1b[0m'
    const light = '\x1b[47m  \x1b[0m'
    return cells.map((row) => `  ${row.map((cell) => (cell ? dark : light)).join('')}`).join('\n')
}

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

async function askCurrency() {
    const supportedCurrencies = new Set(['USD', 'EUR', 'INR'])
    while (true) {
        const currency = (await ask('Currency (USD/EUR/INR): ')).toUpperCase()
        if (supportedCurrencies.has(currency)) return currency
        console.log('Enter a complete supported currency code: USD, EUR, or INR.')
    }
}

async function askAmount(prompt, { decimals = 6, asString = false } = {}) {
    const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`)
    while (true) {
        const value = await ask(prompt)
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
        const wallets = await client.getWallets()
        const labels = new Set((wallets.wallets || []).map((wallet) => wallet.owner_label))
        const requiredLabels = ['company treasury', 'payroll agent']
        const missingLabels = requiredLabels.filter((label) => !labels.has(label))

        for (const label of requiredLabels) {
            const wallet = (wallets.wallets || []).find((item) => item.owner_label === label)
            console.log(
                wallet
                    ? `\x1b[32m✓ ${label}: already created · ${formatDate(wallet.created_at)}\x1b[0m`
                    : `\x1b[33m! ${label}: not created yet\x1b[0m`,
            )
        }
        if (!missingLabels.length) {
            console.log('Both company wallets already exist. No new wallets were created.')
            return
        }
        if (await confirmAction(`Create missing wallet(s): ${missingLabels.join(', ')}?`)) {
            for (const ownerLabel of missingLabels) {
                const result = await client.createWallet({ ownerLabel })
                console.log(`\x1b[32m✓ ${ownerLabel}: ${result.status || 'created'}\x1b[0m`)
            }
        }
    } else if (selected === 2) {
        const maxAmountPerTx = await askAmount('Maximum amount per transaction (USDC): ')
        const dailyLimit = await askAmount('Daily spending limit (USDC): ')
        if (
            await confirmAction(
                `Enable agent policy: ${maxAmountPerTx} USDC/tx, ${dailyLimit} USDC/day?`,
            )
        )
            printSafe(await client.enableAgent({ maxAmountPerTx, dailyLimit }))
    } else if (selected === 3) {
        printSafe({
            treasury: await client.getBalance('company treasury'),
            payrollAgent: await client.getBalance('payroll agent'),
        })
    } else if (selected === 4) {
        const amount = await askAmount('USDC amount to move to payroll agent: ')
        if (await confirmAction(`Fund payroll agent with ${amount} USDC from the treasury?`))
            printSafe(await client.fundAgent({ amount }))
    } else if (selected === 5) {
        const recipientAddress = await selectWallet(client, 'Choose payment recipient', {
            allowExternal: true,
        })
        if (!recipientAddress) return
        const amount = await askAmount('USDC amount: ')
        const purpose = await ask('Payment purpose: ')
        if (await confirmAction(`Send ${amount} USDC to ${recipientAddress} for ${purpose}?`))
            printSafe(await client.payForAccess({ recipientAddress, amount, purpose }))
    } else if (selected === 6) {
        const payeeWalletAddress = await selectWallet(
            client,
            'Choose the business wallet that receives payments',
        )
        if (!payeeWalletAddress) return
        const amount = await askAmount('Amount: ', { decimals: 2 })
        const currency = await askCurrency()
        const purpose = await ask('Purpose: ')
        printSafe(await client.createPaymentLink({ payeeWalletAddress, amount, currency, purpose }))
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
        const payeeWalletAddress = await selectWallet(
            client,
            'Choose the business wallet that receives paywall payments',
        )
        if (!payeeWalletAddress) return
        const amount = await askAmount('Amount: ', { decimals: 2 })
        const currency = await askCurrency()
        const purpose = await ask('Purpose: ')
        printSafe(await client.createPaywall({ payeeWalletAddress, amount, currency, purpose }))
    } else if (selected === 9) {
        const paywallId = await ask('Paywall ID to delete: ')
        if (await confirmAction(`Permanently delete paywall ${paywallId}?`))
            printSafe(await client.deletePaywall(paywallId))
    } else if (selected === 10) {
        const mockSecret = process.env.MOCK_GATEWAY_SECRET
        if (!mockSecret)
            throw new Error(
                'Set MOCK_GATEWAY_SECRET for the backend test gateway before using this test flow.',
            )
        const paywallId = await ask('Paywall ID: ')
        const orderId = `cli_order_${crypto.randomUUID()}`
        const paymentId = `cli_payment_${crypto.randomUUID()}`
        const signature = crypto
            .createHmac('sha256', mockSecret)
            .update(`${orderId}|${paymentId}`)
            .digest('hex')
        const method = await ask('Payment method (upi/card/netbanking): ')
        const amount = await askAmount('Amount: ', { decimals: 2 })
        if (await confirmAction('Submit a simulated/test gateway collection?'))
            printSafe(
                await client.collectPaywall(paywallId, {
                    orderId,
                    paymentId,
                    signature,
                    method,
                    amount,
                }),
            )
    } else if (selected === 11) {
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
    } else if (selected === 12) {
        const name = await ask('Employee name: ')
        const email = await ask('Employee email: ')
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
        const salary = await askAmount('Salary in USDC: ')
        const countryCode = (await ask('Bank country code (US/IN/DE): ')).toUpperCase()
        const currency = (await ask('Bank currency code: ')).toUpperCase()
        const paymentRail = (
            await ask('Payment rail (US: ACH, IN: IMPS/NEFT/RTGS): ')
        ).toUpperCase()
        const bankName = await ask('Bank name (optional): ')
        const accountLast4 = await askHidden('Bank account last 4: ')
        const accountHolderName = await ask('Account holder name: ')
        const accountNumber = await askHidden('Full bank account number / IBAN: ')
        const bankCode = await askHidden('Bank code (routing number / IFSC; blank if none): ')
        if (
            await confirmAction(
                `Add ${name} at ${salary} USDC salary? Bank details are entered hidden and will not be printed.`,
            )
        ) {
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
        }
    } else if (selected === 13) {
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
    } else if (selected === 14) {
        const employeeId = await ask('Employee ID to archive: ')
        if (
            await confirmAction(
                `Archive employee ${employeeId} and remove their saved bank details?`,
            )
        )
            printSafe(await client.removeEmployee(employeeId))
    } else if (selected === 15) {
        await runPayroll(client)
    } else if (selected === 16) {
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
    } else if (selected === 17) {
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
    } else if (selected === 18) {
        if (await confirmAction('Revoke payroll-agent permissions?', 'REVOKE'))
            printSafe(await client.revokeAgent())
    } else if (selected === 19) {
        if (await confirmAction('Log out every active session for this business?', 'LOGOUT ALL'))
            printSafe(await client.logoutAll())
    } else if (selected === 20 || selected === 21 || selected === 23) {
        const amount = await askAmount('USDC amount: ')
        const operation = selected === 20 ? 'approve' : selected === 21 ? 'deploy' : 'withdraw'
        if (
            await confirmAction(
                `${operation} ${amount} USDC ${operation === 'withdraw' ? 'from' : 'to'} yield?`,
            )
        ) {
            const result =
                selected === 20
                    ? await client.approveYield({ amount })
                    : selected === 21
                      ? await client.deployYield({ amount })
                      : await client.undeployYield({ amount })
            printSafe(result)
        }
    } else if (selected === 22) {
        printSafe(await client.getYieldStatus())
    } else if (selected === 24) {
        if (
            await confirmAction(
                'Disable this business API account? API access will stop.',
                'DISABLE',
            )
        )
            printSafe(await client.disableMyAccount())
    } else if (selected === 25) {
        console.log('\n' + renderDemoQr())
        console.log('\nDEMO QR · NOT SCANNABLE · NO PAYMENT RECEIVED')
        console.log('Real checkout and payment verification are not connected yet.')
    }
}

module.exports = {
    menuOptions,
    printSafe,
    printCommandError,
    formatUsdc,
    parseUsdc,
    runPayroll,
    runSelectedAction,
    runDoctor,
    createCliClient,
}
