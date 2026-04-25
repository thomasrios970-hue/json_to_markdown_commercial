const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const PORT = Number(process.env.PORT || 8787);
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const QUOTAS_FILE = path.join(DATA_DIR, "quotas.json");
const PAYMENTS_FILE = path.join(DATA_DIR, "payments.json");
const SESSION_COOKIE = "wc_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14;
const MAX_BODY_BYTES = 1024 * 64;
const WEEKLY_FREE_QUOTA = 5;
const PRICE_PER_FILE_FEN = 20;
const PAYMENT_QR_URL = "/payment_qr.svg";

const MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml; charset=utf-8"
};

ensureDataFiles();

const server = http.createServer(async (req, res) => {
    try {
        setSecurityHeaders(res);

        if (req.method === "OPTIONS") {
            sendNoContent(res);
            return;
        }

        const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
        if (
            url.pathname.startsWith("/auth/") ||
            url.pathname.startsWith("/quota") ||
            url.pathname.startsWith("/payments") ||
            url.pathname === "/me"
        ) {
            await handleApi(req, res, url);
            return;
        }

        if (req.method !== "GET" && req.method !== "HEAD") {
            sendJson(res, 405, { error: "Method not allowed" });
            return;
        }

        serveStatic(req, res, url);
    } catch (error) {
        sendJson(res, error.status || 500, { error: error.status ? error.message : "Server error" });
    }
});

server.listen(PORT, () => {
    console.log(`Whale Convert backend running at http://localhost:${PORT}`);
});

async function handleApi(req, res, url) {
    if (req.method === "GET" && url.pathname === "/me") {
        const session = getSession(req);
        if (!session) {
            sendJson(res, 401, { error: "Not logged in" });
            return;
        }
        sendJson(res, 200, { user: publicUser(session.user) });
        return;
    }

    if (req.method === "POST" && url.pathname === "/auth/register") {
        const body = await readJsonBody(req);
        const credentials = validateCredentials(body);
        const users = readJsonFile(USERS_FILE, { users: [] });
        const normalizedName = normalizeUsername(credentials.username);

        if (users.users.some((user) => user.normalizedName === normalizedName)) {
            sendJson(res, 409, { error: "账号已存在" });
            return;
        }

        const user = createUser(credentials.username, credentials.password);
        users.users.push(user);
        writeJsonFile(USERS_FILE, users);

        const session = createSession(user);
        sendSessionCookie(res, session.token);
        sendJson(res, 201, { user: publicUser(user) });
        return;
    }

    if (req.method === "POST" && url.pathname === "/auth/login") {
        const body = await readJsonBody(req);
        const credentials = validateCredentials(body);
        const users = readJsonFile(USERS_FILE, { users: [] });
        const normalizedName = normalizeUsername(credentials.username);
        const user = users.users.find((item) => item.normalizedName === normalizedName);

        if (!user || !verifyPassword(credentials.password, user.password)) {
            sendJson(res, 401, { error: "账号或密码不正确" });
            return;
        }

        const session = createSession(user);
        sendSessionCookie(res, session.token);
        sendJson(res, 200, { user: publicUser(user) });
        return;
    }

    if (req.method === "POST" && url.pathname === "/auth/logout") {
        const token = readCookie(req, SESSION_COOKIE);
        if (token) {
            const sessions = readJsonFile(SESSIONS_FILE, { sessions: [] });
            sessions.sessions = sessions.sessions.filter((session) => session.token !== token);
            writeJsonFile(SESSIONS_FILE, sessions);
        }
        clearSessionCookie(res);
        sendJson(res, 200, { ok: true });
        return;
    }

    if (req.method === "GET" && url.pathname === "/quota") {
        const { user } = requireSession(req);
        sendJson(res, 200, { quota: getQuota(user.id) });
        return;
    }

    if (req.method === "POST" && url.pathname === "/quota/consume") {
        const { user } = requireSession(req);
        const body = await readJsonBody(req);
        const fileCount = validateFileCount(body?.fileCount);
        const quota = consumeQuota(user.id, fileCount);
        sendJson(res, 200, { quota });
        return;
    }

    if (req.method === "POST" && url.pathname === "/payments") {
        const { user } = requireSession(req);
        const body = await readJsonBody(req);
        const fileCount = validateFileCount(body?.fileCount);
        const type = body?.type === "conversion" ? "conversion" : "recharge";
        const order = createPaymentOrder(user.id, fileCount, type);
        sendJson(res, 201, {
            orderId: order.id,
            amountFen: order.amountFen,
            qrCodeUrl: PAYMENT_QR_URL
        });
        return;
    }

    if (req.method === "POST" && url.pathname === "/payments/verify") {
        const { user } = requireSession(req);
        const body = await readJsonBody(req);
        const result = verifyPaymentOrder(user.id, body?.orderId, body?.note);
        sendJson(res, 200, result);
        return;
    }

    sendJson(res, 404, { error: "Not found" });
}

