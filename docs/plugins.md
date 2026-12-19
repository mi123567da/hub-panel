# Hub Plugin API v1

## 使用插件面板

左侧栏底部的四方块图标打开插件面板。「设置 → 管理插件」也能进入。搜索支持名称、标识、类别与说明。「概览」显示插件启停、服务连接、最近刷新和快捷操作。「设置」修改当前插件的连接。「接口与权限」列出声明的权限、命令、事件和共享服务。

| 插件 | 提供的功能 | 停用后 |
| --- | --- | --- |
| Magpie | 模型网关、账户额度、使用趋势、聊天额度提示、托盘额度 | 关闭额度刷新和网关请求。中枢保留记忆和任务。群聊可直接 `@成员`，也能使用 `/swarm`。 |
| aria2 | 下载队列、添加与控制任务、打开文件、托盘速度和暂停、定时下载 | 断开 WebSocket，停止轮询和下载调度，移除托盘操作。重新启用后，已到期的定时下载可能在下一次检查时执行。 |

停用立即生效，保留各自设置。已发送到外部服务并被接受的任务可能继续运行。要停止现有下载，请在启用时使用下载插件内的暂停操作。

桌面端沿用应用配置目录的 `config.json`。旧版服务地址、令牌、密钥、下载目录和分片数继续有效。后端保存 `disabled_plugins`。密钥仍在本机配置文件中以明文保存，请保护该文件。前端只会读到 `hasToken` 或 `hasSecret`，密码输入框留空会保留原值，勾选清除后保存可删除。更换地址时请重新输入密钥。HTTP 请求只自动跟随同源跳转。如服务使用跨域跳转，请填写最终服务地址。「测试连接」仅使用临时参数。通用设置、主题和插件设置分别保存。

## 导入本地工具

1. 下载 [工作便签示例](../examples/work-notes.hub.json)，或在面板选择「开发指南 → 试装示例」。
2. 点击「导入插件」选择 JSON 文件，查看操作和权限，点击「安装并启用」。
3. 侧栏会出现新入口，`Ctrl + K` 可以查找它的命令。停用会保留便签。卸载确认后会删除该插件在此设备上的清单、设置和独立存储。

JSON 清单用于本地快捷操作和便签。清单上限为 128 KiB，声明的操作最多 32 个。所有显示文本均按纯文本处理。宿主拒绝未声明字段、冲突 ID、不兼容的 API 版本及任意脚本、外部 URL 或 IPC 调用。不会在线安装依赖。

| 字段 | 规则 |
| --- | --- |
| `id` | 2 至 48 位，首字符为小写字母，其余可用小写字母、数字和短横线，需全局唯一 |
| `apiVersion`、`version` | 接口版本为数字 `1`，插件版本采用 `1.0.0` 格式 |
| `name`、`description`、`author` | 名称和说明必填，作者可省略 |
| `icon` | `blocks`、`note`、`compass`、`chart` 或 `download` |
| `notes` | 是否提供仅存储在此设备的便签 |
| `actions` | 数组。每项含 `label`。`type: "open"` 可指定 `target` 为 `workspace`、`swarm`、`newChat`、`settings` 或 `plugins`。`type: "copy"` 使用 `text` 指定要复制的文本。 |

## 编写代码插件

需要自定义界面、服务、事件或定时刷新时，可使用随应用构建的代码插件。示例 [进度计数](../examples/counter/index.js) 仅使用宿主 API。完整类型见 [hub-plugin.d.ts](../sdk/hub-plugin.d.ts)。

1. 将 `examples/counter` 复制到 `src/plugins/counter`。若要让编辑器继续读取类型，把示例里的 `../../sdk` 改成 `../../../sdk`。
2. 在 [registry.js](../src/plugins/registry.js) 顶部导入清单，再把下列条目加到 `bundled`。刷新预览或重新构建桌面端。

```js
import counter from "./counter/manifest.js";

bundled.push({
  manifest: counter,
  load: () => import("./counter/index.js"),
});
```

可在条目里指定 `style: new URL("./counter/style.css", import.meta.url).href`。宿主仅在启用时加载入口与样式。用 `#view-counter` 或插件专属类名约束 CSS。

清单需要声明 `id`、`apiVersion`、`version`、`name`、`author`、`description`、`category`、`icon` 和 `permissions`。`fields` 定义编辑器字段，支持 `text`、`url`、`number` 和本机服务专用的 `password`。`commands` 是后端命令白名单，`events` 是允许监听的原生事件，`services` 是可发布的服务名。前端快捷命令由 `ctx.commands.register` 创建。

### 生命周期

工作区可在插件加载期间正常使用。侧栏入口和共享服务会在插件准备好后开放。宿主每次启用都会新建实例，并调用 `activate(ctx)`。可以返回 `{ refresh, poll, dispose }`，也可返回 Promise。不要在模块顶层启动网络或计时器。在 `activate` 中尽早登记清理函数。模块加载或激活失败后，宿主会清理已登记的资源，并在面板显示错误和重试入口。

