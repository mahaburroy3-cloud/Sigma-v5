process.env.NTBA_FIX_350 = 1;
const SY = require('./telegram-compat');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { default: makeWASocket, useMultiFileAuthState, delay, DisconnectReason, makeCacheableSignalKeyStore, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const NodeCache = require('node-cache');
const { ProxyPool } = require('./proxy');

const LoveDir = path.join(__dirname, 'Love');
if (!fs.existsSync(LoveDir)) fs.mkdirSync(LoveDir, { recursive: true });

const activeBots  = {};
const startTime   = Date.now();
const LoveLogo    = path.resolve(__dirname, config.logo);
const waSessions  = {};
const pairingTracker = new Map();

// ── Proxy pool (round-robin per session) ──────────
const proxyPool = new ProxyPool(config.proxies || []);

const SYLovesButton = {
    reply_markup: {
        inline_keyboard: [
            [{ text: '📢 Join Channel', url: config.channel }, { text: '👥 Join Group', url: config.group }, { text: '📢 Backup Channel', url: config.schannel }],
            [{ text: '📢 WA Channel', url: config.waChannel || 'https://t.me/vipsigma777x' }],
            [{ text: '🎥 Subscribe YouTube', url: config.youtube || 'https://t.me/vipsigma777x' }],
            [{ text: '📸 Instagram', url: config.instagram || 'https://t.me/vipsigma777x' }],
            [{ text: '✅ Check Membership', callback_data: 'check_membership' }]
        ]
    }
};

const protectionMessage =
    `<tg-emoji emoji-id='5188619509191173723'>😈</tg-emoji> <b>Access Denied!</b>\n\n` +
    `Join the required channel and group to use this bot.\n\n` +
    `After doing so, click <b>Check Membership</b> or use <code>/checkmembership</code>.`;

async function CheckSYlovesToo(S7, userId) {
    if (userId.toString() == config.adminId.toString()) return true;
    try {
        const channelMember = await S7.getChatMember(config.channelId, userId);
        const groupMember   = await S7.getChatMember(config.groupId, userId);
        const isMember = member =>
            ['creator', 'administrator', 'member'].includes(member.status) ||
            (member.status === 'restricted' && member.is_member === true);
        return isMember(channelMember) && isMember(groupMember);
    } catch (error) {
        log('error', 'MEMBERSHIP_CHECK', error.message);
        return false;
    }
}


const colors = {
    reset: "\x1b[0m", gray: "\x1b[90m", blue: "\x1b[34m", green: "\x1b[32m",
    red: "\x1b[31m", magenta: "\x1b[35m", cyan: "\x1b[36m", yellow: "\x1b[33m"
};

function getRuntime() {
    const diff = Date.now() - startTime;
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff / 3600000) % 24);
    const m = Math.floor((diff / 60000) % 60);
    return `${d}d ${h}h ${m}m`;
}

function log(type, user, message) {
    const time  = new Date().toLocaleTimeString();
    const ts    = `${colors.gray}[${time}]${colors.reset}`;
    const types = { info: `${colors.blue}INFO${colors.reset}`, success: `${colors.green}SUCCESS${colors.reset}`, error: `${colors.red}ERROR${colors.reset}`, command: `${colors.magenta}CMD${colors.reset}` };
    const u     = user ? `${colors.cyan}${user}${colors.reset}` : 'SYSTEM';
    console.log(`${ts} | ${types[type] || type} | ${u} | ${message}`);
}

function redactToken(value, token = config.mainToken) {
    const text = String(value ?? '');
    return token ? text.split(token).join('[REDACTED]') : text;
}

const getDB = () => {
    const dbPath = path.join(LoveDir, 'data.json');
    if (!fs.existsSync(dbPath)) return { state: 0, tokens: [], premium: [], resellers: [] };
    try {
        const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
        if (Array.isArray(parsed)) return { state: 0, tokens: parsed, premium: [], resellers: [] };
        return {
            state: typeof parsed.state === 'number' ? parsed.state : 0,
            tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
            premium: Array.isArray(parsed.premium) ? parsed.premium.map(String) : [],
            resellers: Array.isArray(parsed.resellers) ? parsed.resellers.map(String) : []
        };
    } catch (err) {
        log('error', null, 'DB Read Error: ' + err.message);
        throw new Error(`Could not read the bot database: ${err.message}`);
    }
};

const saveDB = (data) => {
    const dbPath = path.join(LoveDir, 'data.json');
    const tempPath = `${dbPath}.tmp`;
    try {
        fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { mode: 0o600 });
        fs.renameSync(tempPath, dbPath);
    } catch (err) {
        log('error', null, 'DB Save Error: ' + err.message);
        if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
        throw err;
    }
};

