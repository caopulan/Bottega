# 官方更新待办

审查进度已到 [v0.1.17-nightly.20261214.6195](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17-nightly.20261214.6195)。从 Nightly 5786 至 6195 逐笔预检了 2,403 笔提交，另核对两笔定时任务前置修复。这里只记录选入评估的变化。审查进度不代表整版合并，已采用项按 Bottega 的实际行为记载。

按功能查阅下面的记录。每个条目保留官方来源、现行行为和重看条件。[编辑台账](upstream/backlog.json) · [下次怎样核对](#维护方式)

## 已合入一部分（12）

- **SSH 休眠后恢复已保存的连接**（跨设备）

  保存的 SSH 环境会重建失效隧道，并在端口空闲时优先复用。

  **重看条件**　本地增加空闲隧道回收及端口所有权管理后，补齐空闲回收后的端口复用与实际休眠验证。 [#51648](https://github.com/pingdotgg/t3code/pull/51648) [2f615f02](https://github.com/pingdotgg/t3code/commit/2f615f0231158d9fc592387e6875b16d0bafa45b) · [#48792](https://github.com/pingdotgg/t3code/pull/48792) [26ee73bd](https://github.com/pingdotgg/t3code/commit/26ee73bd3d9eb9b2b79e6b85b1e233fb96cf7e53) · [#53944](https://github.com/pingdotgg/t3code/pull/53944) [3e500003](https://github.com/pingdotgg/t3code/commit/3e500003c2f3885ecea7f90e3e7c0cf5c78efa02)

- **停止或断线后还能继续追问**（消息队列）

  显式停止后保持队列暂停，失败和强停后释放待确认的追问，关联 Agent 按发送方独立处理。

  **重看条件**　接入 Codex 未读追问的持久回执后，再验证跨进程重启不会重发或丢失。 [#54053](https://github.com/pingdotgg/t3code/pull/54053) [25363696](https://github.com/pingdotgg/t3code/commit/25363696f060801ab3c0fab66f4c3caff34f1d8d) · [#54923](https://github.com/pingdotgg/t3code/pull/54923) [e83a7a84](https://github.com/pingdotgg/t3code/commit/e83a7a842bc2c3b0b2b11b176a43b1a680580f36) · [#54670](https://github.com/pingdotgg/t3code/pull/54670) [95b847df](https://github.com/pingdotgg/t3code/commit/95b847df762b26c5ace533f8e76d2c779634db49) · [#54278](https://github.com/pingdotgg/t3code/pull/54278) [b094b659](https://github.com/pingdotgg/t3code/commit/b094b65951d011ad5a5ff3cba3afd1dd23782838)

- **修正额度和模型归因**（用量）

  Codex 超时的 429 会结合有效额度和服务端消息判断。恢复时记录真正执行的模型。

  **重看条件**　Antigravity 能可靠区分当前 CLI 账号和历史缓存后，再接跨设备凭据去重。 [#54416](https://github.com/pingdotgg/t3code/pull/54416) [374996a8](https://github.com/pingdotgg/t3code/commit/374996a84ba6f15bb03e6a89dd4401ad5b1900f7) · [#53783](https://github.com/pingdotgg/t3code/pull/53783) [34e99851](https://github.com/pingdotgg/t3code/commit/34e99851eb1e83594015045ce76ec439ee08bf17) · [#54982](https://github.com/pingdotgg/t3code/pull/54982) [103704d8](https://github.com/pingdotgg/t3code/commit/103704d80d168b82fa63e5348d293ba7429a5ecd)

- **选中文件行直接问 Agent**（文件）

  Web 和桌面以既有评论引用传递文件路径、行号和内容。支持可配置的回复引用快捷键，以及从无歧义的文件链接跳到本会话的差异。

  **重看条件**　移动文件选区及双向高亮需与现有原生文件查看器对接，再做跨端和长选区验收。 [#52099](https://github.com/pingdotgg/t3code/pull/52099) [50631219](https://github.com/pingdotgg/t3code/commit/50631219dd87617c128e31684d788ffc158f4583) · [#52017](https://github.com/pingdotgg/t3code/pull/52017) [cb2627f0](https://github.com/pingdotgg/t3code/commit/cb2627f04788ec40b9fff94be1d592ae791700c7) · [#53194](https://github.com/pingdotgg/t3code/pull/53194) [ca5eaf2f](https://github.com/pingdotgg/t3code/commit/ca5eaf2f345b89fd04a858a4a6f95b67bdeab404)

- **用量页分开看思考量和账户额度**（用量）

  将已记录的思考量从其他输出拆开，不重复计入总数。手机端可按服务商筛选。

  **重看条件**　账户归属和跨设备去重完成后，再接按账号列出的剩余额度、重置时间、锁定原因和折叠展示。 [#55115](https://github.com/pingdotgg/t3code/pull/55115) [7c2aab93](https://github.com/pingdotgg/t3code/commit/7c2aab93e2e0d245bed8074c2f828663cda3718c) · [#54973](https://github.com/pingdotgg/t3code/pull/54973) [9e1d5c22](https://github.com/pingdotgg/t3code/commit/9e1d5c222bedcee58f3b83dd2efa901e2f5da1e8) · [#54605](https://github.com/pingdotgg/t3code/pull/54605) [e081e5a9](https://github.com/pingdotgg/t3code/commit/e081e5a9acc7fe9c04e47cab5d6fb0fc46a71d72) · [#55118](https://github.com/pingdotgg/t3code/pull/55118) [6d3c53d6](https://github.com/pingdotgg/t3code/commit/6d3c53d6ada6bb034aa44a15cafa0ead99d9bbc5)

- **长截图和文件预览**（附件）

  Web 和桌面保留默认图片缩放，支持按设备关闭。预览图片及 PDF 时可用触控板缩放。

  **重看条件**　移动原图选项需要复核现有上传限制和设备内存开销。 [#52130](https://github.com/pingdotgg/t3code/pull/52130) [02669201](https://github.com/pingdotgg/t3code/commit/02669201107df8b79671b2f7a0c2adb2445402a3) · [#54041](https://github.com/pingdotgg/t3code/pull/54041) [8f44ca3e](https://github.com/pingdotgg/t3code/commit/8f44ca3e5680dc758bfdc4f40d703c77855196c5) · [#54649](https://github.com/pingdotgg/t3code/pull/54649) [d3a977ea](https://github.com/pingdotgg/t3code/commit/d3a977ea515be32ce1bde4c9f20dd5ea5f013401)

- **会话链接和 Git 操作**（会话）

  使用 Bottega 链接复制会话，PR 搜索可提交完整链接。

  **重看条件**　工作树新建后的 Git 状态延后刷新依赖完整的就绪跟踪，先验证检出、基线和失败重试。 [#54976](https://github.com/pingdotgg/t3code/pull/54976) [fa870f60](https://github.com/pingdotgg/t3code/commit/fa870f60983610bc00098226328dc082c0f54fd2) · [#53159](https://github.com/pingdotgg/t3code/pull/53159) [90e275a0](https://github.com/pingdotgg/t3code/commit/90e275a07a0a19b55e5340ef1e17333d08b59e3e) · [#54929](https://github.com/pingdotgg/t3code/pull/54929) [9a0bb3da](https://github.com/pingdotgg/t3code/commit/9a0bb3da59ff04e9b2788dec4fba4ea8680a12ba)

- **长会话打开速度和磁盘占用**（性能）

  受限的快照查询通过现有索引读取运行记录。确认已删会话的检查点引用清理成功后，分批清除对应行。

  **重看条件**　对本地长会话测量首屏和查询计划后，再决定旧工具输出懒加载、预览补全及额外索引。避免占用本分支已有迁移号。 [#54242](https://github.com/pingdotgg/t3code/pull/54242) [467de16f](https://github.com/pingdotgg/t3code/commit/467de16fb7b0437ef6c1ab7c1e46558e8bb5c626) · [#54311](https://github.com/pingdotgg/t3code/pull/54311) [e3fa84f5](https://github.com/pingdotgg/t3code/commit/e3fa84f516c6c201de2280f2c977de1c3dbe119d) · [#54640](https://github.com/pingdotgg/t3code/pull/54640) [3c0fd36f](https://github.com/pingdotgg/t3code/commit/3c0fd36f4c18fe8fdd3f0bb1c9803f763158f7a3) · [#55325](https://github.com/pingdotgg/t3code/pull/55325) [c4833bce](https://github.com/pingdotgg/t3code/commit/c4833bced5d5f9f1a2a4e6c4c8ba845ee5701210) · [#55491](https://github.com/pingdotgg/t3code/pull/55491) [61078d80](https://github.com/pingdotgg/t3code/commit/61078d8080aa76939e06e24557a134533a10022b) · [#55134](https://github.com/pingdotgg/t3code/pull/55134) [3857713a](https://github.com/pingdotgg/t3code/commit/3857713af5432ea2da2b53df413a3c40a66fc851)

- **跨机委派和长时间运行**（模型服务）

  Claude 先发送追问，长命令仍阻塞且追问未读时才尝试移入后台。

  **重看条件**　跨机独立工作树委派需适配本地授权、能力协商和模型指引。MCP 提前续期要接本地凭据生命周期及注销取消。 [#53649](https://github.com/pingdotgg/t3code/pull/53649) [cb2809db](https://github.com/pingdotgg/t3code/commit/cb2809db16e6064d6c50d39d5f28a0df0975fd30) · [#54965](https://github.com/pingdotgg/t3code/pull/54965) [efc6af69](https://github.com/pingdotgg/t3code/commit/efc6af690af1dc5eadbc753d3fe90d0ba92e3fab) · [#54955](https://github.com/pingdotgg/t3code/pull/54955) [81c4877f](https://github.com/pingdotgg/t3code/commit/81c4877fcc74585316226442c7d872ad123a30c6)

- **模型与输入默认项**（模型服务）

  将 GPT-6.3 Astra 列为当前模型，是否可选取决于服务端返回的模型清单，保留 Codex 的 gpt-6-astra 默认项、提示预测设置及 Esc 行为。

  **重看条件**　确认账户覆盖和输入法、弹层及快捷键冲突后再考虑改变默认值。 [#53832](https://github.com/pingdotgg/t3code/pull/53832) [5769aab5](https://github.com/pingdotgg/t3code/commit/5769aab5fc8c7649637d0b634436bdcb142fd199) · [#53066](https://github.com/pingdotgg/t3code/pull/53066) [6c60e210](https://github.com/pingdotgg/t3code/commit/6c60e210c34bc867ab599cc04d3a3bfd7cc8f920)

- **跨项目会话组与侧栏**（侧栏）

  Labs 可选本机会话组，支持跨项目和机器、置顶、折叠及待处理标记。只显示筛选范围内的会话，不移动原始会话。

  **重看条件**　若需要组同步、更多状态或切换侧栏布局，先核对 Bot、无项目分组、设备筛选和子会话层级。 [#51000](https://github.com/pingdotgg/t3code/pull/51000) [60e30d52](https://github.com/pingdotgg/t3code/commit/60e30d5237a64cf8d95538e766b9174e7588d4a2) · [#51169](https://github.com/pingdotgg/t3code/pull/51169) [076b92f6](https://github.com/pingdotgg/t3code/commit/076b92f616b10b8c551a6ce9640eb63b0e72ecc2) · [#54214](https://github.com/pingdotgg/t3code/pull/54214) [c4ee2abc](https://github.com/pingdotgg/t3code/commit/c4ee2abc326549c83ad9ee3e3511fd997ed4cde2) · [#55201](https://github.com/pingdotgg/t3code/pull/55201) [dd972e63](https://github.com/pingdotgg/t3code/commit/dd972e6322d7d86e8d2331b1e5c4a014f9aec789) · [#55314](https://github.com/pingdotgg/t3code/pull/55314) [6829b65d](https://github.com/pingdotgg/t3code/commit/6829b65dc283ab4ff9ae8b6c9408a07840d0b5f8)

- **手机提醒与手势**（移动端）

  提供只在需要时提醒、默认侧滑、侧滑归档和关闭侧滑，保留默认完成提醒、静默规则和长按菜单。

  **重看条件**　适配原生标题菜单和更多自定义手势后需真机验收。任务完成后主动唤醒调用者仍需单独授权。 [#53147](https://github.com/pingdotgg/t3code/pull/53147) [ee8afced](https://github.com/pingdotgg/t3code/commit/ee8afcedf003ab35733e85983d9267b453e770e9) · [#55043](https://github.com/pingdotgg/t3code/pull/55043) [12de944f](https://github.com/pingdotgg/t3code/commit/12de944f251877f793000a0d6962b4332d08e8f1) · [#55040](https://github.com/pingdotgg/t3code/pull/55040) [8076a0da](https://github.com/pingdotgg/t3code/commit/8076a0da1a707ea7cb8663d46de0136409473e9c) · [#53290](https://github.com/pingdotgg/t3code/pull/53290) [221c0da5](https://github.com/pingdotgg/t3code/commit/221c0da518aa5f80c89d1429af944cfc0161e777)

## 暂缓（11）

- **Mac 内存紧张时定位占用**（桌面端）

  保留现有机器负载信息。

  **重看条件**　原生遥测能把本机进程准确关联到会话，并通过采样开销和远端隔离测试后再引入内存预警。 [#55323](https://github.com/pingdotgg/t3code/pull/55323) [8cb9a589](https://github.com/pingdotgg/t3code/commit/8cb9a589864fdf61bf2715057614fac74b9ecc0e) · [#55047](https://github.com/pingdotgg/t3code/pull/55047) [f492c28a](https://github.com/pingdotgg/t3code/commit/f492c28a59d9a94430adf6d7bd8c1530d8cc6963)

- **桌面会话独立窗口**（桌面端）

  保留单主窗口和现有外部链接限制。

  **重看条件**　需先分离每个窗口的草稿、预览、终端、IPC 所有权和关闭清理，并通过多窗口实机验收。 [#49694](https://github.com/pingdotgg/t3code/pull/49694) [194c0fba](https://github.com/pingdotgg/t3code/commit/194c0fba615bd1619e5b4cf2591d3b5b74d7ac04) · [#51939](https://github.com/pingdotgg/t3code/pull/51939) [f301016c](https://github.com/pingdotgg/t3code/commit/f301016c743c7e586fd17c2fed7f6655ab3172c5)

- **大附件与原声录音**（附件）

  保持普通文件 50 MiB 上限，继续使用语音转文字。

  **重看条件**　明确直连与代理的边界、上传中断恢复策略，且另行确认向模型提供原声的选择后再拆分评估。 [#51627](https://github.com/pingdotgg/t3code/pull/51627) [8b316f9f](https://github.com/pingdotgg/t3code/commit/8b316f9f3c219338086ac102393367cfa98a874d) · [#54065](https://github.com/pingdotgg/t3code/pull/54065) [c309072d](https://github.com/pingdotgg/t3code/commit/c309072ddcdcafd2213ccfdfe5cbe0c5601a31aa) · [#54619](https://github.com/pingdotgg/t3code/pull/54619) [f9a40fae](https://github.com/pingdotgg/t3code/commit/f9a40fae1f82914eb9ed178193ae8bd5ccb2109c) · [#55091](https://github.com/pingdotgg/t3code/pull/55091) [28218e1b](https://github.com/pingdotgg/t3code/commit/28218e1b04e232c3886226ec8b1a1c94436022c2)

- **后台压缩与更多并行 Agent**（模型服务）

  保留原有计划任务压缩，不全局启用后台压缩或额外并行委派。

  **重看条件**　明确哪些服务商和任务可以增加调用量后逐项试验。 [#52992](https://github.com/pingdotgg/t3code/pull/52992) [b0674838](https://github.com/pingdotgg/t3code/commit/b06748386b3c064d688ca94797d88369c7365325) · [#53029](https://github.com/pingdotgg/t3code/pull/53029) [62de746e](https://github.com/pingdotgg/t3code/commit/62de746ee079c4a56555394158d38bea30cf461f) · [#53064](https://github.com/pingdotgg/t3code/pull/53064) [c9412447](https://github.com/pingdotgg/t3code/commit/c9412447f04b72161aa7342f6db8601a16fe587e) · [#55044](https://github.com/pingdotgg/t3code/pull/55044) [add994ea](https://github.com/pingdotgg/t3code/commit/add994eab1c7b6a45fe3f239b235e2006fa49941) · [#54393](https://github.com/pingdotgg/t3code/pull/54393) [e3223721](https://github.com/pingdotgg/t3code/commit/e3223721890eb7bacb3b6b7cb7bcf3f5ad8e34b1)

- **自动关联设备与 Claude 浏览器权限**（权限）

  关联机器和浏览器能力继续由用户手动授权。

  **重看条件**　明确选择扩大设备或浏览器访问范围后再评估自动授权。 [#52140](https://github.com/pingdotgg/t3code/pull/52140) [7eb91c3a](https://github.com/pingdotgg/t3code/commit/7eb91c3ad81ad7d7499eff1f8d04cd5ca6a4f0eb) · [#49797](https://github.com/pingdotgg/t3code/pull/49797) [6ae7dc61](https://github.com/pingdotgg/t3code/commit/6ae7dc6141fb77a7bb8ea2ca3c2d075ddc1e6718) · [#52256](https://github.com/pingdotgg/t3code/pull/52256) [d6f35a9a](https://github.com/pingdotgg/t3code/commit/d6f35a9a85e14ffe64f43c2fcdba84635c121d98)

- **扩大工作树自动清理范围**（工作树）

  保留自动清理的既有范围。

  **重看条件**　确认希望覆盖变基、挑选、压缩合并或游离检出的评审目录，并补齐恢复验收后再扩展。 [#51445](https://github.com/pingdotgg/t3code/pull/51445) [2a3ba0c7](https://github.com/pingdotgg/t3code/commit/2a3ba0c7b76c95857715f72f166f24ba1d4ea13b) · [#51541](https://github.com/pingdotgg/t3code/pull/51541) [38f0adf2](https://github.com/pingdotgg/t3code/commit/38f0adf236d8a6a39b58e869cd0ae87fa2832b1a) · [#51671](https://github.com/pingdotgg/t3code/pull/51671) [196d6d57](https://github.com/pingdotgg/t3code/commit/196d6d57ceb430e841d0c54d996c08a6df45aa7c)

- **Codex 单条无效输出容错**（模型服务）

  新逻辑允许跳过单条噪声，但旧协议测试中 1 项报错类型变化、2 项等待超时。

  **重看条件**　先区分普通提示、最后一条截断消息和持续损坏，再决定诊断行为。保留既有测试。 [#52479](https://github.com/pingdotgg/t3code/pull/52479) [194c4ca3](https://github.com/pingdotgg/t3code/commit/194c4ca3c919968bce040713aa8943060205919b)

- **桌面启动减少重复 Shell 探测**（桌面端）

  新冷启动用例通过，但 2 个原有 Windows PowerShell 行为用例失败，涉及超时后重试和进程退出。

  **重看条件**　补齐超时重试和进程退出语义并通过 Windows 回归后再移植。 [#53400](https://github.com/pingdotgg/t3code/pull/53400) [068f9039](https://github.com/pingdotgg/t3code/commit/068f903963fd00922f350e0370b5b27b77294657)

- **释放被拒消息的附件副本**（附件）

  官方补充的回执丢失测试在试合后仍失败。

  **重看条件**　必须分清发送被拒与已写入但回执丢失，在证明已提交附件不会被误清前暂缓。 [#54290](https://github.com/pingdotgg/t3code/pull/54290) [a5de0f7c](https://github.com/pingdotgg/t3code/commit/a5de0f7ca4ce5616afb08da109fb29f8da7941d1)

- **限制非完全访问下的仓库钩子**（权限）

  文本补丁可以套用，但本地 GitVcsDriver 缺 RepositoryHooks 及其策略类型。

  **重看条件**　应先适配本地权限边界，再做受限与完全访问的对照测试。仅做了依赖检查。 [#53376](https://github.com/pingdotgg/t3code/pull/53376) [5470ecc5](https://github.com/pingdotgg/t3code/commit/5470ecc5fce6ef068f62ecba60003096ec8eec02) · [#53385](https://github.com/pingdotgg/t3code/pull/53385) [b2b382be](https://github.com/pingdotgg/t3code/commit/b2b382bec757910386f6efb69cd478c4ec4bbbce)

- **静默恢复后列表跟进实时数据**（跨设备）

  官方改动依赖等待和跟随两种 mode。

  **重看条件**　Bottega 使用不同的 following 状态和优先加载，先复现再移植，避免重新引入侧栏闪动。 [#54481](https://github.com/pingdotgg/t3code/pull/54481) [d6866d1f](https://github.com/pingdotgg/t3code/commit/d6866d1fc69b501b963a6b32d381de36e267a781)

## 当前不适用（1）

<details>
<summary>移动端（1）</summary>

- **同步期间保留会话行的点击**（移动端）

  本分支同步时只切换行内标签，未使用上游会重新挂载整行的透明度包装。

  **重看条件**　引入同步变暗行或实际出现首次点击被吞时复核。 [#53693](https://github.com/pingdotgg/t3code/pull/53693) [0d707320](https://github.com/pingdotgg/t3code/commit/0d70732075ee7a895054fc1bddcb60fa9e460df0)

</details>

## 已从待办合入（22）

- **保住暂停合并时的本地改动**（工作树）

  检测未结束的 Git 操作和 MERGE_AUTOSTASH，阻止清理仍有待恢复改动的工作树。 [#54284](https://github.com/pingdotgg/t3code/pull/54284) [443f5075](https://github.com/pingdotgg/t3code/commit/443f507501535be6f889626b5dbc987c4099d82c)

- **两轮之间的追问不插队**（消息队列）

  在两轮的间隙提交追问时，保留已排队消息的顺序。 [#54822](https://github.com/pingdotgg/t3code/pull/54822) [79a90735](https://github.com/pingdotgg/t3code/commit/79a907358466f5610f1c80ba1295c12ba32651ec)

- **图片改坏了还能找回上次保存**（附件）

  图片保存中断时保留上次有效版本。 [#55259](https://github.com/pingdotgg/t3code/pull/55259) [c88b175b](https://github.com/pingdotgg/t3code/commit/c88b175b7c605e94a32493b1043c66a0c6bfd786)

- **修正 Codex 用量重复累计**（用量）

  修正 Codex 重复上报的计数，保留当前统计口径。 [#54918](https://github.com/pingdotgg/t3code/pull/54918) [0d986581](https://github.com/pingdotgg/t3code/commit/0d9865814604d9e7273f9b61ab5a65ca997872a5)

- **Antigravity 网络中断后能续跑**（模型服务）

  网络中断归入可恢复的失败。 [#53141](https://github.com/pingdotgg/t3code/pull/53141) [9b4f3fb3](https://github.com/pingdotgg/t3code/commit/9b4f3fb3c628ec354235afbe7e1f55f58b013c5d)

- **子会话不再继承父会话的迁移状态**（子会话）

  新建子会话不携带父会话的跨机迁移标记。 [#53532](https://github.com/pingdotgg/t3code/pull/53532) [48725934](https://github.com/pingdotgg/t3code/commit/48725934931fe0fbedb42d90241fa10bf7783bd4)

- **正确显示命令失败**（会话）

  命令失败结果不会显示为成功。 [#55217](https://github.com/pingdotgg/t3code/pull/55217) [a981d8f9](https://github.com/pingdotgg/t3code/commit/a981d8f97f99ea27b8534ddf1606bfcbf93b93cd)

- **多任务并发时让新对话先启动**（性能）

  让并发长任务之间的新对话及时取得启动机会。 [#54306](https://github.com/pingdotgg/t3code/pull/54306) [226f0959](https://github.com/pingdotgg/t3code/commit/226f0959e9c9826955652eccd06b43d253f7368f) · [#55190](https://github.com/pingdotgg/t3code/pull/55190) [1eb37db9](https://github.com/pingdotgg/t3code/commit/1eb37db9dd97b8223a3f78f4f42edb077afff86b)

- **按会话分发实时事件**（性能）

  隔离会话事件，减少无关订阅的更新。 [#54287](https://github.com/pingdotgg/t3code/pull/54287) [780715e3](https://github.com/pingdotgg/t3code/commit/780715e38cec85f11de46c58ae475c37ede0c2ef)

- **长会话流式输出时少做重复工作**（性能）

  复用流式会话的增量状态，减少历史内容重复计算。 [#55163](https://github.com/pingdotgg/t3code/pull/55163) [d9feff2b](https://github.com/pingdotgg/t3code/commit/d9feff2b48286a69d9e680b26082d441ce08feed) · [#55170](https://github.com/pingdotgg/t3code/pull/55170) [f65f5ae2](https://github.com/pingdotgg/t3code/commit/f65f5ae260b837af0a906f35f59973f7a26735bb) · [#55188](https://github.com/pingdotgg/t3code/pull/55188) [4683bcdf](https://github.com/pingdotgg/t3code/commit/4683bcdf1f9147eba368076a195f184f2338981f)

- **流式代码块复用高亮结果**（性能）

  增量高亮复用既有结果。 [#55431](https://github.com/pingdotgg/t3code/pull/55431) [895cf9db](https://github.com/pingdotgg/t3code/commit/895cf9dbf2a99ede7d446c9f9f6ae0781e0801ea)

- **终端里能看到中文输入法的预编辑文字**（终端）

  在光标处预览输入法组合文本，确认输入后再写入终端。 [#54210](https://github.com/pingdotgg/t3code/pull/54210) [440e23b6](https://github.com/pingdotgg/t3code/commit/440e23b62a2d8020d094c959e95acbbd36053fb4)

- **更新失败时保护原数据库**（服务更新）

  清理备份前先改名，数据库修复只在指定重启生效，发现不兼容的迁移记录时停止自动重试。保留本分支的迁移历史和分发配置。 [#54316](https://github.com/pingdotgg/t3code/pull/54316) [a8c16f1c](https://github.com/pingdotgg/t3code/commit/a8c16f1c88cb3df66d104e63cdda1e22a01334df) · [#54689](https://github.com/pingdotgg/t3code/pull/54689) [a5b1bffa](https://github.com/pingdotgg/t3code/commit/a5b1bffa6801d83fd1979c9d162ef2b04385a8f5) · [#54691](https://github.com/pingdotgg/t3code/pull/54691) [b99e9444](https://github.com/pingdotgg/t3code/commit/b99e9444262589e986bbafa2812d384f00755193)

- **删除和清理工作树时保留他人文件**（工作树）

  检查其他会话、关联项目、嵌套目录和子模块。移除中断时保留本地文件，不扩大自动删除范围。 [#50790](https://github.com/pingdotgg/t3code/pull/50790) [c2c02575](https://github.com/pingdotgg/t3code/commit/c2c02575a1a343bacfc71148dfaf1c17df146e0d) · [#52039](https://github.com/pingdotgg/t3code/pull/52039) [25778551](https://github.com/pingdotgg/t3code/commit/25778551154949bee3eb54c9fa8d0708ba38d66f) · [#52116](https://github.com/pingdotgg/t3code/pull/52116) [ebfda207](https://github.com/pingdotgg/t3code/commit/ebfda207d73b7543abe78d542c77ae901ba9a87b) · [#53454](https://github.com/pingdotgg/t3code/pull/53454) [8308bf4e](https://github.com/pingdotgg/t3code/commit/8308bf4e079be3bd8c5a527796a00dc2e7ef667c) · [#53508](https://github.com/pingdotgg/t3code/pull/53508) [563a6821](https://github.com/pingdotgg/t3code/commit/563a6821b70fecc6367b80316d96c2271b1ad51d) · [#54304](https://github.com/pingdotgg/t3code/pull/54304) [076c6682](https://github.com/pingdotgg/t3code/commit/076c668210f823744dfa8f08dd9306d0ac689973) · [#54312](https://github.com/pingdotgg/t3code/pull/54312) [e7d14916](https://github.com/pingdotgg/t3code/commit/e7d149165d146e3ac899ee950a1be3fc73423ca0)

- **避免选错相邻目录**（项目）

  区分 POSIX 下尾部有空白的目录和同名邻居，无法保留的项目路径明确拒绝。 [#54659](https://github.com/pingdotgg/t3code/pull/54659) [c6297690](https://github.com/pingdotgg/t3code/commit/c6297690f2a0675732352a91027f7521a5f17df4) · [#54728](https://github.com/pingdotgg/t3code/pull/54728) [707d228c](https://github.com/pingdotgg/t3code/commit/707d228c0fca8993e0a186cbab9b061f0ed83487)

- **定时任务暂停后不再发，重启后不漏发**（定时任务）

  按发送回执恢复单次、定点和间隔任务。异步检查后复核任务，防止暂停或编辑后仍按旧版本执行。保留手动运行、Webhook 及静默设置。 [#49223](https://github.com/pingdotgg/t3code/pull/49223) [54b25f7f](https://github.com/pingdotgg/t3code/commit/54b25f7f4259323e26e1c9124d50e154ef099d66) · [#49417](https://github.com/pingdotgg/t3code/pull/49417) [59c04d84](https://github.com/pingdotgg/t3code/commit/59c04d8461a149c7b1c93d20167b243209165657) · [#53438](https://github.com/pingdotgg/t3code/pull/53438) [2daf5fe4](https://github.com/pingdotgg/t3code/commit/2daf5fe406d11f010fab94ab540a7c3ee5e2afe0) · [#54716](https://github.com/pingdotgg/t3code/pull/54716) [9f99c263](https://github.com/pingdotgg/t3code/commit/9f99c263ecfbc3239c6193c2d73023eae9833269) · [#55425](https://github.com/pingdotgg/t3code/pull/55425) [70837ab4](https://github.com/pingdotgg/t3code/commit/70837ab48fcefb851fd74fe680b3dfc5dd17d665)

- **Mac 合盖唤醒与手机恢复连接**（跨设备）

  响应桌面系统唤醒和客户端恢复，处理卡住的首个请求、握手和重连，保留手动设备筛选。 [#54180](https://github.com/pingdotgg/t3code/pull/54180) [42b24acd](https://github.com/pingdotgg/t3code/commit/42b24acdbdb24ec741f6a7c9a6232dc10e8e6280) · [#54342](https://github.com/pingdotgg/t3code/pull/54342) [6337416e](https://github.com/pingdotgg/t3code/commit/6337416e54cac3e84748c3ff9c8dc5aa9a380ef2) · [#54292](https://github.com/pingdotgg/t3code/pull/54292) [91b7eff5](https://github.com/pingdotgg/t3code/commit/91b7eff524acfd92ceb093c4002de08bb0fe2056) · [#55415](https://github.com/pingdotgg/t3code/pull/55415) [2682179a](https://github.com/pingdotgg/t3code/commit/2682179a40398d9bd0c04ded6dfd21063a6a4911)

- **一台离线时其他设备照常使用**（跨设备）

  单机离线时，其余设备的已收尾会话仍能翻页。保留加载过的图片，重试上传不改变队列顺序。 [#55406](https://github.com/pingdotgg/t3code/pull/55406) [ae93676e](https://github.com/pingdotgg/t3code/commit/ae93676e4badeed239e59d5ef252d871e6a3e580) · [#54991](https://github.com/pingdotgg/t3code/pull/54991) [00c700e8](https://github.com/pingdotgg/t3code/commit/00c700e8b99b42d5f38b0762a75406e81556219e) · [#54827](https://github.com/pingdotgg/t3code/pull/54827) [3e5c575a](https://github.com/pingdotgg/t3code/commit/3e5c575accc1c7025c81f0678ea2c997b6f55f1b)

- **父会话看见子任务在等人**（子会话）

  子任务等待用户或关联设备确认时透传状态。父轮结束后仍等待的后台工作继续阻止休眠，独立开发服务器和已删除会话除外。 [#51140](https://github.com/pingdotgg/t3code/pull/51140) [1afc29be](https://github.com/pingdotgg/t3code/commit/1afc29bef591b6bd0d9fbda18169ab2424a1d1da) · [#54345](https://github.com/pingdotgg/t3code/pull/54345) [9ba3fb30](https://github.com/pingdotgg/t3code/commit/9ba3fb30a1d9a610923abdfb4037441692d67121) · [#55053](https://github.com/pingdotgg/t3code/pull/55053) [d34f1794](https://github.com/pingdotgg/t3code/commit/d34f17949804498817131aa8bbdfcd7339d75b01)

- **终端搜索和归档会话搜索**（搜索）

  支持终端查找及归档会话搜索。Mac 使用 Cmd+F，其他平台使用 Ctrl+Shift+F。只有一台机器时忽略隐藏的机器名。 [#53160](https://github.com/pingdotgg/t3code/pull/53160) [36697b50](https://github.com/pingdotgg/t3code/commit/36697b5046fb6d6e2079a514dd18f91b2b2c3fe7) · [#55246](https://github.com/pingdotgg/t3code/pull/55246) [3d485199](https://github.com/pingdotgg/t3code/commit/3d4851999c278bdf540f1c2aa8be886baf872436) · [#55463](https://github.com/pingdotgg/t3code/pull/55463) [d678d9f2](https://github.com/pingdotgg/t3code/commit/d678d9f2c06af627c32b615d3fcd2767f5c1c3e9)

- **队列可重排、切换会话还能撤销**（消息队列）

  有操作权限的用户可在 Web 和桌面移动队列消息。保留草稿撤销历史、上下文输入输出计数和掉线时的计划任务编辑器。保留 Esc 现有用途。 [#50351](https://github.com/pingdotgg/t3code/pull/50351) [1e53a999](https://github.com/pingdotgg/t3code/commit/1e53a999a12ef5597b74ae90717d1560a810af63) · [#54197](https://github.com/pingdotgg/t3code/pull/54197) [b1851fc6](https://github.com/pingdotgg/t3code/commit/b1851fc650e9998201371538094658c28094a6b4) · [#54493](https://github.com/pingdotgg/t3code/pull/54493) [fd76428e](https://github.com/pingdotgg/t3code/commit/fd76428e0065088dcfd3247680b3f7d3c6f52dde) · [#51330](https://github.com/pingdotgg/t3code/pull/51330) [f55f7541](https://github.com/pingdotgg/t3code/commit/f55f7541b2cb6a60bc0c2bed9210de4992ec2c9f)

- **定时任务先运行检查脚本**（定时任务）

  Web 和手机可选检查脚本。自动定时触发时在主机执行，退出码为 0 才启动 Agent，60 秒超时。默认留空，手动运行和 Webhook 绕过检查。MCP 不提供设置入口。 [#50365](https://github.com/pingdotgg/t3code/pull/50365) [1e37ea4d](https://github.com/pingdotgg/t3code/commit/1e37ea4d893d11a5b6d8455d9e9452c772a470e5) · [#53283](https://github.com/pingdotgg/t3code/pull/53283) [056d4ecb](https://github.com/pingdotgg/t3code/commit/056d4ecb99f8958ebd39545c92b6624a110d97b4) · [#54981](https://github.com/pingdotgg/t3code/pull/54981) [4f1fe688](https://github.com/pingdotgg/t3code/commit/4f1fe688436e19e6ae0dcc94d3e7b63f9e93e3d2) · [#55405](https://github.com/pingdotgg/t3code/pull/55405) [a53baa8e](https://github.com/pingdotgg/t3code/commit/a53baa8e05adf76269a6ff9f3218985bf024f8a7)

## 维护方式

1. 在含有新旧官方提交的 Git 仓库中取得新 Nightly 标签。在本 fork 根目录运行 `vp run upstream:backlog review <新标签> --repo <官方仓库路径>`。输出列出两次发布之间的每笔提交，并标出与旧条目相交的文件或关联的 PR。

2. 对照标出的旧条目、对应的重看条件和当前 fork，再决定是否移植。当文件改名或功能换了实现，更新条目的 `paths`。旧审查缺少逐项结论的先保留为 `needs-review`，通过代码和操作验收后再定性。

3. 编辑 `docs/operations/upstream/backlog.json`。同一功能的一组提交共用稳定的 `id`，能够独立决定的改动分开记录。部分合入时写清已采用和仍缺的部分。原先暂缓的条目全部落地后改为 `integrated`，保留上游 SHA 和 PR。

4. 审查完本批次再更新 `reviewedThrough` 的标签和完整提交号。运行 `vp run upstream:backlog write` 生成本页，再运行 `vp run upstream:backlog check` 核对。将数据和索引一同提交。

回填旧记录时，可运行 `vp run upstream:backlog review <旧批次终点> --from <起点> --repo <官方仓库路径>`，重新列出该段全部提交。用上游改动、当前实现和验收结果核实后再记入处置。

日常查询可用 `vp run upstream:backlog list --status partial` 或 `vp run upstream:backlog list --search 47234`。搜索包含已解决条目。
