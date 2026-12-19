//! Claude Code's SDK stream-json host permission channel. Preserve existing
//! project/CLI policy. Re-send the exact tool input only on explicit allow.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};

pub(super) fn configure(
    cmd: &mut Command,
    session: &AgentChatSession,
    model: Option<&str>,
    permission_mode: Option<&str>,
) -> Result<(), String> {
    cmd.args([
        "--print",
        "--verbose",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--include-partial-messages",
        "--permission-prompt-tool",
        "stdio",
    ]);
    match permission_mode {
        None | Some("inherit") => {}
        Some(mode @ ("default" | "acceptEdits" | "plan" | "auto" | "dontAsk" | "bypassPermissions")) => {
            cmd.args(["--permission-mode", mode]);
        }
        Some(_) => return Err("Claude Code 权限模式无效".into()),
    }
    if let Some(sid) = resume_id(session) {
        if !sid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            || sid.starts_with('-')
        {
            return Err("Claude 会话编号无效".into());
        }
        cmd.args(["--resume", sid]);
    }
    if let Some(m) = model.filter(|s| !s.is_empty()) {
        if m.starts_with('-') {
            return Err("Claude 模型名称无效".into());
        }
        cmd.args(["--model", m]);
    }
    Ok(())
}

pub(super) async fn input(prompt: &str, images: &[PathBuf]) -> Result<Value, String> {
    let mut content = vec![json!({"type":"text","text":prompt})];
    let mut total = 0;
    for path in images {
        let bytes = tokio::fs::read(path)
            .await
            .map_err(|e| format!("读取图片失败：{e}"))?;
        total += bytes.len();
        if bytes.len() > 5 * 1024 * 1024 || total > 20 * 1024 * 1024 {
            return Err("Claude 图片过大，请将每张图缩小到 5 MiB 以内、合计 20 MiB 以内。".into());
        }
        let media = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            "image/png"
        } else if bytes.starts_with(b"\xff\xd8\xff") {
            "image/jpeg"
        } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
            "image/gif"
        } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            "image/webp"
        } else {
            return Err("Claude 不支持这张图片的格式".into());
        };
        content.push(json!({"type":"image","source":{"type":"base64", "media_type":media, "data":STANDARD.encode(bytes)}}));
    }
    Ok(
        json!({"type":"user", "message":{"role":"user","content":content}, "parent_tool_use_id":null, "session_id":""}),
    )
}

#[derive(Default)]
pub(super) struct Claude {
    session_id: String,
    model: Value,
    last_text: String,
    tools: HashMap<String, String>,
}

fn response(id: &Value, result: Value) -> Value {
    json!({"type":"control_response","response":{"subtype":"success","request_id":id,"response":result}})
}