// ══════════════════════════════════════════════
//  EMOJI SHORTCUTS
// ══════════════════════════════════════════════
const E = {
    devil:    `<tg-emoji emoji-id='5188619509191173723'>😈</tg-emoji>`,
    devil2:   `<tg-emoji emoji-id='5359735919706382382'>😈</tg-emoji>`,
    cat:      `<tg-emoji emoji-id='5373137055188551739'>😽</tg-emoji>`,
    star:     `<tg-emoji emoji-id='5976353971982306766'>🤩</tg-emoji>`,
    star2:    `<tg-emoji emoji-id='5353036831581544549'>🤩</tg-emoji>`,
    think:    `<tg-emoji emoji-id='5134266530556544164'>🤔</tg-emoji>`,
    think2:   `<tg-emoji emoji-id='5134227274555458436'>🤔</tg-emoji>`,
    lips:     `<tg-emoji emoji-id='5327939288971620049'>👄</tg-emoji>`,
    chart:    `<tg-emoji emoji-id='5893470431838476721'>📈</tg-emoji>`,
    bolt:     `<tg-emoji emoji-id='5197621550190187874'>⚡️</tg-emoji>`,
    cross:    `<tg-emoji emoji-id='5260509290266912319'>✝️</tg-emoji>`,
    skull:    `<tg-emoji emoji-id='5190769956366604627'>🏴‍☠️</tg-emoji>`,
    green:    `<tg-emoji emoji-id='5888696111832503257'>🟢</tg-emoji>`,
    check:    `<tg-emoji emoji-id='5944894556309822281'>✅</tg-emoji>`,
    thumbs:   `<tg-emoji emoji-id='5231347566133658221'>👍</tg-emoji>`,
    shy:      `<tg-emoji emoji-id='5897520448559650257'>🤭</tg-emoji>`,
    spider:   `<tg-emoji emoji-id='5807434342749706730'>🕷</tg-emoji>`,
    ru:       `<tg-emoji emoji-id='4983278608828072791'>🇷🇺</tg-emoji>`,
    drink:    `<tg-emoji emoji-id='5217449524410199951'>🍸</tg-emoji>`,
    star3:    `<tg-emoji emoji-id='4985561998126220822'>✡️</tg-emoji>`,
};

// ══════════════════════════════════════════════
//  sendSYLove  —  unauthorized message
// ══════════════════════════════════════════════
function sendSYLove(bot, chatId) {
    bot.sendMessage(chatId,
        `${E.devil} <b>You are not authorized!</b>\n\n` +
        `${E.think2} Contact developer: <b>${config.S7}</b>\n\n` +
        `<blockquote>${E.bolt} <b>Price / Dam:</b>\n` +
        `${E.check} Permanent Access : <code>5$</code>\n` +
        `${E.check} Permanent Resell  : <code>7$</code>\n` +
        `${E.check} Script (No Encrypt): <code>10$</code></blockquote>`,
        { parse_mode: 'HTML' }
    );
}

function LoveGlobalState(userId) {
    const db = getDB();
    if (db.state === 0) return true;
    const u = userId.toString();
    return u === config.adminId.toString() || db.resellers.includes(u) || db.premium.includes(u);
}

function isOwner(userId) {
    return userId.toString() === config.adminId.toString();
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function maskToken(token) {
    return `${token.slice(0, 5)}…${token.slice(-4)}`;
}

function getCommandArgs(msg) {
    return msg.text.trim().split(/\s+/).slice(1);
}

const Lovesbutton = {
    reply_markup: {
        inline_keyboard: [
            [{ text: '|| Bug Menu', callback_data: 'bug_menu' }, { text: '|| Misc Menu', callback_data: 'misc_menu' }],
            [{ text: '⟬ ChanneL ⟭', url: `${config.channel}` }],
            [{ text: '⟬ GrouP ⟭', url: `${config.group}` }]
        ]
    }
};

// ══════════════════════════════════════════════
//  StartLovingSY — WhatsApp connect with proxy
// ══════════════════════════════════════════════
async function StartLovingSY(chatId, number, S7, isreconnect = false, proxyAgent = null) {
    const authRoot = path.join(LoveDir, 'auth');
    const userAuthDir = path.join(authRoot, chatId);
    const authPath = path.join(userAuthDir, number);
    const pairingKey = `${chatId}:${number}`;
    if (!isreconnect) {
        if ((waSessions[chatId] || []).some(session => session.num === number)) {
            await S7.sendMessage(chatId, `${E.think} This WhatsApp number is already connected.`);
            return;
        }
        if (pairingTracker.has(pairingKey)) {
            await S7.sendMessage(chatId, `${E.think} A pairing request for this number is already running.`);
            return;
        }
    }
    pairingTracker.set(pairingKey, true);
    fs.mkdirSync(userAuthDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(authRoot, 0o700);
    fs.chmodSync(userAuthDir, 0o700);
    fs.mkdirSync(authPath, { recursive: true, mode: 0o700 });
    fs.chmodSync(authPath, 0o700);

    const msgRetryCounterCache = new NodeCache();
    const { version } = await fetchLatestBaileysVersion();
    const { state, saveCreds } = await useMultiFileAuthState(authPath);

    // Assign proxy agent (passed in or get next from pool)
    const agent = proxyAgent || proxyPool.next();

    const sockOpts = {
        version,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        browser: ["Ubuntu", "Chrome", "20.0.04"],
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })) },
        markOnlineOnConnect: true,
        generateHighQualityLinkPreview: true,
        syncFullHistory: false,
        getMessage: async () => ({ conversation: '' }),
        msgRetryCounterCache,
        defaultQueryTimeoutMs: 30000,   // faster failure detection
        connectTimeoutMs:      30000,
        keepAliveIntervalMs:   15000,
        retryRequestDelayMs:   250,
    };

    // Inject proxy if available
    if (agent) {
        sockOpts.agent      = agent;
        sockOpts.fetchAgent = agent;
    }

    const SYxS7 = makeWASocket(sockOpts);

    if (!SYxS7.authState.creds.registered) {
        await delay(1500);
        try {
            const code = await SYxS7.requestPairingCode(number, `NEWBOTBT`);
            await S7.sendMessage(chatId,
                `<blockquote>${E.bolt}╭──────⟬ 𝗣𝗮𝗶𝗿𝗶𝗻𝗴 𝗖𝗼𝗱𝗲 ⟭──────╮\n` +
                `│${E.spider} Nᴜᴍʙᴇʀ : <code>${number}</code>\n` +
                `│${E.bolt} Pᴀɪʀɪɴɢ ᴄᴏᴅᴇ : <code>${code?.match(/.{1,4}/g)?.join("-") || code}</code>\n` +
                (agent ? `│${E.green} Pʀᴏxʏ : Active\n` : '') +
                `╰───────────────────────╯</blockquote>`,
                { parse_mode: 'HTML' }
            );
        } catch (err) {
            log('error', 'WhatsApp', `Error requesting code: ${err.message}`);
            pairingTracker.delete(pairingKey);
        }
    }

    SYxS7.ev.on('creds.update', saveCreds);
    SYxS7.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'connecting') log('info', 'WhatsApp', `Connecting: ${number}`);
        if (connection === "open") {
            log('success', 'WhatsApp', `Connected: ${number}${agent ? ' [proxy]' : ''}`);
            pairingTracker.delete(pairingKey);
            if (!waSessions[chatId]) waSessions[chatId] = [];
            // Replace stale session if number already exists
            const idx = waSessions[chatId].findIndex(s => s.num === number);
            if (idx >= 0) waSessions[chatId][idx] = { sock: SYxS7, num: number, agent };
            else          waSessions[chatId].push({ sock: SYxS7, num: number, agent });
            if (!isreconnect) {
                await delay(1000);
                await S7.sendMessage(chatId,
                    `<blockquote>${E.green} <b>WhatsApp Connected!</b>\n` +
                    `${E.spider} Number: <code>${number}</code>\n` +
                    (agent ? `${E.bolt} Proxy: Active\n` : '') +
                    `</blockquote>`,
                    { parse_mode: 'HTML' }
                ).catch(() => {});
            }
        }
        if (connection === "close") {
            if (waSessions[chatId]) waSessions[chatId] = waSessions[chatId].filter(s => s.num !== number);
            const reason = lastDisconnect?.error?.output?.statusCode;
            log('error', 'WhatsApp', `Connection closed: ${number} (code ${reason})`);
            if ([DisconnectReason.restartRequired, DisconnectReason.connectionLost, DisconnectReason.timedOut, 515].includes(reason)) {
                log('info', 'WhatsApp', `Auto-reconnecting ${number} in 8s...`);
                setTimeout(() => {
                    StartLovingSY(chatId, number, S7, true, agent)
                        .catch(err => {
                            pairingTracker.delete(`${chatId}:${number}`);
                            log('error', 'WhatsApp', `Reconnect failed for ${number}: ${err.message}`);
                        });
                }, 8000);
            } else if (reason === DisconnectReason.loggedOut || reason === 401) {
                log('error', 'WhatsApp', `Session ${number} LOGGED OUT.`);
                pairingTracker.delete(pairingKey);
                await S7.sendMessage(chatId,
                    `<blockquote>${E.devil} <b>WhatsApp Logged Out</b>\n${E.spider} Number: <code>${number}</code>\n${E.think} Session terminated. Use <code>/reqpair</code> again.</blockquote>`,
                    { parse_mode: 'HTML' }
                ).catch(() => {});
                const p = path.join(LoveDir, 'auth', chatId, number);
                if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
            } else {
                pairingTracker.delete(pairingKey);
                await S7.sendMessage(chatId,
                    `<blockquote>${E.think} <b>Connection Closed</b>\n${E.spider} Number: <code>${number}</code>\n${E.devil} Reason: <code>${reason}</code></blockquote>`,
                    { parse_mode: 'HTML' }
                ).catch(() => {});
            }
        }
    });
}

