const isLocalBackend = ["localhost", "127.0.0.1"].includes(window.location.hostname);

window.JSON2MD_CONFIG = {
    weeklyFreeQuota: 5,
    pricePerFileFen: 20,
    apiBaseUrl: isLocalBackend ? "http://localhost:8787" : "",
    paymentQrUrl: "payment_qr.svg"
};
