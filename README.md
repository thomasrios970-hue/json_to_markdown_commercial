# 鲸鱼 convert

在线 JSON / JSONL 到 Markdown 转换器。当前版本保留原有格式支持，并加入商用流程：

- QQ 登录、微信登录入口
- 每个账号每周 5 次免费转换额度
- 顶部显示本周剩余次数，每周一刷新
- 支持自定义充值次数，0.20 元/次
- 超过剩余额度时展示付款二维码
- 支持单文件和多文件转换
- 支持 Codex rollout JSONL、Claude Exporter JSON、OpenAI / Claude 风格 messages JSON、简单消息数组 JSON
- 纯前端可零成本部署，后续可接真实登录、支付和额度接口

## 本地预览

直接用浏览器打开 `index.html` 即可。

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

`apiBaseUrl` 留空时走零成本演示模式；填入后端地址后，页面会尝试调用登录、创建订单和支付确认接口。
