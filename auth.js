const AUTH_CONFIG = {
    apiBaseUrl: "",
    ...(window.JSON2MD_CONFIG || {})
};

document.addEventListener("DOMContentLoaded", () => {
    const elements = {
        loginTab: document.getElementById("loginTab"),
        registerTab: document.getElementById("registerTab"),
        title: document.getElementById("authTitle"),
        hint: document.getElementById("authHint"),
        form: document.getElementById("authForm"),
        username: document.getElementById("authUsername"),
        password: document.getElementById("authPassword"),
        submit: document.getElementById("authSubmit"),
        status: document.getElementById("authStatus")
    };

    let mode = "login";

    elements.loginTab.addEventListener("click", () => setMode("login"));
    elements.registerTab.addEventListener("click", () => setMode("register"));
    elements.form.addEventListener("submit", handleSubmit);

    checkExistingSession();

    function setMode(nextMode) {
        mode = nextMode;
        const isRegister = mode === "register";
        elements.loginTab.classList.toggle("active", !isRegister);
        elements.registerTab.classList.toggle("active", isRegister);
        elements.title.textContent = isRegister ? "注册账号" : "登录账号";
        elements.hint.textContent = isRegister ? "创建账号后会自动登录。" : "输入账号和密码继续使用。";
        elements.submit.textContent = isRegister ? "注册并登录" : "登录";
        elements.password.autocomplete = isRegister ? "new-password" : "current-password";
        setStatus("");
    }

    async function checkExistingSession() {
        if (!AUTH_CONFIG.apiBaseUrl) return;
        try {
            await apiGet("/me");
            setStatus("你已登录，正在返回转换工具...");
            window.setTimeout(() => {
                window.location.href = "index.html";
            }, 700);
        } catch {
            // Not logged in yet.
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        const credentials = readCredentials();
        if (!credentials) return;

        setLoading(true);
        setStatus(mode === "register" ? "正在注册..." : "正在登录...");

        try {
            if (AUTH_CONFIG.apiBaseUrl) {
                const path = mode === "register" ? "/auth/register" : "/auth/login";
                await apiPost(path, credentials);
            } else if (mode === "register") {
                await registerLocalAccount(credentials);
            } else {
                await loginLocalAccount(credentials);
            }

            setStatus(mode === "register" ? "注册成功，正在返回..." : "登录成功，正在返回...");
            window.setTimeout(() => {
                window.location.href = "index.html";
            }, 700);
        } catch (error) {
            setStatus(error.message, true);
        } finally {
            setLoading(false);
        }
    }

    function readCredentials() {
        const username = elements.username.value.trim();
        const password = elements.password.value;

        if (username.length < 3 || username.length > 32) {
            setStatus("账号长度需为 3-32 个字符。", true);
            return null;
        }

        if (password.length < 6 || password.length > 72) {
            setStatus("密码长度需为 6-72 个字符。", true);
            return null;
        }

        return { username, password };
    }

    function setLoading(isLoading) {
        elements.submit.disabled = isLoading;
        elements.loginTab.disabled = isLoading;
        elements.registerTab.disabled = isLoading;
    }

    function setStatus(message, isError = false) {
        elements.status.textContent = message;
        elements.status.classList.toggle("error", isError);
    }
});

async function registerLocalAccount(credentials) {
    const accounts = loadAccounts();
    const normalizedName = credentials.username.toLowerCase();

    if (accounts[normalizedName]) {
        throw new Error("账号已存在，请直接登录");
    }

    const salt = createId();
    const account = {
        id: `local-${createId()}`,
        username: credentials.username,
        normalizedName,
        salt,
        passwordHash: await hashPassword(credentials.password, salt),
        createdAt: new Date().toISOString()
    };
    accounts[normalizedName] = account;
    saveAccounts(accounts);
    saveCurrentUser(account);
}

async function loginLocalAccount(credentials) {
    const account = loadAccounts()[credentials.username.toLowerCase()];
    if (!account) {
        throw new Error("账号不存在，请先注册");
    }

    const passwordHash = await hashPassword(credentials.password, account.salt);
    if (passwordHash !== account.passwordHash) {
        throw new Error("账号或密码不正确");
    }

    saveCurrentUser(account);
}

function saveCurrentUser(account) {
    localStorage.setItem("json2md-commercial:user", JSON.stringify({
        id: account.id,
        name: account.username,
        demo: true
    }));
}

function loadAccounts() {
    try {
        return JSON.parse(localStorage.getItem("json2md-commercial:accounts") || "{}");
    } catch {
        return {};
    }
}

function saveAccounts(accounts) {
    localStorage.setItem("json2md-commercial:accounts", JSON.stringify(accounts));
}

async function hashPassword(password, salt) {
    const value = `${salt}:${password}`;
    if (window.crypto?.subtle && window.TextEncoder) {
        const bytes = new TextEncoder().encode(value);
        const digest = await window.crypto.subtle.digest("SHA-256", bytes);
        return Array.from(new Uint8Array(digest))
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("");
    }

    return `demo:${encodeURIComponent(value)}`;
}

function createId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function trimSlash(value) {
    return value.replace(/\/+$/, "");
}

async function apiPost(path, body) {
    const response = await fetch(`${trimSlash(AUTH_CONFIG.apiBaseUrl)}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body)
    });
    return readApiResponse(response);
}

async function apiGet(path) {
    const response = await fetch(`${trimSlash(AUTH_CONFIG.apiBaseUrl)}${path}`, {
        method: "GET",
        credentials: "include"
    });
    return readApiResponse(response);
}

async function readApiResponse(response) {
    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};
    if (!response.ok) {
        throw new Error(payload.error || `接口返回 ${response.status}`);
    }
    return payload;
}
