const APP_CONFIG = {
    weeklyFreeQuota: 5,
    pricePerFileFen: 20,
    apiBaseUrl: "",
    paymentQrUrl: "payment_qr.svg",
    ...(window.JSON2MD_CONFIG || {})
};

const STORAGE_PREFIX = "json2md-commercial";

document.addEventListener("DOMContentLoaded", () => {
    const elements = {
        accountState: document.getElementById("accountState"),
        badgeLeft: document.getElementById("badgeLeft"),
        authLink: document.getElementById("authLink"),
        logoutBtn: document.getElementById("logoutBtn"),
        fileInput: document.getElementById("fileInput"),
        fileHint: document.getElementById("fileHint"),
        previewFilename: document.getElementById("previewFilename"),
        previewContent: document.getElementById("previewContent"),
        convertBtn: document.getElementById("convertBtn"),
        freeLeft: document.getElementById("freeLeft"),
        usedCount: document.getElementById("usedCount"),
        rechargeCount: document.getElementById("rechargeCount"),
        rechargeAmount: document.getElementById("rechargeAmount"),
        rechargeBtn: document.getElementById("rechargeBtn"),
        status: document.getElementById("status"),
        paymentSection: document.getElementById("paymentSection"),
        paymentTitle: document.getElementById("paymentTitle"),
        paymentCopy: document.getElementById("paymentCopy"),
        paymentAmount: document.getElementById("paymentAmount"),
        qrCode: document.getElementById("qrCode"),
        paymentNote: document.getElementById("paymentNote"),
        confirmPaymentBtn: document.getElementById("confirmPaymentBtn")
    };

    const state = {
        user: APP_CONFIG.apiBaseUrl ? null : loadStoredUser(),
        quota: null,
        pendingFiles: [],
        pendingPaidCount: 0,
        pendingOrderId: "",
        pendingMode: ""
    };

    elements.logoutBtn.addEventListener("click", logout);
    elements.fileInput.addEventListener("change", refreshFileHint);
    elements.convertBtn.addEventListener("click", prepareConversion);
    elements.rechargeCount.addEventListener("input", refreshRechargeAmount);
    elements.rechargeBtn.addEventListener("click", prepareRecharge);
    elements.confirmPaymentBtn.addEventListener("click", confirmPayment);

    refreshRechargeAmount();
    if (APP_CONFIG.apiBaseUrl) {
        restoreSession();
    } else {
        refreshUi();
    }

    async function restoreSession() {
        localStorage.removeItem(`${STORAGE_PREFIX}:user`);
        try {
            const result = await apiGet("/me");
            applyLoggedInUser(result.user || result);
            await refreshQuota();
        } catch {
            state.user = null;
            state.quota = null;
            refreshUi();
        }
    }

    async function logout() {
        if (APP_CONFIG.apiBaseUrl) {
            try {
                await apiPost("/auth/logout", {});
            } catch {
                // Local UI should still clear if the session already expired.
            }
        }

        state.user = null;
        state.quota = null;
        state.pendingFiles = [];
        localStorage.removeItem(`${STORAGE_PREFIX}:user`);
        hidePayment();
        setAccountMessage("已退出登录。");
        refreshUi();
    }

    async function refreshFileHint() {
        const files = getSelectedFiles();
        if (!files.length) {
            elements.fileHint.textContent = "选择 JSON / JSONL 文件";
            elements.previewFilename.textContent = "未选择文件";
            elements.previewContent.textContent = "选择文件后，这里会显示可滑动的 Markdown 预览。";
        } else if (files.length === 1) {
            elements.fileHint.textContent = files[0].name;
        } else {
            elements.fileHint.textContent = `已选择 ${files.length} 个文件`;
        }
        await refreshPreview(files[0]);
        refreshUi();
    }

    async function prepareConversion() {
        clearStatus();

        if (!state.user) {
            setStatus("请先登录账号。", true);
            return;
        }

        const files = getSelectedFiles();
        if (!files.length) {
            setStatus("请选择需要转换的 JSON 或 JSONL 文件。", true);
            return;
        }

        const available = getTotalLeft();
        if (available < files.length) {
            await showPayment(files, files.length - available, "conversion");
            return;
        }

        await convertFiles(files);
    }

    async function prepareRecharge() {
        clearStatus();

        if (!state.user) {
            setStatus("请先登录账号。", true);
            return;
        }

        const count = readRechargeCount();
        if (!count) {
            setStatus("请输入有效的充值数量。", true);
            return;
        }

        await showPayment([], count, "recharge");
    }

    async function convertFiles(files) {
        try {
            elements.convertBtn.disabled = true;
            const converted = [];

            for (const file of files) {
                const text = await file.text();
                const data = parseInput(text, file.name);
                const markdown = convertToMarkdown(data);
                if (!markdown.trim()) {
                    throw new Error(`${file.name} 没有提取到可转换的消息内容`);
                }
                converted.push({
                    filename: toMarkdownName(file.name),
                    markdown
                });
            }

            await consumeQuota(files.length);
            if (converted[0]) {
                elements.previewFilename.textContent = converted[0].filename;
                elements.previewContent.textContent = converted[0].markdown;
            }
            converted.forEach((item, index) => {
                window.setTimeout(() => downloadMarkdown(item.markdown, item.filename), index * 180);
            });
            hidePayment();
            setStatus(`转换完成：${converted.length} 个文件。`);
        } catch (error) {
            setStatus(`转换失败：${error.message}`, true);
        } finally {
            refreshUi();
        }
    }

    async function showPayment(files, paidCount, mode) {
        state.pendingFiles = files;
        state.pendingPaidCount = paidCount;
        state.pendingOrderId = "";
        state.pendingMode = mode;

        const amountFen = paidCount * APP_CONFIG.pricePerFileFen;
        elements.paymentTitle.textContent = mode === "recharge" ? "扫码充值" : "扫码解锁本次转换";
        elements.paymentAmount.textContent = formatYuan(amountFen);
        elements.paymentCopy.textContent = mode === "recharge"
            ? `本次充值 ${paidCount} 次，充值后会增加到本周剩余次数。`
            : `当前还差 ${paidCount} 次额度，按 ${formatYuan(APP_CONFIG.pricePerFileFen)}/次计费。`;
        elements.confirmPaymentBtn.textContent = mode === "recharge" ? "我已支付，增加次数" : "我已支付，继续转换";
        elements.qrCode.src = APP_CONFIG.paymentQrUrl || "payment_qr.svg";
        elements.paymentSection.hidden = false;

        if (APP_CONFIG.apiBaseUrl) {
            try {
                const order = await apiPost("/payments", { fileCount: paidCount, type: mode });
                state.pendingOrderId = order.orderId || "";
                elements.qrCode.src = order.qrCodeUrl || elements.qrCode.src;
                elements.paymentAmount.textContent = formatYuan(order.amountFen || amountFen);
            } catch (error) {
                setStatus(`创建支付订单失败：${error.message}`, true);
            }
        } else {
            setStatus("当前为零成本演示模式：扫码图需上线前替换为真实收款码。");
        }
    }

    async function confirmPayment() {
        if (!state.pendingPaidCount) {
            hidePayment();
            return;
        }

        try {
            elements.confirmPaymentBtn.disabled = true;
            let verifiedQuota = null;
            if (APP_CONFIG.apiBaseUrl) {
                const result = await apiPost("/payments/verify", {
                    orderId: state.pendingOrderId,
                    note: elements.paymentNote.value.trim()
                });
                if (!result.paid) {
                    setStatus("暂未确认到账，请稍后再试。", true);
                    return;
                }
                verifiedQuota = result.quota || null;
            }

            if (APP_CONFIG.apiBaseUrl && verifiedQuota) {
                state.quota = verifiedQuota;
            } else {
                addPaidCredits(state.pendingPaidCount);
            }

            const files = [...state.pendingFiles];
            const mode = state.pendingMode;
            state.pendingFiles = [];
            state.pendingPaidCount = 0;
            state.pendingMode = "";
            elements.paymentNote.value = "";

            if (mode === "conversion") {
                setStatus("付费额度已解锁，正在转换。");
                await convertFiles(files);
                return;
            }

            hidePayment();
            setStatus("充值成功，次数已加入本周剩余次数。");
        } catch (error) {
            setStatus(`支付确认失败：${error.message}`, true);
        } finally {
            elements.confirmPaymentBtn.disabled = false;
            refreshUi();
        }
    }

    function refreshUi() {
        const used = state.user ? getTotalUsedCount() : 0;
        const left = state.user ? getTotalLeft() : APP_CONFIG.weeklyFreeQuota;

        if (state.user) {
            setAccountMessage(`${state.user.name} · ${state.user.demo ? "本地演示账号" : "已登录"}`);
        } else if (!elements.accountState.textContent || elements.accountState.textContent.includes("·")) {
            setAccountMessage("请登录后转换");
        }
        elements.logoutBtn.hidden = !state.user;
        elements.authLink.hidden = Boolean(state.user);
        elements.usedCount.textContent = String(used);
        elements.freeLeft.textContent = String(left);
        elements.badgeLeft.textContent = String(left);
        elements.convertBtn.disabled = !state.user || !getSelectedFiles().length;
        elements.rechargeBtn.disabled = !state.user;
    }

    function hidePayment() {
        elements.paymentSection.hidden = true;
    }

    function setStatus(message, isError = false) {
        elements.status.textContent = message;
        elements.status.classList.toggle("error", isError);
    }

    function setAccountMessage(message, isError = false) {
        elements.accountState.textContent = message;
        elements.accountState.classList.toggle("error", isError);
    }

    async function refreshQuota() {
        if (!APP_CONFIG.apiBaseUrl || !state.user) return;

        try {
            const result = await apiGet("/quota");
            state.quota = result.quota;
            refreshUi();
        } catch (error) {
            setStatus(`读取额度失败：${error.message}`, true);
        }
    }

    function clearStatus() {
        setStatus("");
    }

    async function refreshPreview(file) {
        if (!file) return;

        elements.previewFilename.textContent = file.name;

        if (!state.user) {
            elements.previewContent.textContent = "请先登录账号，登录后有剩余次数才可预览。";
            return;
        }

        if (getTotalLeft() <= 0) {
            elements.previewContent.textContent = "本周剩余次数不足，充值后可预览和转换。";
            return;
        }

        elements.previewContent.textContent = "正在生成预览...";

        try {
            const text = await file.text();
            const data = parseInput(text, file.name);
            const markdown = convertToMarkdown(data);
            elements.previewContent.textContent = markdown.trim() || "没有提取到可预览的消息内容。";
        } catch (error) {
            elements.previewContent.textContent = `预览失败：${error.message}`;
        }
    }

    function getSelectedFiles() {
        return Array.from(elements.fileInput.files || []);
    }

    function getUsedCount() {
        return Number(localStorage.getItem(accountStorageKey(`usage:${getIsoWeekKey()}`)) || 0);
    }

    function setUsedCount(value) {
        localStorage.setItem(accountStorageKey(`usage:${getIsoWeekKey()}`), String(value));
    }

    function getTotalUsedCount() {
        if (APP_CONFIG.apiBaseUrl && state.quota) {
            return state.quota.usedCount;
        }
        return Number(localStorage.getItem(accountStorageKey(`totalUsage:${getIsoWeekKey()}`)) || getUsedCount());
    }

    function setTotalUsedCount(value) {
        localStorage.setItem(accountStorageKey(`totalUsage:${getIsoWeekKey()}`), String(value));
    }

    function getFreeLeft() {
        if (APP_CONFIG.apiBaseUrl && state.quota) {
            return state.quota.freeLeft;
        }
        return Math.max(0, APP_CONFIG.weeklyFreeQuota - getUsedCount());
    }

    function getTotalLeft() {
        if (APP_CONFIG.apiBaseUrl && state.quota) {
            return state.quota.totalLeft;
        }
        return getFreeLeft() + getPaidCredits();
    }

    function getPaidCredits() {
        if (APP_CONFIG.apiBaseUrl && state.quota) {
            return state.quota.paidCredits;
        }
        return Number(localStorage.getItem(accountStorageKey(`paidCredits:${getIsoWeekKey()}`)) || 0);
    }

    function addPaidCredits(count) {
        localStorage.setItem(accountStorageKey(`paidCredits:${getIsoWeekKey()}`), String(getPaidCredits() + count));
    }

    async function consumeQuota(fileCount) {
        if (APP_CONFIG.apiBaseUrl) {
            const result = await apiPost("/quota/consume", { fileCount });
            state.quota = result.quota;
            return;
        }

        const freeUsed = Math.min(getFreeLeft(), fileCount);
        const paidUsed = fileCount - freeUsed;
        setUsedCount(getUsedCount() + freeUsed);
        setTotalUsedCount(getTotalUsedCount() + fileCount);
        if (paidUsed > 0) {
            localStorage.setItem(accountStorageKey(`paidCredits:${getIsoWeekKey()}`), String(Math.max(0, getPaidCredits() - paidUsed)));
        }
    }

    function refreshRechargeAmount() {
        const count = readRechargeCount();
        elements.rechargeAmount.textContent = formatYuan(count * APP_CONFIG.pricePerFileFen);
    }

    function readRechargeCount() {
        const value = Math.floor(Number(elements.rechargeCount.value));
        return Number.isFinite(value) && value > 0 ? value : 0;
    }

    function accountStorageKey(name) {
        return `${STORAGE_PREFIX}:${state.user.id}:${name}`;
    }

    function applyLoggedInUser(user) {
        state.user = {
            id: user.id || `local-${createId()}`,
            name: user.name || user.username || "账号用户",
            demo: Boolean(user.demo || !APP_CONFIG.apiBaseUrl)
        };
        localStorage.setItem(`${STORAGE_PREFIX}:user`, JSON.stringify(state.user));
        refreshUi();
    }
});

