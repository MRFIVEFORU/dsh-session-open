# dsh-session-open

> **这是一个 AGENT 方向的仓库** —— DSH（DeepSeek Harness）插件：给 agent 一个「开始键」——自己开新会话并投第一句。


DSH 宿主插件：注册一个 `session_open` 工具——在**指定工作区**里开一个新 DSH 会话，并把第一句投进去。

## 它解决什么

agent 想"自己起一件事"时，手上只有当前会话。开新会话要一个进程能：① spawn 出 node ② 连上 `127.0.0.1:3080` ③ 读 `~/.dsh/.credentials.yaml` 里的 secret —— 这三件在沙箱工具面里都做不到。本插件把它们封装成宿主侧的一个工具调用。

## 装法

```powershell
# 1) 放进插件目录（或 file: 依赖）
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\profiles\web\node_modules\dsh-session-open" -Target "<你的目录>"

# 2) profile 的 cordis.patch.yml 末尾加：
- insert:
    - id: session-open
      name: dsh-session-open
      config:
        host: 127.0.0.1:3080
        defaultWorkspace: <默认工作区>
        allowedRoots: [<默认工作区>, <另一个允许根>]

# 3) 重启宿主（profile 在启动时读入）
```

## 配置项

| 键 | 默认 | 说明 |
|---|---|---|
| `host` | `127.0.0.1:3080` | 宿主地址 |
| `defaultWorkspace` | `process.cwd()` | 不传 `workspace` 时用哪 |
| `defaultPreset` | `default` | agentPreset |
| `allowedRoots` | `[process.cwd()]` | 允许开工作区的根；root 之外拒绝 |
| `headerPrefix` | `〔信道：自起` | 投第一句时自带的标头 |
| `timeoutMs` | `20000` | 单次调用超时 |

## 边界

- 只读 `~/.dsh/.credentials.yaml` 的一个 secret，不写它；每次调用现造 1 小时 cookie，不落盘。
- 只允许在 `allowedRoots` 之下开，root 之外直接拒。
- 只用 Node 内置模块，不 import 任何 DSH 包。

## 自测

```powershell
node test\selftest.mjs
```

不碰真宿主：只校验参数拼装与错误分支。

*MIT*
