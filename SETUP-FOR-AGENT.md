# 给主助理的任务雷达接入指南

收到用户安装授权后，在运行目标 Paseo 守护进程的机器上按顺序执行。以下命令适用于 Bash。不要把记忆正文、凭据或完整的守护进程配置贴到回复中。安装、合并规则和初始化记忆是三件独立的事，只在用户授权范围内执行。若你不是记忆所有者，把第 3、4 步交给用户的主助理。

## Step 1　检查环境

```bash
paseo --version
paseo daemon status --json
wanda --version
paseo plugin ls
wanda memory topics --json
```

- 确认 CLI、守护进程和客户端均为 Paseo 0.22.1 或更高版本，守护进程正在运行。确认该机器上的 `wanda` 指向用户预期的 Wanda 工作区，守护进程也能从 PATH 找到它。主题列表必须返回有效 JSON。若失败，先修复环境，不要改为直接读取文件。
- 查看 `paseo-wanda-brain` 是否为 `running`。若用户依靠它提供 Wanda 会话而它未运行，报告该情况。雷达读记忆只依赖 CLI，不要擅自安装或改动其他插件。
- 查看守护进程状态中的 `home`，仅检查该目录下 `config.json` 的根字段 `pluginsEnabled`。缺失或为 false 时先停下，告知用户插件没有沙箱，后端可访问文件、进程、凭据和网络，客户端代码在 Paseo 中运行。请用户同意后通过 Paseo 的插件设置启用插件。
- 若已有 `paseo-wanda-radar`，先检查来源和状态。来源相符且已运行可跳到第 3 步。来源不同或已有本地开发副本时，不覆盖、不卸载，先请用户确认。

## Step 2　安装并检查插件

核对仓库来源和待安装代码。下列命令安装执行时的 main 分支版本。

```bash
paseo plugin install github:current1990/paseo-wanda-radar --ref main
paseo plugin ls paseo-wanda-radar
paseo plugin logs paseo-wanda-radar
```

应看到 `running`、`enabled yes` 和 `Plugin ready`。若同一来源已安装但未启用，在授权范围内运行 `paseo plugin enable paseo-wanda-radar`。失败时检查日志和版本，不要重启守护进程。

默认不需要设置。自动识别只考虑当前主机上未归档、非后台、非子代理的会话。优先选择提供方名称含 Wanda 的会话，其次匹配名为 CC、Assistant 或 Wanda 的工作区，同一优先级取最近活跃者。若有多个候选，先核对全景页显示的工作区和会话标题。需要指定时，进入「设置 → 插件 → 任务雷达 → 主助理工作区」，填入准确名称并保存。此项仅存于当前设备，留空恢复自动识别。指定名称不存在时不会切换到其他助理。

## Step 3　接入三层记忆

将以下规则块合并到现有 `BOT.md` 的工作流程部分，或将其作为长期记忆管理约定并入 `MEMORY.md`。只选一处，保留已有规则，避免重复。如目标由 Wanda 管理，必须先读版本并经 Wanda 接口合并。模板中的任务格式是示意，禁止把示例当作真实任务写入。

```markdown
### 三层记忆约定

1. MEMORY.md（L0）只保存跨项目可复用的方法论、价值观、沟通和工程偏好。项目细节、临时版本、待办、进度和日志留在各自项目或主题。
2. memory/now.md 是跨会话的高热快照。接手时先读，状态变化时更新同一项，不追加流水账。固定保留以下三个二级标题。
   - ## Running / Waiting 只列正在执行或等待明确触发条件的任务。
   - ## Handed Off 只列确实需要用户决定、验收或解阻的事项，写清需要用户做什么。
   - ## Just Completed 只留最近收尾的简短结果，定期移除旧项。一个事项只占一个分区。
   实际标题必须顶格独占一行。每个任务占一行，格式为「- **简短标题**：一句话进度摘要（wks_xxx · 8位agentId）」。人话在前，指针置末尾。用真实工作区 ID 和会话 ID 的前 8 位十六进制字符替换占位符，无指针时省略，不猜测。
3. memory/assistant-radar.md 只保存有明确收口条件的远期跟进，不收录长期生活习惯或没有终点的爱好。每项一行，格式为「- **简短标题**（until YYYY-MM-DD HH:MM）：到期前需要完成的具体动作」。替换成守护进程本地时区的真实日期和时间。没有确定时间但有明确收口事件时可省略 until。距死线不超过 24 小时自动置顶，已过期仍显示。收口后及时移除，开始执行时转到 now，避免重复。
4. 主助理独占记忆写入。雷达只通过 Wanda CLI 读取，不更改记忆。子代理汇报结果，由主助理核实后统一更新。每次写入前读目标主题，使用返回的完整 version 作为 expectedVersion，已有内容按唯一原文做 patch 或 remove。遇到冲突先重读、合并，禁止盲重试、覆盖文件、绕开 Wanda 锁或另建任务库。
```

## Step 4　仅初始化缺失主题并验收

先分别在本机检查读取结果。已有主题即使为空也保留。权限错误、读取失败、截断或无效 JSON 都不能视为缺失。

```bash
wanda memory read --topic now --json
wanda memory read --topic assistant-radar --json
```

下面是 Wanda 3.3 的写入格式。先核对 `wanda memory write --help`。仅在用户授权主助理初始化、且对应读取明确返回 `exists: false` 和 `version: "missing"` 时执行该主题的一条命令。若两者都缺失，按顺序各执行一次。两条均使用版本保护，出现冲突立即停止并重新读取。

缺少 `now` 时执行

```bash
wanda memory write '{"expectedVersion":"missing","op":"add","text":"# Now\n\n## Running / Waiting\n\n## Handed Off\n\n## Just Completed\n"}' --topic now --json
```

缺少 `assistant-radar` 时执行

```bash
wanda memory write '{"expectedVersion":"missing","op":"add","text":"# Assistant Radar\n"}' --topic assistant-radar --json
```

重新读取两个主题，确认均存在且未截断。按以下顺序验收。

1. 在对应主机的侧栏点击「任务雷达」，点刷新。空骨架应显示零项，已有记忆应按分区呈现。若有匹配的工作区，核对标题下方的状态摘要。
2. 点「展开 ↗」检查全景页、远距雷达与最近收尾。窄屏点「对话」查看助理绑定。没有匹配时应显示「未找到主助理会话」，其余雷达功能仍可用。不发测试消息，不创建示例任务。
3. 再检查插件状态和日志。向用户报告版本、插件状态、哪些主题已保留或新建、工作区匹配结果及实际验证范围。没有客户端访问权限时明确说明界面未实测。