function requireSession(req) {
    const session = getSession(req);
    if (!session) throwHttpError(401, "请先登录账号");
    return session;
}

function createUser(username, password) {
    const salt = crypto.randomBytes(16).toString("hex");
    return {
        id: crypto.randomUUID(),
        username: username.trim(),
        normalizedName: normalizeUsername(username),
        password: hashPassword(password, salt),
        createdAt: new Date().toISOString()
    };
}

function createSession(user) {
    const sessions = readJsonFile(SESSIONS_FILE, { sessions: [] });
    const now = Date.now();
    const session = {
        token: crypto.randomBytes(32).toString("hex"),
        userId: user.id,
        expiresAt: now + SESSION_TTL_MS,
        createdAt: new Date(now).toISOString()
    };

    sessions.sessions = sessions.sessions.filter((item) => item.expiresAt > now && item.userId !== user.id);
    sessions.sessions.push(session);
    writeJsonFile(SESSIONS_FILE, sessions);
    return session;
}

function getSession(req) {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) return null;

    const now = Date.now();
    const sessions = readJsonFile(SESSIONS_FILE, { sessions: [] });
    const session = sessions.sessions.find((item) => item.token === token && item.expiresAt > now);
    if (!session) return null;

    const users = readJsonFile(USERS_FILE, { users: [] });
    const user = users.users.find((item) => item.id === session.userId);
    return user ? { session, user } : null;
}

function hashPassword(password, salt) {
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    return { algorithm: "scrypt", salt, hash };
}

