# 鲸鱼 convert

在线 JSON / JSONL 到 Markdown 转换器。当前版本保留原有格式支持，并加入商用流程：

- 自建账号注册/登录
- 每个账号每周 5 次免费转换额度
- 顶部显示本周剩余次数，每周一刷新
- 支持自定义充值次数，0.20 元/次
- 超过剩余额度时展示付款二维码
- 支持单文件和多文件转换
- 支持 Codex rollout JSONL、Claude Exporter JSON、OpenAI / Claude 风格 messages JSON、简单消息数组 JSON
- 纯前端可零成本部署，后续可接真实登录、支付和额度接口

## 本地预览

启动后端并打开本地网页：

```bash
npm start
```

然后访问：

```txt
http://localhost:8787
```

主页面点击“登录 / 注册”，或直接打开：

```txt
http://localhost:8787/auth.html
```

账号注册/登录、额度、充值订单会走本地后端，数据保存在 `backend/data/`。

## 命令行转换

```bash
python convert_rollout_jsonl_to_md.py input.jsonl
```

## 商用上线提醒

当前默认是零成本演示模式，额度记录保存在浏览器 `localStorage`，适合展示和早期测试，不适合防刷计费。

真正商用建议接入一个低成本后端，详见 [COMMERCIAL_SETUP.md](COMMERCIAL_SETUP.md)。

## 配置

修改 [config.js](config.js)：

```js
window.JSON2MD_CONFIG = {
    weeklyFreeQuota: 5,
    pricePerFileFen: 20,
    apiBaseUrl: "",
    paymentQrUrl: "payment_qr.svg"
};
```

`apiBaseUrl` 当前指向本地后端 `http://localhost:8787`。上线时改成正式后端地址。