async function AutoLovingWithSY(S7) {
    const base = path.join(LoveDir, 'auth');
    if (!fs.existsSync(base)) return;
    try {
        let sessionIdx = 0;
        for (const chatId of fs.readdirSync(base)) {
            const cp = path.join(base, chatId);
            if (!fs.statSync(cp).isDirectory()) continue;
            for (const number of fs.readdirSync(cp)) {
                const sp = path.join(cp, number);
                if (/^\d+$/.test(chatId) && /^\d{6,15}$/.test(number) && fs.existsSync(path.join(sp, 'creds.json'))) {
                    log('info', 'SYSTEM', `Found saved session for ${number}, Reconnecting...`);
                    const agent = proxyPool.forSession(sessionIdx++);
                    StartLovingSY(chatId, number, S7, true, agent)
                        .catch(err => {
                            pairingTracker.delete(`${chatId}:${number}`);
                            log('error', 'WhatsApp', `Reconnect failed for ${number}: ${err.message}`);
                        });
                    await delay(3000);
                }
            }
        }
    } catch (err) { log('error', 'SYSTEM', `AutoReconnect Error: ${err.message}`); }
}

async function S7Naverdead(token) {
    const db = getDB();
    const tokenObj = db.tokens.find(t => t.token === token);
    if (!tokenObj) return;
    try {
        const mainBot = activeBots[config.mainToken];
        if (mainBot) {
            await mainBot.sendMessage(tokenObj.owner,
                `<blockquote>${E.devil} <b>Token Error</b>\n\n${E.think} Your bot token is not working.\n${E.check} The token was removed automatically. Check it privately with BotFather.</blockquote>`,
                { parse_mode: 'HTML' }
            );
        }
    } catch (_) { log('error', 'SYSTEM', 'Failed to notify token owner'); }
    db.tokens = db.tokens.filter(t => t.token !== token);
    saveDB(db);
    if (activeBots[token]) {
        try { await activeBots[token].stopPolling(); } catch (_) {}
        delete activeBots[token];
    }
    log('info', 'SYSTEM', 'An invalid secondary bot token was removed.');
}

function GetSYLoVe(love) {
    const db  = getDB();
    const str = love.toString();
    if (str === config.adminId.toString()) return `${E.lips} Owner`;
    if (db.resellers.includes(str))        return `${E.chart} Reseller`;
    if (db.premium.includes(str))          return `${E.star} Premium`;
    return `${E.green} Free User`;
}

