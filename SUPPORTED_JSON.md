# 已支持的 JSON 文件

- Codex rollout JSONL
- Claude Exporter JSON
- OpenAI / Claude 风格 `messages` JSON
- 简单消息数组 JSON

## 识别规则

转换器会从以下位置提取消息：

- 顶层数组
- `messages`
- `conversation.messages`
- `chat_messages`
- `data.messages`
- `payload.messages`

单条消息支持这些字段组合：

- `role` + `content`
- `role` + `say`
- `role` + `text`
- `payload.role` + `payload.content`
- `author.role` + `content`
- `sender` + `content/text`

角色会归一为 `user`、`assistant`、`system`。图片内容会保留为 `[image]` 占位。