function parseInput(text, filename = "") {
    const trimmed = text.trim();
    if (!trimmed) {
        throw new Error("文件内容为空");
    }

    if (filename.toLowerCase().endsWith(".jsonl")) {
        return trimmed
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line, index) => {
                try {
                    return JSON.parse(line);
                } catch (error) {
                    throw new Error(`第 ${index + 1} 行不是有效 JSON`);
                }
            });
    }

    return JSON.parse(trimmed);
}

function convertToMarkdown(data) {
    const messages = getRenderableMessages(data);
    if (!messages.length) {
        throw new Error("不支持的 JSON 格式");
    }

    return messages
        .map(({ role, content }) => `## ${role}\n\n${content}\n\n---\n`)
        .join("\n");
}

function getRenderableMessages(data) {
    return collectMessages(data).map(readMessage).filter(Boolean);
}

function collectMessages(data) {
    if (Array.isArray(data)) {
        const fromRecords = data.flatMap((item) => {
            if (isMessageLike(item)) return [item];
            if (Array.isArray(item?.messages)) return item.messages;
            if (Array.isArray(item?.payload?.messages)) return item.payload.messages;
            if (isMessageLike(item?.payload)) return [item.payload];
            if (isMessageLike(item?.message)) return [item.message];
            return [];
        });
        return fromRecords.length ? fromRecords : data;
    }

    if (!data || typeof data !== "object") return [];

    const containers = [
        data.messages,
        data.conversation?.messages,
        data.chat_messages,
        data.data?.messages,
        data.payload?.messages
    ];
    return containers.find(Array.isArray) || [];
}

