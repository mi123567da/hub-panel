# Hub Panel

Hub Panel 是 Windows 上的本地多代理工作区，使用 Tauri 2、Rust 和原生 JavaScript。一个窗口里可以管理本机对话、历史记录、终端、群聊和 Swarm 协作。

## 入口

| 功能 | 用法 |
| --- | --- |
| 对话 | 在工作区选择文件夹和本机代理。历史记录按原生会话编号归组。 |
| Swarm | 点击左侧分支图标、会话旁的成员数字或对话里的「打开 Swarm」。看板、成员和任务流共享同一份记录。 |
| 插件 | 点击左下角的方块图标。可搜索、启停、设置、测试连接和导入本地工具。 |
| 快捷操作 | 按 `Ctrl + K` 搜索，输入 `>` 查找命令。 |

[会话与侧栏](docs/会话与侧栏.md) · [插件 API 与开发指南](docs/plugins.md) · [类型声明](sdk/hub-plugin.d.ts) · [试装工作便签](examples/work-notes.hub.json)

Magpie 和 aria2 默认启用，分别提供模型网关与下载服务。二者都可以在插件面板停用。工作区和本机代理各自读取本机配置。

## 构建和运行

Windows 需要 Rust 的 MSVC 工具链、Visual Studio C++ 生成工具、Windows SDK 和 WebView2。前端由 Tauri 直接从 `src` 嵌入，无需前端打包。使用 PowerShell 在仓库根目录执行以下命令。

```powershell
cargo run --locked --manifest-path src-tauri/Cargo.toml --bin hub-panel
```

工作区依赖本机的 Herdr Core 和所选代理 CLI。可在「设置」指定 `hc` 路径。配置文件、代理会话索引和中枢状态位于应用配置目录 `local.hub.panel`。若要彻底退出，请使用系统托盘菜单，关闭窗口只会隐藏到托盘。

仅查看界面可运行 `python -m http.server 8080 --bind 127.0.0.1 --directory src`，用浏览器打开 `http://127.0.0.1:8080/`。显示「模拟数据」时使用本地预览数据，连接测试同样为模拟。

## 测试

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
npm install --no-save --no-package-lock playwright
Get-ChildItem tests -Filter "*.cjs" | ForEach-Object {
  node $_.FullName
  if ($LASTEXITCODE) { throw $_.Name }
}
```

界面测试使用已安装的 Microsoft Edge 和 Playwright，在本机拦截测试请求。Windows 上还提供隐藏窗口的 WebView2 集成测试，使用独立临时配置和本机回环服务验证打包界面及插件命令。此测试与读取本机 CLI 配置、会话目录或调用已安装 CLI 的附加测试默认跳过。在已配置的开发机上可给测试命令追加 `-- --include-ignored`。

仓库仅包含源码、静态资源、示例和测试。请勿提交个人会话、服务密钥或本地应用配置。
