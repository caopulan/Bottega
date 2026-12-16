# 官方更新待办

审查进度已到 [v0.1.17-nightly.20261215.6288](https://github.com/pingdotgg/t3code/releases/tag/v0.1.17-nightly.20261215.6288)。从 Nightly 5786 至 6288 逐笔预检了 3,075 笔提交（其中 6195 至 6288 新增 672 笔），另核对两笔定时任务前置修复。这里只记录选入评估的变化。审查进度不代表整版合并，已采用项按 Bottega 的实际行为记载。

按功能查阅下面的记录。每个条目保留官方来源、现行行为和重看条件。[编辑台账](upstream/backlog.json) · [下次怎样核对](#维护方式)

## 已合入一部分（17）

- **SSH 休眠后恢复已保存的连接**（跨设备）

  保存的 SSH 环境会重建失效隧道、在端口空闲时优先复用，并在就绪探测中断或重连时安全重试、避免启动器输入阻塞。

  **重看条件**　本地增加空闲隧道回收及端口所有权管理后，补齐空闲回收后的端口复用与实际休眠验证。 [#51648](https://github.com/pingdotgg/t3code/pull/51648) [2f615f02](https://github.com/pingdotgg/t3code/commit/2f615f0231158d9fc592387e6875b16d0bafa45b) · [#48792](https://github.com/pingdotgg/t3code/pull/48792) [26ee73bd](https://github.com/pingdotgg/t3code/commit/26ee73bd3d9eb9b2b79e6b85b1e233fb96cf7e53) · [#53944](https://github.com/pingdotgg/t3code/pull/53944) [3e500003](https://github.com/pingdotgg/t3code/commit/3e500003c2f3885ecea7f90e3e7c0cf5c78efa02) · [#56336](https://github.com/pingdotgg/t3code/pull/56336) [5836201b](https://github.com/pingdotgg/t3code/commit/5836201b7b2423cc28d6d63c72804094097bd708) · [#56488](https://github.com/pingdotgg/t3code/pull/56488) [6ba4bfbe](https://github.com/pingdotgg/t3code/commit/6ba4bfbe179e496336433dd9bca7375c74051320) · [#56569](https://github.com/pingdotgg/t3code/pull/56569) [cb2754a2](https://github.com/pingdotgg/t3code/commit/cb2754a23f7a59b9e7395a9dd748b4d050bd95f6)

- **停止或断线后还能继续追问**（消息队列）

  显式停止后保持队列暂停，失败和强停后释放待确认的追问，关联 Agent 按发送方独立处理。

  **重看条件**　接入 Codex 未读追问的持久回执后，再验证跨进程重启不会重发或丢失。 [#54053](https://github.com/pingdotgg/t3code/pull/54053) [25363696](https://github.com/pingdotgg/t3code/commit/25363696f060801ab3c0fab66f4c3caff34f1d8d) · [#54923](https://github.com/pingdotgg/t3code/pull/54923) [e83a7a84](https://github.com/pingdotgg/t3code/commit/e83a7a842bc2c3b0b2b11b176a43b1a680580f36) · [#54670](https://github.com/pingdotgg/t3code/pull/54670) [95b847df](https://github.com/pingdotgg/t3code/commit/95b847df762b26c5ace533f8e76d2c779634db49) · [#54278](https://github.com/pingdotgg/t3code/pull/54278) [b094b659](https://github.com/pingdotgg/t3code/commit/b094b65951d011ad5a5ff3cba3afd1dd23782838)

- **修正额度和模型归因**（用量）

  Codex 超时的 429 会结合有效额度和服务端消息判断。恢复时记录真正执行的模型。本地用量汇总已由 Token Flow 接管。

  **重看条件**　若需将跨机 Antigravity CLI 账号限额去重（#55404）与 Codex 归档扫描缓存（#55570、#56751）接入本地 Token Flow 管道，先统一缓存结构与账号指纹口径。 [#54416](https://github.com/pingdotgg/t3code/pull/54416) [374996a8](https://github.com/pingdotgg/t3code/commit/374996a84ba6f15bb03e6a89dd4401ad5b1900f7) · [#53783](https://github.com/pingdotgg/t3code/pull/53783) [34e99851](https://github.com/pingdotgg/t3code/commit/34e99851eb1e83594015045ce76ec439ee08bf17) · [#54982](https://github.com/pingdotgg/t3code/pull/54982) [103704d8](https://github.com/pingdotgg/t3code/commit/103704d80d168b82fa63e5348d293ba7429a5ecd) · [#55404](https://github.com/pingdotgg/t3code/pull/55404) [9ef6409c](https://github.com/pingdotgg/t3code/commit/9ef6409c5b872d9cf730d379c71aedf71ff7ec10) · [#55570](https://github.com/pingdotgg/t3code/pull/55570) [9fb0c59b](https://github.com/pingdotgg/t3code/commit/9fb0c59b31d8cef3406373e366dafa66138ba207) · [#56751](https://github.com/pingdotgg/t3code/pull/56751) [f06b9378](https://github.com/pingdotgg/t3code/commit/f06b9378018d947406805490f58e39ec0038f22a)

- **选中文件行直接问 Agent**（文件）

  Web 和桌面以既有评论引用传递文件路径、行号和内容。支持可配置的回复引用快捷键，以及从无歧义的文件链接跳到本会话的差异。

  **重看条件**　移动文件选区及双向高亮需与现有原生文件查看器对接，再做跨端和长选区验收。 [#52099](https://github.com/pingdotgg/t3code/pull/52099) [50631219](https://github.com/pingdotgg/t3code/commit/50631219dd87617c128e31684d788ffc158f4583) · [#52017](https://github.com/pingdotgg/t3code/pull/52017) [cb2627f0](https://github.com/pingdotgg/t3code/commit/cb2627f04788ec40b9fff94be1d592ae791700c7) · [#53194](https://github.com/pingdotgg/t3code/pull/53194) [ca5eaf2f](https://github.com/pingdotgg/t3code/commit/ca5eaf2f345b89fd04a858a4a6f95b67bdeab404)

- **用量页分开看思考量和账户额度**（用量）

  将已记录的思考量从其他输出拆开，不重复计入总数。手机端可按服务商筛选。官方已在 #55810 回滚 #54605 的按账号可用额度展示。

  **重看条件**　待官方重新稳定账户额度拆分与跨设备去重方案后，再评估剩余额度与重置时间展示。 [#55115](https://github.com/pingdotgg/t3code/pull/55115) [7c2aab93](https://github.com/pingdotgg/t3code/commit/7c2aab93e2e0d245bed8074c2f828663cda3718c) · [#54973](https://github.com/pingdotgg/t3code/pull/54973) [9e1d5c22](https://github.com/pingdotgg/t3code/commit/9e1d5c222bedcee58f3b83dd2efa901e2f5da1e8) · [#54605](https://github.com/pingdotgg/t3code/pull/54605) [e081e5a9](https://github.com/pingdotgg/t3code/commit/e081e5a9acc7fe9c04e47cab5d6fb0fc46a71d72) · [#55118](https://github.com/pingdotgg/t3code/pull/55118) [6d3c53d6](https://github.com/pingdotgg/t3code/commit/6d3c53d6ada6bb034aa44a15cafa0ead99d9bbc5) · [#55810](https://github.com/pingdotgg/t3code/pull/55810) [8a6dda0d](https://github.com/pingdotgg/t3code/commit/8a6dda0df6cc03f2433d8510e0304cdae94d2108)

- **长截图和文件预览**（附件）

  Web 和桌面保留默认图片缩放，支持按设备关闭。预览图片及 PDF 时可用触控板缩放，保持捏合越界与宽屏自适应范围稳定，并支持跨换行匹配中/日文词。

  **重看条件**　移动原图选项需要复核现有上传限制和设备内存开销。 [#52130](https://github.com/pingdotgg/t3code/pull/52130) [02669201](https://github.com/pingdotgg/t3code/commit/02669201107df8b79671b2f7a0c2adb2445402a3) · [#54041](https://github.com/pingdotgg/t3code/pull/54041) [8f44ca3e](https://github.com/pingdotgg/t3code/commit/8f44ca3e5680dc758bfdc4f40d703c77855196c5) · [#54649](https://github.com/pingdotgg/t3code/pull/54649) [d3a977ea](https://github.com/pingdotgg/t3code/commit/d3a977ea515be32ce1bde4c9f20dd5ea5f013401) · [#56532](https://github.com/pingdotgg/t3code/pull/56532) [9f958a48](https://github.com/pingdotgg/t3code/commit/9f958a48fd9355d930686b090db09e25c82f2329) · [#56632](https://github.com/pingdotgg/t3code/pull/56632) [4e323609](https://github.com/pingdotgg/t3code/commit/4e323609df8021cd76172b19f0e5e193d37c8557) · [#56475](https://github.com/pingdotgg/t3code/pull/56475) [1f12f9ea](https://github.com/pingdotgg/t3code/commit/1f12f9eaae3e2874c029636eac20c8557ada2ab9)

- **会话链接和 Git 操作**（会话）

  使用 Bottega 链接复制会话，PR 搜索可提交完整链接。

  **重看条件**　工作树新建后的 Git 状态延后刷新依赖完整的就绪跟踪，先验证检出、基线和失败重试。 [#54976](https://github.com/pingdotgg/t3code/pull/54976) [fa870f60](https://github.com/pingdotgg/t3code/commit/fa870f60983610bc00098226328dc082c0f54fd2) · [#53159](https://github.com/pingdotgg/t3code/pull/53159) [90e275a0](https://github.com/pingdotgg/t3code/commit/90e275a07a0a19b55e5340ef1e17333d08b59e3e) · [#54929](https://github.com/pingdotgg/t3code/pull/54929) [9a0bb3da](https://github.com/pingdotgg/t3code/commit/9a0bb3da59ff04e9b2788dec4fba4ea8680a12ba)

- **长会话打开速度和磁盘占用**（性能）

  受限快照与新一轮启动查询命中现有状态索引并复用已解码运行记录，长会话恢复跳过已完成运行表扫描。确认已删会话的检查点引用清理成功后，分批清除对应行。

  **重看条件**　对本地长会话测量首屏和查询计划后，再决定旧工具输出懒加载、流式批处理索引写入跳过（#54744）、分段历史缺口（deferTurns/historyGap）及额外索引。避免占用本分支已有迁移号。 [#54242](https://github.com/pingdotgg/t3code/pull/54242) [467de16f](https://github.com/pingdotgg/t3code/commit/467de16fb7b0437ef6c1ab7c1e46558e8bb5c626) · [#54311](https://github.com/pingdotgg/t3code/pull/54311) [e3fa84f5](https://github.com/pingdotgg/t3code/commit/e3fa84f516c6c201de2280f2c977de1c3dbe119d) · [#54640](https://github.com/pingdotgg/t3code/pull/54640) [3c0fd36f](https://github.com/pingdotgg/t3code/commit/3c0fd36f4c18fe8fdd3f0bb1c9803f763158f7a3) · [#55325](https://github.com/pingdotgg/t3code/pull/55325) [c4833bce](https://github.com/pingdotgg/t3code/commit/c4833bced5d5f9f1a2a4e6c4c8ba845ee5701210) · [#55491](https://github.com/pingdotgg/t3code/pull/55491) [61078d80](https://github.com/pingdotgg/t3code/commit/61078d8080aa76939e06e24557a134533a10022b) · [#55134](https://github.com/pingdotgg/t3code/pull/55134) [3857713a](https://github.com/pingdotgg/t3code/commit/3857713af5432ea2da2b53df413a3c40a66fc851) · [#55749](https://github.com/pingdotgg/t3code/pull/55749) [b9c7ec29](https://github.com/pingdotgg/t3code/commit/b9c7ec2907e5da00e04a6ed21e1f5c6f42729353) · [#55837](https://github.com/pingdotgg/t3code/pull/55837) [dde99e50](https://github.com/pingdotgg/t3code/commit/dde99e501d37aa2e8098e802b8e0a52234614eb6) · [#56022](https://github.com/pingdotgg/t3code/pull/56022) [b1b101fc](https://github.com/pingdotgg/t3code/commit/b1b101fc60ba3ccceb07b78fbc820cdaded8fc82) · [#56326](https://github.com/pingdotgg/t3code/pull/56326) [40138966](https://github.com/pingdotgg/t3code/commit/4013896636335e79a73563765bca5e1878179bbb) · [#56840](https://github.com/pingdotgg/t3code/pull/56840) [e4b22efd](https://github.com/pingdotgg/t3code/commit/e4b22efdca9e66a62b9b527ea6128ad3267f320b) · [#56837](https://github.com/pingdotgg/t3code/pull/56837) [c3bc2f3f](https://github.com/pingdotgg/t3code/commit/c3bc2f3f62601aab7386f5cf095f3fe8405333cf) · [#54744](https://github.com/pingdotgg/t3code/pull/54744) [8e17edfb](https://github.com/pingdotgg/t3code/commit/8e17edfbc9d09067e98f22f89b4ebc28cdfd0e0f)

- **跨机委派和长时间运行**（模型服务）

  Claude 先发送追问，长命令仍阻塞且追问未读时才尝试移入后台。

  **重看条件**　跨机独立工作树委派需适配本地授权、能力协商和模型指引。MCP 提前续期要接本地凭据生命周期及注销取消。 [#53649](https://github.com/pingdotgg/t3code/pull/53649) [cb2809db](https://github.com/pingdotgg/t3code/commit/cb2809db16e6064d6c50d39d5f28a0df0975fd30) · [#54965](https://github.com/pingdotgg/t3code/pull/54965) [efc6af69](https://github.com/pingdotgg/t3code/commit/efc6af690af1dc5eadbc753d3fe90d0ba92e3fab) · [#54955](https://github.com/pingdotgg/t3code/pull/54955) [81c4877f](https://github.com/pingdotgg/t3code/commit/81c4877fcc74585316226442c7d872ad123a30c6)

- **模型与输入默认项**（模型服务）

  将 GPT-6.3 Astra 列为当前模型，是否可选取决于服务端返回的模型清单，保留 Codex 的 gpt-6-astra 默认项、提示预测设置及既有 Esc 关弹层/清选区行为（不启用 Esc 中断运行回合）。

  **重看条件**　确认账户覆盖和输入法、弹层及快捷键冲突后再考虑改变默认值。 [#53832](https://github.com/pingdotgg/t3code/pull/53832) [5769aab5](https://github.com/pingdotgg/t3code/commit/5769aab5fc8c7649637d0b634436bdcb142fd199) · [#53066](https://github.com/pingdotgg/t3code/pull/53066) [6c60e210](https://github.com/pingdotgg/t3code/commit/6c60e210c34bc867ab599cc04d3a3bfd7cc8f920) · [#56736](https://github.com/pingdotgg/t3code/pull/56736) [037e863e](https://github.com/pingdotgg/t3code/commit/037e863e16a1429c760aea43366634a1a28e397a) · [#56737](https://github.com/pingdotgg/t3code/pull/56737) [3d7bfc00](https://github.com/pingdotgg/t3code/commit/3d7bfc009a358a14539b8631b84f011b2c1d5ed8) · [#56887](https://github.com/pingdotgg/t3code/pull/56887) [9422b58c](https://github.com/pingdotgg/t3code/commit/9422b58c8e340a8db3316451be6dd67af7e23b96)

- **跨项目会话组与侧栏**（侧栏）

  Labs 可选本机会话组，支持跨项目和机器、置顶、折叠及待处理标记，保留 Bottega 自定义侧栏行与多实例服务商图标，不允许 Agent 通过 MCP 修改侧栏行结构。

  **重看条件**　若需要组同步、更多状态或切换侧栏布局，先核对 Bot、无项目分组、设备筛选和子会话层级。 [#51000](https://github.com/pingdotgg/t3code/pull/51000) [60e30d52](https://github.com/pingdotgg/t3code/commit/60e30d5237a64cf8d95538e766b9174e7588d4a2) · [#51169](https://github.com/pingdotgg/t3code/pull/51169) [076b92f6](https://github.com/pingdotgg/t3code/commit/076b92f616b10b8c551a6ce9640eb63b0e72ecc2) · [#54214](https://github.com/pingdotgg/t3code/pull/54214) [c4ee2abc](https://github.com/pingdotgg/t3code/commit/c4ee2abc326549c83ad9ee3e3511fd997ed4cde2) · [#55201](https://github.com/pingdotgg/t3code/pull/55201) [dd972e63](https://github.com/pingdotgg/t3code/commit/dd972e6322d7d86e8d2331b1e5c4a014f9aec789) · [#55314](https://github.com/pingdotgg/t3code/pull/55314) [6829b65d](https://github.com/pingdotgg/t3code/commit/6829b65dc283ab4ff9ae8b6c9408a07840d0b5f8) · [#51385](https://github.com/pingdotgg/t3code/pull/51385) [8488e6f3](https://github.com/pingdotgg/t3code/commit/8488e6f312d378cd54c98e0d3748a0eb1480af60) · [#55603](https://github.com/pingdotgg/t3code/pull/55603) [a9f959a2](https://github.com/pingdotgg/t3code/commit/a9f959a2d21b2f3e70c7dd548efbc523723ac487) · [#56474](https://github.com/pingdotgg/t3code/pull/56474) [78d4da89](https://github.com/pingdotgg/t3code/commit/78d4da89f1b25b151db0c4123bf3dfce25abcf23) · [#55809](https://github.com/pingdotgg/t3code/pull/55809) [af46f770](https://github.com/pingdotgg/t3code/commit/af46f7701048aaf21ddb8f63d16326accee21428) · [#56159](https://github.com/pingdotgg/t3code/pull/56159) [7e74568e](https://github.com/pingdotgg/t3code/commit/7e74568eb972e750a34e45c35e67202e97f603a2) · [#45791](https://github.com/pingdotgg/t3code/pull/45791) [e98af325](https://github.com/pingdotgg/t3code/commit/e98af32504402209f4abb83cbaaf2f447322a0a1) · [#55647](https://github.com/pingdotgg/t3code/pull/55647) [b4740588](https://github.com/pingdotgg/t3code/commit/b4740588a99b06c99cd9bad37768e0117e8ec9e6)

- **手机提醒与手势**（移动端）

  提供只在需要时提醒、默认侧滑、侧滑归档和关闭侧滑，保留默认完成提醒、静默规则和长按菜单。

  **重看条件**　适配原生标题菜单和更多自定义手势后需真机验收。任务完成后主动唤醒调用者仍需单独授权。 [#53147](https://github.com/pingdotgg/t3code/pull/53147) [ee8afced](https://github.com/pingdotgg/t3code/commit/ee8afcedf003ab35733e85983d9267b453e770e9) · [#55043](https://github.com/pingdotgg/t3code/pull/55043) [12de944f](https://github.com/pingdotgg/t3code/commit/12de944f251877f793000a0d6962b4332d08e8f1) · [#55040](https://github.com/pingdotgg/t3code/pull/55040) [8076a0da](https://github.com/pingdotgg/t3code/commit/8076a0da1a707ea7cb8663d46de0136409473e9c) · [#53290](https://github.com/pingdotgg/t3code/pull/53290) [221c0da5](https://github.com/pingdotgg/t3code/commit/221c0da518aa5f80c89d1429af944cfc0161e777)

- **Antigravity 内置 MCP 预加载、技能发现与 Swarm 协程状态**（模型服务）

  Antigravity 1.5.26+ 预加载内置 `bottega` MCP 工具；正确读取当前激活配置技能、`skills.json` 中的 `~/` 路径及 `~/.gemini/config/rules` 全局规则；修正 Swarm 工作协程等待与取消状态。

  **重看条件**　接入 ACP 脱离后台命令的 `detachedAwaitedToolIds` 状态跟踪后，再补齐脱离任务唤醒与 stdin 占用的收尾处理（#55887、#56626）。 [#56058](https://github.com/pingdotgg/t3code/pull/56058) [c40ea9e9](https://github.com/pingdotgg/t3code/commit/c40ea9e92a680b0f3c376529dbaa067ca16fd9cc) · [#56001](https://github.com/pingdotgg/t3code/pull/56001) [e305ce73](https://github.com/pingdotgg/t3code/commit/e305ce735b1616446523182d6b9b661a346db173) · [#55557](https://github.com/pingdotgg/t3code/pull/55557) [ab044bec](https://github.com/pingdotgg/t3code/commit/ab044becfbe17b2a6e71aba93467d2da9d67e1ab) · [#55642](https://github.com/pingdotgg/t3code/pull/55642) [8f8dbc78](https://github.com/pingdotgg/t3code/commit/8f8dbc782dc3bcf3026c9b999af0695e7b37338a) · [#56315](https://github.com/pingdotgg/t3code/pull/56315) [6a90d3e0](https://github.com/pingdotgg/t3code/commit/6a90d3e068e2eb1f665c3d2760a2ec13f2989f22) · [#52165](https://github.com/pingdotgg/t3code/pull/52165) [e3c46dd6](https://github.com/pingdotgg/t3code/commit/e3c46dd67129b126c7707ed53bd96370878b715e) · [#56295](https://github.com/pingdotgg/t3code/pull/56295) [c353fce9](https://github.com/pingdotgg/t3code/commit/c353fce9fbf7711d02fb2aebde24ba9833c4177d) · [#56744](https://github.com/pingdotgg/t3code/pull/56744) [f4367aca](https://github.com/pingdotgg/t3code/commit/f4367aca314bdc3b504c595614564c11b417c562) · [#55887](https://github.com/pingdotgg/t3code/pull/55887) [d74b36b3](https://github.com/pingdotgg/t3code/commit/d74b36b35beea8b5bf88aa4fedd5282e4935e908) · [#56626](https://github.com/pingdotgg/t3code/pull/56626) [7d74ec0d](https://github.com/pingdotgg/t3code/commit/7d74ec0d40332a0a636aa363e7d8d1bfbba33e0a)

- **Antigravity 等 ACP 服务商下一句提示建议**（模型服务）

  为 Antigravity 及其他 ACP 服务商提供可选的下一句提示词建议，并过滤附件占位符（默认关闭，不额外消耗额度）。

  **重看条件**　引入 Pi 后台会话副本压缩能力后，再补齐 Pi 提示词建议与脚注过滤（#56481）。 [#55495](https://github.com/pingdotgg/t3code/pull/55495) [18890592](https://github.com/pingdotgg/t3code/commit/18890592b7090a6e89a36efdc97f11cc642090bb) · [#55704](https://github.com/pingdotgg/t3code/pull/55704) [e4db44d0](https://github.com/pingdotgg/t3code/commit/e4db44d014ff0e8e7a7dce2f05994b46020ca1c4) · [#56481](https://github.com/pingdotgg/t3code/pull/56481) [0c3fd5a1](https://github.com/pingdotgg/t3code/commit/0c3fd5a18cbc87713e6f981f960724b9711cdb1f)

- **按机器可选空闲自动更新 Provider CLI**（模型服务）

  Web、桌面与手机支持按环境单独开启空闲自动升级 Provider CLI，跨本地服务进程互斥，更新检查与自动升级均默认关闭。

  **重看条件**　接入 `ProviderSessionManager` 的 `viewedIdlePolicy` 空闲持有释放机制后，再补齐当前查看中 Codex 会话结束后立即释放更新等待（#56235）。 [#55152](https://github.com/pingdotgg/t3code/pull/55152) [99492625](https://github.com/pingdotgg/t3code/commit/994926253ad52c5f6bf600bf4241a70eacac20d8) · [#55391](https://github.com/pingdotgg/t3code/pull/55391) [c267843e](https://github.com/pingdotgg/t3code/commit/c267843e39ee657ac6c9c327cdf9c38d8852f7a0) · [#56235](https://github.com/pingdotgg/t3code/pull/56235) [0b62d975](https://github.com/pingdotgg/t3code/commit/0b62d97522be8c5e70b80e55e58239ec9834bf32)

- **Surge/VPN 虚拟地址过滤、慢连接翻历史与关联机文本增量流**（跨设备）

  配对码与 SSH 探测跳过 `198.18.0.0/15` 等 TUN/VPN 虚拟地址；放宽慢连接翻看旧消息超时；关联会话改为文本增量流推送并标注委派来源会话；libuv 繁忙时仍及时响应环境描述请求。

  **重看条件**　接入 `ThreadHandoff` 子任务报告移交字段后，再补齐含大段子任务报告时的移交上下文裁剪保护（#55962）。 [#55552](https://github.com/pingdotgg/t3code/pull/55552) [88eddab0](https://github.com/pingdotgg/t3code/commit/88eddab0f993c7d384937f86cd84ba64c1e2d0ce) · [#55960](https://github.com/pingdotgg/t3code/pull/55960) [81a4626b](https://github.com/pingdotgg/t3code/commit/81a4626be15ab877798042d645907f5f1d508c3e) · [#56290](https://github.com/pingdotgg/t3code/pull/56290) [b689fa7a](https://github.com/pingdotgg/t3code/commit/b689fa7a59f494eb1317605725aa11824c72f008) · [#56325](https://github.com/pingdotgg/t3code/pull/56325) [dd264fcb](https://github.com/pingdotgg/t3code/commit/dd264fcbebb628b05f13627452f1bd3f06c09c3e) · [#56853](https://github.com/pingdotgg/t3code/pull/56853) [b3880151](https://github.com/pingdotgg/t3code/commit/b38801511c8d38abce51ee8d2d69a7ca4537d48b) · [#56570](https://github.com/pingdotgg/t3code/pull/56570) [acddcb4d](https://github.com/pingdotgg/t3code/commit/acddcb4dcb7378efb0a8373e72b8cef736788110) · [#55962](https://github.com/pingdotgg/t3code/pull/55962) [b0445b76](https://github.com/pingdotgg/t3code/commit/b0445b76362ea72ff7d8f3d5620973ac62c68b6d)

- **Windows 原生 FFI 进程/防休眠与 Claude 退出清理**（性能）

  Windows 使用原生 kernel32 FFI 查询进程表与保持唤醒，避免频繁拉起 PowerShell；Claude 忽略 TERM 时强制清理且续轮少读历史。

  **重看条件**　接入 Windows 多盘符磁盘压力遥测（#55559）、Windows 进程作业环境辅助（#55933）、Codex 共享运行时退订续连（#56289）、Claude MCP 启动超时降级（#56283）及独立升级 `node-pty` 锁文件补丁（#56429）时分项验证。 [#54589](https://github.com/pingdotgg/t3code/pull/54589) [0fa3c084](https://github.com/pingdotgg/t3code/commit/0fa3c08405cd73e075cfc4afcb7ed0978dc5b524) · [#55551](https://github.com/pingdotgg/t3code/pull/55551) [ad13de42](https://github.com/pingdotgg/t3code/commit/ad13de425208c4526dcca16e4a06276a9843ec92) · [#55472](https://github.com/pingdotgg/t3code/pull/55472) [86597a91](https://github.com/pingdotgg/t3code/commit/86597a9170768fb434c91ccb03d9435c9f11d981) · [#56144](https://github.com/pingdotgg/t3code/pull/56144) [ec85ed49](https://github.com/pingdotgg/t3code/commit/ec85ed4938814723c2537d06ae9da52858016a3c) · [#55559](https://github.com/pingdotgg/t3code/pull/55559) [5ca2a2d4](https://github.com/pingdotgg/t3code/commit/5ca2a2d4dda141d0344db9251ef45c4c4992c5cd) · [#55933](https://github.com/pingdotgg/t3code/pull/55933) [24b16e58](https://github.com/pingdotgg/t3code/commit/24b16e58441d3ca36155151aed03b564a9231135) · [#56283](https://github.com/pingdotgg/t3code/pull/56283) [dd711edf](https://github.com/pingdotgg/t3code/commit/dd711edf8217092b5eddfeae5db805a295d8bc79) · [#56289](https://github.com/pingdotgg/t3code/pull/56289) [d35f6982](https://github.com/pingdotgg/t3code/commit/d35f69820a7d78dae1f7fc6171a6f6944b0d839b) · [#56429](https://github.com/pingdotgg/t3code/pull/56429) [ec5262f5](https://github.com/pingdotgg/t3code/commit/ec5262f5cfed7e8caac283ac599c36618e06eac6)

## 暂缓（15）

- **Mac 内存紧张时定位占用**（桌面端）

  保留现有机器负载信息。

  **重看条件**　原生遥测能把本机进程准确关联到会话，并通过采样开销和远端隔离测试后再引入内存预警。 [#55323](https://github.com/pingdotgg/t3code/pull/55323) [8cb9a589](https://github.com/pingdotgg/t3code/commit/8cb9a589864fdf61bf2715057614fac74b9ecc0e) · [#55047](https://github.com/pingdotgg/t3code/pull/55047) [f492c28a](https://github.com/pingdotgg/t3code/commit/f492c28a59d9a94430adf6d7bd8c1530d8cc6963)

- **桌面会话独立窗口**（桌面端）

  保留单主窗口和现有外部链接限制。

  **重看条件**　需先分离每个窗口的草稿、预览、终端、IPC 所有权和关闭清理，并通过多窗口实机验收。 [#49694](https://github.com/pingdotgg/t3code/pull/49694) [194c0fba](https://github.com/pingdotgg/t3code/commit/194c0fba615bd1619e5b4cf2591d3b5b74d7ac04) · [#51939](https://github.com/pingdotgg/t3code/pull/51939) [f301016c](https://github.com/pingdotgg/t3code/commit/f301016c743c7e586fd17c2fed7f6655ab3172c5) · [#55539](https://github.com/pingdotgg/t3code/pull/55539) [48118480](https://github.com/pingdotgg/t3code/commit/481184804ebd95b4b40425587e1e675264f5f05d) · [#55651](https://github.com/pingdotgg/t3code/pull/55651) [9bfa86e7](https://github.com/pingdotgg/t3code/commit/9bfa86e7d8d9e07893a865b1ef6b2d0ef9ddd53f) · [#55798](https://github.com/pingdotgg/t3code/pull/55798) [ffa0098d](https://github.com/pingdotgg/t3code/commit/ffa0098dcc264193165ce5ab6dc5349a18aa716e) · [#55859](https://github.com/pingdotgg/t3code/pull/55859) [5f587131](https://github.com/pingdotgg/t3code/commit/5f58713105f2a74441387f1c7935a2156e3641e2) · [#56112](https://github.com/pingdotgg/t3code/pull/56112) [e4782119](https://github.com/pingdotgg/t3code/commit/e4782119bdbe5570372e9d1cab6f5097b9a6318c) · [#56168](https://github.com/pingdotgg/t3code/pull/56168) [ef11ba56](https://github.com/pingdotgg/t3code/commit/ef11ba5684ef87731553eea621c8381b56141d07)

- **大附件与原声录音**（附件）

  保持普通文件 50 MiB 上限，继续使用语音转文字。

  **重看条件**　明确直连与代理的边界、上传中断恢复策略，且另行确认向模型提供原声的选择后再拆分评估。 [#51627](https://github.com/pingdotgg/t3code/pull/51627) [8b316f9f](https://github.com/pingdotgg/t3code/commit/8b316f9f3c219338086ac102393367cfa98a874d) · [#54065](https://github.com/pingdotgg/t3code/pull/54065) [c309072d](https://github.com/pingdotgg/t3code/commit/c309072ddcdcafd2213ccfdfe5cbe0c5601a31aa) · [#54619](https://github.com/pingdotgg/t3code/pull/54619) [f9a40fae](https://github.com/pingdotgg/t3code/commit/f9a40fae1f82914eb9ed178193ae8bd5ccb2109c) · [#55091](https://github.com/pingdotgg/t3code/pull/55091) [28218e1b](https://github.com/pingdotgg/t3code/commit/28218e1b04e232c3886226ec8b1a1c94436022c2)

- **后台压缩与更多并行 Agent**（模型服务）

  保留原有计划任务压缩，不全局启用后台压缩或额外并行委派。

  **重看条件**　明确哪些服务商和任务可以增加调用量后逐项试验。 [#52992](https://github.com/pingdotgg/t3code/pull/52992) [b0674838](https://github.com/pingdotgg/t3code/commit/b06748386b3c064d688ca94797d88369c7365325) · [#53029](https://github.com/pingdotgg/t3code/pull/53029) [62de746e](https://github.com/pingdotgg/t3code/commit/62de746ee079c4a56555394158d38bea30cf461f) · [#53064](https://github.com/pingdotgg/t3code/pull/53064) [c9412447](https://github.com/pingdotgg/t3code/commit/c9412447f04b72161aa7342f6db8601a16fe587e) · [#55044](https://github.com/pingdotgg/t3code/pull/55044) [add994ea](https://github.com/pingdotgg/t3code/commit/add994eab1c7b6a45fe3f239b235e2006fa49941) · [#54393](https://github.com/pingdotgg/t3code/pull/54393) [e3223721](https://github.com/pingdotgg/t3code/commit/e3223721890eb7bacb3b6b7cb7bcf3f5ad8e34b1) · [#55955](https://github.com/pingdotgg/t3code/pull/55955) [1bcee2d7](https://github.com/pingdotgg/t3code/commit/1bcee2d791554cbd6a1c933182d7754077b2d217) · [#55950](https://github.com/pingdotgg/t3code/pull/55950) [f7188d9b](https://github.com/pingdotgg/t3code/commit/f7188d9b74e4fada01b5580dce99c8c4a33807e4) · [#56224](https://github.com/pingdotgg/t3code/pull/56224) [3896b36e](https://github.com/pingdotgg/t3code/commit/3896b36e4fe103e20f0415f3fc89ebc33aaa3336) · [#55831](https://github.com/pingdotgg/t3code/pull/55831) [a30c1744](https://github.com/pingdotgg/t3code/commit/a30c17442b8e499c4e1f071b313cf887df682cd2)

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

  **重看条件**　补齐超时重试和进程退出语义并通过 Windows 回归后再移植。 [#53400](https://github.com/pingdotgg/t3code/pull/53400) [068f9039](https://github.com/pingdotgg/t3code/commit/068f903963fd00922f350e0370b5b27b77294657) · [#56458](https://github.com/pingdotgg/t3code/pull/56458) [b66f706e](https://github.com/pingdotgg/t3code/commit/b66f706e6ee05e1e541efeb4bb314a558aa39283)

- **释放被拒消息的附件副本**（附件）

  官方补充的回执丢失测试在试合后仍失败。

  **重看条件**　必须分清发送被拒与已写入但回执丢失，在证明已提交附件不会被误清前暂缓。 [#54290](https://github.com/pingdotgg/t3code/pull/54290) [a5de0f7c](https://github.com/pingdotgg/t3code/commit/a5de0f7ca4ce5616afb08da109fb29f8da7941d1)

- **限制非完全访问下的仓库钩子**（权限）

  文本补丁可以套用，但本地 GitVcsDriver 缺 RepositoryHooks 及其策略类型。

  **重看条件**　应先适配本地权限边界，再做受限与完全访问的对照测试。仅做了依赖检查。 [#53376](https://github.com/pingdotgg/t3code/pull/53376) [5470ecc5](https://github.com/pingdotgg/t3code/commit/5470ecc5fce6ef068f62ecba60003096ec8eec02) · [#53385](https://github.com/pingdotgg/t3code/pull/53385) [b2b382be](https://github.com/pingdotgg/t3code/commit/b2b382bec757910386f6efb69cd478c4ec4bbbce)

- **静默恢复后列表跟进实时数据**（跨设备）

  官方改动依赖等待和跟随两种 mode。

  **重看条件**　Bottega 使用不同的 following 状态和优先加载，先复现再移植，避免重新引入侧栏闪动。 [#54481](https://github.com/pingdotgg/t3code/pull/54481) [d6866d1f](https://github.com/pingdotgg/t3code/commit/d6866d1fc69b501b963a6b32d381de36e267a781)

- **打开会话定位到自己最后一条消息**（会话）

  打开会话继续默认定位到最新位置，不改动受限快照连接协议或锁文件补丁。

  **重看条件**　待 `bounded-history` 引入 `deferTurns` / `historyGap` 分段快照协议并完成跨端滚动恢复验证后再移植。 [#54974](https://github.com/pingdotgg/t3code/pull/54974) [cbbafdc5](https://github.com/pingdotgg/t3code/commit/cbbafdc59cb278ec7524739c5f649c1ef6f4c0f8) · [#55894](https://github.com/pingdotgg/t3code/pull/55894) [b5d79cfb](https://github.com/pingdotgg/t3code/commit/b5d79cfb35adc247bc0041240d32033780a03f1d)

- **待你处理任务拆分、详情块拆分与宿主主目录链接**（工作台）

  保持现有后台任务状态栏、会话详情固定顺序、关联 PR 列表及基于当前工作目录的 `~/` 链接推断。

  **重看条件**　待前置的 `PendingBackgroundTask.needsUserAction`、会话详情块拖拽排序（`threadDetailsOrder`）、监控 PR 面板重构、远程 Claude CLI OAuth（`ClaudeAuth`）、`windowsDrivePaths` 或 `graphemePrefix` 落地后按需合入。 [#55660](https://github.com/pingdotgg/t3code/pull/55660) [344aed3f](https://github.com/pingdotgg/t3code/commit/344aed3f47ac34224b7ff843012672cfa78ac7a9) · [#55767](https://github.com/pingdotgg/t3code/pull/55767) [3d325b4f](https://github.com/pingdotgg/t3code/commit/3d325b4f6201f56a8509ae78d050fabe710bea21) · [#55932](https://github.com/pingdotgg/t3code/pull/55932) [2939d6c3](https://github.com/pingdotgg/t3code/commit/2939d6c3eb0e55c401a4389603a5c56db735f07e) · [#55901](https://github.com/pingdotgg/t3code/pull/55901) [011fbd0a](https://github.com/pingdotgg/t3code/commit/011fbd0a8230d2a699dd6ea39536d10907082878) · [#56038](https://github.com/pingdotgg/t3code/pull/56038) [2343accf](https://github.com/pingdotgg/t3code/commit/2343accf5bb897dbe55f941711fb1a216ba5eac6) · [#56004](https://github.com/pingdotgg/t3code/pull/56004) [4e413bb4](https://github.com/pingdotgg/t3code/commit/4e413bb4839c93857493776e288ad168bac94407) · [#56165](https://github.com/pingdotgg/t3code/pull/56165) [790c5572](https://github.com/pingdotgg/t3code/commit/790c557291ca273b8caa21d4e16d01674b13cacc) · [#56678](https://github.com/pingdotgg/t3code/pull/56678) [490be6eb](https://github.com/pingdotgg/t3code/commit/490be6eb81b299d542e21915daee94aee28e7280)

- **聊天迷你地图顶栏对齐与音频播放律动动画**（性能）

  已合入独立弹窗拖拽后保持迷你地图可交互（#55945），不引入桌面音乐播放检测及持续重绘的律动动画。

  **重看条件**　仅在引入小地图命令式引用重构且彻底剥离持续 GPU 动画后，单独采用顶栏间距对齐。 [#55355](https://github.com/pingdotgg/t3code/pull/55355) [2a9d6535](https://github.com/pingdotgg/t3code/commit/2a9d653505195fd3385a122579d9ee2e116a2c50)

- **手机长按拍带声视频与桌面小组件**（移动端）

  移动端保持现有图片/文件选择与主应用视图，不暴露无原生宿主支持的小组件操作。

  **重看条件**　待 `apps/mobile` 接入内置 `ComposerCamera`（配合 `large-uploads` 放开体积上限）以及 iOS WidgetKit / Android AppWidget 原生扩展后再评估。 [#56216](https://github.com/pingdotgg/t3code/pull/56216) [79b50ac5](https://github.com/pingdotgg/t3code/commit/79b50ac5c9875a1c7348ffe244701022b61584bb) · [#56206](https://github.com/pingdotgg/t3code/pull/56206) [6209a302](https://github.com/pingdotgg/t3code/commit/6209a302bbe2bc72ef634bf27ab63d7477c71c97) · [#56238](https://github.com/pingdotgg/t3code/pull/56238) [f74c4815](https://github.com/pingdotgg/t3code/commit/f74c481588712c79a2ac9bb9c20b6b6c4135bd5e) · [#56597](https://github.com/pingdotgg/t3code/pull/56597) [c03c95b2](https://github.com/pingdotgg/t3code/commit/c03c95b240e2e657753231fdd0b72208a0669dc0)

## 当前不适用（2）

<details>
<summary>移动端（1）</summary>

- **同步期间保留会话行的点击**（移动端）

  本分支同步时只切换行内标签，未使用上游会重新挂载整行的透明度包装。

  **重看条件**　引入同步变暗行或实际出现首次点击被吞时复核。 [#53693](https://github.com/pingdotgg/t3code/pull/53693) [0d707320](https://github.com/pingdotgg/t3code/commit/0d70732075ee7a895054fc1bddcb60fa9e460df0)

</details>

<details>
<summary>架构与云服务（1）</summary>

- **Nightly 6288 自动更新、云账号、mobile-nitro 与内部改名**（架构与云服务）

  Bottega 已禁用桌面与服务端自动更新、Clerk/T3 Connect/ChatGPT 云端分享，不使用 `apps/mobile-nitro` 实验客户端或 TanStack 默认驱动，并维持按功能移植而不跟随全仓 V2 去后缀大改名。

  **重看条件**　仅在未来启用自建更新分发、切换原生移动渲染器或主动执行全仓目录重命名时复核。 [#55829](https://github.com/pingdotgg/t3code/pull/55829) [d0a44193](https://github.com/pingdotgg/t3code/commit/d0a441939afe401aa5271f7e214db8a0da941ecb) · [#56211](https://github.com/pingdotgg/t3code/pull/56211) [8c2a8a87](https://github.com/pingdotgg/t3code/commit/8c2a8a87411921cb48511bcbef6898b718cbf729) · [#55515](https://github.com/pingdotgg/t3code/pull/55515) [094be756](https://github.com/pingdotgg/t3code/commit/094be7564aa4ca9ce20dd2971b10c30263dffc6b) · [#55499](https://github.com/pingdotgg/t3code/pull/55499) [2f622116](https://github.com/pingdotgg/t3code/commit/2f622116cc6aaace52774f8d42e9a5aa2ec6097a) · [#55654](https://github.com/pingdotgg/t3code/pull/55654) [d45b5108](https://github.com/pingdotgg/t3code/commit/d45b51089b6a1c43c0312f8fa3ba93e3bc555ee2) · [#56364](https://github.com/pingdotgg/t3code/pull/56364) [11f9c3a4](https://github.com/pingdotgg/t3code/commit/11f9c3a4b38da03f094f9fdfbb91b7810a7a5fcd) · [#55968](https://github.com/pingdotgg/t3code/pull/55968) [29290101](https://github.com/pingdotgg/t3code/commit/292901010e057549415017f0c6372b9f71bcf6a6) · [#55587](https://github.com/pingdotgg/t3code/pull/55587) [4ca31b3c](https://github.com/pingdotgg/t3code/commit/4ca31b3cf371f833b0875f7818d57bbe427e662e) · [#55494](https://github.com/pingdotgg/t3code/pull/55494) [5cf10cc3](https://github.com/pingdotgg/t3code/commit/5cf10cc33a55af386365b7a5ce7aaa8100f97fa8) · [#56416](https://github.com/pingdotgg/t3code/pull/56416) [9de62a59](https://github.com/pingdotgg/t3code/commit/9de62a59ef0f6290727e186645dcbda9a71a6cf3) · [#56676](https://github.com/pingdotgg/t3code/pull/56676) [70073fc4](https://github.com/pingdotgg/t3code/commit/70073fc4b02443f0576450f8847c41605ed3d2d0) · [#56237](https://github.com/pingdotgg/t3code/pull/56237) [6b9b8460](https://github.com/pingdotgg/t3code/commit/6b9b8460a3a806c980161736b26433b7fc07a403) · [#56818](https://github.com/pingdotgg/t3code/pull/56818) [3f299441](https://github.com/pingdotgg/t3code/commit/3f2994415e90299c5eb3f563ee22e8a76dcc34bd) · [#55591](https://github.com/pingdotgg/t3code/pull/55591) [68e94006](https://github.com/pingdotgg/t3code/commit/68e94006ff8c8d29b8f2405d85236f3bbe0c2b73) · [#55593](https://github.com/pingdotgg/t3code/pull/55593) [6f0bb52a](https://github.com/pingdotgg/t3code/commit/6f0bb52a577378040423710ce49b3ff32d26a387) · [#56170](https://github.com/pingdotgg/t3code/pull/56170) [5a1f427a](https://github.com/pingdotgg/t3code/commit/5a1f427aae556e636cfbbb5658f911be6cc62e30) · [#55708](https://github.com/pingdotgg/t3code/pull/55708) [63e468df](https://github.com/pingdotgg/t3code/commit/63e468df078e64ef86cfa01834897ae707fb5cda)

</details>

## 已从待办合入（25）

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

  复用流式会话增量状态与实时流序列化结果，跳过整段会话重扫、多余差异切分及无关项目设置重绘。 [#55163](https://github.com/pingdotgg/t3code/pull/55163) [d9feff2b](https://github.com/pingdotgg/t3code/commit/d9feff2b48286a69d9e680b26082d441ce08feed) · [#55170](https://github.com/pingdotgg/t3code/pull/55170) [f65f5ae2](https://github.com/pingdotgg/t3code/commit/f65f5ae260b837af0a906f35f59973f7a26735bb) · [#55188](https://github.com/pingdotgg/t3code/pull/55188) [4683bcdf](https://github.com/pingdotgg/t3code/commit/4683bcdf1f9147eba368076a195f184f2338981f) · [#56151](https://github.com/pingdotgg/t3code/pull/56151) [739a4761](https://github.com/pingdotgg/t3code/commit/739a47619e6e7eeec0cfcc7911a490cf13accb4a) · [#55731](https://github.com/pingdotgg/t3code/pull/55731) [688d971d](https://github.com/pingdotgg/t3code/commit/688d971d06951f9dd8103e895293726e4dfd7a33) · [#55757](https://github.com/pingdotgg/t3code/pull/55757) [ede60c8a](https://github.com/pingdotgg/t3code/commit/ede60c8ad018aaf94289e2011f02ff6675888e7b) · [#55778](https://github.com/pingdotgg/t3code/pull/55778) [4f41819e](https://github.com/pingdotgg/t3code/commit/4f41819e8551aa69e9bcc0680b8aecd538d7517f) · [#56498](https://github.com/pingdotgg/t3code/pull/56498) [6b64497a](https://github.com/pingdotgg/t3code/commit/6b64497aefe632afe3160204c7a1735b36438051)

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

  按发送回执恢复单次、定点和间隔任务，防止服务重启跨天提前触发或远期任务过早入队；整轮结束前保持运行中状态，追问保留定时回复上下文，多仓库普通文件夹正确创建与保留工作树。保留手动运行、Webhook 及静默设置。 [#49223](https://github.com/pingdotgg/t3code/pull/49223) [54b25f7f](https://github.com/pingdotgg/t3code/commit/54b25f7f4259323e26e1c9124d50e154ef099d66) · [#49417](https://github.com/pingdotgg/t3code/pull/49417) [59c04d84](https://github.com/pingdotgg/t3code/commit/59c04d8461a149c7b1c93d20167b243209165657) · [#53438](https://github.com/pingdotgg/t3code/pull/53438) [2daf5fe4](https://github.com/pingdotgg/t3code/commit/2daf5fe406d11f010fab94ab540a7c3ee5e2afe0) · [#54716](https://github.com/pingdotgg/t3code/pull/54716) [9f99c263](https://github.com/pingdotgg/t3code/commit/9f99c263ecfbc3239c6193c2d73023eae9833269) · [#55425](https://github.com/pingdotgg/t3code/pull/55425) [70837ab4](https://github.com/pingdotgg/t3code/commit/70837ab48fcefb851fd74fe680b3dfc5dd17d665) · [#56116](https://github.com/pingdotgg/t3code/pull/56116) [d1396b97](https://github.com/pingdotgg/t3code/commit/d1396b97761ce2a96b9202f24f79bbf35dc3f883) · [#56229](https://github.com/pingdotgg/t3code/pull/56229) [d9f65200](https://github.com/pingdotgg/t3code/commit/d9f65200e37c68b13e1a82a925caacaa5d48aedb) · [#56811](https://github.com/pingdotgg/t3code/pull/56811) [bee5a13d](https://github.com/pingdotgg/t3code/commit/bee5a13d5cbb83cfe8c502f862fb3d2aea9ce449) · [#55986](https://github.com/pingdotgg/t3code/pull/55986) [cda13fe7](https://github.com/pingdotgg/t3code/commit/cda13fe77a6fbc1c4833ccaeecd66c98cda29fdb) · [#56075](https://github.com/pingdotgg/t3code/pull/56075) [419f4c80](https://github.com/pingdotgg/t3code/commit/419f4c8070b73a98875464076aabc568f58157fa) · [#56099](https://github.com/pingdotgg/t3code/pull/56099) [94fc1467](https://github.com/pingdotgg/t3code/commit/94fc14678a95b0f239707665d4808d08128d83ae)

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

- **定时任务可选直达运行中回合**（定时任务）

  每个定时任务可选继续排队或直接插入正在运行的长回合（Web 与手机均可设置，使用本分支 163 号迁移，默认保持排队不变）。 [#52176](https://github.com/pingdotgg/t3code/pull/52176) [4466d167](https://github.com/pingdotgg/t3code/commit/4466d167b6279c4a6928b4879d6515c578e00254)

- **检查点超时恢复、草稿防丢与误收尾保护**（会话）

  大仓库检查点暂存超时后自动恢复（保留 refs/t3/ 前缀兼容）；忽略无关 Agent PR 合并导致的误收尾；删除项目时拦截新创建的未统计会话；多标签页编辑与上传刷新期间保护草稿和首张截图；离线保存文件失败后重连自动重试；标题重生成 45 秒超时自动放弃。 [#54601](https://github.com/pingdotgg/t3code/pull/54601) [ce87a8f8](https://github.com/pingdotgg/t3code/commit/ce87a8f83c11af2c9c6821af4d8424545a865c6a) · [#55550](https://github.com/pingdotgg/t3code/pull/55550) [58579bf2](https://github.com/pingdotgg/t3code/commit/58579bf2bd29d43c47bf861cb9664be347149ae1) · [#56181](https://github.com/pingdotgg/t3code/pull/56181) [4d3880a8](https://github.com/pingdotgg/t3code/commit/4d3880a8d5a521727b0236f069bf6d6441c999c5) · [#56406](https://github.com/pingdotgg/t3code/pull/56406) [e575d016](https://github.com/pingdotgg/t3code/commit/e575d0165d2d8022dea36a7fd3605460b1224d5c) · [#56800](https://github.com/pingdotgg/t3code/pull/56800) [e4fad91b](https://github.com/pingdotgg/t3code/commit/e4fad91b98d8005562c81b3ded423dc2b771b577) · [#56802](https://github.com/pingdotgg/t3code/pull/56802) [5c06328b](https://github.com/pingdotgg/t3code/commit/5c06328b57d37715108591eb5dfd1dd66386a535) · [#56835](https://github.com/pingdotgg/t3code/pull/56835) [d1fdac1c](https://github.com/pingdotgg/t3code/commit/d1fdac1c233c157475310854694ef67a639e08f1) · [#56115](https://github.com/pingdotgg/t3code/pull/56115) [f5ddf59a](https://github.com/pingdotgg/t3code/commit/f5ddf59a31aa1bde0ed2bd218790532dcaf771e1) · [#56665](https://github.com/pingdotgg/t3code/pull/56665) [b4f39ce8](https://github.com/pingdotgg/t3code/commit/b4f39ce8dec177a912f37fe27881faa0f3134d47)

- **Ctrl+Tab 最近会话切换、已读切换与跨端日常修复**（工作台）

  支持 Ctrl+Tab 切换最近会话（保留自定义侧栏行）、快捷键切换会话已读状态与无快捷键命令搜索、按目标分支补全 PR、Bottega 品牌启动迁移进度与长耗时提示、本地 `bottega mcp url` 命令，以及终端/输入法/内置浏览器/文件刷新/iOS 录音与发送防跳动等日常稳定性修复。 [#36480](https://github.com/pingdotgg/t3code/pull/36480) [e16f4561](https://github.com/pingdotgg/t3code/commit/e16f45617e34f74051a2dafdd17c684bd229243e) · [#56164](https://github.com/pingdotgg/t3code/pull/56164) [7908b84e](https://github.com/pingdotgg/t3code/commit/7908b84ef9df6718a0730ffa1a2ceaa7f12534a9) · [#56382](https://github.com/pingdotgg/t3code/pull/56382) [49536fcf](https://github.com/pingdotgg/t3code/commit/49536fcf43614858f632d9edf536af357cca4e8e) · [#56430](https://github.com/pingdotgg/t3code/pull/56430) [b80749a6](https://github.com/pingdotgg/t3code/commit/b80749a640c423a6c52e2336f93853aad41bc511) · [#46711](https://github.com/pingdotgg/t3code/pull/46711) [9aeace2c](https://github.com/pingdotgg/t3code/commit/9aeace2c75223cd3753c9804885dc645c9951035) · [#55742](https://github.com/pingdotgg/t3code/pull/55742) [0502a07a](https://github.com/pingdotgg/t3code/commit/0502a07aa871e24ad358db1015c0cab5033e91bd) · [#55348](https://github.com/pingdotgg/t3code/pull/55348) [b9368d14](https://github.com/pingdotgg/t3code/commit/b9368d147a96e0cd71613c3c91c23169ec2851fe) · [#55945](https://github.com/pingdotgg/t3code/pull/55945) [6f1e24a0](https://github.com/pingdotgg/t3code/commit/6f1e24a078ec243d8c5965f4fc15d21a907dd739) · [#56102](https://github.com/pingdotgg/t3code/pull/56102) [9f09d97f](https://github.com/pingdotgg/t3code/commit/9f09d97faa7d52b61ddb5f218710b17aef65fac5) · [#55774](https://github.com/pingdotgg/t3code/pull/55774) [8a83968c](https://github.com/pingdotgg/t3code/commit/8a83968cde4b2d5c41ac88e5874e7dabefcade39) · [#55592](https://github.com/pingdotgg/t3code/pull/55592) [aae9c538](https://github.com/pingdotgg/t3code/commit/aae9c53856b5b53172d66e70c734563268843941) · [#56292](https://github.com/pingdotgg/t3code/pull/56292) [82509d4f](https://github.com/pingdotgg/t3code/commit/82509d4f5959a10b57fa7dd929fba920df03cfd7) · [#56372](https://github.com/pingdotgg/t3code/pull/56372) [22ebdc04](https://github.com/pingdotgg/t3code/commit/22ebdc041ec59c89c5580ce735a508b3bc1936b4) · [#56299](https://github.com/pingdotgg/t3code/pull/56299) [ee538363](https://github.com/pingdotgg/t3code/commit/ee5383639d08ee6aa01947099a13f42d94b95ff9) · [#55954](https://github.com/pingdotgg/t3code/pull/55954) [4eb8da96](https://github.com/pingdotgg/t3code/commit/4eb8da9655d5e3598ea37187c99e7d4fb65955ec) · [#56103](https://github.com/pingdotgg/t3code/pull/56103) [3168356a](https://github.com/pingdotgg/t3code/commit/3168356a62654b9dc43dbf92da262fbe1afd1eb0) · [#56024](https://github.com/pingdotgg/t3code/pull/56024) [9abb7287](https://github.com/pingdotgg/t3code/commit/9abb728717417a38820e9b8b804f5e7c32766dd0) · [#56167](https://github.com/pingdotgg/t3code/pull/56167) [18abbaf5](https://github.com/pingdotgg/t3code/commit/18abbaf5f6d2c617dc6c21055f8d945c9d9f83ff) · [#56435](https://github.com/pingdotgg/t3code/pull/56435) [ab590d07](https://github.com/pingdotgg/t3code/commit/ab590d076e4d945e6852dbae615602bdd29a6e12) · [#56860](https://github.com/pingdotgg/t3code/pull/56860) [773f31da](https://github.com/pingdotgg/t3code/commit/773f31da5a00a4517667c17fca4c830b9df732ef) · [#56886](https://github.com/pingdotgg/t3code/pull/56886) [01e93d12](https://github.com/pingdotgg/t3code/commit/01e93d12218242e0b632cafea75c0dda3c4bd8c4) · [#55544](https://github.com/pingdotgg/t3code/pull/55544) [3ab777e1](https://github.com/pingdotgg/t3code/commit/3ab777e18369d36c761ad0c3182f537cd6f9d76a) · [#55519](https://github.com/pingdotgg/t3code/pull/55519) [9689dc60](https://github.com/pingdotgg/t3code/commit/9689dc60b0cb8f401e9de6d3f905961053bdbdfc) · [#52886](https://github.com/pingdotgg/t3code/pull/52886) [d2428aca](https://github.com/pingdotgg/t3code/commit/d2428acaecb29decd17c6f5c860a4146879544d1) · [#55762](https://github.com/pingdotgg/t3code/pull/55762) [c9d2e740](https://github.com/pingdotgg/t3code/commit/c9d2e740b7675904f93bc10270b5ab4617d1a18e) · [#55803](https://github.com/pingdotgg/t3code/pull/55803) [da613535](https://github.com/pingdotgg/t3code/commit/da61353566873566a9e3dca10fdcfc1503b58eab) · [#55796](https://github.com/pingdotgg/t3code/pull/55796) [0f7d6681](https://github.com/pingdotgg/t3code/commit/0f7d6681b35901002f10f5a639b11c21085dd10c) · [#56611](https://github.com/pingdotgg/t3code/pull/56611) [5f941717](https://github.com/pingdotgg/t3code/commit/5f94171778646d0db8d0638cbd8e54f3b7c1fbb3) · [#56652](https://github.com/pingdotgg/t3code/pull/56652) [339cb84b](https://github.com/pingdotgg/t3code/commit/339cb84b6aa09ffde5ba3476b6d3f661282d1cd4) · [#56847](https://github.com/pingdotgg/t3code/pull/56847) [44f6a827](https://github.com/pingdotgg/t3code/commit/44f6a827a366281ac71907df0332d6a6a2b2f513)

## 维护方式

1. 在含有新旧官方提交的 Git 仓库中取得新 Nightly 标签。在本 fork 根目录运行 `vp run upstream:backlog review <新标签> --repo <官方仓库路径>`。输出列出两次发布之间的每笔提交，并标出与旧条目相交的文件或关联的 PR。

2. 对照标出的旧条目、对应的重看条件和当前 fork，再决定是否移植。当文件改名或功能换了实现，更新条目的 `paths`。旧审查缺少逐项结论的先保留为 `needs-review`，通过代码和操作验收后再定性。

3. 编辑 `docs/operations/upstream/backlog.json`。同一功能的一组提交共用稳定的 `id`，能够独立决定的改动分开记录。部分合入时写清已采用和仍缺的部分。原先暂缓的条目全部落地后改为 `integrated`，保留上游 SHA 和 PR。

4. 审查完本批次再更新 `reviewedThrough` 的标签和完整提交号。运行 `vp run upstream:backlog write` 生成本页，再运行 `vp run upstream:backlog check` 核对。将数据和索引一同提交。

回填旧记录时，可运行 `vp run upstream:backlog review <旧批次终点> --from <起点> --repo <官方仓库路径>`，重新列出该段全部提交。用上游改动、当前实现和验收结果核实后再记入处置。

日常查询可用 `vp run upstream:backlog list --status partial` 或 `vp run upstream:backlog list --search 47234`。搜索包含已解决条目。
