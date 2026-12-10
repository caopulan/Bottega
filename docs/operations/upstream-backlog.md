# 官方更新待办

审查进度已到 [v0.1.11](https://github.com/caopulan/bottega/releases/tag/v0.1.11)。Bottega 独立维护后的版本待办与决策台账。历史分支记录已重置，后续按 Bottega 发布周期记录。

按功能查阅下面的记录。每个条目保留官方来源、现行行为和重看条件。[编辑台账](upstream/backlog.json) · [下次怎样核对](#维护方式)

## 维护方式

1. 在含有新旧官方提交的 Git 仓库中取得新 Nightly 标签。在本 fork 根目录运行 `vp run upstream:backlog review <新标签> --repo <官方仓库路径>`。输出列出两次发布之间的每笔提交，并标出与旧条目相交的文件或关联的 PR。

2. 对照标出的旧条目、对应的重看条件和当前 fork，再决定是否移植。当文件改名或功能换了实现，更新条目的 `paths`。旧审查缺少逐项结论的先保留为 `needs-review`，通过代码和操作验收后再定性。

3. 编辑 `docs/operations/upstream/backlog.json`。同一功能的一组提交共用稳定的 `id`，能够独立决定的改动分开记录。部分合入时写清已采用和仍缺的部分。原先暂缓的条目全部落地后改为 `integrated`，保留上游 SHA 和 PR。

4. 审查完本批次再更新 `reviewedThrough` 的标签和完整提交号。运行 `vp run upstream:backlog write` 生成本页，再运行 `vp run upstream:backlog check` 核对。将数据和索引一同提交。

回填旧记录时，可运行 `vp run upstream:backlog review <旧批次终点> --from <起点> --repo <官方仓库路径>`，重新列出该段全部提交。用上游改动、当前实现和验收结果核实后再记入处置。

日常查询可用 `vp run upstream:backlog list --status partial` 或 `vp run upstream:backlog list --search 47234`。搜索包含已解决条目。
