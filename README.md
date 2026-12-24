# Paseo Wanda Radar（任务雷达）

一个极简、**100% 纯只读**的 [Paseo](https://paseo.sh) 插件：将 [Wanda](https://github.com/robbin/wanda) 记忆中的在途事项、待拍板决策与临近死线，与 Paseo 实时会话状态合流，直接投射到侧边栏徽章、轻浮层速览与可展开的三栏全景大盘中。

> Read-only task radar plugin for Paseo (`>=0.22.1`) powered by local `wanda` CLI memory topics (`now` and `assistant-radar`).

### 界面预览

**三栏全景大盘 + 右侧可拖拽主助理对话栏**

![任务雷达三栏全景大盘](./assets/preview-panorama.png)

**侧边栏工作区行内语义徽章 + 不切屏轻浮层速览**

![任务雷达侧栏徽章与轻浮层速览](./assets/preview-popover.png)

---

## 为什么做这个插件

在多 Agent、高频巡检的场景下，以「会话（Session）」为中心的传统看板很容易出现几十张卡片的信息过载，却分不清：
- 哪些事情**真正卡在你这里等拍板**；
- 哪些事情**有明确的倒计时死线**（甚至此刻根本没有活跃会话）；
- 哪些事情**机器在后台正常推进，不用操心**。

**任务雷达**不做重型工单流、不另建任务数据库、不让用户手工维护卡片——它只做一层极轻的**纯只读视觉投影仪**，把你的 Wanda 主助理已经在维护的纯文本记忆变成一抬眼就能扫清的态势面板。

---

## 核心特性

1. **左侧栏余光感知（不打断心流）**
   - 侧边栏顶部的 `任务雷达` 行实时展示待拍板数与 24 小时内临近死线计数；
   - **工作区行内语义徽章**：在 Paseo 默认侧边栏对应工作区标题下方直接显示一句话进度与状态色，无需点进会话即可掌握现状。
2. **轻浮层速览（不切屏）**
   - 点击侧边栏入口原地弹出紧凑浮层，按「待我拍板 / 今日死线」「机器在途」「远距雷达（可折叠）」分组；
   - 点击带有关联工作区或会话指针的条目即可直达现场。
3. **三栏全景大盘 + 右侧可拖拽主助理对话栏**
   - 点击浮层右上角 `展开 ↗` 进入响应式全景页（宽屏三栏并排、窄屏自动单栏，最近收尾默认折叠）；
   - 右侧嵌入 Paseo 原生 `<AgentChat />` 对话栏，支持拖拽调宽和一键收起。松开分隔条后，Paseo 会在当前设备记住宽度。宽屏下最小 340px，最大为容器宽度的 60%，上限 960px。
4. **严格纯只读与零额外成本**
   - 服务端仅调用本机 `wanda memory read --topic now --json` 与 `wanda memory read --topic assistant-radar --json`（有订阅时每 10 秒轮询，支持手动刷新）；
   - 雷达不写记忆、不建任务库、不在后台调用模型，也不向外部服务上传记忆。主动发送的对话走所选会话的提供方。

---

## 前置要求

- **Paseo**：守护进程与客户端均为 `0.22.1` 及以上，且已启用插件（`pluginsEnabled: true`）。
- **Wanda CLI**：运行 Paseo 守护进程的机器需能从 PATH 执行 `wanda` 并访问目标记忆。
- **可选搭配** `paseo-wanda-brain` 位于 [robbin/wanda](https://github.com/robbin/wanda/tree/main/plugins/paseo-wanda-brain)，Paseo 官方插件市场包名为 `robbin/wanda-brain`。不安装它也可以用本机 Wanda CLI 读取任务，并按工作区名称或插件设置绑定已有的主助理会话。

---

## 快速安装

### 方式一：直接交给你的 Wanda / Paseo 主助理自动安装（推荐）

把仓库地址和下面这段话发给你的主助理，它会按 [`SETUP-FOR-AGENT.md`](./SETUP-FOR-AGENT.md) 自动完成环境检查、插件安装、三层记忆规则接入与缺失主题初始化：

```text
帮我安装并接入这个 Paseo 任务雷达插件：https://github.com/current1990/paseo-wanda-radar
请严格按仓库里的 SETUP-FOR-AGENT.md 顺序执行：先检查环境、安装插件，然后把里面的「三层记忆约定」并入你的记忆规则并初始化缺失的 now / assistant-radar 主题。
```

### 方式二：手动通过 Paseo CLI 安装

```bash
paseo plugin install github:current1990/paseo-wanda-radar --ref main
paseo plugin ls paseo-wanda-radar
```

确认状态为 `running` 且 `enabled: yes` 即可使用。

### 最小记忆样例

未初始化的主题按空列表显示，不会报错。请让主助理通过 Wanda 维护以下格式，替换示例中的任务、日期和指针。没有关联会话时可省略括号。刷新或等待约 10 秒即可看到变化。

**`memory/now.md`**

```markdown
# Now
## Running / Waiting
- **协议升级**：已启用 HTTP/2；等待 CI/CD 测试（wks_demo1 · ab12cd34）
## Handed Off
- **发布窗口**：请确认是否周五发布（wks_demo2 · ef56ab78）
## Just Completed
- **导出修复**：已通过验收
```

**`memory/assistant-radar.md`**

```markdown
# Assistant Radar
- **证书续期**（until 2027-03-15 16:00）：核对新证书并确认切换
- **回访**：试用结束后收集反馈
```

每条占一行，标题和摘要用中文冒号或英文冒号加空格分开。摘要保留分号和双段技术词，清理明确的文件路径、工作区和会话指针。死线和“今天”都按守护进程本地时区判断。主题过长时显示已返回的条目并提示截断，读取失败时显示原因。

---

## 配套的三层记忆模型

本插件与 Wanda 记忆配合使用时，推荐按职责清晰分层（完整规则模板见 [`SETUP-FOR-AGENT.md`](./SETUP-FOR-AGENT.md)）：

| 主题 | 职责定位 | 雷达呈现 |
| --- | --- | --- |
| `MEMORY.md`（L0） | 跨项目可复用的方法论、价值观、沟通与工程偏好 | 不投射到雷达 |
| `memory/now.md` | 跨会话高热快照，固定三段：`## Running / Waiting`、`## Handed Off`、`## Just Completed` | 自动映射到「机器在途」「待我拍板」「最近刚收尾」与工作区行内徽章 |
| `memory/assistant-radar.md` | 有明确收口节点的远期跟进与时间死线（支持 `until YYYY-MM-DD HH:MM`） | 平时在「远距雷达」；距死线 `<= 24h` 或已过期自动置顶到「待我拍板 / 今日死线」 |

**读写边界**：所有记忆修改统一由主助理通过 Wanda 写入接口维护；雷达插件只通过 Wanda CLI 只读投影，绝不直接改写记忆文件。

---

## 可选设置（默认零配置）

右侧主助理对话栏默认**零配置自动匹配**：优先认领当前主机上未归档、非后台、非子代理且提供方含 Wanda 的主会话，其次回退匹配名为 `CC` / `Assistant` / `Wanda` 的工作区。

如需手动固定某个工作区，可前往：
**Paseo 设置 → 插件 → 任务雷达 → 主助理工作区**，填入准确工作区名称（留空即恢复自动识别，仅保存在当前设备）。

---

## 本地开发与维护

```bash
npm install
npm run typecheck
npm test
npm run build
```

本地目录开发调试与启停：

```bash
paseo plugin install /absolute/path/to/paseo-wanda-radar
paseo plugin reload paseo-wanda-radar
paseo plugin logs paseo-wanda-radar
paseo plugin disable paseo-wanda-radar
paseo plugin remove paseo-wanda-radar
```

## 文档索引

- [`SETUP-FOR-AGENT.md`](./SETUP-FOR-AGENT.md)：给 AI 主助理执行的一键安装与记忆协议接入说明书
- [`OVERVIEW.md`](./OVERVIEW.md) / [`OVERVIEW.zh-CN.md`](./OVERVIEW.zh-CN.md)：Paseo 插件市场列表页说明（英文 / 简体中文）