function MainSYLoVe(name, uptime, love) {
    const status = GetSYLoVe(love);
    return (
        `<blockquote>` +
        `${E.lips}╭─〔 ${E.devil} <b>EMPIRE BUG BOT V8</b> ${E.devil} 〕─╮\n` +
        `│ ${E.star2} <b>NAME:</b> <code>${escapeHtml(name)}</code>\n` +
        `│ ${E.spider} <b>DEVELOPER:</b> <code>${escapeHtml(config.S7)}</code>\n` +
        `│ ${E.chart} <b>STATUS:</b> ${status}\n` +
        `│ ${E.bolt} <b>ONLINE TIME:</b> <code>${uptime}</code>\n` +
        `${E.lips}╰──────────────${E.bolt}─╯` +
        `</blockquote>`
    );
}

process.once('SIGINT',  () => { console.log('Stopping...'); process.exit(0); });
process.once('SIGTERM', () => { console.log('Stopping...'); process.exit(0); });

// ══════════════════════════════════════════════
//  startSYloveBot
// ══════════════════════════════════════════════
function startSYloveBot(token) {
    try {
        const S7 = new SY(token, { polling: true });
        const commandHandlers = new Map();
        S7.getMe().then((botInfo) => {
            activeBots[token] = S7;
            log('success', null, `Bot Started: ${botInfo.first_name} (@${botInfo.username})`);
            if (token === config.mainToken) {
                log('info', 'SYSTEM', 'Checking for saved WhatsApp sessions...');
                AutoLovingWithSY(S7);
            }
        }).catch(async (err) => {
            log('error', null, `Telegram bot connection failed: ${redactToken(err.message, token)}`);
            if (err.message.includes('404') || err.message.includes('401') || err.message.includes('Unauthorized')) {
                await S7Naverdead(token);
            }
        });

        S7.on('polling_error', (error) => {
            log('error', 'POLLING', redactToken(error.message, token));
        });

        function SYLoVe(commands, callback) {
            const names = (Array.isArray(commands) ? commands : [commands])
                .map(command => command.toLowerCase());
            for (const name of names) {
                if (commandHandlers.has(name)) {
                    throw new Error(`Duplicate command registration: /${name}`);
                }
                commandHandlers.set(name, callback);
            }
        }

        S7.on('message', async msg => {
            if (typeof msg.text !== 'string') return;
            const match = msg.text.trim().split(/\s+/, 1)[0]
                .match(/^\/([a-z0-9_]+)(?:@[\w]+)?$/i);
            if (!match) return;
            const cmd = match[1].toLowerCase();
            const callback = commandHandlers.get(cmd);
            if (!callback) return;

            try {
                if (['reqpair', 'delpair', 'listgc', 'addtoken', 'deltoken'].includes(cmd) &&
                    msg.chat.type !== 'private') {
                    await S7.sendMessage(msg.chat.id, 'Please use this command in a private chat with the bot.');
                    return;
                }
                if (cmd !== 'checkmembership') {
                    const isMember = await CheckSYlovesToo(S7, msg.from.id);
                    if (!isMember) {
                        await S7.sendMessage(msg.chat.id, protectionMessage, { parse_mode: 'HTML', ...SYLovesButton });
                        return;
                    }
                }
                const logText = ['addtoken', 'deltoken'].includes(cmd)
                    ? `/${cmd} [token redacted]`
                    : msg.text;
                log('command', msg.from.first_name || 'Unknown', logText);
                await callback(msg);
            } catch (err) {
                log('error', 'CMD', redactToken(err.message, token));
                await S7.sendMessage(msg.chat.id,
                    `${E.devil} <b>Internal error:</b> <code>${escapeHtml(redactToken(err.message, token))}</code>`,
                    { parse_mode: 'HTML' }
                ).catch(sendError => log('error', 'CMD', redactToken(sendError.message, token)));
            }
        });

        // ─── START / MENU ─────────────────────────────
        SYLoVe(['start', 'menu'], (msg) => {
            const chatId = msg.chat.id;
            const name   = msg.from.username ? `@${msg.from.username}` : msg.from.first_name;
            const uptime = getRuntime();
            const love   = msg.from.id.toString();

            const userFile = path.join(LoveDir, 'user.json');
            let users = [];
            try {
                if (fs.existsSync(userFile)) {
                    users = JSON.parse(fs.readFileSync(userFile, 'utf8'));
                    if (!Array.isArray(users)) throw new Error('User database must contain a JSON array.');
                }
                if (!users.some(user => String(user.id) === love)) {
                    users.push({ id: love, name, date: new Date().toLocaleString() });
                    fs.writeFileSync(userFile, JSON.stringify(users, null, 2), { mode: 0o600 });
                }
            } catch (err) {
                log('error', 'USER_DB', err.message);
            }

            const captionText =
                MainSYLoVe(name, uptime, love) +
                `\n<blockquote>${E.drink}╭──────⟬ 𝗣𝗿𝗲𝘀𝘀 𝗕𝘂𝘁𝘁𝗼𝗻 𝗠𝗲𝗻𝘂 ⟭──────╮\n` +
                `│ ${E.bolt} Select a menu below ${E.cat}\n` +
                `╰────────────────────╯</blockquote>`;

            S7.sendPhoto(chatId, LoveLogo, { caption: captionText, parse_mode: 'HTML', ...Lovesbutton })
              .catch(() => S7.sendMessage(chatId, captionText, { parse_mode: 'HTML', ...Lovesbutton }))
              .catch(err => log('error', 'MENU', err.message));
        });

        SYLoVe(['help', 'commands'], (msg) => {
            const helpText =
                `<b>${escapeHtml(config.bot)} — commands</b>\n\n` +
                `<b>General</b>\n` +
                `/start, /menu — open the menu\n` +
                `/help — show this help\n` +
                `/status — show bot and WhatsApp connection status\n` +
                `/checkmembership — check channel/group membership\n\n` +
                `<b>WhatsApp sessions</b>\n` +
                `/reqpair number — connect your WhatsApp account\n` +
                `/delpair number — remove your saved session\n` +
                `/listgc — list groups for your connected sessions\n\n` +
                `<b>Bot management</b>\n` +
                `/addtoken token, /deltoken token, /mytoken — manage your Telegram bots\n\n` +
                `<b>Owner/reseller management</b>\n` +
                `/addprem ID, /delprem ID, /listprem\n` +
                `/addresell ID, /delresell ID, /listresell\n` +
                `/listuser, /state 0|1`;
            S7.sendMessage(msg.chat.id, helpText, { parse_mode: 'HTML', ...Lovesbutton })
                .catch(err => log('error', 'HELP', err.message));
        });

        SYLoVe('status', (msg) => {
            const sessions = waSessions[msg.chat.id] || [];
            const text =
                `<b>${escapeHtml(config.bot)} status</b>\n` +
                `Telegram: online\n` +
                `Your WhatsApp sessions: ${sessions.length}\n` +
                `Uptime: ${getRuntime()}`;
            S7.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' })
                .catch(err => log('error', 'STATUS', err.message));
        });

        // ─── CHECK MEMBERSHIP ─────────────────────────
        SYLoVe('checkmembership', async (msg) => {
            const chatId = msg.chat.id;
            const userId = msg.from.id;
            const isMember = await CheckSYlovesToo(S7, userId);
            if (isMember) {
                S7.sendMessage(chatId,
                    `${E.check} <b>Membership verified!</b>\n` +
                    `You are a member of both the channel and group.\n` +
                    `Try <code>/start</code> or <code>/reqpair</code>.`,
                    { parse_mode: 'HTML' }
                );
            } else {
                S7.sendMessage(chatId, protectionMessage, { parse_mode: 'HTML', ...SYLovesButton });
            }
        });

        // ─── ADD TOKEN ────────────────────────────────
        SYLoVe('addtoken', async (msg) => {
            const chatId   = msg.chat.id.toString();
            const userId   = msg.from.id.toString();
            const [newToken] = getCommandArgs(msg);
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!newToken) return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/addtoken &lt;token&gt;</code>`, { parse_mode: 'HTML' });
            const db = getDB();
            if (db.tokens.find(t => t.token === newToken))
                return S7.sendMessage(chatId, `${E.think} <b>Token already connected.</b>`, { parse_mode: 'HTML' });
            if (db.tokens.filter(t => t.owner === userId).length >= 5)
                return S7.sendMessage(chatId,
                    `${E.skull} <b>Bot limit reached!</b>\n<blockquote>You can only add <b>5 bots maximum</b>.</blockquote>`,
                    { parse_mode: 'HTML' }
                );
            try {
                const tempBot = new SY(newToken, { polling: false });
                const botInfo = await tempBot.getMe();
                db.tokens.push({ token: newToken, owner: userId });
                saveDB(db);
                startSYloveBot(newToken);
                S7.sendMessage(chatId,
                    `<blockquote>${E.check} <b>Token Connected</b>\n${E.star} Bot: <b>${botInfo.first_name}</b>\n${E.lips} @${botInfo.username}</blockquote>`,
                    { parse_mode: 'HTML' }
                );
            } catch (err) {
                log('error', 'ADD_TOKEN', 'Could not validate the Telegram bot token (API or network error).');
                S7.sendMessage(chatId, `${E.devil} <b>Could not verify the token.</b> Check the token and your internet connection.`, { parse_mode: 'HTML' });
            }
        });

        // ─── REQ PAIR ─────────────────────────────────
        SYLoVe('reqpair', async (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            const suppliedNumber = msg.text.trim().split(/\s+/)[1] || '';
            const number = suppliedNumber.replace(/\D/g, '');
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!/^\d{6,15}$/.test(number)) return S7.sendMessage(chatId,
                `${E.devil} <b>Provide a phone number.</b>\nExample: <code>/reqpair +999999999999</code>`, { parse_mode: 'HTML' });
            const sessionIdx = (waSessions[chatId] || []).length;
            const agent = proxyPool.forSession(sessionIdx);
            await StartLovingSY(chatId, number, S7, false, agent).catch(err => {
                pairingTracker.delete(`${chatId}:${number}`);
                throw err;
            });
        });

        // ─── DEL PAIR ─────────────────────────────────
        SYLoVe('delpair', async (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            const number = (msg.text.trim().split(/\s+/)[1] || '').replace(/\D/g, '');
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!/^\d{6,15}$/.test(number)) return S7.sendMessage(chatId,
                `${E.devil} <b>Provide a phone number.</b>\nExample: <code>/delpair +999999999999</code>`, { parse_mode: 'HTML' });
            const p = path.join(LoveDir, 'auth', chatId, number);
            if (fs.existsSync(p)) {
                try {
                    const session = (waSessions[chatId] || []).find(item => item.num === number);
                    if (session) {
                        await session.sock.logout();
                        waSessions[chatId] = waSessions[chatId].filter(item => item.num !== number);
                    }
                    fs.rmSync(p, { recursive: true, force: true });
                    S7.sendMessage(chatId, `${E.check} <b>Session deleted!</b>\n${E.spider} Number: <code>${number}</code>`, { parse_mode: 'HTML' });
                } catch (err) {
                    S7.sendMessage(chatId, `${E.devil} <b>Failed:</b> <code>${escapeHtml(err.message)}</code>`, { parse_mode: 'HTML' });
                }
            } else {
                S7.sendMessage(chatId, `${E.think} <b>No session found</b> for <code>${number}</code>.`, { parse_mode: 'HTML' });
            }
        });

        // ─── DEL TOKEN ────────────────────────────────
        SYLoVe('deltoken', async (msg) => {
            const chatId   = msg.chat.id.toString();
            const userId   = msg.from.id.toString();
            const [delToken] = getCommandArgs(msg);
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!delToken) return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/deltoken &lt;token&gt;</code>`, { parse_mode: 'HTML' });
            const db = getDB();
            const tokenObj = db.tokens.find(t => t.token === delToken);
            if (!tokenObj || tokenObj.owner !== userId)
                return S7.sendMessage(chatId, `${E.devil} <b>No connected token found.</b>`, { parse_mode: 'HTML' });
            db.tokens = db.tokens.filter(t => t.token !== delToken);
            saveDB(db);
            if (activeBots[delToken]) {
                await activeBots[delToken].stopPolling();
                delete activeBots[delToken];
            }
            log('info', 'SYSTEM', 'A secondary Telegram bot token was removed.');
            S7.sendMessage(chatId, `${E.check} <b>Token deleted successfully.</b>`, { parse_mode: 'HTML' });
        });

        // ─── MY TOKEN ─────────────────────────────────
        SYLoVe('mytoken', async (msg) => {
            const chatId = msg.chat.id;
            const userId = msg.from.id.toString();
            const db     = getDB();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            const myTokens = db.tokens.filter(t => t.owner === userId);
            if (myTokens.length === 0)
                return S7.sendMessage(chatId, `${E.think} <b>You have not added any tokens.</b>`, { parse_mode: 'HTML' });
            let text = `${E.star} <b>Your Connected Bots</b>\n────────────────────\n\n`;
            let i = 1;
            for (const item of myTokens) {
                try {
                    const bot  = new SY(item.token, { polling: false });
                    const info = await bot.getMe();
                    text += `${E.lips} <b>${i++}. ${escapeHtml(info.first_name)}</b>\n${E.spider} @${escapeHtml(info.username)}\n${E.think} Token: <code>${maskToken(item.token)}</code>\n────────────────────\n\n`;
                } catch (_) {
                    text += `${E.devil} <b>${i++}. Unknown Bot</b>\n${E.think} Token: <code>${maskToken(item.token)}</code>\n────────────────────\n\n`;
                }
            }
            S7.sendMessage(chatId, text, { parse_mode: 'HTML' });
        });

        // ─── ADD RESELL ───────────────────────────────
        SYLoVe('addresell', (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const [targetId] = getCommandArgs(msg);
            if (!targetId || !/^\d+$/.test(targetId)) return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/addresell numeric_ID</code>`, { parse_mode: 'HTML' });
            const db = getDB();
            if (db.resellers.includes(targetId))
                return S7.sendMessage(chatId, `${E.think} <b>User is already a Reseller.</b>`, { parse_mode: 'HTML' });
            db.resellers.push(targetId);
            saveDB(db);
            S7.sendMessage(chatId, `${E.check} ID <code>${targetId}</code> added as <b>Reseller</b>. ${E.chart}`, { parse_mode: 'HTML' });
        });

        // ─── DEL RESELL ───────────────────────────────
        SYLoVe('delresell', (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const [targetId] = getCommandArgs(msg);
            if (!targetId || !/^\d+$/.test(targetId)) return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/delresell numeric_ID</code>`, { parse_mode: 'HTML' });
            const db = getDB();
            if (!db.resellers.includes(targetId))
                return S7.sendMessage(chatId, `${E.think} <b>User is not a Reseller.</b>`, { parse_mode: 'HTML' });
            db.resellers = db.resellers.filter(id => id !== targetId);
            saveDB(db);
            S7.sendMessage(chatId, `${E.check} ID <code>${targetId}</code> removed from <b>Resellers</b>. ${E.devil}`, { parse_mode: 'HTML' });
        });

        // ─── LIST RESELL ──────────────────────────────
        SYLoVe('listresell', async (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const db = getDB();
            if (!db.resellers.length)
                return S7.sendMessage(chatId, `${E.think} <b>No resellers found.</b>`, { parse_mode: 'HTML' });
            let text = `${E.chart} <b>Reseller List:</b>\n\n`;
            for (let i = 0; i < db.resellers.length; i++) {
                const id = db.resellers[i].toString();
                try {
                    const user  = await S7.getChat(id);
                    const uname = user.username ? `@${user.username} : ` : '';
                    text += `${i + 1}. ${uname}<code>${id}</code>\n`;
                } catch (_) { text += `${i + 1}. <code>${id}</code>\n`; }
            }
            text += `\n──────────────────`;
            S7.sendMessage(chatId, text, { parse_mode: 'HTML' });
        });

        // ─── ADD PREM ─────────────────────────────────
        SYLoVe('addprem', (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            const db = getDB();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId) && !db.resellers.includes(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const [targetId] = getCommandArgs(msg);
            if (!targetId || !/^\d+$/.test(targetId)) return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/addprem numeric_ID</code>`, { parse_mode: 'HTML' });
            if (db.premium.includes(targetId))
                return S7.sendMessage(chatId, `${E.think} <b>User is already Premium.</b>`, { parse_mode: 'HTML' });
            db.premium.push(targetId);
            saveDB(db);
            S7.sendMessage(chatId, `${E.star} ID <code>${targetId}</code> added to <b>Premium</b>. ${E.check}`, { parse_mode: 'HTML' });
        });

        // ─── DEL PREM ─────────────────────────────────
        SYLoVe('delprem', (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            const db = getDB();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId) && !db.resellers.includes(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const [targetId] = getCommandArgs(msg);
            if (!targetId || !/^\d+$/.test(targetId)) return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/delprem numeric_ID</code>`, { parse_mode: 'HTML' });
            if (!db.premium.includes(targetId))
                return S7.sendMessage(chatId, `${E.think} <b>User is not Premium.</b>`, { parse_mode: 'HTML' });
            db.premium = db.premium.filter(id => id !== targetId);
            saveDB(db);
            S7.sendMessage(chatId, `${E.check} ID <code>${targetId}</code> removed from <b>Premium</b>. ${E.devil}`, { parse_mode: 'HTML' });
        });

        // ─── LIST PREM ────────────────────────────────
        SYLoVe('listprem', async (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const db = getDB();
            if (!db.premium.length)
                return S7.sendMessage(chatId, `${E.think} <b>No premium users found.</b>`, { parse_mode: 'HTML' });
            let text = `${E.star} <b>Premium List:</b>\n\n`;
            for (let i = 0; i < db.premium.length; i++) {
                const id = db.premium[i].toString();
                try {
                    const user  = await S7.getChat(id);
                    const uname = user.username ? `@${user.username} : ` : '';
                    text += `${i + 1}. ${uname}<code>${id}</code>\n`;
                } catch (_) { text += `${i + 1}. <code>${id}</code>\n`; }
            }
            text += `\n──────────────────`;
            S7.sendMessage(chatId, text, { parse_mode: 'HTML' });
        });

        // ─── LIST GC ──────────────────────────────────
        SYLoVe('listgc', async (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            const sessions = waSessions[chatId] || [];
            if (!sessions.length)
                return S7.sendMessage(chatId, `${E.devil} <b>No Number connected.</b> Use <code>/reqpair</code>.`, { parse_mode: 'HTML' });
            let text = '';
            let totalGroups = 0;
            let index = 1;
            for (const session of sessions) {
                try {
                    const groups = Object.values(await session.sock.groupFetchAllParticipating());
                    if (!groups.length) continue;
                    text += `${E.spider} <b>Number:</b> <code>${session.num}</code>\n━━━━━━━━━━━━━━━\n`;
                    for (const group of groups) {
                        const meta = await session.sock.groupMetadata(group.id);
                        text += `${E.bolt}❏ <b>Group ${index++}</b>\n│${E.lips} <b>Name:</b> ${escapeHtml(meta.subject)}\n│${E.think} <b>ID:</b> <code>${escapeHtml(meta.id)}</code>\n│${E.green} <b>Members:</b> ${meta.participants.length}\n╰──────────────\n\n`;
                        totalGroups++;
                    }
                } catch (err) {
                    log('error', 'LISTGC', `Failed for ${session.num}: ${err.message}`);
                }
            }
            if (!totalGroups)
                return S7.sendMessage(chatId, `${E.think} <b>No groups found on connected numbers.</b>`, { parse_mode: 'HTML' });
            text = `${E.chart} <b>LIST OF GROUPS</b>\n\n${E.skull} <b>Total:</b> <code>${totalGroups}</code>\n\n` + text;
            if (text.length > 4000) {
                const fp = path.join(LoveDir, 'listgc.txt');
                fs.writeFileSync(fp, text.replace(/<[^>]*>/g, ''));
                return S7.sendDocument(chatId, fp);
            }
            S7.sendMessage(chatId, text, { parse_mode: 'HTML' });
        });

        // ─── STATE ────────────────────────────────────
        SYLoVe('state', (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            const [value] = getCommandArgs(msg);
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId))
                return S7.sendMessage(chatId, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            if (value !== '0' && value !== '1')
                return S7.sendMessage(chatId, `${E.devil} <b>Usage:</b> <code>/state 0</code> | <code>/state 1</code>`, { parse_mode: 'HTML' });
            const db = getDB();
            db.state = Number(value);
            saveDB(db);
            S7.sendMessage(chatId,
                value === '0'
                    ? `${E.green} <b>State → FREE MODE</b>\n${E.thumbs} All users allowed`
                    : `${E.skull} <b>State → PREMIUM ONLY MODE</b> ${E.devil}`,
                { parse_mode: 'HTML' }
            );
        });

        // ─── LIST USER ────────────────────────────────
        SYLoVe('listuser', (msg) => {
            const chatId = msg.chat.id.toString();
            const userId = msg.from.id.toString();
            if (!LoveGlobalState(userId)) return sendSYLove(S7, chatId);
            if (!isOwner(userId))
                return S7.sendMessage(msg.chat.id, `${E.skull} <b>You are not authorized!</b>`, { parse_mode: 'HTML' });
            const userFile = path.join(LoveDir, 'user.json');
            if (!fs.existsSync(userFile))
                return S7.sendMessage(msg.chat.id, `${E.think} <b>No users found.</b>`, { parse_mode: 'HTML' });
            const users = JSON.parse(fs.readFileSync(userFile, 'utf8'));
            let list = `${E.chart} <b>User List:</b>\n\n`;
            users.forEach((u, i) => { list += `${i + 1}. ${E.star2} <b>${escapeHtml(u.name)}</b> (<code>${escapeHtml(u.id)}</code>)\n`; });
            if (list.length > 4000) {
                const lp = path.join(LoveDir, 'list.txt');
                fs.writeFileSync(lp, list.replace(/<[^>]*>/g, ''));
                S7.sendDocument(msg.chat.id, lp);
            } else {
                S7.sendMessage(msg.chat.id, list, { parse_mode: 'HTML' });
            }
        });

        // ─── CALLBACK QUERY ───────────────────────────
        S7.on('callback_query', async (query) => {
            try {
                if (!query.message) {
                    await S7.answerCallbackQuery(query.id).catch(err => log('error', 'CALLBACK', err.message));
                    return;
                }
                if (query.data !== 'check_membership') {
                    await S7.answerCallbackQuery(query.id).catch(err => log('error', 'CALLBACK', err.message));
                }

                const chatId = query.message.chat.id;
                const uid = query.from.id.toString();
                const name = query.from.username ? `@${query.from.username}` : query.from.first_name;
                const messageOpts = { chat_id: chatId, message_id: query.message.message_id, parse_mode: 'HTML', ...Lovesbutton };
                const editMenu = text => {
                    const edit = query.message.caption ? S7.editMessageCaption : S7.editMessageText;
                    return edit.call(S7, text, messageOpts).catch(err => {
                        if (!err.message.includes('message is not modified')) log('error', 'CALLBACK', err.message);
                    });
                };

                if (query.data === 'check_membership') {
                    const isMember = await CheckSYlovesToo(S7, query.from.id);
                    if (!isMember) {
                        await S7.answerCallbackQuery(query.id, {
                            text: 'You have not joined both the channel and group yet.',
                            show_alert: true
                        }).catch(err => log('error', 'CALLBACK', err.message));
                        return;
                    }
                    await S7.answerCallbackQuery(query.id, { text: 'Membership verified.' })
                        .catch(err => log('error', 'CALLBACK', err.message));
                    await S7.deleteMessage(chatId, query.message.message_id).catch(err => log('error', 'CALLBACK', err.message));
                    await S7.sendMessage(chatId,
                        `${E.check} <b>Membership verified!</b>\nYou are a member of both channel and group.\nTry <code>/start</code> or <code>/reqpair</code>.`,
                        { parse_mode: 'HTML' }
                    );
                    return;
                }

                if (query.data === 'bug_menu') {
                    if (!LoveGlobalState(uid)) return sendSYLove(S7, chatId);
                    const bugText =
                        MainSYLoVe(name, getRuntime(), uid) +
                        `\n<blockquote>${E.drink}╔══════〔 ${E.star} 𝗕𝗨𝗚 𝗠𝗘𝗡𝗨 ${E.star} 〕══════╗\n` +
                        `╠══════════════════════════════╣\n` +
                        `║ ${E.spider} 𝗔𝗡𝗗𝗥𝗢𝗜𝗗 / 𝗜𝗢𝗦\n` +
                        `║ Crash and disruptive operations are not available.\n` +
                        `╠══════════════════════════════╣\n` +
                        `║ ${E.think} 𝗦𝗔𝗙𝗘 𝗦𝗘𝗦𝗦𝗜𝗢𝗡 𝗧𝗢𝗢𝗟𝗦\n` +
                        `║  ├─ /reqpair number — pair your own account\n` +
                        `║  ├─ /delpair number — remove your session\n` +
                        `║  ├─ /status — check your connection\n` +
                        `║  └─ /listgc — read your connected groups\n` +
                        `╚══════════════════════════════╝</blockquote>`;
                    await editMenu(bugText);
                    return;
                }

                if (query.data === 'misc_menu') {
                    if (!LoveGlobalState(uid)) return sendSYLove(S7, chatId);
                    const miscText =
                        MainSYLoVe(name, getRuntime(), uid) +
                        `\n<blockquote>${E.drink}╔══════〔 ${E.star} 𝗠𝗜𝗦𝗖 𝗠𝗘𝗡𝗨 ${E.star} 〕══════╗\n` +
                        `╠══════════════════════════════╣\n` +
                        `║ ${E.spider} 𝗪𝗛𝗔𝗧𝗦𝗔𝗣𝗣 𝗦𝗘𝗦𝗦𝗜𝗢𝗡\n` +
                        `║  ├─ /reqpair number\n` +
                        `║  ├─ /delpair number\n` +
                        `║  └─ /listgc\n` +
                        `╠══════════════════════════════╣\n` +
                        `║ ${E.think} 𝗧𝗢𝗞𝗘𝗡 𝗠𝗔𝗡𝗔𝗚𝗘𝗠𝗘𝗡𝗧\n` +
                        `║  ├─ /addtoken token\n` +
                        `║  ├─ /deltoken token\n` +
                        `║  └─ /mytoken\n` +
                        `╠══════════════════════════════╣\n` +
                        `║ ${E.star} 𝗣𝗥𝗘𝗠𝗜𝗨𝗠 / 𝗥𝗘𝗦𝗘𝗟𝗟𝗘𝗥\n` +
                        `║  ├─ /addprem ID  ├─ /delprem ID\n` +
                        `║  ├─ /listprem  ├─ /addresell ID\n` +
                        `║  └─ /delresell ID  ├─ /listresell\n` +
                        `╠══════════════════════════════╣\n` +
                        `║ ${E.skull} 𝗢𝗪𝗡𝗘𝗥\n` +
                        `║  ├─ /listuser  ├─ /state 0 | 1\n` +
                        `║  └─ /status  ├─ /help\n` +
                        `╚══════════════════════════════╝</blockquote>`;
                    await editMenu(miscText);
                    return;
                }
            } catch (err) {
                log('error', 'CALLBACK', err.message);
                await S7.answerCallbackQuery(query.id, { text: 'Could not complete that action.', show_alert: true })
                    .catch(sendError => log('error', 'CALLBACK', sendError.message));
            }
        });


    } catch (err) {
        log('error', 'STARTUP', `Could not start bot: ${redactToken(err.message, token)}`);
    }
}

// ══════════════════════════════════════════════
//  START BOTS
// ══════════════════════════════════════════════
if (!config.mainToken) {
    log('error', null, 'TELEGRAM_BOT_TOKEN is not set. Copy .env.example to .env and set your values.');
} else if (!/^\d+$/.test(config.adminId)) {
    log('error', null, 'ADMIN_TELEGRAM_ID must contain your numeric Telegram user ID.');
} else if (!/^\d+:[A-Za-z0-9_-]+$/.test(config.mainToken)) {
    log('error', null, 'TELEGRAM_BOT_TOKEN has an invalid format. Create a new token with BotFather.');
} else {
    startSYloveBot(config.mainToken);
}