function verifyPassword(password, stored) {
    if (!stored?.salt || !stored?.hash) return false;
    const candidate = crypto.scryptSync(password, stored.salt, 64);
    const expected = Buffer.from(stored.hash, "hex");
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function publicUser(user) {
    return {
        id: user.id,
        username: user.username,
        name: user.username
    };
}

function createPaymentOrder(userId, fileCount, type) {
    const payments = readJsonFile(PAYMENTS_FILE, { payments: [] });
    const order = {
        id: crypto.randomUUID(),
        userId,
        type,
        fileCount,
        amountFen: fileCount * PRICE_PER_FILE_FEN,
        status: "pending",
        createdAt: new Date().toISOString(),
        paidAt: null,
        note: ""
    };
    payments.payments.push(order);
    writeJsonFile(PAYMENTS_FILE, payments);
    return order;
}

function verifyPaymentOrder(userId, orderId, note) {
    const payments = readJsonFile(PAYMENTS_FILE, { payments: [] });
    const order = payments.payments.find((item) => item.id === orderId && item.userId === userId);
    if (!order) throwHttpError(404, "订单不存在");

    if (order.status === "paid") {
        return { paid: true, orderId: order.id, quota: getQuota(userId) };
    }

    order.status = "paid";
    order.paidAt = new Date().toISOString();
    order.note = String(note || "").trim();
    writeJsonFile(PAYMENTS_FILE, payments);

    const quota = addPaidCredits(userId, order.fileCount);
    return { paid: true, orderId: order.id, quota };
}

function getQuota(userId) {
    const quotas = readJsonFile(QUOTAS_FILE, { quotas: {} });
    const key = quotaKey(userId);
    const record = quotas.quotas[key] || createQuotaRecord(userId);
    const freeLeft = Math.max(0, WEEKLY_FREE_QUOTA - record.freeUsed);
    return {
        weekKey: record.weekKey,
        weeklyFreeQuota: WEEKLY_FREE_QUOTA,
        freeLeft,
        paidCredits: record.paidCredits,
        totalLeft: freeLeft + record.paidCredits,
        usedCount: record.totalUsed
    };
}

function addPaidCredits(userId, count) {
    const quotas = readJsonFile(QUOTAS_FILE, { quotas: {} });
    const key = quotaKey(userId);
    const record = quotas.quotas[key] || createQuotaRecord(userId);
    record.paidCredits += count;
    quotas.quotas[key] = record;
    writeJsonFile(QUOTAS_FILE, quotas);
    return getQuota(userId);
}

function consumeQuota(userId, fileCount) {
    const quotas = readJsonFile(QUOTAS_FILE, { quotas: {} });
    const key = quotaKey(userId);
    const record = quotas.quotas[key] || createQuotaRecord(userId);
    const freeLeft = Math.max(0, WEEKLY_FREE_QUOTA - record.freeUsed);
    const totalLeft = freeLeft + record.paidCredits;

    if (totalLeft < fileCount) {
        throwHttpError(402, "本周剩余次数不足，请先充值");
    }

    const freeUsed = Math.min(freeLeft, fileCount);
    const paidUsed = fileCount - freeUsed;
    record.freeUsed += freeUsed;
    record.paidCredits = Math.max(0, record.paidCredits - paidUsed);
    record.totalUsed += fileCount;
    quotas.quotas[key] = record;
    writeJsonFile(QUOTAS_FILE, quotas);
    return getQuota(userId);
}

function createQuotaRecord(userId) {
    return {
        userId,
        weekKey: getIsoWeekKey(),
        freeUsed: 0,
        paidCredits: 0,
        totalUsed: 0
    };
}

function quotaKey(userId) {
    return `${userId}:${getIsoWeekKey()}`;
}

function validateFileCount(value) {
    const fileCount = Math.floor(Number(value));
    if (!Number.isFinite(fileCount) || fileCount < 1 || fileCount > 999) {
        throwHttpError(400, "数量需为 1-999");
    }
    return fileCount;
}

function getIsoWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function validateCredentials(body) {
    const username = String(body?.username || "").trim();
    const password = String(body?.password || "");

    if (!/^[A-Za-z0-9_\u4e00-\u9fa5.-]{3,32}$/.test(username)) {
        throwHttpError(400, "账号需为 3-32 个字符，可包含中文、字母、数字、下划线、点和短横线");
    }

    if (password.length < 6 || password.length > 72) {
        throwHttpError(400, "密码长度需为 6-72 个字符");
    }

    return { username, password };
}

function normalizeUsername(username) {
    return username.trim().toLowerCase();
}

function serveStatic(req, res, url) {
    const pathname = decodeURIComponent(url.pathname);
    const requestedPath = pathname === "/" ? "/index.html" : pathname;
    const filePath = path.normalize(path.join(ROOT_DIR, requestedPath));

    if (
        !filePath.startsWith(ROOT_DIR) ||
        filePath.includes(`${path.sep}.git${path.sep}`) ||
        filePath.startsWith(path.join(ROOT_DIR, "backend"))
    ) {
        sendJson(res, 403, { error: "Forbidden" });
        return;
    }

    fs.stat(filePath, (error, stat) => {
        if (error || !stat.isFile()) {
            sendJson(res, 404, { error: "Not found" });
            return;
        }

        const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "Content-Type": type });
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        fs.createReadStream(filePath).pipe(res);
    });
}

function ensureDataFiles() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(USERS_FILE)) writeJsonFile(USERS_FILE, { users: [] });
    if (!fs.existsSync(SESSIONS_FILE)) writeJsonFile(SESSIONS_FILE, { sessions: [] });
    if (!fs.existsSync(QUOTAS_FILE)) writeJsonFile(QUOTAS_FILE, { quotas: {} });
    if (!fs.existsSync(PAYMENTS_FILE)) writeJsonFile(PAYMENTS_FILE, { payments: [] });
}

function readJsonFile(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
        return fallback;
    }
}

function writeJsonFile(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

function readCookie(req, name) {
    const cookieHeader = req.headers.cookie || "";
    const cookies = cookieHeader.split(";").map((part) => part.trim());
    const target = cookies.find((part) => part.startsWith(`${name}=`));
    return target ? decodeURIComponent(target.slice(name.length + 1)) : "";
}

function sendSessionCookie(res, token) {
    const secure = process.env.COOKIE_SECURE === "1" ? "; Secure" : "";
    res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`
    );
}

function clearSessionCookie(res) {
    res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

function setSecurityHeaders(res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
}

function sendJson(res, status, payload) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(payload));
}

function sendNoContent(res) {
    res.writeHead(204);
    res.end();
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let raw = "";
        req.on("data", (chunk) => {
            raw += chunk;
            if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
                reject(createHttpError(413, "请求内容过大"));
                req.destroy();
            }
        });
        req.on("end", () => {
            try {
                resolve(raw ? JSON.parse(raw) : {});
            } catch {
                reject(createHttpError(400, "JSON 格式不正确"));
            }
        });
        req.on("error", reject);
    });
}

function createHttpError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function throwHttpError(status, message) {
    throw createHttpError(status, message);
}