`poll` 为毫秒数或返回毫秒数的函数。自动轮询会等到上一次刷新结束后再计时。窗口隐藏时暂挂前端轮询，重新显示时刷新。托盘和本机服务由后端独立管理。停用时会中止 `ctx.signal`，解注册命令、监听、计时器和服务，并移除页面、样式和指标。插件自行创建的外部 DOM、网络请求和异步回调仍需使用 `ctx.signal` 或 `ctx.onDispose` 清理。设置变更时可通过 `ctx.settings.onChange` 更新界面。对绑定账户或服务地址的字段，清单可指定 `reloadOnChange: true`。字段改变或提交新密码时，宿主会先清理旧实例再重新激活该插件，新实例从 `ctx.settings.get()` 读取最新值。

### 接口速查

| 权限 | API | 行为 |
| --- | --- | --- |
| 基础 | `ctx.manifest`、`apiVersion`、`signal`、`visible` | 清单、API 版本、终止信号和当前页面可见性 |
| 基础 | `ctx.onDispose(fn)`、`ctx.listen(target,type,fn,opts)` | 按注册逆序清理资源，自动注销 DOM 监听 |
| 基础 | `ctx.status(level,text)`、`refresh()`、`changed()` | 上报状态、请求合并刷新、通知调用方共享数据已变化 |
| `view` | `ctx.root`、`ctx.open()` | 独立页面与导航入口 |
| `settings` | `ctx.settings.get()`、`update(patch)`、`onChange(fn)`、`open()` | 读设置快照、局部保存、监听和打开设置 |
| `storage` | `ctx.storage.get(key,fallback)`、`set(key,value)`、`remove(key)` | 按插件 ID 分隔的本机 JSON 存储，勿存放密钥 |
| `metrics` | `ctx.metric(label,value,tone)` | 顶栏指标，`tone` 可用 `warn`、`danger` 或空字符串 |
| `search` | `ctx.search(fn)` | 接收小写查询，返回 `{kind,title,sub,run?}[]` |
| `commands` | `ctx.commands.register(key,title,run)`、`execute(key)` | 登记和执行本插件命令，显示于概览与 `Ctrl + K` |
| `workspace` | `ctx.workspace.open(target,agent?)`、`focus()` | 打开工作区、新对话、Swarm、设置或插件页，或唤起窗口 |
| `copy` | `ctx.copy(text)` | 用户触发后复制文本 |
| `poll` | `ctx.interval(fn,ms)`、控制器的 `poll` | 可清理的定时操作和可见时轮询 |
| `events` | `ctx.events.on(name,fn)`、`emit(name,data)` | 订阅应用内事件。发送的事件带插件 ID 前缀，例如 `counter:change`。可订阅 `host:view`、`host:visibility`、`host:theme`。 |
| `services` | `ctx.services.provide(name,value)`、`get(name)` | 注册或查找共享服务。提供方停用后会移除服务，每次使用前请重新获取并处理缺失。 |
| `native` | `ctx.call(command,params)` | 调用清单和 Rust 注册表同时允许的本机命令 |
| `events` 与 `native` | `ctx.onNative(name,fn)` | 监听清单允许的 Tauri 事件，接收 payload，停用时自动注销 |

`modelGateway` 提供 `loadModels()`、`models`、`summary()`、`online`、`open()` 和 `refresh()`。`agentTelemetry` 在聊天输入区渲染对应代理的额度。`downloads` 支持 `add(uri,{dir,split})`、`summary()`、`online`、`open()` 和 `refresh()`。

## 添加本机服务

随应用编译的 JavaScript 和 Rust 属于受信任应用代码。前端权限声明用于检查 API 使用和展示能力，不提供对任意 JavaScript 的沙箱隔离。只有经过审阅的代码才适合加入构建。面板导入的 JSON 始终由宿主解析和渲染。

1. 在 `src-tauri/src/plugins` 新建模块，仿照 [aria2.rs](../src-tauri/src/plugins/aria2.rs) 或 [magpie.rs](../src-tauri/src/plugins/magpie.rs) 声明 `PLUGIN`。模块负责参数类型、错误处理、配置校验、命令与后台任务。
2. 在 [plugins/mod.rs](../src-tauri/src/plugins/mod.rs) 的 `PLUGINS` 注册描述符，添加需要持久化的配置。`settings` 只返回可公开字段。所有后台工作应由 `background` 返回的 future 持有，避免脱离生命周期的任务。
3. 在前端清单声明 `native` 与命令。浏览器预览可以提供 `preview: () => import("./counter/preview.js")`，返回的模块导出 `preview(command,params)`，仅处理模拟数据。
4. 为命令分发、配置迁移、停用取消、事件清理和界面降级添加回归测试。可参考 [原生插件测试](../tests/plugins.cjs) 和 [SDK 示例测试](../tests/plugin-api.cjs)。

Tauri 通过 `plugin_list`、`plugin_configure` 和 `plugin_invoke` 三个入口管理本机插件。服务命令、托盘操作、中枢请求和定时下载都检查启用状态。变更设置会通知该插件的后台任务并取消未完成的旧请求。已被远端接受的操作无法靠取消本地请求撤回。