fn request(t: &mut Turn<'_>, event: &Value) -> Result<(), String> {
    let id = &event["request_id"];
    let req = &event["request"];
    if !id.as_str().is_some_and(|s| !s.is_empty()) {
        return Err("Claude 未提供有效的请求编号".into());
    }
    if req["subtype"] != "can_use_tool" {
        t.outbox.push(json!({"type":"control_response", "response":{
            "subtype":"error", "request_id":id, "error":"Unsupported host request"
        }}));
        return Ok(());
    }
    let tool = req["tool_name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("Claude 缺少工具名称")?;
    let input = &req["input"];
    let mut accept = json!({"behavior":"allow", "updatedInput":input});
    let mut decline = json!({"behavior":"deny", "message":"用户拒绝了本次请求。"});
    if let Some(uid) = req["tool_use_id"].as_str() {
        accept["toolUseID"] = json!(uid);
        decline["toolUseID"] = json!(uid);
    }
    let mut detail = serde_json::to_string_pretty(input).unwrap_or_default();
    if let Some(path) = req["blocked_path"].as_str() {
        detail.push_str(&format!("\n\n受限路径：{path}"));
    }
    if let Some(agent) = req["agent_id"].as_str() {
        detail.push_str(&format!("\n\n子代理：{agent}"));
    }
    let session = req["permission_suggestions"].as_array().filter(|rows| !rows.is_empty()).map(|rows| {
        let mut update = accept.clone();
        update["updatedPermissions"] = json!(rows);
        detail.push_str(&format!("\n\n始终允许将应用以下 Claude Code 规则（含保存位置）\n{}",
            serde_json::to_string_pretty(rows).unwrap_or_default()));
        response(id, update)
    });
    t.request(Request {
        id: id.clone(),
        action: format!("使用 {tool}"),
        detail,
        reason: req["decision_reason"]
            .as_str()
            .or_else(|| req["description"].as_str())
            .unwrap_or("")
            .into(),
        cwd: None,
        scope: if session.is_some() { "rules" } else { "once" },
        session,
        accept: Some(response(id, accept)),
        decline: response(id, decline),
    })
}

impl Protocol for Claude {
    fn native_id(&self) -> &str {
        &self.session_id
    }

    fn receive(&mut self, t: &mut Turn<'_>, event: &Value) -> Result<Option<Value>, String> {
        let typ = event["type"].as_str().unwrap_or("");
        if let Some(sid) = event["session_id"].as_str().filter(|s| !s.is_empty()) {
            if (!self.session_id.is_empty() && self.session_id != sid)
                || resume_id(t.session).is_some_and(|id| id != sid)
            {
                return Err("Claude 会话编号不匹配，已停止本轮。".into());
            }
            self.session_id = sid.into();
        }
        match typ {
            "system" if event["subtype"] == "init" => self.model = event["model"].clone(),
            "control_request" => request(t, event)?,
            "control_cancel_request" => t.cancel(&event["request_id"]),
            "stream_event" if event["event"]["delta"]["type"] == "text_delta" => {
                if let Some(text) = event["event"]["delta"]["text"].as_str() {
                    t.log("assistant", text, json!({"delta":true}));
                }
            }
            "assistant" | "user" => {
                if typ == "assistant" && event["message"]["model"].is_string() {
                    self.model = event["message"]["model"].clone();
                }
                for block in event["message"]["content"].as_array().into_iter().flatten() {
                    match block["type"].as_str() {
                        Some("text") if typ == "assistant" => {
                            if let Some(text) = block["text"].as_str() {
                                self.last_text = text.into();
                            }
                        }
                        Some("tool_use") if typ == "assistant" => {
                            let id = block["id"].as_str().unwrap_or("");
                            let name = block["name"].as_str().unwrap_or("tool");
                            self.tools.insert(id.into(), name.into());
                            t.log("tool", name, json!({
                                "phase":"start", "toolName":name, "toolCallId":id, "args":block["input"]
                            }));
                        }
                        Some("tool_result") if typ == "user" => {
                            let id = block["tool_use_id"].as_str().unwrap_or("");
                            if let Some(name) = self.tools.remove(id) {
                                let text: String = block["content"]
                                    .as_str()
                                    .unwrap_or("")
                                    .chars()
                                    .take(4096)
                                    .collect();
                                t.log("tool", &text, json!({
                                    "phase":"end","toolName":name,"toolCallId":id,"text":text,"isError":block["is_error"]
                                }));
                            }
                        }
                        _ => (),
                    }
                }
            }
            "result" => {
                let reply = event["result"].as_str().filter(|s| !s.trim().is_empty());
                if event["is_error"] == true || event["subtype"] != "success" {
                    return Err(reply
                        .or_else(|| event["errors"][0].as_str())
                        .unwrap_or("Claude 本轮未完成。")
                        .into());
                }
                if self.session_id.is_empty() {
                    return Err("Claude 未提供会话编号。".into());
                }
                return t
                    .finish(
                        reply.unwrap_or(&self.last_text),
                        &self.session_id,
                        &self.model,
                        &Value::Null,
                        &event["usage"]["output_tokens"],
                        &event["total_cost_usd"],
                    )
                    .map(Some);
            }
            _ => (),
        }
        Ok(None)
    }
}

#[test]
fn permission_args() {
    for mode in ["inherit", "default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions", "yolo"] {
        let mut cmd = Command::new("claude");
        let session = AgentChatSession { agent_session_id: Some("thread-a".into()), ..Default::default() };
        let result = configure(&mut cmd, &session, None, Some(mode));
        if mode == "yolo" {
            assert!(result.is_err());
            continue;
        }
        result.unwrap();
        let args: Vec<_> = cmd.as_std().get_args().map(|a| a.to_str().unwrap()).collect();
        assert_eq!(args.contains(&"--permission-mode"), mode != "inherit");
        if mode != "inherit" {
            assert!(args.windows(2).any(|a| a == ["--permission-mode", mode]));
        }
        assert!(args.windows(2).any(|a| a == ["--resume", "thread-a"]));
    }
}
