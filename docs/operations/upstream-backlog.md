# 官方更新待办

审查进度已到 [v0.1.15-nightly.20261205.5786](https://github.com/pingdotgg/t3code/releases/tag/v0.1.15-nightly.20261205.5786)。5508 至 5564 的 254 笔发布提交已逐条与叉仓源码及验收记录核对，205 笔进入台账，其余 49 笔已由当批或后续实现覆盖。5564 至 5611 的 254 笔中，原已完整合入 230 笔；其余 24 笔全部列入，其中 7 笔随后合入，涵盖会话移动、侧栏新建、手机停止确认和照片草稿、PR 收尾与 Codex 子进程管理。自 v0.1.12 到 5399 的 1,111 笔及 5399 至 5508 的 598 笔已按发布边界与叉仓文件比对，收录 294 笔有历史决定、功能依赖或仍保留修改前实现的记录。早期两段尚未完成逐笔行为验收；5399 和 5508 表示回溯核对的截止批次。待复核项可包含其他入口已覆盖的行为。5611 至 5677 的五个已发布 Nightly 共 353 笔。本轮合入275笔，已有保护并已核验3笔，部分合入1笔，需要决定12笔，待适配与验证38笔，技术暂缓12笔，当前不适用12笔。 5677 至 5786 的九个 Nightly 共 573 笔第一父链提交。正式版 v0.1.14 与 5772 指向同一提交。完整合入 339 笔，部分适配 36 笔，需要决定 12 笔，待适配验证 135 笔，技术暂缓 13 笔，当前不适用 38 笔。

按功能查阅下面的记录。每个条目保留官方来源、现行行为和重看条件。[编辑台账](upstream/backlog.json) · [下次怎样核对](#维护方式)

## 待决定（27）

- **活跃会话占用 checkout 时提交到新分支**（Git 与工作树）

  同一 checkout 中有活跃会话仍可提交到新分支。上游连发起操作的会话自己也会触发占用检查，需要稍后重试。

  **重看条件**　加强分支占用保护时，分别决定发起会话和其他活跃会话是否应阻挡提交。 [#47438](https://github.com/pingdotgg/t3code/pull/47438) [12d84638](https://github.com/pingdotgg/t3code/commit/12d84638f9d826c26fd91d994d122a3c6cc191a5) · [#49294](https://github.com/pingdotgg/t3code/pull/49294) [8e622fca](https://github.com/pingdotgg/t3code/commit/8e622fca1ae8675924b21cc5ebbc9dcc59fee141) · [#49482](https://github.com/pingdotgg/t3code/pull/49482) [7b490195](https://github.com/pingdotgg/t3code/commit/7b490195ab1d50d39337fbe96d89c1afe048d454)

- **自动清理裸仓库项目的闲置工作树**（Git 与工作树）

  默认关闭自动清理。启用后，本版在已验收的两种裸仓库布局下保留工作树目录和 Git 注册。已采纳防止从错误仓库强删的回归用例，自动删除范围仍待决定。

  **重看条件**　扩大闲置清理范围时，分别验证裸仓库的磁盘目录、Git 注册和工作树归属。 [#47403](https://github.com/pingdotgg/t3code/pull/47403) [29fc7fcb](https://github.com/pingdotgg/t3code/commit/29fc7fcb298bc92f6f43affed6860cf81a7270db)

- **GitHub 的 HTTPS 克隆失败后改用 SSH**（Git 与工作树）

  HTTPS 鉴权失败会报错，用户可以手动选择 SSH。上游允许在协议未锁定时用服务器的 SSH 身份重试，成功后的 origin 使用 SSH 地址。

  **重看条件**　改变默认克隆凭据时，核对首次克隆和后续推送分别使用的身份与远端地址。 [#47239](https://github.com/pingdotgg/t3code/pull/47239) [76c86612](https://github.com/pingdotgg/t3code/commit/76c866122b92fb01ee8fd5b205898ced2b2ad4b5)

- **自动清理手动切过分支的任务目录**（Git 与工作树）

  任务目录当前检出的分支改变时保留 checkout。上游允许在其他清理条件满足时删除该目录，Git 分支引用仍保留。

  **重看条件**　扩大自动清理范围时，用手动换过分支的任务目录复核。 [#46527](https://github.com/pingdotgg/t3code/pull/46527) [9790b791](https://github.com/pingdotgg/t3code/commit/9790b7918dcd3baf1216970ce60ef3d960c209c4)

- **普通目录的工作树任务退回项目根目录**（Git 与工作树）

  普通目录里的交互式工作树请求仍校验 Git 仓库。保存计划任务时已把无 Git 的工作树请求改为项目根，触发时沿用保存的策略。上游还让交互请求、旧计划及后来失去 Git 仓库的计划在执行时退回根目录。

  **重看条件**　决定允许回退到共享根目录时，分别验证交互任务、定时任务与目录隔离。 [#45560](https://github.com/pingdotgg/t3code/pull/45560) [7c4f8823](https://github.com/pingdotgg/t3code/commit/7c4f88239e968328a36bb84ae9f0acdceb2355e4) · [#44799](https://github.com/pingdotgg/t3code/pull/44799) [aa5f3413](https://github.com/pingdotgg/t3code/commit/aa5f34132c3a0cedd824aa49649f208085899be2)

- **删除父会话时级联删除委派子会话**（会话生命周期）

  删除会话时会处理它的侧聊。普通委派子会话有独立的生命周期，上游会进一步删除仍归父会话所有的子会话。

  **重看条件**　决定联动删除委派任务时，分别覆盖侧聊、普通子任务与已提升的子会话。 [#45963](https://github.com/pingdotgg/t3code/pull/45963) [1891b4ec](https://github.com/pingdotgg/t3code/commit/1891b4ecf5eac14c588da259072a72f23245f782)

- **抑制远程委派子任务的完成通知**（会话生命周期）

  保留对远程子任务完成的通知。上游把这类委派从完成通知的来源中过滤。

  **重看条件**　改变跨机器完成提醒时，核对父会话感知和私有推送是否重复。 [#45297](https://github.com/pingdotgg/t3code/pull/45297) [49c42d94](https://github.com/pingdotgg/t3code/commit/49c42d9467e2164e7e6bef3bef5993d9254d482f)

- **用 Grok Build SDK 替换 Grok ACP**（Agent 与模型）

  保留 Grok ACP 与 Cursor SDK 各自的驱动和身份。上游停用原 Grok ACP，把 Cursor 驱动改称 Grok Build，继续旧会话会涉及认证和原生会话切换。

  **重看条件**　准备迁移 Grok 身份、历史和模型设置时，一起验证现有 ACP 与 SDK 会话。 [#46363](https://github.com/pingdotgg/t3code/pull/46363) [25769364](https://github.com/pingdotgg/t3code/commit/2576936451f41cf310455d96f4efcf93c1c7e200) · [#49126](https://github.com/pingdotgg/t3code/pull/49126) [9f6a9303](https://github.com/pingdotgg/t3code/commit/9f6a9303565e34d63d7ec6a89b82f9ddf8db4f3e) · [#49128](https://github.com/pingdotgg/t3code/pull/49128) [21814036](https://github.com/pingdotgg/t3code/commit/218140360728f39a0b5075e5d2ee1ed785803f30)

- **自定义桌面和手机的会话行布局**（侧栏与导航）

  保留项目分组、置顶、历史和子任务在侧栏的现有显示方式。上游允许用户重排会话行各元素。

  **重看条件**　要让用户自定义行内容时，对照现有分组、头像、配额与子任务层级。 [#42576](https://github.com/pingdotgg/t3code/pull/42576) [3952ee33](https://github.com/pingdotgg/t3code/commit/3952ee33ec518cf822dbe1b111f9272808692a87)

- **会话行叠放历次使用的 Provider 图标**（侧栏与导航）

  保留当前会话行的 Provider 标识和子任务层级。上游把同一会话以前用过的 Provider 也叠放在行内。

  **重看条件**　需要从侧栏直接辨别会话的模型切换历史时，重新比较图标占用与层级识别。 [#44794](https://github.com/pingdotgg/t3code/pull/44794) [df2cbe39](https://github.com/pingdotgg/t3code/commit/df2cbe39616c51c8b41c776edbec3bd59c3e3dea)

- **工作流运行列表中的问题分类计数**（工作流）

  筛选框下方直接显示各类待答问题的数量。官方只在打开筛选框时展示分项。

  **重看条件**　调整运行列表密度或问题处理流程时，决定是否收起常驻汇总。 [#46659](https://github.com/pingdotgg/t3code/pull/46659) [e9ca942f](https://github.com/pingdotgg/t3code/commit/e9ca942fec107817f859784b790725ad711f605d)

- **将运行详情迁至可调整宽度的右栏标签页**（工作流）

  详情在 Workflows 页内打开。上游改用共享右栏，同时增加首次重开、隐藏后恢复、标签菜单保留、关闭后焦点返回和重开关闭标签等操作。

  **重看条件**　决定让工作流与其他工具共用右栏时，连同关闭、重开和焦点恢复一起验收。 [#46644](https://github.com/pingdotgg/t3code/pull/46644) [36983d65](https://github.com/pingdotgg/t3code/commit/36983d658ea3e22270a88a1c0d566db84d40d7a7) · [#46764](https://github.com/pingdotgg/t3code/pull/46764) [00eae4b8](https://github.com/pingdotgg/t3code/commit/00eae4b899f99541a3cadb8aa7e06f0db8465f73) · [#46766](https://github.com/pingdotgg/t3code/pull/46766) [dec756c4](https://github.com/pingdotgg/t3code/commit/dec756c46016a012e8991e6f0a2d1cf4dedd21cb) · [#46777](https://github.com/pingdotgg/t3code/pull/46777) [33ce5713](https://github.com/pingdotgg/t3code/commit/33ce5713b461f14893a054414e8bc5cdc10c6955) · [#46779](https://github.com/pingdotgg/t3code/pull/46779) [a989ee85](https://github.com/pingdotgg/t3code/commit/a989ee859b65e5cf8008ce84e1981f36ca98e517) · [#46786](https://github.com/pingdotgg/t3code/pull/46786) [5c42b2ef](https://github.com/pingdotgg/t3code/commit/5c42b2efe229fe9431104a94716f03deeca6a0db)

- **手机模型选择器增加可折叠的收藏分组**（移动端）

  手机已有收藏和「仅显示收藏」筛选。旧审查保留这套入口，上游新增的是列表顶部可折叠的独立收藏分组。

  **重看条件**　调整手机模型选择和收藏入口时，核对折叠状态与现有账号、模型选择。 [#45505](https://github.com/pingdotgg/t3code/pull/45505) [d43f7db4](https://github.com/pingdotgg/t3code/commit/d43f7db4281dd35e4bc86aca27d0e2f5dba3a514)

- **清理已删除会话留下的 Provider 事件日志**（存储与清理）

  旧审查保留现有磁盘日志保留范围，上游会把已删会话的 Provider 事件日志也纳入旧日志清理。

  **重看条件**　调整日志保留期限或磁盘清理范围时，核对删除会话后的日志与诊断需求。 [#45058](https://github.com/pingdotgg/t3code/pull/45058) [9bffdc6c](https://github.com/pingdotgg/t3code/commit/9bffdc6c5c5478c03131a23819aa2dbc9c0c5055)

- **匿名反馈关联到本机最近一次 Agent 失败**（发行与服务）

  本版保留本地反馈记录，关闭官方产品分析。旧审查暂留当前策略，上游的 MCP 失败归因及每机每日限频还需要额外记录与迁移。

  **重看条件**　决定启用匿名失败反馈时，先确定数据目的地、迁移序号和限频范围。 [#46222](https://github.com/pingdotgg/t3code/pull/46222) [257baaaf](https://github.com/pingdotgg/t3code/commit/257baaafe5db87cf74baf451b337359f66e16c6e)

- **服务异常退出时结束它启动的命令**（开发工具）

  保留开发服务跨宿主退出继续运行的既有策略。上游给启动命令增加父进程退出后的清理；Codex 专属的 Linux unit 另有决定。

  **重看条件**　需要在服务崩溃后回收通用子进程时，用短命令与长期开发服务器分别验收。 [#45965](https://github.com/pingdotgg/t3code/pull/45965) [b7635d25](https://github.com/pingdotgg/t3code/commit/b7635d253c9debd3280bc905fa770894edc01282)

- **多个仓库的任务目录参加“已合并或无改动”清理**（Git 与工作树）

  当前任务目录按闲置、收尾或删除规则处理。官方新增按主仓和各附属 checkout 的提交状态删除整个任务目录，启用既有规则的用户会有更多目录被清走。

  **重看条件**　决定是否扩大自动删除范围，再用含未推送提交、分叉远端和正在运行的会话做保留测试。 [#47898](https://github.com/pingdotgg/t3code/pull/47898) [9a46fb5e](https://github.com/pingdotgg/t3code/commit/9a46fb5e67f31d1ede72219b696789633881deaf)

- **将系统级 Antigravity MCP 配置带进独立配置目录**（Provider 与 MCP）

  本版区分账号和独立 Provider 实例。官方会把 ~/.gemini/config/mcp_config.json 链入独立目录，原来只配在用户全局的工具也可能出现在该实例里。

  **重看条件**　确定全局工具应对哪些账号和委派任务可见，再验证清除或替换配置的行为。 [#47994](https://github.com/pingdotgg/t3code/pull/47994) [300daeb7](https://github.com/pingdotgg/t3code/commit/300daeb7f391f3405e6c9c82abfb44ee1e30f285)

- **iOS 输入框横拖选择文字**（移动端）

  输入框已有焦点时，横拖会优先选字，并改变同一区域的返回手势。

  **重看条件**　确定文字选区与系统返回手势的优先级后，在窄屏实测。 [#44048](https://github.com/pingdotgg/t3code/pull/44048) [bcf08fe2](https://github.com/pingdotgg/t3code/commit/bcf08fe20e24cdaae79e3b1c39fa83e27ec11c3e)

- **iPhone 滚动聊天记录时收起键盘**（移动端）

  采用官方行为后，开始拖动列表会收键盘，边看上文边打字的操作也会改变。

  **重看条件**　确定键盘应保持还是收起，并在实际设备测试输入、滚动与恢复焦点。 [#47170](https://github.com/pingdotgg/t3code/pull/47170) [30d67b1c](https://github.com/pingdotgg/t3code/commit/30d67b1c95e11b93dad0ffc2210adb72197ac67b)

- **运行中的 Agent 在手机清单里置前**（移动端）

  会改变现有 Agent 清单的排序和每一项的位置。

  **重看条件**　决定是否优先展示活动 Agent，再检查运行状态变化时的列表定位。 [#47690](https://github.com/pingdotgg/t3code/pull/47690) [c383a39e](https://github.com/pingdotgg/t3code/commit/c383a39e60b07e6b17ea2c819ca48fadd399e0cc)

- **窄栏和差异评论中 Escape 的优先级**（快捷键与面板）

  这两项涉及中断当前轮、关闭窄面板和取消正在编辑的评论。需要在 fork 的全局快捷键和面板处理器上统一三种操作的顺序。

  **重看条件**　确定优先级，实际验证正在生成、编辑评论和普通浏览三种状态。 [#47846](https://github.com/pingdotgg/t3code/pull/47846) [ba712c21](https://github.com/pingdotgg/t3code/commit/ba712c218695702a4d2c9689d9a3bbce3152a7a8) · [#48148](https://github.com/pingdotgg/t3code/pull/48148) [ee25688e](https://github.com/pingdotgg/t3code/commit/ee25688e260cb1c086f6c831e8eb2745292c7524)

- **“恢复本机默认设置”的作用范围**（设置与外观）

  官方重置侧栏行布局、会话详情或字体平滑，并调整提醒选项排序是否算修改。fork 有自己的紧凑侧栏和详情设置，重置会改变用户已经保存的选项。

  **重看条件**　逐项决定哪些本机偏好归入重置，以及哪些排序要保留。 [#47764](https://github.com/pingdotgg/t3code/pull/47764) [d771f9f2](https://github.com/pingdotgg/t3code/commit/d771f9f20142ed00a4ecee5451e9745939e4aafd) · [#47853](https://github.com/pingdotgg/t3code/pull/47853) [6b94e866](https://github.com/pingdotgg/t3code/commit/6b94e86631389575dec8f5115849fc6641a67fe6) · [#47970](https://github.com/pingdotgg/t3code/pull/47970) [6b12843c](https://github.com/pingdotgg/t3code/commit/6b12843cbe5cb98b21d3ba17e9dcb93adba1e481)

- **一键更新时重新拉取服务器最新版本**（发布与服务）

  官方会发现并更新到比界面上次检查更晚的服务器版。私有分发沿用自己的安装、版本确认和服务地址。

  **重看条件**　确认私有发布渠道和重启时机，再用私有版本源验收。 [#47141](https://github.com/pingdotgg/t3code/pull/47141) [e59f9db9](https://github.com/pingdotgg/t3code/commit/e59f9db9838fe0ad61d22d8e73fdfaf53f67ba5b)

- **简体中文会话、暂缓和收尾术语**（翻译）

  官方编辑了移动端 81 条、Web 83 条中文文案，包括“已收尾”改成“已搞定”，“暂缓”改成“稍后处理”，“运行中”改成“工作中”。整批套用会改变 fork 的状态名称。

  **重看条件**　确定两端共用的术语表后按英文原文逐条映射，保留私有文案。 [#48331](https://github.com/pingdotgg/t3code/pull/48331) [420a6807](https://github.com/pingdotgg/t3code/commit/420a68070b1c4ba05c8bdb5fc2a832278285ffdc)

- **合并手机与网页会话行布局并隐藏导航项**（侧栏与导航）

  新布局与叉仓的 Bot 导航、会话状态环及 Duo 布局共享入口。

  **重看条件**　在两种移动布局和网页逐项对照入口与可达性。 [#49113](https://github.com/pingdotgg/t3code/pull/49113) [61524cc8](https://github.com/pingdotgg/t3code/commit/61524cc81b871e582ac2194c7ce388e6beb52de5) · [#48707](https://github.com/pingdotgg/t3code/pull/48707) [bce7294f](https://github.com/pingdotgg/t3code/commit/bce7294f7bfa82e821ba701169e6eee934c363aa) · [#45136](https://github.com/pingdotgg/t3code/pull/45136) [e8112509](https://github.com/pingdotgg/t3code/commit/e8112509ad3a64f58051ac8d1e895b024bf47400) · [#45139](https://github.com/pingdotgg/t3code/pull/45139) [1fb06d14](https://github.com/pingdotgg/t3code/commit/1fb06d14cc3e3b53fef3f9cd557cc7f4eece3bad) · [#48717](https://github.com/pingdotgg/t3code/pull/48717) [314b0136](https://github.com/pingdotgg/t3code/commit/314b0136731c5355bee60e0477606311c2d14040)

- **向各代理提供 T3 账户管理的 MCP 服务器**（代理与 MCP）

  会改变凭据与 MCP 工具对不同代理实例的可见范围。

  **重看条件**　先确定哪些账号和实例共享，每条授权连接单独验证。 [#47943](https://github.com/pingdotgg/t3code/pull/47943) [85329246](https://github.com/pingdotgg/t3code/commit/8532924644352bc128d5c96e75868d74f66e2353) · [#47948](https://github.com/pingdotgg/t3code/pull/47948) [be12c408](https://github.com/pingdotgg/t3code/commit/be12c40832a271b32f7a47eb77cf4db6e6ae74d3) · [#49516](https://github.com/pingdotgg/t3code/pull/49516) [46ae2790](https://github.com/pingdotgg/t3code/commit/46ae2790204b28b104c376e39417b67620cbfd1e)

## 已合入一部分（44）

- **输入框用上箭头跨页回看提示词**（输入与草稿）

  已能查询更早一页的提示词。光标在首行中部或末尾时，第一次按上箭头先到行首，下一次再取记录；上游在最早已加载提示的首行直接跨页。

  **重看条件**　变更输入框导航时，比较首行行首、行中、行末，以及历史翻页边界。 [#47465](https://github.com/pingdotgg/t3code/pull/47465) [8f6990c0](https://github.com/pingdotgg/t3code/commit/8f6990c03d6b8f9fc79b4d3f8e99c0cfc532507b)

- **将草稿和临时附件带到新项目**（输入与草稿）

  已增加「将当前草稿移到本地文件夹」，项目更新晚到也能保留待移动的草稿。普通「添加项目 → 本地文件夹」仍新开草稿，原稿留在原项目。

  **重看条件**　调整添加项目默认动作时，用含临时附件的原稿验证自动带走与显式移动的差别。 [#47278](https://github.com/pingdotgg/t3code/pull/47278) [d5e6c77b](https://github.com/pingdotgg/t3code/commit/d5e6c77bddf9a80e468b473cf7be0e66039b19d3)

- **输入行内代码时暂停文件等上下文补全**（输入与草稿）

  手机已按 Markdown 语法树屏蔽行内代码与围栏内的补全。Web 触发补全仍检查块级 code 属性，行内 code 判定用于粘贴路径。

  **重看条件**　修改 Web 补全时，在行内代码、围栏和普通正文中分别输入触发符，并对照手机。 [#46750](https://github.com/pingdotgg/t3code/pull/46750) [77d0753f](https://github.com/pingdotgg/t3code/commit/77d0753fd020d90b4f08645446ca9e07072f659c)

- **项目文件夹的历史会话分批显示**（侧栏与导航）

  本版按自己的置顶、活跃与历史分组展示，历史会话每次再展开十条。上游在简洁文件夹行里默认列六条并提供展开与收起。

  **重看条件**　调整项目历史导航时，比较六条与十条的首屏、折叠和置顶分组体验。 [#43598](https://github.com/pingdotgg/t3code/pull/43598) [270fb2a6](https://github.com/pingdotgg/t3code/commit/270fb2a654f8ff1186d6a83e4b987fe9f6cad38c)

- **ODT 加粗或斜体中的局部文字恢复常规样式**（文件与预览）

  解析器已识别常规字重和正体，并生成对应标记。最终文档预览没有上游配套的恢复字重和字形规则，生成标记仍不足以保证显示效果。

  **重看条件**　修改 ODT 预览时，在渲染后的文档内检查粗体内的常规字重和斜体内的正体。 [#46724](https://github.com/pingdotgg/t3code/pull/46724) [78c77a3b](https://github.com/pingdotgg/t3code/commit/78c77a3b55637d2df9993c89170eb20c6adb6a94) · [#46761](https://github.com/pingdotgg/t3code/pull/46761) [b2e8e161](https://github.com/pingdotgg/t3code/commit/b2e8e1613a5361abcd9bee9c308ff4f0f94f6963)

- **桌面浏览器截图和录屏附到来源会话**（文件与预览）

  已接入截图、录屏附到来源草稿，并保留复制图片、复制路径和在 Finder 中显示。官方在加入附件入口时一并移除了截图通知里的复制图片。

  **重看条件**　修改截图通知操作时，再决定是否移除独立的复制图片入口。 [#46418](https://github.com/pingdotgg/t3code/pull/46418) [9c711703](https://github.com/pingdotgg/t3code/commit/9c71170305327a8e71a42b3381b1da942454636b)

- **移动端富文本库升级与混合选区复制**（移动端）

  保留富文本库 .19，已接入兼容的剪贴板修复。混合选区按链接分别处理普通标签，关联上下文能立即粘贴。上游 .20 按整块应用复制规则并异步补充上下文。

  **重看条件**　再升级富文本库时，在 iOS 和 Android 检查混合链接、Markdown 与上下文引用的首次粘贴。 [#46892](https://github.com/pingdotgg/t3code/pull/46892) [f96d66df](https://github.com/pingdotgg/t3code/commit/f96d66dfdbf886a48a516a9eabe18deef3ac6e8b)

- **恢复和 fork Codex 会话的推理强度**（Provider 与会话）

  已验证显式恢复与 fork 都传递所选推理强度。本版仍沿用原有的首轮加载流程；上游在已卸载线程上启动首轮时的专用重新加载路径需要单独复核。

  **重看条件**　用从进程中卸载但仍有未完成请求的线程验证首轮重试，确保保留强度和授权。 [#47811](https://github.com/pingdotgg/t3code/pull/47811) [33369749](https://github.com/pingdotgg/t3code/commit/33369749ea81d5e87c98339aeb9bf9b57def2bdf)

- **通过日语标题搜索版本控制设置**（侧栏与导航）

  本仓对应的功能代码已移植。官方的`settingsSearch.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#48413](https://github.com/pingdotgg/t3code/pull/48413) [a94df7ee](https://github.com/pingdotgg/t3code/commit/a94df7ee9125c3e9335875af8591ffe4535a2553)

- **缩短标签时保留完整文字组合**（客户端与服务）

  本仓对应的功能代码已移植。官方的`middle-truncate.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#47882](https://github.com/pingdotgg/t3code/pull/47882) [66526def](https://github.com/pingdotgg/t3code/commit/66526def86ff720a1e7f845b339a78931e0830e3)

- **通过法语标题搜索语音清理设置**（侧栏与导航）

  本仓对应的功能代码已移植。官方的`settingsSearch.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#48607](https://github.com/pingdotgg/t3code/pull/48607) [d1ca5ac3](https://github.com/pingdotgg/t3code/commit/d1ca5ac3b18d6e54bf6f7b382e0275d986025cc0)

- **PR 筛选匹配作者与标签的等价重音**（工作流）

  本仓对应的功能代码已移植。官方的`runtimeLayer.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48614](https://github.com/pingdotgg/t3code/pull/48614) [3c7d7f8e](https://github.com/pingdotgg/t3code/commit/3c7d7f8e61a1b6cf259fb3e263d57bdbed396553)

- **取消初始化时关闭正在启动的终端**（终端）

  本仓对应的功能代码已移植。官方的`Manager.startup.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　用真实终端验证启动、输入、关闭与第二客户端订阅。 [#48793](https://github.com/pingdotgg/t3code/pull/48793) [7a336afa](https://github.com/pingdotgg/t3code/commit/7a336afa08def843883571db6ccbe3b5298f04ca)

- **嵌套 HTML 链接之后的文件路径可点击**（文本与链接）

  本仓对应的功能代码已移植。官方的`markdownPipeline.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#48796](https://github.com/pingdotgg/t3code/pull/48796) [0f995c7f](https://github.com/pingdotgg/t3code/commit/0f995c7f714037b9edb713cf2f3fe6173279e139)

- **再次打开过滤器时保留其他主机**（工单与 PR）

  本仓对应的功能代码已移植。官方的`PullRequestsColumn.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48833](https://github.com/pingdotgg/t3code/pull/48833) [fc171536](https://github.com/pingdotgg/t3code/commit/fc171536e42aba6dd6179a87fa854772adff168e)

- **正确解释外部工单系统的仓库错误**（Git 与工作树）

  本仓对应的功能代码已移植。官方的`ForgejoIssueTracker.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#48871](https://github.com/pingdotgg/t3code/pull/48871) [7430b43b](https://github.com/pingdotgg/t3code/commit/7430b43b2df23f96412c8c5cee8133b9e9164d13)

- **面板尺寸变化后保留输入光标位置**（客户端与服务）

  本仓对应的功能代码已移植。官方的`preserveReadingPosition.browser.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#48869](https://github.com/pingdotgg/t3code/pull/48869) [207cba75](https://github.com/pingdotgg/t3code/commit/207cba75ca17c9a938405944544039fd1a4993fe)

- **查找混合大小写的 Windows 可执行文件**（客户端与服务）

  本仓对应的功能代码已移植。官方的`shell.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#48870](https://github.com/pingdotgg/t3code/pull/48870) [66b4d681](https://github.com/pingdotgg/t3code/commit/66b4d681b6831ca5efe458327a266e28d0ea98f5)

- **会话报告模型后更新原生子代理信息**（Provider 与会话）

  本仓对应的功能代码已移植。官方的`AntigravityAdapterV2.test.ts`、`AntigravityChildWork.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#48952](https://github.com/pingdotgg/t3code/pull/48952) [d0799705](https://github.com/pingdotgg/t3code/commit/d0799705f949dcac194725c1c4e684d55aa42fa1)

- **简易主题设置拒绝无效颜色**（界面与设置）

  本仓对应的功能代码已移植。官方的`ThemeEditorPanel.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在实际设置页验证保存、旧服务器的反馈和键盘操作。 [#48977](https://github.com/pingdotgg/t3code/pull/48977) [6d5aac69](https://github.com/pingdotgg/t3code/commit/6d5aac6960a210328359f5975c372a979416a047)

- **兼容大小写敏感目录中带括号的 Windows 启动器**（客户端与服务）

  本仓对应的功能代码已移植。官方的`shell.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49037](https://github.com/pingdotgg/t3code/pull/49037) [1876a9ee](https://github.com/pingdotgg/t3code/commit/1876a9ee92e8679f32ebd8726d21f543dfe72f35)

- **斜向移动指针时保持子菜单和悬浮卡片**（客户端与服务）

  本仓对应的功能代码已移植。官方的`QueuedRunsControl.browser.test.tsx`、`contextMenuFallback.keyboard.browser.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49106](https://github.com/pingdotgg/t3code/pull/49106) [8182e530](https://github.com/pingdotgg/t3code/commit/8182e5301c048a937dae2e8832d87071731381e6)

- **浏览器返回时收起已清空的工单详情**（工单与 PR）

  本仓对应的功能代码已移植。官方的`IssuesPage.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#49215](https://github.com/pingdotgg/t3code/pull/49215) [eeb9fe2e](https://github.com/pingdotgg/t3code/commit/eeb9fe2e8153bc3983bb91166c65aa6f1045caff)

- **折叠以回车符换行的长计划**（客户端与服务）

  本仓对应的功能代码已移植。官方的`ProposedPlanCard.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49249](https://github.com/pingdotgg/t3code/pull/49249) [5b639a69](https://github.com/pingdotgg/t3code/commit/5b639a69fcf8684f4d1ef824bbbd3e72159adf3b)

- **校验 Pi 工作区编辑及不支持的计划模式**（Provider 与会话）

  本仓对应的功能代码已移植。官方的`providers-pi.md`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49258](https://github.com/pingdotgg/t3code/pull/49258) [b2f1868f](https://github.com/pingdotgg/t3code/commit/b2f1868feffe382122865973c33a36ada81942e5)

- **本机图片的 HTML 工具访问权限**（文件与预览）

  本仓对应的功能代码已移植。官方的`html-renders.md`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49265](https://github.com/pingdotgg/t3code/pull/49265) [6e29bdfc](https://github.com/pingdotgg/t3code/commit/6e29bdfca3dac9f510302427c4baeceba63e4588)

- **提交工单标题后回到编辑按钮**（工单与 PR）

  本仓对应的功能代码已移植。官方的`IssueDetailPanel.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48103](https://github.com/pingdotgg/t3code/pull/48103) [3ce85a8c](https://github.com/pingdotgg/t3code/commit/3ce85a8c3d30650f235700be388ba01d1937388a)

- **复制多行标题后仍保留同一标题**（文本与链接）

  本仓对应的功能代码已移植。官方的`markdown-clipboard.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#49263](https://github.com/pingdotgg/t3code/pull/49263) [3f6371bc](https://github.com/pingdotgg/t3code/commit/3f6371bcea0a58f7c1986b1113061fddf4f7599d)

- **比较分支的希腊语名称搜索**（计划任务）

  本仓对应的功能代码已移植。本次适配当前客户端，官方的独立试验客户端或发布目录另行维护。

  **重看条件**　用隔离调度器比较运行中断或重启前后的派发次数与保存记录。 [#49260](https://github.com/pingdotgg/t3code/pull/49260) [ca8fd208](https://github.com/pingdotgg/t3code/commit/ca8fd208f15da875c07bc36058b4d36ede9f12db)

- **按机器配对、建立连接及预览 SVG 附件**（文件与预览）

  本仓对应的功能代码已移植。官方的`EnvironmentsMap.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#46604](https://github.com/pingdotgg/t3code/pull/46604) [3ab00e2e](https://github.com/pingdotgg/t3code/commit/3ab00e2eb371b7ed24f0943a0060119d9e13d362)

- **提交链接避免误判普通文件名和 UUID**（Git 与工作树）

  本仓对应的功能代码已移植。官方的`referenceAutolinks.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49329](https://github.com/pingdotgg/t3code/pull/49329) [5a0ef1a8](https://github.com/pingdotgg/t3code/commit/5a0ef1a848f9ce12c8d3a86b16f5bfa98c358799)

- **表格选区用快捷键跨越合并单元格**（文件与预览）

  本仓对应的功能代码已移植。官方的`sheet-cells.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49316](https://github.com/pingdotgg/t3code/pull/49316) [1e1e2f9a](https://github.com/pingdotgg/t3code/commit/1e1e2f9a5a91e5bf85ab90e5308396b90ea30a28)

- **选择问题选项时保留自定义答案的附件**（会话生命周期）

  本仓对应的功能代码已移植。官方的`thread-task-permissions.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49355](https://github.com/pingdotgg/t3code/pull/49355) [6c6ff76a](https://github.com/pingdotgg/t3code/commit/6c6ff76a6746c29c374a6d47a43c99ffc186022c)

- **隐藏技能时同步隐藏 Claude 的技能命令**（Provider 与会话）

  本仓对应的功能代码已移植。官方的`providerSkills.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49382](https://github.com/pingdotgg/t3code/pull/49382) [0ac6e29b](https://github.com/pingdotgg/t3code/commit/0ac6e29b503ebbb96b3be2fba763e0fd1699b6bb)

- **取消创建项目时清理新建目录**（客户端与服务）

  本仓对应的功能代码已移植。官方的`ManagedProjectFolders.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49391](https://github.com/pingdotgg/t3code/pull/49391) [edcdc5e9](https://github.com/pingdotgg/t3code/commit/edcdc5e959a4a038923ecd6378502624ded7f85e)

- **Claude 会话清屏后保留任务列表**（Provider 与会话）

  本仓对应的功能代码已移植。官方的`ClaudeAdapterV2.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49420](https://github.com/pingdotgg/t3code/pull/49420) [f276ed3a](https://github.com/pingdotgg/t3code/commit/f276ed3af38924876587be83ac3287cb7be5206a)

- **停止委派任务时限制读取的运行记录**（会话生命周期）

  本仓对应的功能代码已移植。官方的`Orchestrator.control-reads.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49375](https://github.com/pingdotgg/t3code/pull/49375) [7dc50dc0](https://github.com/pingdotgg/t3code/commit/7dc50dc099dcb112dcc296f530a186c8053a759a)

- **聊天栏宽度变化后保留阅读位置**（会话生命周期）

  本仓对应的功能代码已移植。官方的`thread-feed-scroll-position.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49434](https://github.com/pingdotgg/t3code/pull/49434) [d7e2aff8](https://github.com/pingdotgg/t3code/commit/d7e2aff88d4687d9baa0b5439410a1adb7950b6a)

- **大于缓存上限的图标也能更新项目显示**（客户端与服务）

  本仓对应的功能代码已移植。官方的`projectFaviconCache.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49436](https://github.com/pingdotgg/t3code/pull/49436) [5ba0e7a9](https://github.com/pingdotgg/t3code/commit/5ba0e7a909f81dcff6693f75d1ebe4494aade78b)

- **后台命令晚完成时刷新文件预览**（会话生命周期）

  本仓对应的功能代码已移植。官方的`threadDetail.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49458](https://github.com/pingdotgg/t3code/pull/49458) [04e8681f](https://github.com/pingdotgg/t3code/commit/04e8681f21ca0f8acd20e8edf5207bd14a061b41)

- **工作流编辑器保存时正确处理修饰键**（工作流）

  本仓对应的功能代码已移植。官方的`WorkflowDefinitionEditor.logic.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49506](https://github.com/pingdotgg/t3code/pull/49506) [8ab94127](https://github.com/pingdotgg/t3code/commit/8ab94127204af1074822a783ae2a5a00cba7469e)

- **检出过程中连接也可取得最新 Git 状态**（Git 与工作树）

  本仓对应的功能代码已移植。官方的`VcsStatusBroadcaster.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49526](https://github.com/pingdotgg/t3code/pull/49526) [6903ffa4](https://github.com/pingdotgg/t3code/commit/6903ffa43c74777ae9e44071ea84a282c379ef3d)

- **选择问题选项时保留仅含图片的草稿**（会话生命周期）

  本仓对应的功能代码已移植。官方的`thread-task-permissions.test.ts`、`use-composer-drafts.test.ts`、`ComposerPendingUserInputPanel.browser.test.tsx`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49517](https://github.com/pingdotgg/t3code/pull/49517) [e7a61076](https://github.com/pingdotgg/t3code/commit/e7a610766fd8f8d3b8a94406bc4649dc343304a9)

- **代理步骤无需等待工单系统即可启动**（工作流）

  本仓对应的功能代码已移植。官方的`runtimeLayer.test.ts`与现有验证或文档结构不同，仍有部分内容待适配。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49582](https://github.com/pingdotgg/t3code/pull/49582) [0432c3e7](https://github.com/pingdotgg/t3code/commit/0432c3e7fcdccfa94b9b04f3ad3310eebdddca63)

## 暂缓（16）

- **升级 Cursor SDK 与对应平台补丁**（Agent 与模型）

  fork 将 SDK、平台包和本地补丁固定在 1.5.0。上游先升至 1.5.2，再升至 1.5.3。

  **重看条件**　单独升级 SDK 时，验证各平台包选择、补丁和既有会话恢复。 [#44768](https://github.com/pingdotgg/t3code/pull/44768) [a7484fbd](https://github.com/pingdotgg/t3code/commit/a7484fbd519528b268dc750caa00b7c9d11529c1) · [#46595](https://github.com/pingdotgg/t3code/pull/46595) [a269a674](https://github.com/pingdotgg/t3code/commit/a269a674183c391f2776763d73bfad4e948ede55)

- **升级 General Translation 并迁移翻译键**（翻译与构建）

  Web 和移动端仍用 v11 的调用方式、补丁和本地翻译目录。上游 v12 更换调用语法、哈希键及生成工具，自有中文文案也需要迁移。

  **重看条件**　能为自有翻译键建立映射并在桌面、Web、移动端验证生成结果时，单独升级。 [#46460](https://github.com/pingdotgg/t3code/pull/46460) [b4b58d23](https://github.com/pingdotgg/t3code/commit/b4b58d231cb14c83ce12820c5475546d6db13d4e)

- **Effect 4.2 与本版进程、SQLite 补丁**（依赖与运行时）

  本版锁定 Effect 4.1.5，并带有自己的平台补丁。官方升级同时修改了 78 个文件，直接替换会改变进程启动和运行时边界。

  **重看条件**　在独立升级中重放本版补丁，验证 Windows 和 Linux 进程退出、SQLite 与打包。 [#47767](https://github.com/pingdotgg/t3code/pull/47767) [42dbf4de](https://github.com/pingdotgg/t3code/commit/42dbf4debc8947d47181098969f50ea622fa409d)

- **官方终端库、iOS 渲染引擎和长按删除**（移动端）

  涉及 WebAssembly、Android 原生库及 iOS XCFramework。iOS 从现有终端实现切换到底层库会影响按键、重复删除和渲染，单测不能验收整个替换。

  **重看条件**　设备访问可用后验证 iOS 与 Android 的选区、粘贴、长按删除、尺寸变化和各 ABI，再替换二进制。 [#47842](https://github.com/pingdotgg/t3code/pull/47842) [6d49f5ec](https://github.com/pingdotgg/t3code/commit/6d49f5ec95f402cc6b88980af924cdaf732140b8) · [#47914](https://github.com/pingdotgg/t3code/pull/47914) [08acacd3](https://github.com/pingdotgg/t3code/commit/08acacd321992e44731d4424fa267a3e787b6a3f) · [#46951](https://github.com/pingdotgg/t3code/pull/46951) [18884987](https://github.com/pingdotgg/t3code/commit/18884987f5152de4adc7cff4b2273f77f781bd4b)

- **行内数学解析失败时允许换行**（移动端）

  官方更新打包在富文本库 .20。本版保留 .19 的混合链接复制能力；比对确认修改前的四个数学渲染源文件与 .19 相同，可以单独移植。

  **重看条件**　把四个文件的差异回移到 .19，用 iOS 设备验证窄屏换行及复制链接。 [#44813](https://github.com/pingdotgg/t3code/pull/44813) [fda9e005](https://github.com/pingdotgg/t3code/commit/fda9e005ca0e816c070439e556db0b8a295b4344)

- **Android 后台进程退出后接收系统分享**（移动端）

  冷启动涉及原生 Intent 与 JS 接收时序，当前 T3 环境关闭 Agent 设备访问。

  **重看条件**　在 Android 上实际终止后台进程，再用系统分享发起冷启动并验证只接收一次。 [#47252](https://github.com/pingdotgg/t3code/pull/47252) [7c34669e](https://github.com/pingdotgg/t3code/commit/7c34669e94dd59cb22f2e2b1aeffa042d1b31687)

- **Android 将视频保存到相册**（移动端）

  涉及原生媒体保存、Android 权限和用户明确选择的目标；本轮无可操作 Android 设备。

  **重看条件**　用设备验证首次授权、拒绝、成功保存和原有分享入口。 [#47253](https://github.com/pingdotgg/t3code/pull/47253) [6a4651b2](https://github.com/pingdotgg/t3code/commit/6a4651b206788c3f21dafc7b950bcced57e05ee6)

- **裁剪服务器制品中的 WASM 与 musl 文件**（发布与服务）

  需要确认私有服务器归档在 WSL、Linux 和桌面内嵌运行时都能加载搜索组件。

  **重看条件**　用私有发布流程生成各架构归档并在对应系统启动后再裁剪。 [#46395](https://github.com/pingdotgg/t3code/pull/46395) [9d6d77ed](https://github.com/pingdotgg/t3code/commit/9d6d77edb5f7834e36575472272108c6fbe7e566)

- **对未变化的仓库复用上一轮检查点**（性能与编排）

  本版有独立的检查点索引和竞态保护。原补丁要求缺少的复制引用接口；误判“未变化”会影响以后回退时恢复的文件。

  **重看条件**　先用多个仓库覆盖已暂存、未暂存、未跟踪、忽略文件和晚到写入，逐文件验证回退，再比较首轮和后续耗时。 [#48231](https://github.com/pingdotgg/t3code/pull/48231) [59d84c03](https://github.com/pingdotgg/t3code/commit/59d84c03d6246a62afc5148c590b307b8ffd1560)

- **读取过长会话时提示如何继续**（代理与 MCP）

  分页协议支持读取后续内容。官方新增的代理提示尚待真实模型验证。

  **重看条件**　用截断的会话检查代理能按返回偏移接着读取，并覆盖消息和活动两种视图。 [#47602](https://github.com/pingdotgg/t3code/pull/47602) [758f73a7](https://github.com/pingdotgg/t3code/commit/758f73a7103c0efda3e9a4a333bde0c7a7119cce)

- **将非工具主题的反馈归入通用类别**（代理与 MCP）

  叉仓仍要求反馈主题属于支持的类别。新规则的真实模型评测因本机评测服务未运行而未完成。

  **重看条件**　恢复评测服务后运行 feedback-device-cli-subject，检查设备 CLI 报告归类与提交次数。 [#47721](https://github.com/pingdotgg/t3code/pull/47721) [b020481e](https://github.com/pingdotgg/t3code/commit/b020481e35c72c07183cec265dcde54e618e906a)

- **合并成功但读取状态失败时提示代理**（工单与 PR）

  合并后的状态读取仍可能返回错误。官方改动会扩展 MCP 返回结构，真实模型评测尚未完成。

  **重看条件**　运行 merge-done-state-unread，确认代理遇到回读失败时只查询状态。 [#47726](https://github.com/pingdotgg/t3code/pull/47726) [46b51ce6](https://github.com/pingdotgg/t3code/commit/46b51ce6d4a9bd276d92f0f91a07c1f4b0f53c16)

- **远程自动更新和回滚**（发布与打包）

  本仓使用独立的服务器和桌面发行渠道。

  **重看条件**　在自己的升级源对最新版、失败重试与回滚做完整演练。 [#48684](https://github.com/pingdotgg/t3code/pull/48684) [f8125c71](https://github.com/pingdotgg/t3code/commit/f8125c712f1ec9d9568fa97e10bca4b984ff787d) · [#48688](https://github.com/pingdotgg/t3code/pull/48688) [8380c712](https://github.com/pingdotgg/t3code/commit/8380c7121c496199bbc5aedfc830a6b3edf66954) · [#48687](https://github.com/pingdotgg/t3code/pull/48687) [84767997](https://github.com/pingdotgg/t3code/commit/84767997f07673f7572bf4c74b6a660ef8112100) · [#23956](https://github.com/pingdotgg/t3code/pull/23956) [8f704c65](https://github.com/pingdotgg/t3code/commit/8f704c6560f7f9a0f119531c89c10936c7774cc6) · [#49459](https://github.com/pingdotgg/t3code/pull/49459) [266d397f](https://github.com/pingdotgg/t3code/commit/266d397f0d5cadc6c02e6867f8108d8f62400339)

- **调整模型的操作说明和默认行为**（代理与 MCP）

  变更影响模型选工具、委派或生成 PR 文稿时的行为。

  **重看条件**　用对应真实模型评测比较现行与候选提示。 [#48739](https://github.com/pingdotgg/t3code/pull/48739) [8b882372](https://github.com/pingdotgg/t3code/commit/8b88237213be616d336712f800f3c2bfef7524e3) · [#48762](https://github.com/pingdotgg/t3code/pull/48762) [fe2261ae](https://github.com/pingdotgg/t3code/commit/fe2261aeb77bbd18346ad0118911cc340ea55860) · [#48777](https://github.com/pingdotgg/t3code/pull/48777) [30351f78](https://github.com/pingdotgg/t3code/commit/30351f789f4f0a6c6556eeb15ff1c950c32a83a1) · [#49008](https://github.com/pingdotgg/t3code/pull/49008) [915054b0](https://github.com/pingdotgg/t3code/commit/915054b0a277a70db3862b9398210f9baa065bc6) · [#49373](https://github.com/pingdotgg/t3code/pull/49373) [2fe9f932](https://github.com/pingdotgg/t3code/commit/2fe9f93296e63a7f20f6e2f44afa804960594d65)

- **连接后让模型区分委派任务与移动当前会话**（跨机器续做）

  实际交接入口和用户确认已验证。官方另行调整了链接成功后的模型提示，本机评测服务未响应，两个真实模型样本均未产生结果。

  **重看条件**　恢复评测服务后分别运行 linked-then-remote-task-delegates 和 linked-then-move-request-hands-off。 [#49075](https://github.com/pingdotgg/t3code/pull/49075) [91db08de](https://github.com/pingdotgg/t3code/commit/91db08de0877c551b1a4a8bd34498da05b8f3eb4)

- **官方删减测试及调整贡献评测**（测试与检查）

  批量移除测试会同时影响叉仓保留的功能和回归覆盖。

  **重看条件**　按测试文件核查私有功能依赖，逐份决定删除或保留。 [#49319](https://github.com/pingdotgg/t3code/pull/49319) [c4c0b716](https://github.com/pingdotgg/t3code/commit/c4c0b716c2e144c3f8a0ddedd4dbe8a0d19fd616) · [#49340](https://github.com/pingdotgg/t3code/pull/49340) [c5579fe5](https://github.com/pingdotgg/t3code/commit/c5579fe5d7c547f6100cf2e1473b7e19d69920d7)

## 历史记录待核对（567）

<details>
<summary>项目与工作目录（8）</summary>

- **编辑项目动作期间该动作被删除时阻止保存**（项目与工作目录）

  已核对 useProjectScriptSettings.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新项目动作设置时，让另一个客户端先删除正在编辑的动作。 [#46729](https://github.com/pingdotgg/t3code/pull/46729) [7a9d2131](https://github.com/pingdotgg/t3code/commit/7a9d2131fa45dd39da7f91ebd460fcb5efc6304a)

- **折叠手动输入的跟踪目录路径中的点段**（项目与工作目录）

  本版的 trackedFolders.logic.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整跟踪目录设置时，输入带点段的目录并与磁盘目标比对。 [#46756](https://github.com/pingdotgg/t3code/pull/46756) [5a6bb70d](https://github.com/pingdotgg/t3code/commit/5a6bb70d53fb811b6e2bbeda076cdc474aa2ab86)

- **规范化手输项目路径的点段和 POSIX 双斜杠前缀**（项目与工作目录）

  后续批次已处理以波浪号开头的路径。绝对路径、双斜杠和各入口的行为仍需单独核对。

  **重看条件**　改项目选择器时，对照普通绝对路径、双斜杠、点段及 Windows UNC。 [#46618](https://github.com/pingdotgg/t3code/pull/46618) [4eac693d](https://github.com/pingdotgg/t3code/commit/4eac693d828f0637bd1fbea3864c302cfcb8cdec) · [#46705](https://github.com/pingdotgg/t3code/pull/46705) [03e9365d](https://github.com/pingdotgg/t3code/commit/03e9365d37f4ca3bf90e73046b50dc63bc589345)

- **POSIX 项目路径含反斜杠时正确选择首个会话的工作区**（项目与工作目录）

  本版 projectSettings.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整项目路径解析时，在允许反斜杠的 POSIX 目录中新建首个会话。 [#46496](https://github.com/pingdotgg/t3code/pull/46496) [b16c455a](https://github.com/pingdotgg/t3code/commit/b16c455ab2930501df2fcca5f1cf422fdb94c606)

- **从指向文件系统根的 file URL 推导克隆目录**（项目与工作目录）

  本版 projects.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整克隆路径选择时，检查路径根和正常子目录对应的结果。 [#46552](https://github.com/pingdotgg/t3code/pull/46552) [ff548acc](https://github.com/pingdotgg/t3code/commit/ff548acc95e84ab990c634fffabc8bdf26bd340d)

- **命令行保留相对项目路径的前导空格**（项目与工作目录）

  本版的 project.ts 仍是这笔上游修改之前的版本。

  **重看条件**　选择实际以空格开头的相对目录。 [#44156](https://github.com/pingdotgg/t3code/pull/44156) [3074fc37](https://github.com/pingdotgg/t3code/commit/3074fc37dcee92d7bea4115e869a317461aad385)

- **在会话中添加动作时保留其他项目的快捷键**（项目与工作目录）

  本版在 useProjectScriptEditing.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在两个项目使用不同动作后改动其中之一。 [#44208](https://github.com/pingdotgg/t3code/pull/44208) [2e90f754](https://github.com/pingdotgg/t3code/commit/2e90f754137f78dcaa06deb750bb5686a5dc81dc)

- **长按 Enter 添加目录时保留新草稿的目标项目**（项目与工作目录）

  本版将新建草稿与明确移动已有草稿分成两个入口，添加项目的异步视图结构不同。

  **重看条件**　在两个入口分别长按 Enter，并验证既有草稿与附件没有换错项目。 [#48062](https://github.com/pingdotgg/t3code/pull/48062) [dbc5fe70](https://github.com/pingdotgg/t3code/commit/dbc5fe708254f0f517ec8720c831e56e0e5cdca4)

</details>

<details>
<summary>Git 与工作树（32）</summary>

- **跳过一次读取后及时刷新 Changes 面板**（Git 与工作树）

  本版的 useLiveRefresh.ts 仍是这笔上游修改之前的版本。

  **重看条件**　修改差异刷新节流时，先跳过读取再立刻修改文件。 [#46685](https://github.com/pingdotgg/t3code/pull/46685) [72d1b522](https://github.com/pingdotgg/t3code/commit/72d1b5227a06ffe1b9d1d54008df87d666f51a4a)

- **从 Git 菜单提交或文件集合变化后刷新未提交列表**（Git 与工作树）

  本版后续已有按文件变化刷新 Changes 的修复；本项还涉及 Git 菜单触发的未提交文件列表和同数异名的变更。

  **重看条件**　修改差异刷新时，分别验证提交完成与文件更替但行数相同的情形。 [#46714](https://github.com/pingdotgg/t3code/pull/46714) [96d2a89d](https://github.com/pingdotgg/t3code/commit/96d2a89d0a5d9ff4c0b4fa7070b2a85c459bd790) · [#46828](https://github.com/pingdotgg/t3code/pull/46828) [59407901](https://github.com/pingdotgg/t3code/commit/5940790129e68dbbf947cc05910dd16f7eaab398)

- **截短提交文案或会话标题时保留完整组合字符**（Git 与工作树）

  已核对 thread.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整文本长度限制时，以双单元元音符号及连接 emoji 验证提交文本和会话标题。 [#46350](https://github.com/pingdotgg/t3code/pull/46350) [f9ebc3ed](https://github.com/pingdotgg/t3code/commit/f9ebc3ed29619dec6726d2063b6a6b246711df94) · [#46545](https://github.com/pingdotgg/t3code/pull/46545) [286cd6d7](https://github.com/pingdotgg/t3code/commit/286cd6d7eecc4a02cf4108106ffd5abc6cb41dbf)

- **多仓库项目的委派工作树继承父会话仓库及分支**（Git 与工作树）

  本版的 WorktreeMcpService.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改委派目录时，用只选择部分仓库的父任务核对子任务的仓库集与分支。 [#46654](https://github.com/pingdotgg/t3code/pull/46654) [f174ae4e](https://github.com/pingdotgg/t3code/commit/f174ae4e9e43deb99e9a25008d84eca69e193cd1)

- **搜索较长但合法的 Git 引用名**（Git 与工作树）

  已核对 git.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整分支搜索长度限制时，在协议和客户端检索同一长引用。 [#46550](https://github.com/pingdotgg/t3code/pull/46550) [65dc8c26](https://github.com/pingdotgg/t3code/commit/65dc8c26aaea24241f4f2a25db4055d70ce7d22c)

- **键盘选择或新建分支后清空分支搜索词**（Git 与工作树）

  部分关闭分支菜单的入口仍直接改开关状态。各入口是否都清空搜索词需要复核。

  **重看条件**　修改分支选择器时，用 Enter 选择和创建后分别重开菜单。 [#46402](https://github.com/pingdotgg/t3code/pull/46402) [b8008aae](https://github.com/pingdotgg/t3code/commit/b8008aae5eb54c246c7f57902367f24582826d70)

- **在差异基线选择器按 Enter 选中首个匹配项**（Git 与工作树）

  本版 DiffPanel.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动基线选择器键盘操作时，输入只匹配一个和多个 ref 的查询。 [#46400](https://github.com/pingdotgg/t3code/pull/46400) [a213b7ec](https://github.com/pingdotgg/t3code/commit/a213b7eccea2fde6f208b8ad9cf1fa104d410134)

- **识别用托管平台名作为 Git insteadOf 缩写的仓库**（Git 与工作树）

  本版 RepositoryIdentityResolver.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整远端识别时，用配置过 URL 重写的仓库验证项目归属。 [#46349](https://github.com/pingdotgg/t3code/pull/46349) [fbf208c9](https://github.com/pingdotgg/t3code/commit/fbf208c9a9cda799ef780cca1d31e0dda068a2ac)

- **打开带 README 查询或片段的 GitHub 仓库链接**（Git 与工作树）

  本版的 promptLinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　从仓库介绍页复制链接后识别仓库。 [#45508](https://github.com/pingdotgg/t3code/pull/45508) [579b5f4a](https://github.com/pingdotgg/t3code/commit/579b5f4ae9214d6ca917062a02ef6fc3c4e54fa9)

- **清理已删除 ref 的摘要以刷新分支选择器**（Git 与工作树）

  本版在 vcs.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　从远端删除分支后重新拉取和打开列表。 [#45302](https://github.com/pingdotgg/t3code/pull/45302) [939693c3](https://github.com/pingdotgg/t3code/commit/939693c3fa017e5a69398846f7df3794a396b124)

- **POSIX 克隆目录名保留字面反斜杠**（Git 与工作树）

  本版的 projectClone.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用含反斜杠的合法名称建立目标目录。 [#46257](https://github.com/pingdotgg/t3code/pull/46257) [fa44980f](https://github.com/pingdotgg/t3code/commit/fa44980f6060f38eb5464ad907a32b55377b4f58)

- **分支名截短后尾段不以孤立的重音开始**（Git 与工作树）

  本版的 middle-truncate.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在 Web 上打开名称含组合重音的长分支。 [#45335](https://github.com/pingdotgg/t3code/pull/45335) [89f2e87a](https://github.com/pingdotgg/t3code/commit/89f2e87a8251c816b1ff00b0acb9dfc826083796)

- **识别无用户名且路径含空格的 Azure DevOps 地址**（Git 与工作树）

  本版的 sourceControl.ts 仍是这笔上游修改之前的版本。

  **重看条件**　比较同一仓库的几种合法远端写法。 [#44503](https://github.com/pingdotgg/t3code/pull/44503) [c203d933](https://github.com/pingdotgg/t3code/commit/c203d9331458ffd53a14cba317df0ce7b1fd53f2)

- **识别 Cursor Origin 仓库链接并显示定位错误**（Git 与工作树）

  本版在 OriginCli.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　用有效链接与不可解析的仓库链接分别检查。 [#44400](https://github.com/pingdotgg/t3code/pull/44400) [129c352f](https://github.com/pingdotgg/t3code/commit/129c352ff29ae5f4ae1bbc7264d87c0beda92d16)

- **初始设置识别名称含引号的 Git 远端**（Git 与工作树）

  本版的 git.ts 仍是这笔上游修改之前的版本。

  **重看条件**　对带引号的合法远端名称执行仓库发现。 [#44586](https://github.com/pingdotgg/t3code/pull/44586) [04fd5807](https://github.com/pingdotgg/t3code/commit/04fd5807d97a0f349790777889ed5f56fdc98fbd)

- **识别带前导斜杠的 SCP 风格远端仓库路径**（Git 与工作树）

  本版的 SourceControlProvider.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别用通用解析和 GitCafe 适配器定位同一合法仓库路径。 [#44007](https://github.com/pingdotgg/t3code/pull/44007) [3436f5fb](https://github.com/pingdotgg/t3code/commit/3436f5fbf5da0866568f2cbbb3a13a8940492f80) · [#44612](https://github.com/pingdotgg/t3code/pull/44612) [7ea8041e](https://github.com/pingdotgg/t3code/commit/7ea8041e6cbb87b95b415441823579fa16ea61a7)

- **收尾脚本成功后释放工作树中的终端**（Git 与工作树）

  本版的 ProjectSetupScriptRunner.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在临时工作树运行成功的收尾脚本并查看终端状态。 [#44351](https://github.com/pingdotgg/t3code/pull/44351) [c0425499](https://github.com/pingdotgg/t3code/commit/c04254995556a244b5dc3c2cd872d9d39703fa33)

- **创建检查点时避免逐个扫描未跟踪的嵌套仓库**（Git 与工作树）

  本版的 checkpointCaptureIndex.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在含多个嵌套 checkout 的项目中观察检查点工作量。 [#43744](https://github.com/pingdotgg/t3code/pull/43744) [d023407b](https://github.com/pingdotgg/t3code/commit/d023407be83f50b37493ea3dc5f33e109138ac8f)

- **切换 SSH 地址为 HTTPS 时保留路径标点**（Git 与工作树）

  本版的 cloneUrl.ts 仍是这笔上游修改之前的版本。

  **重看条件**　转换合法仓库路径并对照最终指向的远端。 [#43312](https://github.com/pingdotgg/t3code/pull/43312) [c6df9849](https://github.com/pingdotgg/t3code/commit/c6df984916017c3e0bc4423b23be57f91433f299)

- **为工作树容器检查 Git 最低版本**（Git 与工作树）

  本版的 worktreeContainer.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在 Git 2.36 前后核对容器创建与反馈。 [#43224](https://github.com/pingdotgg/t3code/pull/43224) [0ccd7a88](https://github.com/pingdotgg/t3code/commit/0ccd7a886ea9ef87a79f87daad01f3fd921be7a4)

- **工作树元数据与缓存保留路径里的空白**（Git 与工作树）

  本版的 worktreeRemoval.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用 Windows 路径元数据及实际含末尾空白的工作树核对识别和缓存命中。 [#43536](https://github.com/pingdotgg/t3code/pull/43536) [c2fcbd79](https://github.com/pingdotgg/t3code/commit/c2fcbd79523e0731a6d0ed354c3ec1e36713bb88) · [#43592](https://github.com/pingdotgg/t3code/pull/43592) [0894b42f](https://github.com/pingdotgg/t3code/commit/0894b42f111f9fdbfb6b5df1e32ce930ab213854)

- **分支切换时的推送计数和新分支提交**（Git 与工作树）

  本版发布操作绑定用户确认时的分支。此处还涉及计数所用的来源引用及新建分支的起点，需要与已有并发保护共同验证。

  **重看条件**　在推送前后切换分支、移动同名引用并保留其他暂存文件，分别比对计数和提交归属。 [#47553](https://github.com/pingdotgg/t3code/pull/47553) [267d1b3d](https://github.com/pingdotgg/t3code/commit/267d1b3d8b8668f123ac36dda0b8ae702cc22ad0) · [#47617](https://github.com/pingdotgg/t3code/pull/47617) [4e2e266b](https://github.com/pingdotgg/t3code/commit/4e2e266b3d10bbf26f0dc80d339fecb53c2a45ff)

- **切换、重连和后续消息后的 worktree 准备状态**（Git 与工作树）

  本版的移动端准备状态和 Web 入口按现有运行及会话恢复，和上游用于标识每次重试的状态不同。

  **重看条件**　同一会话连续重试两次，覆盖晚到失败、重连和下一轮已发送三种情形。 [#47530](https://github.com/pingdotgg/t3code/pull/47530) [f75db5be](https://github.com/pingdotgg/t3code/commit/f75db5be1bbb369727fe83c3882b34b6a9cce3df) · [#47563](https://github.com/pingdotgg/t3code/pull/47563) [2366bf47](https://github.com/pingdotgg/t3code/commit/2366bf47a2b740b445aeb9e013e5f0f78e5960f3) · [#47540](https://github.com/pingdotgg/t3code/pull/47540) [3723edab](https://github.com/pingdotgg/t3code/commit/3723edaba5b9c58408fcb4ae6df1dd7a7062ccdd) · [#47816](https://github.com/pingdotgg/t3code/pull/47816) [53988a54](https://github.com/pingdotgg/t3code/commit/53988a546d17edf40d12ecd561b623c094780a15)

- **分支选择器、外部 Git 操作和离线缓存**（Git 与工作树）

  涉及外部 fetch、仓库初始化、创建或删除分支及离线重新打开。fork 按环境、仓库和 worktree 隔离缓存，服务端广播与客户端视图要一起适配。

  **重看条件**　在两个仓库中用外部 Git 修改 refs，分别测在线刷新、离线保留和重连后的选择。 [#47608](https://github.com/pingdotgg/t3code/pull/47608) [5f000e19](https://github.com/pingdotgg/t3code/commit/5f000e19420551a3ce6a102ec7390b759095074d) · [#47624](https://github.com/pingdotgg/t3code/pull/47624) [5faaaa45](https://github.com/pingdotgg/t3code/commit/5faaaa4564d4ed6897f01a7141c3f2751eac41cb) · [#47714](https://github.com/pingdotgg/t3code/pull/47714) [59b69dff](https://github.com/pingdotgg/t3code/commit/59b69dff531acd79127c859e0c4268b4a9350bab) · [#47717](https://github.com/pingdotgg/t3code/pull/47717) [2872c5b7](https://github.com/pingdotgg/t3code/commit/2872c5b71078b2abdfed3042aad665dcc72cc004) · [#47730](https://github.com/pingdotgg/t3code/pull/47730) [951f1f89](https://github.com/pingdotgg/t3code/commit/951f1f899ad993a5db62736b27f3b835543eb207)

- **恢复的 checkout 跨终端、重启及重复启动执行设置脚本**（Git 与工作树）

  本版已有按会话记录重建结果的逻辑。官方还依赖可跨进程恢复的标记；混用两者可能漏跑或重复执行设置脚本。

  **重看条件**　验证两个会话共享目录、脚本部分失败、服务中断和下次进入终端。 [#47685](https://github.com/pingdotgg/t3code/pull/47685) [60f5ae46](https://github.com/pingdotgg/t3code/commit/60f5ae46362ae8f23dda7008e28095a4980274f3) · [#47681](https://github.com/pingdotgg/t3code/pull/47681) [7c9c61be](https://github.com/pingdotgg/t3code/commit/7c9c61be62efc463d69b4c74acb0ca393de9b8cf) · [#47694](https://github.com/pingdotgg/t3code/pull/47694) [2cd40749](https://github.com/pingdotgg/t3code/commit/2cd407492583cccd698692dab127ebab25c6789a)

- **重试初始化钩子时补齐子模块**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `restoreMissingWorktree.ts`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#48928](https://github.com/pingdotgg/t3code/pull/48928) [52fa2d8a](https://github.com/pingdotgg/t3code/commit/52fa2d8ab7f2224a9a1d7ab798d237a3111f08a3)

- **下次发送时补齐中断的子模块恢复**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `restoreMissingWorktree.ts`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49065](https://github.com/pingdotgg/t3code/pull/49065) [cf0d9386](https://github.com/pingdotgg/t3code/commit/cf0d9386b3d5882382c87d58dab12428f43f770f)

- **网页与手机记住最近的会话搜索**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkspaceListHeader.android.tsx`、`WorkspaceListHeader.tsx`、`ThreadNavigationSidebar.tsx`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#45130](https://github.com/pingdotgg/t3code/pull/45130) [2d5730fe](https://github.com/pingdotgg/t3code/commit/2d5730fe152755ac0e52187bf9a53e77e1f832ee)

- **读取和打开 TanStack Source 私有 PR**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `GitManager.ts`、`Orchestrator.ts`、`PullRequestDetailPanel.tsx`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49105](https://github.com/pingdotgg/t3code/pull/49105) [99d4addc](https://github.com/pingdotgg/t3code/commit/99d4addcab741239d1e539e7b0346943c5cfbce4)

- **初始化脚本检查项目命令权限**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `ProjectSetupScriptRunner.ts`、`Manager.ts`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49254](https://github.com/pingdotgg/t3code/pull/49254) [9f28d61c](https://github.com/pingdotgg/t3code/commit/9f28d61c0d7ea990f6b174238d1c312e2d8cf059)

- **禁用环境后在所筛选项目继续写草稿**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `AdaptiveWorkspaceLayout.tsx`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49257](https://github.com/pingdotgg/t3code/pull/49257) [432ee275](https://github.com/pingdotgg/t3code/commit/432ee275800919db0980cb71b467e744974ce5c5)

- **文件路径提示按目录分隔符换行**（Git 与工作树）

  官方修改与本仓实现改到了同一段代码，涉及 `StartTruncatedPath.tsx`、`MarkdownFileLink.tsx`、`FileBreadcrumbs.tsx`。

  **重看条件**　在临时仓库中验证普通检出、多工作树、切分支及未提交改动。 [#49326](https://github.com/pingdotgg/t3code/pull/49326) [3f1c1722](https://github.com/pingdotgg/t3code/commit/3f1c1722f3e423850fe63dff499b2b314eb8d5e5)

</details>

<details>
<summary>会话生命周期（22）</summary>

- **长历史加载错误消息在时间线内换行**（会话生命周期）

  本版 MessagesTimeline.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动历史分页或错误提示时，用超长错误内容检查窄屏滚动。 [#46835](https://github.com/pingdotgg/t3code/pull/46835) [f5689ae8](https://github.com/pingdotgg/t3code/commit/f5689ae8ee0d672bc0ec2a88dc4f70dc43cc3653)

- **使用当前应用语言为从回复分叉的会话命名**（会话生命周期）

  本版 ThreadFeed.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改回复分叉时，分别在 Web 与手机上检查新会话的默认标题。 [#46840](https://github.com/pingdotgg/t3code/pull/46840) [dbe124de](https://github.com/pingdotgg/t3code/commit/dbe124ded693d5f06be809379177cef3ddd887f7)

- **导入会话时保留标题末尾完整的旗帜和组合 emoji**（会话生命周期）

  本版 AgentSessionScanner.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整历史会话导入时，使用恰好超过标题长度限制的会话。 [#46558](https://github.com/pingdotgg/t3code/pull/46558) [ae9bc1bd](https://github.com/pingdotgg/t3code/commit/ae9bc1bdf0fdaf95a0bbcf20356f3d39bc642814)

- **命令行启动会话时保留标题末尾的组合字符**（会话生命周期）

  已核对 thread.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整 t3 thread start 标题生成时，用接近长度上限的旗帜与连接 emoji 测试。 [#46532](https://github.com/pingdotgg/t3code/pull/46532) [f15a4c14](https://github.com/pingdotgg/t3code/commit/f15a4c148081b451296e77d8b2e17e5d14de6467)

- **下一轮运行后折叠此前已停止的回合**（会话生命周期）

  本版 threadActivity.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整时间线折叠时，先手动停止一轮，再运行下一轮。 [#46443](https://github.com/pingdotgg/t3code/pull/46443) [42444929](https://github.com/pingdotgg/t3code/commit/42444929089b550221d1a128ee82c06a855edd27)

- **会话深链接缺少标识时给出未找到状态**（会话生命周期）

  本版的 _chat.linked.$viaEnvironmentId.$linkedEnvironmentId.$linkedThreadId.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　从外部打开缺少会话标识的链接。 [#46284](https://github.com/pingdotgg/t3code/pull/46284) [efe2e14b](https://github.com/pingdotgg/t3code/commit/efe2e14b8307941f2c7a0ddf497d4aeab9b3bec3)

- **生成标题时保持关联工单上下文边界上的字符完整**（会话生命周期）

  本版的 ThreadTitleLinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　以含组合字符的长工单生成会话标题。 [#43166](https://github.com/pingdotgg/t3code/pull/43166) [0085217d](https://github.com/pingdotgg/t3code/commit/0085217d1b66c8ccca28deb26bfb2f0e187cdab0)

- **用工具重命名会话时只取标题第一行**（会话生命周期）

  本版的 ThreadMetadataMcpService.ts 仍是这笔上游修改之前的版本。

  **重看条件**　通过会话更新操作传入多行标题。 [#44769](https://github.com/pingdotgg/t3code/pull/44769) [0ac1453a](https://github.com/pingdotgg/t3code/commit/0ac1453a396e67ab748bebe98cd1e136cca7bd50)

- **刚打开会话就调整面板时保留阅读位置**（会话生命周期）

  本版的 preserveReadingPosition.ts 仍是这笔上游修改之前的版本。

  **重看条件**　打开长会话后立即改变面板宽度。 [#42915](https://github.com/pingdotgg/t3code/pull/42915) [b4a5a492](https://github.com/pingdotgg/t3code/commit/b4a5a4927f371c5e6a9108f56f1c7884b510be79)

- **只有回车换行的 Markdown 警示块不索引隐藏标记**（会话生命周期）

  本版的 markdownGithubAlerts.ts 仍是这笔上游修改之前的版本。

  **重看条件**　搜索来自旧式换行消息的可见内容与隐藏标记。 [#43468](https://github.com/pingdotgg/t3code/pull/43468) [f0d45119](https://github.com/pingdotgg/t3code/commit/f0d45119216310837bf28b08f0f0671cc024a048)

- **读取 ID 未编码的远程委派会话**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `threadAccess.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#48768](https://github.com/pingdotgg/t3code/pull/48768) [a2b1b80a](https://github.com/pingdotgg/t3code/commit/a2b1b80a1d6b8164bf86a2592497452154d0d77f)

- **空工作树会话首条消息等待阻塞式初始化**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `Orchestrator.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#48906](https://github.com/pingdotgg/t3code/pull/48906) [4905a43a](https://github.com/pingdotgg/t3code/commit/4905a43a3c5a346d081212e5e419c9f477c2c0f2)

- **重启后继续已排队的收尾脚本**（会话生命周期）

  官方与本仓的文件或组件结构不同，涉及 `PendingSettleScripts.ts`、`ThreadSettlementService.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#48910](https://github.com/pingdotgg/t3code/pull/48910) [2bfbbbca](https://github.com/pingdotgg/t3code/commit/2bfbbbca7709b9378023e891acbbac51228c88cb)

- **后续检出目录的会话标题随项目改名**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `ThreadRouteScreen.tsx`、`DraftHeroHeadline.tsx`、`projectGrouping.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49026](https://github.com/pingdotgg/t3code/pull/49026) [eac703df](https://github.com/pingdotgg/t3code/commit/eac703df302935f91f93f591af80eaefa074fc75)

- **关闭终端时发生重启也能执行收尾动作**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `ThreadSettlementService.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49061](https://github.com/pingdotgg/t3code/pull/49061) [193196e0](https://github.com/pingdotgg/t3code/commit/193196e071ecdd814bbe586d3cb67620f3d9ddcd)

- **拖入附件的文件名保留元音和重音符号**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `threadContextAttachment.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49090](https://github.com/pingdotgg/t3code/pull/49090) [c20f7793](https://github.com/pingdotgg/t3code/commit/c20f77934ff44dafc92bc501b1e92e2d7b4558fe)

- **待批准的操作使用可访问按钮**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `ComposerPendingApprovalActions.tsx`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#47713](https://github.com/pingdotgg/t3code/pull/47713) [128f7ff5](https://github.com/pingdotgg/t3code/commit/128f7ff596a0bfccf162f8deb99184289dc0f742)

- **简化后台活动的详情入口**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `BackgroundWorkDetails.tsx`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49162](https://github.com/pingdotgg/t3code/pull/49162) [b335ab66](https://github.com/pingdotgg/t3code/commit/b335ab66928dcad47d0d4b22622726a1a246dcb3)

- **无项目启动时保持项目选择器焦点**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `DraftHeroHeadline.tsx`、`fakeEnvironment.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49222](https://github.com/pingdotgg/t3code/pull/49222) [0d03fc48](https://github.com/pingdotgg/t3code/commit/0d03fc48fb939eeb7271142ef60c645420a82c18)

- **恢复连接和重复推送时减少重复计算**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `supervisor.ts`、`shell.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#46799](https://github.com/pingdotgg/t3code/pull/46799) [223dd169](https://github.com/pingdotgg/t3code/commit/223dd1694c85d7fdc4807916f852f4ff6821abc6)

- **目标运行收尾时完成强制停止**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `Orchestrator.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49486](https://github.com/pingdotgg/t3code/pull/49486) [5f43964b](https://github.com/pingdotgg/t3code/commit/5f43964b488ffe1bbdeddc8eaf35a5ad8950df5f)

- **项目动作保存失败后可以重试**（会话生命周期）

  官方修改与本仓实现改到了同一段代码，涉及 `ProjectService.ts`。

  **重看条件**　用新会话和既有会话检查切换、异步操作及重连后的状态。 [#49573](https://github.com/pingdotgg/t3code/pull/49573) [307dc643](https://github.com/pingdotgg/t3code/commit/307dc643d0c2d1e1cec87a304f78be18e92722e4)

</details>

<details>
<summary>Agent 与模型（41）</summary>

- **ACP 保留可选的空值并区分字面的空值标记**（Agent 与模型）

  本版的 sessionConfig.ts 仍是这笔上游修改之前的版本。

  **重看条件**　修改 ACP 配置或交互表单时，核对空标题、空值和字面 _t3/empty 不会混淆。 [#46727](https://github.com/pingdotgg/t3code/pull/46727) [0ea92c47](https://github.com/pingdotgg/t3code/commit/0ea92c479bfa35e4867f09b346b7f8366ef50caf) · [#46733](https://github.com/pingdotgg/t3code/pull/46733) [4025a2f8](https://github.com/pingdotgg/t3code/commit/4025a2f802d35478d63c15182a70e9ad831ae0e5)

- **回答选择题后显示选项标签**（Agent 与模型）

  本版的 QuestionAnswerHistory.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　调整问题历史记录时，用显示标签和提交值不同的选项核对 Web 与手机。 [#46704](https://github.com/pingdotgg/t3code/pull/46704) [57c1ddc8](https://github.com/pingdotgg/t3code/commit/57c1ddc8b2248aff0b5b0d1d398f10223d3ceff5)

- **不再建议重复发送已含附件的提示**（Agent 与模型）

  本版 ClaudeAdapterV2.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新提示词建议时，比较文字相同但附件不同及完全重复的请求。 [#46759](https://github.com/pingdotgg/t3code/pull/46759) [abf106f1](https://github.com/pingdotgg/t3code/commit/abf106f196a3d3ef1d244a9f9f0e52ff95e17c2e)

- **Claude 工作区探测失败时保留机器已有命令**（Agent 与模型）

  本版 ClaudeProvider.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整 Claude 能力探测时，复核工作区不可读与机器命令仍可用的组合。 [#46795](https://github.com/pingdotgg/t3code/pull/46795) [8a69a837](https://github.com/pingdotgg/t3code/commit/8a69a8379f7265a0dbe041745a39a12270427997)

- **Codex 重连后舍弃已放弃回复的流式片段**（Agent 与模型）

  本版的 ProviderTextDeltaCoalescer.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整 Codex 重连与回复合并时，对已切换回合延迟投递旧回复片段。 [#46778](https://github.com/pingdotgg/t3code/pull/46778) [f0471c86](https://github.com/pingdotgg/t3code/commit/f0471c8639b48e3ab78965480541502da1f638f7)

- **读取旧设置中与 driver 同级的 binaryPath**（Agent 与模型）

  本版 serverSettings.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改 Provider 设置迁移时，用旧布局和多个实例核对实际可执行文件。 [#46841](https://github.com/pingdotgg/t3code/pull/46841) [aa6a485a](https://github.com/pingdotgg/t3code/commit/aa6a485a502f994d4215db3765adb70566bf44f1)

- **ACP 表单跳过不能提交空值的可选文本**（Agent 与模型）

  本版的 elicitationForm.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改 ACP 表单时，留空可选输入并检查提交值。 [#46667](https://github.com/pingdotgg/t3code/pull/46667) [978b6ce1](https://github.com/pingdotgg/t3code/commit/978b6ce15d21c5229db492eff0dae50f0de757ca)

- **重启后继续等待含多个时长参数的 Claude 休眠命令**（Agent 与模型）

  已核对 ClaudeAdapterV2.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整 Claude 工具等待恢复时，使用组合时长并中途重启。 [#46488](https://github.com/pingdotgg/t3code/pull/46488) [7c888d33](https://github.com/pingdotgg/t3code/commit/7c888d3368b5e5014e839c5fc0d07fb5ea0687e9)

- **文本生成设置过滤当前项目已停用的 Provider**（Agent 与模型）

  本版 SettingsPanels.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　变更项目模型配置时，比较机器可用与项目已禁用的 Provider。 [#46632](https://github.com/pingdotgg/t3code/pull/46632) [eec16a09](https://github.com/pingdotgg/t3code/commit/eec16a099a84bd53bb58d1e9105a54c1ab4bb04d)

- **OpenCode 将按文件名 glob 的调用识别为文件搜索**（Agent 与模型）

  已核对 toolItems.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改 OpenCode 工具显示时，对比目录搜索与文件名匹配的分类。 [#46492](https://github.com/pingdotgg/t3code/pull/46492) [4754535f](https://github.com/pingdotgg/t3code/commit/4754535fec192c1ab33dd7ae79f57f9f6d2303ad)

- **避免大型 OpenCode 事件阻塞服务端**（Agent 与模型）

  已核对 @opencode-ai__sdk@1.15.13.patch 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　升级 OpenCode SDK 时，用大事件验证流式解码、其他会话响应及版本补丁。 [#46643](https://github.com/pingdotgg/t3code/pull/46643) [725a98df](https://github.com/pingdotgg/t3code/commit/725a98df129abbdaedcfeab37abb726a16984ab8)

- **仅旧版模型标志变化时重新发布 OpenCode 模型清单**（Agent 与模型）

  本版的 status.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整模型缓存时，只更改旧版选项并验证客户端是否刷新。 [#46677](https://github.com/pingdotgg/t3code/pull/46677) [eca5cb0c](https://github.com/pingdotgg/t3code/commit/eca5cb0c0f51c33faeb75d7fc7115729a7f20e28)

- **读取 Antigravity 实例配置目录里的技能清单**（Agent 与模型）

  本版 AntigravitySkills.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整多实例配置时，验证实例目录中独有的 skills.json。 [#46439](https://github.com/pingdotgg/t3code/pull/46439) [4faed2ae](https://github.com/pingdotgg/t3code/commit/4faed2aec0605078f6f7bf74b8c5f67a6906818a)

- **Antigravity 在技能目录含循环链接时继续扫描**（Agent 与模型）

  本版 AntigravitySkills.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改 Antigravity 技能发现时，验证单个链接环不会遮住其余技能。 [#46375](https://github.com/pingdotgg/t3code/pull/46375) [c8b4d903](https://github.com/pingdotgg/t3code/commit/c8b4d90391371c6da520c93c7d806a6c33fe26cf)

- **Cursor 在技能目录含符号链接环时继续发现其余技能**（Agent 与模型）

  本版的 skills.ts 仍是这笔上游修改之前的版本。

  **重看条件**　扩展技能发现时，用含循环链接及正常技能的目录验证。 [#46339](https://github.com/pingdotgg/t3code/pull/46339) [e13aaa10](https://github.com/pingdotgg/t3code/commit/e13aaa1037f393d2c7fb1baa0a23da633705f297)

- **在 musl Linux 上选择专用 ACP 二进制**（Agent 与模型）

  当前平台选择按系统与架构匹配。上游还检测 Linux libc 并据此选择下载项，后续的 Windows 启动修复依赖此能力。

  **重看条件**　支持 musl 主机时，分别验证 Alpine、glibc Linux 与非 Linux 平台的二进制选择。 [#45694](https://github.com/pingdotgg/t3code/pull/45694) [b60cbfc7](https://github.com/pingdotgg/t3code/commit/b60cbfc74dbef152fbbef5294ed9919794d93e40)

- **提示预算允许时保留已捕获的窗口上下文**（Agent 与模型）

  本版的 attachmentPrompt.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整工具上下文分配时，核对接近预算的窗口资料。 [#45697](https://github.com/pingdotgg/t3code/pull/45697) [e3c87b72](https://github.com/pingdotgg/t3code/commit/e3c87b7247e55baf521943132391064c3a651b2b)

- **ChatGPT 登录提示目标环境尚未添加到本机**（Agent 与模型）

  本版的 providerAuthDelivery.ts 仍是这笔上游修改之前的版本。

  **重看条件**　尝试在本地目录未登记的目标环境继续登录。 [#45407](https://github.com/pingdotgg/t3code/pull/45407) [d987513d](https://github.com/pingdotgg/t3code/commit/d987513d2b65c1bd1fadfbae5feb745bdc636b7f)

- **隔离 Codex 配置目录兼容分区模型缓存**（Agent 与模型）

  本版的 CodexHomeLayout.ts 仍是这笔上游修改之前的版本。

  **重看条件**　以含平台或账号分区的 models_cache 建立隔离目录。 [#45450](https://github.com/pingdotgg/t3code/pull/45450) [d8f480ad](https://github.com/pingdotgg/t3code/commit/d8f480add0d8c2d50abd16b5955e6ecf89fae1a3)

- **Cursor 读取末尾含空格工作区的 MCP 配置**（Agent 与模型）

  本版的 workspaceMcpServers.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在含末尾空格的实际目录启动 Cursor 并检查项目配置。 [#45688](https://github.com/pingdotgg/t3code/pull/45688) [2b74a1bf](https://github.com/pingdotgg/t3code/commit/2b74a1bfb183d2b10f5517092901ea0882264790)

- **自定义模型编辑器内回车保存**（Agent 与模型）

  本版的 CustomModelEditor.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在模型名称和其他文本框内分别按 Enter。 [#45539](https://github.com/pingdotgg/t3code/pull/45539) [c6186cf0](https://github.com/pingdotgg/t3code/commit/c6186cf0dd961a1177141e743a2f5e6f80088f71)

- **设置深链接携带无效 Provider 实例时仍能打开**（Agent 与模型）

  本版的 _chat.settings.providers.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　打开引用已删除实例的设置链接。 [#46298](https://github.com/pingdotgg/t3code/pull/46298) [e703353f](https://github.com/pingdotgg/t3code/commit/e703353f11c1a11b9042b554f962d9035b4906b2)

- **在没有标准 sh 路径的主机上启动 Agent**（Agent 与模型）

  本版在 agentScope.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　支持 Termux 等主机时核对解释器选择。 [#43296](https://github.com/pingdotgg/t3code/pull/43296) [8f0f47b1](https://github.com/pingdotgg/t3code/commit/8f0f47b1ef5bcd10c3d596acf865866e679f36e5)

- **Antigravity 根目录有技能说明时仍能发现子技能**（Agent 与模型）

  本版的 AntigravitySkills.ts 仍是这笔上游修改之前的版本。

  **重看条件**　同时放置根技能和独立子技能后检查选择器。 [#42971](https://github.com/pingdotgg/t3code/pull/42971) [03c0b313](https://github.com/pingdotgg/t3code/commit/03c0b313156192c1cc239fce1a2cd4c20bcea28b)

- **导入 Claude 历史时保留引用命令输出之后的问题**（Agent 与模型）

  本版的 AgentSessionScanner.ts 仍是这笔上游修改之前的版本。

  **重看条件**　导入含命令引用和后续提问的真实历史样例。 [#42674](https://github.com/pingdotgg/t3code/pull/42674) [b2f56cc0](https://github.com/pingdotgg/t3code/commit/b2f56cc0aa55f34ed94bec852e1f398ba4ca6aa3)

- **Claude 只列出市场条目实际声明的技能**（Agent 与模型）

  本版的 ClaudeSkills.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用同时含已声明和未声明技能的目录验证选择器。 [#42743](https://github.com/pingdotgg/t3code/pull/42743) [e8fb0a0d](https://github.com/pingdotgg/t3code/commit/e8fb0a0d4364e8a17689fb4f7db554e036cacc36)

- **Codex 崩溃摘要保留 Rust 失败行**（Agent 与模型）

  本版的 stdio.ts 仍是这笔上游修改之前的版本。

  **重看条件**　从包含回溯提示的错误输出里核对用户看到的原因。 [#44239](https://github.com/pingdotgg/t3code/pull/44239) [c92d75e4](https://github.com/pingdotgg/t3code/commit/c92d75e4867add69ded93ca37616a731d907669c)

- **Cursor 在较慢的 IPv6 或 NAT64 网络启动回合**（Agent 与模型）

  本版的 binMain.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在对应网络条件下核对连接等待与超时。 [#43845](https://github.com/pingdotgg/t3code/pull/43845) [08aa7391](https://github.com/pingdotgg/t3code/commit/08aa7391d2bbd5fc55cc8e82338897f81427aa59)

- **Cursor 生成纯文本时避免进入规划工具循环**（Agent 与模型）

  本版的 textGeneration.ts 仍是这笔上游修改之前的版本。

  **重看条件**　通过文本生成入口发送请求并查看任务能否结束。 [#44553](https://github.com/pingdotgg/t3code/pull/44553) [cd52c2a1](https://github.com/pingdotgg/t3code/commit/cd52c2a1020ce645e09217ca0bf0d9f7a55d136f)

- **模型倒序列出推理级别时正确绘制强度条**（Agent 与模型）

  本版的 EffortGlyph.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　使用从高到低声明推理级别的模型检查选择器。 [#43511](https://github.com/pingdotgg/t3code/pull/43511) [9a6a8a38](https://github.com/pingdotgg/t3code/commit/9a6a8a38eea760db1170d9672d01224404401dc7)

- **接受没有结束原因字段的文本生成回复**（Agent 与模型）

  本版的 textGeneratorDrivers.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用正常完成但省略结束原因的 Provider 回复验证。 [#43944](https://github.com/pingdotgg/t3code/pull/43944) [4358c929](https://github.com/pingdotgg/t3code/commit/4358c929b91627ebd3e0f9f7e020f8a1d71b8e87)

- **只有启动会话哈希时提示对应的 MCP 会话引用**（Agent 与模型）

  本版的 threadAccess.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用启动会话的裸哈希寻找该次启动记录。 [#44890](https://github.com/pingdotgg/t3code/pull/44890) [40b0a98a](https://github.com/pingdotgg/t3code/commit/40b0a98a2057b7de511807f12fef8ac8c30077fe)

- **Linux 上经 ProcessLauncher 启动的 Provider 登记到进程管理**（Agent 与模型）

  本版的 providerProcesses.ts 仍是这笔上游修改之前的版本。

  **重看条件**　通过不同启动路径启动 Provider，再核对登记与回收。 [#42692](https://github.com/pingdotgg/t3code/pull/42692) [56db9ef1](https://github.com/pingdotgg/t3code/commit/56db9ef1d643f06ef009b0c3f1a5bdaa70333895)

- **减少模型选择器里 Provider 行的重复渲染**（Agent 与模型）

  本版的 ModelPickerSidebar.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　以多账号和大型模型目录测量选择器打开与筛选。 [#44338](https://github.com/pingdotgg/t3code/pull/44338) [6c5e9e3e](https://github.com/pingdotgg/t3code/commit/6c5e9e3ee69285caddbe5ff410372273679b5e90)

- **OpenCode 拒绝过长目标时给出长度限制**（Agent 与模型）

  本版的 failure.ts 仍是这笔上游修改之前的版本。

  **重看条件**　提交接近上限的目标并核对错误详情。 [#42905](https://github.com/pingdotgg/t3code/pull/42905) [14cc3d1d](https://github.com/pingdotgg/t3code/commit/14cc3d1d38e42040a247a506d2a5586087b3adda)

- **OpenCode 搜索结果保留含冒号数字段的文件名**（Agent 与模型）

  本版的 grepOutput.ts 仍是这笔上游修改之前的版本。

  **重看条件**　检索名称含数字与冒号的文件并打开命中位置。 [#43842](https://github.com/pingdotgg/t3code/pull/43842) [a71d7493](https://github.com/pingdotgg/t3code/commit/a71d7493354766bcde935f0a0e34c79cd849455b)

- **Pi 切换会话后回退旧格式检查点**（Agent 与模型）

  本版的 adapter.ts 仍是这笔上游修改之前的版本。

  **重看条件**　验证旧检查点在更换原生会话后的回退。 [#42666](https://github.com/pingdotgg/t3code/pull/42666) [4c8e6a00](https://github.com/pingdotgg/t3code/commit/4c8e6a00221f8cb27a68bc024220467b11c50773)

- **Pi 延迟加载 T3 工具后继续复用提示缓存**（Agent 与模型）

  本版的 mcpExtensionSource.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在工具搜索引入新工具前后依次运行并查看缓存命中。 [#44121](https://github.com/pingdotgg/t3code/pull/44121) [affe0cdf](https://github.com/pingdotgg/t3code/commit/affe0cdf9d668cfc952ddca4a39e96e9c4b0f007)

- **提示链接指定的模型可由另一个就绪实例提供**（Agent 与模型）

  本版的 promptLinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在多实例设置中打开指向特定模型的提示链接。 [#44672](https://github.com/pingdotgg/t3code/pull/44672) [d700fc25](https://github.com/pingdotgg/t3code/commit/d700fc25bbd89d18fc0a9fea2966740251ab9c8c)

- **Provider 徽标缩写保留重音符号**（Agent 与模型）

  本版的 providerInstanceDisplay.ts 仍是这笔上游修改之前的版本。

  **重看条件**　显示名称含组合重音的 Provider。 [#44652](https://github.com/pingdotgg/t3code/pull/44652) [2e5dc302](https://github.com/pingdotgg/t3code/commit/2e5dc30207bec46534516142ff2eec6ad91ec85c)

- **Provider 已拒绝生成初始标题时停止重复尝试**（Agent 与模型）

  本版的 ThreadTitleRegenerationService.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在标题生成被明确拒绝后观察重试次数。 [#44057](https://github.com/pingdotgg/t3code/pull/44057) [8d31c3c9](https://github.com/pingdotgg/t3code/commit/8d31c3c9da11b08c031f2122a1b1762c29696678)

</details>

<details>
<summary>输入与草稿（41）</summary>

- **复制裸链接时保留原文、句尾标点和显式链接**（输入与草稿）

  本版 markdown-clipboard.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改 Markdown 剪贴板时，对照链接标签等于 URL、显式链接与末尾句点三种输入。 [#46513](https://github.com/pingdotgg/t3code/pull/46513) [39503152](https://github.com/pingdotgg/t3code/commit/395031523602faad3c9b341f45ce246d0e5001f1) · [#46577](https://github.com/pingdotgg/t3code/pull/46577) [d4489c5a](https://github.com/pingdotgg/t3code/commit/d4489c5ae86a94eb5d395955c9bbc2c57717afc0) · [#46780](https://github.com/pingdotgg/t3code/pull/46780) [27d725cf](https://github.com/pingdotgg/t3code/commit/27d725cf247259bbface792370893e403b265bc5)

- **用 Enter 退出含 CRLF 空行的代码块**（输入与草稿）

  已核对 composer-code-block.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改输入框代码块逻辑时，粘贴 Windows 换行文本并退出代码块。 [#46747](https://github.com/pingdotgg/t3code/pull/46747) [1636cca4](https://github.com/pingdotgg/t3code/commit/1636cca4fbb53efa14e3b18d34229765e7b24f8f)

- **粘贴相同 ID 的两台机器的会话链接时保留各自来源**（输入与草稿）

  本版 composerContextReferences.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整会话引用去重时，粘贴来自两个环境但标识相同的一对链接。 [#46856](https://github.com/pingdotgg/t3code/pull/46856) [efff1677](https://github.com/pingdotgg/t3code/commit/efff1677585d4157eda5a706cf7f74bf4b87cbb2)

- **发送文件引用时保留名称里的反引号**（输入与草稿）

  已核对 composerTrigger.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改文件引用序列化时，在草稿和发送后的消息中比较原文件名。 [#46706](https://github.com/pingdotgg/t3code/pull/46706) [6c0cd0b2](https://github.com/pingdotgg/t3code/commit/6c0cd0b21b67aafe099aa0a6bb8cef787826b4de)

- **把行内代码中的上下文链接示例作为原文发送**（输入与草稿）

  已核对 composerContextReferences.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新上下文引用编码时，比较行内代码中的链接和普通段落里的同名链接。 [#46723](https://github.com/pingdotgg/t3code/pull/46723) [e5528df0](https://github.com/pingdotgg/t3code/commit/e5528df0b71997fea6999c7daa32ecb49b93fcae)

- **仅有一张正在压缩的图片时保留暂存提示**（输入与草稿）

  当前快捷键先处理可见内容为空的草稿，再检查仍在压缩的图片。新批次的附件计数与恢复修复需要在这个入口单独核对。

  **重看条件**　修改图片压缩与暂存顺序时，在图片尚未进入草稿附件列表时按 Mod+S。 [#46862](https://github.com/pingdotgg/t3code/pull/46862) [802a3110](https://github.com/pingdotgg/t3code/commit/802a31107469a610b7a3daaefea3038c90428e10)

- **引用与会话内查找分别处理 Escape 和高亮**（输入与草稿）

  本版的 selectionActions.ts 仍是这笔上游修改之前的版本。

  **重看条件**　改动引用或查找浮层时，先关闭引用再关闭查找，检查两次操作的高亮。 [#46482](https://github.com/pingdotgg/t3code/pull/46482) [6cb0e70e](https://github.com/pingdotgg/t3code/commit/6cb0e70e8c84408b7b9c002851bca96023226457) · [#46522](https://github.com/pingdotgg/t3code/pull/46522) [8983bb40](https://github.com/pingdotgg/t3code/commit/8983bb4047ef8ca51e54845d280deacde7f8cb41)

- **复制聊天 Markdown 时保留正文及链接中的字面字符引用**（输入与草稿）

  已核对 markdown-clipboard.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整富文本剪贴板时，往返复制正文和链接目标中本就含有的 HTML 字符引用。 [#46421](https://github.com/pingdotgg/t3code/pull/46421) [cb97e2dc](https://github.com/pingdotgg/t3code/commit/cb97e2dc08590018172acff419aaf1b1b6e68258) · [#46657](https://github.com/pingdotgg/t3code/pull/46657) [3ff55a4e](https://github.com/pingdotgg/t3code/commit/3ff55a4e30a0f918695ddff832697c8047c767e3)

- **复制编号到九位数边界的列表时保留相邻两项**（输入与草稿）

  本版 markdown-clipboard.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改 Markdown 有序列表复制时，检查最大支持标记及其下一项。 [#46625](https://github.com/pingdotgg/t3code/pull/46625) [89df751c](https://github.com/pingdotgg/t3code/commit/89df751cbfc0882a05eda7be6c8e8b4d84640f07)

- **打开模态窗口后关闭斜杠命令说明**（输入与草稿）

  已核对 ComposerCommandMenu.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新命令提示时，打开覆盖菜单的模态窗并检查读屏与焦点。 [#46593](https://github.com/pingdotgg/t3code/pull/46593) [28f0c938](https://github.com/pingdotgg/t3code/commit/28f0c938cd23451d7a099cc7a9108be1d5f8ace7)

- **用暂存快捷键保存正在编辑的队列回复**（输入与草稿）

  本版 useQueuedRunEdit.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整队列消息快捷键时，分别检查原队列、编辑稿和暂存列表。 [#46499](https://github.com/pingdotgg/t3code/pull/46499) [5048c80d](https://github.com/pingdotgg/t3code/commit/5048c80d2ae535ef05a41a5d743da4776026a34c)

- **暂存含失败附件的草稿时显示上传错误**（输入与草稿）

  本版 useComposerStash.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新暂存附件状态时，对比仍在上传与上传已经失败的文件。 [#43991](https://github.com/pingdotgg/t3code/pull/43991) [4e8bee3c](https://github.com/pingdotgg/t3code/commit/4e8bee3c501ed60dad758bdc28f9d8a668cf6619)

- **发送带缩进结束围栏的代码块**（输入与草稿）

  本版 composer-rich-text-doc.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新富文本编辑器时，发送含缩进结束符的代码片段并回读原文。 [#46335](https://github.com/pingdotgg/t3code/pull/46335) [a42d8487](https://github.com/pingdotgg/t3code/commit/a42d8487d0d838b91710797bc9919b2d872c8382)

- **手机剪切文件引用再粘贴仍保留附件**（输入与草稿）

  本版的 use-composer-drafts.ts 仍是这笔上游修改之前的版本。

  **重看条件**　改动原生剪贴板或草稿存储时，验证剪切、切换焦点和回贴后的文件。 [#46398](https://github.com/pingdotgg/t3code/pull/46398) [e4134b7a](https://github.com/pingdotgg/t3code/commit/e4134b7a6a9894eb992b9decc713917d396efb86)

- **编辑队列消息仅剩引用时的 Enter 行为**（输入与草稿）

  本版 useQueuedRunEdit.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动排队消息编辑时，删除正文且保留回复引用，再按 Enter。 [#46409](https://github.com/pingdotgg/t3code/pull/46409) [efdbdb90](https://github.com/pingdotgg/t3code/commit/efdbdb908026cb56a91d059e4b9fbdcc88c6940a)

- **代码围栏使用与对象属性同名的语言标识**（输入与草稿）

  本版的 pierre-icons.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在草稿内显示标为 constructor 的代码块。 [#46084](https://github.com/pingdotgg/t3code/pull/46084) [801da69a](https://github.com/pingdotgg/t3code/commit/801da69aafe4fbd6f99c25451e00376b4782440a)

- **扩展名与对象属性同名的文件仍作为文件附件**（输入与草稿）

  本版的 composerAttachmentFiles.ts 仍是这笔上游修改之前的版本。

  **重看条件**　附加名为 notes.constructor 的普通文件并回读。 [#46171](https://github.com/pingdotgg/t3code/pull/46171) [d57649b8](https://github.com/pingdotgg/t3code/commit/d57649b83fb4bb3fee740c5c2273971582cad079)

- **中文结束标点紧跟文件引用时正确换行**（输入与草稿）

  本版的 markdownChipPunctuation.ts 仍是这笔上游修改之前的版本。

  **重看条件**　把文件引用与右括号或句号放在窄输入区行末。 [#45192](https://github.com/pingdotgg/t3code/pull/45192) [44830100](https://github.com/pingdotgg/t3code/commit/44830100cf2c74196d70ae52333a841fe6c92ae0)

- **来宾输入框在持续按 Enter 时松开 Shift 的发送行为**（输入与草稿）

  本版的 GuestPage.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在来宾草稿中输入多行文本并复核按键释放顺序。 [#46190](https://github.com/pingdotgg/t3code/pull/46190) [5abb50eb](https://github.com/pingdotgg/t3code/commit/5abb50eb36134837e02dc35c1ded2b9b54a37ee8)

- **文件引用展示与所选文件完全一致的元数据**（输入与草稿）

  本版的 useFileMetadata.ts 仍是这笔上游修改之前的版本。

  **重看条件**　选择相似路径或同名文件后核对详情。 [#46282](https://github.com/pingdotgg/t3code/pull/46282) [fa2a49fe](https://github.com/pingdotgg/t3code/commit/fa2a49fe94c221cde139934fbf7e414d27efdba7)

- **录制快捷键时把听写组合键记作输入**（输入与草稿）

  本版的 useDictationShortcut.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在快捷键录制器中输入现有听写键。 [#45339](https://github.com/pingdotgg/t3code/pull/45339) [32e684fb](https://github.com/pingdotgg/t3code/commit/32e684fb958b5431ac2a7403ee99fd37f219e7e1)

- **点击引用评论以外的区域时保留听写内容**（输入与草稿）

  本版在 AssistantCitationChip.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　在批注听写过程中转移焦点并回到原评论。 [#42856](https://github.com/pingdotgg/t3code/pull/42856) [19a6e5b5](https://github.com/pingdotgg/t3code/commit/19a6e5b57be7b016e037f14ab05ec2c12f0d4853)

- **在全角空格或不换行空格后打开补全菜单**（输入与草稿）

  本版在 composer-logic.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　输入不同空白字符后分别触发文件、技能和斜杠菜单。 [#43302](https://github.com/pingdotgg/t3code/pull/43302) [57b0227d](https://github.com/pingdotgg/t3code/commit/57b0227d39eb5374de754bcaffd52c2f7e8d612d)

- **复制含嵌套跟进段落的消息时保留后续正文**（输入与草稿）

  本版的 markdownText.ts 仍是这笔上游修改之前的版本。

  **重看条件**　复制嵌套块夹在正文中间的完整消息。 [#43456](https://github.com/pingdotgg/t3code/pull/43456) [d6b35930](https://github.com/pingdotgg/t3code/commit/d6b35930309a142f42219ec53d5a6e1a88f7f62a)

- **跨样式拖选文本时保持输入框位置**（输入与草稿）

  本版的 composer-markdown-source.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在长草稿中拖选混合样式的文字。 [#44761](https://github.com/pingdotgg/t3code/pull/44761) [b68de0fb](https://github.com/pingdotgg/t3code/commit/b68de0fb097856f50ef00a3f203b6ca847e0d3cf)

- **拖放长标题会话时生成有效附件名**（输入与草稿）

  本版的 threadContextAttachment.ts 仍是这笔上游修改之前的版本。

  **重看条件**　向草稿拖入长标题会话并检查附件名。 [#42727](https://github.com/pingdotgg/t3code/pull/42727) [009ae578](https://github.com/pingdotgg/t3code/commit/009ae578d0b6ce3d1af317b9e259e25929680941)

- **展开问题卡时让长标题自动换行**（输入与草稿）

  本版的 ComposerPendingUserInputPanel.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在窄输入区内展开带长标题的提问。 [#43293](https://github.com/pingdotgg/t3code/pull/43293) [d451c500](https://github.com/pingdotgg/t3code/commit/d451c500f555f980c708164560a879e17e917164)

- **用 Tab 缩进有序列表项后刷新后续编号**（输入与草稿）

  本版的 composer-list-continuation.ts 仍是这笔上游修改之前的版本。

  **重看条件**　编辑多级列表并逐项核对显示和发送文本。 [#43629](https://github.com/pingdotgg/t3code/pull/43629) [c2beadbc](https://github.com/pingdotgg/t3code/commit/c2beadbcc04aa8669a1eb0c4b9e223dbd08460e0)

- **凭据输入卡片完整保留带方括号的登录链接**（输入与草稿）

  本版的 secretRequest.ts 仍是这笔上游修改之前的版本。

  **重看条件**　显示一条含括号地址的登录引导并跟随链接。 [#44810](https://github.com/pingdotgg/t3code/pull/44810) [a5eb0ec0](https://github.com/pingdotgg/t3code/commit/a5eb0ec0e845608770627802eb2019babec0ca0b)

- **分享提示词链接时以可读标签保留上下文引用**（输入与草稿）

  本版的 copyPromptLink.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分享含多个上下文引用的草稿并打开生成的链接。 [#44114](https://github.com/pingdotgg/t3code/pull/44114) [3d441d72](https://github.com/pingdotgg/t3code/commit/3d441d72f48bd2cad47b2748fd7bb136b013f00d)

- **时间线获得焦点时按 Enter 提交听写**（输入与草稿）

  本版的 useDictationSubmissionShortcut.ts 仍是这笔上游修改之前的版本。

  **重看条件**　听写结束后把焦点移到消息区再按 Enter。 [#44326](https://github.com/pingdotgg/t3code/pull/44326) [910c72ed](https://github.com/pingdotgg/t3code/commit/910c72ed99f909be1b21c5b105d70cdb8fc04e09)

- **听写清理请求使用与解码器一致的 JSON 格式**（输入与草稿）

  本版在 TranscriptionPostProcessing.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　检查清理提示和返回值能否完成一次端到端听写。 [#32046](https://github.com/pingdotgg/t3code/pull/32046) [a9f90d59](https://github.com/pingdotgg/t3code/commit/a9f90d599ac6e299e519927407a9d9670b0348c1)

- **一次撤销恢复按 Enter 退出前的代码块**（输入与草稿）

  本版的 composer-code-block.ts 仍是这笔上游修改之前的版本。

  **重看条件**　退出代码块后立即撤销并核对正文和光标。 [#43590](https://github.com/pingdotgg/t3code/pull/43590) [3e54b0b7](https://github.com/pingdotgg/t3code/commit/3e54b0b7e04701ee2c81d578214da8007e3efe23)

- **听写后的自定义词保留词典大小写**（输入与草稿）

  本版的 customWords.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用同一专有名词的不同读法反复听写。 [#43660](https://github.com/pingdotgg/t3code/pull/43660) [44a53337](https://github.com/pingdotgg/t3code/commit/44a533378653164dea96435e23c8ea27efaffedb)

- **听写语言列表按界面语言排序**（输入与草稿）

  本版在 SpeechLanguageSelect.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　切换语言后检查包含重音与非拉丁名称的列表。 [#44599](https://github.com/pingdotgg/t3code/pull/44599) [ed26e0d9](https://github.com/pingdotgg/t3code/commit/ed26e0d9a772f89eda35a98d322aedde60c51525)

- **用分解重音搜索法语快捷键**（输入与草稿）

  官方修改与本仓实现改到了同一段代码，涉及 `KeybindingsSettings.logic.ts`。

  **重看条件**　在真实编辑器中验证选区、草稿保存、快捷键、输入法和焦点。 [#48415](https://github.com/pingdotgg/t3code/pull/48415) [314aa326](https://github.com/pingdotgg/t3code/commit/314aa326d724cd6beb57230e91e822a59d6f7500)

- **紧凑语音录音控件的圆角**（输入与草稿）

  官方修改与本仓实现改到了同一段代码，涉及 `VoiceInputErrorPill.tsx`。

  **重看条件**　在真实编辑器中验证选区、草稿保存、快捷键、输入法和焦点。 [#41557](https://github.com/pingdotgg/t3code/pull/41557) [f83e156d](https://github.com/pingdotgg/t3code/commit/f83e156de3e51cb7426395df1e8967ea558156c5)

- **减少输入、滚动和切换会话时的重渲染**（输入与草稿）

  官方与本仓的文件或组件结构不同，涉及 `client-metrics.ts`、`probes.ts`、`report.ts`。

  **重看条件**　在真实编辑器中验证选区、草稿保存、快捷键、输入法和焦点。 [#44833](https://github.com/pingdotgg/t3code/pull/44833) [93f85f48](https://github.com/pingdotgg/t3code/commit/93f85f48fb439059bb683ab543ebf1f0c29d7be2)

- **预览标注保留较长的选择器和元素名称**（输入与草稿）

  官方修改与本仓实现改到了同一段代码，涉及 `composerContextRecords.ts`、`elementContext.ts`。

  **重看条件**　在真实编辑器中验证选区、草稿保存、快捷键、输入法和焦点。 [#48838](https://github.com/pingdotgg/t3code/pull/48838) [2a89bf96](https://github.com/pingdotgg/t3code/commit/2a89bf96805615b311a2a90d353d49c72ba6db83)

- **多环境连接新设备时仅弹一次审批**（输入与草稿）

  官方修改与本仓实现改到了同一段代码，涉及 `ConnectDeviceApprovalCoordinator.tsx`、`ConnectDeviceApprovalCoordinator.tsx`。

  **重看条件**　在真实编辑器中验证选区、草稿保存、快捷键、输入法和焦点。 [#49166](https://github.com/pingdotgg/t3code/pull/49166) [575f8ef5](https://github.com/pingdotgg/t3code/commit/575f8ef55f72e2f7dce8c166b247e6c5bb146b9d)

- **外观对比度设置强化高亮、边框和焦点环**（输入与草稿）

  官方修改与本仓实现改到了同一段代码，涉及 `command.tsx`。

  **重看条件**　在真实编辑器中验证选区、草稿保存、快捷键、输入法和焦点。 [#49225](https://github.com/pingdotgg/t3code/pull/49225) [fc49d97b](https://github.com/pingdotgg/t3code/commit/fc49d97b2b3c8ccd53e22b8543224239b0fb085d)

</details>

<details>
<summary>侧栏与导航（38）</summary>

- **切换会话时取消旧标签页的拖动**（侧栏与导航）

  已核对 RightPanelTabs.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改右栏标签拖放时，在拖动期间切换会话。 [#46792](https://github.com/pingdotgg/t3code/pull/46792) [caec30f8](https://github.com/pingdotgg/t3code/commit/caec30f8557f125597fce10899c87ca0bf290a02)

- **空右栏关闭期间停用其快捷键**（侧栏与导航）

  本版 RightPanelTabs.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改面板关闭动画时，在最后一个标签关闭后立即按其原有快捷键。 [#46794](https://github.com/pingdotgg/t3code/pull/46794) [27cf2cfc](https://github.com/pingdotgg/t3code/commit/27cf2cfc586b839cd3927684328075298bcf4b0b)

- **Escape 关闭已聚焦通知后停止向下层传播**（侧栏与导航）

  本版 toast.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改通知快捷键时，验证提示关闭后对话框或会话不会再处理同一按键。 [#46810](https://github.com/pingdotgg/t3code/pull/46810) [5aa4fb61](https://github.com/pingdotgg/t3code/commit/5aa4fb6183e3dbdcc45eedadd58d72c3dac40f06)

- **工单和 PR 页在菜单或对话框中暂停右栏快捷键**（侧栏与导航）

  聊天页已有后批次的弹层快捷键保护；此项要求工单页与 PR 页各自处理。

  **重看条件**　调整右栏键盘映射时，在工单页和 PR 页分别打开菜单验证。 [#46781](https://github.com/pingdotgg/t3code/pull/46781) [a9daa0ba](https://github.com/pingdotgg/t3code/commit/a9daa0ba8ef532e855b65c7ff88611021e561fed)

- **命令面板用普通字母找到带笔画的字母**（侧栏与导航）

  本版 paletteSearch.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整模糊匹配时，以不带笔画的输入查找相应名称。 [#46811](https://github.com/pingdotgg/t3code/pull/46811) [e1fe44d2](https://github.com/pingdotgg/t3code/commit/e1fe44d211931d61929ff935888d7e1c1f921db6)

- **右栏宽度足够时显示全部标签**（侧栏与导航）

  已核对 RightPanelTabs.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整标签测量或溢出布局时，改变面板宽度并检查最后一个标签是否露出。 [#46791](https://github.com/pingdotgg/t3code/pull/46791) [d65936e8](https://github.com/pingdotgg/t3code/commit/d65936e8a9f157d595b9daa1f2342782ed701db4)

- **收尾当前打开的委派任务后切换到下一个会话**（侧栏与导航）

  本版 Sidebar.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改收尾后的导航时，分别从子任务行和子任务会话本身执行操作。 [#46745](https://github.com/pingdotgg/t3code/pull/46745) [bdda9cec](https://github.com/pingdotgg/t3code/commit/bdda9cec0775b7014b1592c3690d081a85c24c63)

- **用 Escape 收起键盘聚焦的时间线缩略预览卡**（侧栏与导航）

  本版 TimelineMinimap.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新长会话导航时，从键盘选中预览卡并检查焦点返回。 [#46762](https://github.com/pingdotgg/t3code/pull/46762) [60aff839](https://github.com/pingdotgg/t3code/commit/60aff83980cc96aaf912c62260ca7f8579f34998)

- **右栏标签滚动后仍可拖动聊天标题栏**（侧栏与导航）

  本版 index.css 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改桌面标题栏拖动区域时，先横向滚动标签再拖动相邻空白处。 [#46796](https://github.com/pingdotgg/t3code/pull/46796) [19da14db](https://github.com/pingdotgg/t3code/commit/19da14db03227c02de2b68acb2062cda8769a3ec)

- **Esc 先关闭上下文菜单，再处理下层对话框**（侧栏与导航）

  本版 contextMenuFallback.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整菜单键盘事件时，等底层对话框取得焦点后再打开菜单和子菜单验证。 [#46490](https://github.com/pingdotgg/t3code/pull/46490) [347f551f](https://github.com/pingdotgg/t3code/commit/347f551f11f1704b0cf10a46d1760b16fd7e523f) · [#46592](https://github.com/pingdotgg/t3code/pull/46592) [62cf1fe1](https://github.com/pingdotgg/t3code/commit/62cf1fe15b82ca142b71a762007df98c8edb4564)

- **内嵌会话详情卡随界面字号放大**（侧栏与导航）

  本版的 threadDetailsCardLayout.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整详情卡排版时，检查大字号下的卡片宽度、截断和阅读顺序。 [#46641](https://github.com/pingdotgg/t3code/pull/46641) [a5a39fa8](https://github.com/pingdotgg/t3code/commit/a5a39fa84085ed6faa46f644f304d379a19da7e4)

- **连续按新标签快捷键后仍可从右栏添加工具**（侧栏与导航）

  本版 RightPanelTabs.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改右栏添加菜单时，连续两次按 Mod+T，再选择菜单快捷键。 [#46562](https://github.com/pingdotgg/t3code/pull/46562) [9b27e5a4](https://github.com/pingdotgg/t3code/commit/9b27e5a42424447580a11e1d602fa2d14f472ca8)

- **打开上下文菜单时暂停右栏启动快捷键**（侧栏与导航）

  本版 RightPanelTabs.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改右栏启动器时，在菜单内按数字或启动键并检查焦点归属。 [#46481](https://github.com/pingdotgg/t3code/pull/46481) [1a080490](https://github.com/pingdotgg/t3code/commit/1a080490dae53c7750e229c369556219bbf2f233)

- **设置页的搜索快捷键避开已打开的上下文菜单**（侧栏与导航）

  本版 SettingsSidebarNav.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改设置快捷键时，在上下文菜单内尝试斜杠与 Mod+F。 [#46597](https://github.com/pingdotgg/t3code/pull/46597) [2bc37d97](https://github.com/pingdotgg/t3code/commit/2bc37d97185f461d66de1aaf002cedab522cbdf8)

- **从子菜单移回父菜单时保持菜单打开**（侧栏与导航）

  本版的 contextMenuFallback.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更新上下文菜单指针交互时，从子项斜向移回父菜单。 [#46453](https://github.com/pingdotgg/t3code/pull/46453) [855cd2d2](https://github.com/pingdotgg/t3code/commit/855cd2d2c4c210a502244bf52b9fa486a463889d)

- **容错处理设置链接的无效作用域**（侧栏与导航）

  本版在 settingsScope.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　变更设置路由时，直达带空值或未知 scope 的页面。 [#46320](https://github.com/pingdotgg/t3code/pull/46320) [70d6d9af](https://github.com/pingdotgg/t3code/commit/70d6d9af3bcbc6d5f3a808357a35c8ff33ef6083)

- **缩小侧栏底部提示与图标的间距**（侧栏与导航）

  已核对 SidebarChrome.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整现有配额、机器状态及底部工具布局时，再比较提示行的间距。 [#46435](https://github.com/pingdotgg/t3code/pull/46435) [9b8873a9](https://github.com/pingdotgg/t3code/commit/9b8873a986be48f0f5f143ca8e8fedc82cca031b)

- **查找栏文本避开圆角边缘**（侧栏与导航）

  本版的 input-group.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在窄面板使用长查询检查输入框两端。 [#43962](https://github.com/pingdotgg/t3code/pull/43962) [4d01919e](https://github.com/pingdotgg/t3code/commit/4d01919e679c3e0b8bb2be4f819b1a057d393286)

- **两个修饰键均释放后再隐藏快捷键提示**（侧栏与导航）

  本版的 shortcutModifierState.ts 仍是这笔上游修改之前的版本。

  **重看条件**　按住两个修饰键，分别按不同顺序松开。 [#46290](https://github.com/pingdotgg/t3code/pull/46290) [3085f80c](https://github.com/pingdotgg/t3code/commit/3085f80ccb6315d00ec5b9539c81b4d053a53827)

- **窗口变宽后恢复已保存的右栏宽度**（侧栏与导航）

  本版的 useResizableWidth.ts 仍是这笔上游修改之前的版本。

  **重看条件**　先调窄窗口再扩大，并检查原来的用户设置。 [#46083](https://github.com/pingdotgg/t3code/pull/46083) [f5ece272](https://github.com/pingdotgg/t3code/commit/f5ece272674f65f150fd59eefa2689f39041d7ee)

- **快捷键设置识别 composerEmpty 条件**（侧栏与导航）

  本版的 KeybindingsSettings.logic.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别在空草稿与非空草稿中检查绑定。 [#42986](https://github.com/pingdotgg/t3code/pull/42986) [9a3ad0be](https://github.com/pingdotgg/t3code/commit/9a3ad0bec2eec307b638309570159f29ff50905d)

- **持续按住浮层或用量快捷键时稳定显示**（侧栏与导航）

  本版的 commandPaletteCommands.ts 仍是这笔上游修改之前的版本。

  **重看条件**　长按浮层和用量键并观察重复按键期间的状态。 [#42757](https://github.com/pingdotgg/t3code/pull/42757) [dca3ab20](https://github.com/pingdotgg/t3code/commit/dca3ab2025c15cfa5907757229be894cbc04cd80)

- **窄面板中的提示操作换到正文下方**（侧栏与导航）

  本版的 alert.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　逐步收窄含多个动作的横幅并检查可点击区域。 [#43086](https://github.com/pingdotgg/t3code/pull/43086) [a6b3c2d6](https://github.com/pingdotgg/t3code/commit/a6b3c2d6832bf3e84d1b693cee27f0b375ef5c94)

- **CI 检查结果未变时跳过侧栏行重渲染**（侧栏与导航）

  本版的 pullRequests.ts 仍是这笔上游修改之前的版本。

  **重看条件**　以相同检查结果重复刷新并测量会话行渲染。 [#43117](https://github.com/pingdotgg/t3code/pull/43117) [7cfca025](https://github.com/pingdotgg/t3code/commit/7cfca0252cb0c686af4a73ab5047258c9efce3da)

- **自定义稍后提醒的日历使用应用语言**（侧栏与导航）

  本版的 calendar.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　切换语言后打开自定义日期面板。 [#43792](https://github.com/pingdotgg/t3code/pull/43792) [04770fe6](https://github.com/pingdotgg/t3code/commit/04770fe6c1b16b4e4dae8c06870328ca1cd6b292)

- **时间线缩略预览保持紧凑列表的文本连续**（侧栏与导航）

  本版的 timelineMinimapItems.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在包含紧凑列表的消息上打开缩略预览。 [#43681](https://github.com/pingdotgg/t3code/pull/43681) [abdb695a](https://github.com/pingdotgg/t3code/commit/abdb695a56f917936195525f8fd79993b223bb91)

- **触屏上的面板拉伸区域避开聊天滚动条**（侧栏与导航）

  本版的 RightPanelResizeHandle.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在触屏设备分别滑动滚动条和拖动面板边缘。 [#42852](https://github.com/pingdotgg/t3code/pull/42852) [aacdaba1](https://github.com/pingdotgg/t3code/commit/aacdaba15c98743bd7b4ed1c7c1522aa49db0326)

- **遇到未知快捷键条件时避免意外启用命令**（侧栏与导航）

  本版的 keybindings.ts 仍是这笔上游修改之前的版本。

  **重看条件**　加载带未知条件的旧配置并观察可用命令。 [#43181](https://github.com/pingdotgg/t3code/pull/43181) [be5b14d8](https://github.com/pingdotgg/t3code/commit/be5b14d842f6075624d439b46f7bdb2b6172404f)

- **收尾操作期间相邻会话被删除**（侧栏与导航）

  本版侧栏按项目和自定义分组选择下一个会话，上游用例依赖不同的结果列表。

  **重看条件**　在另一客户端删除位于下一位置的会话，看本机是否正确选择仍存在的会话。 [#48041](https://github.com/pingdotgg/t3code/pull/48041) [629d180b](https://github.com/pingdotgg/t3code/commit/629d180bac6f7a689f3827e177de184794dab886)

- **项目内容搜索采用正确的单复数**（侧栏与导航）

  官方修改与本仓实现改到了同一段代码，涉及 `ProjectContentSearchDialog.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#48658](https://github.com/pingdotgg/t3code/pull/48658) [8d876264](https://github.com/pingdotgg/t3code/commit/8d8762646e0b1d1e6736d6923e5e9f304e5fdabc)

- **侧栏行超宽时保持暂缓菜单开放**（侧栏与导航）

  官方修改与本仓实现改到了同一段代码，涉及 `SidebarThreadRow.tsx`、`fakeEnvironment.ts`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#48716](https://github.com/pingdotgg/t3code/pull/48716) [faa1e257](https://github.com/pingdotgg/t3code/commit/faa1e25734893046e25bd2838e74dbc9857e4075)

- **手机会话列表避开机器负载指示**（侧栏与导航）

  官方与本仓的文件或组件结构不同，涉及 `Toast.tsx`、`HomeRouteScreen.tsx`、`HostPressurePill.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#48747](https://github.com/pingdotgg/t3code/pull/48747) [888b4a47](https://github.com/pingdotgg/t3code/commit/888b4a476460705f29d343c8efdc794141afb677)

- **无图标的检出目录沿用项目图标**（侧栏与导航）

  官方修改与本仓实现改到了同一段代码，涉及 `ThreadNavigationSidebar.tsx`、`thread-list-v2-items.tsx`、`Sidebar.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#48931](https://github.com/pingdotgg/t3code/pull/48931) [456816fe](https://github.com/pingdotgg/t3code/commit/456816fea96f364117e3ef8ff4baf9436b371ce2)

- **部分隐藏的设置搜索结果不会因鼠标悬停而滚动**（侧栏与导航）

  官方修改与本仓实现改到了同一段代码，涉及 `SettingsSidebarNav.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#49000](https://github.com/pingdotgg/t3code/pull/49000) [9e8cf590](https://github.com/pingdotgg/t3code/commit/9e8cf5901e2dc3f44cb4bdeafc52b256d687d4d8)

- **悬停部分可见的侧栏搜索结果时保持位置**（侧栏与导航）

  官方修改与本仓实现改到了同一段代码，涉及 `Sidebar.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#49108](https://github.com/pingdotgg/t3code/pull/49108) [0398b711](https://github.com/pingdotgg/t3code/commit/0398b7119d963dc588f03c9d1197314bc3205e52)

- **侧栏导航设置改为下拉菜单**（侧栏与导航）

  官方与本仓的文件或组件结构不同，涉及 `SidebarNavigationSettings.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#49332](https://github.com/pingdotgg/t3code/pull/49332) [70ec4c2d](https://github.com/pingdotgg/t3code/commit/70ec4c2d737917b35b24889435c2747e86301fc3)

- **内存警告先显示对应机器**（侧栏与导航）

  官方与本仓的文件或组件结构不同，涉及 `HostPressurePill.tsx`、`ThreadHostPressureIcon.tsx`、`SidebarHostPressureWarning.tsx`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#49406](https://github.com/pingdotgg/t3code/pull/49406) [67c6b8a4](https://github.com/pingdotgg/t3code/commit/67c6b8a40522d7fd92271aef8154fac88d9bd0bf)

- **打开会话时复用静默的会话摘要**（侧栏与导航）

  官方修改与本仓实现改到了同一段代码，涉及 `threads.ts`、`Sidebar.tsx`、`threadShell.ts`。

  **重看条件**　在网页和手机检查过滤、当前项目、焦点、滚动位置及快捷键。 [#49475](https://github.com/pingdotgg/t3code/pull/49475) [8855df77](https://github.com/pingdotgg/t3code/commit/8855df77a6511a7226da0145baca6cddcd8bc642)

</details>

<details>
<summary>文件与预览（59）</summary>

- **保存来源页 URL 或标题很长的预览批注**（文件与预览）

  本版的 elementContext.ts 仍是这笔上游修改之前的版本。

  **重看条件**　修改预览批注协议时，把长 URL 和长标题分别加入草稿并重开。 [#46612](https://github.com/pingdotgg/t3code/pull/46612) [81ddaaa0](https://github.com/pingdotgg/t3code/commit/81ddaaa0e96517bbc3545c5b00f3c748e428e7a7) · [#46678](https://github.com/pingdotgg/t3code/pull/46678) [2e424655](https://github.com/pingdotgg/t3code/commit/2e424655e3cdc0e0d8337807d97cd1e6de90bf53)

- **保留助手引用标识里的点段**（文件与预览）

  本版的 assistantCitations.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整引用跳转时，用形似相对路径的标识检查定位结果。 [#46749](https://github.com/pingdotgg/t3code/pull/46749) [3249d18d](https://github.com/pingdotgg/t3code/commit/3249d18d548c284b9247ea3bab20befe5541b6df)

- **在差异统计中将 Vitest 类型测试归为测试文件**（文件与预览）

  已核对 changedFileKind.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新文件分类时，以 .test-d.ts 及常规源码测试对照。 [#46808](https://github.com/pingdotgg/t3code/pull/46808) [41a10792](https://github.com/pingdotgg/t3code/commit/41a10792f491222e5c18fb629785f7f4d72db720)

- **打开 Codex 引用中经过百分号编码的 file URL**（文件与预览）

  已核对 codexFileCitations.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改文件引用解析时，用带空格和非 ASCII 字符的链接打开对应文件。 [#46754](https://github.com/pingdotgg/t3code/pull/46754) [39bc9cf7](https://github.com/pingdotgg/t3code/commit/39bc9cf7754a90195833d9a49b9fc4daa10d81d6)

- **Markdown 提示框忽略注释并识别开头的字节顺序标记**（文件与预览）

  本版 wordsHast.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新提示框解析时，分别输入 HTML 注释里的标记和带 BOM 的实际提示框。 [#46710](https://github.com/pingdotgg/t3code/pull/46710) [fafe64b4](https://github.com/pingdotgg/t3code/commit/fafe64b436ad9a1b0d27422d9cc5f25fab4ec077) · [#46748](https://github.com/pingdotgg/t3code/pull/46748) [47e9e6bf](https://github.com/pingdotgg/t3code/commit/47e9e6bf714ad0ea1ee772faad5d9ac16d6befd9)

- **保留 POSIX Markdown 图片文件名中编码的反斜杠**（文件与预览）

  本版 markdownLinks.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动本地资源 URL 时，以实际含反斜杠的文件名验证。 [#46692](https://github.com/pingdotgg/t3code/pull/46692) [8eac85d8](https://github.com/pingdotgg/t3code/commit/8eac85d87ce9d5a4c23d7ac1f02808ecf89bd110)

- **主题适配图片接受含额外空格的媒体查询**（文件与预览）

  已核对 markdownHast.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整 Markdown 图片选择时，对照明暗主题与不同空白写法。 [#46763](https://github.com/pingdotgg/t3code/pull/46763) [ba31532c](https://github.com/pingdotgg/t3code/commit/ba31532c4e99c753dff4fdd7f5ffc47b4e91a1d6)

- **打开包含多个成员的 gzip 文件**（文件与预览）

  本版 binaryPreview.worker.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动压缩文件预览时，将多段有效 gzip 数据拼接后读取全部内容。 [#46789](https://github.com/pingdotgg/t3code/pull/46789) [307fa317](https://github.com/pingdotgg/t3code/commit/307fa3171ba50adf551c985f7d1cb347ea9d41d6)

- **按 Linux MIME 类型预览 TypeScript、Perl、awk 和 csh 脚本**（文件与预览）

  本版 filePreview.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　扩展预览类型时，用 Linux 返回的对应 MIME 和实际文件内容做对照。 [#46563](https://github.com/pingdotgg/t3code/pull/46563) [a1181e85](https://github.com/pingdotgg/t3code/commit/a1181e85c77c496e2f7b0e6cc9f2a354fdbeec81) · [#46619](https://github.com/pingdotgg/t3code/pull/46619) [99d0fc3c](https://github.com/pingdotgg/t3code/commit/99d0fc3c4adcfd12413c84cf3780cb434044ee79)

- **列出文件时保留文件名末尾的空格**（文件与预览）

  本版 project.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动项目文件名协议时，验证磁盘名称经服务端列表到客户端仍逐字相同。 [#46524](https://github.com/pingdotgg/t3code/pull/46524) [f44640c0](https://github.com/pingdotgg/t3code/commit/f44640c005393495b0148bd812f30a5e97bebf3a)

- **对不能播放的 AIFF 附件提供保存操作**（文件与预览）

  本版的 AttachmentFilePreview.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　修改音频预览支持格式时，对照附件与文件面板中的 AIFF。 [#46346](https://github.com/pingdotgg/t3code/pull/46346) [390b7ee4](https://github.com/pingdotgg/t3code/commit/390b7ee49dd61c6d08f77e500bca3ee463a33116)

- **点击内容搜索选项后保持输入框焦点**（文件与预览）

  已核对 ProjectContentSearchDialog.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新内容搜索控件时，切换选项后继续键入查询。 [#46417](https://github.com/pingdotgg/t3code/pull/46417) [85a49ec6](https://github.com/pingdotgg/t3code/commit/85a49ec6ef121b15ba987e46781cb936c9ebf793)

- **大表格预览用空格上下翻页时连续显示各行**（文件与预览）

  本版 VirtualTablePreview.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动虚拟表格键盘导航时，对照两次翻页交接处的行号。 [#46434](https://github.com/pingdotgg/t3code/pull/46434) [f03e5116](https://github.com/pingdotgg/t3code/commit/f03e5116b2da8cbbeb4d47a19eeca549b28e0d65)

- **新会话的差异面板显示已修改图片预览**（文件与预览）

  本版 DiffPanel.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改差异面板的附件加载时，在尚无消息的新会话打开图片变更。 [#46433](https://github.com/pingdotgg/t3code/pull/46433) [cab0426e](https://github.com/pingdotgg/t3code/commit/cab0426e6b4323b8e15a2b72ae754ccad9f1d5aa)

- **验证笔记本输出对填充型 CSI 擦除序列的处理**（文件与预览）

  本版在 notebookOutput.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　更新终端输出或 Notebook 解析时，用上游覆盖的多种 CSI 写法回放。 [#46441](https://github.com/pingdotgg/t3code/pull/46441) [8bfed053](https://github.com/pingdotgg/t3code/commit/8bfed053bd9b19b4edc08b749bd9b22a058f2770)

- **识别用 env -a 或 --argv0 指定解释器的脚本**（文件与预览）

  已核对 fileHeaderMimeType.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　下次改文件类型识别时，以这两种 shebang 分别打开无扩展名脚本。 [#46324](https://github.com/pingdotgg/t3code/pull/46324) [d66e0a1e](https://github.com/pingdotgg/t3code/commit/d66e0a1e5297afef6d8010463893a3ebfddd98e8)

- **独立 picture 图片的加载和失败占位**（文件与预览）

  本版 markdownHast.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整 Markdown 媒体渲染时，分别打开正常和失效的独立 picture 图片。 [#43722](https://github.com/pingdotgg/t3code/pull/43722) [18757dfd](https://github.com/pingdotgg/t3code/commit/18757dfdb244070f4037953cb08f0350fe5d31ec)

- **复制 MIME 参数含 base64 字样的内联 PNG**（文件与预览）

  本版的 mediaContent.ts 仍是这笔上游修改之前的版本。

  **重看条件**　比较含普通参数和编码参数的合法内联图像。 [#45546](https://github.com/pingdotgg/t3code/pull/45546) [6d7c4544](https://github.com/pingdotgg/t3code/commit/6d7c454498ba5cd9b831348f5e44ffa94a8df4c3)

- **聊天画布收窄时浮动预览保持在输入框上方**（文件与预览）

  本版的 previewMiniPlayerLayout.ts 仍是这笔上游修改之前的版本。

  **重看条件**　打开浮动预览，逐步收窄聊天区域并检查层级。 [#46229](https://github.com/pingdotgg/t3code/pull/46229) [ac130f90](https://github.com/pingdotgg/t3code/commit/ac130f90fa3b5a8c055b4ea54bc0ac7f3bdc4b7a)

- **即使方向信息在帧头之后也按正确朝向显示 JPEG**（文件与预览）

  本版的 imageDimensions.ts 仍是这笔上游修改之前的版本。

  **重看条件**　使用元数据顺序不同的照片比较预览。 [#45890](https://github.com/pingdotgg/t3code/pull/45890) [79eae1a7](https://github.com/pingdotgg/t3code/commit/79eae1a75186ee2887bd7dc56e3ef8d7115cec7b)

- **POSIX 文件搜索结果保留名称中的字面反斜杠**（文件与预览）

  本版的 filePathDisplay.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用实际含反斜杠的文件名检查结果与打开位置。 [#46164](https://github.com/pingdotgg/t3code/pull/46164) [360ade60](https://github.com/pingdotgg/t3code/commit/360ade60cbf743d01039f3a8f09d11c636fedefb)

- **聊天表格复制成 PNG 时保留复选框**（文件与预览）

  本版的 tablePng.ts 仍是这笔上游修改之前的版本。

  **重看条件**　将含勾选和未勾选项的表格导出成图。 [#45311](https://github.com/pingdotgg/t3code/pull/45311) [46962185](https://github.com/pingdotgg/t3code/commit/469621856509485e95d0bdbef4aa7ff54e6c9701)

- **压缩包内的空文件和目录显示零字节**（文件与预览）

  本版的 attachments.ts 仍是这笔上游修改之前的版本。

  **重看条件**　预览含空文件和空目录的归档并核对大小。 [#42900](https://github.com/pingdotgg/t3code/pull/42900) [0f55a0dc](https://github.com/pingdotgg/t3code/commit/0f55a0dc37aa0e79846106f9cf9f4df88cdb8b7c)

- **保留反引号包围的提示块内的换行**（文件与预览）

  本版的 assistantInsights.ts 仍是这笔上游修改之前的版本。

  **重看条件**　使用多行提示块比较渲染文本与原文。 [#42691](https://github.com/pingdotgg/t3code/pull/42691) [07276c41](https://github.com/pingdotgg/t3code/commit/07276c41971d7b985b1e836c22948674a3ab9971)

- **文本方向判断忽略文首字节顺序标记**（文件与预览）

  本版在 markdownDocument.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在带 BOM 的非 RTL 段落检查排版方向。 [#43473](https://github.com/pingdotgg/t3code/pull/43473) [002ad240](https://github.com/pingdotgg/t3code/commit/002ad240caad0a0237e901032b1736fee3ce4fc6)

- **仅用回车换行时识别已结束的聊天代码围栏**（文件与预览）

  本版的 MarkdownCodeBlock.logic.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在聊天中渲染使用旧式回车换行的多段代码。 [#44072](https://github.com/pingdotgg/t3code/pull/44072) [d2c7c73a](https://github.com/pingdotgg/t3code/commit/d2c7c73ab5c46e0174b3e707791c94ab7229b1dc)

- **复制文件名含竖线的 Codex 引用时保持表格结构**（文件与预览）

  本版的 codexFileCitations.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在表格单元格引用带竖线的文件并复制整行。 [#43765](https://github.com/pingdotgg/t3code/pull/43765) [82149221](https://github.com/pingdotgg/t3code/commit/82149221e7f789ac2a7cd59a6210bea01a9ee40e)

- **空的 Markdown frontmatter 后面仍显示正文**（文件与预览）

  本版的 markdownFrontmatter.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别预览空和非空的 frontmatter 文档。 [#43115](https://github.com/pingdotgg/t3code/pull/43115) [c1b32547](https://github.com/pingdotgg/t3code/commit/c1b3254791f809402d256d33fd94ffe224b5cb98)

- **识别无扩展名的空 ZIP 文件**（文件与预览）

  本版的 fileHeaderMimeType.ts 仍是这笔上游修改之前的版本。

  **重看条件**　使用空 ZIP 与空普通文件比对类型和预览。 [#42899](https://github.com/pingdotgg/t3code/pull/42899) [831f2408](https://github.com/pingdotgg/t3code/commit/831f2408825c1c79ddb4e1256d8fe9ba9234befc)

- **解析 HTML 引号属性内含尖括号的站点图标**（文件与预览）

  本版的 ProjectFaviconResolver.ts 仍是这笔上游修改之前的版本。

  **重看条件**　读取含这种属性的页面并检查所选 favicon。 [#44006](https://github.com/pingdotgg/t3code/pull/44006) [e0fd8f67](https://github.com/pingdotgg/t3code/commit/e0fd8f67f52314a7f88fcee1d8da97069f2e71b4)

- **文件大小舍入后显示合适的小数位**（文件与预览）

  本版的 formatBytes.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在约十 KB 的进位边界核对文件大小。 [#42682](https://github.com/pingdotgg/t3code/pull/42682) [072611f6](https://github.com/pingdotgg/t3code/commit/072611f65fc3b77f13909ce451e87c3e265d8b05)

- **来宾附件名截短时保留完整字符**（文件与预览）

  本版的 guestAttachments.ts 仍是这笔上游修改之前的版本。

  **重看条件**　以客人身份打开名称含长 emoji 的文件。 [#43877](https://github.com/pingdotgg/t3code/pull/43877) [78de9d80](https://github.com/pingdotgg/t3code/commit/78de9d80eda888024e62417f76124e33141582ed)

- **索引建立期间也能搜索长行的全部内容**（文件与预览）

  本版的 WorkspaceSearchIndex.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在索引完成前后检索超长行尾部的词。 [#43904](https://github.com/pingdotgg/t3code/pull/43904) [0b42e2e2](https://github.com/pingdotgg/t3code/commit/0b42e2e2febf51627d6c150be686c02d26ef2739)

- **Markdown 文首字节顺序标记不改变数学公式位置**（文件与预览）

  本版的 markdownMath.ts 仍是这笔上游修改之前的版本。

  **重看条件**　预览带 BOM 和行内公式的文档。 [#43453](https://github.com/pingdotgg/t3code/pull/43453) [b1cd22b2](https://github.com/pingdotgg/t3code/commit/b1cd22b2f3d17e358c102959e5f64c896cc5e83b)

- **Markdown 块遵循内嵌 HTML 声明的文本方向**（文件与预览）

  本版的 markdownTextDirection.ts 仍是这笔上游修改之前的版本。

  **重看条件**　预览显式指定文本方向的片段。 [#44375](https://github.com/pingdotgg/t3code/pull/44375) [a27ad36d](https://github.com/pingdotgg/t3code/commit/a27ad36daa3e05d88486f8f0296635709b7d195a)

- **高亮跨 PDF 文本片段的希腊语搜索结果**（文件与预览）

  本版的 pdfLayout.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在拆成多个文字片段的希腊语单词上搜索。 [#43964](https://github.com/pingdotgg/t3code/pull/43964) [76531c91](https://github.com/pingdotgg/t3code/commit/76531c91d566dd844cfa111f2f20774774fa4630)

- **桌面元素选择器截取预览时保留完整字符**（文件与预览）

  本版的 PickPreload.ts 仍是这笔上游修改之前的版本。

  **重看条件**　选择长文本元素，将双单元字符放在摘要边界。 [#42642](https://github.com/pingdotgg/t3code/pull/42642) [226113fe](https://github.com/pingdotgg/t3code/commit/226113fee0682579155702b9e182c5a893aabbcf)

- **含字面反斜杠的 POSIX 工作区中正确定位相对文件链接**（文件与预览）

  本版在 fileLinks.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　从含反斜杠目录打开实际存在的相对文件。 [#43753](https://github.com/pingdotgg/t3code/pull/43753) [b6a054a9](https://github.com/pingdotgg/t3code/commit/b6a054a92b27f75803fa54a28aff4add6786777d)

- **重新打开文件时看到另一台设备保存的内容**（文件与预览）

  本版的 projectCommands.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在第二个客户端保存，再在第一个客户端重开。 [#43463](https://github.com/pingdotgg/t3code/pull/43463) [37096abc](https://github.com/pingdotgg/t3code/commit/37096abc12c0b0f193b5bb15499ff83d2560f24c)

- **流式 Markdown 在列表内缓存尚未闭合的围栏**（文件与预览）

  本版的 assistantStreaming.ts 仍是这笔上游修改之前的版本。

  **重看条件**　逐段接收列表中的代码块并观察闭合前后的显示。 [#44656](https://github.com/pingdotgg/t3code/pull/44656) [66d2d73a](https://github.com/pingdotgg/t3code/commit/66d2d73a8358c8abe95a7a64ea69c4d9600990b6)

- **SQLite 预览分页时保持键盘焦点**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `fileSurfaceChrome.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48142](https://github.com/pingdotgg/t3code/pull/48142) [58fdc24e](https://github.com/pingdotgg/t3code/commit/58fdc24e67a79c7fc5bbfa27a94978a4e6526963)

- **删除侧聊后不再重新打开旧标签**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `useRightPanelSurfaceClose.ts`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48356](https://github.com/pingdotgg/t3code/pull/48356) [8b955898](https://github.com/pingdotgg/t3code/commit/8b9558986e8703bfb91c44ae0ae1b5052d732598)

- **滚动时取消等待排版的 Word 目录跳转**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `OfficePages.tsx`、`WordDocument.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48457](https://github.com/pingdotgg/t3code/pull/48457) [b2d430e7](https://github.com/pingdotgg/t3code/commit/b2d430e7b19da051ffcd9c271c3d343e5f7e45f5)

- **表格切换超时时保留原滚动位置**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `Spreadsheet.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48460](https://github.com/pingdotgg/t3code/pull/48460) [dd458e85](https://github.com/pingdotgg/t3code/commit/dd458e8549a35ca72a0e27a22df4a72eb70552c8)

- **文件面板的文稿预览使用一行工具栏**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `AttachmentFilePreview.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48520](https://github.com/pingdotgg/t3code/pull/48520) [6ba504aa](https://github.com/pingdotgg/t3code/commit/6ba504aad18276b80c9a7ed334ee1ce9f5374da2)

- **流式预览页自行处理撤销快捷键**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `GuestInput.ts`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48640](https://github.com/pingdotgg/t3code/pull/48640) [c87ab1db](https://github.com/pingdotgg/t3code/commit/c87ab1dbfb1b9e317c8f903749d5cb7b15681e64)

- **其他客户端关闭终端后移除后台终端标签**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `rightPanelStore.ts`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48802](https://github.com/pingdotgg/t3code/pull/48802) [ec5b28fd](https://github.com/pingdotgg/t3code/commit/ec5b28fd0b4f3310519fbf945ee1e033deee1225)

- **离开后返回仍能取消旧的 Word 目录跳转**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `WordDocument.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48858](https://github.com/pingdotgg/t3code/pull/48858) [a4a43327](https://github.com/pingdotgg/t3code/commit/a4a4332704e70ba03a3d8c48b2d54aa91fd512df)

- **以实际编码打开 HTML 页面源码**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `FilePreviewPanel.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48902](https://github.com/pingdotgg/t3code/pull/48902) [735b6a32](https://github.com/pingdotgg/t3code/commit/735b6a32e67e6e823cd7d6ce6799d4755cf5bfb6)

- **表格切换超时后保留原选区**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `Spreadsheet.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48892](https://github.com/pingdotgg/t3code/pull/48892) [316f8edd](https://github.com/pingdotgg/t3code/commit/316f8edd9c6b32182ed7cdd285c3b6cf12a4475b)

- **PowerPoint 预览末页附近不再多跳一页**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `OfficePages.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#48984](https://github.com/pingdotgg/t3code/pull/48984) [369a4474](https://github.com/pingdotgg/t3code/commit/369a4474c5fc3012e381ab92aeb80e210185add5)

- **表格和大文本预览保留修饰方向键**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `VirtualTablePreview.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49042](https://github.com/pingdotgg/t3code/pull/49042) [7e1d3747](https://github.com/pingdotgg/t3code/commit/7e1d3747621e9a8d50deea1884c49ac1028f4426)

- **自动换行控件出现时保持预览按钮位置**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `AttachmentFilePreview.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49143](https://github.com/pingdotgg/t3code/pull/49143) [3e1c47be](https://github.com/pingdotgg/t3code/commit/3e1c47bef29cac250d696b116cb701993920e826)

- **将预览中的文件直接加入聊天草稿**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `ThreadRouteScreen.tsx`、`mediaActions.ts`、`use-composer-attachment-actions.ts`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#47797](https://github.com/pingdotgg/t3code/pull/47797) [5113a690](https://github.com/pingdotgg/t3code/commit/5113a69098310617f87dc6341e86309ab465865e)

- **清理远程地址、MCP 请求头和标注中的登录信息**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `PickPreload.ts`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [32fd940d](https://github.com/pingdotgg/t3code/commit/32fd940de5cae9cda0d9f7d92e77697ddeb72fdb)

- **文件读取结果使用独立代码查看器**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `TimelineWorkEntryRow.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49341](https://github.com/pingdotgg/t3code/pull/49341) [2228b5f7](https://github.com/pingdotgg/t3code/commit/2228b5f7e732b42110313308f4f6358eacfcf4e5)

- **全屏 HTML 预览自动获得焦点**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `HtmlRenderFrame.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49356](https://github.com/pingdotgg/t3code/pull/49356) [6124e549](https://github.com/pingdotgg/t3code/commit/6124e54940765274c2e3d76f50b6980e3e8cc83d)

- **渲染视图隐藏旧的源码截断提示**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `AttachmentFilePreview.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49370](https://github.com/pingdotgg/t3code/pull/49370) [8f68a97b](https://github.com/pingdotgg/t3code/commit/8f68a97b4d5dd4e9b960597d95210a37bd056303)

- **用户确认后载入超过默认上限的文件**（文件与预览）

  官方修改与本仓实现改到了同一段代码，涉及 `ZipArchiveView.tsx`、`AttachmentFilePreview.tsx`、`PdfViewer.tsx`。

  **重看条件**　在实际文件或预览面板中验证打开、编辑、切页、返回及失败状态。 [#49470](https://github.com/pingdotgg/t3code/pull/49470) [7c5298b9](https://github.com/pingdotgg/t3code/commit/7c5298b96a40ed417c7d2262290df5a8b389a971)

</details>

<details>
<summary>工单与 PR（82）</summary>

- **关闭 PR 检出通知时取消后续会话切换**（工单与 PR）

  本版 usePullRequestActions.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更改检出完成后的导航时，在操作进行中先关闭通知。 [#46801](https://github.com/pingdotgg/t3code/pull/46801) [35b6c5fd](https://github.com/pingdotgg/t3code/commit/35b6c5fd3c23b4bb4d2753c226d6037293103828)

- **切换会话时关闭原会话的关联 PR 对话框**（工单与 PR）

  本版 LinkPullRequestDialog.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改 PR 关联入口时，在打开选择器后切换到另一个会话。 [#46699](https://github.com/pingdotgg/t3code/pull/46699) [97d727c2](https://github.com/pingdotgg/t3code/commit/97d727c2364ee4650d705b3ae0eaeb0644ee6c80)

- **关联 PR 标签显示最新状态**（工单与 PR）

  本版的 LinkedPullRequestList.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　改变 PR 状态缓存时，让关联标签打开期间的 PR 状态发生更新。 [#46815](https://github.com/pingdotgg/t3code/pull/46815) [9e2a512c](https://github.com/pingdotgg/t3code/commit/9e2a512c04edac672163e048ff4c1d1e7ac9cde8)

- **取消关联分支 PR 后搜索和评论链接保持取消状态**（工单与 PR）

  本版的 packages/client-runtime/src/threadPullRequests.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整 PR 自动关联时，分别从分支、评论链接和会话搜索检查解除关联是否持久。 [#46662](https://github.com/pingdotgg/t3code/pull/46662) [dad11991](https://github.com/pingdotgg/t3code/commit/dad11991316523c2f467a832c92d285217a17963) · [#46814](https://github.com/pingdotgg/t3code/pull/46814) [ae3de2b0](https://github.com/pingdotgg/t3code/commit/ae3de2b0e757d3b518d0e140afdf2655f3bc1338)

- **打开命令面板时收起 PR 编辑框**（工单与 PR）

  本版的 PullRequestComposer.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　改动命令面板入口时，从 PR 编辑框启动并核对焦点与未发送内容。 [#46712](https://github.com/pingdotgg/t3code/pull/46712) [70224ca5](https://github.com/pingdotgg/t3code/commit/70224ca53074d3f76ac97ef7d51838d5c0c98e85)

- **PR 页菜单打开时保持搜索快捷键焦点**（工单与 PR）

  已核对 PullRequestsColumn.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　变更 PR 页快捷键时，在弹出菜单中按 Mod+F。 [#46691](https://github.com/pingdotgg/t3code/pull/46691) [2ad902fd](https://github.com/pingdotgg/t3code/commit/2ad902fd9ac98f960a7c960f4adfd2b599f7f25f)

- **截短 PR 搜索词时保留完整 emoji**（工单与 PR）

  已核对 PullRequestListEmptyState.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改 PR 空结果视图时，在展示长度边界输入旗帜与连接 emoji。 [#46855](https://github.com/pingdotgg/t3code/pull/46855) [9feac495](https://github.com/pingdotgg/t3code/commit/9feac495f58562c60ab1dccf8cf3b3cee8433d8a)

- **保留 PR 引用定义中跨行的引用标签**（工单与 PR）

  已核对 wordsHast.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　改动 PR 评论 Markdown 时，在多层引用中定义跨行链接并验证跳转。 [#46772](https://github.com/pingdotgg/t3code/pull/46772) [63c11eaa](https://github.com/pingdotgg/t3code/commit/63c11eaa963221af3cf6fb8bb9af5b5187ff35ea)

- **Bitbucket 审阅人选择跨过首批五十位成员**（工单与 PR）

  本版的 BitbucketPullRequestApi.ts 仍是这笔上游修改之前的版本。

  **重看条件**　接入成员较多的工作区时，用位于后续分页的成员验证。 [#46223](https://github.com/pingdotgg/t3code/pull/46223) [97811c91](https://github.com/pingdotgg/t3code/commit/97811c91c1d1eb8661abc977777a7192ce34d5fe)

- **Forgejo 标签选择器包含组织级标签**（工单与 PR）

  已核对 ForgejoPullRequestProvider.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　在组织仓库维护标签时，对照项目级与组织级标签的读取和写回。 [#46497](https://github.com/pingdotgg/t3code/pull/46497) [aef9eb97](https://github.com/pingdotgg/t3code/commit/aef9eb97b459ef7b0d7b4fdba3554b0447504bbf)

- **GitLab 工单改名活动保留多行标题**（工单与 PR）

  已核对 gitLabIssueJson.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　改动 GitLab 活动解析时，验证改名前后标题均为多行的记录。 [#46622](https://github.com/pingdotgg/t3code/pull/46622) [a7256d68](https://github.com/pingdotgg/t3code/commit/a7256d68238adb00583cd51fa66256d1f1b6e944)

- **嵌套 GitLab 合并请求优先匹配正确的托管驱动**（工单与 PR）

  本版的 registry.ts 仍是这笔上游修改之前的版本。

  **重看条件**　修改托管平台识别时，使用与 GitHub 路径前缀重叠的 GitLab 子组链接。 [#46560](https://github.com/pingdotgg/t3code/pull/46560) [3abbeba5](https://github.com/pingdotgg/t3code/commit/3abbeba582d8c6f442a168561f6cc65bebd2c8e0)

- **重建 GitLab 合并请求补丁时保留文件模式**（工单与 PR）

  本版的 gitLabMergeRequestJson.ts 仍是这笔上游修改之前的版本。

  **重看条件**　改动 GitLab 补丁转换时，用只改变可执行位的提交检查。 [#46495](https://github.com/pingdotgg/t3code/pull/46495) [91835965](https://github.com/pingdotgg/t3code/commit/918359656f38c7b77f05f5bf7a39c1796c39379c)

- **内联审查评论保留文件名两端的空格**（工单与 PR）

  本版的 tanStackSourceJson.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整各托管平台的评论转换时，定位含前导或尾随空格的文件。 [#46500](https://github.com/pingdotgg/t3code/pull/46500) [d0e786c6](https://github.com/pingdotgg/t3code/commit/d0e786c6309c9dcacc04af461198dd698407529d)

- **指针停留在工单行时提前加载详情**（工单与 PR）

  本版的 usePullRequestIntentPrefetch.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整工单详情加载时，同时检查网络请求、列表滚动和移开指针后的行为。 [#46579](https://github.com/pingdotgg/t3code/pull/46579) [fda1c301](https://github.com/pingdotgg/t3code/commit/fda1c3015d4f43c7a12dcdb017d7418c1345b7cd)

- **让可点击的工单行与 PR 行使用一致的指针**（工单与 PR）

  本版 IssueRow.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整列表行交互时，检查工单及 PR 的可点击区域。 [#46553](https://github.com/pingdotgg/t3code/pull/46553) [9eba01ec](https://github.com/pingdotgg/t3code/commit/9eba01ec86cd47b104298accbacffd572f289196)

- **处理合并署名时保留混合换行及代码围栏**（工单与 PR）

  本版的 mergeMessage.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更新合并消息清理时，比较混合换行、Unicode 分隔符和包含署名示例的代码块。 [#46620](https://github.com/pingdotgg/t3code/pull/46620) [0d0c7442](https://github.com/pingdotgg/t3code/commit/0d0c744248a803a03c05fb662ced746a1c825fdd) · [#46649](https://github.com/pingdotgg/t3code/pull/46649) [3ed86fdb](https://github.com/pingdotgg/t3code/commit/3ed86fdbe692de3c5dc9a4b54e54fbb8eba33945)

- **选择 PR 作者时替换搜索框里已有的作者条件**（工单与 PR）

  已核对 PullRequestFilterSearchScreen.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　改动作者筛选时，先键入 author 限定词再选择另一位作者。 [#43968](https://github.com/pingdotgg/t3code/pull/43968) [a32c694d](https://github.com/pingdotgg/t3code/commit/a32c694d81ce8013b43a37458e1a76f5461d08e1)

- **点击某个文件头只折叠对应的 PR 差异**（工单与 PR）

  本版的 diffHeaderClick.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更新审查文件列表时，在多个相似文件头之间切换。 [#44079](https://github.com/pingdotgg/t3code/pull/44079) [c1014376](https://github.com/pingdotgg/t3code/commit/c1014376b17b2014d52366044f4ab533646b70fa)

- **在 GitCafe 查看工单**（工单与 PR）

  本版有 GitCafe 仓库与 PR 适配器，尚无该补丁增加的 GitCafeIssueTracker。

  **重看条件**　扩展 GitCafe 工单支持时，核对提供方注册、权限、服务端查询及两端入口。 [#39158](https://github.com/pingdotgg/t3code/pull/39158) [130c545c](https://github.com/pingdotgg/t3code/commit/130c545c34957b30d5f58cf46bb4aa252516c501)

- **离开工单再返回时恢复未发送评论**（工单与 PR）

  本版的 environment-owned-data-cleanup.ts 仍是这笔上游修改之前的版本。

  **重看条件**　改动工单评论编辑器时，连同评论正文、受众和环境切换一起验证。 [#46405](https://github.com/pingdotgg/t3code/pull/46405) [e5384f2b](https://github.com/pingdotgg/t3code/commit/e5384f2bb165a0f8cb39ab5dd0a22ec9895d435a)

- **手机正确显示与对象属性同名的 PR 标签颜色**（工单与 PR）

  本版 PullRequestFilterSearchScreen.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动标签颜色索引时，验证 `constructor` 和 `__proto__` 等合法标签名。 [#43913](https://github.com/pingdotgg/t3code/pull/43913) [ec29fb35](https://github.com/pingdotgg/t3code/commit/ec29fb35d5a76fc244cd50553575b4a25f83fd0e)

- **选择关联 PR 时匹配希腊语两种小写 sigma**（工单与 PR）

  已核对 queries.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改 PR 引用搜索时，用词中和词尾两种小写形式检索同一条记录。 [#46412](https://github.com/pingdotgg/t3code/pull/46412) [10c0ada6](https://github.com/pingdotgg/t3code/commit/10c0ada6eed889f03fe7b0161696d6584636eabb)

- **过滤 PR 列表链接里无效的筛选、排序和标识**（工单与 PR）

  本版 pullRequestListPreferences.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新 PR 深链接时，检查无效参数与已保存的列表筛选。 [#46354](https://github.com/pingdotgg/t3code/pull/46354) [10fb3fbc](https://github.com/pingdotgg/t3code/commit/10fb3fbcaac80f4da0868396c7335fb07c94ff6d)

- **PR 搜索跳过不支持的 GitHub 限定词**（工单与 PR）

  已核对 pullRequestQuery.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　扩大搜索语法时，验证已支持条件和未知限定词同时出现的查询。 [#46353](https://github.com/pingdotgg/t3code/pull/46353) [aea941a3](https://github.com/pingdotgg/t3code/commit/aea941a36ebfc51f33a9e68c1e5f8e5f4d2b6561)

- **首次看到失败检查时正确判断 CI 已完成**（工单与 PR）

  本版 pullRequestWatch.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　变更 PR 监听时，以其他检查先结束、失败检查最后出现的顺序验收。 [#46399](https://github.com/pingdotgg/t3code/pull/46399) [00f30d53](https://github.com/pingdotgg/t3code/commit/00f30d532038cd23ac6972532267d9f4438d9cad)

- **在私有 TanStack Source 仓库加载 PR 图片**（工单与 PR）

  本版的 FilePreviewSession.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　接入该平台私有媒体时，验证服务端凭据与两端的媒体读取路径。 [#46476](https://github.com/pingdotgg/t3code/pull/46476) [951ac71a](https://github.com/pingdotgg/t3code/commit/951ac71a85ed652d2e71471ce4d5dac6051e92d2)

- **Azure DevOps PR 分支名保留不换行空格**（工单与 PR）

  本版在 azureDevOpsPullRequestJson.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　读取名称使用不换行空格的分支及其 PR。 [#45722](https://github.com/pingdotgg/t3code/pull/45722) [594e00df](https://github.com/pingdotgg/t3code/commit/594e00df5a26c8401d322abd4e676ff82d8596e8)

- **CI 日志截断后保留有效 Unicode**（工单与 PR）

  本版的 PullRequestProvider.ts 仍是这笔上游修改之前的版本。

  **重看条件**　查看边界处包含多单元字符的长日志。 [#45663](https://github.com/pingdotgg/t3code/pull/45663) [79ffc15e](https://github.com/pingdotgg/t3code/commit/79ffc15efeb60ebda046ed4fb81751affacb6030)

- **跳到已删除的差异行时避免展开无关上下文**（工单与 PR）

  本版的 useCodeViewFileReveal.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在大型折叠差异中定位一条删除行。 [#45258](https://github.com/pingdotgg/t3code/pull/45258) [f98130d9](https://github.com/pingdotgg/t3code/commit/f98130d9b5518d36d789b0c718ba7e96a55c4397)

- **编辑 PR 链接输入后清掉过时的解析错误**（工单与 PR）

  本版的 PullRequestThreadDialog.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　输入一次无法解析的链接，再改为有效地址。 [#45095](https://github.com/pingdotgg/t3code/pull/45095) [be869a0f](https://github.com/pingdotgg/t3code/commit/be869a0f49977b275b03f3afc0ba2d6f803e3966)

- **较长的搜索词保留上次使用的列表筛选**（工单与 PR）

  本版在 issueListPreferences.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　设置筛选后输入长查询，再切回列表。 [#45278](https://github.com/pingdotgg/t3code/pull/45278) [826ca1d2](https://github.com/pingdotgg/t3code/commit/826ca1d231e5e76087bdcdb2cd51aad66546be37)

- **PR 页搜索快捷键避开已打开的对话框**（工单与 PR）

  本版的 PullRequestsColumn.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在 PR 的编辑对话框中按 Mod+F。 [#45375](https://github.com/pingdotgg/t3code/pull/45375) [3bd3d172](https://github.com/pingdotgg/t3code/commit/3bd3d17277f599d5e18ab0d0f5874ca3e36d38c9)

- **PR 链接中的数字型仓库或主机参数**（工单与 PR）

  本版在 usePullRequestListView.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　直接打开参数为数字的页面地址并检查路由反馈。 [#46189](https://github.com/pingdotgg/t3code/pull/46189) [3d3b66f1](https://github.com/pingdotgg/t3code/commit/3d3b66f186f2e55c36f4994c697d9905dc326545)

- **会话回退后继续等待关联 PR 的监听结果**（工单与 PR）

  本版的 orchestrationV2PendingBackgroundWork.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在 PR 监听进行中回退会话并查看后续状态。 [#46279](https://github.com/pingdotgg/t3code/pull/46279) [218db096](https://github.com/pingdotgg/t3code/commit/218db096c6e9baeb04296cf6638bebaa7256a20a)

- **审查指南读取失败时显示错误状态**（工单与 PR）

  本版在 reviewGuideState.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在运行状态缓存存在时让本次读取失败。 [#45404](https://github.com/pingdotgg/t3code/pull/45404) [21d6dcb6](https://github.com/pingdotgg/t3code/commit/21d6dcb68678f14473035a1876701c3c6f860c0a)

- **保存审查指南时保留文件名的空白字符**（工单与 PR）

  本版的 pullRequestReviewGuide.ts 仍是这笔上游修改之前的版本。

  **重看条件**　使用名称含前导或尾随空白的文件保存并重新打开指南。 [#46310](https://github.com/pingdotgg/t3code/pull/46310) [fa51871b](https://github.com/pingdotgg/t3code/commit/fa51871bc01f1fe20c24c5e6e63a93760fb3a219)

- **审查指南一行差异的进度文案**（工单与 PR）

  本版的 GuideExcerpt.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　打开只有一行差异的摘录。 [#46271](https://github.com/pingdotgg/t3code/pull/46271) [77eb399f](https://github.com/pingdotgg/t3code/commit/77eb399f8ebd00829c06b5431d990777f85fee1a)

- **从关联项取消链接时保留当前滚动位置**（工单与 PR）

  本版的 workspaceFocus.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在较长列表中部解除关联后检查位置。 [#46042](https://github.com/pingdotgg/t3code/pull/46042) [e4c315a8](https://github.com/pingdotgg/t3code/commit/e4c315a896942c5138ab42e01efe2f86d9e0d0d6)

- **Azure DevOps 命令保留仓库、分支和 PR 引用的参数边界**（工单与 PR）

  本版在 AzureDevOpsCli.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　调整 az 命令适配时，核对合法名称作为数据参数的传递方式。 [#43646](https://github.com/pingdotgg/t3code/pull/43646) [b5c725b2](https://github.com/pingdotgg/t3code/commit/b5c725b27d89dd173df04e87ed928a47494e8402)

- **Azure DevOps 项目与仓库同名时匹配正确 PR**（工单与 PR）

  本版的 definition.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在项目名与仓库名相同的配置中打开 PR。 [#44490](https://github.com/pingdotgg/t3code/pull/44490) [40dc3232](https://github.com/pingdotgg/t3code/commit/40dc3232fe363f4954a8955593cc2fc51b196fb0)

- **Bitbucket PR 详情显示汇总检查状态**（工单与 PR）

  本版的 BitbucketPullRequestProvider.ts 仍是这笔上游修改之前的版本。

  **重看条件**　比较详情与该 PR 上的多项检查结果。 [#44215](https://github.com/pingdotgg/t3code/pull/44215) [1d3ee170](https://github.com/pingdotgg/t3code/commit/1d3ee17013b9fb61f85307f81915b5a1c1f822ba)

- **差异阅读顺序将显式依赖文件排在使用方之前**（工单与 PR）

  本版的 diffFileOrder.ts 仍是这笔上游修改之前的版本。

  **重看条件**　让两个改动文件有明确导入关系后查看排序。 [#44591](https://github.com/pingdotgg/t3code/pull/44591) [abd37ea3](https://github.com/pingdotgg/t3code/commit/abd37ea364c832498ce52e05890b417000f9ad13)

- **点击查看托管平台账号名**（工单与 PR）

  本版的 SourceControlAccountSettings.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　检查多账号设置下信号明确且可访问的显示入口。 [#41180](https://github.com/pingdotgg/t3code/pull/41180) [5a9aa242](https://github.com/pingdotgg/t3code/commit/5a9aa2425d5359a5287559fc906367c08de73365)

- **Forgejo 的备用 PR 地址保留协议和端口**（工单与 PR）

  本版的 changeRequestLinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在通过非默认端口和路径前缀访问的实例打开 PR。 [#44521](https://github.com/pingdotgg/t3code/pull/44521) [13f9213c](https://github.com/pingdotgg/t3code/commit/13f9213cffc08ecc6d4ee434aae4cd0bbc76fd93)

- **GitHub 审阅筛选计入发给团队的请求**（工单与 PR）

  本版的 GitHubPullRequestProvider.ts 仍是这笔上游修改之前的版本。

  **重看条件**　以团队成员身份查看仅请求团队审阅的 PR。 [#42835](https://github.com/pingdotgg/t3code/pull/42835) [6cca0b18](https://github.com/pingdotgg/t3code/commit/6cca0b18646b172d00fc0d88e2a80021d6b55372)

- **GitHub 丢弃补丁且行数为零时提示差异被省略**（工单与 PR）

  本版的 gitHubPullRequestJson.ts 仍是这笔上游修改之前的版本。

  **重看条件**　打开统计为零且平台未返回正文的差异。 [#43497](https://github.com/pingdotgg/t3code/pull/43497) [40708782](https://github.com/pingdotgg/t3code/commit/407087823efc9c617e7b057b6b17bb427771b896)

- **区分 GitLab 组级工作项与普通工单链接**（工单与 PR）

  本版的 definition.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用组级 epic 和项目 issue 链接各打开一次。 [#43028](https://github.com/pingdotgg/t3code/pull/43028) [357ee7ec](https://github.com/pingdotgg/t3code/commit/357ee7ec9d9083a4193811a5b00414bd5248b769)

- **GitLab 活动显示工单改名后的完整标题**（工单与 PR）

  本版的 gitLabIssueJson.ts 仍是这笔上游修改之前的版本。

  **重看条件**　从工单重命名事件检查活动记录中的标题。 [#44390](https://github.com/pingdotgg/t3code/pull/44390) [89e35571](https://github.com/pingdotgg/t3code/commit/89e3557126ba8b24901a2d73bc375532881b22c1)

- **将 Jira Cloud 注册为独立工单来源**（工单与 PR）

  工单协议支持独立来源，当前仓库有 Linear 的独立驱动。上游新增的 Jira 驱动包没有随本版引入。

  **重看条件**　需要直连 Jira Cloud 时，核对驱动注册、凭据、工单读取以及手机与 Web 的入口。 [#38003](https://github.com/pingdotgg/t3code/pull/38003) [5340fcfc](https://github.com/pingdotgg/t3code/commit/5340fcfc5f2b034f9029d26f02a75218a367e5a7)

- **大写 Linear 主机名的工单链接在会话旁打开**（工单与 PR）

  本版的 issueLinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用主机名大小写不同的两个链接打开同一工单。 [#43211](https://github.com/pingdotgg/t3code/pull/43211) [72ecf7d1](https://github.com/pingdotgg/t3code/commit/72ecf7d13d294f192d4e37a11fe42eeb69c48541)

- **关联 PR 对话框用界面语言显示错误**（工单与 PR）

  本版的 LinkPullRequestDialog.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　切换语言后在选择器中触发可恢复的输入错误。 [#44188](https://github.com/pingdotgg/t3code/pull/44188) [9268aa9b](https://github.com/pingdotgg/t3code/commit/9268aa9b27b3ef1d6be77c2563240bfc21b469ab)

- **PR 评论补全内保留 Shift 加方向键的选区**（工单与 PR）

  本版的 PullRequestMarkdownTextarea.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在打开补全时选择文本并检查选区。 [#44067](https://github.com/pingdotgg/t3code/pull/44067) [f40f78eb](https://github.com/pingdotgg/t3code/commit/f40f78eb5eacefd08049f7df87fa6442def58cd6)

- **PR 评论链接预览使用当前语言描述评论动作**（工单与 PR）

  本版的 PullRequestLinkPreview.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　切换语言后打开评论链接预览。 [#43395](https://github.com/pingdotgg/t3code/pull/43395) [f1ff5385](https://github.com/pingdotgg/t3code/commit/f1ff53853f9ffae22c497de4bf4581f8d5af409d)

- **识别引用 heredoc 文字后实际执行的 PR 创建操作**（工单与 PR）

  本版的 PullRequestSyncReactor.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用含多行说明与后续建 PR 命令的记录验证识别。 [#44728](https://github.com/pingdotgg/t3code/pull/44728) [2c6e0641](https://github.com/pingdotgg/t3code/commit/2c6e0641f75a750d6a023b355d425f12044c79e6)

- **截短 PR 超长差异行时保留完整 emoji**（工单与 PR）

  本版在 diffCutLines.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　加载包含极长文本行的真实差异。 [#43856](https://github.com/pingdotgg/t3code/pull/43856) [3c4c1681](https://github.com/pingdotgg/t3code/commit/3c4c16816b35a5315aca548665b8df5a66e5e178)

- **在 PR Markdown 编辑器按 Escape 时保留右栏面板**（工单与 PR）

  本版的 PullRequestMarkdownEditor.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　打开窄屏右栏编辑 PR 内容后按 Escape。 [#43118](https://github.com/pingdotgg/t3code/pull/43118) [a8f708de](https://github.com/pingdotgg/t3code/commit/a8f708de96627939e73fe8bb61eda361d3ae8e41)

- **带前导零的 PR 编号仍匹配原 PR**（工单与 PR）

  本版的 composerPullRequestMatches.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用原编号与补零后的编号查找同一 PR。 [#43615](https://github.com/pingdotgg/t3code/pull/43615) [b37fa687](https://github.com/pingdotgg/t3code/commit/b37fa6870c5823a4d911e6e24a0e59a20407df95)

- **正确定位重复标签或跨行书写的 PR 复选框**（工单与 PR）

  本版的 markdownTaskList.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别切换重名复选框和标签换行的复选框。 [#43406](https://github.com/pingdotgg/t3code/pull/43406) [a8bbc2b2](https://github.com/pingdotgg/t3code/commit/a8bbc2b241d9b0f059ca6288079ed30a5d37dc86) · [#43430](https://github.com/pingdotgg/t3code/pull/43430) [e0370221](https://github.com/pingdotgg/t3code/commit/e0370221a420054672c7daf3c556afebbfc833ba)

- **PR 时间线打开原站时遵循链接偏好**（工单与 PR）

  本版的 PullRequestTimelineTab.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在不同链接打开设置下点击同一条活动。 [#42914](https://github.com/pingdotgg/t3code/pull/42914) [60eed627](https://github.com/pingdotgg/t3code/commit/60eed627d03da74a4cdbcca6798cc0b44d8575f7)

- **长 PR 搜索词的省略号前去掉多余空格**（工单与 PR）

  本版的 PullRequestListEmptyState.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　用截断点恰落在空格的搜索词检查提示。 [#43769](https://github.com/pingdotgg/t3code/pull/43769) [7a8f65a5](https://github.com/pingdotgg/t3code/commit/7a8f65a5ffdaf29e2aba0d2b102f5fc37ca60a3f)

- **没有必需检查的仓库新增通过的检查时唤醒 PR 监听**（工单与 PR）

  本版的 pullRequestWatch.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在此类仓库给已监听的 PR 补一项检查。 [#42787](https://github.com/pingdotgg/t3code/pull/42787) [f2254fd6](https://github.com/pingdotgg/t3code/commit/f2254fd6c44df48fc04bfe694b4b8158951d6826)

- **纯数字的合并标题不会误中其他 PR 监听**（工单与 PR）

  本版的 sourceControlDefinitions.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用相近 PR 编号与纯数字合并标题验证唤醒对象。 [#43158](https://github.com/pingdotgg/t3code/pull/43158) [cbf5c786](https://github.com/pingdotgg/t3code/commit/cbf5c7869680684569dde090ffe2bd13cf41d3d9)

- **PR 审查指南的上下导航键避开已打开的浮层**（工单与 PR）

  本版的 GuideTour.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在审查指南的菜单和对话框内分别使用 J、K。 [#43939](https://github.com/pingdotgg/t3code/pull/43939) [a7e204bb](https://github.com/pingdotgg/t3code/commit/a7e204bb78f280248fe6a67eba18c0ab679ee46d)

- **审查指南摘录保留文件名内的制表符**（工单与 PR）

  本版的 reviewGuideTour.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用含制表符的实际文件名生成审查摘录。 [#43234](https://github.com/pingdotgg/t3code/pull/43234) [9853cf88](https://github.com/pingdotgg/t3code/commit/9853cf885a11acfdc0b4acb8a8dd02a6a4c77bf9)

- **手输 PR 筛选条件与菜单选择联动**（工单与 PR）

  本版的查询解析器和筛选菜单与上游的限定符模型有差异；不能只复制菜单改变查询含义。

  **重看条件**　同时验证已输入 label、作者 @me、已有筛选和多仓切换。 [#47460](https://github.com/pingdotgg/t3code/pull/47460) [d03f33c7](https://github.com/pingdotgg/t3code/commit/d03f33c777de372aa39e71fcf19c62009a3c0e55) · [#47945](https://github.com/pingdotgg/t3code/pull/47945) [f3de72d8](https://github.com/pingdotgg/t3code/commit/f3de72d8ffbfb8056a7c9b5ac0d5439378f6d116)

- **发布工单评论后恢复输入焦点**（工单与 PR）

  本版评论提交有自己的乐观保存和焦点逻辑；直接套用异步回调可能在用户已切换工单后抢焦点。

  **重看条件**　用延迟回复验证同一评论框、切换工单以及打开弹窗后的焦点。 [#47671](https://github.com/pingdotgg/t3code/pull/47671) [623059d5](https://github.com/pingdotgg/t3code/commit/623059d5e4c5a36221db36cd73a930e267a3fd08)

- **截短 PR 过滤器时保留完整 emoji**（工单与 PR）

  本版筛选偏好和路由状态格式与上游不同，显示截断不能改变持久化的 URL 和筛选键。

  **重看条件**　在长 URL、保存的筛选和含旗帜的末尾分别验证显示与再次打开。 [#47907](https://github.com/pingdotgg/t3code/pull/47907) [84cb0f41](https://github.com/pingdotgg/t3code/commit/84cb0f411a33906df112c3697f9052460ab30d9d)

- **避免详情栏 PR 标题和操作按钮的提示重叠**（工单与 PR）

  本版的 PR 行与可点击区域不同，需要同时测试按钮、标题和键盘焦点。

  **重看条件**　在窄面板和键盘导航下确认同一时刻只显示一个正确提示。 [#48117](https://github.com/pingdotgg/t3code/pull/48117) [23edd5bf](https://github.com/pingdotgg/t3code/commit/23edd5bf83519a18e85277abc618d79e07447513)

- **用分解重音匹配 PR 作者和标签**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `pullRequestList.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48613](https://github.com/pingdotgg/t3code/pull/48613) [ff0318ba](https://github.com/pingdotgg/t3code/commit/ff0318ba16f178008913b951ddc862fa33a1b2b4)

- **关闭检出通知时释放临时草稿**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `PullRequestDetailPanel.tsx`、`usePullRequestActions.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48625](https://github.com/pingdotgg/t3code/pull/48625) [d1d93649](https://github.com/pingdotgg/t3code/commit/d1d936498577935e069e80d62fb343819d3f68de)

- **已关联 PR 行共用摘要详情**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `ThreadPullRequestsPanel.tsx`、`pullRequests.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48696](https://github.com/pingdotgg/t3code/pull/48696) [1e53e425](https://github.com/pingdotgg/t3code/commit/1e53e4255a18ce04c87b40439e3df65242793df3)

- **限制 PR 标签筛选数量时保留不同标签**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `pullRequestQuery.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48713](https://github.com/pingdotgg/t3code/pull/48713) [0077a0db](https://github.com/pingdotgg/t3code/commit/0077a0db1e5811d3ea79a6d083e61bad3bdee81d)

- **减少流式聊天、侧栏和差异面板的渲染**（工单与 PR）

  官方与本仓的文件或组件结构不同，涉及 `Sidebar.tsx`、`ThreadStatusIndicators.tsx`、`ThreadDetailsMachineLoad.tsx`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48244](https://github.com/pingdotgg/t3code/pull/48244) [17a92a4a](https://github.com/pingdotgg/t3code/commit/17a92a4adf41484342d488ae6c1d0e6c3927fb03)

- **多行 PR 行内代码中的媒体地址保持原文**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `pullRequestMarkdown.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48761](https://github.com/pingdotgg/t3code/pull/48761) [343c22e0](https://github.com/pingdotgg/t3code/commit/343c22e04113a3bbb94f8b5a525afadab9ff9fb9)

- **滚动换出 PR 标题后关闭基准分支菜单**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `PullRequestDetailPanel.tsx`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48815](https://github.com/pingdotgg/t3code/pull/48815) [751a04bd](https://github.com/pingdotgg/t3code/commit/751a04bd483a32aaa12926e4012edf2df8a38076)

- **HTML 后代码片段中的视频 URL 保持原文**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `pullRequestMarkdown.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48860](https://github.com/pingdotgg/t3code/pull/48860) [bebd0411](https://github.com/pingdotgg/t3code/commit/bebd041103231b8e7c0eff8f14f49f481bb05936)

- **堆叠 PR 合并操作的提示**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `PullRequestSpeedActions.tsx`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#48889](https://github.com/pingdotgg/t3code/pull/48889) [ba9e26c7](https://github.com/pingdotgg/t3code/commit/ba9e26c7f4100e0292fe9831dce1e64ec282aba8)

- **从普通目录项目内的仓库创建 PR**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `handlers.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#45153](https://github.com/pingdotgg/t3code/pull/45153) [397d3a15](https://github.com/pingdotgg/t3code/commit/397d3a1525db5d4598b65cd134f1e8341301708d)

- **减少移动端启动、恢复和进后台时的重复工作**（工单与 PR）

  官方与本仓的文件或组件结构不同，涉及 `backgroundActivity.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#49247](https://github.com/pingdotgg/t3code/pull/49247) [de88e313](https://github.com/pingdotgg/t3code/commit/de88e313c2009e1ffa627a6e330b9f7bde146854)

- **同一提交多次运行 CI 仅报告一次通过**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `pullRequestWatch.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#49395](https://github.com/pingdotgg/t3code/pull/49395) [3ab8694e](https://github.com/pingdotgg/t3code/commit/3ab8694e2d2deec9d51d80ea5c6c06f2606249aa)

- **识别多行命令之后发生的 PR 创建或推送**（工单与 PR）

  官方修改与本仓实现改到了同一段代码，涉及 `PullRequestSyncReactor.ts`。

  **重看条件**　验证项目、分支和工单身份匹配，并覆盖并发刷新与失败重试。 [#49381](https://github.com/pingdotgg/t3code/pull/49381) [d24add94](https://github.com/pingdotgg/t3code/commit/d24add9428894233a1239a8c92a96c030e7cee84)

</details>

<details>
<summary>工作流（39）</summary>

- **按媒体类型解析 Webhook 的 JSON 请求体**（工作流）

  本版的 webhookTemplate.ts 仍是这笔上游修改之前的版本。

  **重看条件**　变更 Webhook 请求体解析时，对比真实 JSON 媒体类型与仅参数中含 json 的类型。 [#46567](https://github.com/pingdotgg/t3code/pull/46567) [8adc39c5](https://github.com/pingdotgg/t3code/commit/8adc39c567f960c22c8852541c52982b005beb03)

- **区分 Webhook 过滤器里的字面方括号与通配符**（工作流）

  本版的 webhookFilter.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改过滤表达式时，比较含方括号的实际键和通配模式。 [#46606](https://github.com/pingdotgg/t3code/pull/46606) [c246a87a](https://github.com/pingdotgg/t3code/commit/c246a87a55bb43ed9d89f60dbaa3e76ee4f7cc20)

- **Webhook 参数名含空格或起始问号时仍能替换模板**（工作流）

  本版 scheduledTask.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动 Webhook 去重键或参数模板时，检查带空格和问号的键。 [#46569](https://github.com/pingdotgg/t3code/pull/46569) [4861433a](https://github.com/pingdotgg/t3code/commit/4861433a57bc247f824887f514237e9d493ba855) · [#46598](https://github.com/pingdotgg/t3code/pull/46598) [85471b36](https://github.com/pingdotgg/t3code/commit/85471b3681d842ea464be60cb2f759d34f418114)

- **宽屏幕上的工作流列表与详情充分利用空间**（工作流）

  本版 WorkflowRunsView.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整运行详情页布局时，在宽窗口复核列表和详情各自的宽度。 [#46487](https://github.com/pingdotgg/t3code/pull/46487) [afa3003f](https://github.com/pingdotgg/t3code/commit/afa3003f7dcf25460d7cf23fdd4db0628551daab)

- **工作流深链接保留标签并处理空的面板 ID**（工作流）

  本版 workflowPane.logic.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动工作流路由时，分别测试已有标签和空 ID 的直接链接。 [#46494](https://github.com/pingdotgg/t3code/pull/46494) [f5b0d08b](https://github.com/pingdotgg/t3code/commit/f5b0d08b54892bb8499c9d6e5cc4942138c4be34) · [#46603](https://github.com/pingdotgg/t3code/pull/46603) [789784b8](https://github.com/pingdotgg/t3code/commit/789784b8101519cf680ce4796bb4fbf1db9368e8)

- **撤销全部工作流编辑后恢复定义及保存状态**（工作流）

  本版 WorkflowDefinitionEditor.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整工作流编辑器时，撤销全部修改后核对文件内容、重载和未保存标志。 [#46471](https://github.com/pingdotgg/t3code/pull/46471) [46a13b94](https://github.com/pingdotgg/t3code/commit/46a13b949dcd8d63842a7a7c7ae8d830ac662c0b) · [#46636](https://github.com/pingdotgg/t3code/pull/46636) [14b32cce](https://github.com/pingdotgg/t3code/commit/14b32cce64bbe5f36ea0b6e7f66509c21e0f9d96)

- **工作流取消后重试停止仍在运行的 Agent**（工作流）

  本版的 WorkflowAgents.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改工作流取消或重启时，观察首次停止失败后的任务状态。 [#46376](https://github.com/pingdotgg/t3code/pull/46376) [4cb9eef7](https://github.com/pingdotgg/t3code/commit/4cb9eef7aa69447f8c73fdce8927a95adf869681)

- **重启 Agent 后继续执行工作流截止时间**（工作流）

  本版的 workflowAgent.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整工作流限时或恢复时，模拟在截止时间前后分别恢复已有任务。 [#46465](https://github.com/pingdotgg/t3code/pull/46465) [4d1ac6e9](https://github.com/pingdotgg/t3code/commit/4d1ac6e92bb778a6619a0bde1c51f6c43527a1cb)

- **删除工作流文件后打开相邻文件**（工作流）

  本版 WorkflowDefinitionEditor.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整工作流编辑器导航时，删除当前文件并验证后续选中项。 [#46393](https://github.com/pingdotgg/t3code/pull/46393) [1b3e6101](https://github.com/pingdotgg/t3code/commit/1b3e6101d838568b326a95ad97864dccb2cab4d8)

- **工作流定义目录监听出错后重新加载**（工作流）

  本版 WorkflowRuntime.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　变更定义热重载时，验证目录监听出错后能恢复，并核对时钟和文件事件的测试方式。 [#46378](https://github.com/pingdotgg/t3code/pull/46378) [ca38eab6](https://github.com/pingdotgg/t3code/commit/ca38eab688115ef3f19728f387902bd1f70a734f) · [#46416](https://github.com/pingdotgg/t3code/pull/46416) [74f1a764](https://github.com/pingdotgg/t3code/commit/74f1a764cb20a5b65f6e31694cb1e2ba878ce588) · [#46429](https://github.com/pingdotgg/t3code/pull/46429) [ba71e5c4](https://github.com/pingdotgg/t3code/commit/ba71e5c41ba6f17bb213ce7769b0c1926d4a4a74)

- **关联工作流使用重启后的 Agent 回合结果**（工作流）

  本版 WorkflowAgentLinks.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整工作流恢复时，验证首次尝试和重启尝试返回不同结果的情况。 [#46351](https://github.com/pingdotgg/t3code/pull/46351) [0fc5af02](https://github.com/pingdotgg/t3code/commit/0fc5af022ac2d25f2efdf45928261b2152c28f18)

- **工作流列表打开所点的那份定义文件**（工作流）

  本版的 _chat.workflows.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在有同名或相近文件名的目录中点选定义。 [#45862](https://github.com/pingdotgg/t3code/pull/45862) [353e99f7](https://github.com/pingdotgg/t3code/commit/353e99f748afea40f81b22d4b824f384ab480500)

- **定义文件恢复到编辑基线时移除覆盖警告**（工作流）

  本版在 WorkflowDefinitionEditor.logic.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在编辑器外先修改再恢复文件内容。 [#46216](https://github.com/pingdotgg/t3code/pull/46216) [163c1748](https://github.com/pingdotgg/t3code/commit/163c174803fdd44e17cd3cbc3d529d94ce28906a)

- **无效的工作流面板链接保持正确页面状态**（工作流）

  本版的 workflowPane.logic.ts 仍是这笔上游修改之前的版本。

  **重看条件**　直接打开非法面板标识，观察选中页和错误反馈。 [#42791](https://github.com/pingdotgg/t3code/pull/42791) [c478fde9](https://github.com/pingdotgg/t3code/commit/c478fde9fe323fd6d10ef9a0b109b015546fb8e0)

- **关联工作流步骤从较早分页恢复回复**（工作流）

  本版的 WorkflowAgentLinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　让恢复点落在较早一页消息中再继续运行。 [#42818](https://github.com/pingdotgg/t3code/pull/42818) [d2a9b774](https://github.com/pingdotgg/t3code/commit/d2a9b77499c3157d7724bc180b844c5c9e5ec069)

- **用命名资源池限制工作流并发**（工作流）

  本版工作流数据没有官方 workflow_pool_places 表。上游按命名池保存排队、持有、离开和等待重新进入的名额。

  **重看条件**　要限制共享资源的并发运行时，核对暂停、恢复、取消与迁移。 [#42518](https://github.com/pingdotgg/t3code/pull/42518) [462596a0](https://github.com/pingdotgg/t3code/commit/462596a0f7b075bad339ddb91b06566fa3e854d2)

- **按工单或 PR 主题查询相关工作流运行**（工作流）

  本版会记录工作流触及的工单与 PR。上游另存运行的主题，并通过协议、命令行和两端界面提供反查。

  **重看条件**　需要从工单或 PR 追踪工作流时，同时核对主题声明、持久化、权限与历史数据。 [#42517](https://github.com/pingdotgg/t3code/pull/42517) [8987ba39](https://github.com/pingdotgg/t3code/commit/8987ba39d496ade970f27f7fcf04ffe6d09121f1)

- **连接建立前的工作流页面与等待问题的输入焦点**（工作流）

  本版工作流详情、环境选择和问题表单结构有私有差异。原补丁同时依赖上游面板状态与新的加载顺序。

  **重看条件**　验证冷连接、无 run 的深链接以及步骤迟到后仍保留输入草稿与焦点。 [#47997](https://github.com/pingdotgg/t3code/pull/47997) [1fd398ce](https://github.com/pingdotgg/t3code/commit/1fd398ce6cef5a7c8411537e4a4afe741b4de527) · [#47995](https://github.com/pingdotgg/t3code/pull/47995) [79a09644](https://github.com/pingdotgg/t3code/commit/79a096445cd74865e735d6afb38b2532976c20c1)

- **弹层打开时暂停工作流右栏快捷键**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowsPage.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48516](https://github.com/pingdotgg/t3code/pull/48516) [4cacb210](https://github.com/pingdotgg/t3code/commit/4cacb2104aa77cb8a017e5c26732f8f5c9671b03)

- **重复的工作流信号显示已送达**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48534](https://github.com/pingdotgg/t3code/pull/48534) [c1abdd94](https://github.com/pingdotgg/t3code/commit/c1abdd94c53f6ead4aa470b8278e6d417fd00831)

- **恢复后执行刚到点的定时任务**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `ScheduledTaskService.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48502](https://github.com/pingdotgg/t3code/pull/48502) [27e86aba](https://github.com/pingdotgg/t3code/commit/27e86abafc92b43998c535ee7afc6e4633ff3c83)

- **重组工作流页面和运行详情**（工作流）

  官方改动重排工作流列表、选择操作和右栏，本仓保留现有工作流导航决定。

  **重看条件**　复核运行列表、问题选择、草稿与右栏导航后采用。 [#48616](https://github.com/pingdotgg/t3code/pull/48616) [b338d3de](https://github.com/pingdotgg/t3code/commit/b338d3de2512dfeda5562e93878769ae72e6ae57)

- **处理工作流信号的无限有效期**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48629](https://github.com/pingdotgg/t3code/pull/48629) [e95cb811](https://github.com/pingdotgg/t3code/commit/e95cb8114d77933072579ce0a1e82568cd3e0138)

- **切换工作流筛选后保留已答问题所在运行**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowInbox.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48664](https://github.com/pingdotgg/t3code/pull/48664) [a9278bdf](https://github.com/pingdotgg/t3code/commit/a9278bdf0f49dc3d621a80577acb2601f9c4a47f)

- **打开工作流运行后保留所选问题**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowInbox.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48671](https://github.com/pingdotgg/t3code/pull/48671) [ef9e0904](https://github.com/pingdotgg/t3code/commit/ef9e09041b95f6dc76c07ff643200e72586ad76d)

- **工作流问题使用独立键盘焦点**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowInbox.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48755](https://github.com/pingdotgg/t3code/pull/48755) [9c493981](https://github.com/pingdotgg/t3code/commit/9c493981a34e3e8f4a6c325186ed545d72b5fd6b)

- **工作流步骤时间按应用语言格式化**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowTimeline.tsx`、`WorkflowRunFeed.tsx`、`workflows.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48924](https://github.com/pingdotgg/t3code/pull/48924) [39c7e375](https://github.com/pingdotgg/t3code/commit/39c7e3759e6858f29a404b3ba5b791a589f0c9a9)

- **刷新工作流时复用未变化的进度**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`、`WorkflowStore.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48943](https://github.com/pingdotgg/t3code/pull/48943) [266e191b](https://github.com/pingdotgg/t3code/commit/266e191b8b54a0edd5a0c86026993d6b3039b709)

- **在进度中统计有名称的工作流步骤**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowStore.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#48989](https://github.com/pingdotgg/t3code/pull/48989) [a9fa6b1e](https://github.com/pingdotgg/t3code/commit/a9fa6b1e5e50bb059a79a71f1272f2163a331a14)

- **工作流列表导航和数字选项快捷键**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowInbox.tsx`、`WorkflowRunProgress.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49051](https://github.com/pingdotgg/t3code/pull/49051) [a74c8e56](https://github.com/pingdotgg/t3code/commit/a74c8e5612bd690b660d97d4e9c5c26b2664189b)

- **限制发给客户端的工作流运行列表**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowEngine.ts`、`WorkflowStore.ts`、`WorkflowInbox.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49050](https://github.com/pingdotgg/t3code/pull/49050) [b4645640](https://github.com/pingdotgg/t3code/commit/b46456401b35251c28be393915d7e0cc2072394c)

- **工作流按先后次序读取保留的信号**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowStore.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49169](https://github.com/pingdotgg/t3code/pull/49169) [9794468c](https://github.com/pingdotgg/t3code/commit/9794468ce4a885432ae15f1374be8eb6f69bb46b)

- **区分工作流中的工单和 PR 对象**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `workflowInbox.logic.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49219](https://github.com/pingdotgg/t3code/pull/49219) [7fcd24cb](https://github.com/pingdotgg/t3code/commit/7fcd24cbd776deba9ff66a267e3c6cc0ca8fe43e)

- **打开较早工作流启动的运行**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49437](https://github.com/pingdotgg/t3code/pull/49437) [583992c0](https://github.com/pingdotgg/t3code/commit/583992c03ef92ddf91f0ca8968f7fc2a849bc43c)

- **读取已保存的工作流列表预览**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`、`WorkflowStore.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49484](https://github.com/pingdotgg/t3code/pull/49484) [71333743](https://github.com/pingdotgg/t3code/commit/713337430597a773ce704d1119c915802b119ffb)

- **在全部运行中定位链接指向的工作流**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowInbox.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49543](https://github.com/pingdotgg/t3code/pull/49543) [3c4913b8](https://github.com/pingdotgg/t3code/commit/3c4913b8c4aeeb76d5b9ed1ea7f3f40ca39da74d)

- **取消清理停滞时其他工作流仍可超时**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49561](https://github.com/pingdotgg/t3code/pull/49561) [eea48966](https://github.com/pingdotgg/t3code/commit/eea48966f03bc6b4a7b562155ed25ffa85be0ec2)

- **归还工作池位置后保留请求的恢复**（工作流）

  官方修改与本仓实现改到了同一段代码，涉及 `WorkflowEngine.ts`、`WorkflowStore.ts`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49567](https://github.com/pingdotgg/t3code/pull/49567) [ca4dd71a](https://github.com/pingdotgg/t3code/commit/ca4dd71a32b3ef5cbbac81474f20cffae44ee3a3)

- **环境重连时保留尚未发送的工作流说明**（工作流）

  官方与本仓的文件或组件结构不同，涉及 `WorkflowInbox.tsx`。

  **重看条件**　在含等待中运行、已完成运行和未保存输入的工作流里验证操作与恢复。 [#49603](https://github.com/pingdotgg/t3code/pull/49603) [5870e987](https://github.com/pingdotgg/t3code/commit/5870e987a585434dccac862377ff15cd11a03650)

</details>

<details>
<summary>计划任务（8）</summary>

- **计划任务标题截短时保持组合字符完整**（计划任务）

  已核对 OrchestratorMcpService.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　调整计划任务名称生成时，用旗帜和连接 emoji 检查临界长度。 [#46740](https://github.com/pingdotgg/t3code/pull/46740) [e08208b9](https://github.com/pingdotgg/t3code/commit/e08208b91dee8e03ef549236ac8216dc6e400966)

- **夏令时回拨时固定时刻任务只触发一次**（计划任务）

  本版的 Schedule.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改调度器时，在有时区回拨的日期核对重复出现的当地时间。 [#46564](https://github.com/pingdotgg/t3code/pull/46564) [cb92d663](https://github.com/pingdotgg/t3code/commit/cb92d663946a4f18c2a9c5448cad0ea24eb7f3d1)

- **保存旧版一分钟计划时保留待执行的那一次**（计划任务）

  本版 Schedule.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改旧计划兼容逻辑时，在下一次执行前保存已有任务。 [#46583](https://github.com/pingdotgg/t3code/pull/46583) [48440cad](https://github.com/pingdotgg/t3code/commit/48440cadefb84dabb85a0f3c37d62d6b83fc3812)

- **计划任务链接有无效参数时正常打开列表**（计划任务）

  本版 ScheduledTasksSettings.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改计划任务路由时，检查空参数、未知参数和真正不存在的任务。 [#46373](https://github.com/pingdotgg/t3code/pull/46373) [d09e11ab](https://github.com/pingdotgg/t3code/commit/d09e11ab9e34d303a690f5d15114604a14cdca07)

- **系统时区切换后更新一次性计划任务的日期**（计划任务）

  本版的 timestampFormat.ts 仍是这笔上游修改之前的版本。

  **重看条件**　保存定时任务后改变时区再查看。 [#44135](https://github.com/pingdotgg/t3code/pull/44135) [286be544](https://github.com/pingdotgg/t3code/commit/286be544ad2bf32fa23a1cc833672cdd2c0daf1e)

- **重启后保留尚未派发的一次性任务**（计划任务）

  官方修改与本仓实现改到了同一段代码，涉及 `ScheduledTaskService.ts`。

  **重看条件**　用隔离调度器比较运行中断或重启前后的派发次数与保存记录。 [#49223](https://github.com/pingdotgg/t3code/pull/49223) [54b25f7f](https://github.com/pingdotgg/t3code/commit/54b25f7f4259323e26e1c9124d50e154ef099d66)

- **跨环境搜索控制子任务及委派结果数量**（计划任务）

  官方与本仓的文件或组件结构不同，涉及 `HomeScreen.tsx`、`CommandPalette.tsx`、`ScheduledTaskPickerScreens.tsx`。

  **重看条件**　用隔离调度器比较运行中断或重启前后的派发次数与保存记录。 [#47191](https://github.com/pingdotgg/t3code/pull/47191) [7183ecba](https://github.com/pingdotgg/t3code/commit/7183ecbaaae1597f3f8d9cdc2b16e586864224d2)

- **派发前中断的定时任务保留本次执行机会**（计划任务）

  官方修改与本仓实现改到了同一段代码，涉及 `ScheduledTaskService.ts`。

  **重看条件**　用隔离调度器比较运行中断或重启前后的派发次数与保存记录。 [#49417](https://github.com/pingdotgg/t3code/pull/49417) [59c04d84](https://github.com/pingdotgg/t3code/commit/59c04d8461a149c7b1c93d20167b243209165657)

</details>

<details>
<summary>设备与远程（33）</summary>

- **Android 重连按已保存的路径优先级选择连接**（设备与远程）

  已有直连恢复与旧配置兼容逻辑；此项还涉及 Android 采用保存的路由次序。

  **重看条件**　改动移动端路由排序时，比较已保存顺序与当前能连通的路径。 [#46848](https://github.com/pingdotgg/t3code/pull/46848) [0a5e0e36](https://github.com/pingdotgg/t3code/commit/0a5e0e3660e383a9bf224d935d32c082a6ebd03b)

- **点击超时提示截短目标时保留完整 emoji**（设备与远程）

  本版 ServerBrowserPage.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改流式浏览器的目标说明时，用超长选择器触发超时。 [#46713](https://github.com/pingdotgg/t3code/pull/46713) [2a314357](https://github.com/pingdotgg/t3code/commit/2a314357ad3e30b7f2a632dd7a6702925356697e)

- **Windows 原生 realpath 在 FUSE 盘失败时使用另一解析路径**（设备与远程）

  本版的 WorkspaceFileSystem.ts 仍是这笔上游修改之前的版本。

  **重看条件**　支持 Windows 虚拟文件系统时，同时检查资源读取与工作区文件访问。 [#46695](https://github.com/pingdotgg/t3code/pull/46695) [ec128fa4](https://github.com/pingdotgg/t3code/commit/ec128fa4f92a51b7485e94b8590a009c87b4b2f3)

- **预览地址中仅含单斜杠的 HTTP 写法**（设备与远程）

  本版 preview.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动浏览器地址标准化时，检查输入少一个斜杠的 http 地址后实际访问的主机。 [#46502](https://github.com/pingdotgg/t3code/pull/46502) [f0db28b4](https://github.com/pingdotgg/t3code/commit/f0db28b47aacec23b003899309b8c15f5f27b9c4)

- **浏览器地址栏识别绝对 localhost 名和含空格的本地地址**（设备与远程）

  本版 preview.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改地址栏时，测试带末尾点的 localhost 与省略协议但路径含空格的地址。 [#46540](https://github.com/pingdotgg/t3code/pull/46540) [7bd56e0a](https://github.com/pingdotgg/t3code/commit/7bd56e0a638482303029dea6ff08468a6e61a47b) · [#46586](https://github.com/pingdotgg/t3code/pull/46586) [f7a9d699](https://github.com/pingdotgg/t3code/commit/f7a9d6998c7c6a01d6e8f72a4a94ca6c11ad856a)

- **远程预览的慢客户端不会卡住后续抓图**（设备与远程）

  本版 ServerBrowser.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改预览流量控制时，使用一个停止读取的观看端和一个正常端复核。 [#46472](https://github.com/pingdotgg/t3code/pull/46472) [2f3a5ead](https://github.com/pingdotgg/t3code/commit/2f3a5eade73c4050c7034eaa947e3750b99008a8)

- **泛监听地址规范化后沿用 HTTP**（设备与远程）

  已核对 preview.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　修改浏览器地址栏时，用本机通配监听地址和显式 HTTPS 地址比较。 [#46529](https://github.com/pingdotgg/t3code/pull/46529) [17d59c0d](https://github.com/pingdotgg/t3code/commit/17d59c0dbe0c9cd7a050d7d4cd47d4706f2d9d6f)

- **让桌面托管的浏览器采用观看端的视口尺寸**（设备与远程）

  本版的 DesktopBrowserChannel.ts 仍是这笔上游修改之前的版本。

  **重看条件**　优化远程预览时，用不同尺寸的观看端对比页面布局、事件坐标和截图。 [#45961](https://github.com/pingdotgg/t3code/pull/45961) [d3293dde](https://github.com/pingdotgg/t3code/commit/d3293dde7efaf85cdafb48b74cb355a7e432154b)

- **SSH 断开时跳过已经退出的僵尸服务进程**（设备与远程）

  本版 tunnel.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整 SSH 主机停服时，复核残留僵尸进程的断开耗时。 [#46533](https://github.com/pingdotgg/t3code/pull/46533) [adf6562c](https://github.com/pingdotgg/t3code/commit/adf6562ced8207c6becdbbf846d05339fbcaa786)

- **流式浏览器截取长下拉选项时保留完整字符**（设备与远程）

  流式页面脚本目前按长度直接截取选项 label。对话框和粘贴文本已有独立的字符截断处理。

  **重看条件**　修改远程页面下拉菜单时，将双单元字符放在选项截断边界。 [#46610](https://github.com/pingdotgg/t3code/pull/46610) [817e7840](https://github.com/pingdotgg/t3code/commit/817e7840031fe060d35a872e1f2a60debece1dd9)

- **已由空闲会话占用的设备保留原归属**（设备与远程）

  本版 DeviceService.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更改设备领取规则时，让另一会话尝试领取前一个空闲会话仍持有的设备。 [#46221](https://github.com/pingdotgg/t3code/pull/46221) [772bc61c](https://github.com/pingdotgg/t3code/commit/772bc61c01e78f4afb8cce86d74f12e89a8b8c72)

- **浏览器历史和站点图标区分 local 与 localhost**（设备与远程）

  本版的 browserHistoryStore.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别访问两个不同主机，重开历史并核对 favicon。 [#45915](https://github.com/pingdotgg/t3code/pull/45915) [1af3fc71](https://github.com/pingdotgg/t3code/commit/1af3fc7134bbaadd2512ffe2be963868a7583ac9) · [#45916](https://github.com/pingdotgg/t3code/pull/45916) [59c38681](https://github.com/pingdotgg/t3code/commit/59c38681cac474c9e627559c501ee8d7d59e6ed5)

- **连接诊断跳过缺失的 Tailscale 工具及不需要的探测**（设备与远程）

  本版的 ConnectReachability.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在已安装和未安装 Tailscale 的主机比较诊断步骤。 [#46245](https://github.com/pingdotgg/t3code/pull/46245) [4ea0b373](https://github.com/pingdotgg/t3code/commit/4ea0b373066252d5b06447ffb9baec6b241ba70e)

- **通过 PATH 中的 Kiro 启动器打开工程**（设备与远程）

  本版的 editor.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在已安装 Kiro IDE 的机器上验证打开目录的参数。 [#45588](https://github.com/pingdotgg/t3code/pull/45588) [a23a8291](https://github.com/pingdotgg/t3code/commit/a23a8291c6b7251dd02553aaf6428d248bfd0d5c)

- **SSH 设备连接检查指出主机缺少 Node 或 npm**（设备与远程）

  本版的 DeviceService.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在两种缺少运行时的远端设置中分别检查诊断。 [#33198](https://github.com/pingdotgg/t3code/pull/33198) [22fdc25d](https://github.com/pingdotgg/t3code/commit/22fdc25d6ac8f5d084a8e7c396ab5289c5e07399)

- **从自定义 WSL 挂载目录打开浏览器**（设备与远程）

  本版的 externalLauncher.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整 WSL 挂载根后打开浏览器链接。 [#45419](https://github.com/pingdotgg/t3code/pull/45419) [6f238caa](https://github.com/pingdotgg/t3code/commit/6f238caa83522024d799ee87e12995cdebd9b3fd)

- **未装模拟器工具的主机仍列出 Android 真机**（设备与远程）

  本版在 DeviceHubOperations.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在仅配置真机连接工具的主机列出设备。 [#43007](https://github.com/pingdotgg/t3code/pull/43007) [520e670c](https://github.com/pingdotgg/t3code/commit/520e670cb5ae0629a8fd865a3ca24b8c857ec4f8)

- **自动选择端口时检测通配地址占用**（设备与远程）

  本版在 automaticPort.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　用已在通配地址监听的端口验证自动选择。 [#43478](https://github.com/pingdotgg/t3code/pull/43478) [b4d93997](https://github.com/pingdotgg/t3code/commit/b4d93997eb707075b105ae35280bfc5f71e53224)

- **渲染进程退出后清理桌面激活状态**（设备与远程）

  本版的 DesktopAppActivation.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在激活流程中让渲染进程正常终止后重新打开。 [#43766](https://github.com/pingdotgg/t3code/pull/43766) [3166b941](https://github.com/pingdotgg/t3code/commit/3166b941357aebc7054f8dcd3c032a2daa3122f2)

- **证书对话框里的长名称保留完整 emoji**（设备与远程）

  本版的 BrowserSession.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在名称截短边界检查长证书标识。 [#44754](https://github.com/pingdotgg/t3code/pull/44754) [23846b0c](https://github.com/pingdotgg/t3code/commit/23846b0c68e154e9d9feafec3caab1f786e22fc4)

- **桌面密钥存储失效后恢复连接目录**（设备与远程）

  本版的 DesktopConnectionCatalogStore.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在隔离配置中重建安全存储后检验已保存的连接列表。 [#23476](https://github.com/pingdotgg/t3code/pull/23476) [65f1ec8c](https://github.com/pingdotgg/t3code/commit/65f1ec8c796a8019df1736440e7271c9eb3a843a)

- **设备面板默认显示平铺视图**（设备与远程）

  本版的 DeviceStreamView.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在新配置中首次打开设备面板并切换视图。 [#43599](https://github.com/pingdotgg/t3code/pull/43599) [77d14ad8](https://github.com/pingdotgg/t3code/commit/77d14ad8a67f2ad044f9fe48d97c9c915a1e667c)

- **在设备面板逐台或一次停止设备**（设备与远程）

  本版的 DevicePanel.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　连接多台可停止设备，检查单台和全部停止操作。 [#43191](https://github.com/pingdotgg/t3code/pull/43191) [8515b31c](https://github.com/pingdotgg/t3code/commit/8515b31c8db301ad4d6a7247578b161b3d72eb9e)

- **本地 .localhost 地址默认用 HTTP 打开**（设备与远程）

  本版的 preview.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用带子域的 localhost 地址检查默认协议。 [#44086](https://github.com/pingdotgg/t3code/pull/44086) [74707f25](https://github.com/pingdotgg/t3code/commit/74707f256ab8f72454e6a837d11dcbcadd51fc6f)

- **复制浏览器标签时继承缩放与外观**（设备与远程）

  本版的 addBrowserSurface.ts 仍是这笔上游修改之前的版本。

  **重看条件**　先设置非默认缩放及外观，再复制标签。 [#44170](https://github.com/pingdotgg/t3code/pull/44170) [ea8e9680](https://github.com/pingdotgg/t3code/commit/ea8e968024996af20f23e0caf4fede7f0e950b2d)

- **在环境地图按 Escape 先清除选择**（设备与远程）

  本版在 EnvironmentsMap.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　从设置页选中地图节点后按 Escape。 [#43017](https://github.com/pingdotgg/t3code/pull/43017) [605980d3](https://github.com/pingdotgg/t3code/commit/605980d3971aa4f28257f9051019a7d033ba6569)

- **共享关闭后结束来宾的命令输出**（设备与远程）

  本版的 GuestShareService.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在输出仍进行时关闭来宾共享并观察订阅。 [#43542](https://github.com/pingdotgg/t3code/pull/43542) [ce223f84](https://github.com/pingdotgg/t3code/commit/ce223f8414a7e19ca4f2da30afda7538e05ddb4b)

- **缺少 WebCodecs 的 iOS 模拟器优先尝试 WebRTC**（设备与远程）

  本版的 stream.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在对应模拟器中核对远程画面的协商顺序。 [#41846](https://github.com/pingdotgg/t3code/pull/41846) [6db795af](https://github.com/pingdotgg/t3code/commit/6db795afd744b4420a3b540d954c83e381fa4259)

- **配对时将 NetBird 地址列为 VPN 端点**（设备与远程）

  本版在 tailscaleEndpointProvider.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在装有 NetBird 的主机检查可提供的连接地址。 [#41655](https://github.com/pingdotgg/t3code/pull/41655) [55a2d000](https://github.com/pingdotgg/t3code/commit/55a2d00036bfed6cd93e3a0b5224addd42cbae6d)

- **Simlock 设备池提供已登记的实体手机与平板**（设备与远程）

  已有 Simlock 租用与回收路径。当前设备条目固定标为非实体设备，上游还会在设备面板列出已登记的真机。

  **重看条件**　需要从池中选择真机时，验证设备类型、占用与回收路径。 [#37363](https://github.com/pingdotgg/t3code/pull/37363) [6e2164ac](https://github.com/pingdotgg/t3code/commit/6e2164ac8855eeb5b171173a90c6d874788cbdb2)

- **SSH 主机行把带端口的 IPv6 地址放在方括号内**（设备与远程）

  本版的 EnvironmentRow.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　添加带非默认端口的 IPv6 主机并检查显示。 [#44747](https://github.com/pingdotgg/t3code/pull/44747) [347d6a66](https://github.com/pingdotgg/t3code/commit/347d6a668f576942fa6d53ea4023666296548cec)

- **SSH 主机建议排除已经撤销的条目**（设备与远程）

  本版的 config.ts 仍是这笔上游修改之前的版本。

  **重看条件**　从包含正常和撤销记录的已知主机文件读取建议。 [#44501](https://github.com/pingdotgg/t3code/pull/44501) [7d77f07f](https://github.com/pingdotgg/t3code/commit/7d77f07fef3bac3905b8541cae483728cbbff57f)

- **Windows 无法运行注册表查询时保持 WSL 专用后端设置**（设备与远程）

  本版的 DesktopWslEnvironment.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在受限 Windows 主机上核对显式选择的 WSL 后端。 [#42857](https://github.com/pingdotgg/t3code/pull/42857) [7814c9f8](https://github.com/pingdotgg/t3code/commit/7814c9f884b2baff651c132ce38a077767de138d)

</details>

<details>
<summary>移动端（31）</summary>

- **从工单或 PR 回到来源会话时避免叠加相同页面**（移动端）

  本版的 usePullRequestThreads.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整手机导航栈时，从已打开的会话跳到来源工单再返回。 [#46702](https://github.com/pingdotgg/t3code/pull/46702) [8184b938](https://github.com/pingdotgg/t3code/commit/8184b938cb32a756f17d1961fef1351a7b801990)

- **Android 全屏打开 SVG 图片**（移动端）

  已核对 react-native-image-viewing@0.2.2.patch 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　升级原生图片查看器时，用有效 SVG 验证全屏能完成加载。 [#39530](https://github.com/pingdotgg/t3code/pull/39530) [d9a78c22](https://github.com/pingdotgg/t3code/commit/d9a78c22cfc87b0822a88eca22edab86dc7e0a25)

- **Android 会话搜索不回退到旧查询**（移动端）

  本版的 SearchField.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　优化手机搜索时，快速更换查询并按相反顺序返回结果。 [#46671](https://github.com/pingdotgg/t3code/pull/46671) [75d3e797](https://github.com/pingdotgg/t3code/commit/75d3e797622afca4c65833f42f0a76e48d5ca941)

- **移动端渲染带片段标识的内联 Base64 SVG**（移动端）

  本版的 ThreadMarkdownImage.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　改动手机 Markdown 图片时，核对带视图或锚点片段的 data URL。 [#46658](https://github.com/pingdotgg/t3code/pull/46658) [9c5fc727](https://github.com/pingdotgg/t3code/commit/9c5fc7276dfe7da0629f722da1d65c5678d04700)

- **手机可打开紧邻中日韩文字和全角标点的裸链接**（移动端）

  本版 markdownDocument.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整手机 Markdown 解析或链接识别时，核对正文、全角句号与链接边界。 [#46424](https://github.com/pingdotgg/t3code/pull/46424) [8d8409ed](https://github.com/pingdotgg/t3code/commit/8d8409ed5ea0d9d833fbb2e3e9a5eb5e4a6a5e65)

- **手机只读输入栏的内外圆角匹配**（移动端）

  本版的 ReadOnlyComposerBar.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　调整禁用或只读输入栏外观时，核对嵌套控件四角。 [#46391](https://github.com/pingdotgg/t3code/pull/46391) [69934715](https://github.com/pingdotgg/t3code/commit/69934715051ceea6eb1a83891aa50635836a0793)

- **Android 图片预览单击切换顶部工具栏**（移动端）

  本版的 react-native-image-viewing@0.2.2.patch 仍是这笔上游修改之前的版本。

  **重看条件**　在系统图片查看器中连续切换工具栏。 [#45191](https://github.com/pingdotgg/t3code/pull/45191) [dc0a9bd3](https://github.com/pingdotgg/t3code/commit/dc0a9bd313a7e09c69c9119e651b928aacfe14a9)

- **Android 单色图标适配系统安全区域**（移动端）

  本版在 README.md 等对应文件仍保留上游改动前的版本。

  **重看条件**　在支持主题图标的启动器上检查裁切。 [#40063](https://github.com/pingdotgg/t3code/pull/40063) [68cf22b5](https://github.com/pingdotgg/t3code/commit/68cf22b5f43fa85141fa7bfe13ca654a217b5f5f)

- **三星 One UI 分屏时保持触控位置与文字布局正确**（移动端）

  本版的 withAndroidWindowDisplayMetrics.cjs 仍是这笔上游修改之前的版本。

  **重看条件**　在分屏设备上调整应用宽度并测试点击。 [#45230](https://github.com/pingdotgg/t3code/pull/45230) [92ef2e37](https://github.com/pingdotgg/t3code/commit/92ef2e3774a5efc8a27ded567adb4e2371cee471)

- **iOS 引用面板让评论输入框位于键盘上方**（移动端）

  本版的 AssistantCitationSheet.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　打开引用评论并在较小屏幕弹出键盘。 [#45524](https://github.com/pingdotgg/t3code/pull/45524) [fe42d5d5](https://github.com/pingdotgg/t3code/commit/fe42d5d59adab63661aadec5a4249c9d40082106)

- **手机设备面板给设备画面更多空间**（移动端）

  本版的 DevicePreviewRouteScreen.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在小屏幕检查设备画面与面板控件尺寸。 [#45413](https://github.com/pingdotgg/t3code/pull/45413) [9534251f](https://github.com/pingdotgg/t3code/commit/9534251f4613a96fdcd962cf537a0b4168065268)

- **手机正确读取与对象属性同名文件的已读状态**（移动端）

  本版的 pullRequestFilesViewed.ts 仍是这笔上游修改之前的版本。

  **重看条件**　标记名为 `constructor` 或 `__proto__` 的文件并重开审查。 [#45729](https://github.com/pingdotgg/t3code/pull/45729) [2edd31c3](https://github.com/pingdotgg/t3code/commit/2edd31c381338b62e5786b2611c353360c008793)

- **Android 关闭添加菜单时仍能选取照片**（移动端）

  本版的 expo-modules-core@58.1.0.patch 仍是这笔上游修改之前的版本。

  **重看条件**　从添加菜单选取照片并观察菜单关闭过程。 [#40825](https://github.com/pingdotgg/t3code/pull/40825) [429e9211](https://github.com/pingdotgg/t3code/commit/429e921198a7e21fb0e4dd66d053822b65b325e7)

- **手机终端的 Ctrl 加空格可输入 NUL**（移动端）

  本版的 terminalInput.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在移动终端读取该组合键的输入。 [#44359](https://github.com/pingdotgg/t3code/pull/44359) [ff6ad845](https://github.com/pingdotgg/t3code/commit/ff6ad845f0af65336b8f0fa8acbabc8fe85d1a90)

- **手机折叠 PR 评论时保留末尾完整 emoji**（移动端）

  本版在 PullRequestTimeline.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　在折叠长度边界放置双单元字符并比较展开前后的摘要。 [#42663](https://github.com/pingdotgg/t3code/pull/42663) [024da4f7](https://github.com/pingdotgg/t3code/commit/024da4f7bfa49973baddb35f39aa95f4ec20222c)

- **在灵动岛中居中显示工作状态图标**（移动端）

  本版的 AgentActivity.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　对照有活动任务时的系统实时活动布局。 [#44660](https://github.com/pingdotgg/t3code/pull/44660) [1b12bcd4](https://github.com/pingdotgg/t3code/commit/1b12bcd498a7b9199e650a249e0c238e0ba89f80)

- **iOS 差异选择器在分区标题间保留间距**（移动端）

  本版的 NativeHeaderToolbar.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　打开含多个分区的差异选择器。 [#43916](https://github.com/pingdotgg/t3code/pull/43916) [c035572e](https://github.com/pingdotgg/t3code/commit/c035572ea22641054f9d917331f7afcff247bf1d)

- **iPad 窗口模式下让输入框贴合键盘**（移动端）

  本版的 react-native-keyboard-controller@1.23.0.patch 仍是这笔上游修改之前的版本。

  **重看条件**　在可调整大小的 iPad 窗口中打开键盘并调整窗高。 [#42777](https://github.com/pingdotgg/t3code/pull/42777) [0f9bb6e0](https://github.com/pingdotgg/t3code/commit/0f9bb6e0e76b525533538bcf3fc3939f0e3c3698)

- **iPad 工作区媒体避开导航栏**（移动端）

  本版在 WorkspaceFileImagePreview.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　旋转屏幕并在有导航栏的布局中查看媒体。 [#43352](https://github.com/pingdotgg/t3code/pull/43352) [12c11529](https://github.com/pingdotgg/t3code/commit/12c11529242389fdd33a23c95d377a11613eb623)

- **手机 PR 检查只有一项待处理时使用单数**（移动端）

  本版的 pullRequestStatus.ts 仍是这笔上游修改之前的版本。

  **重看条件**　打开恰有一项待处理检查的 PR。 [#43452](https://github.com/pingdotgg/t3code/pull/43452) [813972e9](https://github.com/pingdotgg/t3code/commit/813972e9d32b61b86ae724ed196825cf99feb5ac)

- **手机错误页截短长错误时保留完整 emoji**（移动端）

  本版在 RenderErrorBoundary.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　检查错误文本三百字符边界上的多单元字符。 [#43260](https://github.com/pingdotgg/t3code/pull/43260) [5db3ecd1](https://github.com/pingdotgg/t3code/commit/5db3ecd1e3e95bc15a6e1ada807424ab2db4fc23)

- **手机工单行的单条评论读屏文案**（移动端）

  本版的 IssueListRow.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　用读屏查看零条、一条及多条评论的工单。 [#43367](https://github.com/pingdotgg/t3code/pull/43367) [0df79074](https://github.com/pingdotgg/t3code/commit/0df79074ad5f21478b616fe812746c0896ec90d7)

- **手机完整换行显示较长的会话及 GitHub 链接**（移动端）

  本版在 useEnrichedLinkVariants.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　在窄屏上打开含超长链接的消息。 [#43122](https://github.com/pingdotgg/t3code/pull/43122) [c7042abc](https://github.com/pingdotgg/t3code/commit/c7042abcd17759baf3639e6eae9bc8cff42c315e)

- **手机显示解码后的 PR 附件文件名**（移动端）

  本版在 PullRequestDescription.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　打开带百分号编码和非 ASCII 名称的附件。 [#43815](https://github.com/pingdotgg/t3code/pull/43815) [09d75fda](https://github.com/pingdotgg/t3code/commit/09d75fda777aadabe6214e5f861facc925fa4262)

- **手机识别带文首字节顺序标记的 PR 自动链接**（移动端）

  本版的 pullRequestAutolinks.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在手机打开带 BOM 的 PR 链接消息。 [#43972](https://github.com/pingdotgg/t3code/pull/43972) [538032a9](https://github.com/pingdotgg/t3code/commit/538032a9824761ecb63ca3a6a6dad8d2310c07d3)

- **手机审查指南只有一站时使用单数**（移动端）

  本版的 GuideOutline.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　打开只包含一处阅读位置的指南。 [#43486](https://github.com/pingdotgg/t3code/pull/43486) [14f46dd1](https://github.com/pingdotgg/t3code/commit/14f46dd1f2ece42d9dc2f431936f5153b30d726a)

- **手机将反引号内的路由路径识别为文件链接**（移动端）

  本版的 enrichedLinkPresentation.ts 仍是这笔上游修改之前的版本。

  **重看条件**　点按含有效项目路由路径的代码片段。 [#44523](https://github.com/pingdotgg/t3code/pull/44523) [bf5b2ac1](https://github.com/pingdotgg/t3code/commit/bf5b2ac16ec732387e1468c5f9aac04cfac7f3f2)

- **手机读屏正确播报单个工作中的子任务**（移动端）

  本版的 threadSubagents.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别用一个和多个子任务检查读屏提示。 [#44011](https://github.com/pingdotgg/t3code/pull/44011) [351c9d1e](https://github.com/pingdotgg/t3code/commit/351c9d1ee3654df1c89195ec6c12ab14a88b4fd4)

- **手机终端菜单用末级目录命名 Windows 文件夹**（移动端）

  本版的 terminalMenu.ts 仍是这笔上游修改之前的版本。

  **重看条件**　连接 Windows 主机并在终端菜单查看嵌套目录。 [#43880](https://github.com/pingdotgg/t3code/pull/43880) [b4d3a6b2](https://github.com/pingdotgg/t3code/commit/b4d3a6b27099085e42241f45354e1fff64a778b3)

- **离线创建纯附件任务时采用附件命名**（移动端）

  本版在 projectThreadStartTurn.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　离线添加附件、恢复连接后核对任务标题。 [#43821](https://github.com/pingdotgg/t3code/pull/43821) [8222562f](https://github.com/pingdotgg/t3code/commit/8222562fc79190e77857717a97f14d5cef0a3fa4)

- **手机 ZIP 下载剩余一分钟时的文案**（移动端）

  本版的 zipTree.ts 仍是这笔上游修改之前的版本。

  **重看条件**　验证一分钟与多分钟的剩余时间显示。 [#43874](https://github.com/pingdotgg/t3code/pull/43874) [9d963e31](https://github.com/pingdotgg/t3code/commit/9d963e311682338775d2876b76a16028a76415f7)

</details>

<details>
<summary>终端与命令（8）</summary>

- **终端摘录的行号指向实际选区**（终端与命令）

  本版的 core.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整终端引用时，在滚动和换行后对照所选文本与行号。 [#46703](https://github.com/pingdotgg/t3code/pull/46703) [ed721f7f](https://github.com/pingdotgg/t3code/commit/ed721f7fb86ed90334d40eed379aa8a541619bf7)

- **识别 env 或 sudo 组合选项后面的内联脚本**（终端与命令）

  已核对 embeddedScripts.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更改终端脚本高亮时，用含取消环境变量、用户、主机、角色及提示符参数的包装命令测试。 [#46556](https://github.com/pingdotgg/t3code/pull/46556) [42f4bcf6](https://github.com/pingdotgg/t3code/commit/42f4bcf63fdfede6f4e237ee1ce6ac34100f8a35) · [#46587](https://github.com/pingdotgg/t3code/pull/46587) [2c8b5d1b](https://github.com/pingdotgg/t3code/commit/2c8b5d1b83d5a5693bc5bfe663850a89d6153a16) · [#46674](https://github.com/pingdotgg/t3code/pull/46674) [882392ab](https://github.com/pingdotgg/t3code/commit/882392ab7af098190c4be4824abb60a4b58a5cd7)

- **识别续行后的 heredoc 正文并保留引号定界符中的反斜杠**（终端与命令）

  本版 commandLabel.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动命令摘要解析时，用续行、双引号定界符与反斜杠组合验证。 [#46555](https://github.com/pingdotgg/t3code/pull/46555) [4f3c1a30](https://github.com/pingdotgg/t3code/commit/4f3c1a30ac33d4bddd36379afcaa4c28947965c0) · [#46570](https://github.com/pingdotgg/t3code/pull/46570) [6db544bf](https://github.com/pingdotgg/t3code/commit/6db544bf21514afffe9fc84f18a4bc4d527fda19)

- **识别 Python 的 pyc 校验选项后的内联脚本**（终端与命令）

  已核对 embeddedScripts.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新 Python 命令高亮时，用 --check-hash-based-pycs 后接 -c 的命令验证。 [#46580](https://github.com/pingdotgg/t3code/pull/46580) [768e7552](https://github.com/pingdotgg/t3code/commit/768e755253b977693e16e365196546d4a53bbd5d)

- **工作日志正确显示带双短横线参数的命令名**（终端与命令）

  本版的 commandLabel.ts 仍是这笔上游修改之前的版本。

  **重看条件**　查看以选项结束标记分隔参数的命令记录。 [#43164](https://github.com/pingdotgg/t3code/pull/43164) [8ada2c0f](https://github.com/pingdotgg/t3code/commit/8ada2c0f1c8de70baa2755ab2a308728e1b23757)

- **短页脚前的长命令输出行仍可见**（终端与命令）

  本版的 CommandOutputHub.ts 仍是这笔上游修改之前的版本。

  **重看条件**　对照长正文加短尾行的终端摘要。 [#44876](https://github.com/pingdotgg/t3code/pull/44876) [f5e72b63](https://github.com/pingdotgg/t3code/commit/f5e72b63d45db6d05689324b1f7e9c20f6e197f8)

- **从多种 shell 的目录切换命令解析引用文件**（终端与命令）

  本版的 workspaceBasenameLookup.ts 仍是这笔上游修改之前的版本。

  **重看条件**　比较 bash、ksh 和 ash 内相对目录中的文件引用。 [#44231](https://github.com/pingdotgg/t3code/pull/44231) [e3cd83a2](https://github.com/pingdotgg/t3code/commit/e3cd83a299d02ddb1c19fd6baf6e79b395a0bfaf)

- **终端标签及摘录行号范围使用当前语言**（终端与命令）

  本版的 surface.ts 仍是这笔上游修改之前的版本。

  **重看条件**　切换应用语言后核对终端标题和多行摘录。 [#42872](https://github.com/pingdotgg/t3code/pull/42872) [3373a786](https://github.com/pingdotgg/t3code/commit/3373a78606296baa9bb6e386c242da2f9ae32e04) · [#42886](https://github.com/pingdotgg/t3code/pull/42886) [2891419b](https://github.com/pingdotgg/t3code/commit/2891419b9301d89109c86814aeae639428705508)

</details>

<details>
<summary>存储与清理（4）</summary>

- **清理一份轮换日志时显示正确单数**（存储与清理）

  本版 storageCleanup.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　更新存储清理结果文案时，比较恰好一份与多份轮换日志。 [#46822](https://github.com/pingdotgg/t3code/pull/46822) [86d1ea67](https://github.com/pingdotgg/t3code/commit/86d1ea67ba0152921eb62f65797566ed0488780b)

- **当前日志文件被锁住时保留轮换备份**（存储与清理）

  本版在 EventNdjsonLogger.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　分别用共享日志和桌面日志的轮换入口检查备份。 [#44546](https://github.com/pingdotgg/t3code/pull/44546) [3dbade5f](https://github.com/pingdotgg/t3code/commit/3dbade5f1c33c071d4812e6979a00d6a822e67c1) · [#44763](https://github.com/pingdotgg/t3code/pull/44763) [748bb544](https://github.com/pingdotgg/t3code/commit/748bb54477b44c4f69223c4569a33ebd367bc306)

- **迁移旧消息时跳过无效 JSON 载荷**（存储与清理）

  本版的 deferredCommandMessage.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用含异常旧记录的数据库副本验证迁移可继续。 [#44484](https://github.com/pingdotgg/t3code/pull/44484) [146a77d1](https://github.com/pingdotgg/t3code/commit/146a77d1782b01f443b8990af03f4b7ebc63edd5)

- **升级后回收旧版本已删除的会话数据**（存储与清理）

  本版的 DatabaseStorage.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用包含历史删除记录的数据库副本验证启动清理。 [#42814](https://github.com/pingdotgg/t3code/pull/42814) [91d6c05a](https://github.com/pingdotgg/t3code/commit/91d6c05ac439aa9677065a4fcecb7344e319952a)

</details>

<details>
<summary>外观与主题（10）</summary>

- **导入 VS Code 主题的代码高亮颜色**（外观与主题）

  当前导入器读取界面颜色，代码高亮使用本版已有配色。此项是后来外置语法色文件修复的前置功能。

  **重看条件**　扩展主题导入时，比较聊天代码、差异视图、输入框和渲染工作线程的颜色。 [#46111](https://github.com/pingdotgg/t3code/pull/46111) [4bc422f0](https://github.com/pingdotgg/t3code/commit/4bc422f01a1fc8f100e45e4cef79d5618320d81f)

- **采用两项默认主题设置时保留较新的模式**（外观与主题）

  本版的 useDefaultTheme.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改主题默认值后接受同步的默认配置。 [#45352](https://github.com/pingdotgg/t3code/pull/45352) [b1960d24](https://github.com/pingdotgg/t3code/commit/b1960d24f6ab3d4e7f5a93cc38db99977a105e42)

- **切换主题草稿时更新壁纸**（外观与主题）

  本版的 themePalette.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在带不同壁纸的两个草稿之间切换。 [#45426](https://github.com/pingdotgg/t3code/pull/45426) [344833bc](https://github.com/pingdotgg/t3code/commit/344833bc21f4ca8881b1d2519f372e562e2e983a)

- **保存字体名称时去掉首尾空白**（外观与主题）

  本版的 TypographySettings.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在自定义字体设置中输入带多余空格的名称后重开。 [#45521](https://github.com/pingdotgg/t3code/pull/45521) [7a00a2bc](https://github.com/pingdotgg/t3code/commit/7a00a2bc735a2f00eeb5ba1e9f495edd92a72e86)

- **批量导入主题时用当前语言提示过大文件名**（外观与主题）

  本版的 ThemeImportDialog.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　导入同时含正常和过大文件的主题集合。 [#43779](https://github.com/pingdotgg/t3code/pull/43779) [f4b25230](https://github.com/pingdotgg/t3code/commit/f4b252309ff9c5acc18c180141d92c6ac08b0027)

- **CLI 接受大写 JSON 扩展名的主题文件**（外观与主题）

  本版的 theme.ts 仍是这笔上游修改之前的版本。

  **重看条件**　从命令行导入大小写扩展名不同的同一主题。 [#42672](https://github.com/pingdotgg/t3code/pull/42672) [16acd718](https://github.com/pingdotgg/t3code/commit/16acd71825142d1b8e5abd0aaa5b84f6982e6b13)

- **字体示例跟随明暗主题变化**（外观与主题）

  本版的 FontViewer.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　保持字体设置打开并切换主题。 [#44228](https://github.com/pingdotgg/t3code/pull/44228) [950e5cc3](https://github.com/pingdotgg/t3code/commit/950e5cc357a80ce937ff0195a4130e25fca689c6)

- **半透明主题下隐藏后台浏览器标签内容**（外观与主题）

  本版的 hostedBrowserWebviewStyle.ts 仍是这笔上游修改之前的版本。

  **重看条件**　切换浏览器标签并使用半透明主题检查叠层。 [#44543](https://github.com/pingdotgg/t3code/pull/44543) [3d05b8a3](https://github.com/pingdotgg/t3code/commit/3d05b8a3d3498edc47703baa8e3666c444a4eb23)

- **导入主题时约束 CSS 简写属性中的外部资源**（外观与主题）

  本版在 apps/web/src/themeCss.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　更改自定义主题时，核对允许的 CSS 值与本地资源加载规则。 [#39408](https://github.com/pingdotgg/t3code/pull/39408) [5e9b58e8](https://github.com/pingdotgg/t3code/commit/5e9b58e809d18b4ddae7cad9a78a8efa030aa21e)

- **主题搜索结果的下载量按界面语言显示**（外观与主题）

  本版的 ThemeSearchSection.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　切换语言后核对同一主题的下载数格式。 [#43890](https://github.com/pingdotgg/t3code/pull/43890) [13a910f5](https://github.com/pingdotgg/t3code/commit/13a910f50e6791b610d399c01d0eef814d89e0aa)

</details>

<details>
<summary>辅助功能（5）</summary>

- **终端字体预览允许 Escape 与应用快捷键传出**（辅助功能）

  本版 SettingsFontPreviews.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　修改设置字体示例时，让其持有焦点再执行应用快捷键。 [#46879](https://github.com/pingdotgg/t3code/pull/46879) [b4fd7ba4](https://github.com/pingdotgg/t3code/commit/b4fd7ba41811d76825ec1e186c32d75c42843b44)

- **读屏播报保留完整的组合 emoji**（辅助功能）

  已核对 turnDetailAnnouncement.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　更新会话播报截断时，用连接符组合图标验证边界。 [#46485](https://github.com/pingdotgg/t3code/pull/46485) [a2ba869f](https://github.com/pingdotgg/t3code/commit/a2ba869f2aa54e397011dc5d4b87bd303a11fcfb)

- **用量行向读屏提供消耗速度、重置时间和错误原因**（辅助功能）

  已核对 ThreadDetailsUsage.tsx 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　变更用量卡片时，听取正常、限流及错误三种状态的播报。 [#46544](https://github.com/pingdotgg/t3code/pull/46544) [f875b27e](https://github.com/pingdotgg/t3code/commit/f875b27e5a0cea608918fa21bbb955471276037a)

- **长读屏播报截断时保留组合重音**（辅助功能）

  本版的 turnDetailAnnouncement.ts 仍是这笔上游修改之前的版本。

  **重看条件**　用组合标记恰在长度边界的长句触发播报。 [#45174](https://github.com/pingdotgg/t3code/pull/45174) [fa7f7e91](https://github.com/pingdotgg/t3code/commit/fa7f7e91f452364989ae0ee69a4ae34e11f20067)

- **手机合并按钮按单层堆叠播报**（辅助功能）

  本版在 PullRequestMergeControls.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　以一层与多层的 PR 堆叠比较读屏提示。 [#45496](https://github.com/pingdotgg/t3code/pull/45496) [d4476294](https://github.com/pingdotgg/t3code/commit/d44762945a0ed73785345e15220d98fd0abe11e0)

</details>

<details>
<summary>资源与诊断（14）</summary>

- **移动端对一个缓存写入 token 使用单数单位**（资源与诊断）

  本版 UsageRouteScreen.tsx 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整用量单位或英文文案时，以零、一和多个 token 对照。 [#46787](https://github.com/pingdotgg/t3code/pull/46787) [89ba0007](https://github.com/pingdotgg/t3code/commit/89ba000739860234ab35d78ea70b9084c81d23c7)

- **移动端用量筛选区分名为 all 的环境和全部环境**（资源与诊断）

  本版的 ArchivedThreadsScreen.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　更改环境筛选键时，用标识恰为 all 的环境测试。 [#46736](https://github.com/pingdotgg/t3code/pull/46736) [7cf74465](https://github.com/pingdotgg/t3code/commit/7cf74465f20656aea7d10455ce9a38b8846d3af5)

- **用量扫描跳过非常规的转录文件**（资源与诊断）

  本版的 usageTranscriptReader.ts 仍是这笔上游修改之前的版本。

  **重看条件**　改动用量扫描时，核对目录中的普通文件、符号链接和管道。 [#46543](https://github.com/pingdotgg/t3code/pull/46543) [4230a155](https://github.com/pingdotgg/t3code/commit/4230a155b51c20f7bf4b4370ba25041e280690e8)

- **原子替换且增大的转录文件重新计算用量**（资源与诊断）

  本版 usageScanCache.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动用量缓存时，用相同路径而不同文件身份的新转录验证统计。 [#46581](https://github.com/pingdotgg/t3code/pull/46581) [7b0d9491](https://github.com/pingdotgg/t3code/commit/7b0d949173c3f942bf5eed5fad12fb9cfd27c18b)

- **命令行反馈列表的一轮一项正确使用单数**（资源与诊断）

  本版的 feedback.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在本地反馈列表中查看恰好一轮、一项的记录。 [#45322](https://github.com/pingdotgg/t3code/pull/45322) [15e232c3](https://github.com/pingdotgg/t3code/commit/15e232c391d73faf61ec7befe2d3f9751665b75c)

- **低用量图表采用整数 token 刻度**（资源与诊断）

  本版的 UsageProviderChart.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　用个位数 token 的数据检查横纵刻度。 [#45608](https://github.com/pingdotgg/t3code/pull/45608) [19c4134a](https://github.com/pingdotgg/t3code/commit/19c4134abe3ef06c380381056548806dd4afb5cd)

- **指标把 Antigravity 默认模型标为 Gemini**（资源与诊断）

  本版的 Attributes.ts 仍是这笔上游修改之前的版本。

  **重看条件**　查看一笔未显式指定模型的运行指标。 [#44219](https://github.com/pingdotgg/t3code/pull/44219) [8458f007](https://github.com/pingdotgg/t3code/commit/8458f00788a79c814fac0d4531862cb4b8afab3f)

- **反馈追踪的单字符计数用单数**（资源与诊断）

  本版的 feedbackRequest.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在可用的反馈追踪界面查看长度为一的文本。 [#42855](https://github.com/pingdotgg/t3code/pull/42855) [f1efcfb4](https://github.com/pingdotgg/t3code/commit/f1efcfb4948542237f6e2ceb5389de9e23f9baea)

- **服务端累计计数器导出为 OTLP 单调总和**（资源与诊断）

  本版的 Metrics.ts 仍是这笔上游修改之前的版本。

  **重看条件**　导出代表性累计指标时检查数据类型及单调标志。 [#43256](https://github.com/pingdotgg/t3code/pull/43256) [77cd243e](https://github.com/pingdotgg/t3code/commit/77cd243e6b5a09fa6e6bfc124bce19276ca74f65)

- **移除 Antigravity 实例后仍计入已有配置中的用量**（资源与诊断）

  本版的 AntigravityUsage.ts 仍是这笔上游修改之前的版本。

  **重看条件**　删除实例后对照历史用量总计和分项。 [#43526](https://github.com/pingdotgg/t3code/pull/43526) [25f47db0](https://github.com/pingdotgg/t3code/commit/25f47db09ef1f0b251ef63af565322003cb1f2bd)

- **单次遍历把资源历史样本汇总到时间桶**（资源与诊断）

  本版的 ResourceTelemetryHistory.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在长时间窗口下对照采样结果和执行时间。 [#44551](https://github.com/pingdotgg/t3code/pull/44551) [2042b29c](https://github.com/pingdotgg/t3code/commit/2042b29c2e34f6a954e9cb74e3407f66710a0622)

- **多次调用的回合逐次计算上下文阶梯价格**（资源与诊断）

  本版在 usageAggregation.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　使用同一回合里位于价格阶梯两侧的调用核对金额。 [#43676](https://github.com/pingdotgg/t3code/pull/43676) [314f59d1](https://github.com/pingdotgg/t3code/commit/314f59d1e7265fd576627156041fee382527fdbf)

- **用量导入只跳过一条错误记录时使用单数**（资源与诊断）

  本版的 usageFormatCopy.ts 仍是这笔上游修改之前的版本。

  **重看条件**　导入一条格式错误、其他记录有效的样例。 [#42974](https://github.com/pingdotgg/t3code/pull/42974) [09385a33](https://github.com/pingdotgg/t3code/commit/09385a33ce967cac83fbd1a3b4cba9fcfe688de3)

- **Windows 与 WSL 共用数据时避免重复计入用量警告**（资源与诊断）

  本版在 usageFormat.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　配置两种环境读取同一数据并对照警告数。 [#43379](https://github.com/pingdotgg/t3code/pull/43379) [049e83f2](https://github.com/pingdotgg/t3code/commit/049e83f2345ff058d15c4af7ccb3935b88b551ec)

</details>

<details>
<summary>翻译与构建（12）</summary>

- **用日语标签搜索共享听写词典**（翻译与构建）

  本版 settingsSearch.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　调整设置检索时，以日语界面显示的词典名称验证。 [#46849](https://github.com/pingdotgg/t3code/pull/46849) [acef1605](https://github.com/pingdotgg/t3code/commit/acef1605fcb23127bda4e3d083b2f7ea37d32a4a)

- **为字面相同但含义不同的标签提供独立翻译上下文**（翻译与构建）

  本版的 EnvironmentMachineIcon.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　调整翻译生成或上下文键时，核对机器、主题、语音和用量等入口。 [#46875](https://github.com/pingdotgg/t3code/pull/46875) [f2d53fd1](https://github.com/pingdotgg/t3code/commit/f2d53fd1494c3eaba048214a5dc1e2f4ecea62fd)

- **俄语与波兰语稍后提醒中一分钟的词形**（翻译与构建）

  俄语目录保留上游修订前的相关文案；本版没有波兰语目录。

  **重看条件**　维护时间单位时，在俄语中核对单分钟；采纳波兰语后再验证其目录。 [#46833](https://github.com/pingdotgg/t3code/pull/46833) [2a8b392b](https://github.com/pingdotgg/t3code/commit/2a8b392b956d373f88de3eed70cc8f1646eaad49)

- **账户页日期遵循界面语言**（翻译与构建）

  本版在 T3ConnectProfilePage.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　在可用的账户页面切换语言并比较日期。 [#45223](https://github.com/pingdotgg/t3code/pull/45223) [571c9996](https://github.com/pingdotgg/t3code/commit/571c999606c5aee8f8041f1995a8fbad701832d6)

- **手机 Git 概览显示已翻译的关联 PR 标题**（翻译与构建）

  本版的 GitOverviewSheet.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在非英语界面打开 Git 概览面板。 [#45990](https://github.com/pingdotgg/t3code/pull/45990) [ca6f2416](https://github.com/pingdotgg/t3code/commit/ca6f24164525e92c668fc21c23999d192a1a6e03)

- **PR 落后提交数使用应用语言格式**（翻译与构建）

  本版的 PullRequestBaseBranch.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　切换语言后检查落后多个提交的 PR。 [#45287](https://github.com/pingdotgg/t3code/pull/45287) [e207a1a9](https://github.com/pingdotgg/t3code/commit/e207a1a9e64d89c39d6873ae75c6a1189078dc63)

- **手机俄语浏览器预览正确显示多个标签的数量**（翻译与构建）

  本版在 browser-preview-button.tsx 等对应文件仍保留上游改动前的版本。

  **重看条件**　在二十一个标签等需要特殊词形的数量下检查文案。 [#46087](https://github.com/pingdotgg/t3code/pull/46087) [67dce286](https://github.com/pingdotgg/t3code/commit/67dce2868bb5aa0687acbc2a31163ef438a771c7)

- **系统默认语言跟随浏览器偏好变化**（翻译与构建）

  本版的 runtime.ts 仍是这笔上游修改之前的版本。

  **重看条件**　选择系统默认语言后修改浏览器首选语言。 [#46069](https://github.com/pingdotgg/t3code/pull/46069) [b56987d2](https://github.com/pingdotgg/t3code/commit/b56987d2f7af30d222f93629452868983174b90c)

- **德语设置中的 Agent 任务选项文案**（翻译与构建）

  本版的 ThreadDetailsTasks.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　在德语下核对详情项名称与设置搜索。 [#44918](https://github.com/pingdotgg/t3code/pull/44918) [ab9d039a](https://github.com/pingdotgg/t3code/commit/ab9d039ae87eb2244f3ab6537519d787dae61c6a)

- **GitHub 登录码的到期时间遵循时间格式设置**（翻译与构建）

  本版的 SourceControlAppSignInSettings.tsx 仍是这笔上游修改之前的版本。

  **重看条件**　切换十二或二十四小时制后查看登录提示。 [#44306](https://github.com/pingdotgg/t3code/pull/44306) [cef444e5](https://github.com/pingdotgg/t3code/commit/cef444e5531a2e5cbddc99ccfa510b5b50a0f211)

- **目标及子任务持续时间按应用语言显示**（翻译与构建）

  本版的 threadExecution.ts 仍是这笔上游修改之前的版本。

  **重看条件**　切换语言后比较同一时长的目标和子任务。 [#44408](https://github.com/pingdotgg/t3code/pull/44408) [e659bc4a](https://github.com/pingdotgg/t3code/commit/e659bc4ab53af76ae321c17da4657e0058541295)

- **为各客户端增加波兰语**（翻译与构建）

  现有 Web 和移动端语言目录都没有波兰语。上游增加了波兰语目录和语言选择。

  **重看条件**　决定扩大可选语言时，核对桌面、Web、手机以及自有文案的翻译覆盖。 [#41463](https://github.com/pingdotgg/t3code/pull/41463) [1d2248cf](https://github.com/pingdotgg/t3code/commit/1d2248cf01086968f643b053a3c948e597ce68a4)

</details>

<details>
<summary>发行与服务（9）</summary>

- **CI 在 Ubuntu 镜像停滞时恢复安装并输出日志**（发行与服务）

  本版在 action.yml 等对应文件仍保留上游改动前的版本。

  **重看条件**　更改 Linux 构建环境时，复核安装重试与超时报告。 [#45617](https://github.com/pingdotgg/t3code/pull/45617) [087ea16b](https://github.com/pingdotgg/t3code/commit/087ea16bc87c845a41603ae7528d5344e99ffb05)

- **应用内更新后重定向 Windows CLI 启动脚本**（发行与服务）

  本版的 serviceLauncherClient.ts 仍是这笔上游修改之前的版本。

  **重看条件**　启用相应更新渠道时，核对更新后的 t3.cmd 实际运行版本。 [#45879](https://github.com/pingdotgg/t3code/pull/45879) [d535c8c8](https://github.com/pingdotgg/t3code/commit/d535c8c8f6a1d1dc4abfa347dc2cd0c9874798be)

- **AppImage CLI 刚启动时收到停止信号仍能正常收尾**（发行与服务）

  本版的 DesktopCliShim.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在隔离 AppImage 环境中检查快速启动和退出。 [#44445](https://github.com/pingdotgg/t3code/pull/44445) [531ec4b5](https://github.com/pingdotgg/t3code/commit/531ec4b5a4baf5769bb308007f71f2ef1fac755e)

- **Provider 环境清理识别等价的 AppImage 挂载路径**（发行与服务）

  本版的 appImageRuntimeEnv.ts 仍是这笔上游修改之前的版本。

  **重看条件**　从 AppImage 启动 Provider 后审查环境路径。 [#44737](https://github.com/pingdotgg/t3code/pull/44737) [a6dc0b7e](https://github.com/pingdotgg/t3code/commit/a6dc0b7e53eaa2b9cc1710b23034d1611ed762ff)

- **清除服务更新备份前确认新版本已生效**（发行与服务）

  本版的 serviceLauncher.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更改服务更新与崩溃恢复时，验证重启确认和备份清理顺序。 [#42659](https://github.com/pingdotgg/t3code/pull/42659) [d8354f83](https://github.com/pingdotgg/t3code/commit/d8354f83e4ea21edcf40f36eef67266e7c77da71)

- **桌面禁用检查器后仍能执行发行启动验证**（发行与服务）

  本版的 smoke-desktop-app.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整 Electron fuse 时，对实际产物执行启动检查。 [#43694](https://github.com/pingdotgg/t3code/pull/43694) [8a99245c](https://github.com/pingdotgg/t3code/commit/8a99245caee28ff5828fb0d1b50c046ef604575a)

- **取消中继客户端安装时清理已准备的文件**（发行与服务）

  本版的 relayClient.ts 仍是这笔上游修改之前的版本。

  **重看条件**　实际维护托管安装流程时，中途取消下载后的安装。 [#43465](https://github.com/pingdotgg/t3code/pull/43465) [f437d6c3](https://github.com/pingdotgg/t3code/commit/f437d6c30c29e43b765d4b3bfd931f4b21d0a1df)

- **打包发行时保留 Web 静态资源清单**（发行与服务）

  本版在 release-desktop.yml 等对应文件仍保留上游改动前的版本。

  **重看条件**　在产出的 Web 包中对照资源清单与实际文件。 [#42806](https://github.com/pingdotgg/t3code/pull/42806) [25bbfb34](https://github.com/pingdotgg/t3code/commit/25bbfb34c85d993812b05c732b20fe94c88c530a)

- **Windows 静默安装关闭旧应用后重新启动**（发行与服务）

  本版的 installer.nsh 仍是这笔上游修改之前的版本。

  **重看条件**　验证发行安装器更新正在运行的旧版本。 [#43739](https://github.com/pingdotgg/t3code/pull/43739) [663421a7](https://github.com/pingdotgg/t3code/commit/663421a7f213fbfe32c6b0062b812ec8acf78df8)

</details>

<details>
<summary>开发工具（21）</summary>

- **浏览器测试文件之间清理 IndexedDB**（开发工具）

  本版测试有持续的环境注册和自己的 IndexedDB 生命周期。全局删除会影响跨步骤验证的缓存。

  **重看条件**　用连续两组独立数据验证隔离后，再决定数据库清理时机。 [#46820](https://github.com/pingdotgg/t3code/pull/46820) [4c329750](https://github.com/pingdotgg/t3code/commit/4c329750ba20240cd0fe967f66b9c3af92ad5a2c) · [#48020](https://github.com/pingdotgg/t3code/pull/48020) [3fa42915](https://github.com/pingdotgg/t3code/commit/3fa429150c7666e342d5b687df09b5f54dbaf652)

- **浏览器测试不通过 T3CODE_PORT 连接真实服务**（开发工具）

  本版 vite.config.ts 中仍可定位到上游更改前的代码片段。

  **重看条件**　改动浏览器测试环境变量时，在已运行服务的机器复核请求目标。 [#46738](https://github.com/pingdotgg/t3code/pull/46738) [facc02ea](https://github.com/pingdotgg/t3code/commit/facc02ea36a6ea8735b11abaca7c2937eb68098a)

- **快捷键配置经符号链接修改或改指向后自动重载**（开发工具）

  本版的 keybindings.ts 仍是这笔上游修改之前的版本。

  **重看条件**　调整配置监听时，分别编辑目标文件、重定向链接本身和重定向链中的中间链接。 [#46521](https://github.com/pingdotgg/t3code/pull/46521) [a4ae535e](https://github.com/pingdotgg/t3code/commit/a4ae535e8d4faa57b15a0077b2cca1acce876b05) · [#46726](https://github.com/pingdotgg/t3code/pull/46726) [894696d0](https://github.com/pingdotgg/t3code/commit/894696d0df5eada6498e6cffefff6c87035238d2) · [#46851](https://github.com/pingdotgg/t3code/pull/46851) [8a165fa4](https://github.com/pingdotgg/t3code/commit/8a165fa4525690d5d291f27465b45124289c7036)

- **测试环境回应应用首次发起的发现请求**（开发工具）

  已核对 fakeEnvironment.ts 的改动，当前代码与上游补丁前后均有差异，该场景仍待逐项验证。

  **重看条件**　变更浏览器测试启动流程时，检查首个发现请求是否需要额外准备步骤。 [#46858](https://github.com/pingdotgg/t3code/pull/46858) [76f53002](https://github.com/pingdotgg/t3code/commit/76f53002fba6a47c99c8949a675d62a0b2ebb5a4)

- **JSON 数组或对象只有一个逗号时拒绝解析**（开发工具）

  本版的 schemaJson.ts 仍是这笔上游修改之前的版本。

  **重看条件**　更新向 Agent 展示的 JSON 解析器时，比较空容器、尾随逗号及单独逗号。 [#46501](https://github.com/pingdotgg/t3code/pull/46501) [2c5bbcd1](https://github.com/pingdotgg/t3code/commit/2c5bbcd1ac535f1e87b5f527b0dffe86350534cc)

- **存在同名 t3 启动器时正确引用实际启动命令**（开发工具）

  本版在 install.ts 等对应文件仍保留上游改动前的版本。

  **重看条件**　把两个 t3 加入 PATH，检查命令提示所指向的程序。 [#46150](https://github.com/pingdotgg/t3code/pull/46150) [b845e0c9](https://github.com/pingdotgg/t3code/commit/b845e0c96d95748dfac6a91a69b4d13877607b2c)

- **CLI 更新及卸载正确报告无法读取主目录的服务**（开发工具）

  本版的 update.ts 仍是这笔上游修改之前的版本。

  **重看条件**　核对服务已安装但服务主目录不可读时的更新与卸载提示。 [#45082](https://github.com/pingdotgg/t3code/pull/45082) [8f2c090a](https://github.com/pingdotgg/t3code/commit/8f2c090a93218e156a137b952645b0ff55fc3c6e) · [#45170](https://github.com/pingdotgg/t3code/pull/45170) [a84d7dd8](https://github.com/pingdotgg/t3code/commit/a84d7dd8add9c7a9f8d1ae430a65bac1c4bf14a7)

- **Linux 搜索可执行文件时跳过 PATH 中的普通文件**（开发工具）

  本版的 NonBlockingSpawner.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在隔离环境中用混合目录和普通文件的 PATH 验证。 [#45432](https://github.com/pingdotgg/t3code/pull/45432) [bf9e9851](https://github.com/pingdotgg/t3code/commit/bf9e9851095be8fc88af73f123f76c9df7da11a4)

- **选择 Node 时跳过指向自身的独立启动器并继续查找**（开发工具）

  本版的 nodeRuntime.ts 仍是这笔上游修改之前的版本。

  **重看条件**　将自引用启动器放在真正 Node 前面后运行发现。 [#45467](https://github.com/pingdotgg/t3code/pull/45467) [9c5dea3b](https://github.com/pingdotgg/t3code/commit/9c5dea3b06f06f9882537fff85c97566fbf15892)

- **策略模板拒绝空的输出目录**（开发工具）

  本版的 policy.ts 仍是这笔上游修改之前的版本。

  **重看条件**　将输出目录留空并核对 CLI 的参数反馈。 [#45380](https://github.com/pingdotgg/t3code/pull/45380) [7607864f](https://github.com/pingdotgg/t3code/commit/7607864f89e88669a4a9320c554d4337cf3aeda9)

- **将设置写入符号链接实际指向的文件**（开发工具）

  本版的 symlink.ts 仍是这笔上游修改之前的版本。

  **重看条件**　在隔离配置中保存通过符号链接引用的设置。 [#45298](https://github.com/pingdotgg/t3code/pull/45298) [c08740e0](https://github.com/pingdotgg/t3code/commit/c08740e09881a9179a200536df4d038f6551eba4)

- **命令行区分 SQLite 的无穷值和空值**（开发工具）

  本版的 t3-sqlite-state.ts 仍是这笔上游修改之前的版本。

  **重看条件**　查看同时含无穷数与 NULL 的查询结果。 [#45735](https://github.com/pingdotgg/t3code/pull/45735) [0f85bc4f](https://github.com/pingdotgg/t3code/commit/0f85bc4fd20205c7bec67901110c893e5d8468be)

- **命令行重启时正确识别已安装的服务**（开发工具）

  本版的 service.ts 仍是这笔上游修改之前的版本。

  **重看条件**　对已安装但暂时停止的服务执行状态检查及重启。 [#45014](https://github.com/pingdotgg/t3code/pull/45014) [ed547854](https://github.com/pingdotgg/t3code/commit/ed547854e8afed376ac618d469a1bef39d9fd881)

- **命令行查看会话时拒绝负的消息数**（开发工具）

  本版的 thread.ts 仍是这笔上游修改之前的版本。

  **重看条件**　测试消息数量为零、正值和负值时的命令反馈。 [#43298](https://github.com/pingdotgg/t3code/pull/43298) [2e4c3b04](https://github.com/pingdotgg/t3code/commit/2e4c3b0490706d520286f03ce36066385dba5b47)

- **发布视频工具支持移动端演示**（开发工具）

  本版在 fake-claude.mjs 等对应文件仍保留上游改动前的版本。

  **重看条件**　制作手机功能演示时，核对设备画面、录制与输出流程。 [#43330](https://github.com/pingdotgg/t3code/pull/43330) [30ad6c28](https://github.com/pingdotgg/t3code/commit/30ad6c2806ead3715ba3454d440d84d714c08ddf)

- **macOS 服务状态区分已停止及已停用的启动项**（开发工具）

  本版的 bootService.ts 仍是这笔上游修改之前的版本。

  **重看条件**　分别查看已停止与已禁用的 launch agent。 [#42715](https://github.com/pingdotgg/t3code/pull/42715) [34186485](https://github.com/pingdotgg/t3code/commit/341864854bea1dc891805d64915ffdeb6d4011e2)

- **macOS 策略配置文件保留回车字符**（开发工具）

  本版的 policyTemplates.ts 仍是这笔上游修改之前的版本。

  **重看条件**　生成并读取带回车的策略模板。 [#44680](https://github.com/pingdotgg/t3code/pull/44680) [2a5bbc23](https://github.com/pingdotgg/t3code/commit/2a5bbc239666fa729e53c6e3242d58eda03545a1)

- **在设备池中测量手机切换会话、标签和内存开销**（开发工具）

  本版没有上游这套 mobile-metrics 脚本。它依赖设备池和用于各轮测量的客户端准备流程。

  **重看条件**　安排可重复的手机性能测量时，核对现有设备池、准备数据和指标输出。 [#42975](https://github.com/pingdotgg/t3code/pull/42975) [eb9e8ae4](https://github.com/pingdotgg/t3code/commit/eb9e8ae42fd78a8b0c439fa4067396104a4c21a4)

- **命令行追踪摘要正确显示一条 span**（开发工具）

  本版的 trace.ts 仍是这笔上游修改之前的版本。

  **重看条件**　查看仅含一个 span 的本地追踪。 [#43231](https://github.com/pingdotgg/t3code/pull/43231) [e380d41c](https://github.com/pingdotgg/t3code/commit/e380d41c2c1eda89e38a51445ca4aac90afb023e)

- **命令行分类选择器在输入流关闭时退出**（开发工具）

  本版的 triage.ts 仍是这笔上游修改之前的版本。

  **重看条件**　给分类命令的交互输入发送文件结束并检查退出状态。 [#43449](https://github.com/pingdotgg/t3code/pull/43449) [d1b4b60d](https://github.com/pingdotgg/t3code/commit/d1b4b60d1695da0d24a7c3e5de334188c1b4e196)

- **测量 Web 会话切换、交互、渲染与内存**（开发工具）

  本版没有该版本的 client-metrics 基准入口，上游在真实客户端切换会话并采集性能指标。

  **重看条件**　接入持续的客户端性能基准时，同时核对准备数据与 Provider 冷启动。 [#42606](https://github.com/pingdotgg/t3code/pull/42606) [94af14b1](https://github.com/pingdotgg/t3code/commit/94af14b1f29779e7e3371ad18fd5960e31253fc3)

</details>

<details>
<summary>搜索（1）</summary>

- **通过评论或文件页链接匹配 PR 标题**（搜索）

  本版合并分支 PR 和显式链接的路径不同，原补丁依赖上游归一化后的 PR 身份。

  **重看条件**　对照同编号不同仓库、评论链接和 files 标签页，验证标题和搜索结果去重。 [#47471](https://github.com/pingdotgg/t3code/pull/47471) [e085342c](https://github.com/pingdotgg/t3code/commit/e085342ccae2cb446766ad487164822d00d41974)

</details>

<details>
<summary>性能与编排（1）</summary>

- **开始排队消息前缩小历史读取范围**（性能与编排）

  本版在派发前还要检查当前工作目录、待处理消息和恢复状态；缩减读取范围时须保留这些判断依赖的记录。

  **重看条件**　用长会话对照同一输入的队列顺序、失败重试、目录恢复和 SQL 读取行数。 [#47544](https://github.com/pingdotgg/t3code/pull/47544) [ab091dfe](https://github.com/pingdotgg/t3code/commit/ab091dfeddf70a8aa445350e7ed6006e6034963e)

</details>

<details>
<summary>Provider 与用量（1）</summary>

- **通过 agy usage 读取订阅额度**（Provider 与用量）

  当前 fork 已有按 Google 账号实例读取额度的实现。官方使用 agy usage --json；尚需保证多账号和独立配置目录拿到对应账号，而不是系统默认账号。

  **重看条件**　用两个独立配置分别验证正常返回、未登录、旧 CLI 回退和额度重置时间。 [#47750](https://github.com/pingdotgg/t3code/pull/47750) [2674f6dc](https://github.com/pingdotgg/t3code/commit/2674f6dcaae247f1fc3be39fca85e259c94e72d4)

</details>

<details>
<summary>浏览器与预览（1）</summary>

- **在地址栏中打开以双斜线开头的地址**（浏览器与预览）

  共享地址解析同时涉及预览与本地路径；需要限定为用户在地址栏明确输入的导航。

  **重看条件**　分别验证 //host/path、反斜线网络路径、普通搜索和本地文件链接。 [#47693](https://github.com/pingdotgg/t3code/pull/47693) [17e22395](https://github.com/pingdotgg/t3code/commit/17e22395ff4948d6735997492a4ec4c35d72f7b0)

</details>

<details>
<summary>Provider 与进程（1）</summary>

- **Linux 启动进程时检查工作目录可搜索性**（Provider 与进程）

  本版的非阻塞启动器与上游版本不同；目录权限、符号链接和启动失败需要用真实 Linux 权限模型验证。

  **重看条件**　在非 root Linux 上测试无搜索权限的目录、普通文件与可用目录。 [#47744](https://github.com/pingdotgg/t3code/pull/47744) [e36111b6](https://github.com/pingdotgg/t3code/commit/e36111b64a75221997a1cc33efcbc7cca9138a4f)

</details>

<details>
<summary>聊天与会话（2）</summary>

- **切换会话后保留单独工具行的展开状态**（聊天与会话）

  涉及 fork 的时间线折叠与上下文明细展示，原补丁依赖不同的行状态所有者。

  **重看条件**　验证跨会话返回后仅恢复原行、不复用另一会话的展开状态。 [#47746](https://github.com/pingdotgg/t3code/pull/47746) [8fc71a2e](https://github.com/pingdotgg/t3code/commit/8fc71a2eec14a8e00b98adf43bf70f8b5fd2ef78)

- **后续消息、文件标签和未闭合代码块中的引用**（聊天与会话）

  这些解析路径还承载 fork 私有的上下文引用，直接切换序列化器可能改变复制或发回模型的文本。

  **重看条件**　用混合 ShowAI 引用、字面尖括号和未闭合围栏核对原文、复制和再次发送。 [#47967](https://github.com/pingdotgg/t3code/pull/47967) [536a33cc](https://github.com/pingdotgg/t3code/commit/536a33ccb5c5938720872266ef501ff342a6f4bf) · [#47986](https://github.com/pingdotgg/t3code/pull/47986) [3fac5b2a](https://github.com/pingdotgg/t3code/commit/3fac5b2ad2b07a60ce21a43e4191cf8f86dafcd3) · [#48011](https://github.com/pingdotgg/t3code/pull/48011) [e8821f84](https://github.com/pingdotgg/t3code/commit/e8821f84d99ab2b351b2a60dc80f4033b3b1884c)

</details>

<details>
<summary>草稿与附件（1）</summary>

- **召回以文件引用结尾的历史消息**（草稿与附件）

  fork 的引用恢复要同时处理附件、上下文记录和私有引用；上游的末尾空格恢复使用另一版输入 token 收集器。

  **重看条件**　验证最后一个 token 的光标、附件身份和发送后的原始内容。 [#47757](https://github.com/pingdotgg/t3code/pull/47757) [5b670136](https://github.com/pingdotgg/t3code/commit/5b670136d2d0fcd2c65203ea2a3f169bbf803fc8)

</details>

<details>
<summary>文件预览（2）</summary>

- **Word 文档在分页布局中跳转目录**（文件预览）

  本版的 Office 分页与组件测试结构不同。要求迟到的布局完成后仍跳到所选书签。

  **重看条件**　用长文档连续点击两个目录并切换文件，验证最后的目标。 [#48139](https://github.com/pingdotgg/t3code/pull/48139) [97d38515](https://github.com/pingdotgg/t3code/commit/97d385152c80d4d8b9741d8b5bc28b53218fc0b1)

- **在 ZIP 成员大小中使用应用语言的小数分隔符**（文件预览）

  上游同时更改桌面、手机和聊天附件格式化的多处接口。fork 有私有附件与引用展示，需要避免修改传输值或覆盖既有格式。

  **重看条件**　在中、法、德三种语言验证 ZIP 与普通附件，并检查字节数本身。 [#48167](https://github.com/pingdotgg/t3code/pull/48167) [443e4c49](https://github.com/pingdotgg/t3code/commit/443e4c49a82f60209c8eaa7e8a6414a12e7dd214)

</details>

<details>
<summary>文本与国际化（1）</summary>

- **判断文本方向时识别不带空格的短破折号**（文本与国际化）

  本版的方向投票与全角标点规则已有改动，不能只替换旧的分词条件。

  **重看条件**　比较混排阿拉伯语、中文、英文和数字，验证聊天、编辑器和预览方向。 [#48144](https://github.com/pingdotgg/t3code/pull/48144) [0becaf00](https://github.com/pingdotgg/t3code/commit/0becaf00e829310d6a483e6c59ee2d00ab7b7d5f)

</details>

<details>
<summary>文件差异（1）</summary>

- **载入差异时固定骨架屏和提交菜单的位置**（文件差异）

  本版差异面板布局与聚焦逻辑不同，旧面板不能直接沿用上游锚点。

  **重看条件**　用较慢的仓库切换提交并滚动，检查菜单和选中行的位置。 [#47899](https://github.com/pingdotgg/t3code/pull/47899) [a1ed7da8](https://github.com/pingdotgg/t3code/commit/a1ed7da8643435b5da66a831bdf9b0c398d232a3)

</details>

<details>
<summary>Provider 与会话（12）</summary>

- **升级打过补丁的 Cursor SDK**（Provider 与会话）

  叉仓在原 SDK 上保留可执行文件、恢复和流终止行为。

  **重看条件**　迁移本地补丁并在真实 Cursor 恢复会话后再升级。 [#48531](https://github.com/pingdotgg/t3code/pull/48531) [7efcb353](https://github.com/pingdotgg/t3code/commit/7efcb353cacd5a3adeb362617b4ed4d06774a1a2) · [#35704](https://github.com/pingdotgg/t3code/pull/35704) [e381aa7c](https://github.com/pingdotgg/t3code/commit/e381aa7c0787c0b4f3cd2d6e06d7902c491d647b)

- **卸载 Codex 会话时同步处理其原生子代理**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `ProviderSessionManager.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#48599](https://github.com/pingdotgg/t3code/pull/48599) [8cda3150](https://github.com/pingdotgg/t3code/commit/8cda315079ae2b0d5ec1ab71cc0138c7090438f4)

- **Codex 停止后准确标出未发送的跟进消息**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `CodexAdapterV2.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#48712](https://github.com/pingdotgg/t3code/pull/48712) [7ad756c5](https://github.com/pingdotgg/t3code/commit/7ad756c5cad373e0a981405a2c93059d8c8ae053)

- **无法重建工作树时提供工作区恢复入口**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `ProviderTurnStartService.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#48810](https://github.com/pingdotgg/t3code/pull/48810) [076a4493](https://github.com/pingdotgg/t3code/commit/076a4493da8f0868d9789e021203ba8de58bfd5d)

- **在首条回答后正确排列中途指示**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `AntigravityProtocol.ts`、`adapter.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49057](https://github.com/pingdotgg/t3code/pull/49057) [e389f8cb](https://github.com/pingdotgg/t3code/commit/e389f8cbcc93d36d34e99207b61c35f724c7e303)

- **改变供应商空闲回收及后台进程的生命周期**（Provider 与会话）

  叉仓会保留特定的长任务、会话恢复及 Bot 后台活动。

  **重看条件**　用真实后台任务、空闲恢复与正常关闭验证进程所有权。 [#49083](https://github.com/pingdotgg/t3code/pull/49083) [a36b40bd](https://github.com/pingdotgg/t3code/commit/a36b40bdb0e3a1ca2941527e6bbd840cb47f58cd) · [#49350](https://github.com/pingdotgg/t3code/pull/49350) [8c9654f3](https://github.com/pingdotgg/t3code/commit/8c9654f3ec5cacd635bc003ac31a8f19b10077dc) · [#49438](https://github.com/pingdotgg/t3code/pull/49438) [926a41f7](https://github.com/pingdotgg/t3code/commit/926a41f7f001b6e16b035e6acb0af55be577546d)

- **优化用量页加载与时间窗口切换**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `usage.ts`、`AntigravityUsage.ts`、`UsageService.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49160](https://github.com/pingdotgg/t3code/pull/49160) [fcad47a7](https://github.com/pingdotgg/t3code/commit/fcad47a7ae50570d9a52c92745091c3930c196c6)

- **更新 ACP 协议绑定**（Provider 与会话）

  叉仓的 ACP 依赖与多家 provider 的选项和权限检查共同工作。

  **重看条件**　验证多种 ACP 实例和原有补丁后升级。 [#46397](https://github.com/pingdotgg/t3code/pull/46397) [2ba59aa6](https://github.com/pingdotgg/t3code/commit/2ba59aa6b6d191b323aae780510574b4d8215f94)

- **托管 Codex 身份刷新**（Provider 与会话）

  不同账号、托管实例与本机订阅在叉仓有不同来源。

  **重看条件**　用隔离的受管实例验证刷新、登出和过期错误提示。 [#49277](https://github.com/pingdotgg/t3code/pull/49277) [f5f318d2](https://github.com/pingdotgg/t3code/commit/f5f318d2e50887e21d79a267688936d33584a526)

- **委派任务停止提示忽略已回滚的运行**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `ProviderTurnStartService.ts`、`RestartBackgroundNote.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49392](https://github.com/pingdotgg/t3code/pull/49392) [e0a63d52](https://github.com/pingdotgg/t3code/commit/e0a63d52cab2e16e9dbdbc9792c98a85bbee1a03)

- **运行时退出时结束相应后台活动**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `adapter.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49409](https://github.com/pingdotgg/t3code/pull/49409) [5f937168](https://github.com/pingdotgg/t3code/commit/5f93716816d138653d387744a2185cb3b79abae9)

- **Codex 在启动中被停止时保留已接受的回合**（Provider 与会话）

  官方修改与本仓实现改到了同一段代码，涉及 `CodexAdapterV2.ts`。

  **重看条件**　在对应供应商的启动、停止及恢复路径验证，并检查权限没有扩大。 [#49435](https://github.com/pingdotgg/t3code/pull/49435) [8b306d5d](https://github.com/pingdotgg/t3code/commit/8b306d5d8fa44f4e038671fbbf729e65da3f750f)

</details>

<details>
<summary>文本与链接（6）</summary>

- **链接 Markdown 行内代码里跨行的路径**（文本与链接）

  官方修改与本仓实现改到了同一段代码，涉及 `markdownDocument.ts`。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#48115](https://github.com/pingdotgg/t3code/pull/48115) [1594341f](https://github.com/pingdotgg/t3code/commit/1594341f0780dee379730bcb483175480d97869f)

- **保留 Markdown 中的大写邮件协议链接**（文本与链接）

  官方修改与本仓实现改到了同一段代码，涉及 `markdownHast.ts`。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#48082](https://github.com/pingdotgg/t3code/pull/48082) [6ac963b6](https://github.com/pingdotgg/t3code/commit/6ac963b680b6a40c7cbde8b4f56000643b290ea1)

- **打开常用目录以外、无扩展名的 Codex 引用**（文本与链接）

  官方修改与本仓实现改到了同一段代码，涉及 `codexFileCitations.ts`。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#49192](https://github.com/pingdotgg/t3code/pull/49192) [7fa12e11](https://github.com/pingdotgg/t3code/commit/7fa12e11097f73b0de0c423f9a606d385d7bef70)

- **保留嵌套引用中的 Mermaid 代码边界**（文本与链接）

  官方修改与本仓实现改到了同一段代码，涉及 `MarkdownCodeBlock.logic.ts`。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#49271](https://github.com/pingdotgg/t3code/pull/49271) [511a1e26](https://github.com/pingdotgg/t3code/commit/511a1e264be699343e5dddbd602e74539e477ce8)

- **会话搜索不跨越用户 HTML 的换行**（文本与链接）

  官方修改与本仓实现改到了同一段代码，涉及 `threadFindText.ts`。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#49449](https://github.com/pingdotgg/t3code/pull/49449) [e85320e5](https://github.com/pingdotgg/t3code/commit/e85320e5199dd30ddfae831e54a2a1cbf521155f)

- **文件链接中的父目录片段按实际路径解析**（文本与链接）

  官方修改与本仓实现改到了同一段代码，涉及 `filePath.ts`。

  **重看条件**　在普通消息、代码块、合成字符和跨行输入中对照渲染与复制结果。 [#49479](https://github.com/pingdotgg/t3code/pull/49479) [6c0626ae](https://github.com/pingdotgg/t3code/commit/6c0626ae605ac2fa390dba27e0bc6013c050719a)

</details>

<details>
<summary>客户端与服务（6）</summary>

- **性能采样遇到缺少源码映射的帧时继续运行**（客户端与服务）

  官方与本仓的文件或组件结构不同，涉及 `client-metrics.ts`、`trace.ts`。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#48495](https://github.com/pingdotgg/t3code/pull/48495) [49cf444a](https://github.com/pingdotgg/t3code/commit/49cf444a1b73c5d001df8f0ce1369910452d419a)

- **侧聊提交链接在父会话差异页打开**（客户端与服务）

  官方修改与本仓实现改到了同一段代码，涉及 `openPullRequestLink.ts`。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#48573](https://github.com/pingdotgg/t3code/pull/48573) [8472581f](https://github.com/pingdotgg/t3code/commit/8472581f89f18b137a7cc389e388cb197bcad79b)

- **聊天链接保留浏览器的修饰键行为**（客户端与服务）

  官方修改与本仓实现改到了同一段代码，涉及 `V2ItemInspector.tsx`。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#48693](https://github.com/pingdotgg/t3code/pull/48693) [3e0f458c](https://github.com/pingdotgg/t3code/commit/3e0f458c13141fb4056c6c349331d0253cc8546c)

- **并发添加目录时打开最新选择**（客户端与服务）

  官方修改与本仓实现改到了同一段代码，涉及 `CommandPalette.tsx`。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#48893](https://github.com/pingdotgg/t3code/pull/48893) [25808f03](https://github.com/pingdotgg/t3code/commit/25808f034575a2fcc5b7dc55fe4eae09ceeac528)

- **重新打开较早收尾会话的标签页**（客户端与服务）

  官方修改与本仓实现改到了同一段代码，涉及 `ReopenClosedViewShortcut.tsx`。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49321](https://github.com/pingdotgg/t3code/pull/49321) [fb8873ce](https://github.com/pingdotgg/t3code/commit/fb8873cea7368ed7e9cd942953d996e6b06e74e4)

- **空文件读取不显示逆序行号**（客户端与服务）

  官方修改与本仓实现改到了同一段代码，涉及 `itemDetail.ts`。

  **重看条件**　在对应产品入口验证正常、取消和失败路径，与当前实现对照。 [#49452](https://github.com/pingdotgg/t3code/pull/49452) [4215e0de](https://github.com/pingdotgg/t3code/commit/4215e0de2a262cebc44458b24db8ffae9e460e8a)

</details>

<details>
<summary>浏览器与设备（1）</summary>

- **网页标注、预览桥及远程设备信任边界**（浏览器与设备）

  叉仓浏览器预览和设备转发有独立的授权、来源与进程所有权约束。

  **重看条件**　在授权的预览页面与设备宿主验证来源、正常操作和撤销。 [#47731](https://github.com/pingdotgg/t3code/pull/47731) [60355099](https://github.com/pingdotgg/t3code/commit/6035509917319d443e958be66074feea052dc727) · [#46519](https://github.com/pingdotgg/t3code/pull/46519) [b87b8aa9](https://github.com/pingdotgg/t3code/commit/b87b8aa91d8718664a127a49e2351a6b52a905a4) · [#46611](https://github.com/pingdotgg/t3code/pull/46611) [3aaa4098](https://github.com/pingdotgg/t3code/commit/3aaa4098f6e5366d5dc2a2886eb7373438777ddc) · [#49267](https://github.com/pingdotgg/t3code/pull/49267) [89822a0b](https://github.com/pingdotgg/t3code/commit/89822a0bfb143a6c0b0b1d9835fd89a0c262661c) · [#46617](https://github.com/pingdotgg/t3code/pull/46617) [25281fba](https://github.com/pingdotgg/t3code/commit/25281fba6bc998bd20ce2b40fcf1a2c5974c43df)

</details>

<details>
<summary>用量与诊断（5）</summary>

- **诊断进程名保留完整旗帜字符**（用量与诊断）

  官方修改与本仓实现改到了同一段代码，涉及 `DiagnosticsSettings.logic.ts`。

  **重看条件**　在本地诊断或用量界面核对真实记录、单位、权限与刷新行为。 [#48563](https://github.com/pingdotgg/t3code/pull/48563) [28a4a03a](https://github.com/pingdotgg/t3code/commit/28a4a03a519b6458f1fcdd29354da159d5b84751)

- **关闭高级设置后归还后台活动控件焦点**（用量与诊断）

  官方修改与本仓实现改到了同一段代码，涉及 `BackgroundActivitySettings.tsx`。

  **重看条件**　在本地诊断或用量界面核对真实记录、单位、权限与刷新行为。 [#48593](https://github.com/pingdotgg/t3code/pull/48593) [9719d0ad](https://github.com/pingdotgg/t3code/commit/9719d0ad24d38581421a2d1fb87d12f5ea2a71d6)

- **用应用语言显示用量费用和会话数**（用量与诊断）

  官方修改与本仓实现改到了同一段代码，涉及 `UsageRouteScreen.tsx`。

  **重看条件**　在本地诊断或用量界面核对真实记录、单位、权限与刷新行为。 [#48949](https://github.com/pingdotgg/t3code/pull/48949) [97163606](https://github.com/pingdotgg/t3code/commit/97163606c5aa640a18b5d89c5d1d126497650de7)

- **用应用语言显示用量百分比**（用量与诊断）

  官方修改与本仓实现改到了同一段代码，涉及 `UsageRouteScreen.tsx`、`UsageModelDialog.tsx`、`UsagePage.tsx`。

  **重看条件**　在本地诊断或用量界面核对真实记录、单位、权限与刷新行为。 [#49039](https://github.com/pingdotgg/t3code/pull/49039) [8ce78ccf](https://github.com/pingdotgg/t3code/commit/8ce78ccf427aa58ae0462bad9a3350eb79083af6)

- **用应用语言显示缓存节省比例**（用量与诊断）

  官方修改与本仓实现改到了同一段代码，涉及 `UsageRouteScreen.tsx`。

  **重看条件**　在本地诊断或用量界面核对真实记录、单位、权限与刷新行为。 [#49560](https://github.com/pingdotgg/t3code/pull/49560) [9c66c4de](https://github.com/pingdotgg/t3code/commit/9c66c4dea202dfaeacde19472dcfb20a55a368b7)

</details>

<details>
<summary>连接与同步（2）</summary>

- **手机恢复时更快替换过期连接**（连接与同步）

  叉仓已有在后台保持原会话同时验证或重连的实现。

  **重看条件**　逐项验证本地、LAN、过期连接和并发恢复，再决定是否需要补充。 [#48468](https://github.com/pingdotgg/t3code/pull/48468) [dfa94efc](https://github.com/pingdotgg/t3code/commit/dfa94efccf352d51e7de6980c969b9a303eb0867)

- **精简服务器配置与跨客户端推送**（连接与同步）

  叉仓传递额外的 Bot、设备、权限和项目配置。

  **重看条件**　分别对比本地、远端与旧版客户端的配置字段和订阅。 [#46798](https://github.com/pingdotgg/t3code/pull/46798) [1c05ccbc](https://github.com/pingdotgg/t3code/commit/1c05ccbc42d070b99c0a84c9c63c8d49f630ad28)

</details>

<details>
<summary>界面与设置（1）</summary>

- **允许供应商实例使用 Cursor 或 Grok 名称**（界面与设置）

  官方修改与本仓实现改到了同一段代码，涉及 `serverSettings.ts`。

  **重看条件**　在实际设置页验证保存、旧服务器的反馈和键盘操作。 [#48571](https://github.com/pingdotgg/t3code/pull/48571) [8f69a9a4](https://github.com/pingdotgg/t3code/commit/8f69a9a46d06a240c69e2e404ba86a043ef2e0d4)

</details>

<details>
<summary>终端（4）</summary>

- **终端字号使用界面语言的小数点**（终端）

  官方修改与本仓实现改到了同一段代码，涉及 `TerminalAppearanceSection.tsx`。

  **重看条件**　用真实终端验证启动、输入、关闭与第二客户端订阅。 [#48605](https://github.com/pingdotgg/t3code/pull/48605) [7b3400ae](https://github.com/pingdotgg/t3code/commit/7b3400aeb3f2c8e50a19ec4d4592fd4e05c0740f)

- **终端启动中粘贴后按回车提交**（终端）

  官方修改与本仓实现改到了同一段代码，涉及 `Manager.ts`。

  **重看条件**　用真实终端验证启动、输入、关闭与第二客户端订阅。 [#48799](https://github.com/pingdotgg/t3code/pull/48799) [d1bcb92d](https://github.com/pingdotgg/t3code/commit/d1bcb92d39b8d0eb2af49624fc657dfafae96aed)

- **终端启动时取消等待中的长粘贴**（终端）

  官方修改与本仓实现改到了同一段代码，涉及 `terminalPaste.ts`、`Manager.ts`、`ThreadTerminalDrawer.tsx`。

  **重看条件**　用真实终端验证启动、输入、关闭与第二客户端订阅。 [#48865](https://github.com/pingdotgg/t3code/pull/48865) [9f5dc8d7](https://github.com/pingdotgg/t3code/commit/9f5dc8d7ab9d0bc082cb5c34f5891a9c2093e3c0)

- **裁剪终端历史时保留后续转义序列**（终端）

  官方修改与本仓实现改到了同一段代码，涉及 `terminal.ts`。

  **重看条件**　用真实终端验证启动、输入、关闭与第二客户端订阅。 [#49167](https://github.com/pingdotgg/t3code/pull/49167) [6e926a7d](https://github.com/pingdotgg/t3code/commit/6e926a7db743d4cbf1b69b59cd48da866f71898d)

</details>

<details>
<summary>远程与服务（1）</summary>

- **对齐官方遥测和外部服务地址的隐私处理**（远程与服务）

  上游同时修改托管 relay、采集器和多个客户端。本仓的服务出口已经单独裁剪。

  **重看条件**　仅移植确实存在的本地展示与日志脱敏路径，并检查私有服务地址。 [#46614](https://github.com/pingdotgg/t3code/pull/46614) [c58ce1b3](https://github.com/pingdotgg/t3code/commit/c58ce1b30f0c1e04165890f7781c2aa31f1df1f3)

</details>

## 当前不适用（41）

<details>
<summary>Agent 与模型（1）</summary>

- **在非 Linux 平台跳过 ACP 二进制的 libc 探测**（Agent 与模型）

  ACP 注册表在本版按操作系统和 CPU 架构选平台，启动时没有 Linux libc 探测路径。

  **重看条件**　采用区分 glibc 与 musl 的二进制选择后，复测 Windows 启动。 [#46536](https://github.com/pingdotgg/t3code/pull/46536) [c08a5895](https://github.com/pingdotgg/t3code/commit/c08a5895beb016dcfabfaf9cd262a88ac98ad594)

</details>

<details>
<summary>侧栏与导航（2）</summary>

- **移除会话卡片悬停时的固定按钮**（侧栏与导航）

  本版原本就没有上游要删除的卡片悬停固定入口。已置顶会话通过本版已有操作取消固定。

  **重看条件**　更改卡片的固定和取消固定入口时，核对键盘与指针操作。 [#46452](https://github.com/pingdotgg/t3code/pull/46452) [b09e680e](https://github.com/pingdotgg/t3code/commit/b09e680eeb07bc8e2b3bd399ccc5ee85776cd4da)

- **拖动会话行布局项后保持设置对话框打开**（侧栏与导航）

  本版没有官方会话行布局编辑器及其拖动操作。

  **重看条件**　接入可编辑会话行布局时，复测拖动完成后的对话框状态。 [#45641](https://github.com/pingdotgg/t3code/pull/45641) [993a5de5](https://github.com/pingdotgg/t3code/commit/993a5de56f39fb4868e1ff803df0976a93cf0689)

</details>

<details>
<summary>工单与 PR（2）</summary>

- **搜索已加载目录之外的 Jira 经办人**（工单与 PR）

  在 Jira 驱动缺位时，没有查询该平台经办人的实际路径。

  **重看条件**　接入 Jira Cloud 时，用位于已加载目录之外的账号测试。 [#39944](https://github.com/pingdotgg/t3code/pull/39944) [835de282](https://github.com/pingdotgg/t3code/commit/835de2827eb44ee23d01e8af700214a007f5cf26)

- **Jira Service Management 区分内部备注和客户回复**（工单与 PR）

  本版没有 Jira Service Management 驱动，选择评论受众并向该平台发布的操作不可用。

  **重看条件**　接入 Jira Service Management 时，分别核对内部备注、客户回复和权限。 [#39942](https://github.com/pingdotgg/t3code/pull/39942) [dcac7cfe](https://github.com/pingdotgg/t3code/commit/dcac7cfed60e1f7bf85fb469a0f88567f625dd86)

</details>

<details>
<summary>工作流（3）</summary>

- **重开右栏时跳过已删除的工作流运行**（工作流）

  工作流运行详情仍在 Workflows 页内，右栏的「重新打开」没有这类运行标签。

  **重看条件**　接入工作流右栏标签后，复测删掉运行历史再重开标签。 [#47080](https://github.com/pingdotgg/t3code/pull/47080) [1e6e7d74](https://github.com/pingdotgg/t3code/commit/1e6e7d745a43e162e96dfc960340a09e3af0f569)

- **从工作流新建的 PR 反查运行**（工作流）

  已记录工作流触及的工单与 PR；按主题反查运行的字段、查询和界面尚未引入，单独增加引用索引没有读取入口。

  **重看条件**　采用工作流主题和反查入口后，同时核对输入主题与运行中新建的 PR。 [#47163](https://github.com/pingdotgg/t3code/pull/47163) [25570095](https://github.com/pingdotgg/t3code/commit/25570095d6148cea997b169a0beae97857989386)

- **显示恢复工作流在资源池中的排队次序**（工作流）

  本版没有命名资源池及恢复运行的队列位置。

  **重看条件**　引入命名资源池时，复测暂停后恢复的运行在队列中的位置。 [#46230](https://github.com/pingdotgg/t3code/pull/46230) [91ecb47e](https://github.com/pingdotgg/t3code/commit/91ecb47e7f0cfc901deccd3d1dc0ffc7fb265d0a)

</details>

<details>
<summary>外观与主题（1）</summary>

- **读取 Open VSX 主题外部文件中的语法颜色**（外观与主题）

  本版主题导入器读取界面配色，代码高亮另有配色逻辑，外置 TextMate 颜色文件没有消费者。

  **重看条件**　使用导入主题的语法颜色后，补测 tokenColors 指向外部文件的主题。 [#47051](https://github.com/pingdotgg/t3code/pull/47051) [329a024b](https://github.com/pingdotgg/t3code/commit/329a024b0e58ec660843ef922f67d3faec37f12c)

</details>

<details>
<summary>资源与诊断（1）</summary>

- **全局机器负载警告与侧栏提示**（资源与诊断）

  当前机器资源可在会话详情中按需查看。全局超载警示条未引入，CPU 空闲、CPU 与 I/O 同时过载、进程核心数、单核文案及警示条关闭和高度修复均依赖该入口。

  **重看条件**　打算增加全局告警时，同时核对受限任务、CPU 空闲和 I/O 饱和下的提示与消除。 [#45045](https://github.com/pingdotgg/t3code/pull/45045) [eec21fa2](https://github.com/pingdotgg/t3code/commit/eec21fa2250fc95a4dbaf8c11e94ac5305d66a9b) · [#45337](https://github.com/pingdotgg/t3code/pull/45337) [51386fc2](https://github.com/pingdotgg/t3code/commit/51386fc2264cd981e6ee902c08714afd34e1c7ed) · [#45531](https://github.com/pingdotgg/t3code/pull/45531) [7fe33cc4](https://github.com/pingdotgg/t3code/commit/7fe33cc4833839eda4e090aee96d16cf5603849f) · [#45775](https://github.com/pingdotgg/t3code/pull/45775) [531c977e](https://github.com/pingdotgg/t3code/commit/531c977e5478af59418e4557ad99d2c11dc4465a) · [#45596](https://github.com/pingdotgg/t3code/pull/45596) [9aa93593](https://github.com/pingdotgg/t3code/commit/9aa935930ee345aee897f6d84daba6b82f2c386f) · [#46267](https://github.com/pingdotgg/t3code/pull/46267) [d2d4a562](https://github.com/pingdotgg/t3code/commit/d2d4a5623ebab9350ffc33211ffa55fef6e7df85) · [#46356](https://github.com/pingdotgg/t3code/pull/46356) [313b7a55](https://github.com/pingdotgg/t3code/commit/313b7a55f10ec61f60a5ca5fcc873ed2eb9a6031)

</details>

<details>
<summary>翻译与构建（1）</summary>

- **统一波兰语的稍后提醒文案**（翻译与构建）

  Web 语言目录尚未收录波兰语，现有界面不会加载这份文案。

  **重看条件**　引入波兰语时，连同其稍后提醒术语一起核对。 [#46919](https://github.com/pingdotgg/t3code/pull/46919) [1194aa4d](https://github.com/pingdotgg/t3code/commit/1194aa4d915fa82b5354bf49f43124deecd89187)

</details>

<details>
<summary>发行与服务（14）</summary>

- **给 MCP 参数错误与取消调用标注遥测原因**（发行与服务）

  私有服务使用禁用的产品分析实现，官方工具错误统计没有采集入口。

  **重看条件**　启用同口径的工具统计时，核对参数错误、取消与正常失败的标签。 [#47238](https://github.com/pingdotgg/t3code/pull/47238) [b3f84fd0](https://github.com/pingdotgg/t3code/commit/b3f84fd0a99bb3e51b46e29ef208fd9868c09108)

- **更新镜像使用自定义版本名时保留发布说明**（发行与服务）

  私有桌面发行关闭自动更新，托管镜像的更新通知没有展示入口。

  **重看条件**　接入桌面更新镜像与发布说明时，再测自定义版本名。 [#47131](https://github.com/pingdotgg/t3code/pull/47131) [909eeee7](https://github.com/pingdotgg/t3code/commit/909eeee779e4aee1a1cc50ee6e3b5ff5853b1e1a)

- **Linux 桌面更新异步安装 deb 包**（发行与服务）

  私有发行固定关闭桌面自动更新，用户不会经 electron-updater 下载并触发 deb 安装。

  **重看条件**　启用 Linux 桌面的内置自动安装时，验证安装期间窗口响应。 [#46949](https://github.com/pingdotgg/t3code/pull/46949) [f039a7b9](https://github.com/pingdotgg/t3code/commit/f039a7b9beb2a6fcaf604049247c6d2aa4bc9c4b)

- **官方中继账号删除完成后邮件通知**（发行与服务）

  私有版不提供官方托管账户的删除通知入口。这组改动增加删除邮件和收件地址解析。

  **重看条件**　接入托管账户删除及邮件通知时，同时核对身份服务返回的嵌套地址。 [#43858](https://github.com/pingdotgg/t3code/pull/43858) [97f10b9e](https://github.com/pingdotgg/t3code/commit/97f10b9e56903d8d326c679ceb6843cd75b235a9) · [#46428](https://github.com/pingdotgg/t3code/pull/46428) [3fb0a0d4](https://github.com/pingdotgg/t3code/commit/3fb0a0d4e1b7e6f7b5e6b4288d782e669eca0fa1)

- **CLI 更新预览版时显式传入 GitHub 凭据**（发行与服务）

  私有版阻止访问官方仓库发布接口。现有 CLI 请求可读取环境提供的凭据；官方预览版更新的命令行参数未随此批引入。

  **重看条件**　提供可访问的预览版更新渠道时，核对凭据来源、授权范围和自有发布地址。 [#45692](https://github.com/pingdotgg/t3code/pull/45692) [8b826984](https://github.com/pingdotgg/t3code/commit/8b82698456bbba689bb252addb57e76d3f0e0f70)

- **升级过的 T3 Connect 主机采用已学习的连接路径**（发行与服务）

  直连、私有连接和远端恢复有本版实现。此项专门针对官方 T3 Connect 主机升级后的已学习路径。

  **重看条件**　启用官方托管连接时，对照升级前后保存的路线。 [#45936](https://github.com/pingdotgg/t3code/pull/45936) [9c21fba6](https://github.com/pingdotgg/t3code/commit/9c21fba6c5bcfe9db1d8a5ec34a26883e6ed35a5)

- **显示应用启动后才就绪的 T3 Connect 隧道**（发行与服务）

  本版拦截官方服务流量。设置里这一变化针对托管隧道在启动后异步变为可用的情况。

  **重看条件**　接入托管隧道后，验证设置打开期间的就绪状态。 [#46177](https://github.com/pingdotgg/t3code/pull/46177) [65bd4737](https://github.com/pingdotgg/t3code/commit/65bd4737cf01a7cb933ace3ce8143c715ab08113)

- **手机只列出 T3 Connect 机器时的空状态**（发行与服务）

  私有版不接入官方 T3 Connect，本项修订的云机器列表提示没有对应的联机操作。

  **重看条件**　允许在手机使用托管云机器列表时，验证仅含云记录的空状态。 [#45601](https://github.com/pingdotgg/t3code/pull/45601) [41e6cae2](https://github.com/pingdotgg/t3code/commit/41e6cae2ca4e27376b1a10db6e8a04d10f9fbd93)

- **旧连接器仍在线时重新关联已撤销的主机**（发行与服务）

  私有版不使用官方托管中继的主机关联服务。本项修改中继服务端的关联与撤销流程。

  **重看条件**　开始维护同一中继服务时，用新旧连接器交接的情况验证。 [#45637](https://github.com/pingdotgg/t3code/pull/45637) [e33bf3ed](https://github.com/pingdotgg/t3code/commit/e33bf3ed904af8c7fb684c9ba7f4e482f0fc88a7)

- **命令行关联 T3 Connect 时提示重启已有服务**（发行与服务）

  这条提示来自官方云端关联流程，私有版没有可用的托管关联路径。

  **重看条件**　开放官方账号关联后，用已经运行的服务复核 CLI 指引。 [#42904](https://github.com/pingdotgg/t3code/pull/42904) [aef22ed2](https://github.com/pingdotgg/t3code/commit/aef22ed239b5947300d03d0d487c5d32cb4e5d7f)

- **截短桌面发布说明时保留完整 emoji**（发行与服务）

  私有发行关闭桌面自动更新。此处限制的是更新器读取到的发行说明长度。

  **重看条件**　恢复桌面发布说明入口时，使用含长段落的版本说明。 [#43031](https://github.com/pingdotgg/t3code/pull/43031) [14e4a509](https://github.com/pingdotgg/t3code/commit/14e4a5097f1cdb8d62d02ad45a311a55248ea723)

- **截短桌面更新错误时保留完整 emoji**（发行与服务）

  私有发行关闭桌面自动更新，更新器错误摘要没有对应的安装流程。

  **重看条件**　启用桌面更新器时，用长错误消息验证摘要边界。 [#43182](https://github.com/pingdotgg/t3code/pull/43182) [6d21ad2b](https://github.com/pingdotgg/t3code/commit/6d21ad2b25075b8246120aba5d478ba946a44fa8)

- **中继追踪记录保留二十八天**（发行与服务）

  官方托管中继的追踪保留期不作用于本版的私有连接。

  **重看条件**　开始运营对应的追踪后端时，按诊断窗口和存储预算复核。 [#43871](https://github.com/pingdotgg/t3code/pull/43871) [bba81148](https://github.com/pingdotgg/t3code/commit/bba8114809978fd2c8310ad141865836f7d62b79)

- **关闭官方中继 Worker 的调用日志**（发行与服务）

  本版不运营官方托管中继，此项是其部署配置。

  **重看条件**　实际部署同一中继 Worker 时，根据运行成本和诊断需要决定日志级别。 [#43040](https://github.com/pingdotgg/t3code/pull/43040) [f8b2fcbe](https://github.com/pingdotgg/t3code/commit/f8b2fcbee5d82c3975112c7e5c3f7ec1b7e2e040)

</details>

<details>
<summary>开发工具（2）</summary>

- **客户端基准在模型目录就绪后重试准备数据**（开发工具）

  本版没有这版 client-metrics 的准备数据脚本。ACP 冷启动已通过先发布模型列表处理。

  **重看条件**　采用官方 Web 客户端基准时，检查模型目录尚未发布的启动过程。 [#46508](https://github.com/pingdotgg/t3code/pull/46508) [f8e946ca](https://github.com/pingdotgg/t3code/commit/f8e946ca5b01c9b602f7e5b9d94233a45f34883b)

- **回收官方移动行为测试会话的服务器资源**（开发工具）

  补丁依赖本版没有的 scripts/mobile-behavior/session.ts 测试会话模型。

  **重看条件**　采用同一套行为测试运行器后再接入进程回收。 [#47655](https://github.com/pingdotgg/t3code/pull/47655) [61a69e55](https://github.com/pingdotgg/t3code/commit/61a69e5594c6d06d46a190d42ae1fc7ddfbc88b0)

</details>

<details>
<summary>审批与权限（1）</summary>

- **缩小审批文本分割压力测试输入**（审批与权限）

  本版审批文本没有上游的 approvalTextParts 分割函数及这项压力用例。

  **重看条件**　引入长审批文本分片测试时，复核测试数据量。 [#47062](https://github.com/pingdotgg/t3code/pull/47062) [a721f863](https://github.com/pingdotgg/t3code/commit/a721f86336fdad39664b7040b3773b419a2d93a9)

</details>

<details>
<summary>依赖与运行时（1）</summary>

- **新版 Effect 进程启动器的套接字修复**（依赖与运行时）

  这两项修改 4.2.0 平台包里的 proxyProcess 与其工作进程。4.1.5 安装包没有这些模块。

  **重看条件**　升级到带该启动器的版本时一并执行套接字丢失和迟到响应回归。 [#47858](https://github.com/pingdotgg/t3code/pull/47858) [63130cf7](https://github.com/pingdotgg/t3code/commit/63130cf701929bd42570d5a091cb0a30e7da602c) · [#48240](https://github.com/pingdotgg/t3code/pull/48240) [e3cfabea](https://github.com/pingdotgg/t3code/commit/e3cfabeaf925390fc951c247932289549f9364f9)

</details>

<details>
<summary>发布与服务（5）</summary>

- **把用户指南发布到 t3.codes/docs**（发布与服务）

  该变更向官方站点发布 Blume 文档；私有应用的帮助文档随自己的仓库与分发渠道维护。

  **重看条件**　决定部署独立文档站点时再评估构建链和域名。 [#44630](https://github.com/pingdotgg/t3code/pull/44630) [26e8ab6f](https://github.com/pingdotgg/t3code/commit/26e8ab6fa96b9d4c80b78154336e2713ef0f57d8)

- **官方 WSL 发布制品和 EAS 预览流水线**（发布与服务）

  变更针对官方 GitHub Release 等待作业和官方移动预览工作流，不能作为本机私有桌面或 iOS 发布的验收记录。

  **重看条件**　接入同类发布作业时用私有制品验证两条 CI 路径。 [#42685](https://github.com/pingdotgg/t3code/pull/42685) [67df91f6](https://github.com/pingdotgg/t3code/commit/67df91f6845e6462f927c707f837905937e5a3a2) · [#47922](https://github.com/pingdotgg/t3code/pull/47922) [ea96d22e](https://github.com/pingdotgg/t3code/commit/ea96d22eeb340003703902f044aab2b32c633f9e)

- **官方移动应用版本号 2.4.1**（发布与服务）

  本版使用自己的移动端签名、版本号和构建号，官方商店版本号不能直接沿用。

  **重看条件**　在下一次私有移动发行中按本版渠道决定版本。 [52682d10](https://github.com/pingdotgg/t3code/commit/52682d10f93e0f4f1741d14908304dad8f7fd22d)

- **保留官方桌面自动更新提示并每小时检查**（发布与服务）

  私有桌面配置关闭官方自动更新，使用独立的安装流程。

  **重看条件**　启用自己的更新服务时再验证提示保留和检查周期。 [#47132](https://github.com/pingdotgg/t3code/pull/47132) [ee2203a2](https://github.com/pingdotgg/t3code/commit/ee2203a2031db5ddb1f74bbf0b17c0912940567a)

- **按失败原因记录官方 PR 工具遥测**（发布与服务）

  这项的目的为官方遥测分类；私有仓库的跟踪边界不随上游遥测更新扩大。

  **重看条件**　如果私有诊断需要该指标，先定义本地采集范围。 [#47725](https://github.com/pingdotgg/t3code/pull/47725) [43328e8f](https://github.com/pingdotgg/t3code/commit/43328e8f0a680a491c84995b398f5c635ff37a90)

</details>

<details>
<summary>贡献管理（1）</summary>

- **官方贡献者名单变更**（贡献管理）

  变更仅修改上游贡献审核名单。

  **重看条件**　单独维护本仓库的贡献审核规则。 [#47928](https://github.com/pingdotgg/t3code/pull/47928) [f1da8a03](https://github.com/pingdotgg/t3code/commit/f1da8a034876a04ffcd39290f175914871eeceb6)

</details>

<details>
<summary>远程连接（1）</summary>

- **T3 Connect 后量子隧道和 QUIC 注册失败降级**（远程连接）

  这两项只改变官方 T3 Connect 隧道的 cloudflared 连接；私有版保留自己的连接边界。

  **重看条件**　实际运营兼容的私有隧道时再验证 QUIC、HTTP/2 和重新注册。 [#48046](https://github.com/pingdotgg/t3code/pull/48046) [b19a8430](https://github.com/pingdotgg/t3code/commit/b19a84307b8c2cd5816516bc706c1cce5492312e) · [#48218](https://github.com/pingdotgg/t3code/pull/48218) [9a08ffb8](https://github.com/pingdotgg/t3code/commit/9a08ffb84084c441dcf4a2f595682a44632ecc89)

</details>

<details>
<summary>官方网站（1）</summary>

- **官方网站的下载页、首页和品牌**（官方网站）

  这些提交改动官方站点的发行渠道、下载页面或宣传素材。

  **重看条件**　本仓重新采用对应公开页面时核对。 [#47320](https://github.com/pingdotgg/t3code/pull/47320) [7d43fb81](https://github.com/pingdotgg/t3code/commit/7d43fb81192e67db133bcfc5118802257a757ca3) · [#49132](https://github.com/pingdotgg/t3code/pull/49132) [d4cb8efa](https://github.com/pingdotgg/t3code/commit/d4cb8efacde4e8637efdbad1d31f1c007cbf2b2a) · [#49127](https://github.com/pingdotgg/t3code/pull/49127) [11ca7005](https://github.com/pingdotgg/t3code/commit/11ca700528d85b7770ce3dd821435321eaa10106) · [#49255](https://github.com/pingdotgg/t3code/pull/49255) [1e561f6f](https://github.com/pingdotgg/t3code/commit/1e561f6fb20ad68ca8d08400ad1e287654c42e81) · [#49280](https://github.com/pingdotgg/t3code/pull/49280) [7f0d9a7e](https://github.com/pingdotgg/t3code/commit/7f0d9a7e1a4025eb52946c585d0d811c239fb431) · [#49268](https://github.com/pingdotgg/t3code/pull/49268) [e2c8c7b3](https://github.com/pingdotgg/t3code/commit/e2c8c7b3e472ab338ba118fa67adea70fd2866df) · [#49286](https://github.com/pingdotgg/t3code/pull/49286) [85586019](https://github.com/pingdotgg/t3code/commit/855860191bf78785e293cb651529c1e1aebfbc84)

</details>

<details>
<summary>远程与服务（1）</summary>

- **官方托管隧道及账号服务**（远程与服务）

  本仓的服务边界保留本地、局域网及自管连接。

  **重看条件**　仅在采用对应托管服务时复核。 [#48888](https://github.com/pingdotgg/t3code/pull/48888) [4eb4cd8f](https://github.com/pingdotgg/t3code/commit/4eb4cd8f2b182c11ca00a47ded09138cca0b1855) · [#49266](https://github.com/pingdotgg/t3code/pull/49266) [2798e4e6](https://github.com/pingdotgg/t3code/commit/2798e4e64f431001b9a11e72e86c1310d956fca6) · [#48714](https://github.com/pingdotgg/t3code/pull/48714) [da7084a0](https://github.com/pingdotgg/t3code/commit/da7084a0c385cae46edf97167a22aa1caf79d62c)

</details>

<details>
<summary>发布与打包（1）</summary>

- **官方发行渠道和构建流程**（发布与打包）

  本仓使用独立版本号、安装包和发布流程。

  **重看条件**　同步发行配置时对照本地打包和分发渠道。 [276d1ee5](https://github.com/pingdotgg/t3code/commit/276d1ee5fa90b8f0d46ef42049aca2ce6325aa91) · [#49194](https://github.com/pingdotgg/t3code/pull/49194) [74fbcc3f](https://github.com/pingdotgg/t3code/commit/74fbcc3f5b31fcabc851562421704fbc0244438d) · [d21a120b](https://github.com/pingdotgg/t3code/commit/d21a120b7c652bd04bdf54c9e08610b4d2b7a73b) · [#46184](https://github.com/pingdotgg/t3code/pull/46184) [d33052b0](https://github.com/pingdotgg/t3code/commit/d33052b012394cfbad0d915f3731bd8f3e7e791f) · [#46859](https://github.com/pingdotgg/t3code/pull/46859) [f851cd3e](https://github.com/pingdotgg/t3code/commit/f851cd3e2a4af4b851d87a2e1699c8aadbe6de52) · [#49328](https://github.com/pingdotgg/t3code/pull/49328) [6be1ac51](https://github.com/pingdotgg/t3code/commit/6be1ac51ef4dd3c252eaf4ba1e78888fb4d173b1) · [#49429](https://github.com/pingdotgg/t3code/pull/49429) [c0eed732](https://github.com/pingdotgg/t3code/commit/c0eed7328db2609e5a535be704e90638aef1c111) · [8e229d05](https://github.com/pingdotgg/t3code/commit/8e229d05a10ba4b35fcb6ffddcd123b4f92e5e20)

</details>

<details>
<summary>移动端（2）</summary>

- **平行试验版 Nitro UI 客户端**（移动端）

  本仓的手机、iPad 和 Duo 使用 apps/mobile。官方变更针对 apps/mobile-nitro。

  **重看条件**　决定评估第二套移动客户端时，分别验证会话、Bot 和设备布局。 [#49141](https://github.com/pingdotgg/t3code/pull/49141) [faa07394](https://github.com/pingdotgg/t3code/commit/faa07394bd25a1de652e96eba7cfcf833eeba7c2) · [#49181](https://github.com/pingdotgg/t3code/pull/49181) [7db3a555](https://github.com/pingdotgg/t3code/commit/7db3a555674d37c7adad05eb919cc155c37caffe) · [#49262](https://github.com/pingdotgg/t3code/pull/49262) [57b352d6](https://github.com/pingdotgg/t3code/commit/57b352d65810e8b043dc5f7f815b59a78fb6adfb) · [#49237](https://github.com/pingdotgg/t3code/pull/49237) [73005cfb](https://github.com/pingdotgg/t3code/commit/73005cfb0270a7f6110a7b2fe0e2cd8f2fb9b7f3) · [#49239](https://github.com/pingdotgg/t3code/pull/49239) [b0306425](https://github.com/pingdotgg/t3code/commit/b0306425112b05acc3a92d74aef0cb12043e0d42) · [#49296](https://github.com/pingdotgg/t3code/pull/49296) [14d682fb](https://github.com/pingdotgg/t3code/commit/14d682fb2a5a41cdd4a9dc0b75e357bcfcb702bf) · [#49312](https://github.com/pingdotgg/t3code/pull/49312) [32d8583a](https://github.com/pingdotgg/t3code/commit/32d8583a1c745027d8c4b23b36a8f82da3dfd35a) · [#49318](https://github.com/pingdotgg/t3code/pull/49318) [e91e6274](https://github.com/pingdotgg/t3code/commit/e91e6274aa5e4ccda6ff2986ec55c84938ed78f7) · [#49399](https://github.com/pingdotgg/t3code/pull/49399) [1e9f1d69](https://github.com/pingdotgg/t3code/commit/1e9f1d69aa4a18f53c97899226712df14561af25) · [#49441](https://github.com/pingdotgg/t3code/pull/49441) [19c3ed92](https://github.com/pingdotgg/t3code/commit/19c3ed92eccc51eda5b490b10b681a34f785d727) · [#49454](https://github.com/pingdotgg/t3code/pull/49454) [92833c31](https://github.com/pingdotgg/t3code/commit/92833c31b5fbdd54c8482b9b95ad8f1486549696) · [#49466](https://github.com/pingdotgg/t3code/pull/49466) [dc545e91](https://github.com/pingdotgg/t3code/commit/dc545e9177bf48bc070dfb59c5ccab0ad7fd486b) · [#49509](https://github.com/pingdotgg/t3code/pull/49509) [5f01bfe0](https://github.com/pingdotgg/t3code/commit/5f01bfe0bdb614d9cb777d53b650d8fe517c7801) · [#49572](https://github.com/pingdotgg/t3code/pull/49572) [6425a53e](https://github.com/pingdotgg/t3code/commit/6425a53eb3732ab8fd4fa59e48e580159bf44a53) · [#49546](https://github.com/pingdotgg/t3code/pull/49546) [2a882aed](https://github.com/pingdotgg/t3code/commit/2a882aed746fd93d0548965400b7bd0c3a99ff70) · [#49569](https://github.com/pingdotgg/t3code/pull/49569) [3ec71bb9](https://github.com/pingdotgg/t3code/commit/3ec71bb90c101e497205f23f69dee10f5fb1984d) · [#49590](https://github.com/pingdotgg/t3code/pull/49590) [09b11c3e](https://github.com/pingdotgg/t3code/commit/09b11c3e7209a8f255a0d711ea778f97fd734d5a) · [#49597](https://github.com/pingdotgg/t3code/pull/49597) [bbc36b35](https://github.com/pingdotgg/t3code/commit/bbc36b356979d926b066edd1fb1fb1eb758050c2)

- **试验客户端的开发记录**（移动端）

  该提交只更新独立试验客户端的维护文档。

  **重看条件**　接入独立试验客户端时复核。 [#49175](https://github.com/pingdotgg/t3code/pull/49175) [ee88b2fd](https://github.com/pingdotgg/t3code/commit/ee88b2fd387e98792e9153efb967caa247799274) · [#49182](https://github.com/pingdotgg/t3code/pull/49182) [b10b0f7f](https://github.com/pingdotgg/t3code/commit/b10b0f7f6b688627723a5b941d77fd0af8ea93f3)

</details>

## 已从待办合入（8）

- **同机移动已有会话并恢复失效的工作目录**（项目与工作目录）

  曾搁置，本轮采纳完整官方操作。会话可移到同机另一项目，保留历史和链接，文件留在原目录，并清除旧分支和分支 PR 关联。工作目录失效时暂停发送，可重新指定本会话的目录或更改项目文件夹。更改项目文件夹会影响共用该目录的会话。 [#47234](https://github.com/pingdotgg/t3code/pull/47234) [cb1ea9a2](https://github.com/pingdotgg/t3code/commit/cb1ea9a21331e4430b6dd69df8198d771c02a092)

- **PR 合并时是否提前收尾稍后提醒的会话**（会话生命周期）

  关联的 PR 合并后，未置顶的会话可以提前收尾。稍后提醒仍会推迟因闲置触发的自动收尾。 [#46857](https://github.com/pingdotgg/t3code/pull/46857) [ff26e6a6](https://github.com/pingdotgg/t3code/commit/ff26e6a63215bf01fd5f1e7e965bcd9959493d99)

- **截短的新会话标题省略号前去掉多余空格**（会话生命周期）

  标题截短时会清除末尾空格，并在完整 Unicode 字形边界添加省略号。 [#43014](https://github.com/pingdotgg/t3code/pull/43014) [cecbe8a8](https://github.com/pingdotgg/t3code/commit/cecbe8a89a18b429765bb63109ab848a72a45c7d)

- **Codex 退出时清理会话启动的 Linux 后台进程**（Agent 与模型）

  在使用用户级 systemd 的 Linux 主机上，Codex app-server 退出时会停止为本次启动创建的 scope，并清理其中的后台进程。 [#47123](https://github.com/pingdotgg/t3code/pull/47123) [8e77eced](https://github.com/pingdotgg/t3code/commit/8e77ecedefb49acbec17131479cd1bbe17a85869)

- **Codex 回退前停止原生子任务**（Agent 与模型）

  回退前先中断该 Codex 会话仍在运行的原生子任务。十秒内没有收到停止确认会取消回退。独立委派的 T3 会话可以继续工作。 [#46957](https://github.com/pingdotgg/t3code/pull/46957) [175adb21](https://github.com/pingdotgg/t3code/commit/175adb214796f9eef474f9a5aaf92babe76cbf03)

- **手机空草稿添加照片时的正文引用**（输入与草稿）

  向空草稿添加照片时只显示缩略图。草稿已有正文时仍插入图片引用，普通文件继续插入文件引用。 [#47173](https://github.com/pingdotgg/t3code/pull/47173) [3bd2820b](https://github.com/pingdotgg/t3code/commit/3bd2820ba612e641763ea8a380d0e4bac210514d)

- **项目行用加号新建会话**（侧栏与导航）

  曾保留笔形按钮，本轮采纳官方加号。项目文件夹标题行沿用原位置和新建会话命令。 [#44842](https://github.com/pingdotgg/t3code/pull/44842) [bbde8dc3](https://github.com/pingdotgg/t3code/commit/bbde8dc3c2b53dfad81348659385d4884e7f8253)

- **手机每轮首次停止 Agent 时确认**（移动端）

  手机每轮首次停止 Agent 时显示确认框。同一轮重试可直接停止，切换会话或开始新一轮后，旧确认不会中断新的运行。 [#45111](https://github.com/pingdotgg/t3code/pull/45111) [c3faadd7](https://github.com/pingdotgg/t3code/commit/c3faadd76bd02ab1bb315354161574be9b2014de)

## 维护方式

1. 在含有新旧官方提交的 Git 仓库中取得新 Nightly 标签。在本 fork 根目录运行 `vp run upstream:backlog review <新标签> --repo <官方仓库路径>`。输出列出两次发布之间的每笔提交，并标出与旧条目相交的文件或关联的 PR。

2. 对照标出的旧条目、对应的重看条件和当前 fork，再决定是否移植。当文件改名或功能换了实现，更新条目的 `paths`。旧审查缺少逐项结论的先保留为 `needs-review`，通过代码和操作验收后再定性。

3. 编辑 `docs/operations/upstream/backlog.json`。同一功能的一组提交共用稳定的 `id`，能够独立决定的改动分开记录。部分合入时写清已采用和仍缺的部分。原先暂缓的条目全部落地后改为 `integrated`，保留上游 SHA 和 PR。

4. 审查完本批次再更新 `reviewedThrough` 的标签和完整提交号。运行 `vp run upstream:backlog write` 生成本页，再运行 `vp run upstream:backlog check` 核对。将数据和索引一同提交。

回填旧记录时，可运行 `vp run upstream:backlog review <旧批次终点> --from <起点> --repo <官方仓库路径>`，重新列出该段全部提交。用上游改动、当前实现和验收结果核实后再记入处置。

日常查询可用 `vp run upstream:backlog list --status partial` 或 `vp run upstream:backlog list --search 47234`。搜索包含已解决条目。
