#!/usr/bin/env python3
import json
import os
import sys


def collect_messages(data):
    if isinstance(data, list):
        messages = []
        for item in data:
            if is_message_like(item):
                messages.append(item)
            elif isinstance(item, dict):
                if isinstance(item.get("messages"), list):
                    messages.extend(item["messages"])
                elif isinstance(item.get("payload", {}).get("messages"), list):
                    messages.extend(item["payload"]["messages"])
                elif is_message_like(item.get("payload")):
                    messages.append(item["payload"])
                elif is_message_like(item.get("message")):
                    messages.append(item["message"])
        return messages or data

    if not isinstance(data, dict):
        return []

    containers = [
        data.get("messages"),
        data.get("conversation", {}).get("messages"),
        data.get("chat_messages"),
        data.get("data", {}).get("messages"),
        data.get("payload", {}).get("messages"),
    ]
    return next((value for value in containers if isinstance(value, list)), [])


def is_message_like(value):
    if not isinstance(value, dict):
        return False
    if "payload" in value and is_message_like(value.get("payload")):
        return True
    if "role" in value and any(key in value for key in ("content", "say", "text")):
        return True
    if "author" in value and "content" in value:
        return True
    return "sender" in value and any(key in value for key in ("content", "text"))


def normalize_role(role):
    if not role:
        return ""
    value = str(role).strip().lower()
    if value in ("user", "human", "prompt"):
        return "user"
    if value in ("assistant", "ai", "model", "response"):
        return "assistant"
    if value == "system":
        return "system"
    return ""


def normalize_content(content):
    if content is None:
        return ""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, (int, float, bool)):
        return str(content)
    if isinstance(content, list):
        return "\n\n".join(filter(None, (normalize_content(item) for item in content))).strip()
    if isinstance(content, dict):
        for key in ("text", "content", "value"):
            if key in content:
                return normalize_content(content[key])
        if content.get("type") in ("image", "image_url"):
            return "[image]"
    return ""


def read_message(message):
    if not isinstance(message, dict):
        return None

    sources = [
        message,
        message.get("payload"),
        message.get("message"),
        message.get("data"),
        message.get("item"),
    ]
    for source in (item for item in sources if isinstance(item, dict)):
        author = source.get("author") if isinstance(source.get("author"), dict) else {}
        role = normalize_role(source.get("role") or author.get("role") or source.get("sender") or source.get("type"))
        content = normalize_content(source.get("content") or source.get("say") or source.get("text") or source.get("message"))
        if role and content:
            return role, content
    return None


def convert_to_markdown(data):
    messages = collect_messages(data)
    if not messages:
        raise ValueError("不支持的JSON格式")

    chunks = []
    for msg in messages:
        parsed = read_message(msg)
        if parsed:
            role, content = parsed
            chunks.append(f"## {role}\n\n{content}\n\n---\n")
    return "\n".join(chunks)


def load_input(input_file):
    with open(input_file, "r", encoding="utf-8") as f:
        if input_file.lower().endswith(".jsonl"):
            return [json.loads(line) for line in f if line.strip()]
        return json.load(f)


def main():
    if len(sys.argv) != 2:
        print("用法: python convert_rollout_jsonl_to_md.py <input_file>")
        sys.exit(1)

    input_file = sys.argv[1]
    if not os.path.exists(input_file):
        print(f"文件不存在: {input_file}")
        sys.exit(1)

    output_file = os.path.splitext(input_file)[0] + ".md"

    try:
        markdown = convert_to_markdown(load_input(input_file))
        if not markdown.strip():
            raise ValueError("没有提取到可转换的消息内容")

        with open(output_file, "w", encoding="utf-8") as f:
            f.write(markdown)

        print(f"转换完成: {output_file}")
    except Exception as e:
        print(f"转换失败: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
