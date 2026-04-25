# 商用部署方案

## 方案一：零成本演示版

- 部署：本地 Node 后端或 GitHub Pages 静态版
- 登录：本地 Node 后端自建账号库
- 额度：本地 Node 后端保存到 `backend/data/quotas.json`
- 支付：本地 Node 后端创建订单，确认后写入 `backend/data/payments.json`
- 成本：0 元
- 风险：无法防刷，用户清缓存或换浏览器会重置额度

适合早期验证页面、价格和转化需求。

本地运行：

```bash
npm start
```

访问：

```txt
http://localhost:8787
```

## 方案二：最低成本可商用版

- 前端：GitHub Pages，0 元
- 后端：Cloudflare Workers 免费额度
- 数据：Cloudflare D1 或 KV 免费额度
- 登录：自建账号库，服务端保存账号、密码哈希和登录会话
- 支付：微信支付/收款码 + 后端订单记录
- 成本：通常可压到 0 元/月起；如果接正式支付，商户号、域名备案可能有一次性或平台要求

建议后端接口：

```txt
POST /auth/register
POST /auth/login
POST /auth/logout
GET  /me
POST /quota/consume
POST /payments
POST /payments/verify
```

页面已经预留 `apiBaseUrl`，填入后端地址后会调用：

- `POST /auth/register` 注册，参数 `{ "username": "...", "password": "..." }`
- `POST /auth/login` 登录，参数 `{ "username": "...", "password": "..." }`
- `POST /auth/logout` 退出
- `GET /me` 恢复登录态
- `GET /quota` 获取当前额度
- `POST /quota/consume` 转换成功后扣次数，参数 `{ "fileCount": 1 }`
- `POST /payments` 创建订单，参数 `{ "fileCount": 1 }`
- `POST /payments/verify` 确认支付，参数 `{ "orderId": "...", "note": "..." }`

## 方案三：正式抗滥用版

- 后端执行转换或下发一次性转换令牌
- 每次转换由服务端扣额度
- 支付平台走异步回调验签
- 登录态使用 HttpOnly Cookie
- 关键日志写入数据库，便于售后核对

这个方案开发量更大，但更适合真正公开售卖。

## 付款二维码

上线前替换 `payment_qr.svg` 或在 `config.js` 中把 `paymentQrUrl` 改成真实二维码图片地址。

0.20 元/文件对应：

```js
pricePerFileFen: 20
```

## 后续维护

你可以继续在这个对话里提更新需求。建议每次说明：

- 想改的页面或流程
- 期望上线的平台
- 是否需要真实后端
- 是否要保留当前零成本演示模式