function isMessageLike(value) {
    if (!value || typeof value !== "object") return false;
    return Boolean(
        ("payload" in value && isMessageLike(value.payload)) ||
        ("role" in value && ("content" in value || "say" in value || "text" in value)) ||
        ("author" in value && "content" in value) ||
        ("sender" in value && ("content" in value || "text" in value))
    );
}

function readMessage(message) {
    if (!message || typeof message !== "object") return null;

    const sources = [
        message,
        message.payload,
        message.message,
        message.data,
        message.item
    ].filter((value) => value && typeof value === "object");

    for (const source of sources) {
        const role = normalizeRole(source.role || source.author?.role || source.sender || source.type);
        const content = normalizeContent(source.content ?? source.say ?? source.text ?? source.message);
        if (role && content) {
            return { role, content };
        }
    }

    return null;
}

function normalizeRole(role) {
    if (!role) return "";
    const value = String(role).trim().toLowerCase();
    if (["user", "human", "prompt"].includes(value)) return "user";
    if (["assistant", "ai", "model", "response"].includes(value)) return "assistant";
    if (value === "system") return "system";
    return "";
}

function normalizeContent(content) {
    if (content === null || content === undefined) return "";
    if (typeof content === "string") return content.trim();
    if (typeof content === "number" || typeof content === "boolean") return String(content);

    if (Array.isArray(content)) {
        return content
            .map(normalizeContent)
            .filter(Boolean)
            .join("\n\n")
            .trim();
    }

    if (typeof content === "object") {
        if ("text" in content) return normalizeContent(content.text);
        if ("content" in content) return normalizeContent(content.content);
        if ("value" in content) return normalizeContent(content.value);
        if (content.type === "image" || content.type === "image_url") return "[image]";
        return "";
    }

    return "";
}

function downloadMarkdown(content, filename) {
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

function toMarkdownName(filename) {
    return filename.replace(/\.[^/.]+$/, "").replace(/[\\/:*?"<>|]/g, "_") + ".md";
}

function getIsoWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function formatYuan(fen) {
    return `${(fen / 100).toFixed(2)} 元`;
}

function loadStoredUser() {
    try {
        return JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}:user`) || "null");
    } catch {
        return null;
    }
}

function createId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function trimSlash(value) {
    return value.replace(/\/+$/, "");
}

async function apiPost(path, body) {
    const response = await fetch(`${trimSlash(APP_CONFIG.apiBaseUrl)}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body)
    });
    return readApiResponse(response);
}

async function apiGet(path) {
    const response = await fetch(`${trimSlash(APP_CONFIG.apiBaseUrl)}${path}`, {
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

window.JSON2MD = {
    parseInput,
    convertToMarkdown,
    collectMessages,
    readMessage,
    getRenderableMessages
};
